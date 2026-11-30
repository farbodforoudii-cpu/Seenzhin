// Buying options for the site (decision 33): collections and preparation time in settings; collection, single
// earring price, sizes with «ready», main photo in the product page; and what the site catalog then carries.
// Run: python3 -m http.server 8771 (repo root), then NODE_PATH=$(npm root -g) node tests/e2e/options.cjs
const { chromium } = require('playwright');
const OUT = process.env.OUT || '/tmp/seenzhin-shots/'; require('fs').mkdirSync(OUT, { recursive: true });
let fail = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fail++; };
(async () => {
  const b = await chromium.launch(), errors = [];
  for (const scheme of ['light', 'dark']) {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, colorScheme: scheme, locale: 'fa-IR', serviceWorkers: 'block', acceptDownloads: true });
    const pg = await ctx.newPage(); pg.on('dialog', d => d.accept(d.type() === 'prompt' ? 'باغ' : undefined));
    await pg.route('**/hesab-man/data/prices.json', r => r.fulfill({ json: { at: '2026-11-26T18:25:35Z', now: { silver: { p: 150000 } } } }));
    pg.on('pageerror', e => errors.push(e.message)); pg.on('console', m => m.type() === 'error' && errors.push(m.text()));
    await pg.goto('http://localhost:8771/'); await pg.waitForTimeout(400);
    await pg.evaluate(async () => {
      const db = await new Promise(r => { const q = indexedDB.open('seenzhin', 8); q.onsuccess = () => r(q.result); });
      const put = (s, o, k) => new Promise(r => { const t = db.transaction(s, 'readwrite'); k ? t.objectStore(s).put(o, k) : t.objectStore(s).put(o); t.oncomplete = r; });
      for (const [id, col] of [['ph1', '#8a8f8b'], ['ph2', '#b7975b']]) {
        const c = document.createElement('canvas'); c.width = c.height = 300; const g = c.getContext('2d'); g.fillStyle = col; g.fillRect(0, 0, 300, 300);
        await put('photos', { id, blob: await new Promise(r => c.toBlob(r, 'image/jpeg', .8)) });
      }
      await put('kv', { prices: { silver: 150000 }, pricesAt: { silver: Date.now() }, suppliers: { silver: 'self', gold: 'self', bronze: 'workshop' },
        factors: { jewelry: { simple: 2.2, designed: 2.8, special: 3.5 }, panel: {}, volume: {} }, markup: 2, rounding: 100000, brand: {} }, 'settings');
      const now = Date.now();
      await put('products', { id: 'e1', title: 'گوشوارهٔ نسیم', cat: 'jewelry', sub: 'گوشواره', level: 'designed', material: 'silver', weight: 8, stone: 0, invoice: 1500000, photos: ['ph1', 'ph2'], desc: 'دو خط', finalPrice: 11000000, onSite: true, stock: 4, stockAt: 0, createdAt: now, updatedAt: now, approved: { price: 11000000, at: now } });
    });
    await pg.reload(); await pg.waitForTimeout(900);
    // settings: a collection and the preparation time
    await pg.click('[data-tab="settings"]'); await pg.waitForTimeout(300);
    await pg.click('[data-colnew]'); await pg.waitForTimeout(500);
    // Decision 41: ASHNA, JEWELRY, OBJECTS are always there (no delete or status); a new one comes after them.
    ok(await pg.locator('[data-colname]').count() === 4 && await pg.locator('[data-coldel]').count() === 1 && await pg.locator('[data-colname]').last().inputValue() === 'باغ', `${scheme}: three fixed collections + «باغ» made`);
    await pg.locator('[data-coldesc]').last().fill('نقره‌هایی از باغ.'); await pg.click('[data-colstatus][data-val="soon"]'); await pg.waitForTimeout(900);
    const st = await pg.evaluate(async () => { const db = await new Promise(r => { const q = indexedDB.open('seenzhin', 8); q.onsuccess = () => r(q.result); });
      return new Promise(r => { const q = db.transaction('kv').objectStore('kv').get('settings'); q.onsuccess = () => r(q.result); }); });
    ok(st.collections.map(c => c.id).slice(0, 3).join() === 'ashna,jewelry,objects' && st.collections[3].status === 'soon' && st.collections[3].desc.includes('باغ'), `${scheme}: collection text and «soon» saved`);
    await pg.locator('.coll').last().scrollIntoViewIfNeeded(); await pg.screenshot({ path: `${OUT}options-settings-${scheme}.png` });
    // product: collection, single price (suggestion), sizes, ready, main photo
    await pg.click('[data-tab="home"]'); await pg.waitForTimeout(300);
    await pg.click('[data-edit="e1"]'); await pg.waitForTimeout(700);
    await pg.selectOption('[data-pcoll]', { label: 'باغ' });
    await pg.click('[data-usesingle]'); await pg.waitForTimeout(300);
    ok(await pg.locator('[data-num="single"]').inputValue() === '۶٬۰۵۰٬۰۰۰', `${scheme}: single suggestion = half of 11,000,000 + 10%, rounded`);
    await pg.fill('[data-sizes]', '۱ 2'); await pg.waitForTimeout(1200);
    ok(await pg.locator('[data-sizeready]').count() === 2, `${scheme}: two sizes parsed`);
    await pg.click('[data-sizeready="1"]'); await pg.waitForTimeout(200);
    await pg.locator('.stitle', { hasText: 'گزینه‌های خرید' }).scrollIntoViewIfNeeded(); await pg.screenshot({ path: `${OUT}options-product-${scheme}.png` });
    await pg.click('[data-step="3"]'); await pg.waitForTimeout(300);
    await pg.click('[data-mainphoto="ph2"]'); await pg.waitForTimeout(200);
    await pg.screenshot({ path: `${OUT}options-photos-${scheme}.png` });
    ok((await pg.locator('.ph .mk.on').count()) === 1, `${scheme}: one main photo marked`);
    await pg.click('.ed-foot [data-step="4"]').catch(() => {}); await pg.waitForTimeout(300);
    await pg.click('[data-save]'); await pg.waitForTimeout(700);
    const p = await pg.evaluate(async () => { const db = await new Promise(r => { const q = indexedDB.open('seenzhin', 8); q.onsuccess = () => r(q.result); });
      return new Promise(r => { const q = db.transaction('products').objectStore('products').get('e1'); q.onsuccess = () => r(q.result); }); });
    ok(p.collection === st.collections[3].id && p.single === 6050000 && JSON.stringify(p.sizes) === '[{"v":"1","ready":true},{"v":"2","ready":false}]' && p.photos[0] === 'ph2',
      `${scheme}: saved — collection, single 6,050,000, sizes 1 ready / 2 made, ph2 first`);
    // the catalog file the site gets
    await pg.click('[data-tab="settings"]'); await pg.waitForTimeout(300);
    const [dl] = await Promise.all([pg.waitForEvent('download'), pg.click('[data-sitecat]')]);
    const cat = JSON.parse(require('fs').readFileSync(await dl.path(), 'utf8'));
    const it = cat.items[0];
    ok(it.collection === p.collection && it.single === 6050000 && it.sizes.length === 2 && it.photos[0].id === 'ph2', `${scheme}: catalog item carries the options`);
    ok(cat.collections[3].name === 'باغ' && cat.collections[3].status === 'soon' && cat.prep.min === 10 && cat.prep.max === 14, `${scheme}: catalog carries collections and preparation 10–14`);
    ok(!JSON.stringify(cat).includes('1500000'), `${scheme}: no cost in the catalog`);
    await ctx.close();
  }
  ok(errors.length === 0, 'no console errors ' + errors.join(' | '));
  await b.close(); console.log(fail ? `${fail} failed` : 'all passed'); process.exit(fail ? 1 : 0);
})();
