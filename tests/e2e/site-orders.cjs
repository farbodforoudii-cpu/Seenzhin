// App side of decision 34: payment settings (card, Sheba, shipping, the switch) and site orders: receipt → «پرداخت تأیید شد»
// (invoice with the order's pieces) → preparing → sent with tracking code → delivered. Test card number only.
const { chromium } = require('playwright');
const OUT = process.env.OUT || '/tmp/seenzhin-shots/';
require('fs').mkdirSync(OUT, { recursive: true });
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
// a tiny receipt image
const IMG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
(async () => {
  const b = await chromium.launch(), errors = [];
  for (const scheme of ['light', 'dark']) {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, colorScheme: scheme, locale: 'fa-IR', serviceWorkers: 'block', deviceScaleFactor: 2 });
    const pg = await ctx.newPage();
    await pg.route('**/hesab-man/data/prices.json', r => r.fulfill({ json: { at: '2026-11-26T18:25:35Z', now: { silver: { p: 150000 } } } }));
    pg.on('pageerror', e => errors.push(e.message)); pg.on('console', m => m.type() === 'error' && errors.push(m.text()));
    await pg.goto('http://localhost:8771/'); await pg.waitForTimeout(400);
    await pg.evaluate(async img => {
      const db = await new Promise(r => { const q = indexedDB.open('seenzhin', 8); q.onsuccess = () => r(q.result); });
      const put = (s, o, k) => new Promise(r => { const t = db.transaction(s, 'readwrite'); k ? t.objectStore(s).put(o, k) : t.objectStore(s).put(o); t.oncomplete = r; });
      await put('kv', { prices: { silver: 150000 }, pricesAt: { silver: Date.now() }, suppliers: { silver: 'self', gold: 'self', bronze: 'workshop' },
        factors: { jewelry: { designed: 2.8 }, panel: {}, volume: {} }, markup: 2, rounding: 100000, brand: {} }, 'settings');
      const now = Date.now();
      await put('products', { id: 'p1', title: 'گوشوارهٔ آزمایشی', cat: 'jewelry', sub: 'گوشواره', level: 'designed', material: 'silver', weight: 10, invoice: 1500000, stone: 0, photos: [], createdAt: now, updatedAt: now, approved: { price: 7200000, at: now }, single: 4000000, stock: 2, stockAt: 0, onSite: true });
      const t = m => new Date(now - m * 60000).toISOString();
      await put('requests', { id: 'o1', kind: 'request', v: 1, type: 'order', source: 'site', status: 'new', stage: 'await', code: '481203', customerId: 'c1', name: 'مشتری آزمون', phone: '09120000009', insta: '', budget: '', productId: 'p1', message: 'سفارش 481203',
        items: [{ productId: 'p1', title: 'گوشوارهٔ آزمایشی', kind: 'single', size: null, qty: 1, price: 4000000, made: false }], subtotal: 4000000, shipping: 250000, total: 4250000, region: 'other',
        address: { recipient: 'مشتری آزمون', phone: '09120000009', city: 'شیراز', address: 'خیابان زند، کوچهٔ ۴، پلاک ۸', postal: '7134567890' }, note: 'برای هدیه', createdAt: t(40), updatedAt: t(40) });
      await put('receipts', { id: 'f1', kind: 'receipt', orderId: 'o1', code: '481203', amount: 4250000, ref: '889911', image: img, total: 4250000, at: t(10) });
    }, IMG);
    await pg.reload(); await pg.waitForTimeout(900);
    ok(await pg.locator('.todo', { hasText: 'سفارش سایت منتظر شماست' }).count() === 1, scheme + ': home: a site order waits');
    await pg.click('.todo >> text=سفارش سایت منتظر شماست'); await pg.waitForTimeout(500);
    ok(await pg.locator('[data-soview="o1"]', { hasText: 'فیش را بررسی کنید' }).count() === 1, scheme + ': list says «فیش را بررسی کنید»');
    await pg.screenshot({ path: `${OUT}so-list-${scheme}.png` });
    await pg.click('[data-soview="o1"]'); await pg.waitForTimeout(400);
    const sh = await pg.locator('#sheet').innerText();
    ok(sh.includes('فیش رسید') && sh.includes('با جمع سفارش یکی است') && sh.includes('شیراز') && sh.includes('لنگهٔ تک'), scheme + ': order sheet: receipt matches, address, single');
    await pg.screenshot({ path: `${OUT}so-review-${scheme}.png`, fullPage: true });
    // reject → rejected; undo
    await pg.click('[data-rmore]'); await pg.waitForTimeout(200); await pg.click('.more-menu [data-so="reject"]'); await pg.waitForTimeout(400);
    ok((await pg.locator('#sheet h2.q').innerText()) === 'فیش تأیید نشد', scheme + ': reject → «فیش تأیید نشد»');
    await pg.click('#undo button, [data-undo]').catch(() => {}); await pg.waitForTimeout(600);
    await pg.click('[data-soview="o1"]').catch(() => {}); await pg.waitForTimeout(400);
    ok((await pg.locator('#sheet h2.q').innerText()) === 'فیش رسید', scheme + ': undo brings «فیش رسید» back');
    // paid → invoice with the order
    await pg.click('.ed-foot [data-so="paid"]'); await pg.waitForTimeout(500);
    ok(await pg.locator('.calcbox', { hasText: 'لنگهٔ تک' }).count() >= 1, scheme + ': invoice has the piece as «لنگهٔ تک»');
    ok((await pg.locator('.inv-sum').innerText()).includes('۴٬۲۵۰٬۰۰۰'), scheme + ': invoice total = order total (with shipping)');
    await pg.screenshot({ path: `${OUT}so-invoice-${scheme}.png` });
    await pg.click('[data-isave]'); await pg.waitForTimeout(1000); await pg.click('[data-back]'); await pg.waitForTimeout(400);
    const q = await pg.evaluate(async () => { const db = await new Promise(r => { const x = indexedDB.open('seenzhin', 8); x.onsuccess = () => r(x.result); });
      const g = (s, k) => new Promise(r => { const t = db.transaction(s).objectStore(s).get(k); t.onsuccess = () => r(t.result); });
      const all = s => new Promise(r => { const t = db.transaction(s).objectStore(s).getAll(); t.onsuccess = () => r(t.result); });
      return { o: await g('requests', 'o1'), inv: (await all('invoices'))[0], cust: (await all('customers'))[0] }; });
    ok(q.o.stage === 'paid' && q.o.invoiceId === q.inv.id && q.inv.paid === 4250000 && q.inv.shipping === 250000, scheme + ': order paid, invoice paid in full with shipping');
    ok(q.cust && q.cust.phone && q.cust.name === 'مشتری آزمون', scheme + ': customer made from the order');
    // making → shipped (tracking) → delivered
    await pg.click('[data-soview="o1"]'); await pg.waitForTimeout(400);
    await pg.click('.ed-foot [data-so="making"]'); await pg.waitForTimeout(400);
    await pg.fill('[data-sotrack]', '123456789012345678901234'); await pg.click('.ed-foot [data-so="shipped"]'); await pg.waitForTimeout(400);
    ok((await pg.locator('#sheet').innerText()).includes('123456789012345678901234'), scheme + ': tracking code saved');
    await pg.screenshot({ path: `${OUT}so-shipped-${scheme}.png`, fullPage: true });
    await pg.click('.ed-foot [data-so="delivered"]'); await pg.waitForTimeout(400);
    ok((await pg.locator('#sheet h2.q').innerText()) === 'تحویل شد', scheme + ': delivered');
    await pg.click('[data-back]'); await pg.waitForTimeout(400);
    ok(await pg.locator('.todo', { hasText: 'سفارش سایت' }).count() === 0, scheme + ': nothing waits any more');
    // payment settings
    await pg.click('nav >> text=تنظیمات').catch(() => pg.click('[data-tab="settings"]')); await pg.waitForTimeout(500);
    await pg.locator('[data-payopen]').scrollIntoViewIfNeeded(); await pg.click('[data-payopen]'); await pg.waitForTimeout(300);
    ok((await pg.locator('[data-payopen]').getAttribute('aria-checked')) === 'false', scheme + ': switch stays off while details are missing');
    await pg.fill('[data-paytext="card"]', '4111 1111 1111 1112'); await pg.waitForTimeout(200);
    ok((await pg.locator('[data-payhint="card"]').innerText()).includes('درست نیست'), scheme + ': wrong card number flagged');
    await pg.fill('[data-paytext="card"]', '۴۱۱۱ ۱۱۱۱ ۱۱۱۱ ۱۱۱۱'); await pg.fill('[data-paytext="sheba"]', 'IR062960000000100324200001'); await pg.fill('[data-paytext="holder"]', 'نام آزمایشی');
    await pg.fill('[data-num="ship:tehran"]', '150000'); await pg.fill('[data-num="ship:other"]', '250000'); await pg.waitForTimeout(1600);
    await pg.click('[data-payopen]'); await pg.waitForTimeout(500);
    ok((await pg.locator('[data-payopen]').getAttribute('aria-checked')) === 'true', scheme + ': switch on once everything is filled');
    const st = await pg.evaluate(async () => { const db = await new Promise(r => { const x = indexedDB.open('seenzhin', 8); x.onsuccess = () => r(x.result); });
      return new Promise(r => { const t = db.transaction('kv').objectStore('kv').get('settings'); t.onsuccess = () => r(t.result.shop); }); });
    ok(st && st.open && st.card === '4111111111111111' && st.shipTehran === 150000 && st.shipOther === 250000 && st.sheba === 'IR062960000000100324200001', scheme + ': saved as the server expects (digits only)');
    await pg.locator('[data-payopen]').scrollIntoViewIfNeeded(); await pg.screenshot({ path: `${OUT}so-settings-${scheme}.png` });
    await ctx.close();
  }
  ok(!errors.length, 'no console errors ' + errors.join(' | '));
  await b.close();
})();
