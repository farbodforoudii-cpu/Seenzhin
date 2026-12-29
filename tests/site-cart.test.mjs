import assert from 'node:assert/strict';
import { normalize } from '../site/js/catalog.js';
import { cartAdd, cartSet, cartRemove, cartCount, canCheckout, cartLines, cartTotals, shipFor, suggestion, checkAddress, orderPayload, checkReceipt, stepsOf } from '../site/js/cart.js';
import { cardOk, shebaOk, cleanSheba, cardText, payMissing } from '../js/shopopts.js';
import { orderStatus, orderOpen, orderTodo, receiptMatch, isNew, inbox, sitePaymentRecord } from '../js/requests.js';

const items = normalize({ app: 'seenzhin', kind: 'catalog', v: 1, currency: 'IRT', items: [
  { id: 'e1', title: 'گوشوارهٔ اشک', type: 'گوشواره', price: 10000000, single: 5500000, availability: 'available', photos: [] },
  { id: 'r1', title: 'انگشتر', type: 'انگشتر', price: 8000000, availability: 'available', sizes: [{ v: '54', ready: true }, { v: '56' }], photos: [] },
  { id: 'p1', title: 'سنجاق', type: 'سنجاق', price: 3000000, availability: 'available', photos: [] },
  { id: 'p2', title: 'آویز', type: 'آویز', price: 4500000, availability: 'available', photos: [] },
  { id: 'p3', title: 'تابلو', type: 'تابلو', price: 2000000, availability: 'made-to-order', photos: [] },
] });

let c = cartAdd([], { id: 'e1', kind: 'single' });
c = cartAdd(c, { id: 'e1', kind: 'single' }); c = cartAdd(c, { id: 'e1', kind: 'pair' });
assert.equal(c.length, 2); assert.equal(cartCount(c), 3);
for (let i = 0; i < 5; i++) c = cartAdd(c, { id: 'e1', kind: 'single' });
assert.equal(c[0].qty, 3, 'at most 3');
c = cartSet(c, 'e1|single|', 1); c = cartRemove(c, 'e1|pair|');
c = cartAdd(c, { id: 'r1', size: '56' });
let L = cartLines(c, items);
assert.deepEqual(L.map(l => [l.price, l.gone, l.ch.made]), [[5500000, false, false], [8000000, false, true]]);
assert.equal(cartLines([{ id: 'r1', kind: 'pair', size: '99', qty: 1 }], items)[0].gone, true, 'size no longer offered');
assert.equal(cartLines([{ id: 'zz', kind: 'pair', qty: 1 }], items)[0].gone, true);
const terms = { open: true, ship: { tehran: 150000, other: 250000, freeOver: 20000000 } };
let t = cartTotals(L, terms, 'other');
assert.deepEqual([t.subtotal, t.shipping, t.total, t.freeLeft, t.made], [13500000, 250000, 13750000, 6500000, true]);
assert.equal(shipFor(terms, 'tehran', 25000000), 0, 'free over');
assert.equal(shipFor(terms, '', 1), null);
// suggestion: ready, other type, at most half the dearest (8M → ≤4M), dearest such: سنجاق 3M (آویز 4.5M too dear, تابلو made to order)
assert.equal(suggestion(items, L).id, 'p1');
assert.deepEqual(Object.keys(checkAddress({})).sort(), ['address', 'city', 'phone', 'postal', 'recipient', 'region']);
const f = { region: 'other', recipient: 'مینا', phone: '۰۹۱۲ ۱۲۳ ۴۵۶۷', city: 'اصفهان', address: 'خیابان چهارباغ، کوچهٔ ۳', postal: '۸۱۳۴۵-۶۷۸۹۰' };
assert.deepEqual(checkAddress(f), {});
const pl = orderPayload(L, f);
assert.equal(pl.address.postal, '8134567890'); assert.equal(pl.address.phone, '09121234567');
assert.deepEqual(pl.items, [{ id: 'e1', kind: 'single', size: '', qty: 1, made: false }, { id: 'r1', kind: 'pair', size: '56', qty: 1, made: true }]);
assert.equal(pl.gift, undefined); assert.equal(pl.note, '');
// Decision 37: a gift travels as a flag and inside the note (so an older server still passes it on).
const g = orderPayload(L, { ...f, gift: '1', giftNote: ' تولدت مبارک ', note: 'عصر تحویل' });
assert.deepEqual([g.gift, g.giftNote, g.note], [true, 'تولدت مبارک', 'هدیه است؛ قیمت روی بسته نیاید. یادداشت کارت: تولدت مبارک\nعصر تحویل']);
let r = checkReceipt({ amount: '۱۳٬۷۵۰٬۰۰۰', ref: '۱۲۳ ۴۵۶', image: 'data:x' }, 13750000);
assert.deepEqual([Object.keys(r.errors).length, r.amount, r.ref, r.differs], [0, 13750000, '123456', false]);
assert.equal(checkReceipt({ amount: '100', ref: '1234', image: 'x' }, 13750000).differs, true);
assert.deepEqual(Object.keys(checkReceipt({}, 1).errors).sort(), ['amount', 'image', 'ref']);
assert.deepEqual(stepsOf('review').map(s => s.done), [true, true, false, false, false, false]);
assert.deepEqual(stepsOf('rejected').filter(s => s.now).map(s => s.k), ['await']);

// app side
assert.equal(cardOk('6037-9900-0000-0006'), (() => { const d = '6037990000000006'; let s = 0; for (let i = 0; i < 16; i++) { let x = +d[i]; if (i % 2 === 0) { x *= 2; if (x > 9) x -= 9; } s += x; } return s % 10 === 0; })());
assert.equal(cardOk('4111111111111111'), true); assert.equal(cardOk('4111111111111112'), false); assert.equal(cardOk('۴۱۱۱ ۱۱۱۱ ۱۱۱۱ ۱۱۱۱'), true);
assert.equal(shebaOk('IR062960000000100324200001'), true); assert.equal(shebaOk('IR062960000000100324200002'), false);
assert.equal(cleanSheba('ir ۰۶۲۹۶۰۰۰۰۰۰۰۱۰۰۳۲۴۲۰۰۰۰۱'), 'IR062960000000100324200001');
assert.equal(cardText('4111111111111111'), '4111-1111-1111-1111');
assert.deepEqual(payMissing({ card: '4111111111111111', holder: 'سروین', shipTehran: 0, shipOther: 200000 }), []);
assert.equal(payMissing({ card: '4111111111111111', holder: 'سروین', shipTehran: 100 }).length, 1);
const o = { id: 'o1', type: 'order', total: 100, status: 'new', stage: 'await', createdAt: '2026-11-29T10:00:00.000Z' };
const R = [{ orderId: 'o1', amount: 100, at: '2026-11-29T11:00:00.000Z' }];
assert.equal(orderStatus(o, []), 'await'); assert.equal(orderStatus(o, R), 'review');
assert.equal(orderStatus({ ...o, rejectedAt: '2026-11-29T12:00:00.000Z' }, R), 'rejected');
assert.equal(orderStatus({ ...o, rejectedAt: '2026-11-29T10:30:00.000Z' }, R), 'review', 'a new receipt after the rejection');
assert.equal(orderTodo(o, R), 'فیش را بررسی کنید'); assert.equal(orderTodo(o, []), null);
assert.equal(orderOpen({ ...o, stage: 'delivered' }, R), false); assert.equal(receiptMatch(R[0], o), true);
assert.equal(isNew(o), false, 'orders have their own list'); assert.deepEqual(inbox([o]), []);
console.log('site cart ok');

// A changed cart cannot silently become a smaller order.
const mixed = [...L, { gone: true }];
assert.equal(canCheckout(L), true);
assert.equal(canCheckout(mixed), false);
assert.equal(canCheckout([]), false);
assert.throws(() => orderPayload(mixed, f), /cart changed/);
assert.throws(() => orderPayload([], f), /cart changed/);
// Synthetic site order: exact frozen items, price, shipping, amount, and one invoice id.
const rq = { id: 'synthetic-order', type: 'order', stage: 'await', status: 'new', items: [{ productId: 'p1', price: 3000000, qty: 2 }], shipping: 250000, total: 6250000 };
const iv = { id: 'site-synthetic-order', siteOrderId: rq.id, items: [{ productId: 'p1', price: 3000000, qty: 2 }], shipping: 250000, paid: 6250000 };
const settled = sitePaymentRecord(rq, iv, Date.UTC(2026, 11, 29));
assert.deepEqual([settled.stage, settled.invoiceId, settled.stageAt.paid, rq.stage], ['paid', iv.id, '2026-12-29T00:00:00.000Z', 'await']);
for (const bad of [{...iv, paid: 6000000}, {...iv, paid: 6300000}, {...iv, discount: 1}, {...iv, items: [{productId:'another', price:3000000, qty:2}]}, {...iv, items: [{productId:'p1', price:6000000, qty:1}]}, {...iv, shipping:0}]) assert.throws(() => sitePaymentRecord(rq, bad), {code:'site-payment-amount'});
for (const bad of [settled, {...rq, stage:'cancelled'}, {...rq, status:'archived'}, {...rq, invoiceId:'prior'}]) assert.throws(() => sitePaymentRecord(bad, iv), {code:'site-payment-state'});
assert.throws(() => sitePaymentRecord(rq, {...iv,id:'other'}), {code:'site-payment-state'});
console.log('checkout and site payment contract ok');
