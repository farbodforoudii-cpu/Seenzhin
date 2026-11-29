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
