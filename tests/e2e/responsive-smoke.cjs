const {chromium,webkit}=require('playwright');
const assert=require('node:assert/strict');
(async()=>{
 const type=process.env.BROWSER==='webkit'?webkit:chromium;
 const b=await type.launch();
 try{
  for(const viewport of [{width:390,height:844},{width:834,height:1194},{width:1366,height:900}]){
   const ctx=await b.newContext({viewport,serviceWorkers:'block'});
   await ctx.route('**/*',r=>r.request().url().startsWith('http://localhost:8771/')?r.continue():r.abort());
   const page=await ctx.newPage(),errors=[];
   page.on('pageerror',e=>errors.push(e.message));
   const width=()=>page.evaluate(()=>({body:document.documentElement.scrollWidth,viewport:innerWidth}));
   await page.goto('http://localhost:8771/');await page.locator('[data-tab="sales"]').waitFor();await page.locator('[data-tab="sales"]').click();
   let w=await width();assert.ok(w.body<=w.viewport+1,'ERP horizontal overflow '+JSON.stringify(w));
   await page.locator('[data-tab="settings"]').click();w=await width();assert.ok(w.body<=w.viewport+1,'ERP settings overflow '+JSON.stringify(w));
   await page.goto('http://localhost:8771/site/#/shop');await page.locator('.card').first().waitFor();
   w=await width();assert.ok(w.body<=w.viewport+1,'Storefront overflow '+JSON.stringify(w));
   assert.deepEqual(errors,[]);
   console.log(type.name(),viewport.width,'ERP sales/settings and shop smoke passed');
   await ctx.close();
  }
  if(type===chromium){
   const ctx=await b.newContext({viewport:{width:390,height:844},serviceWorkers:'allow'});
   await ctx.route('**/*',r=>r.request().url().startsWith('http://localhost:8771/')?r.continue():r.abort());
   const page=await ctx.newPage();
   await page.goto('http://localhost:8771/');
   await page.locator('[data-tab="sales"]').waitFor();
   await page.waitForFunction(()=>!!navigator.serviceWorker.controller);
   const cache=await page.evaluate(async()=>{const hit=await caches.match(new URL('js/backup.js',location.href));return !!hit;});
   assert.equal(cache,true);
   await ctx.setOffline(true);await page.reload();await page.locator('[data-tab="sales"]').waitFor();
   console.log('Chromium PWA cached shell and offline reload passed');
   await ctx.close();
  }
 }finally{await b.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
