import { sitePaymentRecord, siteCancelRecord, isOrder } from './requests.js';
import { unitsOf } from './model.js';
import { totals, invoiceError, nextNumber } from './invoice.js';
// IndexedDB: products, photos (compressed JPEG blobs), invoices, customers, orders, log and key/value settings.
const DB_NAME = 'seenzhin';
const VERSION = 8; // 2: invoices, 3: activity log, 4: customers and orders, 5: expenses, 6: site requests, 7: site signals, 8: payment receipts

let dbp = null;
function open() {
  if (dbp) return dbp;
  dbp = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      for (const s of ['products', 'photos', 'invoices', 'log', 'customers', 'orders', 'expenses', 'requests', 'signals', 'receipts']) if (!db.objectStoreNames.contains(s)) db.createObjectStore(s, { keyPath: 'id' });
      if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbp;
}

function run(store, mode, fn) {
  return open().then(db => new Promise((resolve, reject) => {
    const t = db.transaction(store, mode);
    const r = fn(t.objectStore(store));
    t.oncomplete = () => resolve(r && 'result' in r ? r.result : undefined);
    t.onerror = () => reject(t.error);
  }));
}

// Writes that sync should know about. Set by sync.js while signed in; null otherwise.
export const changes = { onWrite: null };
const SYNCED = { products: 'product', invoices: 'invoice', photos: 'photo', log: 'log', customers: 'customer', orders: 'order', expenses: 'expense', requests: 'request' };
const SYNCED_KV = ['settings', 'logo'];
const note = (store, ids, deleted = false) => changes.onWrite && SYNCED[store] && changes.onWrite(SYNCED[store], ids, deleted);
const noteKv = key => changes.onWrite && SYNCED_KV.includes(key) && changes.onWrite('kv', [key], false);

// Plain writes that do not tell sync; used when applying copies that came from the server.
export const raw = {
  put: (store, obj) => run(store, 'readwrite', s => { s.put(obj); }),
  del: (store, id) => run(store, 'readwrite', s => { s.delete(id); }),
  set: (key, val) => run('kv', 'readwrite', s => { s.put(val, key); }),
};

export const db = {
  all: store => run(store, 'readonly', s => s.getAll()),
  getOne: (store, id) => run(store, 'readonly', s => s.get(id)),
  put: (store, obj) => run(store, 'readwrite', s => { s.put(obj); }).then(() => note(store, [obj.id])),
  putMany: (store, list) => run(store, 'readwrite', s => { for (const o of list) s.put(o); }).then(() => note(store, list.map(o => o.id))),
  del: (store, id) => run(store, 'readwrite', s => { s.delete(id); }).then(() => note(store, [id], true)),
  clear: store => run(store, 'readwrite', s => { s.clear(); }),
  get: key => run('kv', 'readonly', s => s.get(key)),
  set: (key, val) => run('kv', 'readwrite', s => { s.put(val, key); }).then(() => noteKv(key)),
};

export async function requestPersistence() {
  try { if (navigator.storage && navigator.storage.persist) return await navigator.storage.persist(); } catch { /* unsupported */ }
  return false;
}

// Consistent export: capture one readonly transaction, never export sync credentials or queues.
export const BACKUP_STORES = ['products','photos','invoices','customers','orders','expenses','requests','receipts','signals','log'];
export async function snapshotLocalBackup() {
  const database = await open();
  return new Promise((resolve,reject)=>{
    const tx=database.transaction(['kv',...BACKUP_STORES],'readonly');
    const kv=tx.objectStore('kv');
    const settings=kv.get('settings'),logo=kv.get('logo');
    const rows=Object.fromEntries(BACKUP_STORES.map(name=>[name,tx.objectStore(name).getAll()]));
    tx.oncomplete=()=>resolve({records:Object.fromEntries(Object.entries(rows).map(([name,r])=>[name,r.result])),settings:settings.result,logo:logo.result??null});
    tx.onabort=()=>reject(tx.error||new Error('backup interrupted'));
  });
}
// A local restore must replace all included stores together and must not enqueue sync writes.
export async function restoreLocalBackup(records, settings, logo) {
  const database = await open();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(['kv', ...Object.keys(records)], 'readwrite');
    let failure;
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(failure || transaction.error || new Error('restore interrupted'));
    const kv = transaction.objectStore('kv');
    const check = kv.get('syncKey');
    check.onsuccess = () => {
      try {
        if (check.result) throw Object.assign(new Error('restore requires offline storage'), { code: 'restore-sync-active' });
        for (const [name, rows] of Object.entries(records)) {
          const store = transaction.objectStore(name);
          store.clear();
          for (const row of rows) store.add(row);
        }
        if (settings !== undefined) kv.put(settings, 'settings');
        if (logo !== undefined) { if (logo === null) kv.delete('logo'); else kv.put(logo, 'logo'); }
      } catch (error) {
        failure = error;
        transaction.abort();
      }
    };
  });
}


// One IndexedDB transaction: a paid site request never becomes detached from its invoice.
// A second local confirmation re-reads the request inside the transaction and aborts.
export async function confirmSitePayment(requestId, invoice, now = Date.now()) {
  const database = await open();
  const updated = await new Promise((resolve, reject) => {
    const tx = database.transaction(['requests', 'invoices'], 'readwrite');
    let failure, next;
    tx.oncomplete = () => resolve(next);
    tx.onabort = () => reject(failure || tx.error || new Error('site payment interrupted'));
    const reqs = tx.objectStore('requests');
    const read = reqs.get(requestId);
    const existing = tx.objectStore('invoices').getAll();
    existing.onsuccess = () => {
      try {
        next = sitePaymentRecord(read.result, invoice, now);
        invoice.no = nextNumber(existing.result, new Date(invoice.date ?? now));
        tx.objectStore('invoices').add(invoice); // never overwrite an existing payment
        reqs.put(next);
      } catch (e) { failure = e; tx.abort(); }
    };
  });
  // Sync remains the existing per-record queue; no claim of server-side atomicity.
  note('invoices', [invoice.id]);
  note('requests', [requestId]);
  return updated;
}

// Re-read payment evidence and order under the same local transaction as confirmation.
export async function cancelUnpaidSiteOrder(requestId, now = Date.now()) {
  const database = await open();
  const updated = await new Promise((resolve, reject) => {
    const tx = database.transaction(['requests', 'invoices', 'receipts'], 'readwrite');
    let failure, next;
    tx.oncomplete = () => resolve(next);
    tx.onabort = () => reject(failure || tx.error || new Error('site cancellation interrupted'));
    const reqs = tx.objectStore('requests');
    const order = reqs.get(requestId), invoices = tx.objectStore('invoices').getAll();
    const receipts = tx.objectStore('receipts').getAll();
    receipts.onsuccess = () => {
      try { next = siteCancelRecord(order.result, receipts.result, invoices.result, now); reqs.put(next); }
      catch (e) { failure = e; tx.abort(); }
    };
  });
  note('requests', [requestId]);
  return updated;
}

// Local sales share one read/write transaction, including all products and invoices.
// This serializes conflicting tabs on the same origin; the remote sync protocol is unchanged.
const fail = code => Object.assign(new Error(code), { code });
export async function writeDirectInvoice(id, replacement, expected, { undo = false } = {}) {
  const database = await open();
  const saved = replacement ? structuredClone(replacement) : null;
  return new Promise((resolve, reject) => {
    const tx = database.transaction(['products', 'invoices', 'requests'], 'readwrite');
    const invoices = tx.objectStore('invoices');
    const all = invoices.getAll(), products = tx.objectStore('products').getAll(), requests = tx.objectStore('requests').getAll();
    let failure, previous;
    tx.onabort = () => reject(failure || tx.error || fail('invoice-write'));
    tx.oncomplete = () => { note('invoices', [id], !saved); resolve({ saved, previous }); };
    requests.onsuccess = () => {
      try {
        previous = all.result.find(i => i.id === id) || null;
        if (JSON.stringify(previous) !== JSON.stringify(expected ?? null)) throw fail('invoice-conflict');
        if ([previous, saved].some(i => i?.orderId || i?.siteOrderId) ||
            requests.result.some(q => isOrder(q) && q.invoiceId === id)) throw fail('invoice-linked');
        if (saved) {
          if (saved.id !== id || invoiceError(saved)) throw fail('invoice-invalid');
          if (!previous && !undo) saved.no = nextNumber(all.result, new Date(saved.date));
          if (!undo && totals(saved).status === 'paid' && (!previous || totals(previous).status !== 'paid')) {
            const stockTimes = products.result.filter(p=>saved.items.some(it=>it.productId===p.id)).map(p=>p.stockAt||0);
            saved.paidAt = Math.max(Date.now(), ...stockTimes.map(t=>t+1));
          }
          const ids = new Set([...(previous?.items || []), ...saved.items].map(it => it.productId).filter(Boolean));
          const paid = i => totals(i).status === 'paid';
          for (const productId of ids) {
            const p = products.result.find(p => p.id === productId);
            const quantity = i => (i?.items || []).filter(it => it.productId === productId).reduce((a,it)=>a+(it.qty||1),0);
            if (!p) { if (quantity(saved) > quantity(previous)) throw fail('invoice-stock'); continue; }
            const consumes = i => !i ? 0 : paid(i) && (i.paidAt ?? i.date) <= (p.stockAt || 0) ? 0 : quantity(i);
            // Retrospective edits may change the price, but not the historical count.
            if (previous && paid(previous) && (previous.paidAt ?? previous.date) <= (p.stockAt || 0) &&
                quantity(previous) !== quantity(saved)) throw fail('invoice-historical-stock');
            if (consumes(saved) - consumes(previous) > unitsOf(p, all.result, paid).left) throw fail('invoice-stock');
          }
          invoices.put(saved);
        } else invoices.delete(id);
      } catch (e) { failure = e; tx.abort(); }
    };
  });
}
