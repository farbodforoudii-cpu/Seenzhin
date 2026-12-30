import assert from 'node:assert/strict';
import { inbox, isNew, nextAct, siteCancelRecord, siteCancelError } from '../js/requests.js';
const L = [{ id: 1, createdAt: '2026-11-28T09:00:00.000Z' }, { id: 2, createdAt: '2026-11-28T10:00:00.000Z', status: 'spam' }, { id: 3, createdAt: '2026-11-28T11:00:00.000Z', status: 'order' }];
assert.deepEqual(inbox(L).map(q => q.id), [3, 1]);
assert.equal(isNew(L[0]), true); assert.equal(isNew(L[2]), false);
assert.equal(nextAct({ type: 'custom' }), 'order'); assert.equal(nextAct({ type: 'buy' }), 'invoice'); assert.equal(nextAct({ type: 'question' }), 'answered');
console.log('requests ok');

const order = { id: 'test', type: 'order', stage: 'await', status: 'new' };
assert.equal(siteCancelError(order), null);
assert.equal(siteCancelRecord(order, [], [], 0).stage, 'cancelled');
for (const stage of ['review','rejected','paid','making','shipped','delivered','cancelled'])
  assert.equal(siteCancelError({...order,stage}), 'site-cancel-state');
assert.equal(siteCancelError(order, [{orderId:order.id}]), 'site-cancel-receipt');
assert.equal(siteCancelError(order, [{orderId:'other'}]), null);
assert.equal(siteCancelError({...order,invoiceId:'x'}), 'site-cancel-state');
assert.equal(siteCancelError(order, [], [{id:'site-test'}]), 'site-cancel-state');
assert.equal(siteCancelError(order, [], [{id:'other',siteOrderId:'test'}]), 'site-cancel-state');
assert.throws(()=>siteCancelRecord(order,[{orderId:'test'}],[]),e=>e.code==='site-cancel-receipt');
console.log('unpaid site cancellation safety ok');
