// Whole-app audit: every tab and the main sheets, phone light/dark + iPad, full-page screenshots, and automatic checks:
// horizontal overflow, clipped text, fonts under 12px, Latin digits in visible text, «·», colloquial words.
// Run: python3 -m http.server 8771, then OUT=/tmp/audit/app/ NODE_PATH=$(npm root -g) node tests/e2e/audit.cjs
const { chromium } = require('playwright');
const OUT = process.env.OUT || '/tmp/audit/app/'; require('fs').mkdirSync(OUT, { recursive: true });
const issues = [];
async function check(pg, name) {
  const r = await pg.evaluate(() => {
    const out = [], vw = document.documentElement.clientWidth;
    if (document.documentElement.scrollWidth > vw + 1) out.push(`page wider than screen (${document.documentElement.scrollWidth} > ${vw})`);
    const COLLOQ = /(?:^|\s)(اومد|نیومد|میشه|می‌شه|اگه|تموم|بزنین|رو\s(?:بزن|ببین))(?:\s|$|[،.؛])/;
    for (const el of document.querySelectorAll('body *')) {
      const cs = getComputedStyle(el); if (cs.display === 'none' || cs.visibility === 'hidden') continue;
      const rect = el.getBoundingClientRect(); if (!rect.width || !rect.height) continue;
      const own = [...el.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join('').trim();
      if (own) {
        const fs = parseFloat(cs.fontSize); if (fs < 11.5) out.push(`small font ${fs}px: «${own.slice(0, 30)}»`);
        if (/[0-9]/.test(own) && !el.closest('.ltr,[dir=ltr],input,textarea,code,pre,.fp') && !/^[A-Za-z0-9 .@:_\-/]+$/.test(own)) out.push(`Latin digits: «${own.slice(0, 40)}»`);
        if (own.includes('·')) out.push(`«·» in «${own.slice(0, 30)}»`);
        if (COLLOQ.test(own)) out.push(`colloquial: «${own.slice(0, 40)}»`);
        if ((cs.overflow === 'hidden' || cs.textOverflow === 'ellipsis' || cs.whiteSpace === 'nowrap') && el.scrollWidth > el.clientWidth + 2) out.push(`clipped text: «${own.slice(0, 30)}»`);
      }
      if (rect.right > vw + 1 && cs.position !== 'fixed' && !el.closest('.chips.scroll,.picker,.scroll,[data-gallery]')) out.push(`off right edge: <${el.tagName.toLowerCase()} class="${el.className}"> ${Math.round(rect.right)}`);
    }
    return [...new Set(out)].slice(0, 25);
  });
  for (const x of r) issues.push(`${name}: ${x}`);
}
const shot = async (pg, name, full = true) => { await pg.waitForTimeout(350); await check(pg, name); await pg.screenshot({ path: OUT + name + '.png', fullPage: full }); };
const sheetShot = async (pg, name) => { await pg.waitForTimeout(450); await check(pg, name); await pg.screenshot({ path: OUT + name + '.png' });
  await pg.evaluate(() => { const p = document.querySelector('#sheet .panel'); if (p) p.scrollTop = p.scrollHeight; }); await pg.waitForTimeout(200); await pg.screenshot({ path: OUT + name + '-end.png' }); };
(async () => {
  const b = await chromium.launch(), errors = [];
  for (const [tag, vp, scheme] of [['phone-light', { width: 390, height: 844 }, 'light'], ['phone-dark', { width: 390, height: 844 }, 'dark'], ['ipad', { width: 1024, height: 1366 }, 'light']]) {
    const ctx = await b.newContext({ viewport: vp, colorScheme: scheme, locale: 'fa-IR', serviceWorkers: 'block' });
    const pg = await ctx.newPage();
    await pg.route('**/hesab-man/data/prices.json', r => r.fulfill({ json: { at: '2026-11-26T18:25:35Z', now: { silver: { p: 420760 }, gold: { p: 25797800 } } } }));
    pg.on('console', m => m.type() === 'error' && errors.push(tag + ': ' + m.text())); pg.on('pageerror', e => errors.push(tag + ' pageerror: ' + e.message));
    await pg.goto('http://localhost:8771/'); await pg.waitForTimeout(400);
    await pg.evaluate(async () => {
      const db = await new Promise(r => { const q = indexedDB.open('seenzhin', 8); q.onsuccess = () => r(q.result); });
      const put = (s, o, k) => new Promise(r => { const t = db.transaction(s, 'readwrite'); k ? t.objectStore(s).put(o, k) : t.objectStore(s).put(o); t.oncomplete = r; });
      const photo = async (h1, h2) => { const c = document.createElement('canvas'); c.width = c.height = 600; const g = c.getContext('2d'); const gr = g.createRadialGradient(300, 260, 30, 300, 300, 420);
        gr.addColorStop(0, h1); gr.addColorStop(1, h2); g.fillStyle = gr; g.fillRect(0, 0, 600, 600); g.strokeStyle = '#d9d6d0'; g.lineWidth = 34; g.beginPath(); g.arc(300, 320, 120, 0, 7); g.stroke(); return new Promise(r => c.toBlob(r, 'image/jpeg', .8)); };
      await put('photos', { id: 'ph1', blob: await photo('#55524d', '#1e1d1b') }); await put('photos', { id: 'ph2', blob: await photo('#a88a66', '#3b2f22') }); await put('photos', { id: 'ph3', blob: await photo('#8aa394', '#2b3a31') });
      const now = Date.now(), day = 864e5, iso = t => new Date(t).toISOString();
      await put('kv', { prices: { silver: 150000, gold: null }, pricesAt: { silver: now, gold: null }, suppliers: { silver: 'self', gold: 'self', bronze: 'workshop' },
        factors: { jewelry: { simple: 2.2, designed: 2.8, special: 3.5 }, panel: { simple: null, designed: 2.6, special: null }, volume: { simple: 2, designed: 2, special: 3 } }, markup: 1.3, rounding: 100000,
        brand: { instagram: 'seenzhin.studio', phone: '09120000000', thanks: 'از انتخاب شما سپاسگزاریم' },
        collections: [{ id: 'ashna', name: 'آشنا', desc: 'نقره‌هایی که آشنا به نظر می‌رسند.', status: 'live' }, { id: 'nx', name: 'مجموعهٔ تازه', desc: '', status: 'soon' }], prep: { min: 10, max: 14 },
        shop: { open: true, card: '4111111111111111', sheba: 'IR062960000000100324200001', holder: 'نام آزمایشی', bank: 'ملت', shipTehran: 150000, shipOther: 250000, freeOver: 30000000 } }, 'settings');
      const P = [
        { id: 'p1', title: 'انگشتر موج', role: 'signature', dims: 'پهنای ۸ میلی‌متر', cat: 'jewelry', sub: 'انگشتر', level: 'designed', material: 'silver', weight: 12, invoice: 1500000, photos: ['ph1', 'ph3'], approved: { price: 7900000, at: now }, onSite: true, collection: 'ashna', sizes: [{ v: '52', ready: true }, { v: '56', ready: false }], stock: 2, stockAt: 0, desc: 'انگشتر نقرهٔ دست‌ساز با موج' },
        { id: 'p2', title: 'تندیس رقصنده', cat: 'statue', sub: 'تندیس', level: 'special', material: 'bronze', invoice: 12000000, photos: ['ph2'], approved: { price: 36000000, at: now }, stock: 1, stockAt: 0 },
        { id: 'p4', title: 'گوشوارهٔ قطره', role: 'entry', clasp: 'قفل میخی', cat: 'jewelry', sub: 'گوشواره', level: 'simple', material: 'silver', weight: 6, invoice: 600000, photos: ['ph3'], approved: { price: 2900000, at: now }, single: 1600000, onSite: true, collection: 'ashna', stock: 3, stockAt: 0 },
        { id: 'p5', title: 'گل‌سینهٔ قدیمی', cat: 'jewelry', sub: 'سنجاق', level: 'simple', material: 'silver', weight: 9, invoice: 700000, photos: [], approved: { price: 3900000, at: now } },
        { id: 'p3', title: 'تابلوی باغ', cat: 'panel', sub: 'متوسط', level: 'designed', material: 'silver', weight: 40, invoice: null, w: 30, h: 40, photos: [], approved: null },
      ];
      for (const [i, p] of P.entries()) await put('products', Object.assign({ note: '', stone: null, createdAt: now - 20 * day - i * 1000, updatedAt: now }, p));
      await put('customers', { id: 'c1', name: 'مینا آزمایشی', phone: '09120000001', createdAt: now - 10 * day });
      await put('invoices', { id: 'i1', no: '1405-001', date: now - 5 * day, paidAt: now - 5 * day, items: [{ productId: 'p4', title: 'گوشوارهٔ قطره', price: 2900000, listPrice: 2900000 }], shipping: 150000, paid: 3050000, customer: { name: 'مینا آزمایشی', phone: '09120000001' }, customerId: 'c1', note: '' });
      await put('invoices', { id: 'i2', no: '1405-002', date: now - 2 * day, items: [{ productId: 'p2', title: 'تندیس رقصنده', price: 36000000, listPrice: 36000000 }], paid: 10000000, customer: { name: 'آرش نمونه', phone: '09120000002' }, note: '' });
      await put('expenses', { id: 'x0', cat: 'rent', amount: 5000000, date: now - 3 * day, monthly: true, note: 'کارگاه' });
      await put('expenses', { id: 'x1', cat: 'metal', amount: 4200000, date: now - 6 * day, note: 'نقره' });
      const base = { kind: 'request', v: 1, source: 'site', budget: '', insta: '' };
      await put('requests', { ...base, id: 'r1', type: 'custom', status: 'new', name: 'سارا نمونه', phone: '09120000003', message: 'نوع: جواهر\nفلز: نقره\nطرح: گردنبند با نام', createdAt: iso(now - 3600e3) });
      await put('requests', { ...base, id: 'o1', type: 'order', status: 'new', stage: 'await', code: '481203', customerId: 'u1', name: 'مریم کاظمی', phone: '09123456789', productId: 'p1', message: 'سفارش 481203',
        items: [{ productId: 'p1', title: 'انگشتر موج', kind: 'pair', size: '56', qty: 1, price: 7900000, made: true }, { productId: 'p4', title: 'گوشوارهٔ قطره', kind: 'single', size: null, qty: 1, price: 1600000, made: false }],
        subtotal: 9500000, shipping: 250000, total: 9750000, region: 'other', address: { recipient: 'مریم کاظمی', phone: '09123456789', city: 'اصفهان', address: 'خیابان چهارباغ، کوچهٔ سوم، پلاک ۱۲', postal: '8134567890' }, note: 'برای هدیه است', createdAt: iso(now - 7200e3), updatedAt: iso(now - 7200e3) });
      await put('receipts', { id: 'f1', kind: 'receipt', orderId: 'o1', code: '481203', amount: 9750000, ref: '889911', image: c0(), total: 9750000, at: iso(now - 1800e3) });
      function c0() { const c = document.createElement('canvas'); c.width = 300; c.height = 500; const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, 300, 500); g.fillStyle = '#333'; g.font = '20px sans-serif'; g.fillText('Receipt 9,750,000', 30, 80); return c.toDataURL('image/jpeg', .7); }
      await put('signals', { id: 'sg1', day: iso(now).slice(0, 10), counts: { p1: { view: 14, save: 2, ask: 1, cart: 3, checkout: 2 }, p4: { view: 6, cart: 1 } } });
    });
    await pg.reload(); await pg.waitForTimeout(1300);
    await shot(pg, `${tag}-1-home`);
    await pg.click('[data-tab="sales"]'); await shot(pg, `${tag}-2-sales-inv`);
    await pg.click('[data-sv="ord"]'); await shot(pg, `${tag}-3-sales-ord`);
    await pg.click('[data-sv="cust"]'); await shot(pg, `${tag}-4-sales-cust`);
    await pg.click('[data-tab="money"]'); await shot(pg, `${tag}-5-money`);
    await pg.click('[data-tab="analysis"]'); await shot(pg, `${tag}-6-analysis`);
    await pg.click('[data-tab="settings"]'); await shot(pg, `${tag}-7-settings`);
    // Decision 37: close-ups of the new parts (after the entrance animation).
    const part = async (sel, name) => { const l = pg.locator(sel).first(); await l.scrollIntoViewIfNeeded(); await pg.waitForTimeout(900); await l.screenshot({ path: OUT + `${tag}-${name}.png` }); };
    await part('.group:has([data-polon])', '7b-policy');
    await pg.click('[data-tab="analysis"]'); await part('.group.funnel', '6b-funnel');
    // sheets
    await pg.click('[data-tab="sales"]'); await pg.click('[data-sv="ord"]'); await pg.waitForTimeout(300);
    await pg.click('[data-soview="o1"]'); await sheetShot(pg, `${tag}-8-siteorder`); await pg.click('#sheet [data-back]');
    await pg.click('[data-rview="r1"]').catch(() => {}); await sheetShot(pg, `${tag}-9-request`); await pg.click('#sheet [data-back]').catch(() => {});
    await pg.click('[data-tab="home"]'); await pg.waitForTimeout(300);
    // Decision 37: the site-ready checklist, from «کارهای امروز».
    if (await pg.locator('[data-todomore]').count()) await pg.click('[data-todomore]');
    await pg.click('[data-act="launch"]'); await pg.waitForSelector('#sheet .launch'); await sheetShot(pg, `${tag}-12-launch`);
    await pg.click('#sheet [data-lmark="test"]'); await pg.waitForTimeout(300);
    if (!(await pg.locator('#sheet .lstep.done [data-lmark="test"]').count())) issues.push(`${tag}: launch step not ticked by hand`);
    await pg.click('#sheet [data-lmark="test"]'); await pg.waitForTimeout(200);
    // Brand photos (decision 37): from the checklist, add one to «عکس اصلی صفحهٔ اول».
    await pg.click('#sheet [data-act="brand"]'); await pg.waitForSelector('#sheet .bslot');
    const jpg = await pg.evaluate(() => { const c = document.createElement('canvas'); c.width = 800; c.height = 1000; const g = c.getContext('2d'); g.fillStyle = '#8aa394'; g.fillRect(0, 0, 800, 1000); return c.toDataURL('image/jpeg').split(',')[1]; });
    await pg.setInputFiles('#sheet [data-bphoto="hero"]', { name: 'hero.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(jpg, 'base64') });
    await pg.waitForTimeout(700); await sheetShot(pg, `${tag}-13-brand`);
    const hero = await pg.evaluate(() => new Promise(r => { const q = indexedDB.open('seenzhin', 8); q.onsuccess = () => { const g = q.result.transaction('kv').objectStore('kv').get('settings'); g.onsuccess = () => r(((g.result || {}).brandPhotos || {}).hero || []); }; }));
    if (hero.length !== 1) issues.push(`${tag}: brand photo not saved (${hero.length})`);
    await pg.click('#sheet [data-back]').catch(() => {});
    await pg.click('[data-edit="p1"]'); await sheetShot(pg, `${tag}-10-product`);
    // Decision 37: the piece certificate from «بیشتر».
    await pg.click('#sheet [data-more]'); await pg.click('#sheet [data-cert]'); await pg.waitForSelector('#sheet .inv-img', { timeout: 8000 }); await sheetShot(pg, `${tag}-11-certificate`);
    await pg.click('#sheet [data-back]').catch(() => {}); await pg.waitForTimeout(300); await pg.click('#sheet [data-back]').catch(() => {});
    // «سنجاق» became «گل‌سینه» once (decision 37).
    const sub5 = await pg.evaluate(() => new Promise(r => { const q = indexedDB.open('seenzhin', 8); q.onsuccess = () => { const g = q.result.transaction('products').objectStore('products').get('p5'); g.onsuccess = () => r(g.result && g.result.sub); }; }));
    if (sub5 !== 'گل‌سینه') issues.push(`${tag}: old type not renamed (${sub5})`);
    // Decision 37: everything on the site — the one-time pass put the products that were off (p3) on the site.
    const on3 = await pg.evaluate(() => new Promise(r => { const q = indexedDB.open('seenzhin', 8); q.onsuccess = () => { const g = q.result.transaction('products').objectStore('products').get('p3'); g.onsuccess = () => r(g.result && g.result.onSite); }; }));
    if (on3 !== true) issues.push(`${tag}: products not put on the site once (${on3})`);
    await ctx.close();
  }
  await b.close();
  console.log('ERRORS', errors.length ? errors.join('\n') : 'none');
  console.log('ISSUES ' + issues.length + '\n' + issues.join('\n'));
})();
