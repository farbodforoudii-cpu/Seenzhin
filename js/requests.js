import { totals } from './invoice.js';
// Requests from the website (docs/SITE-CONTRACT.md §2). They arrive through sync; Servin turns each into an order,
// an invoice or an answer. Nothing happens to money or prices by itself.
export const REQ_TYPE = { custom: 'سفارش اختصاصی', buy: 'خرید', question: 'سؤال' };
export const REQ_STATUS = { new: 'تازه', order: 'سفارش شد', invoice: 'فاکتور شد', answered: 'جواب داده شد', archived: 'بایگانی', spam: 'هرزنامه' };
export const isNew = q => q.type !== 'order' && (q.status || 'new') === 'new';   // site orders have their own list
// Newest first; spam never shows.
export const inbox = list => list.filter(q => q.status !== 'spam' && q.type !== 'order').sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
// What the request's main button does: a custom order becomes an order, a purchase an invoice, a question an answer.
export const nextAct = q => (q.type === 'custom' ? 'order' : q.type === 'buy' ? 'invoice' : 'answered');

// ---------- orders from the site's cart (decision 34) ----------
// The server writes the order once; the app moves its stage. Receipts are separate records from the server.
export const isOrder = q => q && q.type === 'order';
export const ORDER_STATUS = { await: 'منتظر پرداخت', review: 'فیش رسید', rejected: 'فیش تأیید نشد', paid: 'پرداخت تأیید شد', making: 'در حال آماده‌سازی', shipped: 'ارسال شد', delivered: 'تحویل شد', cancelled: 'لغو شد' };
export const receiptsOf = (q, receipts) => receipts.filter(r => r.orderId === q.id).sort((a, b) => String(a.at).localeCompare(String(b.at)));
// Same rule as the server's shop_view.
export function orderStatus(q, receipts = []) {
  if (['paid', 'making', 'shipped', 'delivered', 'cancelled'].includes(q.stage)) return q.stage;
  const last = receiptsOf(q, receipts).pop();
  if (last && String(last.at) > String(q.rejectedAt || '')) return 'review';
  return q.rejectedAt ? 'rejected' : 'await';
}
// Open = still needs something (payment, making, sending); archived and spam are closed.
export const orderOpen = (q, receipts) => !['delivered', 'cancelled'].includes(orderStatus(q, receipts)) && !['archived', 'spam'].includes(q.status);
// What Servin must do now (null = waiting for the customer).
export function orderTodo(q, receipts) {
  const s = orderStatus(q, receipts);
  return { review: 'فیش را بررسی کنید', paid: 'آماده‌سازی را شروع کنید', making: 'بفرستید و کد رهگیری بگذارید' }[s] || null;
}
// Receipt vs order: the amount should equal the order's total.
export const receiptMatch = (r, q) => Math.round(+r.amount) === Math.round(+q.total);

// A site payment must settle exactly the server's frozen order, without changing its lines.
// This guards the local transaction; the server sync still needs its own concurrency controls.
export function sitePaymentRecord(q, invoice, now = Date.now()) {
  const err = code => { throw Object.assign(new Error(code), { code }); };
  if (!isOrder(q) || (q.stage ?? 'await') !== 'await' || q.invoiceId ||
      ['archived', 'spam'].includes(q.status)) err('site-payment-state');
  if (invoice.id !== 'site-' + q.id || invoice.siteOrderId !== q.id) err('site-payment-state');
  const want = q.items || [], got = invoice.items || [];
  const t = totals(invoice);
  if (!want.length || want.length !== got.length || !Number.isSafeInteger(q.total) || q.total <= 0 ||
      t.total !== q.total || t.paid !== q.total || (invoice.shipping || 0) !== (q.shipping || 0) ||
      (invoice.discount || 0) !== 0 ||
      want.some((line, i) => !line.productId || got[i].productId !== line.productId ||
        got[i].price !== line.price || (got[i].qty || 1) !== (line.qty || 1))) err('site-payment-amount');
  const at = new Date(now).toISOString();
  return { ...q, status: 'invoice', invoiceId: invoice.id, stage: 'paid',
    stageAt: { ...(q.stageAt || {}), paid: at }, updatedAt: at };
}

// Simple cancellation must never hide received money or invalidate a paid invoice.
// A receipt is not proof of payment, but requires reconciliation before cancellation.
export function siteCancelError(q, receipts = [], invoices = []) {
  if (!isOrder(q) || (q.stage ?? 'await') !== 'await' || q.invoiceId ||
      ['archived', 'spam'].includes(q.status) ||
      invoices.some(i => i.siteOrderId === q.id || i.id === 'site-' + q.id)) return 'site-cancel-state';
  if (receiptsOf(q, receipts).length) return 'site-cancel-receipt';
  return null;
}
export function siteCancelRecord(q, receipts, invoices, now = Date.now()) {
  const code = siteCancelError(q, receipts, invoices);
  if (code) throw Object.assign(new Error(code), { code });
  const at = new Date(now).toISOString();
  return { ...q, stage: 'cancelled', stageAt: { ...(q.stageAt || {}), cancelled: at },
    status: q.status === 'new' ? 'answered' : q.status, updatedAt: at };
}
