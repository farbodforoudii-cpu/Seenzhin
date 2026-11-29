// Live catalog merge (decision 36): live decides which pieces and every public field; photos stay from the saved file.
import assert from 'node:assert/strict';
import { mergeLive } from '../site/js/live.js';
const saved = [{ id: 'a', title: 'الف', price: 10, availability: 'available', photos: ['a.jpg'], sizes: [] }, { id: 'b', title: 'ب', price: 20, photos: ['b.jpg'], sizes: [] }];
let m = mergeLive(saved, [{ id: 'a', title: 'الف', price: 12, availability: 'made-to-order', photos: [], sizes: [{ v: '52', ready: true }] }, { id: 'new', title: 'تازه', price: 5, photos: [] }]);
assert.equal(m.changed, true);
assert.deepEqual(m.items.map(p => p.id), ['a'], 'b left the site; «new» waits for its photos');
assert.deepEqual([m.items[0].price, m.items[0].availability, m.items[0].photos[0], m.items[0].sizes.length], [12, 'made-to-order', 'a.jpg', 1]);
assert.equal(mergeLive(saved, []).items.length, 2, 'empty answer ignored');
assert.equal(mergeLive(saved, null).items.length, 2);
assert.equal(mergeLive(saved, saved.map(p => ({ ...p, photos: [] }))).changed, false, 'same data → no redraw');
console.log('site live ok');
