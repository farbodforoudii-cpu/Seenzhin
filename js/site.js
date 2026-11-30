// What the Seenzhin website may show. Only products marked «روی سایت نشان بده», and only public fields:
// never making cost, factors, workshop numbers or anything about customers.
import { price, catOf, matOf, supplierOf, subOf } from './model.js';
import { siteOptions, siteExtras } from './shopopts.js';

// What a product still needs before it looks right on the site (shown under the switch).
export function siteMissing(p, st) {
  const out = [];
  if (!price(p, st).complete && !(p.approved && p.approved.price)) out.push('قیمت کامل');
  if (!(p.photos && p.photos.length)) out.push('عکس');
  if (!String(p.desc || '').trim()) out.push('توضیح کوتاه فروش');
  if (!String(p.title || '').trim()) out.push('نام');
  return out;
}

// Jewelry first (decision 37): on the site each kind of jewel is its own category (انگشتر، گوشواره…);
// panels, sculptures and crafts share one category «برای فضا», with their app category as the type.
export const SPACE = 'برای فضا';
export function siteKind(cat, sub) {
  if (!cat) return { category: '', type: sub || '' };
  if (cat.id === 'jewelry') return { category: sub || cat.name, type: sub || '' };
  return { category: SPACE, type: cat.name };
}

// The public catalog. `unitsOf(p)` gives ready pieces; none ready → «سفارشی» (made to order) instead of hidden.
export function siteCatalog(products, st, unitsOf) {
  return products.filter(p => p.onSite).map(p => {
    const cat = catOf(p.cat), mt = matOf(p.material), u = unitsOf(p), sub = subOf(p);
    const own = supplierOf(st, p.material) === 'self';
    const { category, type } = siteKind(cat, sub);
    return {
      id: p.id, title: p.title || sub || '', desc: p.desc || '',
      category, type, material: mt && p.material !== 'none' ? mt.name : '',
      weight: own && p.weight ? p.weight : null,
      price: p.approved ? p.approved.price : price(p, st).final,
      availability: u.left > 0 ? 'available' : 'made-to-order',
      photos: p.photos || [],
      ...siteOptions(p, st),   // collection, single earring price, sizes (decision 33)
    };
  });
}

// The file the website reads (v1). Photos travel inside it as data URLs until the site has a live server.
export const CATALOG_VERSION = 1;
// `st` adds the site-wide extras: collections and preparation time (decision 33).
export function catalogFile(items, photoData, now = new Date(), st = null) {
  const out = {
    app: 'seenzhin', kind: 'catalog', v: CATALOG_VERSION, at: now.toISOString(), currency: 'IRT', ...siteExtras(st),
    items: items.map(it => ({ ...it, photos: it.photos.filter(id => photoData[id]).map(id => ({ id, data: photoData[id] })) })),
  };
  // Decision 37: brand photos travel like product photos (only those whose data is here).
  const ex = siteExtras(st);
  out.brand = Object.fromEntries(Object.entries(ex.brand).map(([k, ids]) => [k, ids.filter(id => photoData[id]).map(id => ({ id, data: photoData[id] }))]).filter(([, v]) => v.length));
  return out;
}

const KINDS = ['view', 'save', 'ask', 'cart', 'checkout'];
// The buying funnel over all products (decision 37): viewed → added to the cart → started paying → sold.
// Each step also says what share of the step before it went on (null when the step before is zero).
export function siteFunnel(D) {
  const s = k => D.reduce((a, d) => a + (d[k] || 0), 0);
  const steps = [['view', 'دیدن'], ['cart', 'سبد'], ['checkout', 'شروع پرداخت'], ['sold', 'خرید']].map(([k, name]) => ({ k, name, n: s(k) }));
  return steps.map((x, i) => ({ ...x, pct: i && steps[i - 1].n ? Math.round(x.n / steps[i - 1].n * 100) : null }));
}

// Demand from the website (decision 28): per product on the site, over the last `days` days — how many people viewed,
// saved and asked, and how many were sold (paid invoices). «پربازدید، بی‌فروش» = at least 10 views and no sale.
export function siteDemand(products, signals, sales, now = new Date(), days = 30) {
  const from = new Date(now.getTime() - (days - 1) * 864e5).toISOString().slice(0, 10);
  const sum = {};
  for (const s of signals) if (s.day >= from) for (const [pid, c] of Object.entries(s.counts || {})) {
    const t = (sum[pid] ||= { view: 0, save: 0, ask: 0, cart: 0, checkout: 0 });
    for (const k of KINDS) t[k] += c[k] || 0;
  }
  const since = now.getTime() - days * 864e5;
  return products.filter(p => p.onSite || sum[p.id]).map(p => {
    const t = sum[p.id] || { view: 0, save: 0, ask: 0, cart: 0, checkout: 0 };
    const sold = sales.filter(x => x.productId === p.id && x.at >= since).reduce((a, x) => a + (x.qty || 1), 0);
    return { p, ...t, sold, cold: t.view >= 10 && sold === 0 };
  }).sort((a, b) => b.view - a.view || b.ask - a.ask);
}
