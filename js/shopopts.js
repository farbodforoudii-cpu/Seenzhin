// Buying options for the site (decision 33): collections, single earring price, sizes, preparation time.
// Pure logic, tested in tests/shopopts.test.mjs; the screens are in js/app.js.
const FA = '۰۱۲۳۴۵۶۷۸۹';
const latin = s => String(s ?? '').replace(/[۰-۹]/g, d => FA.indexOf(d)).replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d));

export const DEFAULT_PREP = { min: 10, max: 14 };     // working days, for anything made after the order
// Product line (decisions 40–41); old sales roles of decision 37 map onto it (same as model.js lineOf).
const lineOf = r => ({ entry: 'regular', statement: 'signature' })[r] || (['signature', 'regular'].includes(r) ? r : '');
// Decision 41 (Servin): three fixed collections; later, pieces with one shared world can get their own named one.
export const BASE_COLLECTIONS = [
  { id: 'ashna', name: 'ASHNA | آشنا', desc: 'مجموعه امضادار سین‌ژین با هویت بصری مستقل.', status: 'live' },
  { id: 'jewelry', name: 'JEWELRY | زیورآلات', desc: 'تمام طراحی‌های مستقل سین‌ژین؛ از انگشتر چشم و اشک گرفته تا گردنبندهای سنگ‌دار. بدون اجبار به داشتن داستان مشترک.', status: 'live' },
  { id: 'objects', name: 'OBJECTS | اشیا', desc: 'چوب سیگار، مجسمه‌ها و اشیای کاربردی و دکوراتیو.', status: 'live' },
];
export const isBaseCollection = id => BASE_COLLECTIONS.some(c => c.id === id);
// A piece without a chosen collection: jewelry → JEWELRY, everything else → OBJECTS.
export const autoCollection = p => (p && p.cat === 'jewelry' ? 'jewelry' : 'objects');
export const collectionFor = (p, st) => (collectionOf(st, p.collection) ? p.collection : collectionOf(st, autoCollection(p)) ? autoCollection(p) : null);
export const isEarring = p => !!p && p.sub === 'گوشواره';

// A single earring: half of the pair plus 10% for the separate work, rounded to 50,000 toman. Only a suggestion:
// Servin types or accepts the final number.
export function singleSuggest(pair) {
  if (!(pair > 0)) return null;
  return Math.round(pair / 2 * 1.1 / 50000) * 50000;
}

// «۵۲، ۵۴ 56» → [{v:'52', ready}, …]. Keeps each size's «ready» from before; new sizes start «ساخته می‌شود».
export function parseSizes(text, prev = []) {
  const was = new Map((prev || []).map(s => [s.v, !!s.ready]));
  const out = [], seen = new Set();
  for (const raw of latin(text).split(/[,،;\s]+/)) {
    const v = raw.trim().slice(0, 12);
    if (!v || seen.has(v)) continue;
    seen.add(v); out.push({ v, ready: was.get(v) || false });
    if (out.length >= 20) break;
  }
  return out;
}
export const sizesText = sizes => (sizes || []).map(s => s.v).join('، ');

export function newCollection(name, list = []) {
  const base = String(name || '').trim().slice(0, 40);
  if (!base) return null;
  let id = 'c' + Date.now().toString(36);
  while (list.some(c => c.id === id)) id += 'x';
  return { id, name: base, desc: '', status: 'live' };
}
export const collectionOf = (st, id) => ((st && st.collections) || []).find(c => c.id === id) || null;

// What the site gets for one product's options (only what is set; nothing about cost).
export function siteOptions(p, st) {
  const out = {};
  const c = collectionFor(p, st);
  if (c) out.collection = c;
  if (isEarring(p) && p.single > 0) out.single = Math.round(p.single);
  if (p.sizes && p.sizes.length) out.sizes = p.sizes.map(s => ({ v: String(s.v), ready: !!s.ready }));
  // Decision 40: product line; size only for panels (from width × height). No typed size or clasp.
  const line = lineOf(p.role); if (line) out.role = line;
  if (p.w > 0 && p.h > 0) out.dims = `${fa(p.w)} × ${fa(p.h)} سانتی‌متر`;
  return out;
}
const clean = (s, n) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, n);
const fa = n => String(n).replace('.', '٫').replace(/\d/g, d => FA[d]);

// Shipping, exchange, after-sale services and packaging (decision 37): drafts for Servin; only the parts she
// switches on reach the site, and only promises she really keeps.
export const POLICY_PARTS = [
  { id: 'shipping', name: 'ارسال', draft: 'ارسال به سراسر ایران با پست پیشتاز یا پیک. قطعه‌های آماده ۲ تا ۴ روز کاری پس از تأیید پرداخت ارسال می‌شوند؛ کد رهگیری را در صفحهٔ سفارش می‌بینید.' },
  { id: 'exchange', name: 'تعویض و بازگشت', draft: 'تا ۷ روز پس از دریافت، اگر قطعه استفاده نشده و در بستهٔ اصلی باشد، تعویض یا بازگشت ممکن است؛ هزینهٔ ارسال برگشت با خریدار است. قطعه‌های سفارشی و سایزهای ساخته‌شده برای شما تعویض نمی‌شوند، مگر ایراد ساخت داشته باشند.' },
  { id: 'services', name: 'خدمات پس از خرید', draft: 'پولیش و تمیزکاری قطعه‌های سین‌ژین در سال اول رایگان است (هزینهٔ ارسال با خریدار). تعمیر قطعه‌های سین‌ژین با هماهنگی و برآورد هزینه انجام می‌شود.' },
  { id: 'packaging', name: 'بسته‌بندی', draft: 'هر قطعه در جعبهٔ سین‌ژین، با کیسهٔ نگهداری، شناسنامهٔ قطعه و راهنمای نگهداری ارسال می‌شود.' },
];
// Brand photos for the site (decision 37): what Claude asked for, slot by slot. Servin adds them in the app
// (Settings or «آماده‌سازی سایت»); they reach the site like product photos. Order matters inside a slot.
export const BRAND_SLOTS = [
  { id: 'hero', name: 'عکس اصلی صفحهٔ اول', count: 1, shape: 'عمودی',
    hint: 'قطعهٔ امضای آشنا روی مدل؛ نیم‌رخ یا شانه تا صورت، قطعه واضح و تیز. اولین چیزی که مشتری می‌بیند.' },
  { id: 'ashna', name: 'کالکشن آشنا', count: 3, shape: 'عمودی',
    hint: 'به ترتیب: ۱) تور اصلی کنار قطعهٔ نقرهٔ ساخته‌شده از آن ۲) نمای نزدیک بافت نقره با نور مایل ۳) چند قطعهٔ آشنا روی مدل یا پارچه.' },
  { id: 'packaging', name: 'بسته‌بندی', count: 1, shape: 'افقی',
    hint: 'از بالا: جعبهٔ باز با قطعه، کیسه، شناسنامه و کارت نگهداری.' },
  // Servin, 1405/09/10: no making steps on the site; three pictures instead. The slot keeps its id («process»).
  { id: 'process', name: 'A Signature in Silver', count: 3, shape: 'عمودی',
    hint: 'به ترتیب: ۱) Inspiration: تصویری هنری از گیپور، بدون خرج‌کار ۲) Design: عکس ماکرو از جزئیات نقرهٔ آغوش ۳) Expression: جواهر روی بدن، در یک استایل شیک.' },
  { id: 'style', name: 'در زندگی واقعی', count: 3, shape: 'عمودی', captions: ['قرار دوستانه', 'محیط کار', 'مهمانی شبانه'],
    hint: 'به ترتیب: ۱) قرار دوستانه ۲) محیط کار ۳) مهمانی شبانه (یا کنار یک لباس ساده).' },
  { id: 'about', name: 'کارگاه', count: 4, shape: 'عمودی',
    hint: 'میز کار، دست‌ها در حال ساخت، ابزار، قطعهٔ نیمه‌ساخته؛ ۲ تا ۴ عکس.' },
];
export const BRAND_TIPS = 'نور روز نرم، بدون فیلتر سنگین، بدون متن روی عکس؛ زمینه نزدیک رنگ‌های برند (نعنایی، شنی، کرم، زغالی). برای کسی که در عکس است اجازهٔ انتشار بگیرید. هر چه اینجا بگذارید روی سایت می‌رود.';
// Only known slots, photo ids as text, at most the slot's count.
export function siteBrand(st) {
  const B = (st && st.brandPhotos) || {}, out = {};
  for (const s of BRAND_SLOTS) { const ids = (Array.isArray(B[s.id]) ? B[s.id] : []).filter(x => typeof x === 'string' && x).slice(0, s.count); if (ids.length) out[s.id] = ids; }
  return out;
}
export function sitePolicy(st) {
  const P = (st && st.policy) || {}, out = {};
  // The app keeps { text, on }; the server's public source already sends only the switched-on texts, as plain text.
  for (const { id } of POLICY_PARTS) { const x = P[id]; const text = typeof x === 'string' ? clean(x, 600) : x && x.on ? clean(x.text, 600) : ''; if (text) out[id] = text; }
  return out;
}
// Site-wide: collections (name, short text, live or «soon») and the preparation time.
export function siteExtras(st) {
  const prep = st && st.prep && st.prep.min > 0 && st.prep.max >= st.prep.min ? { min: st.prep.min, max: st.prep.max } : DEFAULT_PREP;
  return {
    collections: ((st && st.collections) || []).map(c => ({ id: c.id, name: c.name, desc: c.desc || '', status: c.status === 'soon' ? 'soon' : 'live' })),
    prep,
    policy: sitePolicy(st),
    brand: siteBrand(st),
  };
}

// ---------- paying on the site (decision 34): card-to-card, two shipping rates ----------
const digits = s => latin(s).replace(/\D/g, '');
// Iranian bank card: 16 digits with a valid check digit (Luhn).
export function cardOk(v) {
  const d = digits(v); if (!/^\d{16}$/.test(d)) return false;
  let sum = 0;
  for (let i = 0; i < 16; i++) { let x = +d[i]; if (i % 2 === 0) { x *= 2; if (x > 9) x -= 9; } sum += x; }
  return sum % 10 === 0;
}
// Sheba: IR + 24 digits, ISO 13616 check (mod 97 = 1).
export function shebaOk(v) {
  const s = 'IR' + digits(String(v || '').replace(/^\s*IR/i, ''));
  if (!/^IR\d{24}$/.test(s)) return false;
  const moved = s.slice(4) + '1827' + s.slice(2, 4);   // I=18, R=27
  let r = 0; for (const ch of moved) r = (r * 10 + +ch) % 97;
  return r === 1;
}
export const cleanCard = v => digits(v).slice(0, 16);
export const cleanSheba = v => { const d = digits(String(v || '').replace(/^\s*IR/i, '')).slice(0, 24); return d ? 'IR' + d : ''; };
export const cardText = v => cleanCard(v).replace(/(\d{4})(?=\d)/g, '$1-');
// What is still missing before the site may take payments (same rule as the server's shop_open).
export function payMissing(shop = {}) {
  const out = [];
  if (!cardOk(shop.card)) out.push('شمارهٔ کارت درست');
  if (String(shop.holder || '').trim().length < 2) out.push('نام صاحب حساب');
  if (!(shop.shipTehran >= 0) || shop.shipTehran == null) out.push('هزینهٔ ارسال تهران');
  if (!(shop.shipOther >= 0) || shop.shipOther == null) out.push('هزینهٔ ارسال شهرهای دیگر');
  return out;
}
