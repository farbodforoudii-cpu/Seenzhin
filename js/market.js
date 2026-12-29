// hesab-man publishes toman per gram for 999 silver and 18k gold.
export const MARKET_METALS = ['silver', 'gold'];
const STALE_MS = 48 * 60 * 60 * 1000;

export function readMarket(feed) {
  const published = typeof feed?.at === 'string' ? Date.parse(feed.at) : NaN;
  if (!Number.isFinite(published)) return null;
  const market = { at: feed.at, published, source: 'حساب من / TGJU' };
  for (const id of MARKET_METALS) {
    const quote = feed.now?.[id];
    if (!Number.isSafeInteger(quote?.p) || quote.p <= 0) continue;
    const ts = typeof quote.ts === 'string' && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(quote.ts) ? quote.ts : null;
    // TGJU's market clock has no offset in this feed. Use Tehran for freshness.
    const quoted = ts ? Date.parse(ts.replace(' ', 'T') + '+03:30') : NaN;
    market[id] = { p: quote.p, publishedAt: feed.at, published, quotedAt: Number.isFinite(quoted) ? ts : null, quoted };
  }
  return MARKET_METALS.some(id => market[id]) ? market : null;
}

export function marketFreshness(market, id, now = Date.now()) {
  const { quoted, published } = market[id] || {};
  if ([published, quoted].some(t => Number.isFinite(t) && t > now + 300000)) return 'unknown';
  if (now - published >= STALE_MS || now - quoted >= STALE_MS) return 'stale';
  return Number.isFinite(quoted) ? 'fresh' : 'unknown';
}
