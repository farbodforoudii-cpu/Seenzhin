// Scheduled sync (.github/workflows/site-catalog.yml): the app is the source of truth, the site follows it.
// 1. Reads the public source from the server function seenzhin_site_catalog (only products marked «روی سایت نشان بده»,
//    public fields, approved price, sale counts without customers, photos).
// 2. Applies the app's own rules (js/site.js siteCatalog, js/model.js unitsOf) so the site shows exactly what the app would export.
// 3. Writes site/data/catalog.json and site/img/p/*.jpg; nothing is written when nothing public changed.
// Usage: node site/tools/sync-catalog.mjs [source.json]   (a saved source file instead of the server, for tests)
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { SUPABASE_URL, SUPABASE_KEY } from '../../js/config.js';
import { buildCatalog } from '../../js/sitebuild.js';
import { writeSiteCatalog } from './import-catalog.mjs';
export { buildCatalog };

async function fetchSource() {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/seenzhin_site_catalog`, {
    method: 'POST', headers: { apikey: SUPABASE_KEY, 'Content-Type': 'application/json' }, body: '{}',
  });
  if (!res.ok) throw new Error(`server ${res.status}: ${await res.text()}`);
  return res.json();
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const src = process.argv[2] ? JSON.parse(readFileSync(process.argv[2], 'utf8')) : await fetchSource();
  const cat = buildCatalog(src);
  // Safety: an empty answer while the site shows works is far more likely a fresh or unreachable server
  // (e.g. right after moving servers, before the phones have sent their data) than Servin hiding everything.
  let shown = 0; try { shown = JSON.parse(readFileSync(new URL('../data/catalog.json', import.meta.url), 'utf8')).items.length; } catch { /* none yet */ }
  if (!cat.items.length && shown && !process.env.ALLOW_EMPTY) { console.log(`server has no products but the site shows ${shown}; catalog kept (set ALLOW_EMPTY=1 to empty it)`); process.exit(0); }
  const r = await writeSiteCatalog(cat);
  console.log(`${r.items} products, ${r.photos} photos, ${r.pages} pages${r.changed ? ' → catalog updated' : ' (no change)'}`);
}
