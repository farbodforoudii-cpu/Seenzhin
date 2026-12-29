import assert from 'node:assert/strict';
import { readMarket, marketFreshness } from '../js/market.js';
import { defaultSettings, materialRateImpact } from '../js/model.js';
import { prepareBackup } from '../js/backup.js';

const instant = Date.parse('2026-12-14T04:00:00Z');
const market = readMarket({
  at: '2026-12-14T03:00:00Z',
  now: { silver: { p: 200000, ts: '2026-12-11 08:00:00' }, gold: { p: -1 } },
});
assert.equal(market.silver.p, 200000);
assert.equal(market.silver.quotedAt, '2026-12-11 08:00:00');
assert.equal(marketFreshness(market, 'silver', instant), 'stale');
assert.equal(market.gold, undefined);
assert.equal(readMarket({ at: 'invalid', now: { gold: { p: 10 } } }), null);
const partial = readMarket({ at: '2026-12-14T03:00:00Z', now: { gold: { p: 25000000 } } });
assert.equal(marketFreshness(partial, 'gold', instant), 'unknown');

const st = defaultSettings();
Object.assign(st, { markup: 2, rounding: 100000 });
st.prices.silver = 150000;
st.factors.jewelry.designed = 2.8;
const p = { id: 'sample', cat: 'jewelry', level: 'designed', material: 'silver', weight: 10, invoice: 1500000, approved: { price: 7200000, at: 1 } };
const products = [p, { ...p, id: 'sold', status: 'sold' }, { ...p, id: 'manual', finalPrice: 8000000 }];
const before = structuredClone({ products, st });
const impact = materialRateImpact(products, st, 'silver', 200000);
assert.deepEqual(impact.map(row => [row.p.id, row.approved, row.previous.final, row.next.final]), [
  ['sample', 7200000, 7200000, 8200000],
  ['manual', 7200000, 8000000, 8000000],
]);
assert.deepEqual({ products, st }, before);

const backup = await prepareBackup({ app: 'seenzhin', v: 1, products: [{ id: 'sample' }] });
assert.deepEqual(backup.records, { products: [{ id: 'sample' }], photos: [] });
await assert.rejects(prepareBackup({ app: 'seenzhin', products: [{ id: 'dup' }, { id: 'dup' }] }));
await assert.rejects(prepareBackup({ app: 'seenzhin', products: [], photos: [{ id: 'remote', data: 'https://offline.invalid/photo' }] }));
