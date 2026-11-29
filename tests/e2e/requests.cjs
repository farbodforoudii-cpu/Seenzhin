// Requests from the website arrive through sync; each becomes an order, an invoice or an answer, or goes to spam.
const { chromium } = require('playwright');
const OUT = process.env.OUT || '/tmp/seenzhin-shots/';
require('fs').mkdirSync(OUT, { recursive: true });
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
      const db = await new Promise(r => { const q = indexedDB.open('seenzhin', 7); q.onsuccess = () => r(q.result); });
      const put = (s, o, k) => new Promise(r => { const t = db.transaction(s, 'readwrite'); k ? t.objectStore(s).put(o, k) : t.objectStore(s).put(o); t.oncomplete = r; });
      await put('kv', { prices: { silver: 150000 }, pricesAt: { silver: Date.now() }, suppliers: { silver: 'self', gold: 'self', bronze: 'workshop' },
        factors: { jewelry: { designed: 2.8 }, panel: {}, volume: {} }, markup: 2, rounding: 100000, brand: {} }, 'settings');
      const now = Date.now();
      await put('products', { id: 'p1', title: 'گوشوارهٔ آزمایشی', cat: 'jewelry', sub: 'گوشواره', level: 'designed', material: 'silver', weight: 10, invoice: 1500000, stone: 0, photos: [], createdAt: now, updatedAt: now, approved: { price: 7200000, at: now }, stock: 2, stockAt: 0 });
      const t = m => new Date(now - m * 60000).toISOString(), base = { kind: 'request', v: 1, source: 'site', status: 'new', budget: '' };
      await put('requests', { ...base, id: 'r1', type: 'custom', name: 'مشتری الف', phone: '09120000001', insta: '', message: 'نوع: جواهر\nفلز: نقره\nطرح: انگشتر با حروف نام', createdAt: t(30) });
      await put('requests', { ...base, id: 'r2', type: 'buy', productId: 'p1', name: 'مشتری ب', phone: '', insta: 'test.buyer', message: 'این گوشواره را می‌خواهم', createdAt: t(20) });
      await put('requests', { ...base, id: 'r3', type: 'question', name: 'مشتری ج', phone: '09120000003', insta: '', message: 'ارسال به شیراز دارید؟', createdAt: t(10) });
      await put('requests', { ...base, id: 'r4', type: 'question', name: 'هرز', phone: '09120000004', insta: '', message: 'تبلیغ', createdAt: t(5) });
    });
    await pg.reload(); await pg.waitForTimeout(900);
    ok(await pg.locator('.todo', { hasText: /۴.? درخواست تازه از سایت/ }).count() === 1, scheme + ': home says 4 new requests');
    await pg.click('.todo >> text=درخواست تازه از سایت'); await pg.waitForTimeout(500);
    ok(await pg.locator('[data-rview]').count() === 4, scheme + ': inbox lists 4');
    await pg.screenshot({ path: `${OUT}req-inbox-${scheme}.png` });
    // spam
    await pg.click('[data-rview="r4"]'); await pg.waitForTimeout(300); await pg.click('[data-rmore]'); await pg.click('[data-rstatus="spam"]'); await pg.waitForTimeout(400);
    ok(await pg.locator('[data-rview="r4"]').count() === 0, scheme + ': spam disappears');
    // custom → order prefilled
    await pg.click('[data-rview="r1"]'); await pg.waitForTimeout(300);
    await pg.screenshot({ path: `${OUT}req-custom-${scheme}.png` });
    await pg.click('[data-rmain="order"]'); await pg.waitForTimeout(300);
    ok(await pg.inputValue('[data-otext="cname"]') === 'مشتری الف' && await pg.inputValue('[data-otext="cphone"]') === '09120000001', scheme + ': order has the customer');
    await pg.click('[data-osave]'); await pg.waitForTimeout(500);
    // buy → invoice with the product
    await pg.click('[data-rview="r2"]'); await pg.waitForTimeout(300);
    await pg.screenshot({ path: `${OUT}req-buy-${scheme}.png` });
    await pg.click('[data-rmain="invoice"]'); await pg.waitForTimeout(400);
    ok(await pg.locator('.calcbox', { hasText: 'گوشوارهٔ آزمایشی' }).count() === 1, scheme + ': invoice has the product');
    await pg.click('[data-ifull]'); await pg.click('[data-isave]'); await pg.waitForTimeout(1000); await pg.click('[data-back]'); await pg.waitForTimeout(300);
    // question → answered
    await pg.click('[data-sv="ord"]').catch(() => {}); await pg.waitForTimeout(300);
    await pg.click('[data-rview="r3"]'); await pg.waitForTimeout(300); await pg.click('[data-rmain="answered"]'); await pg.waitForTimeout(400);
    const R = await pg.evaluate(() => new Promise(r => { const q = indexedDB.open('seenzhin', 7); q.onsuccess = () => { const g = q.result.transaction('requests').objectStore('requests').getAll(); g.onsuccess = () => r(Object.fromEntries(g.result.map(x => [x.id, x]))); }; }));
    ok(R.r1.status === 'order' && R.r1.orderId && R.r2.status === 'invoice' && R.r2.invoiceId && R.r3.status === 'answered' && R.r4.status === 'spam', scheme + ': statuses ' + ['r1', 'r2', 'r3', 'r4'].map(k => R[k].status).join(','));
    ok(await pg.locator('.todo', { hasText: 'درخواست تازه' }).count() === 0, scheme + ': no new requests left');
    await ctx.close();
  }
  ok(!errors.length, 'no console errors ' + errors.join('; '));
  await b.close();
})();
