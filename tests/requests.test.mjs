import assert from 'node:assert/strict';
import { inbox, isNew, nextAct } from '../js/requests.js';
const L = [{ id: 1, createdAt: '2026-11-28T09:00:00.000Z' }, { id: 2, createdAt: '2026-11-28T10:00:00.000Z', status: 'spam' }, { id: 3, createdAt: '2026-11-28T11:00:00.000Z', status: 'order' }];
assert.deepEqual(inbox(L).map(q => q.id), [3, 1]);
assert.equal(isNew(L[0]), true); assert.equal(isNew(L[2]), false);
assert.equal(nextAct({ type: 'custom' }), 'order'); assert.equal(nextAct({ type: 'buy' }), 'invoice'); assert.equal(nextAct({ type: 'question' }), 'answered');
console.log('requests ok');
