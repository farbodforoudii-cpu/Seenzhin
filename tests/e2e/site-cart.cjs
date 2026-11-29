// Cart, checkout, card-to-card payment and receipt on the site (decision 34), against an in-memory copy of
// supabase/shop-orders.sql. Card number below is a test number, not a real account.
// Run: python3 -m http.server 8771 (repo root), then NODE_PATH=$(npm root -g) node tests/e2e/site-cart.cjs
const { chromium, devices } = require('playwright');
const fs = require('fs');
const OUT = process.env.OUT || '/tmp/seenzhin-site-shots/'; fs.mkdirSync(OUT, { recursive: true });
let fail = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fail++; };
const live = JSON.parse(fs.readFileSync(__dirname + '/../../site/data/catalog.json', 'utf8'));
const ear = live.items.find(i => i.type === 'گوشواره'), ring = live.items.find(i => i.type !== 'گوشواره');
const sample = { ...live, prep: { min: 10, max: 14 }, items: live.items.map(i => i === ear ? { ...i, single: Math.round(i.price * 0.55 / 50000) * 50000, availability: 'available' }
  : i === ring ? { ...i, type: 'انگشتر', sizes: [{ v: '52', ready: true }, { v: '56', ready: false }], availability: 'available' } : i) };
const SHIP = { tehran: 150000, other: 250000, freeOver: 0 };
const PAY = { card: '4111111111111111', sheba: 'IR062960000000100324200001', holder: 'نام آزمایشی', bank: 'بانک آزمایشی' };
let open = true, users, sessions, orders, receipts, calls;
const reset = () => { users = new Map(); sessions = new Map(); orders = []; receipts = []; calls = []; };
const view = o => { const R = receipts.filter(r => r.orderId === o.id), st = o.stage !== 'await' ? o.stage : R.length ? 'review' : 'await';
  return { ...o, status: st, times: {}, receipts: R.map(({ at, amount, ref }) => ({ at, amount, ref })), pay: st === 'await' ? PAY : null }; };
async function handle(route) {
  const fn = route.request().url().split('/rpc/')[1], a = JSON.parse(route.request().postData() || '{}'); calls.push(fn);
  const bad = m => route.fulfill({ status: 400, json: { message: m } }), good = j => route.fulfill({ json: j });
  const who = () => users.get(sessions.get(a.p_token));
  if (fn === 'shop_terms') return good({ open, ship: SHIP });
  if (fn === 'shop_signup') { const u = { id: 'u1', phone: '09123456789', name: a.p.name }; users.set(u.phone, u); const t = 'tok' + Math.random(); sessions.set(t, u.phone); return good({ token: t, me: u }); }
  if (fn === 'shop_me') { const u = who(); return u ? good(u) : bad('signed out'); }
  if (fn === 'shop_order') { const u = who(); if (!u) return bad('signed out'); const p = a.p;
    if (!/^\d{10}$/.test(p.address.postal)) return bad('bad postal');
    const items = p.items.map(it => { const s = sample.items.find(x => x.id === it.id); return { productId: it.id, title: s.title, kind: it.kind, size: it.size || null, qty: it.qty, price: it.kind === 'single' ? s.single : s.price, made: it.made }; });
    const sub = items.reduce((x, l) => x + l.price * l.qty, 0), ship = p.region === 'tehran' ? SHIP.tehran : SHIP.other;
    const o = { id: 'o' + '0'.repeat(31) + orders.length, code: '48' + String(1000 + orders.length), items, subtotal: sub, shipping: ship, total: sub + ship, region: p.region, address: p.address, note: p.note, createdAt: new Date().toISOString(), stage: 'await' };
    orders.push(o); return good({ order: view(o) }); }
  if (fn === 'shop_orders') { const u = who(); if (!u) return bad('signed out'); return good(orders.map(view).reverse()); }
  if (fn === 'shop_receipt') { const o = orders.find(x => x.id === a.p_order); if (!/^data:image\/jpeg;base64,/.test(a.p.image)) return bad('bad image');
    receipts.push({ orderId: o.id, amount: +a.p.amount, ref: a.p.ref, at: new Date().toISOString(), size: a.p.image.length }); return good({ order: view(o) }); }
  return route.fulfill({ status: 200, body: 'true' });
}
// A receipt screenshot to upload (a plain PNG).
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const fa = n => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '٬').replace(/\d/g, d => '۰۱۲۳۴۵۶۷۸۹'[d]);
(async () => {
  const b = await chromium.launch();
  for (const [dev, scheme] of [['iPhone 14', 'light'], ['iPhone 14', 'dark'], ['iPad Pro 11', 'light']]) {
    reset(); open = true;
    const tag = `${dev === 'iPhone 14' ? 'phone' : 'ipad'}-${scheme}`;
    const ctx = await b.newContext({ ...devices[dev], colorScheme: scheme, permissions: ['clipboard-read', 'clipboard-write'] });
    await ctx.route('**/site/data/catalog.json', r => r.fulfill({ json: sample }));
    await ctx.route(/supabase\.co/, handle);
    const pg = await ctx.newPage(); const errs = []; pg.on('pageerror', e => errs.push(e.message)); pg.on('console', m => m.type() === 'error' && !/400/.test(m.text()) && errs.push(m.text()));
    // earring: single into the cart
    await pg.goto(`http://localhost:8771/site/#/p/${ear.id}`); await pg.waitForTimeout(1300);
    ok(await pg.locator('.cart-link').isVisible(), `${tag}: cart icon shows when the shop is open`);
    await pg.locator('label.radio', { hasText: 'لنگهٔ تک' }).click(); await pg.waitForTimeout(300);
    await pg.locator('[data-addcart]:visible').first().click(); await pg.waitForTimeout(400);
    ok(await pg.locator('#cartCount').innerText() === '۱', `${tag}: «افزودن به سبد» → badge ۱`);
    ok(await pg.locator('.info a[href*="wa.me"]').count() >= 1, `${tag}: WhatsApp stays as a second button`);
    await pg.screenshot({ path: OUT + `cart-pdp-${tag}.png` });
    // ring: a size first
    await pg.goto(`http://localhost:8771/site/#/p/${ring.id}`); await pg.waitForTimeout(800);
    await pg.locator('[data-needsize]:visible').first().click(); await pg.waitForTimeout(400);
    ok(await pg.locator('#sizes .err').count() === 1 && await pg.locator('#cartCount').innerText() === '۱', `${tag}: ring without a size is not added`);
    await pg.locator('label.radio', { hasText: '۵۶' }).click(); await pg.waitForTimeout(300);
    await pg.locator('[data-addcart]:visible').first().click(); await pg.waitForTimeout(400);
    // cart
    await pg.goto('http://localhost:8771/site/#/cart'); await pg.waitForTimeout(600);
    ok(await pg.locator('.cart-row').count() === 2, `${tag}: two rows in the cart`);
    const rows = await pg.locator('.cart').innerText();
    ok(rows.includes('لنگهٔ تک') && rows.includes('سایز ۵۶') && rows.includes('ساخته یا آماده می‌شود'), `${tag}: choices shown in the cart`);
    ok((await pg.locator('.sum').innerText()).includes(fa(sample.items.find(i => i.id === ear.id).single + ring.price)), `${tag}: subtotal = single + ring`);
    ok((await pg.locator('.cart + .sum .prep, .sum .prep').first().innerText()).includes('۱۰ تا ۱۴ روز کاری'), `${tag}: preparation time before paying`);
    await pg.screenshot({ path: OUT + `cart-${tag}.png`, fullPage: true });
    // checkout: sign in first, then back here
    await pg.locator('a[href="#/checkout"]').click(); await pg.waitForTimeout(500);
    ok((await pg.locator('h1').innerText()) === 'اول وارد شوید', `${tag}: checkout asks to sign in`);
    await pg.locator('[data-goacct="signup"]').click(); await pg.waitForTimeout(400);
    await pg.fill('[name=name]', 'مریم کاظمی'); await pg.fill('[name=phone]', '09123456789'); await pg.fill('[name=password]', 'secret-123');
    await pg.locator('.acct button[type=submit]').click(); await pg.waitForTimeout(900);
    ok(pg.url().endsWith('#/checkout') && (await pg.locator('h1').innerText()) === 'نشانی و پرداخت', `${tag}: after sign-up, back to checkout`);
    ok(await pg.inputValue('[name=recipient]') === 'مریم کاظمی', `${tag}: recipient filled from the account`);
    await pg.locator('[data-checkout] button[type=submit]').click(); await pg.waitForTimeout(400);
    ok(await pg.locator('.co-form [aria-invalid="true"]').count() >= 3 && !calls.includes('shop_order'), `${tag}: missing address → errors, nothing sent`);
    await pg.locator('label.radio', { hasText: 'شهرهای دیگر' }).click(); await pg.waitForTimeout(400);
    ok((await pg.locator('.co-form .sum').innerText()).includes(fa(250000)), `${tag}: shipping «other cities» added`);
    await pg.fill('[name=city]', 'اصفهان'); await pg.fill('[name=postal]', '۸۱۳۴۵۶۷۸۹۰'); await pg.fill('[name=address]', 'خیابان چهارباغ، کوچهٔ سوم، پلاک ۱۲');
    await pg.screenshot({ path: OUT + `checkout-${tag}.png`, fullPage: true });
    await pg.locator('[data-checkout] button[type=submit]').click(); await pg.waitForTimeout(900);
    const o = orders[0];
    ok(o && o.address.postal === '8134567890' && o.items.length === 2 && o.items[1].size === '56', `${tag}: order sent with clean postal code and size`);
    ok(pg.url().includes('#/order/') && (await pg.locator('.ostate b').innerText()) === 'منتظر پرداخت', `${tag}: order page «منتظر پرداخت»`);
    ok(await pg.locator('#cartCount').innerText() === '', `${tag}: cart emptied`);
    const pb = (await pg.locator('.paybox').innerText()).replace(/ /g, '');
    ok(pb.includes('۴۱۱۱-۱۱۱۱-۱۱۱۱-۱۱۱۱') && pb.includes(PAY.sheba) && pb.includes(PAY.holder.replace(/ /g, '')), `${tag}: card, Sheba, holder shown`);
    await pg.locator('.copy-row', { hasText: 'شمارهٔ کارت' }).locator('[data-copy]').click(); await pg.waitForTimeout(300);
    ok((await pg.evaluate(() => navigator.clipboard.readText())) === PAY.card, `${tag}: «کپی» copies the card number (digits only)`);
    ok((await pg.locator('#toast').innerText()).includes('شمارهٔ کارت کپی شد'), `${tag}: toast says what was copied`);
    await pg.screenshot({ path: OUT + `order-pay-${tag}.png`, fullPage: true });
    // receipt
    await pg.fill('[name=ref]', '۱۲۳۴۵۶۷'); await pg.locator('.rc-form button[type=submit]').click(); await pg.waitForTimeout(300);
    ok(await pg.locator('#rc-image').count() === 1 && !calls.includes('shop_receipt'), `${tag}: no photo → asked for it`);
    await pg.setInputFiles('[data-rcfile]', { name: 'fish.png', mimeType: 'image/png', buffer: PNG }); await pg.waitForTimeout(600);
    ok(await pg.locator('.file-pick img').count() === 1, `${tag}: receipt preview`);
    await pg.locator('.rc-form').scrollIntoViewIfNeeded(); await pg.screenshot({ path: OUT + `order-receipt-${tag}.png` });
    await pg.locator('.rc-form button[type=submit]').click(); await pg.waitForTimeout(900);
    ok(receipts.length === 1 && receipts[0].amount === o.total && receipts[0].ref === '1234567', `${tag}: receipt sent: amount = total, ref in Latin digits, JPEG`);
    ok((await pg.locator('.ostate b').innerText()).includes('در حال بررسی') && !(await pg.locator('.paybox').count()), `${tag}: status «در حال بررسی», card hidden`);
    ok(await pg.locator('.timeline li.done').count() === 2, `${tag}: timeline: placed and receipt done`);
    await pg.screenshot({ path: OUT + `order-review-${tag}.png`, fullPage: true });
    await pg.goto('http://localhost:8771/site/#/account'); await pg.waitForTimeout(700);
    ok((await pg.locator('.orders').innerText()).includes(o.code.replace(/\d/g, d => '۰۱۲۳۴۵۶۷۸۹'[d])), `${tag}: order listed in the account`);
    await pg.screenshot({ path: OUT + `acct-orders-${tag}.png`, fullPage: true });
    // closed shop: no cart button, message instead
    open = false; await pg.goto(`http://localhost:8771/site/#/p/${ear.id}`); await pg.reload(); await pg.waitForTimeout(1200);
    ok(!(await pg.locator('[data-addcart]').count()) && await pg.locator('.info a[href*="wa.me"]').count() >= 1, `${tag}: closed shop → WhatsApp order as before`);
    ok(!errs.length, `${tag}: no console errors ${errs.join(' | ')}`);
    await ctx.close();
  }
  await b.close();
  console.log(fail ? `${fail} FAILED` : 'ALL PASS'); process.exit(fail ? 1 : 0);
})();
