// The site's catalog from the server's public source (seenzhin_site_catalog): the app's own rules, so the site shows
// exactly what the app would export. Used by the scheduled sync (site/tools/sync-catalog.mjs, with photos) and by the
// site itself on every visit (site/js/live.js, without photos) so prices and availability are live (decision 36).
import { defaultSettings, unitsOf } from './model.js';
import { siteCatalog, catalogFile } from './site.js';

export function buildCatalog(src, now = new Date()) {
  if (!src || src.app !== 'seenzhin' || src.kind !== 'site-source' || !Array.isArray(src.products)) throw new Error('unexpected source');
  const st = defaultSettings();
  if (src.suppliers) st.suppliers = { ...st.suppliers, ...src.suppliers };
  st.collections = src.collections || []; if (src.prep) st.prep = src.prep;   // decision 33
  if (src.policy) st.policy = src.policy;   // decision 37: only the parts Servin switched on
  if (src.brandPhotos) st.brandPhotos = src.brandPhotos;   // decision 37: brand photos for the site
  const invoices = (src.sales || []).map(s => ({ items: [{ productId: s.productId, qty: s.qty }], paid: !!s.paid, paidAt: s.at }));
  const units = p => unitsOf(p, invoices, inv => inv.paid);
  // Only an approved price reaches the site (decision 21: the site price changes only after Servin approves).
  const products = src.products.map(p => {
    const value = Number(p.approved?.price);
    return { ...p, approved: Number.isFinite(value) && value > 0 ? { price: value } : undefined };
  });
  // siteCatalog filters hidden products, so output index is not the source index.
  // Match by stable product ID; never display another product's approved price.
  const approvedById = new Map(products.map(p => [p.id, p.approved?.price ?? null]));
  const items = siteCatalog(products, st, units).map(it => ({ ...it, price: approvedById.get(it.id) ?? null }));
  return catalogFile(items, src.photos || {}, now, st);
}
