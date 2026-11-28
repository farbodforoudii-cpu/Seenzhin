// Requests from the website (docs/SITE-CONTRACT.md §2). They arrive through sync; Servin turns each into an order,
// an invoice or an answer. Nothing happens to money or prices by itself.
export const REQ_TYPE = { custom: 'سفارش اختصاصی', buy: 'خرید', question: 'سؤال' };
export const REQ_STATUS = { new: 'تازه', order: 'سفارش شد', invoice: 'فاکتور شد', answered: 'جواب داده شد', archived: 'بایگانی', spam: 'هرزنامه' };
export const isNew = q => (q.status || 'new') === 'new';
// Newest first; spam never shows.
export const inbox = list => list.filter(q => q.status !== 'spam').sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
// What the request's main button does: a custom order becomes an order, a purchase an invoice, a question an answer.
export const nextAct = q => (q.type === 'custom' ? 'order' : q.type === 'buy' ? 'invoice' : 'answered');
