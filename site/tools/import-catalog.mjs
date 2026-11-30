// Turns the app's export (Settings → «خروجی کاتالوگ سایت», contract v1) into the site's own files:
//   site/data/catalog.json  (same format, photos as { id, url })
//   site/img/p/<photo id>.jpg     (full size, for the product gallery)
//   site/img/p/<photo id>-s.jpg   (small, ~640 px, for cards and gallery thumbnails; needs the sharp package)
//   site/p/<product id>.html      (one real page per product: title, photo and price for search engines and link previews)
//   site/sitemap.xml
// Usage: node site/tools/import-catalog.mjs path/to/seenzhin-catalog-YYYY-MM-DD.json
// Only what the app already made public is written (the app's siteCatalog decides the fields).
import { readFileSync, writeFileSync, mkdirSync, rmSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { catalogOk, normalize, productPage, pageFile, sitemap } from '../js/catalog.js';

const SITE = join(dirname(fileURLToPath(import.meta.url)), '..');
const ALLOWED = ['id', 'title', 'desc', 'category', 'type', 'material', 'weight', 'price', 'availability', 'photos', 'collection', 'single', 'sizes', 'role', 'dims', 'clasp'];
const SLOTS = ['hero', 'ashna', 'packaging', 'process', 'style', 'about'];   // decision 37, js/shopopts.js BRAND_SLOTS
const safe = s => String(s).replace(/[^\w-]/g, '');

// Small copies are made with sharp when it is installed (the GitHub job installs it); without it the site simply
// uses the full photo everywhere, as before.
async function shrinker() {
  try { const m = await import('sharp'); const sharp = m.default || m;
    return buf => sharp(buf).rotate().resize({ width: 640, height: 640, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 72, mozjpeg: true }).toBuffer();
  } catch { return null; }
}

// Writes the site's catalog and photo files from a catalog v1 object. Returns { items, photos, changed }.
// When nothing public changed, the old file (and its date) is kept, so a scheduled run makes no commit.
export async function writeSiteCatalog(raw, shrink) {
  if (shrink === undefined) shrink = await shrinker();
  if (!catalogOk(raw) || raw.app !== 'seenzhin' || raw.kind !== 'catalog') throw new Error('not a Seenzhin catalog v1 file');
  const imgDir = join(SITE, 'img', 'p'), brandDir = join(SITE, 'img', 'b');
  for (const d of [imgDir, brandDir]) { if (existsSync(d)) rmSync(d, { recursive: true }); mkdirSync(d, { recursive: true }); }
  let n = 0;
  // One photo { id, data } → files in img/<dir>/ → { id, url, small }.
  const save = async (ph, dir) => {
    const m = /^data:image\/jpeg;base64,(.+)$/.exec(ph && ph.data || '');
    if (!m || !ph.id) return ph && ph.url ? { id: safe(ph.id), url: ph.url } : null;
    const file = `img/${dir}/${safe(ph.id)}.jpg`, buf = Buffer.from(m[1], 'base64');
    writeFileSync(join(SITE, file), buf); n++;
    const rec = { id: safe(ph.id), url: file };
    if (shrink) { const small = `img/${dir}/${safe(ph.id)}-s.jpg`; writeFileSync(join(SITE, small), await shrink(buf)); rec.small = small; }
    return rec;
  };
  const items = [];
  for (const it of raw.items) {
    const out = Object.fromEntries(ALLOWED.filter(k => k in it).map(k => [k, it[k]]));
    const photos = [];
    for (const ph of it.photos || []) { const rec = await save(ph, 'p'); if (rec) photos.push(rec); }
    out.photos = photos;
    items.push(out);
  }
  // Site-wide extras (decision 33): only these fields of each collection, and the preparation range.
  const collections = (raw.collections || []).map(c => ({ id: String(c.id), name: String(c.name || ''), desc: String(c.desc || ''), status: c.status === 'soon' ? 'soon' : 'live' }));
  const prep = raw.prep && raw.prep.min > 0 ? { min: +raw.prep.min, max: +raw.prep.max } : { min: 10, max: 14 };
  // Decision 37: the policy texts Servin switched on, and the brand photos (img/b/).
  const policy = Object.fromEntries(['shipping', 'exchange', 'services', 'packaging'].filter(k => typeof (raw.policy || {})[k] === 'string' && raw.policy[k].trim()).map(k => [k, raw.policy[k].trim().slice(0, 600)]));
  const brand = {};
  for (const k of SLOTS) { const list = []; for (const ph of ((raw.brand || {})[k] || []).slice(0, 4)) { const rec = await save(ph, 'b'); if (rec) list.push(rec); } if (list.length) brand[k] = list; }
  const cat = { app: 'seenzhin', kind: 'catalog', v: 1, at: raw.at, currency: 'IRT', collections, prep, policy, brand, items };
  if (normalize(cat).length !== items.length) throw new Error('some items are incomplete (title or id missing)');
  const file = join(SITE, 'data', 'catalog.json');
  let old = null; try { old = JSON.parse(readFileSync(file, 'utf8')); } catch { /* first run */ }
  const changed = !old || JSON.stringify([old.items, old.collections, old.prep, old.policy || {}, old.brand || {}]) !== JSON.stringify([items, collections, prep, policy, brand]);
  if (changed) writeFileSync(file, JSON.stringify(cat, null, 1) + '\n');
  const pages = writePages(changed ? cat : old);
  return { items: items.length, photos: n, changed, pages };
}

// Product pages and sitemap from the catalog and site/index.html. Always rewritten (same input → same bytes, so a
// changed index.html reaches every page without a catalog change). The address comes from site/data/site.json «url».
export function writePages(cat) {
  let base = '';
  try { base = JSON.parse(readFileSync(join(SITE, 'data', 'site.json'), 'utf8')).url || ''; } catch { /* no address yet */ }
  const tpl = readFileSync(join(SITE, 'index.html'), 'utf8');
  const dir = join(SITE, 'p');
  if (existsSync(dir)) rmSync(dir, { recursive: true });
  mkdirSync(dir, { recursive: true });
  const items = normalize(cat);
  for (const p of items) writeFileSync(join(SITE, pageFile(p.id)), productPage(tpl, p, base));
  if (base) writeFileSync(join(SITE, 'sitemap.xml'), sitemap(items, base, cat.at));
  return items.length;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const src = process.argv[2];
  if (!src) { console.error('usage: node site/tools/import-catalog.mjs <catalog.json>'); process.exit(2); }
  const r = await writeSiteCatalog(JSON.parse(readFileSync(src, 'utf8')));
  console.log(`${r.items} products, ${r.photos} photos, ${r.pages} pages → site/data/catalog.json, site/img/p/, site/p/${r.changed ? '' : ' (no change)'}`);
}
