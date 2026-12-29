// Cart and checkout on the site (decision 34). Pure logic, tested in tests/site-cart.test.mjs; the screens are in main.js.
// The cart lives on this device only. The server prices every order again from the products themselves.
import { choiceOf, latinDigits, faDigits } from './catalog.js';

export const MAX_QTY = 3;
const keyOf = it => [it.id, it.kind === 'single' ? 'single' : 'pair', it.size || ''].join('|');

// Adds one piece (same piece and choice → one more, up to 3). Returns a new cart.
export function cartAdd(cart, it) {
  const list = (cart || []).map(x => ({ ...x })), k = keyOf(it), f = list.find(x => keyOf(x) === k);
  if (f) f.qty = Math.min(MAX_QTY, (f.qty || 1) + 1);
  else list.push({ id: String(it.id), kind: it.kind === 'single' ? 'single' : 'pair', size: it.size || '', qty: 1 });
  return list.slice(-10);
}
export const cartSet = (cart, key, qty) => (cart || []).map(x => keyOf(x) === key ? { ...x, qty: Math.max(1, Math.min(MAX_QTY, qty)) } : x);
export const cartRemove = (cart, key) => (cart || []).filter(x => keyOf(x) !== key);
export const cartCount = cart => (cart || []).reduce((a, x) => a + (x.qty || 1), 0);

// Each cart row with its piece as the site knows it now. A piece no longer on the site, or without a price, is «gone».
export function cartLines(cart, items) {
  return (cart || []).map(x => {
    const p = items.find(q => q.id === x.id) || null;
    const ch = p ? choiceOf(p, { kind: x.kind, size: x.size }) : null;
    const gone = !p || !ch.price || (x.kind === 'single' && !p.single) || (p.sizes.length > 0 && !ch.size);
    return { key: keyOf(x), item: x, p, ch, qty: x.qty || 1, price: gone ? 0 : ch.price, line: gone ? 0 : ch.price * (x.qty || 1), gone };
  });
}

// Shipping: Tehran or other cities, free from a total Servin may set.
export function shipFor(terms, region, subtotal) {
  const s = (terms && terms.ship) || {};
  const rate = region === 'tehran' ? s.tehran : region === 'other' ? s.other : null;
  if (rate == null) return null;
  return s.freeOver > 0 && subtotal >= s.freeOver ? 0 : rate;
}
export function cartTotals(lines, terms, region) {
  const ok = lines.filter(l => !l.gone);
  const subtotal = ok.reduce((a, l) => a + l.line, 0);
  const shipping = shipFor(terms, region, subtotal);
  const free = terms && terms.ship && terms.ship.freeOver > 0 ? terms.ship.freeOver : 0;
  return { subtotal, shipping, total: subtotal + (shipping || 0), freeLeft: free && subtotal < free ? free - subtotal : 0, made: ok.some(l => l.ch.made) };
}

// One small piece suggested before paying: ready now, not in the cart, another type than what is in it, priced at most
// half of the dearest piece in the cart; the dearest such piece. A plain rule, said under the suggestion.
export function suggestion(items, lines) {
  const ok = lines.filter(l => !l.gone); if (!ok.length) return null;
  const top = Math.max(...ok.map(l => l.price)), types = new Set(ok.map(l => l.p.type || l.p.category)), inCart = new Set(ok.map(l => l.p.id));
  const c = items.filter(p => !inCart.has(p.id) && p.availability === 'available' && p.price && p.price <= top / 2 && !p.sizes.length && !types.has(p.type || p.category));
  return c.sort((a, b) => b.price - a.price)[0] || null;
}

// Delivery details: checked here first (the server checks again).
export const REGIONS = { tehran: 'تهران', other: 'شهرهای دیگر' };
export function cleanPostal(v) { return latinDigits(v).replace(/[\s-]/g, ''); }
export function checkAddress(f) {
  const e = {};
  if (!REGIONS[f.region]) e.region = 'تهران یا شهرهای دیگر را انتخاب کنید.';
  if (String(f.recipient || '').trim().length < 2) e.recipient = 'نام گیرنده را بنویسید.';
  const ph = latinDigits(f.phone).replace(/[\s\-()]/g, '');
  if (!/^(\+98|0098|98)?0?9\d{9}$/.test(ph) && !/^(\+|00)[1-9]\d{7,14}$/.test(ph)) e.phone = 'شمارهٔ موبایل گیرنده درست نیست.';
  if (String(f.city || '').trim().length < 2) e.city = 'شهر را بنویسید.';
  if (String(f.address || '').trim().length < 10) e.address = 'نشانی را کامل بنویسید: خیابان، کوچه، پلاک، واحد.';
  if (!/^\d{10}$/.test(cleanPostal(f.postal))) e.postal = 'کد پستی ده رقم است.';
  if (String(f.note || '').length > 500) e.note = 'توضیح کوتاه‌تر باشد (تا ۵۰۰ حرف).';
  return e;
}
export const canCheckout = lines => lines.length > 0 && lines.every(l => !l.gone);
export function orderPayload(lines, f) {
  if (!canCheckout(lines)) throw new Error('cart changed');
  return {
    items: lines.filter(l => !l.gone).map(l => ({ id: l.p.id, kind: l.item.kind, size: l.item.size || '', qty: l.qty, made: !!l.ch.made })),
    region: f.region,
    address: { recipient: String(f.recipient).trim(), phone: latinDigits(f.phone).replace(/[\s\-()]/g, ''), city: String(f.city).trim(), address: String(f.address).trim(), postal: cleanPostal(f.postal) },
    // Decision 37: a gift, with a short note for the card. Also written into the note, so it reaches Servin even
    // before the server knows gifts (supabase/brand-37.sql).
    note: [f.gift ? `هدیه است؛ قیمت روی بسته نیاید.${String(f.giftNote || '').trim() ? ` یادداشت کارت: ${String(f.giftNote).trim().slice(0, 200)}` : ''}` : '', String(f.note || '').trim()].filter(Boolean).join('\n').slice(0, 500),
    ...(f.gift ? { gift: true, giftNote: String(f.giftNote || '').trim().slice(0, 200) } : {}),
  };
}

// Receipt: amount and the transfer's tracking number, checked before the photo is sent.
export function checkReceipt(f, total) {
  const e = {}, amt = +latinDigits(f.amount).replace(/[^\d]/g, '');
  if (!(amt > 0)) e.amount = 'مبلغی را که واریز کردید بنویسید.';
  const ref = latinDigits(f.ref).replace(/\s/g, '');
  if (!/^[0-9A-Za-z-]{4,40}$/.test(ref)) e.ref = 'شمارهٔ پیگیری یا ارجاع را از رسید بانک بنویسید.';
  if (!f.image) e.image = 'عکس یا اسکرین‌شات فیش را انتخاب کنید.';
  return { errors: e, amount: amt, ref, differs: amt > 0 && total > 0 && amt !== total };
}

// Order status for the customer, in the order it happens.
export const STATUS = {
  await: { name: 'منتظر پرداخت', hint: 'مبلغ را کارت‌به‌کارت کنید و عکس فیش را بفرستید.' },
  rejected: { name: 'فیش تأیید نشد', hint: 'فیش درست را دوباره بفرستید یا به سین‌ژین پیام بدهید.' },
  review: { name: 'فیش رسید؛ در حال بررسی', hint: 'سین‌ژین فیش را با حساب بانک مقایسه می‌کند؛ معمولاً تا یک روز کاری.' },
  paid: { name: 'پرداخت تأیید شد', hint: 'سفارش شما آمادهٔ بسته‌بندی است.' },
  making: { name: 'در حال آماده‌سازی', hint: 'قطعه ساخته یا بسته‌بندی می‌شود.' },
  shipped: { name: 'ارسال شد', hint: 'با کد رهگیری، مرسوله را در سایت پست دنبال کنید.' },
  delivered: { name: 'تحویل شد', hint: 'امیدواریم از آن لذت ببرید.' },
  cancelled: { name: 'لغو شد', hint: 'اگر پرسشی دارید، پیام بدهید.' },
};
export const TIMELINE = ['await', 'review', 'paid', 'making', 'shipped', 'delivered'];
// Which steps are done for this status (rejected sits on «await»).
export function stepsOf(status) {
  const at = TIMELINE.indexOf(status === 'rejected' ? 'await' : status);
  return TIMELINE.map((k, i) => ({ k, name: STATUS[k].name.split('؛')[0], done: at >= 0 && i <= at, now: i === at }));
}
export const cardGroups = c => faDigits(String(c || '').replace(/(\d{4})(?=\d)/g, '$1-'));

// Server answers → Persian.
export function orderError(code) {
  const m = {
    closed: 'سفارش در سایت فعلاً بسته است؛ با پیام سفارش بدهید.', gone: 'یکی از قطعه‌ها دیگر روی سایت نیست؛ سبد را ببینید.',
    'no price': 'قیمت یکی از قطعه‌ها هنوز تأیید نشده؛ پیام بدهید.', size: 'سایز یکی از قطعه‌ها انتخاب نشده یا دیگر نیست.',
    'too many open': 'سه سفارش پرداخت‌نشده دارید؛ اول یکی را پرداخت کنید یا پیام بدهید.', 'too many receipts': 'امروز چند فیش برای این سفارش فرستاده‌اید؛ لطفاً پیام بدهید.',
    'not waiting': 'این سفارش دیگر منتظر فیش نیست.', 'bad postal': 'کد پستی ده رقم است.', 'bad address': 'نشانی را کامل بنویسید.',
    'bad phone': 'شمارهٔ موبایل گیرنده درست نیست.', 'bad image': 'عکس فیش خوانده نشد؛ عکس دیگری انتخاب کنید.', 'bad amount': 'مبلغ درست نیست.',
    'bad ref': 'شمارهٔ پیگیری درست نیست.', 'signed out': 'از حساب خارج شده‌اید؛ دوباره وارد شوید.', network: 'اتصال به سرور برقرار نشد؛ دوباره امتحان کنید.',
    'busy, try later': 'سرور شلوغ است؛ چند دقیقهٔ دیگر امتحان کنید.',
  };
  return m[code] || 'کار انجام نشد؛ دوباره امتحان کنید یا پیام بدهید.';
}
