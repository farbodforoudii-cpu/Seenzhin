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
    if (js) for (const server of ['up', 'down']) {
      // «Leave your number»: reaches the server with the product's code; when the server is out of reach the
      // ready message and WhatsApp/Instagram buttons are shown instead.
      const sent = [];
      await ctx.unroute(/supabase\.co/);
      await ctx.route(/supabase\.co/, r => { if (!/site_request/.test(r.request().url())) return r.fulfill({ status: 200, body: 'true' });
        sent.push(JSON.parse(r.request().postData()).p_req);
        return server === 'up' ? r.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true,"id":"r1"}' }) : r.abort(); });
      await pg.goto(ROOT + `p/${ids[1]}.html`); await pg.evaluate(() => localStorage.clear()); await pg.reload(); await pg.waitForTimeout(900);
      await pg.locator('.ask summary').click();
      await pg.locator('.ask button[type=submit]').click();
      ok(await pg.locator('.ask [aria-invalid="true"]').count() === 2 && sent.length === 0, `ask (${server}): empty form → two errors, nothing sent`);
      await pg.fill('.ask [name=name]', 'آزمون'); await pg.fill('.ask [name=contact]', server === 'up' ? '09123456789' : '@test.user');
      await pg.locator('.ask button[type=submit]').click(); await pg.waitForTimeout(900);
      ok(sent.length === 1 && sent[0].type === 'buy' && sent[0].productId === ids[1], `ask (${server}): one «buy» request with the product code`);
      const txt = await pg.locator('.ask .done').innerText();
      if (server === 'up') ok(txt.includes('رسید') && await pg.locator('.ask a[href*="wa.me"]').count() === 0, 'ask (up): «reached» note, no extra buttons');
      else ok(txt.includes('پیام آماده است') && await pg.locator('.ask a[href*="wa.me"]').count() === 1, 'ask (down): message + WhatsApp fallback');
      await pg.reload(); await pg.waitForTimeout(900); await pg.locator('.ask summary').click(); await pg.waitForTimeout(200);
      ok(await pg.inputValue('.ask [name=name]') === 'آزمون', `ask (${server}): name remembered on this device`);
    }
    ok(errs.filter(e => !/ERR_FAILED|Failed to load resource/.test(e)).length === 0, `${js ? 'js' : 'no-js'}: no console errors ${errs.join(' ')}`);
    await ctx.close();
  }
  await b.close();
  console.log(fail ? `${fail} failed` : 'all passed'); process.exit(fail ? 1 : 0);
})();
