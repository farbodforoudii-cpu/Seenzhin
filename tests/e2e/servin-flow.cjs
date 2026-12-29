// Isolated local browser only; synthetic data, no production calls.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch();
 try {
  const page=await browser.newPage({viewport:{width:390,height:844},serviceWorkers:'block'});
  await page.route('**/*',r=>r.request().url().startsWith('http://localhost:8771/')?r.continue():r.abort());
  await page.goto('http://localhost:8771/');
  await page.waitForFunction(()=>document.querySelector('[data-tab="sales"]'));
  await page.evaluate(async()=>{
    const {db}=await import('/js/db.js'),{defaultSettings}=await import('/js/model.js');
    const st=defaultSettings();st.prices.silver=150000;st.markup=2;st.factors.jewelry.designed=2;st.rounding=100000;
    await db.set('settings',st);
    await db.put('products',{id:'demo-sz',title:'انگشتر آزمایشی',cat:'jewelry',sub:'انگشتر',material:'silver',level:'designed',weight:10,invoice:1000000,photos:[],stock:2,stockAt:0,onSite:false,approved:{price:6000000,at:1}});
  });
  await page.reload();await page.waitForFunction(()=>document.querySelector('[data-tab="sales"]'));
  const read=store=>page.evaluate(async s=>(await import('/js/db.js')).db.all(s),store);
  await page.click('[data-tab="sales"]');await page.click('[data-sv="inv"]');await page.click('[data-inew] >> nth=0');
  await page.click('[data-itog="demo-sz"]');
  assert.match(await page.inputValue('[data-inum="item:0:price"]'),/۶/);
  await page.fill('[data-inum="item:0:price"]','4200000');
  await page.click('[data-ipreview]');await page.waitForSelector('img[alt="پیش‌نمایش فاکتور"]');
  assert.equal((await read('invoices')).length,0);
  await page.click('[data-back] >> nth=1');
  await page.fill('[data-inum="item:0:price"]','4100000');
  await page.click('[data-ifull]');await page.click('[data-isave]');
  await page.waitForFunction(async()=> (await (await import('/js/db.js')).db.all('invoices')).length===1);
  const [inv]=await read('invoices'); assert.equal(inv.items[0].price,4100000);
  assert.equal((await read('products'))[0].approved.price,6000000);
  await page.waitForSelector('img[alt="فاکتور"]');await page.click('[data-back]');
  await page.click('[data-sv="ord"]');await page.click('[data-onew] >> nth=0');
  await page.click('[data-oproduct="demo-sz"]');await page.waitForSelector('[data-otext="cname"]');
  await page.fill('[data-otext="cname"]','مشتری آزمایشی');
  await page.click('[data-odue="14"]');await page.fill('[data-onum="deposit"]','2000000');
  assert.match(await page.locator('#deposit-balance').innerText(),/۳٬۰۰۰٬۰۰۰/);
  await page.click('[data-odeposit]');
  await page.waitForFunction(async()=> (await (await import('/js/db.js')).db.all('orders')).length===1);
  const [o]=await read('orders'); assert.equal(o.sourceProductId,'demo-sz');assert.equal(o.spec.weight,10);assert.equal(o.spec.invoice,1000000);assert.equal(o.deposit,2000000);
  assert.equal((await read('products'))[0].approved.price,6000000);
  console.log('Servin manual invoice, unpaid draft, product picker and deposit passed');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
