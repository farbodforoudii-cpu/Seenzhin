// Website core (site/js/catalog.js): data cleaning, filters, messages, links, routes.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  normalize, filterItems, categoriesOf, related, specs, orderMessage, customRequest, waLink, igLink,
  parseRoute, shopHash, shortPrice, toman, catSlug,
} from '../site/js/catalog.js';
import { defaultSettings } from '../js/model.js';
import { siteCatalog, catalogFile } from '../js/site.js';
import { catalogOk } from '../site/js/catalog.js';

// The app's public catalog is accepted as is (contract between app and site).
const st = defaultSettings(); st.prices.silver = 100000;
const fromApp = siteCatalog([{ id: 'a', cat: 'jewelry', sub: 'گوشواره', level: 'designed', material: 'silver', weight: 8, invoice: 1, stone: 0,
  title: 'شکوفه', desc: 'دست‌ساز', photos: ['x.jpg'], onSite: true, approved: { price: 12000000 } }], st, () => ({ left: 1 }));
const n0 = normalize({ items: fromApp });
assert.equal(n0.length, 1);
assert.deepEqual({ ...n0[0], order: undefined }, { id: 'a', title: 'شکوفه', desc: 'دست‌ساز', category: 'گوشواره', type: 'گوشواره', material: 'نقره',
  weight: 8, price: 12000000, availability: 'available', photos: ['x.jpg'], small: ['x.jpg'], order: undefined, collection: 'jewelry', single: null, sizes: [], role: '', dims: '', clasp: '' });

// The exported file (contract v1): photos as { id, data }, later { id, url }.
const file = catalogFile(fromApp, { 'x.jpg': 'data:image/jpeg;base64,AAAA' }, new Date('2026-11-28T09:00:00Z'));
assert.ok(catalogOk(file));
assert.deepEqual(normalize(file)[0].photos, ['data:image/jpeg;base64,AAAA']);
assert.deepEqual(normalize({ ...file, items: [{ ...file.items[0], photos: [{ id: 'a', url: 'https://cdn/a.jpg' }, { id: 'b' }, { id: 'c', url: 'javascript:alert(1)' }] }] })[0].photos, ['https://cdn/a.jpg']);
// Anything that is not a Seenzhin v1 catalog in tomans is refused, not shown wrongly.
for (const bad of [{ ...file, v: 2 }, { ...file, app: 'hesab' }, { ...file, kind: 'request' }, { ...file, currency: 'USD' }, { items: 3 }, null, 'x']) {
  assert.equal(catalogOk(bad), false); assert.equal(normalize(bad).length, 0);
}

// Malformed rows are dropped, duplicates removed, unknown availability → made to order.
const items = normalize([
  { id: 1, title: 'الف', category: 'جواهرات', type: 'گوشواره', price: 20000000, availability: 'available', photos: ['a', 3, ''] },
  { id: 2, title: 'ب', category: 'جواهرات', type: 'انگشتر', price: 9000000, availability: 'weird' },
  { id: 3, title: 'تابلو کوه', category: 'تابلوی نقره', price: 0, availability: 'available' },
  { id: 4, title: '' }, null, { id: 1, title: 'تکراری' },
  { id: 5, title: 'قو', category: 'تندیس و مجسمه', desc: 'برنز', price: 50000000, availability: 'made-to-order' },
]);
assert.deepEqual(items.map(p => p.id), ['1', '2', '3', '5']);
assert.deepEqual(items[0].photos, ['a']);
assert.equal(items[1].availability, 'made-to-order');
assert.equal(items[2].price, null);
assert.equal(normalize(null).length, 0);
assert.equal(normalize({ nope: 1 }).length, 0);

// Filters and sort; items without a price always go last.
// Decision 37: old catalogs read like new ones (each jewel its own category, panels and sculptures «برای فضا»).
assert.deepEqual(filterItems(items, { cat: 'earrings' }).map(p => p.id), ['1']);
assert.deepEqual(filterItems(items, { cat: 'space' }).map(p => p.id), ['3', '5']);
assert.deepEqual([items[2].category, items[2].type], ['برای فضا', 'تابلوی نقره']);
assert.equal(normalize([{ id: 9, title: 'گل', category: 'جواهرات', type: 'سنجاق' }])[0].category, 'گل‌سینه');
assert.deepEqual(filterItems(items, { avail: 'available' }).map(p => p.id), ['1', '3']);
assert.deepEqual(filterItems(items, { sort: 'cheap' }).map(p => p.id), ['2', '1', '5', '3']);
assert.deepEqual(filterItems(items, { sort: 'dear' }).map(p => p.id), ['5', '1', '2', '3']);
assert.deepEqual(filterItems(items, { q: 'كوه' }).map(p => p.id), ['3']);       // Arabic kaf still finds کوه
assert.deepEqual(filterItems(items, { q: 'برنز' }).map(p => p.id), ['5']);      // description is searched
assert.deepEqual(filterItems(items, { q: 'نیست' }), []);
assert.equal(catSlug('دسته‌ای تازه'), 'دسته‌ای تازه');
assert.deepEqual(parseRoute('#/track/tabc123'), { page: 'track', id: 'tabc123', query: {} });   // decision 38
assert.deepEqual(parseRoute('#/ashna'), { page: 'ashna', query: {} });   // decision 40: the Ashna tab
// Decision 40: product lines (old roles mapped); a jewel's typed size and clasp are not shown; a panel's size is.
{
  const L = normalize({ items: [
    { id: 'a', title: 'آ', category: 'انگشتر', role: 'statement', dims: '۲ سانتی‌متر', clasp: 'قفل' },
    { id: 'b', title: 'ب', category: 'برای فضا', type: 'تابلوی نقره', role: 'ashna', w: 30, h: 40 }, { id: 'c', title: 'پ', category: 'برای فضا', role: 'x' }] });
  assert.deepEqual(L.map(p => [p.role, p.dims, p.clasp, p.collection]), [['signature', '', '', 'jewelry'], ['', '۳۰ × ۴۰ سانتی‌متر', '', 'ashna'], ['', '', '', 'objects']]);
}

assert.deepEqual(categoriesOf(items).map(c => [c.slug, c.count]), [['rings', 1], ['earrings', 1], ['space', 2]]);
assert.deepEqual(related(items, items[0]).map(p => p.id)[0], '2');               // jewelry with jewelry (same type scores)
assert.ok(!related(items, items[0]).some(p => p.id === '1'));

// Specs: silver is shown as 925; unknown fields left out.
const sp = specs({ ...items[0], material: 'نقره', weight: 9.5 });
assert.deepEqual(sp.map(s => s[0]), ['دسته', 'فلز', 'وزن تقریبی']);   // availability has its own line above
assert.equal(sp[1][1], 'نقرهٔ ۹۲۵');
assert.ok(sp[2][1].includes('۹٫۵'));
assert.deepEqual(specs(items[2]).map(s => s[0]), ['دسته']);

// Prices: Persian digits, wrapped in isolates (Safari number+unit bug).
assert.equal(toman(12500000), '⁦۱۲٬۵۰۰٬۰۰۰⁩ تومان');
assert.equal(shortPrice(12500000), '⁦۱۲٫۵⁩ میلیون تومان');
assert.equal(shortPrice(118000000), '⁦۱۱۸⁩ میلیون تومان');
assert.equal(shortPrice(1250000000), '⁦۱٫۲۵⁩ میلیارد تومان');
assert.equal(shortPrice(null), '');

// Order message carries name, price and product code.
const m = orderMessage(items[1], 'https://x/#/p/2');
assert.ok(m.includes('«ب»') && m.includes('سفارش ساخت') && m.includes('۹٬۰۰۰٬۰۰۰') && m.includes('کد محصول: 2') && m.endsWith('https://x/#/p/2'));
assert.ok(!orderMessage(items[0]).includes('سفارش ساخت'));

// Custom order: validation and message.
let r = customRequest({});
assert.equal(r.ok, false);
assert.deepEqual(Object.keys(r.errors).sort(), ['idea', 'kind', 'name', 'phone']);
r = customRequest({ name: 'سارا', kind: 'جواهر', idea: 'گوشوارهٔ نقره با نقش انار', phone: '۰۹۱۲ ۱۲۳ ۴۵۶۷', metal: 'نقره', budget: 'تا ۲۰ میلیون' });
assert.equal(r.ok, true);
assert.ok(r.message.includes('تماس: 09121234567') && r.message.includes('فلز: نقره') && r.message.includes('نوع: جواهر'));
// …and the request record for the app (contract §2) is ready for when the server exists.
assert.equal(r.request.kind, 'request'); assert.equal(r.request.v, 1); assert.equal(r.request.type, 'custom');
assert.equal(r.request.phone, '09121234567'); assert.equal(r.request.productId, null);
assert.ok(r.request.message.includes('طرح: گوشوارهٔ نقره با نقش انار') && !isNaN(Date.parse(r.request.createdAt)) && r.request.id);
assert.equal(customRequest({}).request, null);
r = customRequest({ name: 'سارا', kind: 'جواهر', idea: 'گوشوارهٔ نقره با نقش انار', insta: '@sara' });
assert.equal(r.ok, true); assert.ok(r.message.includes('اینستاگرام: @sara'));
assert.equal(customRequest({ name: 'x', kind: 'جواهر', idea: 'یک طرح بلند کافی', phone: '12' }).errors.phone, 'شماره درست به نظر نمی‌رسد.');

// Contact links.
assert.equal(waLink('09121234567', 'سلام'), 'https://wa.me/989121234567?text=%D8%B3%D9%84%D8%A7%D9%85');
assert.equal(waLink('+44 7700 900123'), 'https://wa.me/447700900123');
assert.equal(waLink('0049 151 1234'), 'https://wa.me/491511234');
assert.equal(waLink(''), '');
assert.equal(igLink('@seenzhin'), 'https://instagram.com/seenzhin');
assert.equal(igLink(''), '');

// Routes.
assert.deepEqual(parseRoute(''), { page: 'home', query: {} });
assert.deepEqual(parseRoute('#/shop?cat=panel&sort=cheap'), { page: 'shop', query: { cat: 'panel', sort: 'cheap' } });
assert.deepEqual(parseRoute('#/p/s%2001'), { page: 'product', id: 's 01', query: {} });
assert.equal(parseRoute('#/p').page, 'notfound');
assert.equal(parseRoute('#/nope').page, 'notfound');
assert.equal(shopHash({ cat: 'panel', sort: 'new', q: '' }), '#/shop?cat=panel');
assert.equal(shopHash({}), '#/shop');

// The catalog the site serves is valid, and holds only public fields (never cost, factors, stock counts or customers).
import { existsSync } from 'node:fs';
const liveUrl = new URL('../site/data/catalog.json', import.meta.url);
const live = JSON.parse(readFileSync(existsSync(liveUrl) ? liveUrl : new URL('./fixtures/site-sample-catalog.json', import.meta.url)));
assert.ok(catalogOk(live) && live.app === 'seenzhin' && live.v === 1);
assert.equal(normalize(live).length, live.items.length);
// Contract decisions 33, 37, 40–41: role is the public product line; dims is
// the panel's size. Legacy clasp is accepted only as a public display string.
// Independent allowlist: don't derive validation from the exporter itself.
const PUBLIC = ['id', 'title', 'desc', 'category', 'type', 'material', 'weight', 'price', 'availability', 'photos', 'collection', 'single', 'sizes', 'role', 'dims', 'clasp'];
const allowedKeys = (obj, allowed, label) => {
  assert.ok(obj && typeof obj === 'object' && !Array.isArray(obj), label + ' must be an object');
  for (const k of Object.keys(obj)) assert.ok(allowed.includes(k), `${label} field «${k}» is not public`);
};
const textOrNull = v => v == null || typeof v === 'string';
const publicPhoto = photo => {
  allowedKeys(photo, ['id', 'url', 'small'], 'photo');
  assert.ok(Object.values(photo).every(v => typeof v === 'string'), 'photo fields must be text');
};
function validatePublicCatalog(file) {
  allowedKeys(file, ['app', 'kind', 'v', 'at', 'currency', 'items', 'collections', 'prep', 'policy', 'brand'], 'catalog');
  for (const it of file.items) {
    allowedKeys(it, PUBLIC, 'catalog item');
    for (const k of ['id', 'title', 'desc', 'category', 'type', 'material', 'availability', 'collection', 'dims', 'clasp'])
      assert.ok(textOrNull(it[k]), k + ' must be text');
    for (const k of ['weight', 'price', 'single'])
      assert.ok(it[k] == null || (typeof it[k] === 'number' && Number.isFinite(it[k])), k + ' must be numeric');
    if (it.role != null) assert.ok(['', 'signature', 'regular', 'entry', 'statement', 'ashna'].includes(it.role), 'unknown public product line');
    for (const ph of it.photos || []) publicPhoto(ph);
    for (const sz of it.sizes || []) {
      allowedKeys(sz, ['v', 'ready'], 'size');
      assert.ok(typeof sz.v === 'string' && typeof sz.ready === 'boolean');
    }
  }
  for (const c of file.collections || []) {
    allowedKeys(c, ['id', 'name', 'desc', 'status'], 'collection');
    assert.ok(Object.values(c).every(v => typeof v === 'string'));
  }
  if (file.prep) {
    allowedKeys(file.prep, ['min', 'max'], 'prep');
    assert.ok(Object.values(file.prep).every(v => typeof v === 'number' && Number.isFinite(v)));
  }
  if (file.policy) {
    allowedKeys(file.policy, ['shipping', 'exchange', 'services', 'packaging'], 'policy');
    assert.ok(Object.values(file.policy).every(v => typeof v === 'string'));
  }
  if (file.brand) {
    allowedKeys(file.brand, ['hero', 'ashna', 'packaging', 'process', 'style', 'about'], 'brand');
    for (const photos of Object.values(file.brand)) for (const ph of photos) publicPhoto(ph);
  }
}
validatePublicCatalog(live);
// Exercise the current contract even when the committed snapshot is older.
const current = { ...live, items: [{ id: 'synthetic', title: 'test', role: 'signature', dims: '30 × 40',
  photos: [{ id: 'p', url: 'img/p/p.jpg', small: 'img/p/p-s.jpg' }], sizes: [{ v: '52', ready: true }] }] };
validatePublicCatalog(current);
for (const forbidden of ['invoice', 'cost', 'stock', 'customer', 'approved', 'factors']) {
  assert.throws(() => validatePublicCatalog({ ...current, items: [{ ...current.items[0], [forbidden]: 1 }] }), /not public/);
}
assert.throws(() => validatePublicCatalog({ ...current, items: [{ ...current.items[0], sizes: [{ v: '52', ready: true, cost: 1 }] }] }), /not public/);
assert.throws(() => validatePublicCatalog({ ...current, items: [{ ...current.items[0], photos: [{ id: 'p', url: 'p.jpg', customer: 'synthetic' }] }] }), /not public/);
assert.throws(() => validatePublicCatalog({ ...current, customers: [] }), /not public/);
console.log('site core ok');
{
  // Small copies: used when the catalog has them, the full photo otherwise; same order as the photos.
  const { normalize } = await import('../site/js/catalog.js');
  const [p] = normalize({ app: 'seenzhin', kind: 'catalog', v: 1, items: [{ id: 'a', title: 't', photos: [{ id: '1', url: 'img/p/1.jpg', small: 'img/p/1-s.jpg' }, { id: '2', url: 'img/p/2.jpg' }, { id: '3', url: 'javascript:x', small: 'img/p/3-s.jpg' }] }] });
  assert.deepEqual(p.photos, ['img/p/1.jpg', 'img/p/2.jpg']);
  assert.deepEqual(p.small, ['img/p/1-s.jpg', 'img/p/2.jpg']);
  console.log('small photos ok');
}
{
  // One real page per product (decision 29): own title, description, photo, price and address; nothing unescaped.
  const { normalize, productPage, pageFile, sitemap } = await import('../site/js/catalog.js');
  const tpl = readFileSync(new URL('../site/index.html', import.meta.url), 'utf8');
  const base = 'https://example.org/site/';
  const [p] = normalize({ app: 'seenzhin', kind: 'catalog', v: 1, items: [{ id: 'ab-1', title: 'انگشتر <b>"$&"</b>', desc: '', category: 'جواهرات',
    type: 'انگشتر', material: 'نقره', price: 7300000, availability: 'available', photos: [{ id: '1', url: 'img/p/1.jpg' }] }] });
  assert.equal(pageFile('a/../b'), 'p/ab.html');
  const h = productPage(tpl, p, base);
  assert.ok(h.includes('<base href="../">'));
  assert.ok(h.includes('<link rel="canonical" href="https://example.org/site/p/ab-1.html">'));
  assert.ok(h.includes('<meta property="og:image" content="https://example.org/site/img/p/1.jpg">'));
  assert.ok(h.includes('<meta property="og:url" content="https://example.org/site/p/ab-1.html">'));
  assert.ok(h.includes('<meta property="og:type" content="product">'));
  assert.ok(h.includes('<title>انگشتر &lt;b&gt;&quot;$&amp;&quot;&lt;/b&gt; — انگشتر، نقرهٔ ۹۲۵ | Seenzhin</title>'));
  assert.ok(!h.includes('<b>"'), 'title must be escaped everywhere');
  assert.ok(h.includes('<body data-product="ab-1">'));
  assert.ok(h.includes('href="p/ab-1.html#app"'), 'skip link stays on the page despite <base>');
  const ld = JSON.parse(h.match(/<script type="application\/ld\+json" id="ld">(.*?)<\/script>/)[1]);
  assert.equal(ld.offers.price, 73000000); assert.equal(ld.offers.priceCurrency, 'IRR');
  assert.equal(ld.offers.availability, 'https://schema.org/InStock');
  assert.ok(!/<\/b>/.test(h.match(/id="ld">(.*?)<\/script>/)[1]), 'no raw tags inside JSON-LD');
  assert.ok(/<main id="app" tabindex="-1"><article class="static-p">/.test(h));
  const sm = sitemap([p], base, '2026-11-28T09:00:00Z');
  assert.ok(sm.includes('<loc>https://example.org/site/</loc><lastmod>2026-11-28</lastmod>'));
  assert.ok(sm.includes('<loc>https://example.org/site/p/ab-1.html</loc>'));
  console.log('product pages ok');
}
{
  // Product page request (contract §2, buy/question): same limits as the server, product code attached.
  const { normalize, productRequest } = await import('../site/js/catalog.js');
  const [p] = normalize({ app: 'seenzhin', kind: 'catalog', v: 1, items: [{ id: 'ab-1', title: 'چشم و اشک', price: 19000000, photos: [] }] });
  const now = new Date('2026-11-29T08:00:00Z');
  let r = productRequest(p, { type: 'buy', name: '', phone: '', insta: '' });
  assert.equal(r.ok, false); assert.ok(r.errors.name && r.errors.phone);
  r = productRequest(p, { type: 'question', name: 'مریم', phone: '۰۹۱۲ ۳۴۵ ۶۷۸۹', note: '' });
  assert.ok(r.errors.note, 'a question needs its text');
  r = productRequest(p, { type: 'buy', name: 'مریم', insta: 'bad id!' }); assert.ok(r.errors.phone);
  r = productRequest(p, { type: 'buy', name: ' مریم ', phone: '۰۹۱۲ ۳۴۵ ۶۷۸۹', id: 'x1', now });
  assert.equal(r.ok, true);
  assert.deepEqual(r.request, { kind: 'request', v: 1, id: 'x1', type: 'buy', productId: 'ab-1', name: 'مریم', phone: '09123456789', insta: '',
    message: 'خرید «چشم و اشک» به قیمت ۱۹٬۰۰۰٬۰۰۰ تومان', budget: '', createdAt: '2026-11-29T08:00:00.000Z' });
  assert.ok(r.message.includes('کد محصول: ab-1') && r.message.includes('تماس: 09123456789'));
  r = productRequest(p, { type: 'question', name: 'Sara', insta: '@sara.k', note: 'سایز؟', now });
  assert.equal(r.request.type, 'question'); assert.equal(r.request.insta, 'sara.k'); assert.equal(r.request.message, 'سؤال دربارهٔ «چشم و اشک»\nسایز؟');
  r = productRequest(p, { type: 'weird', name: 'a', phone: '09123456789' }); assert.equal(r.request.type, 'buy', 'unknown type falls back to buy');
  console.log('product requests ok');
}
{
  // Decision 33: options, collections, Mix & Match.
  const { normalize, extrasOf, BASE_COLLECTIONS, choiceOf, mixable, mixTotal, mixMessage, parseRoute, prepText, orderMessage, productRequest } = await import('../site/js/catalog.js');
  const items = normalize({ app: 'seenzhin', kind: 'catalog', v: 1, items: [
    { id: 'e1', title: 'نسیم', type: 'گوشواره', price: 11000000, single: 6050000, collection: 'ashna', availability: 'available', photos: [] },
    { id: 'e2', title: 'باران', type: 'گوشواره', price: 9000000, single: 5000000, collection: 'ashna', availability: 'made-to-order', photos: [] },
    { id: 'e3', title: 'جفت فقط', type: 'گوشواره', price: 8000000, collection: 'ashna', photos: [] },
    { id: 'r1', title: 'موج', type: 'انگشتر', price: 7000000, availability: 'available', sizes: [{ v: '52', ready: true }, { v: '56' }, { v: '' }], photos: [] },
    { id: 'x', title: 'بد', single: -1, sizes: 'nope', photos: [] },
  ] });
  assert.deepEqual(items[3].sizes, [{ v: '52', ready: true }, { v: '56', ready: false }], 'empty sizes dropped');
  assert.equal(items[4].single, null); assert.deepEqual(items[4].sizes, []);
  assert.deepEqual(extrasOf({ collections: [{ id: 'ashna', name: ' آشنا ', status: 'x' }, { name: 'بی‌شناسه' }], prep: { min: 0 } }),
    { collections: [{ id: 'ashna', name: 'آشنا', desc: '', status: 'live' }, ...BASE_COLLECTIONS.slice(1)], prep: { min: 10, max: 14 }, policy: {}, brand: {} });
  // Decision 41: the three collections always exist, first and in order; Servin's own come after.
  assert.deepEqual(extrasOf({ collections: [{ id: 'c1', name: 'باغ' }, { id: 'objects', name: 'OBJECTS | اشیا', desc: 'x' }] }).collections.map(c => c.id + ':' + c.desc.slice(0, 1)),
    ['ashna:م', 'jewelry:ت', 'objects:x', 'c1:']);
  assert.deepEqual(extrasOf({ brand: { hero: [{ id: 'h', url: 'img/b/h.jpg', small: 'img/b/h-s.jpg' }, { id: 'x', url: 'javascript:1' }], Bad: [{ url: 'img/b/z.jpg' }] } }).brand,
    { hero: [{ url: 'img/b/h.jpg', small: 'img/b/h-s.jpg' }] });
  // Decision 37: only known policy texts, trimmed; empty or foreign keys are dropped.
  assert.deepEqual(extrasOf({ policy: { shipping: ' ارسال پیشتاز ', exchange: '', secret: 'x' } }).policy, { shipping: 'ارسال پیشتاز' });
  assert.deepEqual(specs({ category: 'گوشواره', type: 'گوشواره', dims: '2 × 3 سانتی‌متر', clasp: 'قفل میخی' }),
    [['دسته', 'گوشواره'], ['اندازه', '۲ × ۳ سانتی‌متر'], ['نوع اتصال', 'قفل میخی']]);
  assert.equal(prepText({ min: 10, max: 14 }), 'آماده‌سازی ۱۰ تا ۱۴ روز کاری');
  let c = choiceOf(items[0], { kind: 'single' });
  assert.deepEqual([c.kind, c.price, c.made, c.needSize, c.label], ['single', 6050000, false, false, 'لنگهٔ تک']);
  c = choiceOf(items[2], { kind: 'single' });
  assert.deepEqual([c.kind, c.price], ['pair', 8000000], 'no single price → pair only');
  c = choiceOf(items[3], {});
  assert.ok(c.needSize && !c.made);
  c = choiceOf(items[3], { size: '56' });
  assert.deepEqual([c.size, c.made, c.label], ['56', true, 'سایز ۵۶'], 'a size not ready is made after the order');
  assert.equal(choiceOf(items[1], {}).made, true, 'made-to-order product');
  assert.ok(orderMessage(items[3], 'u', c).includes('انتخاب: سایز ۵۶'));
  const req = productRequest(items[0], { type: 'buy', name: 'مریم', phone: '09123456789', choice: choiceOf(items[0], { kind: 'single' }), now: new Date(0) });
  assert.equal(req.request.message, 'خرید «نسیم» (لنگهٔ تک) به قیمت ۶٬۰۵۰٬۰۰۰ تومان');
  assert.deepEqual(mixable(items, 'ashna').map(p => p.id), ['e1', 'e2']);
  assert.deepEqual(mixable(items).map(p => p.id), ['e1', 'e2']);
  assert.equal(mixTotal(items[0], items[1]), 11050000);
  const mm = mixMessage(items[0], items[1], 'u');
  assert.ok(mm.includes('گوش راست: «نسیم»، کد e1') && mm.includes('گوش چپ: «باران»، کد e2') && mm.includes('۱۱٬۰۵۰٬۰۰۰'));
  assert.deepEqual(parseRoute('#/collection/ashna'), { page: 'collection', id: 'ashna', query: {} });
  assert.deepEqual(parseRoute('#/collections').page, 'collections');
  assert.deepEqual(parseRoute('#/mix?c=ashna&a=e1'), { page: 'mix', query: { c: 'ashna', a: 'e1' } });
  console.log('options, collections, mix ok');
}
