// Sends a request from the site's forms to the app's inbox (docs/SITE-CONTRACT.md §2, decision 26).
// Always optional: if the server is unreachable (no internet, or from inside Iran), the message buttons still work.
export async function sendRequest(cfg, req, timeoutMs = 8000) {
  if (!cfg || !cfg.url || !req) return false;
  const ctl = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = ctl && setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetch(cfg.url, { method: 'POST', signal: ctl && ctl.signal,
      headers: { 'Content-Type': 'application/json', ...(cfg.key ? { apikey: cfg.key } : {}) },
      body: JSON.stringify({ p_req: req }) });
    return res.ok;
  } catch { return false; } finally { if (timer) clearTimeout(timer); }
}

// One demand signal ({kind: view|save|ask, product}); fire and forget, never in the visitor's way.
export function sendSignal(cfg, kind, product) {
  if (!cfg || !cfg.url) return;
  try {
    fetch(cfg.url, { method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json', ...(cfg.key ? { apikey: cfg.key } : {}) },
      body: JSON.stringify({ p_kind: kind, p_product: product }) }).catch(() => {});
  } catch { /* old browser */ }
}

// Customer accounts (decision 32): one server function by name. Returns { data } or { error: '<short code>' };
// 'network' when the server cannot be reached.
export async function callShop(cfg, fn, args, timeoutMs = 12000) {
  if (!cfg || !cfg.url) return { error: 'network' };
  const ctl = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = ctl && setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetch(cfg.url.replace(/\/?$/, '/') + fn, { method: 'POST', signal: ctl && ctl.signal,
      headers: { 'Content-Type': 'application/json', ...(cfg.key ? { apikey: cfg.key } : {}) }, body: JSON.stringify(args) });
    const body = await res.json().catch(() => null);
    if (!res.ok) return { error: (body && body.message) || 'unknown' };
    if (body && typeof body === 'object' && !Array.isArray(body) && body.error) return { error: body.error };
    return { data: body };
  } catch { return { error: 'network' }; } finally { if (timer) clearTimeout(timer); }
}
