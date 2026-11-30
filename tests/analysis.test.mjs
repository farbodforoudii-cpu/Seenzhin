import assert from 'node:assert/strict';
import { defaultSettings } from '../js/model.js';
import { analyse, suggestInvoice, marketGap, roleMix } from '../js/analysis.js';
import { certFacts, certNumber } from '../js/certificate.js';

const st = defaultSettings();
st.prices.silver = 100000; st.markup = 1.5; st.factors.jewelry.designed = 2; st.factors.jewelry.simple = 2;
const now = Date.UTC(2026, 10, 26), D = 864e5;
const base = { cat: 'jewelry', sub: 'انگشتر', level: 'designed', material: 'silver', weight: 10, invoice: 1000000 };
const P = [
  { ...base, id: 'a', status: 'available', approved: { price: 3500000 } },          // cost 2M
  { ...base, id: 'b', status: 'sold', soldAt: now - 2 * D, createdAt: now - 12 * D, approved: { price: 3500000 } },
  { ...base, id: 'c', status: 'available', invoice: 3000000, approved: null },      // computed: 1.5M + 6M = 7.5M
];
const A = analyse(P, st, now);
assert.equal(A.value, 3500000 + 7500000);
assert.equal(A.cost, 2000000 + 4000000);
assert.equal(A.sold30, 1); assert.equal(A.revenue30, 3500000); assert.equal(A.daysToSell, 10);
assert.equal(A.metals[0].grams, 20); assert.equal(A.metals[0].impact10, 20 * 100000 * 0.1 * 1.5);
assert.equal(A.ladder.find(l => l.id === 'jewelry').broken, true);          // simple == designed
assert.deepEqual(suggestInvoice(P, { cat: 'jewelry', sub: 'انگشتر', level: 'designed' }), { value: 1000000, n: 3, basis: 'هم‌نوع و هم‌سطح' });
assert.equal(suggestInvoice(P, { cat: 'jewelry', sub: 'انگشتر', level: 'special' }).basis, 'هم‌نوع'); // falls back to the same type
assert.equal(suggestInvoice(P, { sub: 'انگشتر' }), null);                     // no category, no guess
assert.equal(marketGap(st, { silver: { p: 105000 } })[0].pct.toFixed(2), '0.05');
assert.equal(marketGap(st, { silver: { p: 101000 } }).length, 0);           // under 2%: no nagging
// Decision 40: product lines with their price range (old roles counted in their new line); no line last.
const rm = roleMix([{ role: 'ashna', v: 3 }, { role: 'ashna', v: 5 }, { role: 'statement', v: 9 }, { role: 'entry', v: 2 }, { v: 0 }], p => p.v);
assert.deepEqual(rm, [{ id: 'ashna', name: 'Ashna', count: 2, min: 3, max: 5 }, { id: 'signature', name: 'Signature', count: 1, min: 9, max: 9 },
  { id: 'regular', name: 'Regular', count: 1, min: 2, max: 2 }, { id: '', name: 'بدون خط', count: 1, min: null, max: null }]);
// Certificate: only known facts, Persian digits, weight only for the brand's own metal; a stable number.
assert.deepEqual(certFacts({ sub: 'انگشتر', material: 'silver', weight: 12, clasp: '' }, { collection: 'آشنا' }), [['نوع', 'انگشتر'], ['کالکشن', 'آشنا'], ['فلز', 'نقرهٔ ۹۲۵'], ['وزن تقریبی', '۱۲ گرم']]);
assert.deepEqual(certFacts({ sub: 'مجسمه', material: 'bronze', weight: 3000 }, { weightShown: false }), [['نوع', 'مجسمه'], ['فلز', 'برنز']]);
assert.match(certNumber({ id: 'lq3k8a2f9x' }, new Date('2026-11-29T10:00:00Z')), /^SZ-8A2F9X-14050908$/);
console.log('analysis ok');

