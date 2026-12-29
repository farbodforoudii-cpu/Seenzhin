// Run only against an isolated local server, with an ephemeral browser profile and synthetic records.
// node tests/e2e/site-payment.cjs (server http://localhost:8771/)
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
(async () => {
  const b = await chromium.launch();
  try {
    const context = await b.newContext({serviceWorkers:'block'});
    const pg = await context.newPage();
    await pg.route('**/*', r => r.request().url().startsWith('http://localhost:8771/') ? r.continue() : r.abort());
    await pg.goto('http://localhost:8771/');
    const out = await pg.evaluate(async () => {
      const {db, raw, changes, confirmSitePayment} = await import('/js/db.js');
      const q = id => ({id, type:'order', stage:'await', status:'new', total:100, shipping:0, items:[{productId:'synthetic-product',price:100,qty:1}]});
      const inv = id => ({id:'site-'+id,siteOrderId:id,items:[{productId:'synthetic-product',price:100,qty:1}],paid:100});
      const calls = [];
      changes.onWrite = (kind, ids) => calls.push([kind,ids]);
      await raw.put('requests',q('atomic-success'));
      const results = await Promise.allSettled([confirmSitePayment('atomic-success',inv('atomic-success')),confirmSitePayment('atomic-success',inv('atomic-success'))]);
      const success = await db.getOne('requests','atomic-success');
      await raw.put('requests',q('atomic-rollback'));
      // Existing invoice key causes the add to fail. The request must stay in the original stage.
      await raw.put('invoices',{...inv('atomic-rollback'),note:'previous'});
      const bad = await Promise.allSettled([confirmSitePayment('atomic-rollback',inv('atomic-rollback'))]);
      const previous = await db.getOne('invoices','site-atomic-rollback');
      const unchanged = await db.getOne('requests','atomic-rollback');
      await raw.put('requests',q('atomic-wrong-amount'));
      const wrong = await Promise.allSettled([confirmSitePayment('atomic-wrong-amount',{...inv('atomic-wrong-amount'),paid:99})]);
      return {statuses:results.map(r=>r.status).sort(),success,successInv:await db.getOne('invoices','site-atomic-success'),bad:bad[0].status,previous,unchanged,wrong:wrong[0].status,wrongRequest:await db.getOne('requests','atomic-wrong-amount'),wrongInvoice:!!(await db.getOne('invoices','site-atomic-wrong-amount')),calls};
    });
    assert.deepEqual(out.statuses,['fulfilled','rejected']);
    assert.equal(out.success.stage,'paid');
    assert.equal(out.success.invoiceId,out.successInv.id);
    assert.equal(out.bad,'rejected'); assert.equal(out.previous.note,'previous'); assert.equal(out.unchanged.stage,'await');
    assert.equal(out.wrong,'rejected'); assert.equal(out.wrongRequest.stage,'await'); assert.equal(out.wrongInvoice,false);
    assert.deepEqual(out.calls,[['invoice',['site-atomic-success']],['request',['atomic-success']]]);
    console.log('site payment atomic success, simultaneous duplicate and rollback passed');
  } finally { await b.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
