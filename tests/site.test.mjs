import assert from 'node:assert/strict';
import { defaultSettings } from '../js/model.js';
import { siteMissing, siteCatalog } from '../js/site.js';

const st = defaultSettings();
st.prices.silver = 100000; st.markup = 2; st.factors.jewelry.designed = 2;
const base = { cat: 'jewelry', sub: 'گوشواره', level: 'designed', material: 'silver', weight: 8, invoice: 1000000, stone: 500000 };
const ready = { ...base, id: 'a', title: 'شکوفه', desc: 'گوشوارهٔ دست‌ساز', photos: ['ph1'], onSite: true, approved: { price: 12000000 } };
assert.deepEqual(siteMissing(ready, st), []);
assert.deepEqual(siteMissing({ ...base, title: '', photos: [] }, st), ['عکس', 'توضیح کوتاه فروش', 'نام']);
const cat = siteCatalog([ready, { ...ready, id: 'b', onSite: false }], st, () => ({ left: 0 }));
assert.equal(cat.length, 1);                                                    // only marked products
assert.equal(cat[0].availability, 'made-to-order');                             // none ready → made to order
assert.equal(cat[0].price, 12000000);
// Nothing private leaves the app.
for (const k of ['invoice', 'stone', 'level', 'approved', 'stock', 'finalPrice', 'hours', 'cost']) assert.ok(!(k in cat[0]), k + ' must not be public');
assert.deepEqual(Object.keys(cat[0]).sort(), ['availability', 'category', 'desc', 'id', 'material', 'photos', 'price', 'title', 'type', 'weight']);
const { catalogFile } = await import('../js/site.js');
const f = catalogFile(cat, { ph1: 'data:image/jpeg;base64,AAA' }, new Date('2026-11-28T00:00:00Z'));
assert.deepEqual({ app: f.app, kind: f.kind, v: f.v, currency: f.currency, at: f.at }, { app: 'seenzhin', kind: 'catalog', v: 1, currency: 'IRT', at: '2026-11-28T00:00:00.000Z' });
assert.deepEqual(f.items[0].photos, [{ id: 'ph1', data: 'data:image/jpeg;base64,AAA' }]);
console.log('site ok');
{
  const { siteDemand } = await import('../js/site.js');
  const now = new Date('2026-11-29T12:00:00Z');
  const P = [{ id: 'a', onSite: true }, { id: 'b', onSite: true }, { id: 'c', onSite: false }];
  const S = [{ day: '2026-11-28', counts: { a: { view: 7, ask: 1 }, b: { view: 2 } } }, { day: '2026-11-29', counts: { a: { view: 5, save: 2 } } },
    { day: '2026-09-01', counts: { b: { view: 99 } } }];   // too old: not counted
  const D = siteDemand(P, S, [{ productId: 'b', at: now.getTime() - 864e5, qty: 1 }], now);
  assert.deepEqual(D.map(d => [d.p.id, d.view, d.save, d.ask, d.sold, d.cold]), [['a', 12, 2, 1, 0, true], ['b', 2, 0, 0, 1, false]]);
  // Decision 37: the buying funnel; each step's share of the one before.
  const { siteFunnel } = await import('../js/site.js');
  const D2 = siteDemand(P, [{ day: '2026-11-29', counts: { a: { view: 20, cart: 5, checkout: 2 }, b: { view: 0 } } }], [{ productId: 'a', at: now.getTime(), qty: 1 }], now);
  assert.deepEqual(siteFunnel(D2).map(x => [x.k, x.n, x.pct]), [['view', 20, null], ['cart', 5, 25], ['checkout', 2, 40], ['sold', 1, 50]]);
  assert.deepEqual(siteFunnel([]).map(x => x.pct), [null, null, null, null]);
  console.log('demand ok');
}
