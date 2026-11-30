// Whole-site audit: every page on phone (light/dark), iPad and laptop, full-page screenshots and automatic checks
// (overflow, clipped text, fonts under 12px, Latin digits, «·», colloquial words). Server simulated, shop open.
const { chromium, devices } = require('playwright');
const fs = require('fs');
const OUT = process.env.OUT || '/tmp/audit/site/'; fs.mkdirSync(OUT, { recursive: true });
const live = JSON.parse(fs.readFileSync(__dirname + '/../../site/data/catalog.json', 'utf8'));
const ears = live.items.filter(i => i.type === 'گوشواره').slice(0, 3), ring = live.items.find(i => i.type !== 'گوشواره');
// Decision 37: jewelry by kind, «برای فضا» for the rest; the ring is a signature piece; two policy texts switched on.
const JEW = ['انگشتر', 'گوشواره', 'گردنبند', 'دستبند', 'گل‌سینه', 'اکسسوری'];
live.items = live.items.map(i => i.category === 'جواهرات' || JEW.includes(i.category) ? { ...i, category: i.type || 'گوشواره' } : { ...i, category: 'برای فضا' });
const sample = { ...live, policy: { shipping: 'ارسال به سراسر ایران با پست پیشتاز. قطعه‌های آماده ۲ تا ۴ روز کاری پس از تأیید پرداخت ارسال می‌شوند.', packaging: 'هر قطعه در جعبهٔ سین‌ژین، با شناسنامه و راهنمای نگهداری.' }, collections: [{ id: 'ashna', name: 'آشنا', desc: 'نقره‌هایی که آشنا به نظر می‌رسند.', status: 'live' }, { id: 'nx', name: 'مجموعهٔ تازه', desc: '', status: 'soon' }], prep: { min: 10, max: 14 },
  items: live.items.map(i => ears.some(e => e.id === i.id) ? { ...i, collection: 'ashna', single: Math.round(i.price * 0.55 / 50000) * 50000, availability: 'available' }
    : i.id === ring.id ? { ...i, type: 'انگشتر', category: 'انگشتر', role: 'signature', dims: 'پهنای ۸ میلی‌متر', collection: 'ashna', sizes: [{ v: '52', ready: true }, { v: '56', ready: false }], availability: 'available' } : i) };
const me = { id: 'u1', phone: '09123456789', name: 'مریم کاظمی', birth: '1375/05/12', email: null };
const order = { id: 'o' + '0'.repeat(32).slice(1) + '1', code: '481203', status: 'await', times: {}, receipts: [], createdAt: new Date().toISOString(),
  items: [{ productId: ears[0].id, title: ears[0].title, kind: 'single', size: null, qty: 1, price: 1600000, made: false }, { productId: ring.id, title: ring.title, kind: 'pair', size: '56', qty: 1, price: ring.price, made: true }],
  subtotal: 1600000 + ring.price, shipping: 250000, total: 1850000 + ring.price, region: 'other', address: { recipient: 'مریم کاظمی', phone: '09123456789', city: 'اصفهان', address: 'خیابان چهارباغ، کوچهٔ سوم، پلاک ۱۲', postal: '8134567890' },
  pay: { card: '4111111111111111', sheba: 'IR062960000000100324200001', holder: 'نام آزمایشی', bank: 'ملت' } };
const issues = [];
async function check(pg, name) {
  const r = await pg.evaluate(() => {
    const out = [], vw = document.documentElement.clientWidth;
    if (document.documentElement.scrollWidth > vw + 1) out.push(`page wider than screen (${document.documentElement.scrollWidth} > ${vw})`);
    const COLLOQ = /(?:^|\s)(اومد|نیومد|میشه|می‌شه|اگه|تموم|بزنین)(?:\s|$|[،.؛])/;
    for (const el of document.querySelectorAll('body *')) {
      const cs = getComputedStyle(el); if (cs.display === 'none' || cs.visibility === 'hidden' || el.closest('[hidden],.sr')) continue;
      const rect = el.getBoundingClientRect(); if (!rect.width || !rect.height) continue;
      const own = [...el.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join('').trim();
      if (own) {
        const fs = parseFloat(cs.fontSize); if (fs < 11.5) out.push(`small font ${fs}px: «${own.slice(0, 30)}»`);
        if (/[0-9]/.test(own) && !el.closest('[dir=ltr],input,textarea,pre,code') && !/^[A-Za-z0-9 .@:_\-/&]+$/.test(own)) out.push(`Latin digits: «${own.slice(0, 40)}»`);
        if (own.includes('·')) out.push(`«·» in «${own.slice(0, 30)}»`);
        if (COLLOQ.test(own)) out.push(`colloquial: «${own.slice(0, 40)}»`);
        if ((cs.overflow === 'hidden' || cs.textOverflow === 'ellipsis' || cs.whiteSpace === 'nowrap') && el.scrollWidth > el.clientWidth + 2 && !el.closest('.slides,.chips,.catlinks')) out.push(`clipped text: «${own.slice(0, 30)}»`);
      }
      if (rect.right > vw + 1 && !['fixed', 'sticky'].includes(cs.position) && !el.closest('.slides,.thumbs,.chips,.catlinks,.mix-list,.rail,.stage-in,.story-in,[data-gallery]')) out.push(`off right edge: <${el.tagName.toLowerCase()} class="${el.className}"> ${Math.round(rect.right)}`);
    }
    return [...new Set(out)].slice(0, 20);
  });
  for (const x of r) issues.push(`${name}: ${x}`);
}
(async () => {
  const b = await chromium.launch(), errors = [];
  const DEV = [['phone-light', devices['iPhone 14'], 'light'], ['phone-dark', devices['iPhone 14'], 'dark'], ['ipad', devices['iPad Pro 11'], 'light'], ['laptop', { viewport: { width: 1366, height: 860 } }, 'light']];
  for (const [tag, dev, scheme] of DEV.filter(d => !process.env.ONLY || process.env.ONLY.split(',').includes(d[0]))) {   // ONLY=phone-light,laptop
    const ctx = await b.newContext({ ...dev, colorScheme: scheme });
    await ctx.route('**/site/data/catalog.json', r => r.fulfill({ json: sample }));
    if (process.env.BRAND) await ctx.route('**/site/data/site.json', r => {
      const s = JSON.parse(fs.readFileSync(__dirname + '/../../site/data/site.json', 'utf8')), ph = live.items.flatMap(i => i.photos.map(p => typeof p === 'string' ? p : p.url || p.small)).filter(Boolean);
      const at = k => ph[k % ph.length];
      s.brand = { ...s.brand, hero: at(1), ashna: { ...s.brand.ashna, photos: [at(4), at(6), at(8)] }, process: s.brand.process.map((x, k) => ({ ...x, photo: at(k + 2) })),
        style: [{ photo: at(0), caption: 'قرار دوستانه' }, { photo: at(3), caption: 'محیط کار' }, { photo: at(5), caption: 'مهمانی شبانه' }], about: [at(7), at(9)], packaging: at(10) };
      r.fulfill({ json: s }); });
    await ctx.route(/supabase\.co/, r => { const fn = r.request().url().split('/rpc/')[1];
      if (fn === 'shop_terms') return r.fulfill({ json: { open: true, ship: { tehran: 150000, other: 250000, freeOver: 30000000 } } });
      if (fn === 'shop_me') return r.fulfill({ json: me });
      if (fn === 'shop_orders') return r.fulfill({ json: [order] });
      if (fn === 'seenzhin_track') return r.fulfill({ json: { title: 'انگشتر ماه', stage: 'making', due: Date.now() + 9 * 864e5, at: { request: Date.now() - 6 * 864e5, deposit: Date.now() - 4 * 864e5, making: Date.now() - 864e5 } } });
      return r.fulfill({ json: true }); });
    await ctx.addInitScript(([c]) => { try { localStorage.setItem('sz.token', JSON.stringify('t')); localStorage.setItem('sz.cart', JSON.stringify(c)); } catch {} },
      [[{ id: ears[0].id, kind: 'single', size: '', qty: 1 }, { id: ring.id, kind: 'pair', size: '56', qty: 1 }]]);
    const pg = await ctx.newPage(); pg.on('pageerror', e => errors.push(tag + ': ' + e.message)); pg.on('console', m => m.type() === 'error' && errors.push(tag + ': ' + m.text()));
    const P = [['01-home', '#/'], ['02-shop', '#/shop'], ['03-product-ring', `#/p/${ring.id}`], ['04-product-earring', `#/p/${ears[0].id}`], ['05-collections', '#/collections'], ['06-collection', '#/collection/ashna'],
      ['07-mix', `#/mix?c=ashna&a=${ears[0].id}&b=${ears[1].id}`], ['08-custom', '#/custom'], ['09-saved', '#/saved'], ['10-about', '#/about'], ['11-care', '#/care'], ['12-contact', '#/contact'],
      ['13-account', '#/account'], ['14-cart', '#/cart'], ['15-checkout', '#/checkout'], ['16-order', `#/order/${order.id}`], ['17-notfound', '#/xyz'], ['18-track', '#/track/tabcdefghijklmnop']];
    for (const [name, hash] of P.filter(x => !process.env.PAGES || process.env.PAGES.split(',').some(k => x[0].includes(k)))) {   // PAGES=home,custom
      await pg.goto('http://localhost:8771/site/' + hash); await pg.waitForTimeout(name === '01-home' ? 1600 : 900);
      // Full-page shots: load the lazy photos first, so nothing below the fold is an empty box.
      // (Chromium paints lazy photos only once they have been scrolled into view.)
      const H = await pg.evaluate(() => document.documentElement.scrollHeight);
      for (let y = 0; y < H; y += 600) { await pg.evaluate(v => scrollTo(0, v), y); await pg.waitForTimeout(120); }
      await pg.evaluate(() => scrollTo(0, 0)); await pg.waitForTimeout(400);
      await check(pg, `${tag}-${name}`); await pg.screenshot({ path: `${OUT}${tag}-${name}.png`, fullPage: true });
    }
    await ctx.close();
  }
  await b.close();
  console.log('ERRORS', errors.length ? [...new Set(errors)].join('\n') : 'none');
  console.log('ISSUES ' + issues.length + '\n' + issues.join('\n'));
})();
