// Product pages (site/p/<id>.html, decision 29): real address works with and without JavaScript, icons and photos
// resolve through <base>, links lead back into the site, shared/WhatsApp links carry the page address.
// Run: python3 -m http.server 8771 (repo root), then NODE_PATH=$(npm root -g) node tests/e2e/site-pages.cjs
const { chromium, devices } = require('playwright');
const fs = require('fs');
const ROOT = 'http://localhost:8771/site/';
const ids = fs.readdirSync(__dirname + '/../../site/p').map(f => f.replace('.html', ''));
let fail = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fail++; };
(async () => {
  const b = await chromium.launch();
  for (const js of [true, false]) {
    const ctx = await b.newContext({ ...devices['iPhone 14'], javaScriptEnabled: js });
    await ctx.route(/supabase\.co/, r => r.fulfill({ status: 200, body: 'true' }));
    const pg = await ctx.newPage(); const errs = [];
    pg.on('console', m => m.type() === 'error' && errs.push(m.text()));
    pg.on('response', r => r.status() >= 400 && errs.push(r.status() + ' ' + r.url()));
    for (const id of ids) {
      await pg.goto(ROOT + `p/${id}.html`); await pg.waitForTimeout(js ? 900 : 200);
      const i = await pg.evaluate(() => ({ h1: document.querySelector('h1')?.textContent || '', img: [...document.images].filter(x => x.naturalWidth > 0).length,
        icons: [...document.querySelectorAll('svg.ic use')].filter(u => u.getBBox().width > 0).length, og: document.querySelector('meta[property="og:image"]').content }));
      ok(i.h1.length > 0 && i.img > 0 && /^https:\/\//.test(i.og), `${js ? 'js' : 'no-js'} ${id}: title, photo, absolute og:image`);
      if (js) ok(i.icons > 0, `js ${id}: icons resolve through <base>`);
    }
    if (js) {
      await pg.goto(ROOT + `p/${ids[0]}.html`); await pg.waitForTimeout(900);
      await pg.click('a.logo'); await pg.waitForTimeout(900);
      ok(pg.url() === ROOT + '#/' && await pg.locator('.card').count() > 0, 'logo leads to the home page');
      await pg.goto(ROOT + `#/p/${ids[0]}`); await pg.waitForTimeout(900);
      const wa = await pg.locator('a[href*="wa.me"]').first().getAttribute('href');
      ok(decodeURIComponent(wa).includes(`/site/p/${ids[0]}.html`), 'WhatsApp message carries the product page address');
    }
    ok(errs.length === 0, `${js ? 'js' : 'no-js'}: no console errors ${errs.join(' ')}`);
    await ctx.close();
  }
  await b.close();
  console.log(fail ? `${fail} failed` : 'all passed'); process.exit(fail ? 1 : 0);
})();
