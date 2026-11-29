// The showcase on a phone: where the first product starts, light and dark (before/after screenshots).
const { chromium } = require('playwright');
const OUT = process.env.OUT || '/tmp/seenzhin-shots/', TAG = process.env.TAG || 'now';
(async () => {
  const b = await chromium.launch(), errors = [];
  for (const scheme of ['light', 'dark']) {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, colorScheme: scheme, locale: 'fa-IR', serviceWorkers: 'block', deviceScaleFactor: 2 });
    const pg = await ctx.newPage();
    await pg.route('**/hesab-man/data/prices.json', r => r.fulfill({ json: { at: '2026-11-26T18:25:35Z', now: { silver: { p: 420000 } } } }));
    pg.on('pageerror', e => errors.push(e.message)); pg.on('console', m => m.type() === 'error' && errors.push(m.text()));
    await pg.goto('http://localhost:8771/'); await pg.waitForTimeout(400);
    await pg.evaluate(async () => {
      const db = await new Promise(r => { const q = indexedDB.open('seenzhin', 7); q.onsuccess = () => r(q.result); });
      const put = (s, o, k) => new Promise(r => { const t = db.transaction(s, 'readwrite'); k ? t.objectStore(s).put(o, k) : t.objectStore(s).put(o); t.oncomplete = r; });
      await put('kv', { prices: { silver: 150000 }, pricesAt: { silver: Date.now() - 9 * 864e5 }, suppliers: { silver: 'self', gold: 'self', bronze: 'workshop' },
        factors: { jewelry: { simple: 2.2, designed: 2.8, special: 3.5 }, panel: { special: 3 }, volume: { special: 3 } }, markup: 2, rounding: 100000, brand: {} }, 'settings');
      const now = Date.now(), base = { stone: 0, photos: [], createdAt: now, updatedAt: now, stock: 1, stockAt: 0 };
      const P = [['g1', 'گوشوارهٔ اشک', 'jewelry', 'گوشواره', 'designed', 'silver', 10, 1500000], ['g2', 'گوشوارهٔ تاجی', 'jewelry', 'گوشواره', 'designed', 'silver', 14, 2000000],
        ['t1', 'تابلوی آزمایشی', 'panel', 'بزرگ', 'special', 'silver', 100, 20000000], ['s1', 'مجسمهٔ آزمایشی', 'statue', 'مجسمه', 'special', 'bronze', null, 15000000]];
      for (const [id, title, cat, sub, level, material, weight, invoice] of P) await put('products', { ...base, id, title, cat, sub, level, material, weight, invoice, approved: { price: 10000000, at: now } });
      await put('requests', { id: 'r1', kind: 'request', type: 'question', name: 'آزمایشی', phone: '09120000001', message: 'سؤال', status: 'new', createdAt: new Date().toISOString() });
    });
    await pg.reload(); await pg.waitForTimeout(1200);
    const y = await pg.evaluate(() => { const c = document.querySelector('.pcard'); return c ? Math.round(c.getBoundingClientRect().top) : null; });
    console.log(scheme, 'first product starts at', y, 'px (screen is 844)');
    await pg.screenshot({ path: `${OUT}home-${TAG}-${scheme}.png` });
    await ctx.close();
  }
  console.log('errors', errors); await b.close();
})();
