// Buying options for the site (decision 33): collections, single earring price, sizes, preparation time.
// Pure logic, tested in tests/shopopts.test.mjs; the screens are in js/app.js.
const FA = '۰۱۲۳۴۵۶۷۸۹';
const latin = s => String(s ?? '').replace(/[۰-۹]/g, d => FA.indexOf(d)).replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d));

export const DEFAULT_PREP = { min: 10, max: 14 };     // working days, for anything made after the order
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
  const c = collectionOf(st, p.collection);
  if (c) out.collection = c.id;
  if (isEarring(p) && p.single > 0) out.single = Math.round(p.single);
  if (p.sizes && p.sizes.length) out.sizes = p.sizes.map(s => ({ v: String(s.v), ready: !!s.ready }));
  return out;
}
// Site-wide: collections (name, short text, live or «soon») and the preparation time.
export function siteExtras(st) {
  const prep = st && st.prep && st.prep.min > 0 && st.prep.max >= st.prep.min ? { min: st.prep.min, max: st.prep.max } : DEFAULT_PREP;
  return {
    collections: ((st && st.collections) || []).map(c => ({ id: c.id, name: c.name, desc: c.desc || '', status: c.status === 'soon' ? 'soon' : 'live' })),
    prep,
  };
}
