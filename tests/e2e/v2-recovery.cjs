const assert = require('node:assert/strict');
const {chromium} = require('playwright');
(async()=>{
  const b = await chromium.launch();
  const ctx = await b.newContext({viewport:{width:390,height:844},serviceWorkers:'block'});
  const p = await ctx.newPage();
  const origin = 'http://localhost:8771';
  const errors=[];
  p.on('pageerror', e=>errors.push(e.message));
  await p.route('**/hesab-man/data/prices.json', r=>r.fulfill({json:{at:new Date().toISOString(),now:{silver:{p:200000,ts:'2026-12-10 12:00:00'}}}}));
  await p.goto(origin);
  await p.locator('[data-tab="settings"]').waitFor();
  await p.evaluate(async () => {
    const { db } = await import('/js/db.js');
    const { defaultSettings } = await import('/js/model.js');
    const st=defaultSettings();
    st.prices.silver=150000;
    st.factors.jewelry.designed=2.8;
    st.markup=2;
    const record={id:'p1',title:'انگشتر تست',cat:'jewelry',level:'designed',material:'silver',weight:10,invoice:1500000,approved:{price:7200000,at:1},photos:[]};
    await db.set('settings',st);
    await db.put('products',record);
    await db.put('customers',{id:'c1',name:'مشتری ساختگی'});
  });
  await p.reload();
  await p.locator('[data-tab="settings"]').click();
  await p.locator('[data-act="market-preview:silver"]').click();
  const dialog=p.getByRole('dialog');
  assert.match(await dialog.innerText(),/نرخ قدیمی است/);
  assert.match(await dialog.innerText(),/۸٬۲۰۰٬۰۰۰/);
  const values=()=>p.evaluate(async()=>{
    const {db}=await import('/js/db.js');
    return {st:await db.get('settings'),product:await db.getOne('products','p1')};
  });
  assert.equal((await values()).st.prices.silver,150000);
  await dialog.getByRole('button',{name:'پذیرش نرخ'}).click();
  await p.waitForFunction(async()=> (await (await import('/js/db.js')).db.get('settings')).prices.silver === 200000);
  assert.deepEqual((await values()).product.approved,{price:7200000,at:1});
  assert.equal((await values()).st.priceSources.silver.quotedAt,'2026-12-10 12:00:00');
  console.log('PASS stale source warning, preview values and explicit rate acceptance preserve approved sale price');
  const atomic=await p.evaluate(async()=>{
    const {db,restoreLocalBackup,changes}=await import('/js/db.js');
    const {prepareBackup}=await import('/js/backup.js');
    const records={products:[{id:'p2'}],customers:[{id:'c2'}]};
    const patch=IDBObjectStore.prototype.add;
    IDBObjectStore.prototype.add=function(...args){
      const req=patch.apply(this,args);
      if(this.name==='customers') req.addEventListener('success',()=>this.transaction.abort());
      return req;
    };
    let stopped=false;
    try {await restoreLocalBackup(records,{marker:'new'});}catch{stopped=true;}finally{IDBObjectStore.prototype.add=patch;}
    const before=[(await db.all('products'))[0]?.id,(await db.all('customers'))[0]?.id,(await db.get('settings'))?.prices?.silver];
    await db.set('syncKey','synthetic-in-memory-key');
    let blocked=false;
    try {await restoreLocalBackup(records,{});}catch(error){blocked=error.code==='restore-sync-active';}
    await db.set('syncKey',null);
    const backup=await prepareBackup({app:'seenzhin',v:1,...records,settings:{marker:'new'},photos:[{id:'photo',data:'data:image/png;base64,eA=='}]});
    let syncWrites=0;
    changes.onWrite=()=>syncWrites++;
    await restoreLocalBackup(backup.records,backup.settings);
    const after=[(await db.all('products'))[0]?.id,(await db.all('customers'))[0]?.id,(await db.all('photos'))[0]?.blob?.size,(await db.get('settings'))?.marker];
    return {stopped,blocked,before,after,syncWrites};
  });
  assert.deepEqual(atomic,{stopped:true,blocked:true,before:['p1','c1',200000],after:['p2','c2',1,'new'],syncWrites:0});
  assert.deepEqual(errors,[]);
  console.log('PASS atomic multi-store abort, valid restore with photo, sync account guard and zero sync notifications');
  await b.close();
})().catch(e=>{console.error(e);process.exit(1);});
