// Site side of decision 33: single/pair and sizes on the product page (price, message, preparation time),
// collections pages, Mix & Match. Uses a sample catalog built from the live one.
// Run: python3 -m http.server 8771 (repo root), then NODE_PATH=$(npm root -g) node tests/e2e/site-options.cjs
const { chromium, devices } = require('playwright');
const fs = require('fs');
const OUT = process.env.OUT || '/tmp/seenzhin-site-shots/'; fs.mkdirSync(OUT, { recursive: true });
let fail = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fail++; };
const live = JSON.parse(fs.readFileSync(__dirname + '/../../site/data/catalog.json', 'utf8'));
const ear = live.items.filter(i => i.type === 'گوشواره').slice(0, 3), ring = live.items.find(i => i.type !== 'گوشواره');   // the live catalog has no ring yet: one piece plays a ring
const sample = { ...live, collections: [{ id: 'ashna', name: 'آشنا', desc: 'نقره‌هایی که آشنا به نظر می‌رسند.', status: 'live' }, { id: 'next', name: 'مجموعهٔ تازه', desc: '', status: 'soon' }], prep: { min: 10, max: 14 },
  items: live.items.map(i => ear.includes(i) ? { ...i, collection: 'ashna', single: Math.round(i.price * 0.55 / 50000) * 50000, availability: 'available' }
    : i === ring ? { ...i, type: 'انگشتر', collection: 'ashna', sizes: [{ v: '52', ready: true }, { v: '56', ready: false }], availability: 'available' } : i) };
(async () => {
  const b = await chromium.launch();
  for (const [dev, scheme] of [['iPhone 14', 'light'], ['iPhone 14', 'dark'], ['iPad Pro 11', 'light']]) {
    const tag = `${dev === 'iPhone 14' ? 'phone' : 'ipad'}-${scheme}`;
    const ctx = await b.newContext({ ...devices[dev], colorScheme: scheme });
    await ctx.route('**/site/data/catalog.json', r => r.fulfill({ json: sample }));
    await ctx.route(/supabase\.co/, r => r.fulfill({ status: 200, body: 'true' }));
    const pg = await ctx.newPage(); const errs = []; pg.on('pageerror', e => errs.push(e.message)); pg.on('console', m => m.type() === 'error' && errs.push(m.text()));
    // earring: pair ↔ single
    const e0 = sample.items.find(i => i.id === ear[0].id);
    await pg.goto(`http://localhost:8771/site/#/p/${e0.id}`); await pg.waitForTimeout(1200);
    ok(await pg.locator('.coll-link').innerText() === 'از مجموعهٔ آشنا', `${tag}: «from collection» link`);
    await pg.locator('label.radio', { hasText: 'لنگهٔ تک' }).click(); await pg.waitForTimeout(400);
    const wa = decodeURIComponent(await pg.locator('.info a[href*="wa.me"]').first().getAttribute('href'));
    ok(wa.includes('انتخاب: لنگهٔ تک') && wa.includes(e0.single.toLocaleString('en').replace(/,/g, '٬').replace(/\d/g, d => '۰۱۲۳۴۵۶۷۸۹'[d])), `${tag}: single changes the price in the message`);
    ok(!(await pg.locator('.prep').count()), `${tag}: ready earring → no preparation note`);
    ok(await pg.locator('.mix-link').count() === 1, `${tag}: link to Mix & Match`);
    await pg.locator('.opt').first().scrollIntoViewIfNeeded(); await pg.screenshot({ path: OUT + `opt-earring-${tag}.png` });
    // ring: size required, not-ready size → preparation time
    await pg.goto(`http://localhost:8771/site/#/p/${ring.id}`); await pg.waitForTimeout(1000);
    await pg.locator('[data-needsize]:visible').first().click(); await pg.waitForTimeout(500);
    ok(await pg.locator('#sizes .err').count() === 1, `${tag}: buying without a size → «سایز را انتخاب کنید»`);
    await pg.locator('label.radio', { hasText: '۵۶' }).click(); await pg.waitForTimeout(400);
    ok((await pg.locator('.prep').innerText()).includes('۱۰ تا ۱۴ روز کاری'), `${tag}: size not ready → «آماده‌سازی ۱۰ تا ۱۴ روز کاری»`);
    ok(decodeURIComponent(await pg.locator('.info a[href*="wa.me"]').first().getAttribute('href')).includes('سایز ۵۶'), `${tag}: size in the message`);
    ok(await pg.locator('.guide').count() === 1, `${tag}: ring size guide`);
    await pg.locator('#sizes').scrollIntoViewIfNeeded(); await pg.screenshot({ path: OUT + `opt-ring-${tag}.png` });
    await pg.locator('label.radio', { hasText: '۵۲' }).click(); await pg.waitForTimeout(400);
    ok(!(await pg.locator('.prep').count()), `${tag}: ready size → no preparation note`);
    // collections
    await pg.goto('http://localhost:8771/site/#/collections'); await pg.waitForTimeout(800);
    // Decision 41: the three fixed collections come first («آشنا» here stands in for an old named one).
    ok(await pg.locator('.coll-card').count() === 4 && await pg.locator('.coll-card .soon').count() === 1, `${tag}: collections page, one «به‌زودی»`);
    await pg.screenshot({ path: OUT + `opt-collections-${tag}.png` });
    await pg.locator('.coll-card', { hasText: 'آشنا' }).first().click(); await pg.waitForTimeout(800);
    ok(await pg.locator('.card').count() === 4, `${tag}: collection page shows its 4 works`);
    // Mix & Match
    await pg.locator('.coll-head .btn').click(); await pg.waitForTimeout(800);
    await pg.locator('[data-mixpick]').nth(0).click(); await pg.waitForTimeout(300);
    await pg.locator('[data-mixpick]').nth(1).click(); await pg.waitForTimeout(500);
    const tot = await pg.locator('.mix-total').innerText();
    const sum = sample.items.filter(i => i.single).slice(0, 2).reduce((a, i) => a + i.single, 0);
    ok(tot.includes(sum.toLocaleString('en').replace(/,/g, '٬').replace(/\d/g, d => '۰۱۲۳۴۵۶۷۸۹'[d])), `${tag}: Mix total = two singles`);
    const mixWa = decodeURIComponent(await pg.locator('.mix-send a[href*="wa.me"]').getAttribute('href'));
    ok(mixWa.includes('گوش راست') && mixWa.includes('گوش چپ'), `${tag}: Mix message names both ears`);
    await pg.evaluate(() => scrollTo(0, 0)); await pg.screenshot({ path: OUT + `opt-mix-${tag}.png` });
    ok(await pg.locator('.nav [data-navc]').count() === 3 && await pg.locator('.nav [data-navc]').first().getAttribute('href') === '#/collection/ashna', `${tag}: live collections in the menu, ASHNA first`);
    ok(await pg.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${tag}: no horizontal scroll`);
    ok(errs.length === 0, `${tag}: no console errors ${errs.join(' | ')}`);
    await ctx.close();
  }
  await b.close(); console.log(fail ? `${fail} failed` : 'all passed'); process.exit(fail ? 1 : 0);
})();
