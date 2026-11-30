// Live catalog (decision 36): on every visit the site asks the server for the current public source (no photos) and
// applies the app's own rules to it, so a price, availability, size or collection Servin changes shows at once.
// The saved catalog (data/catalog.json, built every so often with photos) always loads first: the page never waits,
// and works as before if the server cannot be reached (no internet, or blocked from inside Iran).
import { buildCatalog } from '../../js/sitebuild.js';
import { normalize, extrasOf } from './catalog.js';

const FIELDS = ['title', 'desc', 'category', 'type', 'material', 'weight', 'price', 'availability', 'collection', 'single', 'sizes', 'role', 'dims', 'clasp'];
// Saved items + live items → what to show. Live decides what is on the site and every field above; photos stay from
// the saved catalog. A piece that is new on the server waits for its photos (the next scheduled build).
// An empty answer while the site shows works is ignored (same guard as the scheduled build).
export function mergeLive(saved, live) {
  if (!Array.isArray(live) || (!live.length && saved.length)) return { items: saved, changed: false };
  const byId = new Map(live.map(x => [x.id, x]));
  let changed = false;
  const items = saved.filter(p => { const ok = byId.has(p.id); if (!ok) changed = true; return ok; }).map(p => {
    const l = byId.get(p.id), out = { ...p };
    for (const k of FIELDS) if (JSON.stringify(p[k]) !== JSON.stringify(l[k])) { out[k] = l[k]; changed = true; }
    return out;
  });
  return { items, changed };
}

// The server's answer, already in the site's shape (normalize), or null.
export async function fetchLive(cfg, timeoutMs = 6000) {
  if (!cfg || !cfg.url) return null;
  const ctl = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = ctl && setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetch(cfg.url, { method: 'POST', signal: ctl && ctl.signal,
      headers: { 'Content-Type': 'application/json', ...(cfg.key ? { apikey: cfg.key } : {}) }, body: JSON.stringify({ p_photos: false }) });
    if (!res.ok) return null;
    const cat = buildCatalog(await res.json());
    return { items: normalize(cat), ...extrasOf(cat) };
  } catch { return null; } finally { if (timer) clearTimeout(timer); }
}
