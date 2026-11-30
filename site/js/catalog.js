// Pure logic of the Seenzhin website: no DOM here, so every rule is tested in Node (tests/site-core.test.mjs).
// The site only ever sees the public catalog the app publishes (`siteCatalog` in ../../js/site.js, decision 20):
// name, short text, photos, category and type, metal, weight, approved price, available / made to order.
// It never sees costs, factors, workshop numbers or customers. Self-contained on purpose: the site is deployed
// on its own (Iranian host, decision 21), so it imports nothing from the app.

const FA = '۰۱۲۳۴۵۶۷۸۹';
export const faDigits = s => String(s).replace(/\d/g, d => FA[d]);
export const fmt = n => faDigits(String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '٬'));
export const fmtDec = n => faDigits(String(Math.round(n * 100) / 100).replace('.', '٫'));
// Number wrapped in Unicode isolates so a unit word can never land between its digits (Safari bug).
export const iso = s => '⁦' + s + '⁩';
export const toman = n => `${iso(fmt(n))} تومان`;
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Short price for cards: ۱۲٫۵ میلیون تومان. Exact price stays on the product page.
export function shortPrice(n) {
  if (!(n > 0)) return '';
  if (n >= 1e9) return `${iso(fmtDec(n / 1e9))} میلیارد تومان`;
  if (n >= 1e6) return `${iso(fmtDec(Math.round(n / 1e5) / 10))} میلیون تومان`;
  return toman(n);
}

// Typed text (Persian, Arabic or Latin digits, separators) -> digits only.
export const latinDigits = s => String(s ?? '').replace(/[۰-۹]/g, d => FA.indexOf(d)).replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d));

export const AVAIL = {
  available: { name: 'موجود', hint: 'آمادهٔ ارسال' },
  'made-to-order': { name: 'سفارشی', hint: 'پس از سفارش ساخته می‌شود' },
};

// Category names the app uses (model.js CATEGORIES) -> short URL slugs. Unknown names still work (slug = name).
// Decision 37: jewelry first, one category per kind of jewel; panels, sculptures and crafts together «برای فضا».
export const CATS = [
  { slug: 'rings', name: 'انگشتر' },
  { slug: 'earrings', name: 'گوشواره' },
  { slug: 'necklaces', name: 'گردنبند' },
  { slug: 'bracelets', name: 'دستبند' },
  { slug: 'brooches', name: 'گل‌سینه' },
  { slug: 'accessories', name: 'اکسسوری' },
  { slug: 'space', name: 'برای فضا' },
  // From before decision 37 (old links and saved catalogs still work).
  { slug: 'jewelry', name: 'جواهرات' },
  { slug: 'panel', name: 'تابلوی نقره' },
  { slug: 'statue', name: 'تندیس و مجسمه' },
  { slug: 'craft', name: 'دست‌سازها' },
];
export const catSlug = name => (CATS.find(c => c.name === name) || {}).slug || name;
export const catName = slug => (CATS.find(c => c.slug === slug) || {}).name || slug;

// Contract with the app: docs/SITE-CONTRACT.md. Catalog file v1 = { app: 'seenzhin', kind: 'catalog', v: 1, at, currency: 'IRT', items }.
export const CATALOG_V = 1;
// Is this a catalog this site understands? Newer major versions are refused rather than shown wrongly.
export function catalogOk(raw) {
  if (Array.isArray(raw)) return true;
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.items)) return false;
  if (raw.app && raw.app !== 'seenzhin') return false;
  if (raw.kind && raw.kind !== 'catalog') return false;
  if (raw.v != null && Number(raw.v) > CATALOG_V) return false;
  if (raw.currency && raw.currency !== 'IRT') return false;
  return true;
}
// A photo is a URL string, or { id, url } (live server) or { id, data } (exported file with data URLs).
const okSrc = u => typeof u === 'string' && /^(https?:|data:image\/|\.?\/?[\w-])/.test(u) && !/^javascript:/i.test(u);
const photoSrc = ph => typeof ph === 'string' ? ph : (ph && typeof ph === 'object' ? (ph.url || ph.data || '') : '');

// Catalogs saved before decision 37 (jewelry as one category, «سنجاق») read the same as new ones.
const OLD_SPACE = ['تابلوی نقره', 'تندیس و مجسمه', 'دست‌سازها'];
function kindOf(category, type) {
  if (type === 'سنجاق') type = 'گل‌سینه';
  if (category === 'سنجاق') category = 'گل‌سینه';
  if (category === 'جواهرات' && type) return { category: type, type };
  if (OLD_SPACE.includes(category)) return { category: 'برای فضا', type: category };
  return { category, type };
}

// Accepts the raw JSON the app publishes and returns a clean list. Anything malformed is dropped, never shown half.
export function normalize(raw) {
  const items = !catalogOk(raw) ? [] : Array.isArray(raw) ? raw : raw.items;
  const seen = new Set();
  return items.filter(p => p && p.id != null && String(p.title || '').trim() && !seen.has(String(p.id)) && seen.add(String(p.id)))
    .map((p, i) => ({
      id: String(p.id),
      title: String(p.title).trim(),
      desc: String(p.desc || '').trim(),
      ...kindOf(String(p.category || '').trim(), String(p.type || '').trim()),
      material: String(p.material || '').trim(),
      weight: Number(p.weight) > 0 ? Number(p.weight) : null,
      price: Number(p.price) > 0 ? Math.round(Number(p.price)) : null,
      availability: p.availability === 'available' ? 'available' : 'made-to-order',
      photos: (Array.isArray(p.photos) ? p.photos : []).map(photoSrc).filter(okSrc),
      // Small copies for cards and thumbnails (same order); the full photo when there is no small one.
      small: (Array.isArray(p.photos) ? p.photos : []).filter(ph => okSrc(photoSrc(ph))).map(ph => (ph && typeof ph === 'object' && okSrc(ph.small) ? ph.small : photoSrc(ph))),
      order: i,
      // Buying options (decision 33): collection, single earring price, sizes with «ready». Decision 41: the line
      // «Ashna» is the ASHNA collection; a piece without one goes to JEWELRY or OBJECTS by its kind.
      collection: p.collection ? String(p.collection) : p.role === 'ashna' ? 'ashna'
        : ['برای فضا', ...OLD_SPACE].includes(String(p.category || '').trim()) ? 'objects' : 'jewelry',
      single: Number(p.single) > 0 ? Math.round(Number(p.single)) : null,
      sizes: (Array.isArray(p.sizes) ? p.sizes : []).filter(z => z && String(z.v ?? '').trim()).slice(0, 20).map(z => ({ v: String(z.v).trim().slice(0, 12), ready: !!z.ready })),
      // Decision 40: product line (Ashna pieces have their own tab); old sales roles map onto it. Size only for
      // panels (width × height); typed sizes and clasps are no longer shown (Servin: the photos and text say it).
      role: ({ entry: 'regular', statement: 'signature' })[p.role] || (['signature', 'regular'].includes(p.role) ? p.role : ''),
      dims: Number(p.w) > 0 && Number(p.h) > 0 ? `${faDigits(String(p.w).replace('.', '٫'))} × ${faDigits(String(p.h).replace('.', '٫'))} سانتی‌متر`
        : ['برای فضا', ...OLD_SPACE].includes(String(p.category || '').trim()) ? String(p.dims || '').trim().slice(0, 60) : '',
      clasp: '',
    }));
}

// Decision 41 (Servin): the three collections the site always has (the app's own texts win when it sends them).
export const BASE_COLLECTIONS = [
  { id: 'ashna', name: 'ASHNA | آشنا', desc: 'مجموعه امضادار سین‌ژین با هویت بصری مستقل.', status: 'live' },
  { id: 'jewelry', name: 'JEWELRY | زیورآلات', desc: 'تمام طراحی‌های مستقل سین‌ژین؛ از انگشتر چشم و اشک گرفته تا گردنبندهای سنگ‌دار. بدون اجبار به داشتن داستان مشترک.', status: 'live' },
  { id: 'objects', name: 'OBJECTS | اشیا', desc: 'چوب سیگار، مجسمه‌ها و اشیای کاربردی و دکوراتیو.', status: 'live' },
];
export const POLICY_KEYS = ['shipping', 'exchange', 'services', 'packaging'];
// Site-wide parts of the catalog (decision 33): collections and the preparation time (working days).
const rank = id => { const i = BASE_COLLECTIONS.findIndex(c => c.id === id); return i < 0 ? 9 : i; };
export function extrasOf(raw) {
  const r = raw && !Array.isArray(raw) ? raw : {};
  const collections = (Array.isArray(r.collections) ? r.collections : []).filter(c => c && c.id && String(c.name || '').trim())
    .map(c => ({ id: String(c.id), name: String(c.name).trim(), desc: String(c.desc || '').trim(), status: c.status === 'soon' ? 'soon' : 'live' }));
  for (const b of [...BASE_COLLECTIONS].reverse()) if (!collections.some(c => c.id === b.id)) collections.unshift({ ...b });
  // The three first, in their order; then Servin's own named collections.
  collections.sort((a, b) => rank(a.id) - rank(b.id));
  const min = Number(r.prep && r.prep.min), max = Number(r.prep && r.prep.max);
  // Decision 37: shipping, exchange, services and packaging texts Servin switched on (absent = not promised).
  const policy = {};
  for (const k of POLICY_KEYS) { const s = r.policy && typeof r.policy[k] === 'string' ? r.policy[k].trim().slice(0, 600) : ''; if (s) policy[k] = s; }
  // Decision 37: brand photos per slot, as addresses (full and small).
  const brand = {};
  for (const [k, list] of Object.entries(r.brand && typeof r.brand === 'object' ? r.brand : {})) {
    const ok = (Array.isArray(list) ? list : []).filter(ph => okSrc(photoSrc(ph))).slice(0, 4).map(ph => ({ url: photoSrc(ph), small: ph && typeof ph === 'object' && okSrc(ph.small) ? ph.small : photoSrc(ph) }));
    if (ok.length && /^[a-z]{2,12}$/.test(k)) brand[k] = ok;
  }
  return { collections, prep: min > 0 && max >= min ? { min, max } : { min: 10, max: 14 }, policy, brand };
}
export const prepText = prep => `آماده‌سازی ${faDigits(prep.min)} تا ${faDigits(prep.max)} روز کاری`;

// What the visitor chose on a product page: { kind: 'pair' | 'single', size }. Price and whether it is made after
// the order (made-to-order product, or a size that is not ready) follow from it.
export function choiceOf(p, c = {}) {
  const kind = p.single && c.kind === 'single' ? 'single' : 'pair';
  const size = p.sizes.length ? (p.sizes.find(z => z.v === c.size) || null) : null;
  const price = kind === 'single' ? p.single : p.price;
  const made = p.availability === 'made-to-order' || (size ? !size.ready : false);
  const needSize = p.sizes.length > 0 && !size;
  const label = [p.single ? (kind === 'single' ? 'لنگهٔ تک' : 'جفت') : '', size ? `سایز ${faDigits(size.v)}` : ''].filter(Boolean).join('، ');
  return { kind, size: size ? size.v : '', price, made, needSize, label };
}

// Mix & Match (decision 33): earrings sold as singles, in the same collection when there is one.
export function mixable(items, collection = '') {
  return items.filter(p => p.single && p.type === 'گوشواره' && (!collection || p.collection === collection));
}
export function mixTotal(a, b) { return (a ? a.single : 0) + (b ? b.single : 0); }
export function mixMessage(a, b, url) {
  return ['سلام، وقت بخیر.', 'یک جفت گوشوارهٔ ترکیبی (Mix & Match) می‌خواهم:',
    `گوش راست: «${a.title}»، کد ${a.id}`, `گوش چپ: «${b.title}»، کد ${b.id}`,
    `جمع روی سایت: ${fmt(mixTotal(a, b))} تومان`, url || ''].filter(Boolean).join('\n');
}

// Filters from the shop page. q: free text; cat: category slug; avail: 'available' | ''; sort: 'new' | 'cheap' | 'dear'.
export function filterItems(items, { q = '', cat = '', avail = '', sort = 'new' } = {}) {
  const words = norm(q).split(/\s+/).filter(Boolean);
  let out = items.filter(p => (!cat || catSlug(p.category) === cat) && (!avail || p.availability === avail)
    && words.every(w => norm([p.title, p.desc, p.category, p.type, p.material].join(' ')).includes(w)));
  const byPrice = dir => (a, b) => (a.price == null) - (b.price == null) || dir * ((a.price || 0) - (b.price || 0));
  if (sort === 'cheap') out = [...out].sort(byPrice(1));
  else if (sort === 'dear') out = [...out].sort(byPrice(-1));
  else out = [...out].sort((a, b) => a.order - b.order);
  return out;
}
// Persian search forgiveness: Arabic ي/ك, zero-width non-joiner, case.
const norm = s => String(s).toLowerCase().replace(/ي/g, 'ی').replace(/ك/g, 'ک').replace(/‌/g, ' ');

// Categories that actually have items, in the app's order, with counts.
export function categoriesOf(items) {
  const names = [...new Set(items.map(p => p.category).filter(Boolean))];
  const known = CATS.filter(c => names.includes(c.name)).map(c => c.name);
  return [...known, ...names.filter(n => !known.includes(n))]
    .map(name => ({ name, slug: catSlug(name), count: items.filter(p => p.category === name).length }));
}

// Up to n others: same category first, available before made to order.
export function related(items, p, n = 4) {
  const fam = x => x.category === 'برای فضا';   // jewelry with jewelry, objects with objects (decision 37)
  const score = o => (o.category === p.category ? 2 : 0) + (fam(o) === fam(p) ? 1 : 0) + (o.type === p.type ? 1 : 0) + (o.availability === 'available' ? 0.5 : 0);
  return items.filter(o => o.id !== p.id).sort((a, b) => score(b) - score(a) || a.order - b.order).slice(0, n);
}

// Spec lines for the product page; only what is known.
export function specs(p) {
  return [
    p.category && ['دسته', p.type && p.type !== p.category ? `${p.category}، ${p.type}` : p.category],
    p.material && ['فلز', p.material === 'نقره' ? 'نقرهٔ ۹۲۵' : p.material],
    p.weight && ['وزن تقریبی', `${iso(fmtDec(p.weight))} گرم`],
    p.dims && ['اندازه', faDigits(p.dims)],
    p.clasp && ['نوع اتصال', p.clasp],
  ].filter(Boolean);
}

// Message the customer sends (WhatsApp prefill, or copied for Instagram Direct). Product code lets Servin find it.
export function orderMessage(p, url, ch = null) {
  const price = ch ? ch.price : p.price, made = ch ? ch.made : p.availability === 'made-to-order';
  return [
    'سلام، وقت بخیر.',
    `برای «${p.title}» پیام می‌دهم${made ? ' و سفارش ساخت آن را می‌خواهم' : ''}.`,
    ch && ch.label ? `انتخاب: ${ch.label}` : '',
    price ? `قیمت روی سایت: ${fmt(price)} تومان` : '',
    `کد محصول: ${p.id}`,
    url || '',
  ].filter(Boolean).join('\n');
}

// Custom order form. Returns { ok, errors: {field: text}, message }.
export const CUSTOM_KINDS = ['جواهر', 'تابلوی نقره', 'تندیس یا مجسمه', 'شیء دست‌ساز'];
export const CUSTOM_METALS = ['نقره', 'طلا', 'برنز', 'هنوز نمی‌دانم'];
export const CUSTOM_STONES = ['بدون سنگ', 'با سنگ', 'پیشنهاد شما'];
export const CUSTOM_BUDGETS = ['تا ۲۰ میلیون', '۲۰ تا ۵۰ میلیون', '۵۰ تا ۱۵۰ میلیون', 'بیش از ۱۵۰ میلیون', 'نیاز به راهنمایی دارم'];
export function customRequest(f) {
  const errors = {};
  const phone = latinDigits(f.phone).replace(/[\s\-()]/g, '');
  if (!String(f.name || '').trim()) errors.name = 'نام خود را بنویسید.';
  if (!CUSTOM_KINDS.includes(f.kind)) errors.kind = 'نوع کار را انتخاب کنید.';
  if (String(f.idea || '').trim().length < 10) errors.idea = 'چند کلمه دربارهٔ طرحی که در ذهن دارید بنویسید.';
  if (phone && !/^(\+|00)?\d{8,15}$/.test(phone)) errors.phone = 'شماره درست به نظر نمی‌رسد.';
  if (!phone && !String(f.insta || '').trim()) errors.phone = 'یک راه تماس (شماره یا اینستاگرام) لازم است.';
  const ok = !Object.keys(errors).length;
  // The request record the site will send to the app once the server exists (contract §2, type «custom»).
  const request = ok ? {
    kind: 'request', v: 1, id: f.id || newId(), type: 'custom', productId: f.productId || null,
    name: String(f.name).trim(), phone, insta: String(f.insta || '').trim().replace(/^@/, ''),
    message: [`نوع: ${f.kind}`, f.metal && `فلز: ${f.metal}`, f.stone && `سنگ: ${f.stone}`, f.size && `سایز: ${String(f.size).trim().slice(0, 60)}`, f.when && `زمان: ${String(f.when).trim()}`, `طرح: ${String(f.idea).trim()}`].filter(Boolean).join('\n'),
    budget: f.budget || '', createdAt: (f.now || new Date()).toISOString(),
  } : null;
  const message = ok ? [
    'سلام، درخواست سفارش اختصاصی دارم.',
    `نوع: ${f.kind}`,
    f.metal ? `فلز: ${f.metal}` : '',
    f.stone ? `سنگ: ${f.stone}` : '',
    f.size ? `سایز: ${String(f.size).trim().slice(0, 60)}` : '',
    f.budget ? `بودجه: ${f.budget}` : '',
    f.when ? `زمان: ${String(f.when).trim()}` : '',
    `طرح: ${String(f.idea).trim()}`,
    `نام: ${String(f.name).trim()}`,
    phone ? `تماس: ${phone}` : '',
    f.insta ? `اینستاگرام: @${String(f.insta).trim().replace(/^@/, '')}` : '',
  ].filter(Boolean).join('\n') : '';
  return { ok, errors, message, request };
}

// Request from a product page (contract §2, types «buy» and «question»): reaches the app's inbox with the product's code.
// Returns { ok, errors, request, message } like customRequest; message is the same text for WhatsApp/Instagram.
export const ASK_TYPES = { buy: 'می‌خواهم بخرم', question: 'سؤال دارم' };
export function productRequest(p, f) {
  const errors = {};
  const type = f.type === 'question' ? 'question' : 'buy';
  const phone = latinDigits(f.phone).replace(/[\s\-()]/g, '');
  const insta = String(f.insta || '').trim().replace(/^@/, '');
  const note = String(f.note || '').trim();
  if (!String(f.name || '').trim()) errors.name = 'نام خود را بنویسید.';
  if (phone && !/^(\+|00)?\d{8,15}$/.test(phone)) errors.phone = 'شماره درست به نظر نمی‌رسد.';
  if (insta && !/^[A-Za-z0-9._]{1,30}$/.test(insta)) errors.phone = 'آیدی اینستاگرام درست به نظر نمی‌رسد.';
  if (!phone && !insta) errors.phone = 'یک راه تماس (شماره یا اینستاگرام) لازم است.';
  if (type === 'question' && note.length < 3) errors.note = 'سؤال خود را بنویسید.';
  if (note.length > 1500) errors.note = 'کوتاه‌تر بنویسید.';
  const ok = !Object.keys(errors).length;
  // f.choice (choiceOf on the product page): single or pair, size; its price replaces the pair price.
  const ch = f.choice || null, price = ch ? ch.price : p.price, what = ch && ch.label ? ` (${ch.label})` : '';
  const head = type === 'buy' ? `خرید «${p.title}»${what}${price ? ` به قیمت ${fmt(price)} تومان` : ''}` : `سؤال دربارهٔ «${p.title}»${what}`;
  const request = ok ? { kind: 'request', v: 1, id: f.id || newId(), type, productId: p.id, name: String(f.name).trim(), phone, insta,
    message: [head, note].filter(Boolean).join('\n'), budget: '', createdAt: (f.now || new Date()).toISOString() } : null;
  const message = ok ? ['سلام، وقت بخیر.', head, note, `کد محصول: ${p.id}`, `نام: ${String(f.name).trim()}`,
    phone ? `تماس: ${phone}` : '', insta ? `اینستاگرام: @${insta}` : ''].filter(Boolean).join('\n') : '';
  return { ok, errors, request, message };
}

export const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

// Contact links from site.json. WhatsApp takes an Iranian mobile (09…) or an international number.
export function waLink(number, text) {
  let n = latinDigits(number).replace(/\D/g, '');
  if (!n) return '';
  if (n.startsWith('00')) n = n.slice(2); else if (n.startsWith('0')) n = '98' + n.slice(1);
  return `https://wa.me/${n}${text ? '?text=' + encodeURIComponent(text) : ''}`;
}
export const igLink = h => (h = String(h || '').trim().replace(/^@/, '')) ? `https://instagram.com/${encodeURIComponent(h)}` : '';
export const tgLink = h => (h = String(h || '').trim().replace(/^@/, '')) ? `https://t.me/${encodeURIComponent(h)}` : '';

// Routes (hash based: works on any static host, no server rewrite rules needed).
// #/  #/shop?cat=&avail=&sort=&q=  #/p/<id>  #/custom  #/saved  #/about  #/care  #/contact
export function parseRoute(hash) {
  const h = String(hash || '').replace(/^#/, '') || '/';
  const [path, qs = ''] = h.split('?');
  const parts = path.split('/').filter(Boolean).map(s => { try { return decodeURIComponent(s); } catch { return s; } });
  const query = Object.fromEntries(new URLSearchParams(qs));
  const page = parts[0] || 'home';
  if (page === 'p' && parts[1]) return { page: 'product', id: parts[1], query };
  if (page === 'collection' && parts[1]) return { page: 'collection', id: parts[1], query };
  if (page === 'order' && parts[1]) return { page: 'order', id: parts[1], query };
  if (page === 'track' && parts[1]) return { page: 'track', id: parts[1], query };   // decision 38
  if (['home', 'shop', 'ashna', 'custom', 'saved', 'about', 'care', 'contact', 'preview', 'account', 'collections', 'mix', 'cart', 'checkout'].includes(page)) return { page, query };
  return { page: 'notfound', query };
}
export function shopHash(q) {
  const s = new URLSearchParams(Object.entries(q).filter(([, v]) => v && !(v === 'new'))).toString();
  return '#/shop' + (s ? '?' + s : '');
}

// ---------- one real page per product (written by the sync tool, decision 29) ----------
// A real address (p/<id>.html) so search engines and WhatsApp/Telegram previews see the product's own title, photo
// and price; people get the same site (the page loads main.js, which renders that product).
export const pageFile = id => `p/${String(id).replace(/[^\w-]/g, '')}.html`;

export function productPage(tpl, p, base) {
  base = String(base || '').replace(/\/?$/, '/');
  const abs = u => base ? new URL(u, base).href : u;
  const url = abs(pageFile(p.id));
  const kind = [p.type || p.category, p.material === 'نقره' ? 'نقرهٔ ۹۲۵' : p.material].filter(Boolean).join('، ');
  const title = `${p.title}${kind ? ' — ' + kind : ''} | Seenzhin`;
  const desc = (p.desc || `${p.title}${kind ? '، ' + kind : ''}؛ دست‌ساز سین‌ژین. ${AVAIL[p.availability].hint}.`).replace(/\s+/g, ' ').slice(0, 160);
  const img = p.photos[0] ? abs(p.photos[0]) : abs('img/logo-sun.png');
  const ld = { '@context': 'https://schema.org', '@type': 'Product', name: p.title, description: p.desc || undefined,
    image: p.photos.map(abs), sku: p.id, url, brand: { '@type': 'Brand', name: 'Seenzhin' }, category: p.category || undefined,
    offers: p.price ? { '@type': 'Offer', url, price: p.price * 10, priceCurrency: 'IRR',
      availability: p.availability === 'available' ? 'https://schema.org/InStock' : 'https://schema.org/PreOrder' } : undefined };
  const head = [
    `<base href="../">`,
    `<link rel="canonical" href="${esc(url)}">`,
    `<script type="application/ld+json" id="ld">${JSON.stringify(ld).replace(/</g, '\\u003c')}</script>`,
  ].join('\n  ');
  // What a reader without JavaScript (or a search engine) sees; main.js replaces it with the full page.
  const body = `<article class="static-p"><h1>${esc(p.title)}</h1>${kind ? `<p>${esc(kind)}</p>` : ''}`
    + (p.photos[0] ? `<img src="${esc(p.photos[0])}" alt="${esc(p.title)}" width="640">` : '')
    + `<p>${p.price ? toman(p.price) : 'قیمت: تماس بگیرید'}، ${AVAIL[p.availability].name}</p>`
    + (p.desc ? `<p>${esc(p.desc)}</p>` : '') + `<p><a href="#/shop">همهٔ قطعه‌های سین‌ژین</a></p></article>`;
  const setMeta = (h, attr, k, v) => h.replace(new RegExp(`(<meta ${attr}="${k}" content=")[^"]*(")`), (_, a, b) => a + esc(v) + b);
  let h = tpl.replace('<meta charset="utf-8">', () => `<meta charset="utf-8">\n  ${head}`)
    .replace(/<title>[^<]*<\/title>/, () => `<title>${esc(title)}</title>`);
  h = setMeta(h, 'name', 'description', desc);
  h = setMeta(h, 'property', 'og:type', 'product');
  h = setMeta(h, 'property', 'og:title', title);
  h = setMeta(h, 'property', 'og:description', desc);
  h = setMeta(h, 'property', 'og:image', img).replace(/(<meta property="og:image"[^>]*>)/, (m) => `${m}\n  <meta property="og:url" content="${esc(url)}">`);
  h = h.replace('<body>', () => `<body data-product="${esc(p.id)}">`)
    .replace('href="#app"', () => `href="${esc(pageFile(p.id))}#app"`)
    .replace('<main id="app" tabindex="-1"></main>', () => `<main id="app" tabindex="-1">${body}</main>`);
  return h;
}

// sitemap.xml for search engines: home, shop, every product page.
export function sitemap(items, base, at) {
  base = String(base || '').replace(/\/?$/, '/');
  const day = String(at || '').slice(0, 10);
  const u = loc => `  <url><loc>${esc(loc)}</loc>${day ? `<lastmod>${day}</lastmod>` : ''}</url>`;
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n`
    + [u(base), ...items.map(p => u(new URL(pageFile(p.id), base).href))].join('\n') + '\n</urlset>\n';
}
