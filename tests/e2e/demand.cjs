// The analysis tab's «سایت، ۳۰ روز»: views, saves, questions and sales per product; «پربازدید، بی‌فروش».
const { chromium } = require('playwright');
const OUT = process.env.OUT || '/tmp/seenzhin-shots/';
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
(async () => {
  const b = await chromium.launch(), errors = [];
  for (const scheme of ['light', 'dark']) {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, colorScheme: scheme, locale: 'fa-IR', serviceWorkers: 'block', deviceScaleFactor: 2 });
    const pg = await ctx.newPage();
    await pg.route('**/hesab-man/data/prices.json', r => r.fulfill({ json: { at: '2026-11-26T18:25:35Z', now: { silver: { p: 150000 } } } }));
    pg.on('pageerror', e => errors.push(e.message)); pg.on('console', m => m.type() === 'error' && errors.push(m.text()));
    await pg.goto('http://localhost:8771/'); await pg.waitForTimeout(400);
    await pg.evaluate(async () => {
      const db = await new Promise(r => { const q = indexedDB.open('seenzhin', 8); q.onsuccess = () => r(q.result); });
      const put = (s, o, k) => new Promise(r => { const t = db.transaction(s, 'readwrite'); k ? t.objectStore(s).put(o, k) : t.objectStore(s).put(o); t.oncomplete = r; });
      await put('kv', { prices: { silver: 150000 }, pricesAt: { silver: Date.now() }, suppliers: { silver: 'self', gold: 'self', bronze: 'workshop' }, factors: { jewelry: { designed: 2.8 }, panel: {}, volume: {} }, markup: 2, rounding: 100000, brand: {} }, 'settings');
      const now = Date.now(), base = { cat: 'jewelry', sub: 'گوشواره', level: 'designed', material: 'silver', weight: 10, invoice: 1500000, stone: 0, photos: [], createdAt: now - 40 * 864e5, updatedAt: now, approved: { price: 7200000, at: now }, stock: 3, stockAt: 0, onSite: true };
      await put('products', { ...base, id: 'a', title: 'گوشوارهٔ پربازدید' });
      await put('products', { ...base, id: 'b', title: 'گوشوارهٔ فروخته' });
      const day = o => new Date(now - o * 864e5).toISOString().slice(0, 10);
      await put('signals', { id: day(1), kind: 'signal', day: day(1), counts: { a: { view: 9, ask: 2 }, b: { view: 3, save: 1 } } });
      await put('signals', { id: day(0), kind: 'signal', day: day(0), counts: { a: { view: 6, save: 1 } } });
      await put('invoices', { id: 'i1', no: '1405-001', date: now - 864e5, paidAt: now - 864e5, items: [{ productId: 'b', title: 'گوشوارهٔ فروخته', price: 7200000 }], paid: 7200000, customer: { name: '' }, note: '' });
    });
    await pg.reload(); await pg.waitForTimeout(900);
    await pg.click('[data-tab="analysis"]'); await pg.waitForTimeout(800);
    const box = pg.locator('.stitle', { hasText: 'سایت، ۳۰ روز' });
    ok(await box.count() === 1, scheme + ': section shows');
    const txt = (await pg.locator('#view').innerText()).replace(/[⁦⁩]/g, '');
    ok(/گوشوارهٔ پربازدید[\s\S]*۱۵ بازدید، ۱ ذخیره، ۲ پرسش، ۰ فروش/.test(txt), scheme + ': first product 15 views, 1 save, 2 questions, 0 sold');
    ok(/۳ بازدید، ۱ ذخیره، ۱ فروش/.test(txt), scheme + ': second product 3 views, 1 sale');
    ok(await pg.locator('.st', { hasText: 'پربازدید، بی‌فروش' }).count() === 1, scheme + ': one flagged «پربازدید، بی‌فروش»');
    await box.scrollIntoViewIfNeeded(); await pg.evaluate(() => scrollBy(0, -80)); await pg.waitForTimeout(200);
    await pg.screenshot({ path: `${OUT}demand-${scheme}.png` });
    await ctx.close();
  }
  ok(!errors.length, 'no console errors ' + errors.join('; '));
  await b.close();
})();
