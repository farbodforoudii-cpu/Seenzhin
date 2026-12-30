import { db, requestPersistence, restoreLocalBackup, confirmSitePayment, cancelUnpaidSiteOrder, writeDirectInvoice, snapshotLocalBackup } from './db.js';
import { prepareBackup } from './backup.js';
import { readMarket, marketFreshness } from './market.js';
import {
  FORMULAS, CATEGORIES, LEVELS, MATERIALS, STATUSES, ROUNDING, ROLES, SUB_ALIAS, lineOf, OLD_ROLE,
  defaultSettings, catOf, formulaOf, matOf, levelOf, supplierOf, price, drifted, materialRateImpact, setupSteps, unitsOf, launchSteps,
} from './model.js';
import { fmt, fmtDec, iso, parseNum, esc, faDigits, short, shortParts } from './format.js';
import { insights, suggestInvoice, marketGap, shownPrice, jobsFor, roleMix } from './analysis.js';
import { renderCertificate, certNumber } from './certificate.js';
import { totals, nextNumber, noFa, STATUS_NAME, renderInvoice, invoiceError } from './invoice.js';
import { sync } from './sync.js';
import { pushState, pushOn, pushOff, pushTest, isIOS } from './push.js';
import { siteMissing, siteCatalog, catalogFile, siteDemand, siteFunnel } from './site.js';
import { isEarring, singleSuggest, parseSizes, sizesText, newCollection, collectionOf, BASE_COLLECTIONS, isBaseCollection, autoCollection, DEFAULT_PREP, cardOk, shebaOk, cleanCard, cleanSheba, cardText, payMissing, POLICY_PARTS, BRAND_SLOTS, BRAND_TIPS, siteBrand } from './shopopts.js';
import { REQ_TYPE, REQ_STATUS, isNew, inbox, nextAct, isOrder, ORDER_STATUS, receiptsOf, orderStatus, orderOpen, orderTodo, receiptMatch, sitePaymentRecord, siteCancelError } from './requests.js';
import { EXP, expOf, monthKey, monthName, shiftMonth, monthReport, invoiceCostOf, metalBought, recurringDue } from './money.js';
import { STAGES, STAGE_NAME, TERMS, isOpen, refundable, orderSettings, orderPrice, productOrderSpec, depositBalance, suggestDeposit, orderProfit, normPhone, customerId, findCustomer, customerStats, orderAlerts, trackToken, trackUrl, trackMessage } from './orders.js';

// Design rules shared with hesab-man / Life-os: logic → numbers → trend; one big number with one sentence;
// short numbers («۷٫۹ میلیون»); details only on request; every percentage says what it divides.
const APP_VERSION = '۴۹';
const S = { settings: null, products: [], invoices: [], tab: 'home', filter: 'all', market: null, ed: null, inv: null, logo: null };
const urls = new Map();
const $ = (sel, el = document) => el.querySelector(sel);
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const REDUCED = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
// Digits in generated sentences → Persian, isolated so a unit can never land between them.
const say = s => esc(faDigits(String(s))).replace(/([۰-۹])\.([۰-۹])/g, '$1٫$2').replace(/[۰-۹][۰-۹٫٬]*٪?/g, m => iso(m));
const plain = n => short(n).replace(/[⁦⁩]/g, '');
const MARKET_NAME = { silver: 'نقرهٔ ۹۹۹', gold: 'طلای ۱۸ عیار' };
const ICON = {
  home: '<rect x="4" y="4" width="7" height="7" rx="2"/><rect x="13" y="4" width="7" height="7" rx="2"/><rect x="4" y="13" width="7" height="7" rx="2"/><rect x="13" y="13" width="7" height="7" rx="2"/>',
  analysis: '<path d="M4 20h16"/><path d="M7 16v-5M12 16V6M17 16v-8"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M12 3v2.5M12 18.5V21M3 12h2.5M18.5 12H21M5.6 5.6l1.8 1.8M16.6 16.6l1.8 1.8M5.6 18.4l1.8-1.8M16.6 7.4l1.8-1.8"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  chev: '<path d="M15 6l-6 6 6 6"/>',
  back: '<path d="M9 6l6 6-6 6"/>',
  refresh: '<path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 5v6h-6"/>',
  sales: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6"/>',
  money: '<rect x="3" y="6" width="18" height="13" rx="3"/><path d="M3 10h18"/><circle cx="16.5" cy="14.5" r="1.2"/>',
};
const svg = k => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICON[k]}</svg>`;

// ---------- history: who did what, when (shared with the other phone) ----------
const WHO = { servin: 'سروین', farbod: 'فربد' };
function logEvent(text) {
  const e = { id: uid(), at: Date.now(), who: S.who || '', text };
  S.log = [e, ...(S.log || [])].slice(0, 300);
  db.put('log', e);
}
const whoName = w => WHO[w] || 'یک گوشی';
// «۶ آذر، ساعت ۱۶:۲۸»: the clock is isolated left-to-right so it can never flip into «۲۸:۱۶».
const timeFa = ts => { const d = new Date(ts); return new Intl.DateTimeFormat('fa-IR-u-ca-persian', { day: 'numeric', month: 'long' }).format(d) + '، ساعت ' + iso(faDigits(String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'))); };

// ---------- undo: every change that matters can be taken back for a few seconds ----------
// snap() copies the records an action is about to change; the returned function puts them back exactly.
async function snap({ products = [], invoices = [], photos = [], settings = false, customers = [], orders = [], expenses = [], requests = [] }) {
  const keep = { p: [], i: [], ph: [], c: [], o: [], x: [], q: [], st: settings ? JSON.parse(JSON.stringify(S.settings)) : null };
  for (const id of customers) keep.c.push([id, await db.getOne('customers', id)]);
  for (const id of orders) keep.o.push([id, await db.getOne('orders', id)]);
  for (const id of expenses) keep.x.push([id, await db.getOne('expenses', id)]);
  for (const id of requests) keep.q.push([id, await db.getOne('requests', id)]);
  for (const id of products) keep.p.push([id, await db.getOne('products', id)]);
  for (const id of invoices) keep.i.push([id, await db.getOne('invoices', id)]);
  for (const id of photos) keep.ph.push([id, await db.getOne('photos', id)]);
  return async () => {
    for (const [id, ph] of keep.ph) if (ph) await db.put('photos', ph);
    for (const [id, v] of keep.p) v ? await db.put('products', { ...v, updatedAt: Date.now() }) : await db.del('products', id);
    for (const [id, v] of keep.i) v ? await db.put('invoices', v) : await db.del('invoices', id);
    for (const [id, v] of keep.c) v ? await db.put('customers', { ...v, updatedAt: Date.now() }) : await db.del('customers', id);
    for (const [id, v] of keep.o) v ? await db.put('orders', { ...v, updatedAt: Date.now() }) : await db.del('orders', id);
    for (const [id, v] of keep.x) v ? await db.put('expenses', { ...v, updatedAt: Date.now() }) : await db.del('expenses', id);
    for (const [id, v] of keep.q) v ? await db.put('requests', { ...v, updatedAt: new Date().toISOString() }) : await db.del('requests', id);
    if ((keep.o.length || keep.c.length) && $('#sheet').classList.contains('open') && (S.ord || S.cust)) { S.ord = null; S.cust = null; closeSheet(); }
    if (keep.st) { S.settings = keep.st; await saveSettings(); }
    await load(); render();
  };
}
function offerUndo(text, restore) {
  const el = $('#undo');
  el.innerHTML = `<span>${say(text)}</span><button data-undo>برگرداندن</button>`;
  el.classList.add('show');
  S.undo = restore;
  clearTimeout(offerUndo.t); offerUndo.t = setTimeout(() => { el.classList.remove('show'); S.undo = null; }, 7000);
}

// ---------- back: the arrow, a swipe from left to right (like iPhone), or Escape ----------
function goBack() {
  if ($('#sheet').classList.contains('open')) {
    if (S.inv?.saving) return;
    if (S.ed && S.ed.step < 4 && prevStep(S.ed) != null) { S.ed.step = prevStep(S.ed); drawEditor(); $('#sheet .panel').scrollTop = 0; return; }
    if (S.inv?.draftPreview) { S.inv.draftPreview = false; return drawInvoice(); }
    S.inv = null; S.preview = null;
    if (S.ed) return closeEditor();
    const wasOrd = S.ord || S.cust || S.exp || S.req; S.ord = null; S.cust = null; S.exp = null; S.req = null;
    closeSheet(); if (wasOrd) render(); return;
  }
  const prev = (S.tabs || []).pop();
  if (prev) { S.tab = prev; render(); scrollTo(0, 0); }
}
function goTab(t) { if (t !== S.tab) (S.tabs ||= []).push(S.tab); S.tab = t; render(); scrollTo(0, 0); }

// ---------- refresh: other phone's changes, today's market price, and the screens ----------
async function refresh(btn) {
  if (btn) btn.classList.add('spin');
  try { if (sync.state.key) await sync.run(); await loadMarket(); await load(); render(); island(sync.state.status === 'error' ? sync.state.error : 'به‌روز شد'); }
  finally { const b = $('[data-refresh]'); if (b) b.classList.remove('spin'); }
}

// ---------- boot ----------
// Everything the screens show, read again from this device (also after the shared account brought changes).
async function load() {
  S.settings = Object.assign(defaultSettings(), (await db.get('settings')) || {});
  S.products = (await db.all('products')).sort((a, b) => b.createdAt - a.createdAt);
  for (const u of urls.values()) URL.revokeObjectURL(u);
  urls.clear();
  for (const ph of await db.all('photos')) if (ph.blob) urls.set(ph.id, URL.createObjectURL(ph.blob));
  S.invoices = (await db.all('invoices')).sort((a, b) => b.date - a.date);
  S.customers = (await db.all('customers')).sort((a, b) => b.createdAt - a.createdAt);
  S.orders = (await db.all('orders')).sort((a, b) => b.createdAt - a.createdAt);
  S.requests = await db.all('requests');
  S.signals = await db.all('signals');
  S.receipts = await db.all('receipts');
  S.expenses = (await db.all('expenses')).sort((a, b) => b.date - a.date);
  const lg = await db.get('logo');
  S.logo = lg ? URL.createObjectURL(lg) : null;
  S.log = (await db.all('log')).sort((a, b) => b.at - a.at).slice(0, 300);
  S.who = (await db.get('who')) || '';
  refreshUnits();
  S.jobs = (await db.get('jobs')) || { day: '', id: null, snooze: {}, rest: false };
}
async function boot() {
  await load();
  requestPersistence();
  bind();
  render();
  // Shared account: changes from the other phone appear by themselves; an open form is never redrawn under you.
  sync.onRemote = async () => {
    await load();
    if ($('#sheet').classList.contains('open')) { S.pendingRemote = true; return; }
    render(); island('تغییرات گوشی دیگر رسید');
  };
  sync.onChange(() => { if (S.tab === 'settings' && !$('#sheet').classList.contains('open')) render(); });
  await sync.init();
  // Opened from a notification: straight to the site orders.
  const go = new URLSearchParams(location.search).get('go');
  if (go) { history.replaceState(null, '', location.pathname); doAct(go); }
  if ('serviceWorker' in navigator) navigator.serviceWorker.addEventListener('message', e => { if (e.data && e.data.go) doAct(e.data.go); });
  await repairSold();
  await renameSubs();
  await allOnSite();
  await oldRoles();
  await linkOldInvoices();
  S.ready = true; render();
  loadMarket();
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    // A new version takes over → reload once, so both phones are always on the latest app without reopening.
    const had = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (had && !boot.reloaded) { boot.reloaded = true; location.reload(); } });
    navigator.serviceWorker.register('sw.js').then(r => r.update()).catch(() => {});
  }
}
const saveSettings = () => db.set('settings', S.settings);

// Ready pieces of every design, from the invoices; status follows (available / reserved / sold out).
// The stored `status` is only read for products from before counts existed; it is never rewritten.
S.units = new Map();
const paidOf = inv => totals(inv).status === 'paid';
function refreshUnits() {
  S.units = new Map(S.products.map(p => [p.id, unitsOf(p, S.invoices, paidOf)]));
}
const unitsFor = p => S.units.get(p.id) || unitsOf(p, S.invoices, paidOf);
// Products with their units, for the analysis.
const view = () => S.products.map(p => ({ ...p, ...unitsFor(p) }));

// Before v23 a paid invoice overwrote the product's library price with the sale price.
// Once per product (invoices from v23 on carry paidAt and are skipped): move that price to soldPrice and give the library its own price back (formula or manual final).
async function repairSold() {
  const now = Date.now(), fixed = [];
  for (const inv of S.invoices) {
    if (totals(inv).status !== 'paid' || inv.paidAt) continue;
    for (const it of inv.items || []) {
      const p = S.products.find(x => x.id === it.productId);
      if (!p || p.status !== 'sold' || p.soldPrice != null) continue;
      const r = price(p, S.settings);
      p.soldPrice = it.price; p.soldInvoice = inv.id; p.updatedAt = now;
      if (r.complete) p.approved = { price: r.final, at: now };
      fixed.push(p);
    }
  }
  if (fixed.length) { await db.putMany('products', fixed); refreshUnits(); render(); }
}

// Decision 37: old type names become the current ones once (e.g. «سنجاق» → «گل‌سینه»); both phones agree.
async function renameSubs() {
  const now = Date.now(), fixed = S.products.filter(p => SUB_ALIAS[p.sub]);
  for (const p of fixed) { p.sub = SUB_ALIAS[p.sub]; p.updatedAt = now; }
  if (fixed.length) { await db.putMany('products', fixed); render(); }
}

// Decision 40: old sales roles become product lines (شروع → Regular، شاخص → Signature؛ امضا stays Signature).
// Decision 41: the three collections exist; the line «Ashna» and a collection named «آشنا» become the ASHNA collection.
async function oldRoles() {
  const now = Date.now(), cols = (S.settings.collections ||= []), changed = new Set();
  const oldAshna = cols.filter(c => c.id !== 'ashna' && /^\s*آشنا\s*$/.test(c.name)).map(c => c.id);
  let st = false;
  if (oldAshna.length) { S.settings.collections = cols.filter(c => !oldAshna.includes(c.id)); st = true; }
  for (const b of [...BASE_COLLECTIONS].reverse()) if (!collectionOf(S.settings, b.id)) { S.settings.collections.unshift({ ...b }); st = true; }
  for (const p of S.products) {
    if (OLD_ROLE[p.role]) { p.role = OLD_ROLE[p.role]; changed.add(p); }
    if (p.role === 'ashna') { p.role = ''; p.collection = 'ashna'; changed.add(p); }
    if (oldAshna.includes(p.collection)) { p.collection = 'ashna'; changed.add(p); }
  }
  for (const p of changed) p.updatedAt = now;
  if (changed.size) await db.putMany('products', [...changed]);
  if (st) await saveSettings();
}
// Decision 37 (Farbod): everything Servin adds goes on the site. Once per account, every product is put on the site;
// new products start on the site (the switch still hides one). Both phones may run it: the result is the same.
async function allOnSite() {
  if (S.settings.allOnSite) return;
  const now = Date.now(), turned = S.products.filter(p => !p.onSite);
  for (const p of turned) { p.onSite = true; p.updatedAt = now; }
  if (turned.length) await db.putMany('products', turned);
  S.settings.allOnSite = now; await saveSettings();
  if (turned.length) { logEvent(`${faDigits(turned.length)} محصول را روی سایت گذاشت (همه‌چیز روی سایت)`); render(); }
}

// Today's silver (999) and 18k gold per gram in toman, from hesab-man's tgju feed on the same GitHub Pages site.
async function loadMarket() {
  try {
    const r = await fetch('/hesab-man/data/prices.json', { cache: 'no-store' });
    if (!r.ok) return;
    const market = readMarket(await r.json());
    if (!market) return;
    // Partial feeds keep the prior quote and its own timestamp for the missing metal.
    if (S.market && market.published < S.market.published) return;
    for (const id of ['silver', 'gold']) {
      if (!market[id] && S.market?.[id]) market[id] = S.market[id];
    }
    S.market = market;
    if (!$('#sheet').classList.contains('open')) render();
  } catch { /* offline: the app works without it */ }
}

// ---------- shell ----------
const TABS = [['home', 'ویترین'], ['sales', 'فروش'], ['money', 'مالی'], ['analysis', 'تحلیل'], ['settings', 'تنظیمات']];
function render() {
  if (!S.ready) return; // startup migrations finish before the user can edit settings or products
  $('#tabs').innerHTML = `<div class="inner">${TABS.map(([id, n]) => `<button class="${S.tab === id ? 'on' : ''}" data-tab="${id}">${svg(id)}<span>${n}</span></button>`).join('')}</div>`;
  const v = $('#view');
  v.innerHTML = S.tab === 'home' ? viewHome() : S.tab === 'sales' ? viewSales() : S.tab === 'money' ? viewMoney() : S.tab === 'analysis' ? viewAnalysis() : viewSettings();
  v.querySelectorAll('.enter').forEach((el, i) => el.style.setProperty('--i', Math.min(i, 10)));
  v.querySelectorAll('[data-count]').forEach(countUp);
}

const head = (title, sub, extra = '') => `<header class="phead"><div><span class="psub">${sub}</span><h1>${title}</h1></div><div class="ph-act">${extra}<button class="icon-btn" data-refresh aria-label="به‌روزرسانی">${svg('refresh')}</button></div></header>`;

// Rolling hero number: counts up from 0 (straight to the value with reduced motion).
function countUp(el) {
  const to = Number(el.dataset.count), num = v => shortParts(v).num;
  if (REDUCED() || !to) { el.textContent = num(to); return; }
  const t0 = performance.now(), D = 900;
  const step = t => { const k = Math.min(1, (t - t0) / D), e = 1 - Math.pow(1 - k, 3); el.textContent = num(to * e); if (k < 1) requestAnimationFrame(step); };
  requestAnimationFrame(step);
}

function island(text) {
  const el = $('#island');
  el.innerHTML = say(text);
  el.classList.remove('show'); void el.offsetWidth; el.classList.add('show');
  clearTimeout(island.t); island.t = setTimeout(() => el.classList.remove('show'), 2000);
}

// One row of a to-do / headline list.
function line(x) {
  const tag = x.act ? `button data-act="${x.act}"` : 'div';
  return `<${tag} class="cell todo ${x.tone}"><i class="dot"></i><span class="c-main"><b>${say(x.t)}</b><small>${say(x.d)}</small></span>${x.btn ? `<span class="pill">${x.btn}</span>` : x.act ? svg('chev') : ''}</${x.act ? 'button' : 'div'}>`;
}

// ---------- home: the shop window ----------
// One small job a day (never more): picked from jobsFor, kept for the day, «بعداً» rests it for 3 days.
function todayJob() {
  const J = S.jobs, today = new Date().toDateString(), now = Date.now();
  const list = jobsFor(view(), S.settings, now).filter(j => !(J.snooze[j.id] > now));
  if (J.day === today) {
    if (J.rest) return null;
    const still = J.id && list.find(j => j.id === J.id);
    return still ? { job: still, left: list.length } : J.id ? { done: true } : null;
  }
  if (!list.length) return null;
  Object.assign(J, { day: today, id: list[0].id, rest: false });
  db.set('jobs', J);
  return { job: list[0], left: list.length };
}
function jobCard() {
  const x = todayJob();
  if (!x) return '';
  if (x.done) return `<div class="job done enter"><b>✓ کار امروز انجام شد</b><small>فردا یک کار کوچک تازه.</small></div>`;
  const j = x.job;
  return `<section class="job enter"><span class="job-k">یک کار کوچک برای امروز</span><b>${say(j.title)}</b>${j.why ? `<details class="job-why"><summary>چرا؟</summary><small>${say(j.why)}</small></details>` : ''}
    <div class="job-a"><button class="btn small" data-act="${j.act}">انجامش بده</button>${j.prompt ? `<button class="btn small ghost" data-jobprompt>پرامپت برای GPT</button>` : ''}<button class="link" data-joblater>بعداً</button></div></section>`;
}

function todo() {
  // What needs Servin now, most urgent first: customers waiting (late, ready, due, new site requests),
  // then prices, then setup and sync. Only the first line shows on the showcase; the rest open on tap.
  const L = [];
  const al = orderAlerts(S.orders).slice(0, 3);
  for (const a of al) {
    const o = a.o, who = (custOf(o.customerId) || {}).name || 'مشتری';
    L.push(a.kind === 'ready' ? { tone: 'o', t: `«${orderTitle(o)}» آماده است`, d: `به ${who} خبر دهید؛ بعد از تحویل، «تحویل و تسویه»`, act: 'order:' + o.id }
      : a.kind === 'late' ? { tone: 'r', t: `تحویل «${orderTitle(o)}» ${a.days} روز عقب افتاده`, d: `${who}؛ ${STAGE_NAME[o.stage]}`, act: 'order:' + o.id }
      : { tone: 'o', t: `تحویل «${orderTitle(o)}» ${a.days ? `${a.days} روز دیگر` : 'امروز'}`, d: `${who}؛ ${STAGE_NAME[o.stage]}`, act: 'order:' + o.id });
  }
  // Late orders first, then ready, then due soon (orderAlerts' own order); site requests after a late one.
  const freshReq = S.requests.filter(isNew).length;
  if (freshReq) L.splice(al.length && al[0].kind === 'late' ? 1 : 0, 0, { tone: 'o', t: `${freshReq} درخواست تازه از سایت`, d: 'سفارش اختصاصی، خرید یا سؤال؛ برای دیدن بزنید', act: 'requests' });
  // Site orders waiting for Servin (a receipt to check, preparing, sending): money first, above everything else.
  const todoOrd = S.requests.filter(q => isOrder(q) && orderOpen(q, S.receipts) && orderTodo(q, S.receipts)).length;
  if (todoOrd) L.unshift({ tone: 'o', t: `${todoOrd} سفارش سایت منتظر شماست`, d: 'فیش، آماده‌سازی یا ارسال؛ برای دیدن بزنید', act: 'requests' });
  if (sync.state.key && sync.state.status === 'error') L.push({ tone: 'r', t: 'همگام‌سازی انجام نشد', d: sync.state.error, act: 'settings' });
  for (const g of marketGap(S.settings, S.market)) L.push({ tone: 'o', t: `${MARKET_NAME[g.id]} ${Math.abs(Math.round(g.pct * 100))}٪ ${g.pct > 0 ? 'گران‌تر' : 'ارزان‌تر'} شده است`, d: `بازار ${plain(g.market)}، ثبت‌شده ${plain(g.saved)} تومان هر گرم`, act: 'market:' + g.id, btn: 'به‌روز کن' });
  const dr = drifted(S.products, S.settings);
  if (dr.length) L.push({ tone: 'o', t: `${dr.length} قیمت تازه منتظر تأیید است`, d: 'برای دیدن قیمت قبلی و تازه بزنید', act: 'drift' });
  const next = setupSteps(S.settings, S.products).find(s => !s.done);
  // Setup comes right after anything a customer is waiting for.
  if (next) L.splice(al.length + (freshReq ? 1 : 0), 0, { tone: 'o', t: next.text, d: 'قدم بعدی برای راه‌اندازی', act: next.id === 'first' ? 'new' : 'settings' });
  // Getting the site ready (decision 37): the next step, with who does it; the whole list opens on tap.
  const LS = launchSteps(S.settings, S.products), ln = LS.find(s => !s.done);
  // Right after anything a customer is waiting for (like setup), so it is never cut off the list.
  if (ln && S.products.some(p => p.onSite)) L.splice(al.length + (freshReq ? 1 : 0) + (todoOrd ? 1 : 0), 0, { tone: 'o', t: `آماده‌سازی سایت: ${ln.text}`, d: `${ln.who}؛ ${LS.filter(s => s.done).length} از ${LS.length} انجام شده`, act: 'launch' });
  if (sync.state.key && !S.who) L.push({ tone: 'o', t: 'بگویید این گوشی مال کیست', d: 'تا در تاریخچه معلوم باشد چه کسی چه کرده', act: 'settings' });
  if (!sync.state.key) L.push({ tone: 'o', t: 'حساب مشترک را وصل کنید', d: 'تا گوشی شما و سروین همیشه یکی باشند', act: 'settings' });
  return L.slice(0, 5);
}

function viewHome() {
  const U = p => unitsFor(p);
  const stock = S.products.filter(p => U(p).status !== 'sold');
  const value = stock.reduce((a, p) => a + (shownPrice(p, S.settings) || 0) * (U(p).left + U(p).held), 0);
  const avail = stock.reduce((a, p) => a + U(p).left, 0), res = stock.reduce((a, p) => a + U(p).held, 0);
  const list = S.products.filter(p => S.filter === 'all' || (S.filter === 'site' ? p.onSite : p.cat === S.filter));
  const T = todo();
  const sp = shortParts(value);
  let h = `<div class="brand-top"><img class="brand-logo" src="brand/logo-sun.png" alt="سین‌ژین"></div>` + head('ویترین', 'سین‌ژین', `<button class="add-pill" data-new>${svg('plus')}<span>محصول</span></button>`);
  // Compact on the showcase, so the products themselves are on the first screen of a phone.
  h += `<section class="hero slim enter"><span class="hero-k">ارزش ویترین</span>
    ${value ? `<div class="hero-n"><b data-count="${value}">${sp.num}</b><small>${sp.unit}</small></div>` : `<div class="hero-n empty"><b>${stock.length ? 'هنوز قیمتی ثبت نشده' : 'خالی'}</b></div>`}
    <span class="hero-s">${say(stock.length ? `جمع قیمت فروش ${avail} عدد آماده${res ? ` و ${res} رزرو` : ''}` : 'هنوز محصولی ثبت نشده است')}</span></section>`;
  h += jobCard();
  // Only the most urgent line shows; the rest open on tap.
  if (T.length) h += `<div class="group enter today">${(S.todoOpen ? T : T.slice(0, 1)).map(line).join('')}
    ${T.length > 1 ? `<button class="cell todo-more" data-todomore><span class="sec">${S.todoOpen ? 'بستن' : say(`و ${T.length - 1} کار دیگر`)}</span>${svg('chev')}</button>` : ''}</div>`;
  if (S.products.length) {
    const onSite = S.products.filter(p => p.onSite).length;
    const cats = [{ id: 'all', name: 'همه' }, ...CATEGORIES.filter(c => S.products.some(p => p.cat === c.id)), ...(onSite ? [{ id: 'site', name: `روی سایت ${faDigits(onSite)}` }] : [])];
    if (cats.length > 2) h += `<div class="chips scroll">${cats.map(c => `<button class="chip ${S.filter === c.id ? 'on' : ''}" data-filter="${c.id}">${c.name}</button>`).join('')}</div>`;
    else h += `<div class="stitle">محصولات</div>`;
    h += `<div class="grid">${list.map(card).join('')}</div>`;
  } else {
    h += `<div class="empty enter"><p>اولین محصول را ثبت کنید؛ قیمتش همان لحظه حساب می‌شود.</p><button class="btn" data-new>ثبت اولین محصول</button></div>`;
  }
  return h;
}

// Badge: how many are ready when more than one, reserved, or sold out.
function badge(p) {
  const u = unitsFor(p);
  if (u.left > 1) return `<span class="badge">${faDigits(u.left)} عدد</span>`;
  if (u.left === 1) return '';
  return `<span class="badge s-${u.status}">${STATUSES.find(s => s.id === u.status).name}</span>`;
}
function card(p) {
  const v = shownPrice(p, S.settings);
  const ph = p.photos && p.photos[0] && urls.get(p.photos[0]);
  const name = p.title || [p.sub, levelOf(p.level) && levelOf(p.level).name].filter(Boolean).join('، ') || 'بی‌نام';
  return `<button class="pcard enter" data-edit="${p.id}">
    <div class="thumb">${ph ? `<img src="${ph}" alt="" loading="lazy">` : `<span class="noimg">${esc(p.sub || (catOf(p.cat) || {}).name || '')}</span>`}
      ${badge(p)}</div>
    <div class="pmeta"><span class="pname">${esc(name)}</span><span class="pprice ${v == null ? 'none' : ''}">${v == null ? 'بدون قیمت' : short(v) + ' <small>تومان</small>'}</span></div></button>`;
}

// ---------- analysis ----------
function ring(label, p, num, unit, sub, tone = '') {
  const R = 34, k = Math.max(0, Math.min(1, p || 0));
  return `<div class="ring ${tone}"><div class="ring-box"><svg viewBox="0 0 80 80"><circle class="ring-track" cx="40" cy="40" r="${R}"/>
    ${k > 0 ? `<circle class="ring-arc" cx="40" cy="40" r="${R}" pathLength="100" style="--p:${(k * 100).toFixed(1)}"/>` : ''}</svg>
    <b class="ring-num">${iso(num)}<small>${unit}</small></b></div><span class="ring-t">${label}</span><small class="ring-c">${say(sub)}</small></div>`;
}

function viewAnalysis() {
  let h = head('تحلیل', 'سین‌ژین در یک نگاه');
  if (!S.products.length) return h + `<div class="empty enter"><p>تحلیل بعد از ثبت چند محصول ساخته می‌شود.</p><button class="btn" data-new>ثبت محصول</button></div>`;
  const { A, items } = insights(view(), S.settings, S.market);
  const all = S.products.length;
  // One sentence first (logic), then the numbers (rings), then the details.
  const verdict = A.margin == null ? `ویترین ${A.stockCount} محصول دارد؛ برای دیدن سود، قیمت‌ها را کامل کنید.`
    : `ویترین ${plain(A.value)} تومان می‌ارزد و ${Math.round(A.margin * 100)}٪ آن سود است.`;
  h += `<section class="hero enter"><span class="hero-k">خلاصه</span><p class="hero-say">${say(verdict)}</p>
    <span class="hero-s">${say('سود = (قیمت فروش − هزینه) ÷ قیمت فروش. هزینه = فلز با قیمت امروز + سنگ + فاکتور کارگاه.')}</span></section>`;
  h += `<div class="rings group enter">
    ${ring('سود', A.margin, faDigits(Math.round((A.margin || 0) * 100)) + '٪', 'از قیمت', 'سهم سود از قیمت فروش', 'acc')}
    ${ring('قیمت‌دار', A.stockCount ? A.priced / A.stockCount : 0, faDigits(A.priced), `از ${faDigits(A.stockCount)}`, 'محصول با قیمت کامل', A.priced < A.stockCount ? 'warn' : 'ok')}
    ${ring('فروش', all ? A.sold30 / all : 0, faDigits(A.sold30), 'در ۳۰ روز', A.sold30 ? `${plain(A.revenue30)} تومان` : 'هنوز فروشی نیست', 'ok')}
  </div>`;
  if (items.length) h += `<div class="stitle">خبرها</div><div class="group enter">${items.map(x => line({ ...x, act: x.act ? (x.act.kind === 'market' ? 'market:' + x.act.id : x.act.kind === 'edit' ? 'edit:' + x.act.id : x.act.kind) : '' })).join('')}</div>`;
  const cats = A.cats.filter(c => c.stock || c.sold30);
  if (cats.length) {
    const mx = Math.max(1, ...cats.map(c => c.stock));
    h += `<div class="stitle">دسته‌ها</div><div class="group enter">${cats.map(c => `<div class="cell col"><div class="crow"><b>${c.name}</b><span class="sec">${say(`${c.stock} موجود${c.sold30 ? `، ${c.sold30} فروش` : ''}`)}</span></div>
      <i class="bar"><em style="width:${Math.round(c.stock / mx * 100)}%"></em></i></div>`).join('')}</div>
      <p class="foot">${say(`طول نوار = تعداد آمادهٔ هر دسته. تا امروز ${faDigits(S.products.reduce((a, p) => a + unitsFor(p).soldAll, 0))} عدد با فاکتور فروخته شده است.`)}</p>`;
  }
  const roles = roleMix(S.products, p => shownPrice(p, S.settings));
  if (roles.some(r => r.id)) {
    h += `<div class="stitle">خط محصول</div><div class="group enter">${roles.map(r => `<div class="cell"><span class="c-main"><b>${r.name}</b><small>${say(r.min ? (r.min === r.max ? `${plain(r.min)} تومان` : `از ${plain(r.min)} تا ${plain(r.max)} تومان`) : 'قیمت ندارد')}</small></span><span class="sec">${say(`${r.count} طرح`)}</span></div>`).join('')}</div>
      <p class="foot">قطعه‌های «شروع» راه ورود مشتری تازه‌اند و «امضا» هویت برند؛ هر دو باید چند طرح داشته باشند.</p>`;
  }
  h += demandBox();
  return h;
}

// ---------- sales: invoices ----------
const DAY = 864e5;
const tomanLine = it => say(`${fmt((it.price || 0) * (it.qty || 1))} تومان`);
const itemOf = p => ({
  listPrice: shownPrice(p, S.settings),
  sub: p.sub, material: p.material, weight: supplierOf(S.settings, p.material) === 'self' ? p.weight : null, level: p.level,
  productId: p.id, photo: p.photos && p.photos[0] || null, price: shownPrice(p, S.settings),
  title: p.title || p.sub || 'محصول',
  detail: [p.sub, matOf(p.material) && p.material !== 'none' ? matOf(p.material).name : '', supplierOf(S.settings, p.material) === 'self' && p.weight ? `${faDigits(p.weight)} گرم` : ''].filter(Boolean).join('، '),
});
function openInvoice(inv, productId, cust) {
  const base = inv ? JSON.parse(JSON.stringify(inv)) : { id: uid(), no: nextNumber(S.invoices), date: Date.now(), customer: { name: cust ? cust.name : '', phone: cust ? cust.phone || '' : '' }, customerId: cust ? cust.id : null, items: [], shipping: null, discount: null, paid: null, note: '' };
  S.cust = null; S.ord = null;
  if (productId) { const p = S.products.find(x => x.id === productId); if (p) base.items.push(itemOf(p)); }
  S.inv = { d: base, edit: !!inv, original: inv ? structuredClone(S.invoices.find(i => i.id === inv.id) || inv) : null };
  openSheet('');
  drawInvoice();
}
function invSum(d) {
  const t = totals(d);
  return `<span class="c-main"><small>مبلغ کل</small><b>${iso(fmt(t.total))} تومان</b></span>${t.remaining ? `<span class="sec">${say(`مانده ${plain(t.remaining)}`)}</span>` : t.total && t.paid >= t.total ? '<span class="st st-paid">تسویه</span>' : ''}`;
}
// Under an item's sale price: how it compares with the shop-window price.
function saleNote(it) {
  const list = it.listPrice ?? it.price;
  if (it.price == null || !list || it.price === list) return say(`قیمت ویترین: ${plain(list || 0)} تومان`);
  const pct = Math.round((1 - it.price / list) * 100);
  return say(`قیمت ویترین ${plain(list)} تومان؛ ${pct > 0 ? `${pct}٪ ارزان‌تر` : `${-pct}٪ گران‌تر`} فروخته شد`);
}
// Pick products; the app already knows each one's price, metal and weight. Servin types only shipping,
// discount and the amount received. Buyer and note are optional and folded away.
function drawInvoice() {
  const d = S.inv.d, panel = $('#sheet .panel'), siteLocked = !!d.siteOrderId || S.requests.some(q => isOrder(q) && (q.id === S.inv.fromReq || q.invoiceId === d.id));
  const chosen = new Set(d.items.map(i => i.productId).filter(Boolean));
  const sellable = siteLocked || d.orderId ? [] : S.products.filter(p => (unitsFor(p).left > 0 || chosen.has(p.id)) && shownPrice(p, S.settings) != null);
  const names = [...new Set([...S.customers.map(c => c.name), ...S.invoices.map(i => i.customer && i.customer.name)].filter(Boolean))];
  const t = totals(d);
  const nf = (key, label, val, ph) => `<label class="cell"><span>${label}</span><input class="bare" data-inum="${key}" ${siteLocked ? 'readonly' : ''} inputmode="numeric" placeholder="${ph}" value="${val == null ? '' : fmt(val)}"><em class="u">تومان</em></label>`;
  let h = `<div class="ed-top"><button class="x back" data-back aria-label="برگشت">${svg('back')}</button><span class="sec">${noFa(d.no)}</span></div>
    <h2 class="q">فاکتور فروش</h2>
    <p class="qn"><span class="n">۱</span>محصول را انتخاب کنید</p>`;
  if (siteLocked) h += '<p class="foot">مبلغ و اقلام سفارش ثبت‌شده سایت ثابت هستند؛ برای فروش مستقیم، قیمت نهایی قابل تغییر است.</p>';
  else if (d.orderId) h += '<p class="foot">محصول از سفارش اختصاصی آمده؛ قیمت نهایی فروش قابل تغییر است.</p>';
  else if (sellable.length) {
    h += `<div class="sel">${sellable.map(p => { const on = chosen.has(p.id), ph = p.photos && p.photos[0] && urls.get(p.photos[0]);
      return `<button class="sel-i ${on ? 'on' : ''}" data-itog="${p.id}">${ph ? `<img src="${ph}" alt="">` : `<i class="noph">${esc(p.sub || '')}</i>`}<span class="tick">✓</span>
        <b>${esc(p.title || p.sub || 'محصول')}</b><small>${short(shownPrice(p, S.settings))}</small></button>`; }).join('')}</div>`;
  } else {
    h += `<div class="group"><div class="cell col"><b>هنوز محصول قیمت‌داری در ویترین نیست.</b><span class="sec">اول محصول را در ویترین ثبت کنید؛ بعد اینجا با یک لمس انتخابش می‌کنید.</span></div></div>`;
  }
  // What the app worked out by itself, so Servin can see it before typing anything.
  if (d.items.length) {
    h += `<div class="group calcbox">${d.items.map((it, i) => {
      const list = it.listPrice ?? it.price;
      return `<div class="cell col"><div class="crow"><span class="c-main"><b>${esc(it.title)}</b><small>${esc(it.detail || '')}</small></span></div>
        <label class="sale"><span>قیمت نهایی فروش (هر عدد)</span><input class="bare amt-in" data-inum="item:${i}:price" ${siteLocked ? 'readonly' : ''} inputmode="numeric" value="${it.price == null ? '' : fmt(it.price)}"><em class="u">تومان</em></label>
        <div class="sale"><span>تعداد</span><input class="bare amt-in" data-inum="item:${i}:qty" ${siteLocked || d.orderId ? 'readonly' : ''} inputmode="numeric" value="${fmt(it.qty || 1)}"></div>
        <small class="sale-note" data-note="${i}">${saleNote(it)} · جمع ردیف: ${tomanLine(it)}</small>
        ${!siteLocked && Number.isSafeInteger(it.listPrice) && it.listPrice > 0 ? `<button class="chip" data-ireset="${i}">بازگرداندن قیمت پیش‌فرض</button>` : ''}</div>`;
    }).join('')}
      <div class="cell"><span class="sec">جمع محصولات</span><b class="amt" id="inv-sub">${iso(fmt(t.subtotal))}</b></div></div>
    <p class="foot">قیمت هر محصول از ویترین می‌آید؛ اگر ارزان‌تر یا گران‌تر فروختید، همین‌جا عوضش کنید. فقط برای همین فروش است.</p>`;
  }
  h += `<p class="qn"><span class="n">۲</span>ارسال، تخفیف و دریافتی</p>
    <div class="group">${nf('shipping', 'هزینهٔ ارسال', d.shipping, 'ندارد')}${nf('discount', 'تخفیف', d.discount, 'ندارد')}${nf('paid', 'دریافت‌شده', d.paid, 'هنوز هیچ')}</div>
    ${t.total && !siteLocked ? `<div class="chips quick"><button class="chip" data-ifull>همهٔ مبلغ را گرفتم</button></div>` : ''}
    <details class="explain more" ${d.customer.name || d.customer.phone || d.note ? 'open' : ''}><summary>نام مشتری و یادداشت (اختیاری)</summary>
      <div class="group">
        <label class="cell"><span>نام</span><input class="bare txt" data-itext="customer.name" list="custs" placeholder="نام مشتری" value="${esc(d.customer.name)}"></label>
        <label class="cell"><span>تلفن</span><input class="bare txt" data-itext="customer.phone" inputmode="tel" placeholder="اختیاری" value="${esc(d.customer.phone)}"></label>
        <label class="cell"><span>یادداشت</span><input class="bare txt" data-itext="note" placeholder="مثلاً زمان تحویل" value="${esc(d.note)}"></label></div>
      <datalist id="custs">${names.map(n => `<option value="${esc(n)}">`).join('')}</datalist></details>
    <div class="ed-foot inv-foot"><div class="inv-sum">${invSum(d)}</div>${S.inv.edit ? `<button class="btn ghost danger" data-idel>حذف</button>` : ''}<button class="btn ghost" data-ipreview>پیش‌نمایش</button><button class="btn" data-isave>${S.inv.edit ? 'ذخیره تغییرات' : 'ثبت فاکتور'}</button></div>`;
  panel.innerHTML = h;
}
const loadImg = src => new Promise(res => { if (!src) return res(null); const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = src; });
async function invoiceImage(inv) {
  // Always the official brand logo; older invoices get their item details from the product itself.
  const logo = await loadImg('brand/logo-sun.png');
  const ph = {};
  const items = inv.items.map(it => {
    const p = it.productId && S.products.find(x => x.id === it.productId);
    return p ? { sub: p.sub, material: p.material, weight: supplierOf(S.settings, p.material) === 'self' ? p.weight : null, level: p.level, ...it, photo: it.photo || (p.photos && p.photos[0]) } : it;
  });
  for (const it of items) if (it.photo) ph[it.photo] = await loadImg(urls.get(it.photo));
  return renderInvoice({ ...inv, items }, { ...(S.settings.brand || {}) }, logo, id => ph[id] || null);
}
async function previewInvoiceDraft() {
  const editor = S.inv;
  if (!editor || editor.saving || editor.draftPreview) return;
  const error = invoiceError(editor.d); if (error) return island(error);
  editor.draftPreview = true;
  const cv = await invoiceImage(structuredClone(editor.d));
  if (S.inv !== editor || !editor.draftPreview) return;
  $('#sheet .panel').innerHTML = `<div class="ed-top"><button class="x back" data-back aria-label="برگشت">${svg('back')}</button><span class="sec">پیش‌نمایش؛ هنوز ثبت نشده</span></div>
    <img class="inv-img" src="${cv.toDataURL('image/png')}" alt="پیش‌نمایش فاکتور">
    <div class="ed-foot"><button class="btn ghost" data-back>ویرایش فاکتور</button><button class="btn" data-isave>ثبت نهایی</button></div>`;
}
// Decision 37: the piece certificate, shown like an invoice (same share and print buttons).
async function showCertificate(d) {
  const at = new Date(), no = certNumber(d, at);
  openSheet(`<div class="ed-top"><button class="x back" data-back aria-label="برگشت">${svg('back')}</button><span class="sec">شناسنامهٔ قطعه</span></div><div class="inv-wait">در حال ساخت…</div>`);
  const logo = await loadImg('brand/logo-sun.png'), photo = d.photos && d.photos[0] ? await loadImg(urls.get(d.photos[0])) : null;
  const col = collectionOf(S.settings, d.collection);
  const cv = await renderCertificate(d, { collection: col ? col.name : '', weightShown: supplierOf(S.settings, d.material) === 'self', care: (S.settings.brand || {}).care, at }, logo, photo);
  S.preview = { inv: { no }, cv };
  $('#sheet .panel').innerHTML = `<div class="ed-top"><button class="x back" data-back aria-label="برگشت">${svg('back')}</button><span class="sec">شناسنامهٔ قطعه</span></div>
    <img class="inv-img" src="${cv.toDataURL('image/png')}" alt="شناسنامهٔ قطعه">
    <div class="ed-foot"><button class="btn ghost" data-iprint>چاپ یا PDF</button><button class="btn" data-ishare>ارسال یا ذخیره</button></div>`;
  logEvent(`شناسنامهٔ «${d.title || d.sub || 'قطعه'}» را ساخت`);
}
async function showInvoice(id) {
  const inv = S.invoices.find(i => i.id === id);
  if (!inv) return;
  S.inv = null;
  openSheet(`<div class="ed-top"><button class="x back" data-back aria-label="برگشت">${svg('back')}</button><span class="sec">${noFa(inv.no)}</span></div><div class="inv-wait">در حال ساخت فاکتور…</div>`);
  const cv = await invoiceImage(inv);
  S.preview = { inv, cv };
  $('#sheet .panel').innerHTML = `<div class="ed-top"><button class="x back" data-back aria-label="برگشت">${svg('back')}</button><span class="sec">${noFa(inv.no)}</span></div>
    <img class="inv-img" src="${cv.toDataURL('image/png')}" alt="فاکتور">
    <div class="ed-foot">${inv.siteOrderId || S.requests.some(q => isOrder(q) && q.invoiceId === inv.id) ? '' : `<button class="btn ghost" data-iedit="${inv.id}">ویرایش قیمت و فاکتور</button>`}<button class="btn ghost" data-iprint>چاپ یا PDF</button><button class="btn" data-ishare>ارسال تصویر</button></div>`;
}
async function saveInvoice() {
  const editor = S.inv;
  if (!editor || editor.saving) return;
  const d = editor.d, now = Date.now();
  const rq = editor.fromReq && S.requests.find(x => x.id === editor.fromReq);
  if (rq && isOrder(rq)) return saveSiteInvoice(editor, rq, now);
  if (d.siteOrderId || S.requests.some(q => isOrder(q) && q.invoiceId === d.id)) return island('فاکتور سفارش سایت به پرداخت وصل است؛ ویرایش مستقیم مجاز نیست');
  const error = invoiceError(d); if (error) return island(error);
  if (!d.orderId && !editor.fromReq) return saveDirectInvoice(editor, now);
  const old = S.invoices.find(i => i.id === d.id);
  for (const id of new Set(d.items.map(it => it.productId).filter(Boolean))) {
    const p = S.products.find(x => x.id === id);
    const qty = items => (items || []).filter(it => it.productId === id).reduce((a,it)=>a+(it.qty||1),0);
    if (qty(d.items) > (p ? unitsFor(p).left : 0) + qty(old?.items)) return island('تعداد فروش از موجودی آماده بیشتر است؛ موجودی را بررسی کنید');
  }
  editor.saving = true;
  try {
  const t = totals(d);
  const undo = await snap({ invoices: [d.id], products: d.items.map(it => it.productId).filter(Boolean) });
  // When it was paid in full: sales and ready counts are worked out from this.
  if (t.status === 'paid') d.paidAt = d.paidAt || now; else delete d.paidAt;
  // Making cost frozen at the moment of sale, so later metal prices never rewrite a month's profit.
  if (t.status === 'paid') for (const it of d.items) if (it.cost == null) it.cost = costOf(it, d);
  // The buyer is a customer (found by phone, then name, or made new).
  const c = await linkCustomer(d.customer.name, d.customer.phone);
  if (editor.fromReq) {
    const rq = S.requests.find(x => x.id === editor.fromReq);
    // A site order: confirming the payment is this invoice; the order moves to «paid».
    const more = rq && isOrder(rq) ? { stage: 'paid', stageAt: { ...(rq.stageAt || {}), paid: new Date().toISOString() } } : {};
    await markRequest(editor.fromReq, 'invoice', { invoiceId: d.id, ...more }); editor.fromReq = null;
  }
  d.customerId = c ? c.id : null;
  // A custom order's invoice paid in full: the order is delivered.
  const ord = d.orderId && S.orders.find(o => o.id === d.orderId);
  const ordUndo = ord ? await snap({ orders: [ord.id] }) : null;
  if (ord && t.status === 'paid' && ord.stage !== 'cancelled' && ord.stage !== 'done') { ord.stage = 'done'; ord.doneAt = now; d.terms = null; await putOrder(ord); logEvent(`${orderNo(ord)}: تحویل و تسویه شد`); }
  await db.put('invoices', d);
  const i = S.invoices.findIndex(x => x.id === d.id);
  if (i >= 0) S.invoices[i] = d; else S.invoices.unshift(d);
  // Products follow the invoice by themselves: a paid one is a sale, a deposit or unpaid one holds a piece.
  // The sale price lives on the invoice; the library price never changes here.
  refreshUnits();
  S.tab = 'sales'; render();
  logEvent(`فاکتور ${noFa(d.no)} را ${S.inv && S.inv.edit ? 'به‌روز کرد' : 'ساخت'}${d.customer.name ? ` برای ${d.customer.name}` : ''}؛ ${plain(t.total)} تومان، ${STATUS_NAME[t.status]}`);
  await showInvoice(d.id);
  offerUndo(t.status === 'paid' ? 'فاکتور ساخته شد؛ فروش ثبت شد' : 'فاکتور ساخته شد؛ محصول رزرو شد', async () => { closeSheet(); if (ordUndo) await ordUndo(); await undo(); });
  } finally { editor.saving = false; }
}

async function saveDirectInvoice(editor, now) {
  editor.saving = true;
  const d = structuredClone(editor.d), t = totals(d);
  try {
    if (t.status === 'paid') {
      d.paidAt ||= now;
      for (const it of d.items) if (it.cost == null) it.cost = costOf(it, d);
    } else delete d.paidAt;
    const c = await linkCustomer(d.customer.name, d.customer.phone);
    d.customerId = c?.id ?? null;
    const {saved, previous} = await writeDirectInvoice(d.id, d, editor.original);
    await load(); S.tab = 'sales'; render();
    logEvent(`فاکتور ${noFa(saved.no)} را ${editor.edit ? 'به‌روز کرد' : 'ساخت'}؛ ${plain(t.total)} تومان، ${STATUS_NAME[t.status]}`);
    await showInvoice(saved.id);
    offerUndo(t.status === 'paid' ? 'فاکتور ساخته شد؛ فروش ثبت شد' : 'فاکتور ساخته شد؛ محصول رزرو شد', async () => {
      try { await writeDirectInvoice(saved.id, previous, saved, {undo:true}); closeSheet(); await load(); render(); }
      catch { island('اطلاعات تغییر کرده؛ برگشت خودکار ممکن نیست'); }
    });
  } catch (e) {
    if (e.code === 'invoice-stock') island('موجودی تغییر کرده یا کافی نیست؛ فاکتور را بررسی کنید');
    else if (e.code === 'invoice-historical-stock') island('تعداد فروش قبل از آخرین شمارش موجودی قابل ویرایش نیست');
    else if (e.code === 'invoice-conflict') island('فاکتور در جای دیگری تغییر کرده؛ دوباره باز کنید');
    else island('فاکتور ذخیره نشد؛ وضعیت را بررسی کنید');
  } finally { editor.saving = false; }
}

async function saveSiteInvoice(editor, rq, now) {
  editor.saving = true;
  const d = structuredClone(editor.d);
  try {
    sitePaymentRecord(rq, d, now);
    d.paidAt = now;
    for (const it of d.items) if (it.cost == null) it.cost = costOf(it, d);
    const c = await linkCustomer(d.customer.name, d.customer.phone);
    d.customerId = c ? c.id : null;
    const updated = await confirmSitePayment(rq.id, d, now);
    const ri = S.requests.findIndex(x => x.id === rq.id);
    if (ri >= 0) S.requests[ri] = updated; else S.requests.push(updated);
    const i = S.invoices.findIndex(x => x.id === d.id);
    if (i >= 0) S.invoices[i] = d; else S.invoices.unshift(d);
    refreshUnits(); S.tab = 'sales'; render();
    logEvent(`سفارش سایت ${faDigits(rq.code)}: پرداخت و فاکتور ثبت شدند`);
    await showInvoice(d.id);
    island('پرداخت و فاکتور ثبت شدند');
  } catch (e) {
    if (e.code === 'site-payment-amount') island('مبلغ، محصول‌ها و تعداد باید دقیقاً با سفارش سایت یکی باشند');
    else if (e.code === 'site-payment-state' || e.name === 'ConstraintError') island('وضعیت سفارش تغییر کرده؛ سفارش را دوباره باز کنید');
    else island('ثبت پرداخت کامل نشد؛ وضعیت سفارش را بررسی کنید');
  } finally { editor.saving = false; }
}

// ---------- customers and custom orders (CRM) ----------
// Decided 1405/09/07: customers sync between both phones; a custom order goes request → deposit → making → ready →
// delivered; deposit = max(half the estimate, the making cost); it comes back only before making starts; from the
// deposit on, the order is priced with that day's metal.
const dayFa = ts => new Intl.DateTimeFormat('fa-IR-u-ca-persian', { day: 'numeric', month: 'long' }).format(new Date(ts));
const custOf = id => id && S.customers.find(c => c.id === id);
const orderInv = o => o.invoiceId && S.invoices.find(i => i.id === o.invoiceId);
const orderTitle = o => (o.spec && (o.spec.title || o.spec.sub)) || 'سفارش';
const buyerName = i => (custOf(i.customerId) || {}).name || (i.customer && i.customer.name) || 'بی‌نام';
const orderNo = o => 'سفارش ' + faDigits(o.no || 0);

async function putCustomer(c) {
  c.updatedAt = Date.now(); c.createdAt ||= c.updatedAt;
  await db.put('customers', c);
  const i = S.customers.findIndex(x => x.id === c.id);
  if (i >= 0) S.customers[i] = c; else S.customers.unshift(c);
  return c;
}
async function putOrder(o) {
  o.updatedAt = Date.now(); o.createdAt ||= o.updatedAt;
  await db.put('orders', o);
  const i = S.orders.findIndex(x => x.id === o.id);
  if (i >= 0) S.orders[i] = o; else S.orders.unshift(o);
  return o;
}
async function putInvoice(inv) {
  await db.put('invoices', inv);
  const i = S.invoices.findIndex(x => x.id === inv.id);
  if (i >= 0) S.invoices[i] = inv; else S.invoices.unshift(inv);
}
// The buyer of an invoice or order becomes a customer: same phone, then same name; otherwise a new customer.
async function linkCustomer(name, phone) {
  name = String(name || '').trim(); phone = String(phone || '').trim();
  if (!name && !normPhone(phone)) return null;
  const c = findCustomer(S.customers, name, phone);
  if (c) { if (phone && !c.phone) { c.phone = phone; await putCustomer(c); } return c; }
  return putCustomer({ id: customerId(name, phone), name: name || 'بی‌نام', phone, insta: '', city: '', address: '', note: '' });
}
// Invoices from before customers existed: their buyer becomes a customer once (same id on both phones).
async function linkOldInvoices() {
  for (const inv of S.invoices) {
    if (inv.customerId || !inv.customer || !(inv.customer.name || inv.customer.phone)) continue;
    const c = await linkCustomer(inv.customer.name, inv.customer.phone);
    if (c) { inv.customerId = c.id; await db.put('invoices', inv); }
  }
}

// --- lists in the «فروش» tab ---
const SV = [['inv', 'فاکتورها'], ['ord', 'سفارش‌ها'], ['cust', 'مشتری‌ها']];
function viewSales() {
  const sv = S.sv || 'inv';
  const add = { inv: ['inew', 'فاکتور'], ord: ['onew', 'سفارش'], cust: ['cnew', 'مشتری'] }[sv];
  const openN = S.orders.filter(isOpen).length + S.requests.filter(isNew).length + S.requests.filter(q => isOrder(q) && orderOpen(q, S.receipts)).length;
  let h = head('فروش', 'فاکتور، سفارش و مشتری', `<button class="add-pill" data-${add[0]}>${svg('plus')}<span>${add[1]}</span></button>`);
  h += `<div class="seg enter">${SV.map(([id, n]) => `<button class="${sv === id ? 'on' : ''}" data-sv="${id}">${n}${id === 'ord' && openN ? ` <i>${faDigits(openN)}</i>` : ''}</button>`).join('')}</div>`;
  return h + (sv === 'ord' ? ordersList() : sv === 'cust' ? customersList() : invoicesList());
}
const icell = i => { const t = totals(i); return `<button class="cell" data-iview="${i.id}"><span class="c-main"><b>${esc(buyerName(i))}</b><small>${say(`${noFa(i.no)}، ${i.items.length} قلم`)}</small></span>
  <span class="amt">${short(t.total)}</span><span class="st st-${t.status}">${STATUS_NAME[t.status]}</span></button>`; };
function invoicesList() {
  const recent = S.invoices.filter(i => Date.now() - i.date <= 30 * DAY);
  const sum = recent.reduce((a, i) => a + totals(i).total, 0);
  const owed = S.invoices.map(i => ({ i, t: totals(i) })).filter(x => x.t.remaining > 0 && x.t.paid > 0);
  const owedSum = owed.reduce((a, x) => a + x.t.remaining, 0);
  const sp = shortParts(sum);
  let h = `<section class="hero enter"><span class="hero-k">فروش ۳۰ روز اخیر</span>
    ${sum ? `<div class="hero-n"><b data-count="${sum}">${sp.num}</b><small>${sp.unit}</small></div>` : '<div class="hero-n empty"><b>هنوز فروشی نیست</b></div>'}
    <span class="hero-s">${say(recent.length ? `${recent.length} فاکتور${owedSum ? `؛ ${plain(owedSum)} تومان مانده از بیعانه‌ها` : ''}` : 'هنوز فاکتوری صادر نشده است')}</span></section>`;
  if (!S.invoices.length) return h + `<div class="empty enter"><p>از روی یک محصول یا همین‌جا فاکتور بسازید؛ قیمت، عکس و جمع‌ها خودکار پر می‌شوند.</p><button class="btn" data-inew>اولین فاکتور</button></div>`;
  if (owed.length) h += `<div class="stitle">مانده از مشتری‌ها</div><div class="group enter">${owed.map(x => icell(x.i)).join('')}</div>`;
  return h + `<div class="stitle">همهٔ فاکتورها</div><div class="group enter">${S.invoices.map(icell).join('')}</div>`;
}
function ocell(o) {
  const c = custOf(o.customerId), r = orderPrice(o, S.settings);
  const when = o.due && isOpen(o) ? `، تحویل ${dayFa(o.due)}` : '';
  return `<button class="cell" data-oview="${o.id}"><span class="c-main"><b>${esc(orderTitle(o))}</b><small>${esc(c ? c.name : 'بی‌نام')}${say(when)}</small></span>
    ${r.complete ? `<span class="amt">${short(r.final)}</span>` : ''}<span class="st st-${o.stage}">${STAGE_NAME[o.stage]}</span></button>`;
}
function ordersList() {
  const open = S.orders.filter(isOpen).sort((a, b) => STAGES.findIndex(s => s.id === b.stage) - STAGES.findIndex(s => s.id === a.stage) || (a.due || 9e15) - (b.due || 9e15));
  const past = S.orders.filter(o => !isOpen(o)).sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 30);
  const held = open.reduce((a, o) => { const inv = orderInv(o); return a + (inv ? totals(inv).paid : 0); }, 0);
  const siteAny = S.requests.some(q => q.status !== 'spam');
  let h = !open.length && siteAny ? '' : `<section class="hero enter"><span class="hero-k">سفارش‌های باز</span>
    <div class="hero-n ${open.length ? '' : 'empty'}"><b>${open.length ? faDigits(open.length) : 'سفارش بازی نیست'}</b>${open.length ? '<small>سفارش</small>' : ''}</div>
    <span class="hero-s">${say(held ? `${plain(held)} تومان بیعانه گرفته شده؛ قیمت فلزشان قفل است` : 'سفارش سفارشی: قیمت برآوردی، بیعانه، ساخت و تحویل')}</span></section>`;
  h += siteOrdersBox();
  h += requestsBox();
  if (!S.orders.length) return h + `<div class="empty enter"><p>مشتری چیزی سفارش داد؟ همین‌جا ثبت کنید؛ قیمت برآوردی و بیعانهٔ منصفانه خودکار حساب می‌شود.</p><button class="btn" data-onew>اولین سفارش</button></div>`;
  if (open.length) h += `<div class="stitle">در جریان</div><div class="group enter">${open.map(ocell).join('')}</div>`;
  if (past.length) h += `<div class="stitle">تمام‌شده</div><div class="group enter">${past.map(ocell).join('')}</div>`;
  return h;
}
function customersList() {
  if (!S.customers.length) return `<div class="empty enter"><p>هر کس فاکتور یا سفارش بگیرد، خودش اینجا می‌آید؛ یا همین‌جا اضافه کنید.</p><button class="btn" data-cnew>اولین مشتری</button></div>`;
  const rows = S.customers.map(c => ({ c, s: customerStats(c, S.invoices, S.orders) })).sort((a, b) => (b.s.last || b.c.createdAt) - (a.s.last || a.c.createdAt));
  const total = rows.reduce((a, x) => a + x.s.bought, 0);
  let h = `<section class="hero enter"><span class="hero-k">مشتری‌ها</span><div class="hero-n"><b>${faDigits(rows.length)}</b><small>نفر</small></div>
    <span class="hero-s">${say(total ? `جمع خریدها ${plain(total)} تومان` : 'هنوز خرید تسویه‌شده‌ای نیست')}</span></section>`;
  return h + `<div class="group enter">${rows.map(({ c, s }) => `<button class="cell" data-cview="${c.id}"><span class="c-main"><b>${esc(c.name)}</b>
    <small>${say([s.n ? `${s.n} خرید، ${plain(s.bought)} تومان` : 'هنوز خریدی نیست', s.open ? `${s.open} سفارش باز` : '', s.owed ? `مانده ${plain(s.owed)}` : ''].filter(Boolean).join('، '))}</small></span>${svg('chev')}</button>`).join('')}</div>`;
}

// --- one customer ---
function openCustomer(c) {
  S.cust = { d: c ? JSON.parse(JSON.stringify(c)) : { id: null, name: '', phone: '', insta: '', city: '', address: '', note: '' }, edit: !!c };
  S.ord = null; S.inv = null;
  if ($('#sheet').classList.contains('open')) drawCustomer(); else { openSheet(''); drawCustomer(); }
}
function drawCustomer() {
  const { d, edit } = S.cust;
  const tf = (k, label, ph, mode = '') => `<label class="cell"><span>${label}</span><input class="bare txt" data-ctext="${k}" ${mode} placeholder="${ph}" value="${esc(d[k] || '')}"></label>`;
  let h = `<div class="ed-top"><button class="x back" data-back aria-label="برگشت">${svg('back')}</button><span class="sec">مشتری</span></div>
    <h2 class="q">${esc(d.name || 'مشتری تازه')}</h2>`;
  if (edit) {
    const s = customerStats(d, S.invoices, S.orders), ph = normPhone(d.phone), ig = String(d.insta || '').replace(/^@/, '').trim();
    const links = [ph ? `<a class="chip" href="tel:${ph}">تماس</a>` : '', ph ? `<a class="chip" href="https://wa.me/98${ph.slice(1)}" target="_blank" rel="noopener">واتس‌اپ</a>` : '',
      ig ? `<a class="chip" href="https://instagram.com/${encodeURIComponent(ig)}" target="_blank" rel="noopener">اینستاگرام</a>` : ''].join('');
    if (links) h += `<div class="chips quick">${links}</div>`;
    h += `<div class="stats group"><div><small>جمع خرید</small><b>${s.bought ? short(s.bought) : '—'}</b><small>${say(`${s.n} خرید تسویه‌شده`)}</small></div>
      <div><small>آخرین خرید</small><b>${s.last ? say(dayFa(s.last)) : '—'}</b><small>${s.owed ? say(`مانده ${plain(s.owed)}`) : 'بدون مانده'}</small></div></div>`;
    const ords = S.orders.filter(o => o.customerId === d.id);
    if (ords.length) h += `<div class="stitle">سفارش‌ها</div><div class="group">${ords.map(ocell).join('')}</div>`;
    if (s.invoices.length) h += `<div class="stitle">فاکتورها</div><div class="group">${s.invoices.map(icell).join('')}</div>`;
    h += `<div class="chips quick"><button class="chip" data-cinv>فاکتور تازه برای او</button><button class="chip" data-cord>سفارش تازه برای او</button></div>`;
  }
  h += `<div class="stitle">اطلاعات</div><div class="group">${tf('name', 'نام', 'نام و نام خانوادگی')}${tf('phone', 'تلفن', '۰۹۱۲…', 'inputmode="tel"')}${tf('insta', 'اینستاگرام', 'آیدی، بدون @')}
    ${tf('city', 'شهر', 'اختیاری')}${tf('address', 'آدرس', 'برای ارسال')}${tf('note', 'یادداشت', 'سایز انگشت، سلیقه، مناسبت…')}</div>
    <p class="foot">روی هر دو گوشی دیده می‌شود؛ فقط در حساب سین‌ژین.</p>
    <div class="ed-foot">${edit && !S.invoices.some(i => i.customerId === d.id) && !S.orders.some(o => o.customerId === d.id) ? '<button class="btn ghost danger" data-cdel>حذف</button>' : ''}<button class="btn" data-csave>ذخیره</button></div>`;
  $('#sheet .panel').innerHTML = h;
}
async function saveCustomer() {
  const d = S.cust.d;
  if (!d.name.trim()) return island('نام مشتری را بنویسید');
  if (!S.cust.edit) {
    const dup = findCustomer(S.customers, d.name, d.phone);
    if (dup) { island('این مشتری از قبل هست'); return openCustomer(dup); }
    d.id = customerId(d.name, d.phone);
  }
  const prev = S.cust.edit ? S.customers.find(c => c.id === d.id) : null;
  const undo = await snap({ customers: [d.id] });
  await putCustomer({ ...(prev || {}), ...d, name: d.name.trim() });
  logEvent(`${prev ? 'اطلاعات مشتری' : 'مشتری تازه'} «${d.name.trim()}» را ${prev ? 'به‌روز کرد' : 'ثبت کرد'}`);
  S.cust = null; closeSheet(); S.tab = 'sales'; S.sv = 'cust'; render();
  offerUndo('مشتری ذخیره شد', undo);
}

// --- one custom order ---
const depositText = (r, entered, dep) => { const b = depositBalance(r.final, entered, dep?.value); return b.valid ? iso(fmt(b.remaining)) + ' تومان' : 'مبلغ بیعانه را بررسی کنید'; };
const DUE = [[7, 'یک هفته'], [14, 'دو هفته'], [21, 'سه هفته'], [30, 'یک ماه']];
function openOrder(o, cust) {
  const c = o ? custOf(o.customerId) : cust;
  const d = o ? JSON.parse(JSON.stringify(o)) : { id: uid(), no: Math.max(0, ...S.orders.map(x => x.no || 0)) + 1, stage: 'request', customerId: c ? c.id : null, spec: null, due: null, note: '' };
  S.ord = { d, edit: !!o, pick: !o && S.products.length > 0, cname: c ? c.name : '', cphone: c ? c.phone || '' : '' };
  S.cust = null; S.inv = null;
  if ($('#sheet').classList.contains('open')) drawOrder(); else { openSheet(''); drawOrder(); }
}
function drawOrderPicker() {
  const h = S.products.map(p => {
    const ph = p.photos?.[0] && urls.get(p.photos[0]), pr = shownPrice(p, S.settings);
    return `<button class="sel-i" data-oproduct="${esc(p.id)}">${ph ? `<img src="${ph}" alt="">` : `<i class="noph">${esc(p.sub || '')}</i>`}<b>${esc(p.title || p.sub || 'محصول')}</b><small>${pr != null ? short(pr) : 'قیمت ثبت نشده'}</small></button>`;
  }).join('');
  $('#sheet .panel').innerHTML = `<div class="ed-top"><button class="x back" data-back aria-label="برگشت">${svg('back')}</button><span class="sec">سفارش تازه</span></div>
  <h2 class="q">کدام محصول سفارش داده شده؟</h2><div class="sel">${h}</div>
  <div class="ed-foot"><button class="btn ghost" data-ocustom>طرح کاملاً جدید / سفارش اختصاصی</button></div>`;
}
function drawOrder() {
  if (S.ord.pick) return drawOrderPicker();
  const { d } = S.ord, sp = d.spec, r = orderPrice(d, S.settings), inv = orderInv(d), t = inv ? totals(inv) : null;
  const dep = suggestDeposit(r, S.settings.rounding || 100000);
  const si = STAGES.findIndex(s => s.id === d.stage);
  const names = S.customers.map(c => c.name);
  let h = `<div class="ed-top"><button class="x back" data-back aria-label="برگشت">${svg('back')}</button><span class="sec">${orderNo(d)}</span></div>
    <h2 class="q">${esc(sp ? orderTitle(d) : 'سفارش تازه')}</h2>`;
  h += d.stage === 'cancelled' ? `<div class="track"><span class="st st-cancelled">لغو شد</span></div>`
    : `<div class="track">${STAGES.map((s, i) => `<span class="tk ${i < si ? 'done' : i === si ? 'on' : ''}"><i></i>${s.name}</span>`).join('')}</div>`;
  // who
  h += `<p class="qn"><span class="n">۱</span>برای چه کسی</p><div class="group">
    <label class="cell"><span>نام</span><input class="bare txt" data-otext="cname" list="custs" placeholder="نام مشتری" value="${esc(S.ord.cname)}"></label>
    <label class="cell"><span>تلفن</span><input class="bare txt" data-otext="cphone" inputmode="tel" placeholder="اختیاری" value="${esc(S.ord.cphone)}"></label></div>
    <datalist id="custs">${names.map(n => `<option value="${esc(n)}">`).join('')}</datalist>`;
  // what
  const desc = sp ? [catOf(sp.cat) && sp.sub, matOf(sp.material) && sp.material !== 'none' ? matOf(sp.material).name : '', sp.weight ? `${sp.weight} گرم` : '', levelOf(sp.level) ? levelOf(sp.level).name : ''].filter(Boolean).join('، ') : '';
  h += `<p class="qn"><span class="n">۲</span>چه چیزی و چه قیمتی</p><div class="group">
    <button class="cell" data-ospec><span class="c-main"><b>${sp ? 'مشخصات و قیمت برآوردی' : 'مشخصات را وارد کنید'}</b><small>${sp ? say(desc) : 'نوع، فلز، وزن تقریبی، سطح کار؛ مثل ثبت محصول'}</small></span>${r.complete ? `<span class="amt">${short(r.final)}</span>` : ''}${svg('chev')}</button></div>`;
  if (d.stage === 'request' && S.products.length) h += '<div class="chips quick"><button class="chip" data-opick>انتخاب از محصولات ثبت‌شده</button></div>';
  if (d.metal) h += `<p class="foot">${say(`قیمت فلز از روز بیعانه قفل است${d.metal.silver ? `: نقره هر گرم ${plain(d.metal.silver)} تومان` : ''}. ${d.stage === 'making' ? 'وقتی آماده شد، وزن واقعی را ثبت کنید.' : ''}`)}</p>`;
  // when
  if (isOpen(d)) {
    h += `<p class="qn"><span class="n">۳</span>زمان تحویل</p><div class="chips wrap">${DUE.map(([n, l]) => `<button class="chip ${S.ord.dueN === n ? 'on' : ''}" data-odue="${n}">${l}</button>`).join('')}${d.due ? '<button class="chip" data-odue="0">بدون تاریخ</button>' : ''}</div>
      ${d.due ? `<p class="foot">${say(`تحویل: ${dayFa(d.due)}`)}</p>` : ''}`;
  }
  h += `<div class="group"><label class="cell"><span>یادداشت</span><input class="bare txt" data-otext="note" placeholder="سایز، حکاکی، رنگ سنگ…" value="${esc(d.note || '')}"></label></div>`;
  // money: estimate, a fair deposit with its reason, what came in
  if (r.complete) {
    h += `<div class="stitle">پول</div><div class="group">
      <div class="cell"><span>${d.stage === 'ready' || d.stage === 'done' ? 'مبلغ نهایی فاکتور' : 'قیمت برآوردی'}</span><b class="amt">${iso(fmt(t ? t.total : r.final))}</b></div>`;
    if (!inv && d.stage === 'request' && dep) {
      h += `<label class="cell"><span>بیعانه</span><input class="bare" data-onum="deposit" inputmode="numeric" placeholder="${fmt(dep.value)}" value="${d.deposit != null ? fmt(d.deposit) : ''}"><em class="u">تومان</em></label><div class="cell"><span>مانده تا تحویل</span><b id="deposit-balance">${depositText(r, d.deposit, dep)}</b></div></div>
        <p class="foot">${say(`پیشنهاد ${plain(dep.value)} تومان: بیشترِ نصف قیمت (${plain(dep.half)}) و هزینهٔ ساخت (${plain(dep.cost)})، تا اگر مشتری بعد از شروع ساخت انصراف داد، سین‌ژین ضرر نکند.`)}</p>`;
    } else if (t) {
      h += `<div class="cell"><span>دریافت‌شده</span><b class="amt">${iso(fmt(t.paid))}</b></div>${t.remaining ? `<div class="cell"><span>مانده</span><b class="amt">${iso(fmt(t.remaining))}</b></div>` : ''}</div>`;
    } else h += `</div>`;
    if (isOpen(d)) h += `<p class="foot">${esc(TERMS)}</p>`;
  }
  if (d.stage === 'done' || d.stage === 'cancelled') {
    const pr = orderProfit(d, S.settings, inv);
    if (pr) h += `<div class="stitle">سود و زیان این سفارش</div><div class="group"><div class="cell"><span>فروش</span><b class="amt">${iso(fmt(pr.sale))}</b></div>
      ${pr.cost != null ? `<div class="cell"><span>هزینهٔ ساخت</span><b class="amt">${iso(fmt(pr.cost))}</b></div><div class="cell"><span>${pr.profit >= 0 ? 'سود' : 'زیان'}</span><b class="amt ${pr.profit >= 0 ? 'ok' : 'warn'}">${iso(fmt(Math.abs(pr.profit)))}</b></div>` : ''}</div>
      <p class="foot">${say('فروش = قیمت اقلام فاکتور منهای تخفیف (بدون ارسال). هزینهٔ ساخت = فلز با قیمت روز بیعانه + سنگ + هزینهٔ ساخت.')}</p>`;
    if (d.stage === 'cancelled') h += `<p class="foot">${say(d.refunded ? `لغو پیش از شروع ساخت؛ ${plain(d.refunded)} تومان بیعانه برگشت.` : 'لغو بعد از شروع ساخت؛ بیعانه طبق شرایط نگه داشته شد.')}</p>`;
  }
  // Decision 38: the customer's progress page, and the message for this stage (one tap, WhatsApp or Direct).
  if (S.ord.edit && d.stage !== 'cancelled' && (d.spec || d.track)) {
    const msg = orderMsg(d), ph = normPhone(S.ord.cphone);
    h += `<div class="stitle">خبر برای مشتری</div><div class="group ${S.ord.moved ? 'notify' : ''}" id="omsg">
      <div class="cell col"><span class="sec">${S.ord.moved ? 'مرحله عوض شد؛ این پیام را بفرستید:' : 'پیام همین مرحله:'}</span><p class="rq-msg">${esc(msg).replace(/\n/g, '<br>')}</p></div>
      <div class="cell"><div class="chips quick">${ph ? `<button class="chip on" data-omsg="wa">فرستادن در واتس‌اپ</button>` : ''}<button class="chip" data-omsg="copy">کپی برای دایرکت</button></div></div></div>
      <p class="foot">لینک پیگیری فقط مرحله و تاریخ تقریبی را نشان می‌دهد؛ قیمت، نام و شماره هرگز. هر بار مرحله را عوض کنید، صفحهٔ مشتری خودش به‌روز می‌شود.</p>`;
  }
  // what to do next, one main button
  const next = { request: ['odeposit', 'بیعانه گرفتم'], deposit: ['ostart', 'ساخت شروع شد'], making: ['oready', 'آماده شد'], ready: ['odeliver', 'تحویل و تسویه'] }[d.stage];
  const side = [inv ? `<button class="btn ghost" data-iview="${inv.id}">فاکتور</button>` : '', isOpen(d) && S.ord.edit ? '<button class="btn ghost danger" data-ocancel>لغو</button>' : '',
    !S.ord.edit || d.stage === 'request' ? '<button class="btn ghost" data-osave>ذخیره</button>' : ''].join('');
  h += `<div class="ed-foot">${side}${next ? `<button class="btn" data-${next[0]}>${next[1]}</button>` : ''}</div>`;
  $('#sheet .panel').innerHTML = h;
}
// The order's details and price are filled in with the product form; it comes back here.
function openSpec(then) {
  const d = S.ord.d, sp = d.spec ? JSON.parse(JSON.stringify(d.spec)) : blank();
  Object.assign(sp, { _added: [], _ready: 0, photos: sp.photos || [] });
  S.ed = { d: sp, step: then === 'ready' ? 2 : d.spec ? 4 : 0, edit: false, order: true, then, st: orderSettings(S.settings, d) };
  drawEditor();
  if (then === 'ready') island('وزن واقعی را وارد کنید؛ قیمت نهایی با قیمت فلز روز بیعانه حساب می‌شود');
}
async function saveSpec() {
  const { _added, _ready, ...spec } = S.ed.d, then = S.ed.then;
  S.ord.d.spec = spec; S.ed = null;
  if (then === 'ready') return stageTo('ready');
  if (S.ord.edit) await commitOrder('مشخصات سفارش را به‌روز کرد');
  drawOrder();
}
// Save the order with its customer; `what` goes to the history.
async function commitOrder(what) {
  const o = S.ord.d;
  if (!o.track) o.track = trackToken();   // decision 38: the customer's tracking link
  const c = await linkCustomer(S.ord.cname, S.ord.cphone);
  if (c) o.customerId = c.id;
  await putOrder(o); S.ord.edit = true;
  logEvent(`${orderNo(o)}${c ? ` (${c.name})` : ''}: ${what}`);
  if (S.ord.fromReq) { await markRequest(S.ord.fromReq, 'order', { orderId: o.id }); S.ord.fromReq = null; }
}
// The site address for tracking links: the site lives next to the app (…/Seenzhin/site/).
const siteBase = () => new URL('site/', location.href).href;
function orderMsg(o) {
  return trackMessage(o, { name: S.ord.cname, title: orderTitle(o), url: o.track ? trackUrl(siteBase(), o.track) : '', due: o.due ? dayFa(o.due) : '' });
}
async function stageTo(stage) {
  const o = S.ord.d, now = Date.now(), r = orderPrice(o, S.settings);
  if (!o.track) o.track = trackToken();
  S.ord.moved = true;
  const undo = await snap({ orders: [o.id], invoices: o.invoiceId ? [o.invoiceId] : [] });
  o.stage = stage; o[stage + 'At'] = now;
  // The final price follows the real weight; the invoice shows it, the deposit already in.
  const inv = orderInv(o);
  if (inv && r.complete && (stage === 'ready')) { inv.items[0].price = r.final; inv.items[0].listPrice = r.final; inv.items[0].weight = o.spec.weight; await putInvoice(inv); }
  await commitOrder({ making: 'ساخت شروع شد', ready: `آماده شد؛ قیمت نهایی ${plain(r.final || 0)} تومان` }[stage] || STAGE_NAME[stage]);
  drawOrder(); offerUndo(STAGE_NAME[stage], undo);
  const m = $('#omsg'); if (m) m.scrollIntoView({ block: 'center', behavior: REDUCED() ? 'auto' : 'smooth' });
}
async function takeDeposit() {
  const o = S.ord.d, r = orderPrice(o, S.settings), dep = suggestDeposit(r, S.settings.rounding || 100000);
  if (!S.ord.cname.trim()) return island('نام مشتری را بنویسید');
  if (!r.complete) return island('اول مشخصات و قیمت برآوردی را کامل کنید');
  const balance = depositBalance(r.final, o.deposit, dep?.value);
  if (!balance.valid) return island('بیعانه باید بیشتر از صفر و حداکثر مبلغ سفارش باشد');
  const amount = balance.amount, now = Date.now();
  const undo = await snap({ orders: [o.id] });
  const c = await linkCustomer(S.ord.cname, S.ord.cphone);
  o.customerId = c.id;
  o.metal = { silver: S.settings.prices.silver ?? null, gold: S.settings.prices.gold ?? null };
  o.estimate = r.final; o.deposit = amount; o.stage = 'deposit'; o.depositAt = now; S.ord.moved = true;
  const sp = o.spec, self = supplierOf(S.settings, sp.material) === 'self';
  const inv = { id: uid(), no: nextNumber(S.invoices), date: now, customer: { name: c.name, phone: c.phone || '' }, customerId: c.id, orderId: o.id,
    items: [{ title: orderTitle(o), price: r.final, listPrice: r.final, sub: sp.sub, material: sp.material, weight: self ? sp.weight : null, level: sp.level, photo: (sp.photos || [])[0] || null, detail: 'سفارش سفارشی' }],
    shipping: null, discount: null, paid: amount, note: o.note || '', terms: TERMS };
  o.invoiceId = inv.id;
  await putInvoice(inv);
  await commitOrder(`بیعانه ${plain(amount)} تومان گرفت؛ قیمت فلز قفل شد`);
  offerUndo('بیعانه ثبت شد؛ فاکتور بیعانه آماده است', async () => { await db.del('invoices', inv.id); await undo(); });
  await showInvoice(inv.id);
}
async function deliverOrder() {
  const o = S.ord.d, existing = orderInv(o), r = orderPrice(o, S.settings);
  if (!existing) return island('فاکتور این سفارش پیدا نشد');
  const inv = structuredClone(existing);
  if (r.complete) { inv.items[0].price = r.final; inv.items[0].listPrice = r.final; }
  inv.paid = totals({ ...inv, paid: 0 }).total;  // whole amount received; Servin can change it before saving
  S.ord = null;
  openInvoice(inv);
  island('مبلغ کامل گذاشته شد؛ ارسال یا تخفیف را اگر هست وارد کنید و ذخیره بزنید');
}
async function cancelOrder() {
  const o = S.ord.d, inv = orderInv(o), paid = inv ? totals(inv).paid : 0, now = Date.now();
  const back = refundable(o);
  if (!confirm(!paid ? 'این سفارش لغو شود؟' : back ? `ساخت شروع نشده؛ ${plain(paid)} تومان بیعانه به مشتری برمی‌گردد. لغو شود؟` : `ساخت شروع شده؛ بیعانه (${plain(paid)} تومان) طبق شرایط برنمی‌گردد و درآمد ثبت می‌شود. لغو شود؟`)) return;
  const undo = await snap({ orders: [o.id], invoices: inv ? [inv.id] : [] });
  if (inv && back) { await db.del('invoices', inv.id); S.invoices = S.invoices.filter(i => i.id !== inv.id); o.invoiceId = null; o.refunded = paid; }
  else if (inv) {
    // Kept deposit: the invoice becomes a settled sale of exactly that amount.
    o.spentCost = orderPrice(o, S.settings).cost ?? null;
    inv.items[0].price = paid; inv.items[0].cost = o.spentCost; inv.items[0].title = `${orderTitle(o)} (لغو بعد از شروع ساخت)`; inv.discount = null; inv.shipping = null; inv.terms = null; inv.paidAt = now;
    await putInvoice(inv);
    o.spentCost = orderPrice(o, S.settings).cost ?? null;
  }
  o.stage = 'cancelled'; o.cancelledAt = now;
  await commitOrder(back ? `لغو شد؛ ${plain(paid)} تومان بیعانه برگشت` : 'لغو شد؛ بیعانه نگه داشته شد');
  drawOrder(); offerUndo('سفارش لغو شد', undo);
}

// ---------- requests from the website (decision 26) ----------
// They arrive through sync from the site's forms. Servin decides: an order, an invoice, an answer, or the bin.
const reqWhen = q => { const d = new Date(q.createdAt); return isNaN(d) ? '' : timeFa(d.getTime()); };
const reqContact = q => [q.phone ? faDigits(q.phone) : '', q.insta ? '@' + q.insta : ''].filter(Boolean).join('، ');
async function putRequest(q) {
  q.updatedAt = new Date().toISOString();
  await db.put('requests', q);
  const i = S.requests.findIndex(x => x.id === q.id);
  if (i >= 0) S.requests[i] = q; else S.requests.push(q);
}
async function markRequest(id, status, extra = {}) {
  const q = S.requests.find(x => x.id === id); if (!q) return;
  Object.assign(q, extra, { status });
  await putRequest(q);
  logEvent(`درخواست سایت از ${q.name}: ${REQ_STATUS[status]}`);
}
function requestsBox() {
  const L = inbox(S.requests), fresh = L.filter(isNew), old = L.filter(q => !isNew(q)).slice(0, 5);
  if (!L.length) return '';
  const cell = q => { const p = q.productId && S.products.find(x => x.id === q.productId);
    return `<button class="cell" data-rview="${esc(q.id)}"><span class="c-main"><b>${esc(q.name)}${p ? ` — ${esc(p.title || p.sub || '')}` : ''}</b>
      <small>${esc(REQ_TYPE[q.type] || 'درخواست')}، ${say(reqWhen(q))}</small></span><span class="st st-${isNew(q) ? 'request' : 'done'}">${esc(REQ_STATUS[q.status || 'new'])}</span></button>`; };
  let h = '';
  if (fresh.length) h += `<div class="stitle">از سایت، تازه</div><div class="group enter">${fresh.map(cell).join('')}</div>`;
  if (old.length) h += `<details class="explain more"><summary>درخواست‌های قبلی سایت</summary><div class="group">${old.map(cell).join('')}</div></details>`;
  return h;
}
function openRequest(q) {
  S.req = q.id; S.ord = null; S.cust = null; S.inv = null;
  const p = q.productId && S.products.find(x => x.id === q.productId), ph = p && p.photos && p.photos[0] && urls.get(p.photos[0]);
  const wa = q.phone ? q.phone.replace(/^0/, '98').replace(/^\+/, '') : '';
  const act = nextAct(q), main = { order: 'سفارش بساز', invoice: 'فاکتور بساز', answered: 'جواب دادم' }[act];
  openSheet(`<div class="ed-top"><button class="x back" data-back aria-label="برگشت">${svg('back')}</button><span class="sec">از سایت، ${say(reqWhen(q))}</span></div>
    <h2 class="q">${esc(REQ_TYPE[q.type] || 'درخواست')}</h2>
    ${p ? `<div class="group"><button class="cell" data-edit="${esc(p.id)}">${ph ? `<img class="rq-ph" src="${ph}" alt="">` : ''}<span class="c-main"><b>${esc(p.title || p.sub || 'محصول')}</b><small>${say(`قیمت ویترین ${plain(shownPrice(p, S.settings) || 0)} تومان، ${unitsFor(p).left} عدد آماده`)}</small></span>${svg('chev')}</button></div>` : ''}
    <div class="group"><div class="cell"><span>نام</span><b>${esc(q.name)}</b></div>
      ${q.phone ? `<div class="cell"><span>تلفن</span><b class="ltr">${faDigits(q.phone)}</b></div>` : ''}${q.insta ? `<div class="cell"><span>اینستاگرام</span><b class="ltr">@${esc(q.insta)}</b></div>` : ''}
      ${q.budget ? `<div class="cell"><span>بودجه</span><b>${esc(q.budget)}</b></div>` : ''}</div>
    <div class="chips quick">${q.phone ? `<a class="chip" href="tel:${esc(q.phone)}">تماس</a><a class="chip" href="https://wa.me/${esc(wa)}" target="_blank" rel="noopener">واتس‌اپ</a>` : ''}${q.insta ? `<a class="chip" href="https://instagram.com/${encodeURIComponent(q.insta)}" target="_blank" rel="noopener">اینستاگرام</a>` : ''}</div>
    ${q.message ? `<div class="stitle">پیام</div><div class="group"><div class="cell col"><p class="rq-msg">${esc(q.message).replace(/\n/g, '<br>')}</p></div></div>` : ''}
    <p class="foot">${isNew(q) ? 'هنوز کاری رویش انجام نشده. قیمت و بیعانه را خود اپ حساب می‌کند، نه سایت.' : `وضعیت: ${esc(REQ_STATUS[q.status])}`}</p>
    ${S.reqMore ? `<div class="group more-menu"><button class="cell" data-rstatus="archived"><span>بایگانی</span></button><button class="cell danger" data-rstatus="spam"><span>هرزنامه است</span></button></div>` : ''}
    <div class="ed-foot"><button class="btn ghost more" data-rmore>${S.reqMore ? 'بستن' : 'بیشتر'}</button>${isNew(q) ? `<button class="btn" data-rmain="${act}">${main}</button>` : ''}</div>`);
}
async function requestMain(act) {
  const q = S.requests.find(x => x.id === S.req); if (!q) return;
  const who = { id: null, name: q.name, phone: q.phone || '' };
  if (act === 'order') {
    openOrder(null, who); S.ord.fromReq = q.id;
    const p = S.products.find(x => x.id === q.productId);
    if (p) { S.ord.d.spec = productOrderSpec(p); S.ord.d.sourceProductId = p.id; S.ord.pick = false; }
    S.ord.d.note = q.message ? q.message.split('\n').slice(0, 4).join('، ').slice(0, 200) : '';
    return drawOrder();
  }
  if (act === 'invoice') { openInvoice(null, q.productId || null, who); S.inv.fromReq = q.id; return; }
  const undo = await snap({ requests: [q.id] });
  await markRequest(q.id, act); S.req = null; closeSheet(); render(); offerUndo('علامت خورد', undo);
}

// Demand from the website (decision 28): who looked, saved and asked, against what sold, over 30 days.
function demandBox() {
  const sales = S.invoices.filter(i => totals(i).status === 'paid').flatMap(i => (i.items || []).filter(it => it.productId).map(it => ({ productId: it.productId, qty: it.qty || 1, at: i.paidAt || i.date })));
  const D = siteDemand(S.products, S.signals, sales);
  if (!D.length) return '';
  const tot = D.reduce((a, d) => ({ view: a.view + d.view, ask: a.ask + d.ask }), { view: 0, ask: 0 });
  const cold = D.filter(d => d.cold);
  let h = `<div class="stitle">سایت، ۳۰ روز</div>`;
  if (!tot.view && !tot.ask) return h + `<div class="group enter"><div class="cell col"><span class="sec">${say(`${D.length} محصول روی سایت است؛ هنوز بازدیدی ثبت نشده. هر بازدیدکننده روزی یک بار برای هر محصول شمرده می‌شود.`)}</span></div></div>`;
  // Decision 37: where buyers stop. Each step says what share of the step before it went on.
  const F = siteFunnel(D);
  h += `<div class="group enter funnel">${F.map(x => `<div class="cell"><span class="c-main"><b>${x.name}</b>${x.pct != null ? `<small>${say(`${x.pct}٪ از مرحلهٔ قبل`)}</small>` : ''}</span><span class="sec">${say(String(x.n))}</span></div>`).join('')}</div>
    <p class="foot">${say('دیدن ← افزودن به سبد ← شروع پرداخت ← خرید (فاکتور تسویه‌شده). جایی که درصد کم است، همان‌جا مشتری منصرف می‌شود.')}</p>`;
  h += `<div class="group enter">${D.slice(0, 6).map(d => `<button class="cell" data-edit="${esc(d.p.id)}"><span class="c-main"><b>${esc(d.p.title || d.p.sub || 'محصول')}</b>
    <small>${say([`${d.view} بازدید`, d.save ? `${d.save} ذخیره` : '', d.ask ? `${d.ask} پرسش` : '', d.cart ? `${d.cart} سبد` : '', `${d.sold} فروش`].filter(Boolean).join('، '))}</small></span>${d.cold ? '<span class="st st-request">پربازدید، بی‌فروش</span>' : ''}</button>`).join('')}</div>
    <p class="foot">${say(`جمع: ${tot.view} بازدید و ${tot.ask} پرسش. هر بازدیدکننده برای هر محصول روزی یک بار شمرده می‌شود؛ چیزی از خود او ثبت نمی‌شود. «پربازدید، بی‌فروش» یعنی دست‌کم ۱۰ بازدید و هیچ فروش در ۳۰ روز${cold.length ? `؛ ${cold.length} محصول این‌طور است — قیمت، عکس یا توضیحش را بررسی کنید` : ''}.`)}</p>`;
  return h;
}

// ---------- money: what came in, what went out, what stayed (per Jalali month) ----------
// Making cost of a sold item: frozen on the invoice when it was settled; older ones fall back to today's formula.
const costOf = (it, inv) => invoiceCostOf(it, inv, S);
async function putExpense(e) {
  e.updatedAt = Date.now(); e.createdAt ||= e.updatedAt;
  await db.put('expenses', e);
  const i = S.expenses.findIndex(x => x.id === e.id);
  if (i >= 0) S.expenses[i] = e; else S.expenses.unshift(e);
  S.expenses.sort((a, b) => b.date - a.date);
}
function viewMoney() {
  const key = S.month || monthKey(Date.now()), R = monthReport(key, S.invoices, S.expenses, costOf);
  let h = head('مالی', 'هزینه، فروش و سود', `<button class="add-pill" data-xnew>${svg('plus')}<span>هزینه</span></button>`);
  const isNow = key === monthKey(Date.now());
  h += `<div class="monthbar enter"><button class="icon-btn" data-month="-1" aria-label="ماه قبل">${svg('back')}</button><b>${say(monthName(key))}</b>
    <button class="icon-btn" data-month="1" aria-label="ماه بعد" ${isNow ? 'disabled' : ''}>${svg('chev')}</button></div>`;
  const sp = shortParts(Math.abs(R.net));
  h += `<section class="hero enter"><span class="hero-k">${R.net < 0 ? 'زیان این ماه' : 'سود این ماه'}</span>
    ${R.revenue || R.cashOut ? `<div class="hero-n ${R.net < 0 ? 'neg' : ''}"><b data-count="${Math.abs(R.net)}">${sp.num}</b><small>${sp.unit}</small></div>` : '<div class="hero-n empty"><b>هنوز چیزی ثبت نشده</b></div>'}
    <span class="hero-s">${say('سود = فروش تسویه‌شده − هزینهٔ ساخت همان قطعه‌ها − هزینه‌های فروش و ثابت ماه.')}</span></section>`;
  // Monthly costs from last month, one tap each (never added by themselves).
  const due = isNow ? recurringDue(S.expenses, key) : [];
  if (due.length) h += `<div class="stitle">هزینه‌های ماهانه</div><div class="group enter">${due.map(e => `<button class="cell todo o" data-xrepeat="${e.id}"><i class="dot"></i><span class="c-main"><b>${esc(expOf(e.cat).name)}${e.note ? '، ' + esc(e.note) : ''} این ماه</b><small>${say(`ماه قبل ${plain(e.amount)} تومان`)}</small></span><span class="pill">ثبت کن</span></button>`).join('')}</div>`;
  const row = (k, v, sub = '', cls = '') => `<div class="cell"><span class="c-main"><span>${k}</span>${sub ? `<small>${say(sub)}</small>` : ''}</span><b class="amt ${cls}">${v == null ? '—' : iso(fmt(v))}</b></div>`;
  h += `<div class="stitle">سود و زیان</div><div class="group enter">
    ${row('فروش تسویه‌شده', R.revenue, `${R.sales.length} فاکتور، با هزینهٔ ارسال گرفته‌شده`)}
    ${row('− هزینهٔ ساخت قطعه‌های فروخته', R.cogs, R.unknown ? `${R.unknown} قلم هزینهٔ ساخت ندارد (قلم دستی)؛ حساب نشد` : 'فلز، سنگ، کار تیم و کارگاه، از روز فروش')}
    ${row('= سود ناخالص', R.gross)}
    ${row('− فروش و بازاریابی', R.by.sell, 'بسته‌بندی، ارسال، تبلیغات و عکاسی')}
    ${row('− ثابت و سایر', R.by.fixed, 'اجاره، قبض، سایر')}
    ${row(R.net < 0 ? '= زیان' : '= سود', Math.abs(R.net), '', R.net < 0 ? 'warn' : 'ok')}</div>`;
  h += `<div class="stitle">جریان پول</div><div class="group enter">
    ${row('ورودی', R.cashIn, 'فروش‌های تسویه‌شدهٔ این ماه')}
    ${row('خروجی', R.cashOut, `ساخت ${plain(R.by.make)}، فروش ${plain(R.by.sell)}، ثابت ${plain(R.by.fixed)}`)}
    ${row(R.cash < 0 ? 'خروجی بیش از ورودی' : 'مانده', Math.abs(R.cash), '', R.cash < 0 ? 'warn' : 'ok')}
    ${R.held ? row('بیعانهٔ در دست', R.held, 'هنوز فروش حساب نمی‌شود؛ با تسویه می‌آید') : ''}</div>
    <p class="foot">${say('خرید فلز، رسید کارگاه و دستمزد در «خروجی» هستند؛ در سود فقط از راه هزینهٔ ساخت قطعه‌ای که فروخته شد می‌آیند تا دو بار شمرده نشوند.')}</p>`;
  const sv = metalBought(S.expenses, 'silver');
  if (sv.n) {
    const today = S.settings.prices.silver;
    h += `<div class="stitle">نقرهٔ خریده‌شده</div><div class="group enter">${row('جمع خرید', sv.grams, `${sv.n} خرید؛ گرم`)}
      ${row('میانگین هر گرم', Math.round(sv.avg), today ? `قیمت ثبت‌شدهٔ امروز ${plain(today)} تومان؛ ${today > sv.avg ? 'نقره گران‌تر شده' : 'نقره ارزان‌تر شده'}` : '')}</div>`;
  }
  h += `<div class="stitle">هزینه‌های ${say(monthName(key))}</div>`;
  h += R.expenses.length ? `<div class="group enter">${R.expenses.map(e => `<button class="cell" data-xview="${e.id}"><span class="c-main"><b>${esc(expOf(e.cat).name)}</b><small>${say([dayFa(e.date), e.grams ? `${e.grams} گرم ${e.metal === 'gold' ? 'طلا' : 'نقره'}` : '', e.note || ''].filter(Boolean).join('، '))}</small></span><span class="amt">${short(e.amount)}</span></button>`).join('')}</div>`
    : `<div class="empty enter"><p>هر خرجی که شد، همین‌جا با یک لمس ثبت کنید؛ سود ماه خودش حساب می‌شود.</p><button class="btn" data-xnew>ثبت اولین هزینه</button></div>`;
  return h;
}
function openExpense(e) {
  const blankX = { id: uid(), cat: null, amount: null, date: Date.now(), note: '', monthly: false, metal: 'silver', grams: null };
  S.exp = { d: e ? JSON.parse(JSON.stringify(e)) : blankX, edit: !!e };
  openSheet(''); drawExpense();
}
function drawExpense() {
  const { d, edit } = S.exp, c = d.cat && expOf(d.cat);
  const dd = Math.round((new Date().setHours(12, 0, 0, 0) - new Date(d.date).setHours(12, 0, 0, 0)) / 864e5);
  let h = `<div class="ed-top"><button class="x back" data-back aria-label="برگشت">${svg('back')}</button><span class="sec">${edit ? 'ویرایش هزینه' : 'هزینهٔ تازه'}</span></div>
    <h2 class="q">برای چه؟</h2><div class="chips wrap">${EXP.map(x => `<button class="chip ${d.cat === x.id ? 'on' : ''}" data-xcat="${x.id}">${x.name}</button>`).join('')}</div>`;
  if (c) {
    h += `<div class="group">`;
    if (d.cat === 'metal') h += `<div class="cell"><span>فلز</span><span class="chips"><button class="chip ${d.metal === 'silver' ? 'on' : ''}" data-xmetal="silver">نقره</button><button class="chip ${d.metal === 'gold' ? 'on' : ''}" data-xmetal="gold">طلا</button></span></div>
      <label class="cell"><span>وزن</span><input class="bare" data-xnum="grams" data-dec="1" inputmode="decimal" placeholder="—" value="${d.grams == null ? '' : fmtDec(d.grams)}"><em class="u">گرم</em></label>`;
    h += `<label class="cell"><span>مبلغ</span><input class="bare amt-in" data-xnum="amount" inputmode="numeric" placeholder="تومان" value="${d.amount == null ? '' : fmt(d.amount)}"><em class="u">تومان</em></label>
      <label class="cell"><span>یادداشت</span><input class="bare txt" data-xtext="note" placeholder="${d.cat === 'workshop' ? 'مثلاً ریخته‌گری ۶ قطعه' : 'اختیاری'}" value="${esc(d.note || '')}"></label></div>`;
    h += `<p class="foot" id="xhint">${xHint(d)}</p>`;
    h += `<p class="lab2">کی؟</p><div class="chips"><button class="chip ${dd === 0 ? 'on' : ''}" data-xday="0">امروز</button><button class="chip ${dd === 1 ? 'on' : ''}" data-xday="1">دیروز</button><button class="chip ${dd === 2 ? 'on' : ''}" data-xday="2">پریروز</button>${dd > 2 ? `<span class="sec">${say(dayFa(d.date))}</span>` : ''}</div>`;
    if (c.group !== 'make' || d.cat === 'wages') h += `<div class="group"><button class="cell" data-xmonthly role="switch" aria-checked="${d.monthly ? 'true' : 'false'}"><span class="c-main"><b>هر ماه تکرار می‌شود</b><small>ماه بعد با یک لمس دوباره ثبت می‌شود</small></span><i class="sw ${d.monthly ? 'on' : ''}"></i></button></div>`;
  }
  h += `<div class="ed-foot">${edit ? '<button class="btn ghost danger" data-xdel>حذف</button>' : ''}<button class="btn" data-xsave ${c ? '' : 'disabled'}>ذخیره</button></div>`;
  $('#sheet .panel').innerHTML = h;
}
// Under the amount: price per gram for metal (and how it compares with today's price), zeros check otherwise.
function xHint(d) {
  if (d.amount != null && d.amount > 0 && d.amount < 10000) return say(`${fmt(d.amount)} تومان خیلی کم است؛ شاید صفرها جا افتاده.`);
  if (d.cat === 'metal' && d.amount && d.grams) {
    const per = Math.round(d.amount / d.grams), today = S.settings.prices[d.metal];
    return say(`هر گرم ${plain(per)} تومان${today ? `؛ قیمت ثبت‌شده در تنظیمات ${plain(today)}` : ''}.`);
  }
  return d.cat === 'metal' ? 'مبلغ و وزن را بنویسید؛ قیمت هر گرم حساب می‌شود.' : '';
}
async function saveExpense() {
  const { d, edit } = S.exp;
  if (!d.amount) return island('مبلغ را بنویسید');
  if (d.cat === 'metal' && !d.grams) return island('وزن فلز را بنویسید');
  if (d.cat !== 'metal') { delete d.grams; delete d.metal; }
  const undo = await snap({ expenses: [d.id] });
  await putExpense(d);
  logEvent(`${edit ? 'هزینه را ویرایش کرد' : 'هزینه ثبت کرد'}: ${expOf(d.cat).name}، ${plain(d.amount)} تومان${d.note ? ` (${d.note})` : ''}`);
  S.exp = null; closeSheet(); S.month = monthKey(d.date); render(); offerUndo('هزینه ثبت شد', undo);
}

// ---------- settings: grouped like iOS settings ----------
function numCell(key, label, unit, val, dec = false) {
  const shown = val == null ? '' : dec ? fmtDec(val) : fmt(val);
  return `<label class="cell"><span>${label}</span><input class="bare" data-num="${key}" ${dec ? 'data-dec="1"' : ''} inputmode="decimal" placeholder="وارد نشده" value="${shown}"><em class="u">${unit}</em></label>`;
}
// Customers who made an account on the site (decision 32). Servin sets a temporary password for one who forgot
// theirs and sends it; the customer changes it after signing in.
// Notifications on this phone (decision 35): new site orders, receipts and requests, without opening the app.
function pushBox() {
  if (S.push == null) { S.push = 'loading'; pushState().then(v => { S.push = v; if (S.tab === 'settings' && !$('#sheet').classList.contains('open')) render(); }); }
  const st = S.push, busy = S.pushBusy;
  const row = st === 'on' ? `<div class="cell"><span class="c-main"><b>خبرها روی این گوشی روشن است</b><small>سفارش و فیش تازهٔ سایت، حتی وقتی اپ بسته است</small></span><button class="pill" data-pushtest ${busy ? 'disabled' : ''}>آزمایش</button></div>
      <button class="cell danger-row" data-pushoff><span>خاموش کردن خبرها روی این گوشی</span></button>`
    : st === 'install' ? `<div class="cell col"><span class="c-main"><b>اول اپ را به صفحهٔ اصلی اضافه کنید</b><small>در Safari دکمهٔ اشتراک ← «Add to Home Screen»، بعد اپ را از صفحهٔ اصلی باز کنید و همین‌جا را بزنید. (iOS ۱۶٫۴ یا جدیدتر)</small></span></div>`
    : st === 'denied' ? `<div class="cell col"><span class="c-main"><b>اجازهٔ خبر داده نشده</b><small>${isIOS() ? 'تنظیمات آیفون ← Notifications ← سین‌ژین ← Allow Notifications' : 'در تنظیمات مرورگر، اجازهٔ Notifications این سایت را بدهید'}؛ بعد دوباره همین‌جا را بزنید.</small></span></div>`
    : st === 'unsupported' ? `<div class="cell"><span class="sec">این مرورگر خبر (Push) را پشتیبانی نمی‌کند.</span></div>`
    : st === 'loading' ? `<div class="cell"><span class="sec">…</span></div>`
    : `<button class="cell" data-pushon ${busy ? 'disabled' : ''}><span class="c-main"><b>${busy ? 'در حال روشن کردن…' : 'روشن کردن خبرها روی این گوشی'}</b><small>تا سفارش یا فیشی از سایت برسد، گوشی خبر می‌دهد</small></span>${svg('chev')}</button>`;
  return `<div class="stitle">خبر روی این گوشی</div><div class="group enter">${row}</div>
    <p class="foot">روی هر گوشی جدا روشن می‌شود. متن خبر رمزگذاری‌شده به همان گوشی می‌رسد. اگر خبری نیامد، «آزمایش» را بزنید؛ در ایران ممکن است سرویس خبر اندروید بدون VPN نرسد.</p>`;
}
function shopAccountsBox() {
  const L = S.shopCust, tmp = S.shopTmp;
  let rows;
  if (L === undefined) rows = `<button class="cell" data-shopload><span>نمایش حساب‌ها</span>${svg('chev')}</button>`;
  else if (L === null) rows = '<div class="cell"><span class="sec">در حال خواندن…</span></div>';
  else if (!L.length) rows = '<div class="cell"><span class="sec">هنوز کسی در سایت حساب نساخته است.</span></div>';
  else rows = L.map(c => `<div class="cell"><span class="c-main"><b>${esc(c.name)}</b><small dir="ltr">${esc(c.phone)}${c.email ? '، ' + esc(c.email) : ''}</small></span><button class="pill" data-shopreset="${esc(c.id)}">رمز موقت</button></div>`
    + (tmp && tmp.id === c.id ? `<div class="cell sub"><span class="c-main"><b dir="ltr">${esc(tmp.pass)}</b><small>رمز موقت؛ فقط همین یک بار نشان داده می‌شود</small></span><button class="pill" data-shopmsg>کپی پیام</button></div>` : '')).join('');
  return `<div class="stitle">حساب‌های مشتری</div><div class="group enter">${rows}</div>
    <p class="foot">اگر مشتری رمزش را فراموش کرد: «رمز موقت» را بزنید و پیام را برایش بفرستید. بعد از ورود، خودش رمز را عوض می‌کند.</p>`;
}
const shopTmpMessage = t => `سلام، رمز موقت حساب شما در سایت سین‌ژین: ${t.pass}\nبا شمارهٔ ${t.phone} و همین رمز وارد شوید و از «حساب کاربری» ← «تغییر رمز» رمز تازه بگذارید.`;

function viewSettings() {
  const st = S.settings;
  const metals = MATERIALS.filter(x => x.id !== 'none');
  let h = head('تنظیمات', 'عددهای پایهٔ قیمت');
  const Y = sync.state;
  if (!Y.key) {
    h += `<div class="stitle">حساب مشترک</div><div class="group enter">
      <label class="cell"><span>نام کاربری</span><input class="bare txt" id="su" autocomplete="username" autocapitalize="off" placeholder="مثلاً seenzhin"></label>
      <label class="cell"><span>رمز</span><input class="bare txt" id="sp" type="password" autocomplete="current-password" placeholder="دست‌کم ۶ حرف"></label></div>
      <div class="actions-row"><button class="btn" data-signin>ورود</button></div>
      <p class="foot">شما و سروین با همین یک نام و رمز وارد شوید؛ هر چه روی یک گوشی ثبت شود، روی گوشی دیگر هم می‌آید.</p>
      <div class="stitle">یا وصل شدن با کد اتصال</div><div class="group enter">
        <label class="cell"><input class="bare txt" id="sc" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="کدی که از گوشی دیگر فرستاده شده"></label></div>
      <div class="actions-row"><button class="btn ghost" data-joincode>اتصال با کد</button></div>
      <p class="foot">مطمئن‌ترین راه: روی گوشی‌ای که حساب دارد «کپی کد اتصال» را بزنید، کد را بفرستید و اینجا بچسبانید.</p>`;
  }
  h += `<h2 class="sgroup">قیمت‌گذاری</h2>`;
  h += `<div class="stitle">قیمت فلز، هر گرم</div><div class="group enter">`;
  for (const m of metals) {
    if ((st.suppliers[m.id] || m.supplier) !== 'self') continue;
    h += numCell('price:' + m.id, m.name, 'تومان', st.prices[m.id] ?? null);
    if (S.market?.[m.id]) h += `<div class="cell sub"><span class="sec">${marketLabel(m.id)}</span><button class="pill" data-act="market-preview:${m.id}">اثر تغییر نرخ</button></div>`;
  }
  h += `</div><div class="stitle">فلز را چه کسی می‌دهد؟</div><div class="group enter">${metals.map(m => {
    const sup = st.suppliers[m.id] || m.supplier;
    return `<div class="cell"><span>${m.name}</span><div class="seg"><button class="${sup === 'self' ? 'on' : ''}" data-sup="${m.id}" data-val="self">خودمان</button><button class="${sup === 'workshop' ? 'on' : ''}" data-sup="${m.id}" data-val="workshop">کارگاه</button></div></div>`;
  }).join('')}</div><p class="foot">«کارگاه» یعنی هزینهٔ فلز داخل فاکتور کارگاه است.</p>`;
  h += `<div class="stitle">هزینهٔ ساخت</div><div class="group enter">${numCell('cast', 'ریخته‌گری هر گرم', 'تومان', st.castPerGram ?? null)}${numCell('hourly', 'هر ساعت کار دستی تیم', 'تومان', st.teamHourly ?? null)}
    <div class="cell col"><span class="sec">ساعت کار معمول تیم برای هر سطح (برای پیشنهاد)</span><div class="ftable"><span></span>${LEVELS.map(l => `<span class="fh">${l.name}</span>`).join('')}<span class="fl">ساعت</span>${LEVELS.map(l => `<input data-num="hlevel:${l.id}" data-dec="1" inputmode="decimal" placeholder="—" value="${st.hoursByLevel && st.hoursByLevel[l.id] != null ? fmtDec(st.hoursByLevel[l.id]) : ''}" aria-label="ساعت ${l.name}">`).join('')}</div></div></div>
    <p class="foot">ریخته‌گری برای برآورد فاکتور کارگاهِ قطعه‌های ریختگی است؛ ساعت کار برای کارهای دستی مثل تابلو.</p>`;
  h += `<div class="stitle">ضریب‌ها</div><div class="group enter">${numCell('markup', 'ضریب متریال', '×', st.markup, true)}
    <div class="cell col"><span class="sec">ضریب سطح</span><div class="ftable"><span></span>${LEVELS.map(l => `<span class="fh">${l.name}</span>`).join('')}
    ${Object.entries(FORMULAS).map(([fid, f]) => `<span class="fl">${f.name}</span>${LEVELS.map(l => {
      const v = st.factors[fid][l.id];
      return `<input data-num="factor:${fid}:${l.id}" data-dec="1" inputmode="decimal" placeholder="—" value="${v == null ? '' : fmtDec(v)}" aria-label="ضریب ${l.name} ${f.name}">`;
    }).join('')}`).join('')}</div></div></div>
    <details class="explain"><summary>قیمت چطور حساب می‌شود؟</summary>
      <p class="formula">قیمت = (فلز + سنگ) × ضریب متریال + فاکتور کارگاه × ضریب سطح</p>
      <p>${say('ضریب متریال کوچک است (جواهرسازان مستقل معمولاً ۱.۲ تا ۱.۵)، چون فلز گران است. ارزش طراحی سروین و سود در ضریب سطح است و روی کار کارگاه می‌آید. هر سطح باید ضریب بزرگ‌تری از سطح پایین‌تر داشته باشد.')}</p></details>`;
  h += `<div class="stitle">گرد کردن قیمت به بالا</div><div class="group enter"><div class="cell"><div class="seg wide">${ROUNDING.map(r => `<button class="${st.rounding === r ? 'on' : ''}" data-round="${r}">${r ? short(r) : 'هیچ'}</button>`).join('')}</div></div></div>`;
  h += `<h2 class="sgroup">سایت و فروشگاه</h2>`;
  { const BP = S.settings.brandPhotos || {}, n = BRAND_SLOTS.reduce((a, s) => a + Math.min((BP[s.id] || []).length, s.count), 0), all = BRAND_SLOTS.reduce((a, s) => a + s.count, 0);
    h += `<div class="stitle">عکس‌های برند</div><div class="group enter"><button class="cell" data-act="brand"><span class="c-main"><b>عکس‌های برند برای سایت</b>
      <small>${say(`${n} از ${all} عکس؛ هر جایگاه می‌گوید چه عکسی لازم است`)}</small></span>${svg('chev')}</button></div>`; }
  h += collectionsBox();
  h += payBox();
  h += policyBox();
  if (Y.key) { h += pushBox(); h += shopAccountsBox(); }
  const siteN = S.products.filter(p => p.onSite), siteGaps = siteN.filter(p => siteMissing(p, S.settings).length).length;
  h += `<div class="stitle">کاتالوگ سایت</div><div class="group enter"><button class="cell" data-sitecat ${siteN.length ? '' : 'disabled'}><span class="c-main"><b>خروجی کاتالوگ سایت</b>
    <small>${say(siteN.length ? `${siteN.length} محصول روی سایت${siteGaps ? `؛ ${siteGaps} تا هنوز چیزی کم دارند` : '؛ همه کامل'}` : 'اول در صفحهٔ محصول «روی سایت نشان بده» را روشن کنید')}</small></span>${svg('chev')}</button></div>
    <p class="foot">فقط نام، توضیح کوتاه، عکس، نوع، فلز، وزن، قیمت ویترین و «موجود یا سفارشی». هزینه‌ها و مشتری‌ها در آن نیست.</p>`;
  h += `<h2 class="sgroup">فاکتور و حساب</h2>`;
  const B = st.brand || {};
  h += `<div class="stitle">روی فاکتور</div><div class="group enter">
    ${['instagram:اینستاگرام:seenzhin', 'phone:تلفن:۰۹۱۲…', 'thanks:پیام پایانی:از انتخاب شما سپاسگزاریم', 'care:نکتهٔ نگهداری:دور از رطوبت و عطر نگه دارید'].map(x => { const [k, l, ph] = x.split(':'); return `<label class="cell"><span>${l}</span><input class="bare txt" data-brand="${k}" placeholder="${ph}" value="${esc(B[k] || '')}"></label>`; }).join('')}
  </div><p class="foot">روی هر فاکتور چاپ می‌شوند؛ لوگوی رسمی سین‌ژین همیشه بالای فاکتور است.</p>`;
  if (Y.key) {
    const when = Y.last ? new Intl.DateTimeFormat('fa-IR', { hour: '2-digit', minute: '2-digit' }).format(new Date(Y.last)) : '';
    const st = Y.status === 'syncing' ? 'در حال همگام‌سازی…' : Y.status === 'error' ? Y.error : when ? `آخرین همگام‌سازی ساعت ${when}` : '';
    h += `<div class="stitle">حساب مشترک</div><div class="group enter">
      <div class="cell"><span class="c-main"><b>${esc(Y.user)}</b><small class="${Y.status === 'error' ? 'err' : ''}">${esc(st)}</small></span><button class="pill" data-syncnow>الان</button></div>
      <div class="cell"><span>شناسهٔ حساب</span><b class="fp">${esc(Y.fp || '')}</b></div>
      <button class="cell" data-copycode><span>کپی کد اتصال برای گوشی دیگر</span>${svg('chev')}</button>
      <div class="cell"><span>این گوشی مال</span><div class="seg">${Object.entries(WHO).map(([k, n]) => `<button class="${S.who === k ? 'on' : ''}" data-who="${k}">${n}</button>`).join('')}</div></div>
      <button class="cell danger-row" data-signout><span>خروج از حساب روی این گوشی</span></button></div>
      <p class="foot">هر تغییر چند ثانیه بعد روی گوشی دیگر هم می‌آید. شناسهٔ حساب روی هر دو گوشی باید یکی باشد؛ اگر فرق دارد، نام یا رمز یکی نیست. نام صاحب گوشی کنار هر کار در تاریخچه می‌آید.</p>`;
    } else {
  h += `<div class="stitle">این گوشی مال کیست؟</div><div class="group enter"><div class="cell"><div class="seg wide">${Object.entries(WHO).map(([k, n]) => `<button class="${S.who === k ? 'on' : ''}" data-who="${k}">${n}</button>`).join('')}</div></div></div>
    <p class="foot">در تاریخچه کنار هر کار نوشته می‌شود چه کسی آن را انجام داده.</p>`;
  }
  h += `<div class="stitle">پشتیبان</div><div class="group enter"><button class="cell" data-export><span>گرفتن فایل پشتیبان</span>${svg('chev')}</button>
    <label class="cell"><span>بازگردانی از فایل</span>${svg('chev')}<input type="file" accept="application/json" data-import hidden></label></div>
    <p class="foot">داده‌ها روی همین دستگاه و، با حساب مشترک، روی سرور است؛ هر چند وقت یک پشتیبان بگیرید.</p>`;
  const L = (S.log || []).slice(0, S.logAll ? 300 : 5);
  h += `<div class="stitle">تاریخچه</div><div class="group enter">${L.length ? L.map(e => `<div class="cell"><span class="c-main"><b>${say(e.text)}</b><small>${esc(whoName(e.who))}، ${timeFa(e.at)}</small></span></div>`).join('')
    : '<div class="cell"><span class="sec">هنوز کاری ثبت نشده است.</span></div>'}
    ${(S.log || []).length > L.length ? '<button class="cell" data-logall><span class="sec">نمایش همه</span></button>' : ''}</div>`;
  h += `<p class="foot ver">نسخهٔ اپ: ${APP_VERSION}</p>`;
  return h;
}

// ---------- product editor: one question per screen ----------
const STEPS = ['چه محصولی؟', 'سطح کار', 'هزینه‌ها', 'عکس و نام'];
// Order of the steps (Servin's request): a new product starts with its photo, so every later question shows which piece
// it is about. Editing an existing product or a custom order keeps the usual order.
const flowOf = ed => ed.flow || [0, 1, 2, 3];
const nextStep = ed => { const f = flowOf(ed), i = f.indexOf(ed.step); return i >= 0 && i < f.length - 1 ? f[i + 1] : 4; };
const prevStep = ed => { const f = flowOf(ed), i = f.indexOf(ed.step); return i > 0 ? f[i - 1] : null; };
const blank = () => ({ desc: '', cat: null, sub: null, level: null, title: '', material: null, weight: null, stone: null, invoice: null, w: null, h: null, status: 'available', onSite: true, note: '', photos: [], _added: [] });

function openSheet(html) {
  const sh = $('#sheet');
  sh.innerHTML = `<div class="scrim" data-close></div><div class="panel" role="dialog" aria-modal="true">${html}</div>`;
  sh.classList.add('open'); document.body.classList.add('locked');
}
function closeSheet() {
  if (S.pendingRemote) { S.pendingRemote = false; setTimeout(render, 350); }
  $('#sheet').classList.remove('open'); document.body.classList.remove('locked');
  setTimeout(() => { if (!$('#sheet').classList.contains('open')) $('#sheet').innerHTML = ''; }, 320);
}
function openEditor(p, step) {
  // Only a new product starts on the site; a saved one keeps what it had (missing = off).
  const d = p ? Object.assign(blank(), { onSite: false }, JSON.parse(JSON.stringify(p)), { _added: [] }) : blank();
  d._ready = p ? unitsFor(p).left : 1;
  const photoFirst = !p && step == null;
  S.ed = { d, step: step ?? (p ? 4 : photoFirst ? 3 : 0), edit: !!p, flow: photoFirst ? [3, 0, 1, 2] : null };
  S.ed.orig = edSnap(d);
  openSheet('');
  drawEditor();
}
async function closeEditor() {
  if (S.ed) for (const id of S.ed.d._added) { await db.del('photos', id); urls.delete(id); }
  // An order's details were open: back to the order, nothing saved.
  if (S.ed && S.ed.order) { S.ed = null; return drawOrder(); }
  S.ed = null;
  closeSheet();
  render();
}

function chips(field, items, cur, big = false) {
  return `<div class="chips wrap ${big ? 'big' : ''}">${items.map(it => `<button class="chip ${cur === it.id ? 'on' : ''}" data-set="${field}" data-val="${esc(it.id)}"><span>${esc(it.name)}</span>${it.hint ? `<small>${esc(it.hint)}</small>` : ''}</button>`).join('')}</div>`;
}
function field(key, label, unit, val, help = '', dec = false) {
  const shown = val == null ? '' : dec ? fmtDec(val) : fmt(val);
  return `<label class="field"><span class="lab">${label}</span><span class="inp"><input data-num="${key}" ${dec ? 'data-dec="1"' : ''} inputmode="decimal" placeholder="—" value="${shown}"><em>${unit}</em></span>${help ? `<span class="help">${help}</span>` : ''}</label>`;
}
const priceTag = r => (r.complete ? `${short(r.final)} <small>تومان</small>` : 'هنوز کامل نیست');

// Help under the workshop invoice: a suggestion from similar products when empty, a warning when a number looks
// like zeros were left out (e.g. «۱۶۵» for ۱۶۵ میلیون).
// Cast pieces: our own silver or gold, not a hand-built panel. Their casting is computed from the weight.
// The product form also prices custom orders; an order with a deposit uses that day's metal price.
const ES = () => (S.ed && S.ed.st) || S.settings;
const isCast = d => d.cat && d.cat !== 'panel' && ['silver', 'gold'].includes(d.material) && supplierOf(ES(), d.material) === 'self';
// «کمک برای حساب»: works out a «هزینهٔ ساخت» from casting (weight × fee, cast pieces) + team hours × rate,
// with the usual hours of the chosen level filled in; one tap copies it into the field.
function workHelper(d) {
  const st = ES(), fee = st.castPerGram, rate = st.teamHourly;
  if (!d.cat || supplierOf(st, d.material) === 'workshop') return '';
  const usual = d.level && st.hoursByLevel ? st.hoursByLevel[d.level] : null;
  const hours = d.hours ?? usual;
  const cast = isCast(d) && d.weight && fee ? d.weight * fee : 0;
  const labour = hours && rate ? hours * rate : 0;
  const total = cast + labour;
  const parts = [cast ? `ریخته‌گری ${d.weight} گرم × ${plain(fee)} = ${plain(cast)}` : '', labour ? `${hours} ساعت کار تیم × ${plain(rate)} = ${plain(labour)}` : ''].filter(Boolean);
  return `<details class="explain helper" ${d.invoice == null ? 'open' : ''}><summary>کمک برای حساب هزینهٔ ساخت</summary>
    ${field('hours', 'ساعت کار تیم روی این قطعه', 'ساعت', d.hours, usual && d.hours == null ? say(`معمولاً برای «${levelOf(d.level).name}» ${usual} ساعت؛ همین حساب شده.`) : 'پرداخت، لحیم، آبکاری، مونتاژ' + (d.cat === 'panel' ? '، یا ساختن تابلو.' : '.'), true)}
    ${total ? `<p class="auto">${say(parts.join(' + '))}<br>${say(`جمع: ${plain(total)} تومان`)} <button class="link" data-usecalc="${Math.round(total / 10000) * 10000}">همین را بگذار</button></p>` : ''}
  </details>`;
}
function invoiceHint(d) {
  if (d.invoice != null && d.invoice > 0 && d.invoice < 10000) {
    return `${say(`${fmt(d.invoice)} تومان خیلی کم است؛ شاید صفرها جا افتاده.`)} <button class="link" data-fixinv="1000">${say(`${fmt(d.invoice)} هزار`)}</button> <button class="link" data-fixinv="1000000">${say(`${fmt(d.invoice)} میلیون`)}</button>`;
  }
  const sg = d.invoice == null && supplierOf(ES(), d.material) === 'workshop' ? suggestInvoice(S.products, d) : null;
  if (sg) return `${say(`پیشنهاد: ${plain(sg.value)} تومان (از ${sg.n} محصول ${sg.basis})`)} <button class="link" data-usesug="${sg.value}">همین</button>`;
  return 'ریخته‌گری، کار تیم و کارگاه، همه با هم.';
}
// A setting the price still needs (level factor, material factor, metal price) can be filled right here,
// without leaving the product form. Saved to settings and shared with the other phone.
function inlineFix(d) {
  const r = price(d, ES()), out = [];
  for (const m of r.missing) {
    if (m.key.startsWith('factor:')) { const [, f, l] = m.key.split(':'); out.push(field(m.key, `ضریب «${levelOf(l).name}» برای ${FORMULAS[f].name}`, '×', null, 'برای همهٔ محصولات همین فرمول و سطح به کار می‌رود.', true)); }
    else if (m.key === 'markup') out.push(field('markup', 'ضریب متریال', '×', null, 'روی فلزی که خودتان می‌دهید و سنگ.', true));
    else if (m.key === 'cast') out.push(field('cast', 'ریخته‌گری هر گرم', 'تومان', null, 'برای همهٔ قطعه‌های ریختگی.'));
    else if (m.key === 'hourly') out.push(field('hourly', 'ارزش هر ساعت کار تیم', 'تومان', null, 'برای همهٔ کارهای دستی تیم به کار می‌رود.'));
    else if (m.key.startsWith('price:')) { const id = m.key.slice(6); out.push(field(m.key, `قیمت روز هر گرم ${matOf(id).name}`, 'تومان', null, S.market && S.market[id] ? `${marketLabel(id)} <button class="link" data-act="market:${id}">همین</button>` : '')); }
  }
  return out.length ? `<p class="lab2">برای کامل شدن قیمت این‌ها هم لازم است</p>${out.join('')}` : '';
}

function drawEditor() {
  const { d, step } = S.ed;
  const r = price(d, ES());
  const panel = $('#sheet .panel');
  let h = `<div class="ed-top"><button class="x back" data-back aria-label="برگشت">${svg('back')}</button>
    ${step < 4 ? `<div class="ed-price ${r.complete ? 'ok' : ''}"><span>قیمت فروش</span><b>${priceTag(r)}</b></div>` : ''}</div>`;
  if (step < 4) { const f = flowOf(S.ed), at = f.indexOf(step), ph = step !== 3 && d.photos[0] && urls.get(d.photos[0]);
    h += `<div class="dots">${f.map((_, i) => `<i class="${i === at ? 'on' : i < at ? 'done' : ''}"></i>`).join('')}</div>
      <div class="q-row">${ph ? `<img class="q-ph" src="${ph}" alt="">` : ''}<h2 class="q">${step === 3 && S.ed.flow ? 'اول عکس این محصول' : STEPS[step]}</h2></div>`; }
  if (step === 0) {
    h += chips('cat', CATEGORIES, d.cat, true);
    const cat = catOf(d.cat);
    if (cat) h += `<p class="lab2">کدام؟</p>${chips('sub', cat.subs.map(s => ({ id: s, name: s })), d.sub)}`;
  } else if (step === 1) {
    h += chips('level', LEVELS, d.level, true) + `<p class="help">هر سطح ضریب خودش را دارد؛ سطح بالاتر یعنی ارزش طراحی بیشتر.</p>`;
  } else if (step === 2) {
    const sup = supplierOf(ES(), d.material);
    h += `<p class="lab2">فلز</p>${chips('material', MATERIALS, d.material)}`;
    if (sup === 'self') h += field('weight', `وزن ${matOf(d.material).name}`, 'گرم', d.weight, 'فلزی که خودتان به کارگاه می‌دهید.', true);
    if (sup === 'workshop') h += `<p class="help">${matOf(d.material).name} را کارگاه می‌دهد؛ هزینه‌اش داخل فاکتور است.</p>`;
    h += field('invoice', 'هزینهٔ ساخت', 'تومان', d.invoice, invoiceHint(d));
    h += workHelper(d);
    h += `<div class="inline-fix">${inlineFix(d)}</div>`;
    h += field('stone', 'سنگ و قطعه‌ها', 'تومان', d.stone, 'سنگ، قلاب، الاستیک، زنجیر…؛ اگر ندارد خالی بگذارید.');
    if (formulaOf(d) === 'panel') h += `<div class="two">${field('w', 'عرض', 'سانتی‌متر', d.w, '', true)}${field('h', 'ارتفاع', 'سانتی‌متر', d.h, '', true)}</div>`;
  } else if (step === 3) {
    h += `<div class="photos">${d.photos.map((id, i) => `<div class="ph"><img src="${urls.get(id) || ''}" alt=""><button class="rm" data-rmphoto="${id}" aria-label="حذف عکس">×</button>${i ? `<button class="mk" data-mainphoto="${id}">اصلی کن</button>` : '<span class="mk on">اصلی</span>'}</div>`).join('')}
      <label class="addph"><input type="file" accept="image/*" multiple data-photo hidden>${svg('plus')}<small>عکس</small></label></div>
      <p class="help">${d.photos.length < 4 ? say(`${d.photos.length ? `${d.photos.length} عکس؛ ` : ''}برای سایت ۴ تا ۵ عکس بهتر است: نزدیک، روی بدن یا دیوار، کنار یک شیء برای حس اندازه، کارگاه. چند عکس را با هم انتخاب کنید.`) : 'عکس «اصلی» اول در سایت و ویترین دیده می‌شود.'}</p>
      <label class="field"><span class="lab">نام محصول</span><span class="inp"><input data-text="title" placeholder="مثلاً انگشتر موج" value="${esc(d.title)}"></span></label>
      <label class="field"><span class="lab">توضیح کوتاه برای فروش (اختیاری)</span><span class="inp"><textarea data-text="desc" rows="3" placeholder="دو خط برای اینستاگرام و سایت">${esc(d.desc || '')}</textarea></span></label>`;
  } else {
    h += summary(d, r);
  }
  if (step < 4) {
    const can = [d.cat, d.level, d.material, true][step], nx = nextStep(S.ed), pv = prevStep(S.ed);
    h += `<div class="ed-foot">${pv != null ? `<button class="btn ghost" data-step="${pv}">قبلی</button>` : ''}<button class="btn" data-step="${nx}" ${can ? '' : 'disabled'}>${nx === 4 ? 'مرور و ذخیره' : 'بعدی'}</button></div>`;
  }
  panel.innerHTML = h;
}

// «این قیمت از کجا آمد؟»: every input with its unit and source, then each step with full numbers, then the profit.
function priceStory(d, r) {
  if (!r.complete) return '';
  if (r.manualFinal && r.formulaFinal == null) return `<div class="ps"><p class="ps-t">قیمت دستی</p><div class="ps-r"><span>این قیمت را خودتان گذاشته‌اید<small>فرمول هنوز کامل نیست؛ با کامل شدنش، قیمت فرمول کنارش دیده می‌شود.</small></span></div></div>`;
  const st = ES(), n = v => `${iso(fmt(v))} تومان`, mt = matOf(d.material), lv = levelOf(d.level);
  const self = supplierOf(st, d.material) === 'self', g = st.prices[d.material];
  const metal = r.material - (d.stone || 0);
  const row = (k, v, note = '') => `<div class="ps-r"><span>${k}${note ? `<small>${note}</small>` : ''}</span><b>${v}</b></div>`;
  const step = (i, k, how, v) => `<div class="ps-s"><i>${faDigits(i)}</i><span>${k}<small>${how}</small></span><b>${n(v)}</b></div>`;
  let h = `<details class="explain story"><summary>این قیمت از کجا آمد؟<span class="ps-peek">${say(r.manualFinal ? 'قیمت دستی؛ فرمول کنارش' : `${plain(r.materialPart || 0)} متریال + ${plain(r.workPart)} کار و طراحی`)}</span></summary>`;
  // 1) what we know about the piece
  h += `<div class="ps"><p class="ps-t">مشخصات</p>
    ${row('محصول', esc([catOf(d.cat) && catOf(d.cat).name, d.sub].filter(Boolean).join('، ')))}
    ${row('سطح کار', lv ? lv.name : '—', lv ? esc(lv.hint) : '')}
    ${row('فلز', mt ? mt.name : '—', self ? 'خود سین‌ژین تأمین می‌کند' : supplierOf(st, d.material) === 'workshop' ? 'کارگاه تأمین می‌کند؛ داخل هزینهٔ ساخت' : '')}
    ${self && d.weight ? row('وزن', `${iso(fmtDec(d.weight))} گرم`) : ''}
    ${self && g ? row('قیمت روز هر گرم', n(g), st.pricesAt && st.pricesAt[d.material] ? `به‌روز شده ${new Intl.DateTimeFormat('fa-IR-u-ca-persian', { day: 'numeric', month: 'long' }).format(new Date(st.pricesAt[d.material]))}` : '') : ''}
    ${row('سنگ و قطعه‌ها', d.stone ? n(d.stone) : 'ندارد')}
    ${row('هزینهٔ ساخت', r.invoice != null ? n(r.invoice) : n(r.work), r.invoice != null ? 'ریخته‌گری، کار تیم و کارگاه با هم' : [r.casting ? `ریخته‌گری ${plain(r.casting)}` : '', r.labour ? `کار تیم ${plain(r.labour)}` : ''].filter(Boolean).join(' + '))}
  </div>`;
  // 2) the calculation, step by step
  let i = 0;
  h += `<div class="ps"><p class="ps-t">محاسبه</p>`;
  if (metal) h += step(++i, `هزینهٔ ${mt.name}`, say(`${fmtDec(d.weight)} گرم × ${fmt(g)} تومان`), metal);
  if (r.material) h += step(++i, 'سهم متریال', say(`(${mt && metal ? mt.name : ''}${metal && d.stone ? ' + ' : ''}${d.stone ? 'سنگ و قطعه‌ها' : ''}) × ضریب متریال ${fmtDec(r.markup)}`), r.materialPart);
  h += step(++i, 'سهم کار و طراحی', say(`هزینهٔ ساخت ${fmt(r.work)} × ضریب «${lv.name}» ${fmtDec(r.factor)}`), r.workPart);
  h += step(++i, 'جمع', say('سهم متریال + سهم کار و طراحی'), r.internal);
  const ff = r.manualFinal ? r.formulaFinal : r.final;
  if (r.step && ff !== Math.round(r.internal)) h += step(++i, 'گرد به بالا', say(`تا مضرب ${plain(r.step)}`), ff);
  if (r.manualFinal) {
    const diff = Math.round((r.final / ff - 1) * 100);
    h += `<div class="ps-total sub"><span>قیمت فرمول</span><b>${n(ff)}</b></div>`;
    h += `<div class="ps-total"><span>قیمت نهایی (دستی)<small>${say(diff ? `${Math.abs(diff)}٪ ${diff < 0 ? 'کمتر' : 'بیشتر'} از فرمول` : 'برابر فرمول')}</small></span><b>${n(r.final)}</b></div></div>`;
  } else h += `<div class="ps-total"><span>قیمت فروش</span><b>${n(r.final)}</b></div></div>`;
  // 3) what it earns
  const profit = r.final - r.cost;
  h += `<div class="ps"><p class="ps-t">سود این محصول</p>
    ${row('هزینهٔ واقعی', n(r.cost), 'فلز + سنگ و قطعه‌ها + هزینهٔ ساخت')}
    ${row('سود', n(profit), say(`${Math.round(profit / r.final * 100)}٪ از قیمت فروش؛ قیمت ${fmtDec(Math.round(r.final / r.cost * 10) / 10)} برابر هزینه`))}
  </div></details>`;
  return h;
}

// The product page: what it is and what it sells for first, one main action, everything else one tap away.
const edSnap = d => JSON.stringify({ ...d, _added: undefined });
// Buying options on the site (decision 33): collection, single earring, sizes. Only what Servin sets is shown there.
function optionsBox(d, r) {
  const cols = S.settings.collections || [];
  const pair = d.finalPrice || (r.complete ? r.final : null), sug = singleSuggest(pair);
  let h = `<div class="stitle">گزینه‌های خرید در سایت</div><div class="group">
    <label class="cell"><span class="c-main"><b>مجموعه</b><small>${esc((collectionOf(S.settings, d.collection) || collectionOf(S.settings, autoCollection(d)) || {}).desc || 'تب این قطعه در سایت')}</small></span>
      <select class="bare" data-pcoll dir="ltr"><option value="">${esc(((collectionOf(S.settings, autoCollection(d)) || {}).name || '').split('|')[0].trim() || '—')} (خودکار)</option>${cols.map(c => `<option value="${esc(c.id)}" ${d.collection === c.id ? 'selected' : ''}>${esc(c.name.split('|')[0].trim())}</option>`).join('')}</select></label>`;
  if (isEarring(d)) h += `<label class="cell"><span class="c-main"><b>قیمت لنگهٔ تک</b><small>${sug ? say(`پیشنهاد: ${plain(sug)} تومان (نصف جفت + ۱۰٪ برای کار جدا)`) : 'خالی = فقط جفت فروخته می‌شود'}</small></span>
      <input class="bare" data-num="single" inputmode="numeric" placeholder="—" value="${d.single ? fmt(d.single) : ''}"><em class="u">تومان</em></label>
    ${sug && d.single !== sug ? `<button class="cell sub" data-usesingle="${sug}"><span class="sec">${say(`همان پیشنهاد: ${plain(sug)} تومان`)}</span></button>` : ''}`;
  const sz = d.sizes || [];
  h += `<label class="cell col"><span class="c-main"><b>سایزها</b><small>با «،» جدا کنید؛ خالی = بدون انتخاب سایز</small></span>
      <input class="bare txt" data-sizes placeholder="مثلاً ۵۲، ۵۴، ۵۶" value="${esc(faDigits(sizesText(sz)))}"></label>
    ${sz.length ? `<div class="cell col"><span class="sec">آماده کدام است؟ بقیه «ساخته می‌شود» و زمان آماده‌سازی می‌گیرند.</span>
      <div class="chips wrap">${sz.map(s => `<button class="chip ${s.ready ? 'on' : ''}" data-sizeready="${esc(s.v)}" aria-pressed="${s.ready}"><span>${esc(faDigits(s.v))}، ${s.ready ? 'آماده' : 'ساخته می‌شود'}</span></button>`).join('')}</div></div>` : ''}
  </div>`;
  // Decision 40 (Servin): the product line — Signature or Regular (Ashna is a collection, decision 41); never changes the price. No size or clasp
  // fields: the photos (alone and worn) show the size, and the description says the rest.
  const line = lineOf(d.role), R = ROLES.find(x => x.id === line);
  h += `<div class="group">
    <label class="cell"><span class="c-main"><b>خط محصول</b><small>${R ? say(R.hint) : 'Signature یا Regular؛ به قیمت دست نمی‌زند'}</small></span>
      <select class="bare" data-pfield="role" dir="ltr"><option value="">—</option>${ROLES.map(x => `<option value="${x.id}" ${line === x.id ? 'selected' : ''}>${x.name}</option>`).join('')}</select></label>
  </div>`;
  return h;
}
// Decision 37: shipping, exchange, after-sale services and packaging. Drafts to start from; a part reaches the site
// only when switched on, so the site never promises something Servin does not do.
function policyBox() {
  const P = S.settings.policy || {};
  return `<div class="stitle">ارسال، تعویض و خدمات</div><div class="group enter">
    ${POLICY_PARTS.map(x => { const v = P[x.id] || {}, on = !!v.on;
      return `<div class="cell col pol"><button class="cell bare-cell" data-polon="${x.id}" role="switch" aria-checked="${on}"><span class="c-main"><b>${x.name}</b>
        <small>${on ? 'روی سایت است' : v.text != null ? 'فقط داخل اپ' : 'پیش‌نویس؛ اگر درست است روشن کنید'}</small></span><i class="sw ${on ? 'on' : ''}"></i></button>
        <textarea class="bare txt" data-poltext="${x.id}" rows="4" aria-label="متن ${x.name}">${esc(v.text != null ? v.text : x.draft)}</textarea></div>`; }).join('')}</div>
    <p class="foot">متن‌ها پیش‌نویس‌اند. هر بخش را فقط وقتی روشن کنید که واقعاً همین کار را می‌کنید؛ روشن‌ها در صفحهٔ هر قطعه در سایت دیده می‌شوند.</p>`;
}
// Settings: collections (name, short text, live or «به‌زودی») and the preparation time shown before payment.
function collectionsBox() {
  const cols = S.settings.collections || [], prep = S.settings.prep || DEFAULT_PREP;
  const used = id => S.products.filter(p => (p.collection && collectionOf(S.settings, p.collection) ? p.collection : autoCollection(p)) === id).length;
  return `<div class="stitle">مجموعه‌ها و زمان آماده‌سازی</div><div class="group enter">
    ${cols.map(c => `<div class="cell col coll">
      <span class="c-main"><input class="bare txt b" data-colname="${esc(c.id)}" value="${esc(c.name)}" aria-label="نام مجموعه"><small>${faDigits(used(c.id))} اثر</small></span>
      <textarea class="bare txt" data-coldesc="${esc(c.id)}" rows="2" placeholder="دو خط معرفی مجموعه">${esc(c.desc || '')}</textarea>
      ${isBaseCollection(c.id) ? '' : `<div class="seg"><button class="${c.status !== 'soon' ? 'on' : ''}" data-colstatus="${esc(c.id)}" data-val="live">منتشرشده</button><button class="${c.status === 'soon' ? 'on' : ''}" data-colstatus="${esc(c.id)}" data-val="soon">به‌زودی</button><button class="danger" data-coldel="${esc(c.id)}">حذف</button></div>`}</div>`).join('')}
    <button class="cell" data-colnew><span>مجموعهٔ تازه</span>${svg('plus')}</button>
    ${numCell('prep:min', 'آماده‌سازی، از', 'روز کاری', prep.min)}${numCell('prep:max', 'تا', 'روز کاری', prep.max)}</div>
    <p class="foot">سه مجموعهٔ اصلی ثابت‌اند و هر کدام یک تب سایت است. هر وقت چند طراحی یک جهان مشترک پیدا کردند، «مجموعهٔ تازه» بسازید. اثری که مجموعه ندارد خودکار در JEWELRY (جواهر) یا OBJECTS (بقیه) می‌آید. زمان آماده‌سازی پیش از پرداخت برای اثرهای سفارشی و سایزهای آماده‌نشده نشان داده می‌شود.</p>`;
}
// Paying on the site (decision 34): card-to-card. These details are shown to a customer only after they place an
// order; the site takes orders only while the switch is on and everything below is filled.
function payHint(k, v) {
  if (k === 'card') return !v ? 'شانزده رقم روی کارت' : cardOk(v) ? 'درست است' : '<span class="err">شماره کامل یا درست نیست</span>';
  if (k === 'sheba') return !v ? 'اختیاری؛ IR و ۲۴ رقم' : shebaOk(v) ? 'درست است' : '<span class="err">شبا کامل یا درست نیست</span>';
  return '';
}
function payBox() {
  const sh = S.settings.shop || {}, miss = payMissing(sh);
  const txt = (k, label, ph, ltr) => `<label class="cell col pay"><span class="c-main"><b>${label}</b><small data-payhint="${k}">${payHint(k, sh[k] || '')}</small></span>
    <input class="bare txt ${ltr ? 'ltr' : ''}" data-paytext="${k}" value="${esc(k === 'card' ? faDigits(cardText(sh[k] || '')) : sh[k] || '')}" placeholder="${ph}" ${ltr ? 'inputmode="numeric" dir="ltr"' : ''} autocomplete="off"></label>`;
  return `<div class="stitle">پرداخت کارت‌به‌کارت</div><div class="group enter">
    <button class="cell" data-payopen role="switch" aria-checked="${sh.open ? 'true' : 'false'}"><span class="c-main"><b>سفارش و پرداخت در سایت</b>
      <small>${sh.open ? 'باز است؛ مشتری سفارش می‌دهد و فیش می‌فرستد' : miss.length ? say('بسته؛ مانده: ' + miss.join('، ')) : 'بسته؛ برای باز کردن بزنید'}</small></span><i class="sw ${sh.open ? 'on' : ''}"></i></button>
    ${txt('card', 'شمارهٔ کارت', '۶۰۳۷-…', true)}${txt('sheba', 'شبا', 'IR…', true)}${txt('holder', 'نام صاحب حساب', 'همان نامی که بانک نشان می‌دهد')}${txt('bank', 'بانک', 'اختیاری')}
    ${numCell('ship:tehran', 'ارسال، تهران', 'تومان', sh.shipTehran)}${numCell('ship:other', 'ارسال، شهرهای دیگر', 'تومان', sh.shipOther)}${numCell('ship:free', 'ارسال رایگان از', 'تومان', sh.freeOver)}</div>
    <p class="foot">کارت و شبا فقط بعد از ثبت سفارش به همان مشتری نشان داده می‌شود. «ارسال رایگان از» اختیاری است: اگر جمع اثرها به این مبلغ برسد، ارسال صفر می‌شود. تا پرداخت تأیید نشود، چیزی در فروش ثبت نمی‌شود.</p>`;
}

// ---------- orders from the site's cart (decision 34) ----------
// The customer pays card-to-card and sends a receipt. Servin checks it: «پرداخت تأیید شد» opens the invoice (sale,
// customer and stock follow it as usual), then preparing, sent with a tracking code, delivered.
const orderLine = l => [l.title, l.kind === 'single' ? 'لنگهٔ تک' : '', l.size ? `سایز ${faDigits(l.size)}` : '', l.qty > 1 ? `${faDigits(l.qty)} عدد` : ''].filter(Boolean).join('، ');
function siteOrdersBox() {
  const L = S.requests.filter(isOrder).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  if (!L.length) return '';
  const open = L.filter(q => orderOpen(q, S.receipts)), done = L.filter(q => !orderOpen(q, S.receipts)).slice(0, 5);
  const cell = q => { const st = orderStatus(q, S.receipts), todo = orderTodo(q, S.receipts);
    return `<button class="cell" data-soview="${esc(q.id)}"><span class="c-main"><b>${esc(q.name)}، ${say(plain(q.total))} تومان</b>
      <small>${say(`سفارش ${q.code}، ${reqWhen(q)}`)}${q.gift ? '، هدیه' : ''}</small></span><span class="st st-${todo ? 'request' : st === 'delivered' ? 'paid' : 'done'}">${ORDER_STATUS[st]}</span></button>`; };
  let h = '';
  if (open.length) h += `<div class="stitle">سفارش‌های سایت</div><div class="group enter">${open.map(cell).join('')}</div>`;
  if (done.length) h += `<details class="explain more"><summary>سفارش‌های تمام‌شدهٔ سایت</summary><div class="group">${done.map(cell).join('')}</div></details>`;
  return h;
}
function openSiteOrder(q) {
  if (!q) return;
  S.req = q.id; S.ord = null; S.cust = null; S.inv = null;
  const st = orderStatus(q, S.receipts), R = receiptsOf(q, S.receipts), a = q.address || {};
  const wa = q.phone ? q.phone.replace(/^0/, '98').replace(/^\+/, '') : '';
  const T = q.stageAt || {};
  const steps = [['await', 'ثبت شد', q.createdAt], ['review', 'فیش رسید', R.length ? R[R.length - 1].at : null], ['paid', 'پرداخت تأیید شد', T.paid], ['making', 'آماده‌سازی', T.making], ['shipped', 'ارسال شد', T.shipped], ['delivered', 'تحویل شد', T.delivered]];
  const reached = k => !!steps.find(x => x[0] === k)[2];
  const rc = r => `<div class="cell col rcpt"><span class="c-main"><b>${iso(fmt(r.amount))} تومان</b><small>${say(`پیگیری ${r.ref}، ${timeFa(new Date(r.at).getTime())}`)}</small></span>
      <span class="${receiptMatch(r, q) ? 'ok' : 'err'}">${receiptMatch(r, q) ? 'با جمع سفارش یکی است' : `با جمع سفارش (${iso(fmt(q.total))}) نمی‌خواند`}</span>
      ${r.image ? `<img class="rcpt-img" src="${r.image}" alt="عکس فیش">` : ''}</div>`;
  const main = st === 'review' || st === 'await' || st === 'rejected' ? ['paid', 'پرداخت تأیید شد'] : st === 'paid' ? ['making', 'آماده‌سازی شروع شد'] : st === 'making' ? ['shipped', 'ارسال شد'] : st === 'shipped' ? ['delivered', 'تحویل شد'] : null;
  openSheet(`<div class="ed-top"><button class="x back" data-back aria-label="برگشت">${svg('back')}</button><span class="sec">${say(`سفارش ${q.code}، ${reqWhen(q)}`)}</span></div>
    <h2 class="q">${ORDER_STATUS[st]}</h2>
    <div class="steps-line">${steps.filter(x => x[0] !== 'review' || R.length).map(([k, n]) => `<span class="${reached(k) ? 'on' : ''}">${n}</span>`).join('')}</div>
    <div class="group">${(q.items || []).map(l => { const p = S.products.find(x => x.id === l.productId), ph = p && p.photos && p.photos[0] && urls.get(p.photos[0]);
      return `<div class="cell">${ph ? `<img class="rq-ph" src="${ph}" alt="">` : ''}<span class="c-main"><b>${esc(orderLine(l))}</b>${l.made ? '<small>ساخته یا آماده می‌شود</small>' : ''}</span><b>${iso(fmt(l.price * (l.qty || 1)))}</b></div>`; }).join('')}
      <div class="cell"><span>ارسال، ${q.region === 'tehran' ? 'تهران' : 'شهرهای دیگر'}</span><b>${q.shipping ? iso(fmt(q.shipping)) : 'رایگان'}</b></div>
      <div class="cell"><span>جمع</span><b>${iso(fmt(q.total))} تومان</b></div></div>
    <div class="stitle">فیش‌ها</div><div class="group">${R.length ? R.map(rc).join('') : '<div class="cell"><span class="sec">هنوز فیشی نرسیده؛ مشتری کارت شما را بعد از ثبت سفارش دیده است.</span></div>'}</div>
    ${q.rejectedAt && st === 'rejected' ? `<p class="foot">فیش قبلی را تأیید نکردید؛ مشتری می‌تواند فیش تازه بفرستد.</p>` : ''}
    <div class="stitle">گیرنده</div><div class="group"><div class="cell"><span>نام</span><b>${esc(a.recipient || q.name)}</b></div>
      <div class="cell"><span>تلفن</span><b class="ltr">${faDigits(a.phone || q.phone || '')}</b></div>
      <div class="cell col"><span class="c-main"><b>${esc(a.city || '')}، ${esc(a.address || '')}</b><small>${say(`کد پستی ${a.postal || ''}`)}</small></span></div>
      ${q.note ? `<div class="cell col"><p class="rq-msg">${esc(q.note)}</p></div>` : ''}</div>
    <div class="chips quick">${q.phone ? `<a class="chip" href="tel:${esc(q.phone)}">تماس</a><a class="chip" href="https://wa.me/${esc(wa)}" target="_blank" rel="noopener">واتس‌اپ</a>` : ''}<button class="chip" data-so="copyaddr">کپی نشانی</button></div>
    ${st === 'making' ? `<div class="group"><label class="cell"><span>کد رهگیری پست</span><input class="bare ltr" data-sotrack="1" value="${esc(S.soTrack ?? q.tracking ?? '')}" placeholder="اختیاری" dir="ltr"></label></div>` : q.tracking ? `<div class="group"><div class="cell"><span>کد رهگیری</span><b class="ltr">${esc(q.tracking)}</b></div></div>` : ''}
    ${S.reqMore ? `<div class="group more-menu">${st === 'review' ? '<button class="cell danger" data-so="reject"><span>فیش تأیید نشد</span></button>' : ''}${!siteCancelError(q, R, S.invoices) ? '<button class="cell danger" data-so="cancel"><span>لغو سفارش بدون پرداخت</span></button>' : !['delivered', 'cancelled'].includes(st) ? '<p class="foot">لغو این سفارش نیاز به بررسی پرداخت و تسویه دارد.</p>' : ''}<button class="cell" data-rstatus="archived"><span>بایگانی</span></button></div>` : ''}
    <p class="foot">${st === 'review' ? 'مبلغ و شمارهٔ پیگیری را با پیامک یا اپ بانک مقایسه کنید. «پرداخت تأیید شد» فاکتور را با همین اثرها باز می‌کند؛ با ذخیرهٔ آن فروش ثبت می‌شود.' : st === 'await' ? 'مشتری هنوز فیش نفرستاده. اگر پول را جای دیگری گرفتید، همان «پرداخت تأیید شد» را بزنید.' : 'مشتری همین وضعیت را در حساب خودش در سایت می‌بیند.'}</p>
    <div class="ed-foot"><button class="btn ghost more" data-rmore>${S.reqMore ? 'بستن' : 'بیشتر'}</button>${main ? `<button class="btn" data-so="${main[0]}">${main[1]}</button>` : ''}</div>`);
}
async function siteOrderAct(act) {
  const q = S.requests.find(x => x.id === S.req); if (!q) return;
  if (act === 'copyaddr') { const a = q.address || {}; try { await navigator.clipboard.writeText(`${a.recipient}\n${a.phone}\n${a.city}، ${a.address}\nکد پستی ${a.postal}`); island('نشانی کپی شد'); } catch { island('کپی نشد'); } return; }
  if (act === 'paid') {
    // The invoice editor opens with the order's pieces, prices and shipping; Servin checks and saves.
    if (q.invoiceId || (q.stage ?? 'await') !== 'await') return island('وضعیت سفارش تغییر کرده؛ دوباره باز کنید');
    if ((q.items || []).some(l => !S.products.some(p => p.id === l.productId))) return island('ابتدا همگام‌سازی محصول‌های سفارش را کامل کنید');
    openInvoice(null, null, { id: null, name: q.name, phone: q.phone || '' }); S.inv.fromReq = q.id;
    const d = S.inv.d;
    d.id = 'site-' + q.id; d.siteOrderId = q.id;
    d.items = (q.items || []).map(l => { const p = S.products.find(x => x.id === l.productId); const base = p ? itemOf(p) : { productId: null, title: l.title, detail: '', price: l.price, listPrice: l.price };
      return { ...base, price: l.price, listPrice: l.price, qty: l.qty || 1, title: orderLine({ ...l, qty: 1 }), detail: base.detail }; });
    d.shipping = q.shipping || null; d.paid = q.total; d.note = `سفارش ${q.code} از سایت`;
    return drawInvoice();
  }
  if (act === 'cancel') {
    try {
      const updated = await cancelUnpaidSiteOrder(q.id);
      await load(); S.reqMore = false; openSiteOrder(updated); render();
      logEvent(`سفارش سایت ${faDigits(q.code)} بدون پرداخت لغو شد`);
      island('سفارش بدون پرداخت لغو شد');
    } catch (e) {
      await load(); const latest = S.requests.find(x => x.id === q.id);
      if (latest) openSiteOrder(latest);
      island(e.code === 'site-cancel-receipt' ? 'ابتدا فیش و پرداخت را بررسی کنید' : 'وضعیت سفارش تغییر کرده؛ لغو ساده ممکن نیست');
    }
    return;
  }
  const now = new Date().toISOString(), undo = await snap({ requests: [q.id] });
  if (act === 'reject') { Object.assign(q, { rejectedAt: now, rejectNote: 'فیش با سفارش نمی‌خواند؛ لطفاً فیش درست را بفرستید یا پیام بدهید.' }); }
  else if (['making', 'shipped', 'delivered'].includes(act)) {
    q.stage = act; q.stageAt = { ...(q.stageAt || {}), [act]: now };
    if (act === 'shipped' && S.soTrack != null) q.tracking = S.soTrack.trim() || null;
  } else return;
  S.soTrack = null;
  await putRequest(q);
  logEvent(`سفارش سایت ${faDigits(q.code)} از ${q.name}: ${act === 'reject' ? 'فیش تأیید نشد' : ORDER_STATUS[q.stage]}`);
  S.reqMore = false; openSiteOrder(q); render();
  offerUndo(act === 'reject' ? 'به مشتری گفته می‌شود فیش را دوباره بفرستد' : ORDER_STATUS[q.stage], async () => { await undo(); await load(); render(); const x = S.requests.find(y => y.id === q.id); if (x && S.req === q.id) openSiteOrder(x); });
}

function summary(d, r) {
  const cat = catOf(d.cat), lv = levelOf(d.level), mt = matOf(d.material);
  const ph = d.photos[0] && urls.get(d.photos[0]);
  const self = supplierOf(ES(), d.material) === 'self';
  const rows = [
    [0, 'محصول', [cat && cat.name, d.sub].filter(Boolean).join('، ') || '—'],
    [1, 'سطح کار', lv ? lv.name : '—'],
    [2, 'هزینه‌ها', [mt && mt.name, self && d.weight != null ? `${d.weight} گرم` : '', d.invoice != null ? `هزینهٔ ساخت ${plain(d.invoice)}` : 'هزینهٔ ساخت وارد نشده'].filter(Boolean).join('، ')],
    [3, 'نام و عکس', `${d.title || 'بدون نام'}، ${d.photos.length} عکس`],
  ];
  // Status at a glance: ready pieces, the site, a hand-set price, the margin.
  const chips = [];
  if (!S.ed.order) chips.push(d._ready > 0 ? `${faDigits(d._ready)} عدد آماده` : 'تمام شد');
  if (!S.ed.order && d.onSite) chips.push('روی سایت');
  if (r.manualFinal) chips.push('قیمت دستی');
  if (r.complete && r.cost) chips.push(`سود ${faDigits(Math.round((r.final - r.cost) / r.final * 100))}٪`);
  let h = `<div class="p-hero">${ph ? `<img src="${ph}" alt="">` : ''}<div class="p-id">
    <h2>${esc(d.title || d.sub || (S.ed.order ? 'سفارش' : 'محصول تازه'))}</h2>
    <small>${esc([cat && cat.name, d.sub, mt && d.material !== 'none' ? mt.name : '', self && d.weight ? `${faDigits(d.weight)} گرم` : ''].filter(Boolean).join('، '))}</small>
    <div class="big">${r.complete ? `${iso(fmt(r.final))} <small>تومان</small>` : '<span class="none">هنوز کامل نیست</span>'}</div>
    ${chips.length ? `<div class="p-chips">${chips.map(c => `<span>${c}</span>`).join('')}</div>` : ''}</div></div>`;
  if (r.missing.length) h += `<div class="group"><div class="cell col miss"><b>برای قیمت کامل:</b>${r.missing.map(m => `<span>${say(m.text)}</span>`).join('')}</div></div>`;
  h += priceStory(d, r);
  if (!S.ed.order) {
    const miss = d.onSite ? siteMissing(d, S.settings) : [];
    h += `<div class="stitle">فروش</div><div class="group">
      <div class="cell"><span class="c-main"><b>آماده برای فروش</b><small>فاکتور تسویه یکی کم می‌کند، بیعانه یکی رزرو</small></span>
        <span class="qty"><button class="pill" data-qty="-1" aria-label="یکی کمتر">−</button><b>${faDigits(d._ready)}</b><button class="pill" data-qty="1" aria-label="یکی بیشتر">+</button></span></div>
      <button class="cell" data-onsite role="switch" aria-checked="${d.onSite ? 'true' : 'false'}"><span class="c-main"><b>روی سایت نشان بده</b>
        <small>${miss.length ? say(`برای سایت کم دارد: ${miss.join('، ')}`) : d.onSite ? 'فقط نام، عکس، توضیح و قیمت؛ هزینه‌ها هرگز' : 'فعلاً فقط داخل اپ'}</small></span><i class="sw ${d.onSite ? 'on' : ''}"></i></button></div>`;
    h += optionsBox(d, r);
  }
  const formula = r.manualFinal ? r.formulaFinal : r.final;
  h += `<div class="stitle">ویرایش</div><div class="group">${rows.map(([s, k, v]) => `<button class="cell" data-step="${s}"><span>${k}</span><span class="sec val">${say(v)}</span>${svg('chev')}</button>`).join('')}
    <label class="cell"><span class="c-main"><span>قیمت نهایی دستی</span><small>اختیاری؛ جای قیمت فرمول</small></span><input class="bare" data-num="finalPrice" inputmode="numeric" placeholder="${formula ? fmt(formula) : 'مثل فرمول'}" value="${d.finalPrice ? fmt(d.finalPrice) : ''}"><em class="u">تومان</em></label>
    ${d.finalPrice ? `<button class="cell" data-clearfinal><span class="sec">برگشت به قیمت فرمول${formula ? say(` (${plain(formula)} تومان)`) : ''}</span></button>` : ''}</div>`;
  if (S.ed.more && S.ed.edit && !S.ed.order) h += `<div class="group more-menu"><button class="cell" data-cert><span>شناسنامهٔ قطعه</span><small class="sec">کارت داخل بسته، برای چاپ یا ارسال</small></button><button class="cell" data-dup><span>محصول مشابه</span><small class="sec">همین مشخصات، محصول تازه</small></button><button class="cell danger" data-del><span>حذف این محصول</span></button></div>`;
  return h + `<div class="ed-foot">${footFor(d, r)}</div>`;
}
// One main button: «ذخیره» when something changed, otherwise «فاکتور فروش»; the rest under «بیشتر».
function footFor(d, r) {
  if (S.ed.order) return `<button class="btn" data-save>${S.ed.then === 'ready' ? 'ثبت وزن واقعی' : 'ذخیره در سفارش'}</button>`;
  if (!S.ed.edit) return `<button class="btn" data-save>ذخیره در ویترین</button>`;
  const dirty = edSnap(d) !== S.ed.orig, sell = !dirty && d._ready > 0 && r.complete;
  return `<button class="btn ghost more" data-more aria-expanded="${S.ed.more ? 'true' : 'false'}" aria-label="بیشتر">${S.ed.more ? 'بستن' : 'بیشتر'}</button>`
    + (sell ? `<button class="btn" data-sell="${d.id}">فاکتور فروش</button>` : `<button class="btn" data-save>ذخیره</button>`);
}
function refreshFoot() {
  if (!S.ed || S.ed.step !== 4) return;
  const f = $('#sheet .ed-foot'); if (f) f.innerHTML = footFor(S.ed.d, price(S.ed.d, ES()));
}

// ---------- drift: approve today's prices ----------
// Decision 37: everything left before the site is ready, for Servin and Farbod. Each step says who does it and goes
// straight to the place; the steps the app cannot see are ticked by hand and shared between the two phones.
const LAUNCH_ACT = { policy: 'settings:policy', pay: 'settings:pay' };
async function openLaunch() {
  const LS = launchSteps(S.settings, S.products), n = LS.filter(s => s.done).length;
  if (!S.siteText) { try { const r = await fetch('site/data/site.json', { cache: 'no-cache' }); S.siteText = r.ok ? await r.json() : {}; } catch { S.siteText = {}; } }
  const proc = ((S.siteText.brand || {}).process || []).map(x => `<li><b>${esc(x.title)}</b>: ${esc(x.text)}</li>`).join('');
  const extra = {
    photos: '',
process: proc ? `<details class="explain"><summary>متن فعلی</summary><ol class="lnote">${proc}</ol><p>اگر با کار واقعی نمی‌خواند، درستش را برای فربد بفرستید.</p></details>` : '',
    test: '<p class="lsub">از سایت یک قطعهٔ ارزان سفارش دهید، کارت‌به‌کارت کنید و فیش بفرستید؛ بعد در اپ «پرداخت تأیید شد» را بزنید.</p>',
    iran: '<p class="lsub">بدون فیلترشکن، با خط ایرانسل و همراه اول، صفحهٔ اصلی، یک قطعه و سبد را باز کنید.</p>',
  };
  openSheet(`<div class="ed-top"><button class="x back" data-back aria-label="برگشت">${svg('back')}</button><span class="sec">${say(`${n} از ${LS.length} انجام شده`)}</span></div>
    <h2 class="q">آماده‌سازی سایت</h2>
    <div class="group launch">${LS.map(s => `<div class="cell col lstep ${s.done ? 'done' : ''}">
      <div class="lrow"><i class="lcheck" aria-hidden="true">${s.done ? '✓' : ''}</i><span class="c-main"><b>${s.text}</b>
        <small>${say(s.who + (s.left && !s.done ? `؛ ${s.left} ${s.unit} مانده` : ''))}</small></span>
        ${s.manual ? `<button class="pill" data-lmark="${s.id}" aria-pressed="${s.done}">${s.done ? 'برگردان' : 'انجام شد'}</button>`
          : !s.done ? `<button class="pill" data-act="${LAUNCH_ACT[s.id] || s.act}">برو</button>` : ''}</div>
      ${!s.done && extra[s.id] ? extra[s.id] : ''}</div>`).join('')}</div>
    <p class="foot">قدم‌هایی که اپ می‌بیند خودشان تیک می‌خورند؛ بقیه را هر کدام از شما که انجام داد تیک بزند تا روی گوشی دیگر هم دیده شود.</p>`);
}
// Decision 37: the brand photos Claude asked for, slot by slot. Servin adds them here; the next site build puts
// them on the site (like product photos). Each slot says what to photograph and how many.
function openBrandPhotos() {
  const BP = S.settings.brandPhotos || {};
  const total = BRAND_SLOTS.reduce((a, s) => a + Math.min((BP[s.id] || []).length, s.count), 0), all = BRAND_SLOTS.reduce((a, s) => a + s.count, 0);
  openSheet(`<div class="ed-top"><button class="x back" data-back aria-label="برگشت">${svg('back')}</button><span class="sec">${say(`${total} از ${all} عکس`)}</span></div>
    <h2 class="q">عکس‌های برند برای سایت</h2>
    <p class="help">${BRAND_TIPS}</p>
    ${BRAND_SLOTS.map(s => { const ids = BP[s.id] || [], full = ids.length >= s.count;
      return `<div class="stitle">${s.name}</div><div class="group bslot"><div class="cell col">
        <span class="c-main"><b>${say(`${ids.length} از ${s.count}`)}${full ? ' ✓' : ''}</b><small>${s.shape}</small></span>
        <p class="bhint">${s.hint}</p>
        <div class="photos">${ids.map((id, i) => `<div class="ph"><img src="${urls.get(id) || ''}" alt=""><button class="rm" data-brm="${s.id}|${id}" aria-label="حذف عکس">×</button>${s.count > 1 ? `<span class="mk on">${faDigits(i + 1)}</span>` : ''}</div>`).join('')}
          ${full ? '' : `<label class="addph"><input type="file" accept="image/*" ${s.count - ids.length > 1 ? 'multiple' : ''} data-bphoto="${s.id}" hidden>${svg('plus')}<small>عکس</small></label>`}</div></div></div>`; }).join('')}
    <p class="foot">عکس‌ها به ترتیب همان شماره‌ها روی سایت می‌آیند؛ برای عوض کردن ترتیب، یکی را حذف و دوباره اضافه کنید. حداکثر چند ساعت بعد روی سایت دیده می‌شوند.</p>`);
}
function marketLabel(id) {
  const state = marketFreshness(S.market, id);
  const warning = { stale: '؛ نرخ قدیمی است', unknown: '؛ زمان نرخ نامطمئن است', fresh: '' }[state];
  return say(`بازار: ${plain(S.market[id].p)} تومان هر گرم${warning}`);
}
function openMarketPreview(id) {
  const quote = S.market?.[id];
  if (!quote) return;
  S.marketPreview = quote;
  const rows = materialRateImpact(S.products, S.settings, id, quote.p);
  const changed = rows.filter(({ previous, next }) => previous.final !== next.final || previous.cost !== next.cost);
  const amount = n => n == null ? '—' : `${iso(fmt(n))} تومان`;
  openSheet(`<div class="ed-top"><button class="x back" data-back aria-label="برگشت">${svg('back')}</button></div>
    <h2 class="q">اثر نرخ ${matOf(id).name} بر قیمت‌ها</h2>
    <p class="foot">${marketLabel(id)}. منبع: ${esc(S.market.source)}. زمان نرخ: ${quote.quotedAt ? say(quote.quotedAt) : 'نامشخص'}.</p>
    <p class="foot">نرخ ذخیره‌شده: ${amount(S.settings.prices[id])} برای هر گرم. پذیرش نرخ، قیمت تأییدشدهٔ محصولات را عوض نمی‌کند.</p>
    <div class="group">${changed.map(({ p, approved, previous, next }) => `<div class="cell"><span class="c-main">
      <b>${esc(p.title || p.sub || 'بی‌نام')}</b><small>تأییدشده: ${amount(approved)}</small>
      <small>${next.manualFinal ? 'قیمت دستی ثابت' : 'پیشنهاد فرمول'}: ${amount(previous.final)} ← ${amount(next.final)}</small>
      <small>هزینهٔ ساخت و مواد: ${amount(previous.cost)} ← ${amount(next.cost)}</small>
    </span></div>`).join('')}</div>
    ${changed.length ? '' : '<p class="foot">قیمت قابل محاسبه‌ای تغییر نمی‌کند. قیمت‌های دستی ثابت‌اند.</p>'}
    <div class="ed-foot"><button class="btn ghost" data-close>بعداً</button><button class="btn" data-act="market-accept:${id}">پذیرش نرخ</button></div>`);
}
function openDrift() {
  const list = drifted(S.products, S.settings);
  if (!list.length) return;
  openSheet(`<div class="ed-top"><button class="x back" data-back aria-label="برگشت">${svg('back')}</button></div><h2 class="q">قیمت‌های تازه</h2>
    <div class="group">${list.map(x => {
      const pct = x.from ? Math.round((x.to - x.from) / x.from * 100) : null;
      return `<div class="cell"><span>${esc(x.p.title || x.p.sub || 'بی‌نام')}</span><span class="dv">${x.from != null ? `<s>${short(x.from)}</s>` : ''}<b>${short(x.to)}</b>${pct != null ? `<small class="${pct >= 0 ? 'up' : 'down'}">${iso(faDigits((pct > 0 ? '+' : '') + pct) + '٪')}</small>` : ''}</span></div>`;
    }).join('')}</div><p class="foot">درصد = (قیمت تازه − قیمت قبلی) ÷ قیمت قبلی.</p>
    <div class="ed-foot"><button class="btn ghost" data-close>بعداً</button><button class="btn" data-approve>تأیید همه</button></div>`);
}

// ---------- photos ----------
async function compress(file, max = 1400) {
  const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = URL.createObjectURL(file); });
  const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
  const c = document.createElement('canvas');
  c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  URL.revokeObjectURL(img.src);
  return new Promise(res => c.toBlob(res, 'image/jpeg', 0.82));
}

// ---------- save ----------
async function save() {
  if (S.ed.order) return saveSpec();
  const d = S.ed.d, r = price(d, S.settings), now = Date.now();
  const prev = S.ed.edit ? S.products.find(x => x.id === d.id) : null;
  const { _added, _ready, ...clean } = d;
  const undo = await snap({ products: d.id ? [d.id] : [], photos: prev ? (prev.photos || []).filter(id => !d.photos.includes(id)) : [] });
  const p = Object.assign(clean, { id: d.id || uid(), createdAt: d.createdAt || now, updatedAt: now, approved: r.complete ? { price: r.final, at: now } : null });
  // Ready count changed by hand (or a new product): it becomes the new starting point; open invoices still hold theirs.
  const was = prev ? unitsFor(prev) : null;
  if (!was || _ready !== was.left) { p.stock = _ready + (was ? was.held - was.manual : 0); p.stockAt = now; }
  if (prev) for (const id of prev.photos || []) if (!p.photos.includes(id)) { await db.del('photos', id); urls.delete(id); }
  await db.put('products', p);
  const i = S.products.findIndex(x => x.id === p.id);
  if (i >= 0) S.products[i] = p; else S.products.unshift(p);
  refreshUnits();
  S.ed.d._added = [];
  await closeEditor();
  const nm = p.title || p.sub || 'بی‌نام';
  if (!prev) logEvent(`محصول «${nm}» را ثبت کرد${r.complete ? `، ${plain(r.final)} تومان` : '؛ قیمت هنوز کامل نیست'}`);
  else {
    const ch = [];
    if ((prev.approved && prev.approved.price) !== (p.approved && p.approved.price)) ch.push(p.approved ? `قیمت ${plain(p.approved.price)} تومان` : 'قیمت ناقص');
    if (was && _ready !== was.left) ch.push(`آماده ${faDigits(_ready)} عدد`);
    if (prev.invoice !== p.invoice && p.invoice != null) ch.push(`فاکتور کارگاه ${plain(p.invoice)}`);
    if (!!prev.onSite !== !!p.onSite) ch.push(p.onSite ? 'روی سایت' : 'از سایت برداشته شد');
    logEvent(`محصول «${nm}» را ویرایش کرد${ch.length ? '؛ ' + ch.join('، ') : ''}`);
  }
  // A new product's undo removes it again.
  const undoNew = async () => { await db.del('products', p.id); await load(); render(); };
  offerUndo(r.complete ? `ذخیره شد، ${plain(r.final)} تومان` : 'ذخیره شد؛ قیمت هنوز کامل نیست', prev ? undo : undoNew);
}

// ---------- backup ----------
async function exportAll() {
  const snap = await snapshotLocalBackup();
  const dataURL = blob => new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(reader.error);reader.readAsDataURL(blob);});
  const photos = await Promise.all(snap.records.photos.map(async ph=>({id:ph.id,data:await dataURL(ph.blob)})));
  const logo = snap.logo ? await dataURL(snap.logo) : null;
  const blob = new Blob([JSON.stringify({ app: 'seenzhin', v: 2, at: Date.now(), ...snap.records, settings: snap.settings || defaultSettings(), photos, logo })], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = `seenzhin-backup-${new Date().toISOString().slice(0, 10)}.json`; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
// The public catalog for the website, as one file (photos inside). Format: docs/SITE-CONTRACT.md.
async function exportCatalog() {
  const items = siteCatalog(S.products, S.settings, unitsFor), photoData = {};
  for (const id of [...items.flatMap(it => it.photos), ...Object.values(siteBrand(S.settings)).flat()]) {
    const ph = await db.getOne('photos', id);
    if (ph && ph.blob) photoData[id] = await new Promise(r => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(ph.blob); });
  }
  const file = new File([JSON.stringify(catalogFile(items, photoData, new Date(), S.settings))], `seenzhin-catalog-${new Date().toISOString().slice(0, 10)}.json`, { type: 'application/json' });
  logEvent(`خروجی کاتالوگ سایت گرفت؛ ${items.length} محصول`);
  if (navigator.canShare && navigator.canShare({ files: [file] })) { try { await navigator.share({ files: [file] }); return; } catch { /* cancelled */ } }
  const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = file.name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
async function importAll(file) {
  try {
    const { records, settings, logo } = await prepareBackup(JSON.parse(await file.text()));
    if (!confirm('داده‌های این دستگاه با فایل پشتیبان جایگزین شود؟')) return;
    await restoreLocalBackup(records, settings, logo);
    location.reload();
  } catch (error) {
    island(error.code === 'restore-sync-active' ? 'برای بازیابی، از مرورگر جداگانه و بدون حساب همگام‌سازی استفاده کنید' : 'بازیابی انجام نشد؛ داده‌های قبلی حفظ شدند');
  }
}

// ---------- events ----------
async function doAct(a) {
  if (a === 'new') return openEditor(null);
  if (a === 'settings') return goTab('settings');
  if (a === 'drift') return openDrift();
  if (a === 'launch') return openLaunch();
  if (a === 'brand') return openBrandPhotos();
  if (a === 'home') { closeSheet(); S.filter = 'site'; return goTab('home'); }
  if (a.startsWith('settings:')) { closeSheet(); goTab('settings'); const sel = { policy: '[data-polon]', pay: '[data-payopen]' }[a.slice(9)];
    const el = sel && $(sel); if (el) el.scrollIntoView({ block: 'center', behavior: REDUCED() ? 'auto' : 'smooth' }); return; }
  if (a === 'requests') { S.sv = 'ord'; return goTab('sales'); }
  if (a.startsWith('order:')) { const o = S.orders.find(x => x.id === a.slice(6)); return o && openOrder(o); }
  if (a.startsWith('edit:')) return openEditor(S.products.find(p => p.id === a.slice(5)));
  if (a.startsWith('market-preview:') || (a.startsWith('market:') && !S.ed)) return openMarketPreview(a.split(':')[1]);
  if (a.startsWith('market:') || a.startsWith('market-accept:')) {
    const m = a.split(':')[1];
    if (!S.market || !S.market[m]) return;
    if (a.startsWith('market-accept:') && S.market[m] !== S.marketPreview) return openMarketPreview(m);
    const undo = await snap({ settings: true });
    if (a.startsWith('market-accept:')) closeSheet();
    (S.settings.priceSources ||= {})[m] = { source: S.market.source, publishedAt: S.market[m].publishedAt, quotedAt: S.market[m].quotedAt };
    S.settings.prices[m] = S.market[m].p; S.settings.pricesAt[m] = Date.now();
    await saveSettings(); render(); if (S.ed) drawEditor();
    logEvent(`قیمت ${m === 'silver' ? 'نقره' : 'طلا'} را از بازار گذاشت: ${plain(S.settings.prices[m])} تومان`);
    const n = drifted(S.products, S.settings).length;
    offerUndo(n ? `قیمت به‌روز شد؛ ${n} محصول قیمت تازه دارد` : 'قیمت به‌روز شد', undo);
  }
}

function bind() {
  document.addEventListener('click', async e => {
    const t = e.target.closest('button, [data-close]');
    if (!t || t.disabled) return;
    const ds = t.dataset;
    if (ds.tab) return goTab(ds.tab);
    if ('back' in ds) return goBack();
    if ('refresh' in ds) return refresh(t);
    if ('undo' in ds) { const f = S.undo; S.undo = null; $('#undo').classList.remove('show'); if (f) { await f(); island('برگردانده شد'); } return; }
    if ('close' in ds) { if (S.inv?.saving) return; S.inv = null; S.preview = null; if (S.ed && S.ed.order) S.ed = null; S.ord = null; S.cust = null; S.exp = null; S.req = null; return S.ed ? closeEditor() : (closeSheet(), render()); }
    if ('new' in ds) return openEditor(null);
    if (ds.brm) {
      const [slot, id] = ds.brm.split('|'), BP = S.settings.brandPhotos || {};
      if (!BP[slot] || !confirm('این عکس از سایت برداشته شود؟')) return;
      BP[slot] = BP[slot].filter(x => x !== id); await saveSettings(); await db.del('photos', id); urls.delete(id);
      logEvent(`یک عکس از «${(BRAND_SLOTS.find(s => s.id === slot) || {}).name}» برداشت`); return openBrandPhotos();
    }
    if (ds.lmark) { const L = S.settings.launch ||= {}; L[ds.lmark] = !L[ds.lmark]; await saveSettings();
      const s = launchSteps(S.settings, S.products).find(x => x.id === ds.lmark); logEvent(`آماده‌سازی سایت: «${s.text}» ${L[ds.lmark] ? 'انجام شد' : 'برگردانده شد'}`); return openLaunch(); }
    if (ds.act) return doAct(ds.act);
    if (ds.filter) { S.filter = ds.filter; return render(); }
    if ('todomore' in ds) { S.todoOpen = !S.todoOpen; return render(); }
    if (ds.edit) return openEditor(S.products.find(p => p.id === ds.edit));
    if ('approve' in ds) {
      const list = drifted(S.products, S.settings), now = Date.now();
      const undo = await snap({ products: list.map(x => x.p.id) });
      for (const x of list) x.p.approved = { price: x.to, at: now };
      await db.putMany('products', list.map(x => x.p));
      closeSheet(); render(); logEvent(`${list.length} قیمت تازه را تأیید کرد`); return offerUndo(`${list.length} قیمت تأیید شد`, undo);
    }
    if (ds.sup) { const undo = await snap({ settings: true }); S.settings.suppliers[ds.sup] = ds.val; await saveSettings(); render(); return offerUndo('ذخیره شد', undo); }
    if (ds.round != null) { const undo = await snap({ settings: true }); S.settings.rounding = Number(ds.round); await saveSettings(); render(); return offerUndo('ذخیره شد', undo); }
    if ('export' in ds) { try { await exportAll(); } catch { island('فایل پشتیبان ساخته نشد؛ دوباره امتحان کنید'); } return; }
    if ('sitecat' in ds) return exportCatalog();
    if ('signin' in ds) {
      const u = $('#su').value, p = $('#sp').value;
      t.disabled = true; t.textContent = 'در حال ورود…';
      try {
        const ok = await sync.signIn(u, p, async user => confirm(`با این نام و رمز حسابی پیدا نشد.\n\nاگر می‌خواهید به حساب سروین وصل شوید، Cancel بزنید و از «اتصال با کد» استفاده کنید.\n\nفقط اگر می‌خواهید یک حساب کاملاً تازه و خالی بسازید، OK بزنید.`));
        if (ok) { await load(); render(); island('وارد شدید؛ همه‌چیز همگام شد'); } else render();
      } catch (e) { island(e.message); render(); }
      return;
    }
    if ('syncnow' in ds) return sync.run();
    if ('joblater' in ds) { const J = S.jobs; J.snooze[J.id] = Date.now() + 3 * 864e5; J.rest = true; await db.set('jobs', J); render(); return island('باشد؛ امروز کار دیگری پیشنهاد نمی‌شود'); }
    if ('jobprompt' in ds) {
      const j = jobsFor(view(), S.settings).find(x => x.id === S.jobs.id);
      if (!j) return;
      try { await navigator.clipboard.writeText(j.prompt); island('پرامپت کپی شد؛ در ChatGPT بچسبانید و جواب را اینجا وارد کنید'); }
      catch { prompt('این متن را کپی کنید و در ChatGPT بچسبانید:', j.prompt); }
      return;
    }
    if ('joincode' in ds) {
      const c = $('#sc').value;
      t.disabled = true; t.textContent = 'در حال اتصال…';
      try { await sync.joinCode(c); await load(); render(); island('وصل شدید؛ اطلاعات حساب آمد'); }
      catch (e) { island(e.message); render(); }
      return;
    }
    if ('shopload' in ds) {
      S.shopCust = null; render();
      try { S.shopCust = await sync.shopCustomers(); } catch (e) { S.shopCust = undefined; island(/failed to fetch|load failed|network/i.test(e.message) ? 'اتصال به سرور برقرار نشد.' : e.message); }
      return render();
    }
    if (ds.shopreset) {
      const c = (S.shopCust || []).find(x => x.id === ds.shopreset); if (!c) return;
      if (!confirm(`برای «${c.name}» رمز موقت ساخته شود؟ رمز فعلی‌اش دیگر کار نمی‌کند.`)) return;
      try { S.shopTmp = { id: c.id, phone: c.phone, pass: await sync.shopReset(c.id) }; render(); island('رمز موقت ساخته شد'); }
      catch (e) { island(/failed to fetch|load failed|network/i.test(e.message) ? 'اتصال به سرور برقرار نشد.' : e.message); }
      return;
    }
    if ('shopmsg' in ds) {
      const m = shopTmpMessage(S.shopTmp);
      try { if (navigator.share) { await navigator.share({ text: m }); return; } } catch { /* cancelled */ }
      try { await navigator.clipboard.writeText(m); island('پیام کپی شد؛ برای مشتری بفرستید'); } catch { prompt('این پیام را کپی کنید:', m); }
      return;
    }
    if ('copycode' in ds) {
      const code = sync.shareCode();
      try { if (navigator.share) { await navigator.share({ text: code }); return; } } catch { /* cancelled */ }
      try { await navigator.clipboard.writeText(code); island('کد اتصال کپی شد؛ برای گوشی دیگر بفرستید'); }
      catch { prompt('این کد را کپی کنید و بفرستید:', code); }
      return;
    }
    if (ds.who) { S.who = ds.who; await db.set('who', ds.who); render(); return island(`این گوشی: ${WHO[ds.who]}`); }
    if ('logall' in ds) { S.logAll = true; return render(); }
    if ('signout' in ds) { if (confirm('از حساب مشترک روی این گوشی خارج شوید؟ داده‌ها پاک نمی‌شوند.')) { await sync.signOut(); render(); } return; }
    if (ds.polon) {
      const part = POLICY_PARTS.find(x => x.id === ds.polon); if (!part) return;
      const P = S.settings.policy ||= {}, x = P[part.id] ||= { text: part.draft, on: false };
      if (x.text == null || !String(x.text).trim()) x.text = part.draft;
      x.on = !x.on; await saveSettings(); logEvent(`«${part.name}» را ${x.on ? 'روی سایت گذاشت' : 'از سایت برداشت'}`); render();
      return island(x.on ? 'روی سایت می‌آید' : 'از سایت برداشته شد');
    }
    if ('colnew' in ds) {
      const name = prompt('نام مجموعه (مثلاً آشنا):'); const c = newCollection(name, S.settings.collections); if (!c) return;
      (S.settings.collections ||= []).push(c); await saveSettings(); logEvent(`مجموعهٔ «${c.name}» را ساخت`); render(); return island('مجموعه ساخته شد');
    }
    if (ds.colstatus) { const c = collectionOf(S.settings, ds.colstatus); if (!c) return; c.status = ds.val; await saveSettings(); render(); return island(ds.val === 'soon' ? 'در سایت «به‌زودی»' : 'در سایت منتشر شد'); }
    if (ds.coldel) {
      const c = collectionOf(S.settings, ds.coldel); if (!c) return;
      if (!confirm(`مجموعهٔ «${c.name}» حذف شود؟ اثرهایش سر جایشان می‌مانند، فقط بدون مجموعه.`)) return;
      S.settings.collections = S.settings.collections.filter(x => x.id !== c.id); await saveSettings(); logEvent(`مجموعهٔ «${c.name}» را حذف کرد`); render(); return;
    }
    if ('inew' in ds) return openInvoice(null);
    if (ds.sv) { S.sv = ds.sv; return render(); }
    if (ds.month) { S.month = shiftMonth(S.month || monthKey(Date.now()), Number(ds.month)); return render(); }
    if ('xnew' in ds) return openExpense(null);
    if (ds.xview) return openExpense(S.expenses.find(e => e.id === ds.xview));
    if (ds.xrepeat) {
      const src = S.expenses.find(e => e.id === ds.xrepeat); if (!src) return;
      const e = { ...src, id: uid(), date: Date.now(), createdAt: null }, undo = await snap({ expenses: [e.id] });
      await putExpense(e); logEvent(`هزینهٔ ماهانه ثبت کرد: ${expOf(e.cat).name}، ${plain(e.amount)} تومان`); render(); return offerUndo('ثبت شد؛ اگر مبلغ عوض شده، رویش بزنید', undo);
    }
    if (S.exp) {
      const d = S.exp.d;
      if (ds.xcat) { d.cat = ds.xcat; if (!S.exp.edit) d.monthly = !!expOf(d.cat).monthly; return drawExpense(); }
      if (ds.xmetal) { d.metal = ds.xmetal; return drawExpense(); }
      if (ds.xday != null) { d.date = Date.now() - Number(ds.xday) * 864e5; return drawExpense(); }
      if ('xmonthly' in ds) { d.monthly = !d.monthly; return drawExpense(); }
      if ('xsave' in ds) return saveExpense();
      if ('xdel' in ds) {
        const undo = await snap({ expenses: [d.id] });
        await db.del('expenses', d.id); S.expenses = S.expenses.filter(e => e.id !== d.id);
        S.exp = null; closeSheet(); render(); logEvent(`هزینه را حذف کرد: ${expOf(d.cat).name}، ${plain(d.amount)} تومان`); return offerUndo('هزینه حذف شد', undo);
      }
    }
    if ('onew' in ds) return openOrder(null);
    if ('cnew' in ds) return openCustomer(null);
    if (ds.oview) return openOrder(S.orders.find(o => o.id === ds.oview));
    if (ds.rview) { S.reqMore = false; return openRequest(S.requests.find(q => q.id === ds.rview)); }
    if ('pushon' in ds || 'pushoff' in ds || 'pushtest' in ds) {
      if (S.pushBusy) return;
      S.pushBusy = true; render();
      try {
        if ('pushtest' in ds) island((await pushTest()) ? 'خبر آزمایشی فرستاده شد' : 'خبر نرسید؛ دوباره روشن کنید');
        else {
          S.push = 'pushon' in ds ? await pushOn(sync.state.key, WHO[S.who] || null) : await pushOff(sync.state.key);
          island(S.push === 'on' ? 'خبرها روی این گوشی روشن شد' : S.push === 'denied' ? 'اجازهٔ خبر داده نشد' : 'خبرها روی این گوشی خاموش شد');
          logEvent(S.push === 'on' ? 'خبر سفارش‌های سایت را روی این گوشی روشن کرد' : 'خبر سفارش‌های سایت را روی این گوشی خاموش کرد');
        }
      } catch { island('وصل نشد؛ اینترنت را بررسی کنید'); }
      S.pushBusy = false; render(); return;
    }
    if (ds.soview) { S.reqMore = false; return openSiteOrder(S.requests.find(q => q.id === ds.soview)); }
    if (S.req && ds.so && !S.ord && !S.inv && !S.ed) return siteOrderAct(ds.so);
    if ('payopen' in ds) {
      const sh = S.settings.shop ||= {}, miss = payMissing(sh);
      if (!sh.open && miss.length) return island('اول این‌ها را وارد کنید: ' + miss.join('، '));
      sh.open = !sh.open; await saveSettings(); render(); logEvent(sh.open ? 'پرداخت در سایت را باز کرد' : 'پرداخت در سایت را بست');
      return island(sh.open ? 'پرداخت در سایت باز شد' : 'پرداخت در سایت بسته شد');
    }
    if (S.req && !S.ord && !S.inv && !S.ed) {
      if ('rmore' in ds) { S.reqMore = !S.reqMore; const rq = S.requests.find(q => q.id === S.req); return isOrder(rq) ? openSiteOrder(rq) : openRequest(rq); }
      if (ds.rmain) return requestMain(ds.rmain);
      if (ds.rstatus) { const id = S.req, undo = await snap({ requests: [id] }); await markRequest(id, ds.rstatus); S.req = null; closeSheet(); render(); return offerUndo(ds.rstatus === 'spam' ? 'به هرزنامه رفت' : 'بایگانی شد', undo); }
    }
    if (ds.cview) return openCustomer(S.customers.find(c => c.id === ds.cview));
    if (S.cust && !S.ed) {
      if ('csave' in ds) return saveCustomer();
      if ('cinv' in ds) { const c = S.customers.find(x => x.id === S.cust.d.id); return openInvoice(null, null, c); }
      if ('cord' in ds) { const c = S.customers.find(x => x.id === S.cust.d.id); return openOrder(null, c); }
      if ('cdel' in ds) {
        const c = S.cust.d, undo = await snap({ customers: [c.id] });
        await db.del('customers', c.id); S.customers = S.customers.filter(x => x.id !== c.id);
        S.cust = null; closeSheet(); render(); logEvent(`مشتری «${c.name}» را حذف کرد`); return offerUndo('مشتری حذف شد', undo);
      }
    }
    if (S.ord && !S.ed) {
      const o = S.ord.d;
      if ('opick' in ds && o.stage === 'request') { S.ord.pick = true; return drawOrder(); }
      if ('ocustom' in ds) { S.ord.pick = false; o.spec = null; delete o.sourceProductId; return drawOrder(); }
      if (ds.oproduct && o.stage === 'request') {
        const p = S.products.find(x => x.id === ds.oproduct); if (!p) return;
        o.spec = productOrderSpec(p); o.sourceProductId = p.id; S.ord.pick = false; return drawOrder();
      }
      if ('ospec' in ds) return openSpec();
      if (ds.odue != null) { const n = Number(ds.odue); o.due = n ? new Date().setHours(12, 0, 0, 0) + n * 864e5 : null; S.ord.dueN = n || null; return drawOrder(); }
      if ('osave' in ds) {
        if (!S.ord.cname.trim() && !o.spec) return island('نام مشتری یا مشخصات سفارش را وارد کنید');
        const undo = await snap({ orders: [o.id] }), isNew = !S.ord.edit;
        await commitOrder(isNew ? 'ثبت شد' : 'به‌روز شد');
        S.ord = null; closeSheet(); S.tab = 'sales'; S.sv = 'ord'; render(); return offerUndo('سفارش ذخیره شد', undo);
      }
      if ('odeposit' in ds) return takeDeposit();
      if ('ostart' in ds) { if (!confirm('از این لحظه بیعانه برنمی‌گردد. ساخت شروع شود؟')) return; return stageTo('making'); }
      if ('oready' in ds) return openSpec('ready');
      if ('odeliver' in ds) return deliverOrder();
      if (ds.omsg) {
        const o = S.ord.d; if (!o.track) { o.track = trackToken(); await putOrder(o); }
        const msg = orderMsg(o), ph = normPhone(S.ord.cphone);
        S.ord.moved = false; logEvent(`${orderNo(o)}: خبر «${STAGE_NAME[o.stage]}» را برای مشتری فرستاد`);
        if (ds.omsg === 'wa' && ph) { open(`https://wa.me/98${ph.slice(1)}?text=${encodeURIComponent(msg)}`, '_blank', 'noopener'); return drawOrder(); }
        try { await navigator.clipboard.writeText(msg); island('متن کپی شد؛ در دایرکت بچسبانید'); } catch { island('کپی نشد؛ متن را نگه دارید و کپی کنید'); }
        return drawOrder();
      }
      if ('ocancel' in ds) return cancelOrder();
    }
    if (ds.sell) { const id = ds.sell; await closeEditor(); return openInvoice(null, id); }
    if (ds.iview) return showInvoice(ds.iview);
    if (ds.iedit) { const inv = S.invoices.find(i => i.id === ds.iedit);
      if (inv && (inv.siteOrderId || S.requests.some(q => isOrder(q) && q.invoiceId === inv.id))) return island('فاکتور سفارش سایت به پرداخت وصل است؛ ویرایش مستقیم مجاز نیست');
      return openInvoice(inv); }
    if ('ishare' in ds && S.preview) {
      const blob = await new Promise(r => S.preview.cv.toBlob(r, 'image/png'));
      const file = new File([blob], `seenzhin-${S.preview.inv.no}.png`, { type: 'image/png' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) { try { await navigator.share({ files: [file] }); } catch { /* cancelled */ } return; }
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = file.name; a.click(); return;
    }
    if ('iprint' in ds && S.preview) { $('#print').innerHTML = `<img src="${S.preview.cv.toDataURL('image/png')}" alt="">`; setTimeout(() => window.print(), 100); return; }
    if (S.inv) {
      const d = S.inv.d;
      if ('ipreview' in ds) return previewInvoiceDraft();
      if (ds.ireset != null && !d.siteOrderId) { const it = d.items[Number(ds.ireset)]; if (it) it.price = it.listPrice; return drawInvoice(); }
      if (ds.itog && !d.siteOrderId && !d.orderId) {
        const i = d.items.findIndex(x => x.productId === ds.itog);
        if (i >= 0) d.items.splice(i, 1); else { const p = S.products.find(x => x.id === ds.itog); if (p) d.items.push(itemOf(p)); }
        return drawInvoice();
      }
      if ('ifull' in ds) { d.paid = totals({ ...d, paid: 0 }).total; return drawInvoice(); }
      if ('isave' in ds) return saveInvoice();
      if ('idel' in ds) {
        const undo = await snap({ invoices: [d.id] });
        await db.del('invoices', d.id); S.invoices = S.invoices.filter(i => i.id !== d.id); refreshUnits();
        S.inv = null; closeSheet(); render(); logEvent(`فاکتور ${noFa(d.no)} را حذف کرد`); return offerUndo('فاکتور حذف شد', undo);
      }
    }
    if (!S.ed) return;
    const d = S.ed.d;
    if (ds.set) {
      const f = ds.set;
      d[f] = ds.val;
      if (f === 'cat') d.sub = null;
      drawEditor();
      // One question per screen: a choice that completes the step moves on by itself.
      if ((f === 'sub' || f === 'level') && S.ed.step < 4) setTimeout(() => { if (S.ed && S.ed.step < 4) { S.ed.step = nextStep(S.ed); drawEditor(); } }, 280);
      return;
    }
    if (ds.step != null) { S.ed.step = Number(ds.step); drawEditor(); $('#sheet .panel').scrollTop = 0; return; }
    if (ds.usesug) { d.invoice = Number(ds.usesug); return drawEditor(); }
    if ('clearfinal' in ds) { d.finalPrice = null; return drawEditor(); }
    if ('onsite' in ds) { d.onSite = !d.onSite; return drawEditor(); }
    if (ds.usesingle) { d.single = Number(ds.usesingle); return drawEditor(); }
    if (ds.sizeready) { d.sizes = (d.sizes || []).map(s => s.v === ds.sizeready ? { ...s, ready: !s.ready } : s); return drawEditor(); }
    if (ds.mainphoto) { d.photos = [ds.mainphoto, ...d.photos.filter(x => x !== ds.mainphoto)]; return drawEditor(); }
    if ('more' in ds) { S.ed.more = !S.ed.more; drawEditor(); if (S.ed.more) $('#sheet .panel').scrollTop = 1e6; return; }
    if (ds.qty) { d._ready = Math.max(0, d._ready + Number(ds.qty)); return drawEditor(); }
    if (ds.usecalc) { d.invoice = Number(ds.usecalc); return drawEditor(); }
    if (ds.fixinv) { d.invoice = d.invoice * Number(ds.fixinv); return drawEditor(); }
    if (ds.rmphoto) {
      const id = ds.rmphoto; d.photos = d.photos.filter(x => x !== id);
      if (d._added.includes(id)) { d._added = d._added.filter(x => x !== id); await db.del('photos', id); urls.delete(id); }
      return drawEditor();
    }
    if ('save' in ds) return save();
    if ('cert' in ds && S.ed) { const d = { ...S.ed.d }; S.ed.more = false; return showCertificate(d); }
    if ('del' in ds) {
      const undo = await snap({ products: [d.id], photos: d.photos });
      for (const ph of d.photos) { await db.del('photos', ph); urls.delete(ph); }
      await db.del('products', d.id);
      S.products = S.products.filter(x => x.id !== d.id);
      S.ed.d._added = []; await closeEditor(); logEvent(`محصول «${d.title || d.sub || 'بی‌نام'}» را حذف کرد`); return offerUndo('محصول حذف شد', undo);
    }
    if ('dup' in ds) {
      const src = d;
      await closeEditor();
      openEditor(null, 2);
      Object.assign(S.ed.d, { cat: src.cat, sub: src.sub, level: src.level, material: src.material, weight: src.weight, stone: src.stone, invoice: src.invoice, w: src.w, h: src.h });
      drawEditor(); return island('کپی شد؛ عددها را بررسی کنید');
    }
  });

  document.addEventListener('input', e => {
    const el = e.target;
    if ('sizes' in el.dataset && S.ed) { S.ed.d.sizes = parseSizes(el.value, S.ed.d.sizes); refreshFoot(); clearTimeout(S.sizesT); S.sizesT = setTimeout(() => { const pos = el.selectionStart; drawEditor(); const n = $('[data-sizes]'); if (n) { n.focus(); n.setSelectionRange(pos, pos); } }, 900); return; }
    if (el.dataset.colname || el.dataset.coldesc) {
      const c = collectionOf(S.settings, el.dataset.colname || el.dataset.coldesc); if (!c) return;
      if (el.dataset.colname) c.name = el.value.slice(0, 40); else c.desc = el.value.slice(0, 300);
      clearTimeout(pendingSetting.c); pendingSetting.c = setTimeout(saveSettings, 700); return;
    }
    if (el.dataset.poltext) {
      const P = S.settings.policy ||= {}, x = P[el.dataset.poltext] ||= { text: '', on: false };
      x.text = el.value.slice(0, 600);
      clearTimeout(pendingSetting.pol); pendingSetting.pol = setTimeout(saveSettings, 700); return;
    }
    if (el.dataset.paytext) {
      const sh = S.settings.shop ||= {}, k = el.dataset.paytext;
      sh[k] = k === 'card' ? cleanCard(el.value) : k === 'sheba' ? cleanSheba(el.value) : el.value.slice(0, 60);
      const hint = $(`[data-payhint="${k}"]`); if (hint) hint.innerHTML = payHint(k, sh[k]);
      if (sh.open && payMissing(sh).length) sh.open = false;
      clearTimeout(pendingSetting.p); pendingSetting.p = setTimeout(saveSettings, 700); return;
    }
    if (el.dataset.sotrack && S.req) { S.soTrack = el.value.slice(0, 40); return; }
    if (el.dataset.brand) { (S.settings.brand ||= {})[el.dataset.brand] = el.value; clearTimeout(pendingSetting.b); pendingSetting.b = setTimeout(saveSettings, 600); return; }
    if (S.cust && el.dataset.ctext) { S.cust.d[el.dataset.ctext] = el.value; return; }
    if (S.exp && (el.dataset.xnum || el.dataset.xtext)) {
      const d = S.exp.d;
      if (el.dataset.xtext) { d[el.dataset.xtext] = el.value; return; }
      const v = parseNum(el.value);
      if (el.dataset.dec) el.value = faDigits(el.value).replace('.', '٫'); else if (v != null) el.value = fmt(v);
      d[el.dataset.xnum] = v; const hn = $('#xhint'); if (hn) hn.innerHTML = xHint(d); return;
    }
    if (S.ord && !S.ed && (el.dataset.otext || el.dataset.onum)) {
      const k = el.dataset.otext || el.dataset.onum;
      if (el.dataset.onum) { const v = parseNum(el.value); if (v != null) el.value = fmt(v); S.ord.d[k] = v;
        const el2 = $('#deposit-balance'); if (el2) { const r = orderPrice(S.ord.d,S.settings); el2.innerHTML = depositText(r,v,suggestDeposit(r,S.settings.rounding||100000)); } return; }
      if (k === 'cname' || k === 'cphone') {
        S.ord[k] = el.value;
        // Picking a known name fills the phone.
        if (k === 'cname') { const c = S.customers.find(x => x.name === el.value.trim()); if (c && !S.ord.cphone) { S.ord.cphone = c.phone || ''; const p = $('[data-otext="cphone"]'); if (p) p.value = S.ord.cphone; } }
      } else S.ord.d[k] = el.value;
      return;
    }
    if (S.inv && (el.dataset.itext || el.dataset.inum)) {
      const d = S.inv.d, key = el.dataset.itext || el.dataset.inum;
      let v = el.value;
      if (el.dataset.inum) { v = parseNum(el.value); if (v != null) el.value = fmt(v); }
      const parts = key.split(':');
      if (parts[0] === 'item') d.items[+parts[1]][parts[2]] = v;
      else if (key.includes('.')) { const [a, b] = key.split('.'); d[a][b] = v; }
      else d[key] = v;
      const sum = $('.inv-sum'); if (sum) sum.innerHTML = invSum(d);
      const sub = $('#inv-sub'); if (sub) sub.innerHTML = iso(fmt(totals(d).subtotal));
      if (parts[0] === 'item') { const nt = $(`[data-note="${parts[1]}"]`); if (nt) { const it=d.items[+parts[1]]; nt.innerHTML = saleNote(it)+' · جمع ردیف: '+tomanLine(it); } }
      return;
    }
    if (el.dataset.text && S.ed) { S.ed.d[el.dataset.text] = el.value; refreshFoot(); return; }
    if (!el.dataset.num) return;
    const key = el.dataset.num, v = parseNum(el.value);
    if (!el.dataset.dec && v != null) el.value = fmt(v);
    else if (el.dataset.dec) el.value = faDigits(el.value).replace('.', '٫');
    if (key.startsWith('price:') || key.startsWith('factor:') || key.startsWith('hlevel:') || key.startsWith('prep:') || key.startsWith('ship:') || ['markup', 'cast', 'hourly'].includes(key)) return pendingSetting(key, v);
    if (!S.ed) return;
    S.ed.d[key] = v;
    const r = price(S.ed.d, ES()), box = $('.ed-price');
    if (box) { box.classList.toggle('ok', r.complete); box.querySelector('b').innerHTML = priceTag(r); }
    const big = $('.p-hero .big'); if (big && r.complete) big.innerHTML = `${iso(fmt(r.final))} <small>تومان</small>`;
    refreshFoot();
  });

  document.addEventListener('change', async e => {
    const el = e.target;
    if ('pcoll' in el.dataset && S.ed) { S.ed.d.collection = el.value || null; return refreshFoot(); }
    if (el.dataset.pfield && S.ed) { S.ed.d[el.dataset.pfield] = el.value || null; refreshFoot(); return drawEditor(); }
    if ('photo' in el.dataset && el.files.length && S.ed) {
      for (const f of el.files) {
        try { const blob = await compress(f), id = uid(); await db.put('photos', { id, blob }); urls.set(id, URL.createObjectURL(blob)); S.ed.d.photos.push(id); S.ed.d._added.push(id); }
        catch { island('این عکس خوانده نشد'); }
      }
      return drawEditor();
    }
    if (el.dataset.bphoto && el.files.length) {
      const slot = BRAND_SLOTS.find(s => s.id === el.dataset.bphoto); if (!slot) return;
      const BP = S.settings.brandPhotos ||= {}, list = BP[slot.id] ||= [];
      let n = 0;
      for (const f of el.files) {
        if (list.length >= slot.count) break;
        try { const blob = await compress(f, 1800), id = uid(); await db.put('photos', { id, blob }); urls.set(id, URL.createObjectURL(blob)); list.push(id); n++; }
        catch { island('این عکس خوانده نشد'); }
      }
      if (n) { await saveSettings(); logEvent(`${faDigits(n)} عکس برای «${slot.name}» گذاشت`); island('ذخیره شد؛ تا چند ساعت دیگر روی سایت می‌آید'); }
      return openBrandPhotos();
    }
    if ('logo' in el.dataset && el.files[0]) { await db.set('logo', el.files[0]); S.logo = URL.createObjectURL(el.files[0]); render(); return island('لوگو ذخیره شد'); }
        if ('import' in el.dataset && el.files[0]) importAll(el.files[0]);
  });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') goBack(); });
  // Swipe from left to right goes back one step (like iPhone): mostly horizontal, at least 70px.
  let sx = 0, sy = 0, st = 0;
  document.addEventListener('touchstart', e => { const t = e.touches[0]; sx = t.clientX; sy = t.clientY; st = Date.now(); }, { passive: true });
  document.addEventListener('touchend', e => {
    const t = e.changedTouches[0], dx = t.clientX - sx, dy = t.clientY - sy;
    if (dx > 70 && Math.abs(dy) < 50 && Date.now() - st < 600 && !e.target.closest('.picker, .chips.scroll, input, textarea')) goBack();
  }, { passive: true });
}

// Settings numbers are saved shortly after typing stops.
// One line for the history: what changed in settings.
function settingChange(a, b) {
  const out = [];
  if (a.markup !== b.markup) out.push(`ضریب متریال ${b.markup ?? 'خالی'}`);
  if (a.castPerGram !== b.castPerGram) out.push(`ریخته‌گری هر گرم ${b.castPerGram ? plain(b.castPerGram) : 'خالی'}`);
  if (a.teamHourly !== b.teamHourly) out.push(`ساعت کار تیم ${b.teamHourly ? plain(b.teamHourly) : 'خالی'}`);
  for (const l of LEVELS) { const x = (a.hoursByLevel || {})[l.id], y = (b.hoursByLevel || {})[l.id]; if (x !== y) out.push(`ساعت معمول ${l.name} ${y ?? 'خالی'}`); }
  for (const m of ['silver', 'gold']) if (a.prices[m] !== b.prices[m]) out.push(`قیمت ${m === 'silver' ? 'نقره' : 'طلا'} ${b.prices[m] ? plain(b.prices[m]) : 'خالی'}`);
  for (const f of Object.keys(FORMULAS)) for (const l of LEVELS) if (a.factors[f][l.id] !== b.factors[f][l.id]) out.push(`ضریب ${l.name} ${FORMULAS[f].name} ${b.factors[f][l.id] ?? 'خالی'}`);
  return `تنظیمات را عوض کرد: ${out.join('، ') || 'بدون تغییر'}`;
}
function pendingSetting(key, v) {
  if (!pendingSetting.before) pendingSetting.before = JSON.parse(JSON.stringify(S.settings));
  const [kind, a, b] = key.split(':');
  if (kind === 'markup') S.settings.markup = v;
  else if (kind === 'cast') S.settings.castPerGram = v;
  else if (kind === 'hourly') S.settings.teamHourly = v;
  else if (kind === 'hlevel') (S.settings.hoursByLevel ||= {})[a] = v;
  else if (kind === 'prep') (S.settings.prep ||= { ...DEFAULT_PREP })[a] = v;
  else if (kind === 'ship') { const sh = S.settings.shop ||= {}; sh[{ tehran: 'shipTehran', other: 'shipOther', free: 'freeOver' }[a]] = v; if (sh.open && payMissing(sh).length) sh.open = false; }
  else if (kind === 'price') { S.settings.prices[a] = v; S.settings.pricesAt[a] = v == null ? null : Date.now(); if (S.settings.priceSources) delete S.settings.priceSources[a]; }
  else S.settings.factors[a][b] = v;
  if (S.ed) { const r = price(S.ed.d, S.settings), box = $('.ed-price'); if (box) { box.classList.toggle('ok', r.complete); box.querySelector('b').innerHTML = priceTag(r); } }
  clearTimeout(pendingSetting.t);
  pendingSetting.t = setTimeout(async () => {
    await saveSettings();
    const before = pendingSetting.before; pendingSetting.before = null;
    logEvent(settingChange(before, S.settings));
    const n = drifted(S.products, S.settings).length;
    offerUndo(n ? `ذخیره شد؛ ${n} محصول قیمت تازه می‌گیرد` : 'ذخیره شد', async () => { S.settings = before; await saveSettings(); await load(); render(); });
  }, 700);
}

boot();
