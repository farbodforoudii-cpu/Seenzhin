const {chromium}=require('playwright');
const assert=require('node:assert/strict');
(async()=>{
 const b=await chromium.launch();
 try {
  const ctx=await b.newContext({serviceWorkers:'block'});
  await ctx.route('**/*',r=>r.request().url().startsWith('http://localhost:8771/')?r.continue():r.abort());
  const a=await ctx.newPage(), c=await ctx.newPage();
  await Promise.all([a.goto('http://localhost:8771/'),c.goto('http://localhost:8771/')]);
  await a.evaluate(async()=>{const {db}=await import('/js/db.js');await db.put('products',{id:'last',stock:1,stockAt:0,approved:{price:100},title:'synthetic'});});
  const save=(page,id,productId='last')=>page.evaluate(async({id,productId})=>{
   const {writeDirectInvoice}=await import('/js/db.js');
   try {const x=await writeDirectInvoice(id,{id,date:Date.now(),no:'1405-001',items:[{productId,price:100,qty:1}],paid:100},null);return {ok:true,saved:x.saved};}
   catch(e){return {ok:false,code:e.code};}
  },{id,productId});
  const result=await Promise.all([save(a,'a'),save(c,'b')]);
  assert.equal(result.filter(x=>x.ok).length,1);assert.equal(result.find(x=>!x.ok).code,'invoice-stock');
  const first=result.find(x=>x.ok).saved;
  const changed=await a.evaluate(async first=>{const {writeDirectInvoice}=await import('/js/db.js');return (await writeDirectInvoice(first.id,{...first,items:[{...first.items[0],price:90}],paid:90},first)).saved;},first);
  assert.equal(changed.items[0].price,90);
  const stale=await c.evaluate(async first=>{const {writeDirectInvoice}=await import('/js/db.js');try{await writeDirectInvoice(first.id,null,first,{undo:true});return 'bad';}catch(e){return e.code;}},first);
  assert.equal(stale,'invoice-conflict');
  await a.evaluate(async()=>{const {db}=await import('/js/db.js');await db.put('products',{id:'second',stock:2,stockAt:0,approved:{price:100},title:'synthetic'});});
  const additional=await Promise.all([save(a,'new-a','second'),save(c,'new-b','second')]);
  assert.equal(additional.filter(x=>x.ok).length,2);
  assert.equal(new Set([first.no,...additional.map(x=>x.saved.no)]).size,3);
  const rows=await a.evaluate(async()=>{const {db}=await import('/js/db.js');const {unitsOf}=await import('/js/model.js');const {totals}=await import('/js/invoice.js');return {invoices:await db.all('invoices'),left:unitsOf(await db.getOne('products','last'),await db.all('invoices'),i=>totals(i).status==='paid').left};});
  assert.equal(rows.invoices.length,3);assert.equal(rows.left,0);assert.equal(rows.invoices.find(x=>x.id===first.id).paid,90);
  console.log('PASS two tabs cannot oversell one piece; stale undo rejected; simultaneous invoice numbers unique');
 }finally{await b.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
