import assert from 'node:assert/strict';
import { singleSuggest, parseSizes, sizesText, newCollection, siteOptions, siteExtras, isEarring, DEFAULT_PREP, POLICY_PARTS } from '../js/shopopts.js';

assert.equal(singleSuggest(11000000), 6050000);
assert.equal(singleSuggest(7300000), 4000000);
assert.equal(singleSuggest(null), null);

let s = parseSizes('۵۲، 54  56,52');
assert.deepEqual(s, [{ v: '52', ready: false }, { v: '54', ready: false }, { v: '56', ready: false }]);
s[1].ready = true;
assert.deepEqual(parseSizes('54, 58', s), [{ v: '54', ready: true }, { v: '58', ready: false }], 'ready is kept for sizes that stay');
assert.equal(sizesText(s), '52، 54، 56');
assert.equal(parseSizes('').length, 0);
assert.equal(parseSizes(Array.from({ length: 30 }, (_, i) => i).join(',')).length, 20);

const c = newCollection(' آشنا ');
assert.equal(c.name, 'آشنا'); assert.equal(c.status, 'live'); assert.equal(newCollection('  '), null);

const st = { collections: [{ id: 'c1', name: 'آشنا', desc: 'متن', status: 'soon', secret: 'x' }], prep: { min: 7, max: 10 } };
assert.ok(isEarring({ sub: 'گوشواره' })); assert.ok(!isEarring({ sub: 'انگشتر' }));
assert.deepEqual(siteOptions({ sub: 'گوشواره', single: 6000000, collection: 'c1', sizes: [{ v: '1', ready: 1 }], cost: 5 }, st),
  { collection: 'c1', single: 6000000, sizes: [{ v: '1', ready: true }] });
assert.deepEqual(siteOptions({ sub: 'انگشتر', single: 6000000, collection: 'gone' }, st), {}, 'single only for earrings; unknown collection dropped');
assert.deepEqual(siteExtras(st), { collections: [{ id: 'c1', name: 'آشنا', desc: 'متن', status: 'soon' }], prep: { min: 7, max: 10 }, policy: {}, brand: {} });
assert.deepEqual(siteExtras({}), { collections: [], prep: DEFAULT_PREP, policy: {}, brand: {} });
// Brand photos: known slots only, ids as text, at most the slot's count.
assert.deepEqual(siteExtras({ brandPhotos: { hero: ['a', 'b'], ashna: ['c', 5, ''], bogus: ['x'] } }).brand, { hero: ['a'], ashna: ['c'] });
assert.deepEqual(siteExtras({ prep: { min: 9, max: 3 } }).prep, DEFAULT_PREP, 'a broken range falls back to 10–14');
// Decision 40: product line (old roles mapped); typed size and clasp no longer go out; a panel's size from width × height.
assert.deepEqual(siteOptions({ sub: 'انگشتر', role: 'signature', dims: '  ۲ سانتی‌متر ', clasp: 'قفل' }, st), { role: 'signature' });
// Decision 41: the three collections; a piece without one goes to JEWELRY or OBJECTS (only when they exist).
{
  const { BASE_COLLECTIONS } = await import('../js/shopopts.js');
  const s2 = { ...st, collections: BASE_COLLECTIONS.map(c => ({ ...c })) };
  assert.deepEqual([siteOptions({ cat: 'jewelry' }, s2).collection, siteOptions({ cat: 'statue' }, s2).collection, siteOptions({ cat: 'jewelry', collection: 'ashna' }, s2).collection,
    siteOptions({ cat: 'jewelry', collection: 'gone' }, s2).collection], ['jewelry', 'objects', 'ashna', 'jewelry']);
}
assert.deepEqual(siteOptions({ sub: 'انگشتر', role: 'entry' }, st), { role: 'regular' });
assert.deepEqual(siteOptions({ cat: 'panel', w: 30, h: 40.5, role: 'bogus' }, st), { dims: '۳۰ × ۴۰٫۵ سانتی‌متر' });
assert.deepEqual(siteExtras({ policy: { shipping: { text: 'پیشتاز', on: true }, exchange: { text: 'هفت روز', on: false }, services: { on: true, text: ' ' } } }).policy, { shipping: 'پیشتاز' });
assert.equal(POLICY_PARTS.length, 4);
console.log('shop options ok');
