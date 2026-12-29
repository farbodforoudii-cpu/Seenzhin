// Seenzhin website: router, pages and events. Rules live in catalog.js (tested in Node).
import { sendRequest, sendSignal, callShop } from './send.js';
import { fetchLive, mergeLive } from './live.js';
import { cartAdd, cartSet, cartRemove, cartCount, cartLines, cartTotals, suggestion, checkAddress, orderPayload, canCheckout, checkReceipt, REGIONS, STATUS, stepsOf, cardGroups, orderError } from './cart.js';
import { MONTHS, accountError, checkAccount, cleanPhone, birthOf, birthParts, forgotMessage } from './account.js';
import {
  normalize, catalogOk, pageFile, filterItems, categoriesOf, related, specs, orderMessage, customRequest, productRequest, ASK_TYPES, extrasOf, prepText, choiceOf, mixable, mixTotal, mixMessage, waLink, igLink, tgLink,
  parseRoute, shopHash, shortPrice, toman, esc, faDigits, fmt, fmtDec, iso, AVAIL, catName,
  CUSTOM_KINDS, CUSTOM_METALS, CUSTOM_STONES, CUSTOM_BUDGETS,
} from './catalog.js';

const S = { items: [], site: {}, loaded: false, failed: false, saved: new Set(), form: {}, preview: '', ask: {}, acct: { tab: 'login', f: {}, errors: {} }, choice: {}, collections: [], prep: { min: 10, max: 14 }, policy: {}, brand: {}, mix: { slot: 'a' }, cart: [], terms: { open: false }, orders: null, co: { f: {}, errors: {} }, rc: {} };
const $ = (sel, root = document) => root.querySelector(sel);
const app = $('#app');

// ---------- small storage (wishlist, form draft); never required for the page to work ----------
const store = {
  get(k, d) { try { const v = localStorage.getItem('sz.' + k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem('sz.' + k, JSON.stringify(v)); } catch { /* private mode */ } },
};
S.saved = new Set(store.get('saved', []));
S.form = store.get('custom', {});
S.cart = store.get('cart', []);
const saveCart = () => store.set('cart', S.cart);

// Demand signal (decision 28): views, saves and questions per product reach the app's analysis.
// Each visitor counts once per product, kind and day; nothing about the visitor is sent. Custom orders are not
// signals here: they arrive as requests.
function signal(type, id) {
  const q = store.get('signals', []);
  q.push({ type, id, at: Date.now() });
  store.set('signals', q.slice(-200));
  if (!['view', 'save', 'ask', 'cart', 'checkout'].includes(type) || S.preview) return;
  const day = new Date().toISOString().slice(0, 10), sent = store.get('sent', {});
  const seen = sent.day === day ? sent : { day, k: [] }, key = `${type}:${id}`;
  if (seen.k.includes(key)) return;
  seen.k.push(key); store.set('sent', { day, k: seen.k.slice(-500) });
  sendSignal(S.site.signals, type, id);
}

// A product's own page (site/p/<id>.html) has no hash: it is that product. Links shared from the site point there,
// so WhatsApp, Telegram and search engines see the product's title, photo and price.
const PAGE = document.body.dataset.product || '';
const route = () => parseRoute(location.hash || (PAGE ? '#/p/' + encodeURIComponent(PAGE) : ''));
const pageUrl = id => S.site.url ? new URL(pageFile(id), S.site.url).href : location.href;

// ---------- data ----------
async function load() {
  try {
    const [cat, site] = await Promise.all([
      fetch('data/catalog.json', { cache: 'no-cache' }).then(r => { if (!r.ok) throw new Error(r.status); return r.json(); }),
      fetch('data/site.json', { cache: 'no-cache' }).then(r => r.ok ? r.json() : {}).catch(() => ({})),
    ]);
    if (!catalogOk(cat)) throw new Error('version');
    if (!S.preview) { S.items = normalize(cat); Object.assign(S, extrasOf(cat)); }
    S.site = site || {};
    loadAccount();
    loadTerms();
    loadLive();
  } catch (e) {
    S.failed = true;
  }
  S.loaded = true;
  render();
}

// Live prices, availability and options from the server, over the saved catalog (decision 36).
async function loadLive() {
  const l = await fetchLive(S.site.live);
  if (!l || S.preview) return;
  const m = mergeLive(S.items, l.items);
  const ex = JSON.stringify([S.collections, S.prep, S.policy]) !== JSON.stringify([l.collections, l.prep, l.policy]);
  if (m.items.length || !S.items.length) { S.items = m.items; S.collections = l.collections; S.prep = l.prep; S.policy = l.policy; }
  if (m.changed || ex) { const y = scrollY; render(); scrollTo(0, y); }
}

// ---------- pieces ----------
const icon = name => `<svg class="ic" aria-hidden="true"><use href="#i-${name}"/></svg>`;
// small = the light copy (cards, gallery thumbnails); the full photo only where it is seen large.
const photo = (p, i = 0, cls = '', small = false) => p.photos[i]
  ? `<img class="${cls}" src="${esc(small && p.small ? p.small[i] || p.photos[i] : p.photos[i])}" alt="${esc(p.title)}${i ? ' — نمای ' + faDigits(i + 1) : ''}" loading="${i ? 'lazy' : 'eager'}" decoding="async">`
  : `<span class="${cls} nophoto" role="img" aria-label="${esc(p.title)}">${mark()}</span>`;

function card(p) {
  const saved = S.saved.has(p.id);
  return `<article class="card">
    <a class="card-link" href="#/p/${encodeURIComponent(p.id)}">
      <span class="card-media">${photo(p, 0, 'card-img', true)}${p.photos[1] ? photo(p, 1, 'card-img alt', true) : ''}
        ${p.availability === 'made-to-order' ? `<span class="tag">سفارشی</span>` : ''}</span>
      <span class="card-body">
        <span class="card-title">${esc(p.title)}</span>
        <span class="price">${p.price ? shortPrice(p.price) : 'تماس بگیرید'}</span>
      </span>
    </a>
    <button class="save ${saved ? 'on' : ''}" data-save="${esc(p.id)}" aria-pressed="${saved}" aria-label="${saved ? 'حذف از ذخیره‌ها' : 'ذخیره'}">${icon('heart')}</button>
  </article>`;
}
const grid = list => `<div class="grid">${list.map(card).join('')}</div>`;

function contactButtons(text, { compact = false } = {}) {
  const s = S.site, out = [];
  const wa = waLink(s.whatsapp, text);
  if (wa) out.push(`<a class="btn primary" href="${wa}" target="_blank" rel="noopener" data-signal="ask">${icon('chat')}<span>${compact ? 'واتس‌اپ' : 'پیام در واتس‌اپ'}</span></a>`);
  if (s.instagram) out.push(`<button class="btn ${wa ? '' : 'primary'}" data-dm="${esc(text)}">${icon('insta')}<span>${compact ? 'اینستاگرام' : 'پیام در اینستاگرام'}</span></button>`);
  if (s.telegram) out.push(`<a class="btn" href="${tgLink(s.telegram)}" target="_blank" rel="noopener">${icon('send')}<span>تلگرام</span></a>`);
  if (!out.length) out.push(`<p class="muted">راه تماس هنوز در تنظیمات سایت ثبت نشده است.</p>`);
  return `<div class="actions">${out.join('')}</div>`;
}

const crumbs = list => `<nav class="crumbs" aria-label="مسیر">${list.map(([t, h]) => h ? `<a href="${h}">${esc(t)}</a>` : `<span aria-current="page">${esc(t)}</span>`).join('<span class="sep">/</span>')}</nav>`;

// ---------- pages ----------
// The Seenzhin logo exactly as designed (brand/logo-sun.png). Only motion is added: a sunrise on first view.
const LOGO = `<img class="brandmark" src="img/logo-sun.png" alt="" width="809" height="593">`;
const mark = (cls = '') => `<img class="mark ${cls}" src="img/logo-sun.png" alt="" aria-hidden="true">`;

// Decision 37: the home page in GPT's order. A part whose brand photos have not arrived yet (site.json → brand) stays hidden;
// until the campaign photo comes, the hero shows the best piece's photo.
// Photos Servin added in the app (catalog → brand) come first; site.json → brand keeps the texts and any fallback paths.
const STYLE_CAPS = ['قرار دوستانه', 'محیط کار', 'مهمانی شبانه'];
function B() {
  const b = S.site.brand || {}, p = S.brand || {}, url = k => (p[k] || []).map(x => x.url);
  return { ...b,
    hero: url('hero')[0] || b.hero || '',
    ashna: { ...(b.ashna || {}), photos: url('ashna').length ? url('ashna') : (b.ashna || {}).photos || [] },
    process: (b.process || []).map((x, i) => ({ ...x, photo: url('process')[i] || x.photo || '' })),
    style: url('style').length ? url('style').map((src, i) => ({ photo: src, caption: STYLE_CAPS[i] || '' })) : b.style || [],
    about: url('about').length ? url('about') : b.about || [],
    packaging: url('packaging')[0] || b.packaging || '' };
}
const img = (src, alt = '', cls = '') => src ? `<img class="${cls}" src="${esc(src)}" alt="${esc(alt)}" loading="lazy" decoding="async">` : '';
const ROLE_RANK = { signature: 0, regular: 1, '': 2 };
const featured = items => [...items].sort((a, b) => ROLE_RANK[a.role || ''] - ROLE_RANK[b.role || ''] || (b.availability === 'available') - (a.availability === 'available') || a.order - b.order);
// Decision 40 (Servin): Ashna has its own tab. Its pieces: line «Ashna», or in a collection named آشنا.
// Decision 41: ASHNA is a collection (id «ashna»); a collection Servin once named «آشنا» counts too.
const isAshna = c => !!c && (c.id === 'ashna' || /^\s*آشنا\s*$/.test(c.name));
const ashnaItems = () => S.items.filter(p => isAshna(collOf(p.collection)));
// «ASHNA | آشنا» → the English part for menus and headings, the Persian part beside it.
const collParts = c => { const [en, fa] = String(c.name).split('|').map(s => s.trim()); return fa ? { en, fa } : { en: '', fa: en }; };
const JEWEL = ['انگشتر', 'گوشواره', 'گردنبند', 'دستبند', 'گل‌سینه', 'اکسسوری', 'جواهرات'];
// «با این ست کنید»: another kind of jewel first (a ring next to earrings), same collection before others, ready before made.
function styleWith(items, p, n = 4) {
  const score = o => (o.type !== p.type ? 2 : 0) + (p.collection && o.collection === p.collection ? 1.5 : 0) + (JEWEL.includes(o.category) ? 1 : 0) + (o.availability === 'available' ? 0.5 : 0);
  return items.filter(o => o.id !== p.id).sort((a, b) => score(b) - score(a) || a.order - b.order).slice(0, n);
}
const POLICY_NAMES = { packaging: 'بسته‌بندی', shipping: 'ارسال', exchange: 'تعویض و بازگشت', services: 'خدمات پس از خرید' };
const firstLine = s => { const m = String(s).match(/^[^.؛!؟]*[.؛!؟]?/); return (m ? m[0] : String(s)).trim(); };

// «از تور تا نقره» (decision 37, after a 21st.dev sticky-content idea): the steps' text on one side, the photos on the
// other; scrolling changes the step and the next photo opens over the last one like a curtain. A step whose photo has
// not been added in the app yet shows its number on a sand panel; the photo replaces it by itself when it comes.
// «A Signature in Silver»: three pictures of one height side by side (Inspiration, Design, Expression), no arrows, no steps.
// Photos Servin adds in the app (slot «process») come first, then site.json → brand.signature.
function signature() {
  const G = B().signature || {}, app = ((S.brand || {}).process || []).map(x => x.url);
  const items = (G.items || []).map((x, i) => ({ ...x, photo: app[i] || x.photo })).filter(x => x.photo).slice(0, 3);
  if (items.length < 3) return '';
  return `<section class="s sig">
    <div class="sig-head"><h2 class="serif" lang="en" dir="ltr">${esc(G.title || 'A Signature in Silver')}</h2>
      ${G.lead ? `<p class="sig-lead">${esc(G.lead)}</p>` : ''}${G.text ? `<p class="sig-text">${esc(G.text)}</p>` : ''}</div>
    <div class="sig-row">${items.map(x => `<figure class="sig-fig">${img(x.photo, x.alt || x.label || '', 'sig-img')}<figcaption class="serif" lang="en" dir="ltr">${esc(x.label || '')}</figcaption></figure>`).join('')}</div>
  </section>`;
}
function muse() {
  const M = B().muse || {}, items = (M.items || []).filter(x => x && x.photo);
  if (items.length < 4) return '';
  return `<section class="s muse">
    <div class="sig-head"><h2 class="serif" lang="en" dir="ltr">${esc(M.title || 'The Muse')}</h2>${M.lead ? `<p class="sig-text">${esc(M.lead)}</p>` : ''}</div>
    <div class="muse-grid">${items.map(x => `<figure class="muse-fig">${img(x.photo, x.alt || '', 'muse-img')}</figure>`).join('')}</div>
  </section>`;
}
function processStory() {
  const P = (B().process || []).filter(x => x && x.title);
  if (!P.length) return '';
  return `<section class="story bleed" data-story style="--n:${P.length}">
    <div class="story-in">
      <div class="story-media">${P.map((x, i) => `<figure class="story-pic" data-k="${i}" style="z-index:${i + 1}">${x.photo ? img(x.photo, x.title, 'story-img')
        : `<span class="story-ph" aria-hidden="true"><b class="serif">${faDigits(i + 1)}</b></span>`}</figure>`).join('')}</div>
      <div class="story-text">
        <h2 class="story-h">از تور تا نقره</h2>
        <ol class="story-steps">${P.map((x, i) => `<li class="${i ? '' : 'on'}" data-k="${i}"><span class="story-n">${faDigits(i + 1)} از ${faDigits(P.length)}</span><b>${esc(x.title)}</b>${x.text ? `<p>${esc(x.text)}</p>` : ''}</li>`).join('')}</ol>
      </div>
    </div>
  </section>`;
}
// Scroll → step: s goes 0 … n−1 over the section; photo k opens as s passes k−1 → k; the nearest step's text shows.
function driveStory() {
  const st = $('[data-story]'); if (!st) return;
  const pics = st.querySelectorAll('.story-pic'), steps = st.querySelectorAll('.story-steps li'), n = pics.length;
  const inner = st.firstElementChild, top = parseFloat(getComputedStyle(inner).top) || 0;
  const r = st.getBoundingClientRect(), run = Math.max(1, r.height - inner.clientHeight);
  const s = Math.min(1, Math.max(0, (top - r.top) / run)) * (n - 1);
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  pics.forEach((el, k) => { const o = k ? Math.min(1, Math.max(0, s - (k - 1))) : 1;
    el.style.setProperty('--o', still ? (Math.round(s) >= k ? 1 : 0) : o.toFixed(4)); });
  const on = Math.min(n - 1, Math.round(s));
  steps.forEach((el, k) => el.classList.toggle('on', k === on));
}

function lifeGallery(top) {
  const life = (B().style || []).filter(x => x && x.photo).slice(0, 3).map(x => ({ src: x.photo, cap: x.caption || '' }));
  const worn = top.filter(p => p.photos.length).map(p => ({ src: p.photos[p.photos.length > 1 ? 1 : 0], small: p.small[p.photos.length > 1 ? 1 : 0], p }));
  const mid = life.length ? [...life, ...worn.splice(0, 3 - life.length)] : worn.splice(0, 3), sides = worn.slice(0, 10);
  if (mid.length < 3 || sides.length < 4) return '';
  const fig = (x, cls = '') => x.p
    ? `<a class="lg-fig ${cls}" href="#/p/${encodeURIComponent(x.p.id)}">${img(x.small || x.src, x.p.title, 'lg-img')}<span class="lg-cap">${esc(x.p.title)}</span></a>`
    : `<figure class="lg-fig ${cls}">${img(x.src, x.cap, 'lg-img')}${x.cap ? `<figcaption class="lg-cap">${esc(x.cap)}</figcaption>` : ''}</figure>`;
  const a = sides.filter((_, i) => i % 2 === 0), c = sides.filter((_, i) => i % 2 === 1);
  return `<section class="s life"><div class="s-head"><h2>${life.length ? 'در زندگی واقعی' : 'نگاه نزدیک‌تر'}</h2></div>
    <div class="lg">
      <div class="lg-col">${a.map(x => fig(x)).join('')}</div>
      <div class="lg-col lg-mid">${mid.map(x => fig(x, 'mid')).join('')}</div>
      <div class="lg-col">${c.map(x => fig(x)).join('')}</div>
    </div></section>`;
}

function home() {
  const b = B(), cats = categoriesOf(S.items), top = featured(S.items), best = top.find(p => p.photos.length);
  const works = top.slice(0, 8);
  // 1–2. One full-bleed photo, the brand line over it, one way in.
  const heroPic = b.hero ? img(b.hero, b.heroAlt || 'سین‌ژین روی مدل', 'h-img') : best ? photo(best, 0, 'h-img') : '';
  // Entrance (decision 37, after a 21st.dev idea): the photo starts in a thin gold frame between the two halves of the
  // brand line; scrolling opens it to the full screen. Then the Persian line and the two ways in.
  let h = heroPic ? `<section class="stage bleed" data-stage>
      <div class="stage-in">
        <div class="stage-media">${heroPic}</div>
        <span class="stage-frame" aria-hidden="true"><i></i><i></i><i></i><i></i></span>
        <h1 class="sr">Softness, made permanent.</h1>
        <p class="stage-t up serif" lang="en" dir="ltr" aria-hidden="true">Softness,</p>
        <p class="stage-t down serif" lang="en" dir="ltr" aria-hidden="true">made permanent.</p>
      </div>
    </section>
    <section class="intro">
      <p class="intro-line">از لطافت تا ماندگاری.</p>
      <p class="intro-sub">بافت‌هایی الهام‌گرفته از گذشته، در قالب جواهراتی برای امروز.</p>
      <div class="intro-actions"><a class="btn primary" lang="en" dir="ltr" href="#/collection/ashna">Discover ASHNA</a><a class="link" href="#/custom">سفارش اختصاصی</a></div>
    </section>`
    : `<section class="hero"><div class="hero-text"><h1 class="serif" lang="en" dir="ltr">Softness, made permanent.</h1>
      <p class="lead">از لطافت تا ماندگاری. بافت‌هایی الهام‌گرفته از گذشته، در قالب جواهراتی برای امروز.</p>
      <div class="actions"><a class="btn primary" href="#/shop">مشاهده و خرید محصولات</a><a class="link" href="#/custom">سفارش اختصاصی</a></div></div>
      <div class="hero-art" aria-hidden="true">${LOGO}</div></section>`;
  // 2. Servin (1405/09/10): «A Signature in Silver», three pictures side by side — inspiration, design, expression.
  h += signature();
  // 3. Straight to buying: the Ashna pieces with their prices (all chosen pieces until the collection exists in the app).
  const ashIds = new Set(ashnaItems().map(p => p.id)), ashItems = top.filter(p => ashIds.has(p.id));
  const show = ashItems.length ? ashItems.slice(0, 8) : works;
  h += `<section class="s"><div class="s-head"><h2${ashItems.length ? ' class="serif" lang="en" dir="ltr"' : ''}>${ashItems.length ? 'ASHNA' : 'منتخب'}</h2><a class="link" href="${ashItems.length ? '#/collection/ashna' : '#/shop'}">${ashItems.length ? 'همهٔ قطعه‌های آشنا' : 'همهٔ محصولات'}</a></div>
      ${show.length ? `<div class="rail">${show.map(card).join('')}</div>` : empty('هنوز قطعه‌ای روی سایت نیست.')}</section>`;
  // 4. The Muse (Servin's references, with their owners' permission): art is why the pieces are different.
  h += muse();
  // 5. Kinds of pieces, as photos.
  if (cats.length > 1) h += `<section class="s"><div class="s-head"><h2>دسته‌ها</h2></div><div class="rail tiles">${cats.map(c => {
      const p = top.find(x => x.category === c.name && x.photos.length);
      return `<a class="tile" href="${shopHash({ cat: c.slug })}">${p ? photo(p, 0, 'tile-img', true) : `<span class="tile-img nophoto">${mark()}</span>`}<span class="tile-name">${esc(c.name)}</span></a>`; }).join('')}</div></section>`;
  // 7. In real life (after a 21st.dev sticky gallery): on wide screens the middle column (Servin's «در زندگی واقعی»
  // photos) stays while the two outer columns of worn pieces scroll past; on phones two plain columns. Pieces link to
  // their page. Until her photos come, the middle column uses pieces too.
  h += lifeGallery(top);
  // 8. Made for you.
  h += `<section class="mfy bleed"><div class="mfy-in"><h2>ساخته‌شده برای شما</h2>
      <p>نوع قطعه، سایز، سنگ و جزئیات را خودتان انتخاب کنید.</p><a class="btn primary" href="#/custom">سفارش اختصاصی</a></div></section>`;
  // 9. Buying from Seenzhin: only what Servin switched on, one line each.
  const pol = ['packaging', 'shipping', 'exchange', 'services'].filter(k => S.policy[k]);
  if (pol.length || b.packaging) h += `<section class="s xp">${b.packaging ? `<div class="xp-media">${img(b.packaging, 'بسته‌بندی سین‌ژین', 'xp-img')}</div>` : ''}
      <ul class="xp-list">${pol.map(k => `<li><b>${POLICY_NAMES[k]}</b><span>${esc(firstLine(S.policy[k]))}</span></li>`).join('')}</ul></section>`;
  return h;
}

function shop(q) {
  const cats = categoriesOf(S.items);
  const list = filterItems(S.items, q);
  const chip = (label, next, on) => `<a class="chip ${on ? 'on' : ''}" href="${shopHash({ ...q, ...next })}" ${on ? 'aria-current="true"' : ''}>${label}</a>`;
  const seg = [['', 'همه'], ['available', 'موجود'], ['made-to-order', 'سفارشی']]
    .map(([v, t]) => `<a href="${shopHash({ ...q, avail: v })}" class="${(q.avail || '') === v ? 'on' : ''}" ${(q.avail || '') === v ? 'aria-current="true"' : ''}>${t}</a>`).join('');
  return `${crumbs([['خانه', '#/'], [q.cat ? catName(q.cat) : 'همهٔ قطعه‌ها']])}
    <h1>${esc(q.cat ? catName(q.cat) : 'همهٔ قطعه‌ها')}</h1>
    <form class="tools" data-shopform role="search">
      <label class="search">${icon('search')}<input type="search" name="q" value="${esc(q.q || '')}" placeholder="جست‌وجو در فروشگاه" aria-label="جست‌وجو در فروشگاه" enterkeyhint="search"></label>
    </form>
    ${cats.length > 1 ? `<div class="chips">${chip('همه', { cat: '' }, !q.cat)}${cats.map(c => chip(esc(c.name), { cat: c.slug }, q.cat === c.slug)).join('')}</div>` : ''}
    <div class="bar">
      <nav class="seg" aria-label="وضعیت">${seg}</nav>
      <label class="select"><span class="sr">ترتیب</span><select name="sort" aria-label="ترتیب" form="sortform" data-sort>
        ${[['new', 'تازه‌ترین'], ['cheap', 'ارزان‌ترین'], ['dear', 'گران‌ترین']].map(([v, t]) => `<option value="${v}" ${(q.sort || 'new') === v ? 'selected' : ''}>${t}</option>`).join('')}
      </select></label>
    </div>
    <p class="count" aria-live="polite">${faDigits(list.length)} قطعه</p>
    ${list.length ? grid(list) : empty('قطعه‌ای با این انتخاب پیدا نشد.', `<a class="btn" href="#/shop">پاک کردن فیلترها</a>`)}`;
}

function product(id) {
  const p = S.items.find(x => x.id === id);
  if (!p) return notfound('این قطعه روی سایت نیست؛ شاید فروخته شده یا برداشته شده است.');
  signal('view', p.id);
  const ch = choiceOf(p, S.choice[p.id]);
  const msg = orderMessage(p, pageUrl(p.id), ch);
  const saved = S.saved.has(p.id);
  const rel = JEWEL.includes(p.category) ? styleWith(S.items, p) : related(S.items, p);
  const meta = [p.type || p.category, p.material === 'نقره' ? 'نقرهٔ ۹۲۵' : p.material, p.weight ? `${iso(fmtDec(p.weight))} گرم` : ''].filter(Boolean).join('، ');
  const wa = waLink(S.site.whatsapp, msg);
  // One main action, named for what it does; on phones it sits in a bar with the price (always in reach).
  // A size must be chosen first: the button then points to the sizes instead of sending a message without one.
  const shopOpen = S.terms.open && ch.price;
  const main = shopOpen ? `<button class="btn primary" ${ch.needSize ? 'data-needsize' : `data-addcart="${esc(p.id)}"`}>${icon('bag')}<span>افزودن به سبد</span></button>`
    : wa && ch.needSize ? `<button class="btn primary" data-needsize>${icon('chat')}<span>سفارش در واتس‌اپ</span></button>`
    : wa ? `<a class="btn primary" href="${wa}" target="_blank" rel="noopener" data-signal="ask">${icon('chat')}<span>سفارش در واتس‌اپ</span></a>`
    : S.site.instagram ? `<button class="btn primary" data-dm="${esc(msg)}">${icon('insta')}<span>سفارش در اینستاگرام</span></button>` : '';
  const second = shopOpen && wa ? `<a class="btn" href="${wa}" target="_blank" rel="noopener" data-signal="ask">${icon('chat')}<span>پرسش در واتس‌اپ</span></a>`
    : wa && S.site.instagram ? `<button class="btn" data-dm="${esc(msg)}">${icon('insta')}<span>پیام در اینستاگرام</span></button>` : '';
  return `${crumbs([['خانه', '#/'], [p.category || 'فروشگاه', shopHash({ cat: p.category ? (categoriesOf(S.items).find(c => c.name === p.category) || {}).slug : '' })], [p.title]])}
    <div class="pdp">
      <div class="gallery" data-gallery>
        <div class="slides" tabindex="0" aria-label="عکس‌های ${esc(p.title)}">${(p.photos.length ? p.photos : [null]).map((_, i) => `<figure class="slide">${photo(p, i, 'slide-img')}</figure>`).join('')}</div>
        ${p.photos.length > 1 ? `<div class="thumbs">${p.photos.map((_, i) => `<button class="thumb ${i ? '' : 'on'}" data-slide="${i}" aria-label="عکس ${faDigits(i + 1)}">${photo(p, i, '', true)}</button>`).join('')}</div>` : ''}
      </div>
      <div class="info">
        <h1>${esc(p.title)}</h1>
        ${meta ? `<p class="meta">${meta}</p>` : ''}
        ${collLink(p)}
        <p class="price big" ${ch.price ? `data-roll="${ch.price}"` : ''}>${ch.price ? toman(ch.price) : 'تماس بگیرید'}</p>
        <p class="avail ${p.availability}"><i aria-hidden="true"></i>${AVAIL[p.availability].name}<span>${AVAIL[p.availability].hint}</span></p>
        ${p.desc ? `<p class="desc">${esc(p.desc)}</p>` : ''}
        ${optionsPick(p, ch)}
        <div class="actions buy">${main}${second}</div>
        <div class="actions small">
          <button class="btn ghost save-btn ${saved ? 'on' : ''}" data-save="${esc(p.id)}" aria-pressed="${saved}">${icon('heart')}<span>${saved ? 'ذخیره شد' : 'ذخیره'}</span></button>
          <button class="btn ghost" data-share>${icon('share')}<span>اشتراک</span></button>
        </div>
        ${askBox(p)}
        <details class="more" open><summary><span>مشخصات</span></summary>
          <dl class="specs">${specs(p).map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>
          </details>
        <details class="more"><summary><span>ارسال، تعویض و خدمات</span></summary>
          ${['shipping', 'exchange', 'services', 'packaging'].some(k => S.policy[k])
            ? `<dl class="promises">${['shipping', 'exchange', 'services', 'packaging'].filter(k => S.policy[k]).map(k => `<div><dt>${POLICY_NAMES[k]}</dt><dd>${esc(S.policy[k])}</dd></div>`).join('')}</dl>`
            : `<p>${esc(S.site.shipping || 'ارسال به سراسر ایران؛ هزینهٔ ارسال هنگام خرید حساب می‌شود.')}</p>`}
          <p><a class="link" href="#/care">راهنمای نگهداری</a></p></details>
      </div>
    </div>
    ${main ? `<div class="buybar" role="region" aria-label="سفارش"><span class="price">${ch.price ? shortPrice(ch.price) : 'تماس بگیرید'}</span>${main}</div>` : ''}
    ${rel.length ? `<section class="section"><h2 class="section-title">${JEWEL.includes(p.category) ? 'با این ست کنید' : 'قطعه‌های دیگر'}</h2>${grid(rel)}</section>` : ''}`;
}

// ---------- buying options, collections, Mix & Match (decision 33) ----------
const collOf = id => S.collections.find(c => c.id === id) || null;
function collLink(p) { const c = collOf(p.collection); return c ? `<a class="coll-link" href="#/collection/${encodeURIComponent(c.id)}">از مجموعهٔ <span lang="en">${esc(collParts(c).en || collParts(c).fa)}</span></a>` : ''; }
// Single or pair (earrings with a single price), size (with «ready»), and the preparation time when it applies.
function optionsPick(p, ch) {
  let h = '';
  if (p.single) h += `<fieldset class="opt"><legend>چطور می‌خواهید؟</legend><div class="radios" role="radiogroup">
      ${[['pair', 'جفت', p.price], ['single', 'لنگهٔ تک', p.single]].map(([k, n, pr]) => `<label class="radio"><input type="radio" name="opt-kind" value="${k}" data-pick="${esc(p.id)}" ${ch.kind === k ? 'checked' : ''}><span>${n}${pr ? `<small>${shortPrice(pr)}</small>` : ''}</span></label>`).join('')}</div></fieldset>`;
  if (p.sizes.length) {
    const ring = p.type === 'انگشتر' && p.sizes.every(z => /^\d{2}$/.test(z.v) && +z.v >= 40 && +z.v <= 75);
    h += `<fieldset class="opt" id="sizes"><legend>سایز${ch.needSize && S.choice[p.id] && S.choice[p.id].tried ? ' <span class="err">سایز را انتخاب کنید</span>' : ''}</legend><div class="radios" role="radiogroup">
      ${p.sizes.map(z => `<label class="radio"><input type="radio" name="opt-size" value="${esc(z.v)}" data-pick="${esc(p.id)}" ${ch.size === z.v ? 'checked' : ''}><span>${esc(faDigits(z.v))}<small>${z.ready ? 'آماده' : 'ساخته می‌شود'}</small></span></label>`).join('')}</div>
      ${ring ? `<details class="guide"><summary>سایزم را از کجا بدانم؟</summary><p>یک نخ را دور انگشت (کمی پایین‌تر از بند) بپیچید و طولش را با خط‌کش بخوانید؛ عدد به میلی‌متر همان سایز است، مثلاً ۵۴ میلی‌متر = سایز ۵۴. بین دو سایز، بزرگ‌تر را انتخاب کنید. اگر مطمئن نیستید، پیام بدهید.</p></details>` : ''}</fieldset>`;
  }
  if (ch.made) h += `<p class="prep">${prepText(S.prep)}؛ پیش از پرداخت هماهنگ می‌شود.</p>`;
  const mixN = p.single ? mixable(S.items, p.collection).length : 0;
  if (mixN >= 2) h += `<a class="link mix-link" href="#/mix?a=${encodeURIComponent(p.id)}${p.collection ? '&c=' + encodeURIComponent(p.collection) : ''}">جفت خودت را بساز: این را با یک گوشوارهٔ دیگر ترکیب کن</a>`;
  return h;
}
function collections() {
  const live = S.collections.filter(c => c.status === 'live'), soon = S.collections.filter(c => c.status === 'soon');
  const cover = c => { const p = S.items.find(x => x.collection === c.id && x.photos.length); return p ? photo(p, 0, 'coll-img', true) : `<span class="coll-img nophoto">${mark()}</span>`; };
  const card = c => `<a class="coll-card ${c.status === 'soon' ? 'is-soon' : ''}" href="#/collection/${encodeURIComponent(c.id)}">${cover(c)}<span class="coll-txt"><b>${esc(c.name)}</b>${c.status === 'soon' ? '<span class="soon">به‌زودی</span>' : `<small>${faDigits(S.items.filter(x => x.collection === c.id).length)} قطعه</small>`}${c.desc ? `<span class="muted">${esc(c.desc)}</span>` : ''}</span></a>`;
  if (!S.collections.length) return `${crumbs([['خانه', '#/'], ['کالکشن‌ها']])}${empty('هنوز کالکشنی منتشر نشده است.', `<a class="btn" href="#/shop">مشاهدهٔ فروشگاه</a>`)}`;
  return `${crumbs([['خانه', '#/'], ['کالکشن‌ها']])}<h1>کالکشن‌ها</h1><div class="colls">${[...live, ...soon].map(card).join('')}</div>`;
}
// Decision 41: each collection is a tab — ASHNA, JEWELRY, OBJECTS, then Servin's own. ASHNA also shows
// «A Signature in Silver» (decision 39) before its pieces.
function collection(id) {
  const c = collOf(id) || (id === 'ashna' ? S.collections.find(isAshna) : null); if (!c) return notfound('این مجموعه پیدا نشد.');
  const ash = isAshna(c), list = featured(S.items.filter(x => x.collection === c.id || (ash && isAshna(collOf(x.collection))))), mixN = mixable(S.items, c.id).length;
  const { en, fa } = collParts(c);
  return `${crumbs([['خانه', '#/'], [en || fa]])}
    <header class="coll-head">${en ? `<h1 class="serif coll-en" lang="en">${esc(en)}</h1>${fa ? `<p class="coll-fa">${esc(fa)}</p>` : ''}` : `<h1>${esc(fa)}</h1>`}
      ${c.desc ? `<p class="lead">${esc(c.desc)}</p>` : ''}
      ${mixN >= 2 ? `<a class="btn" href="#/mix?c=${encodeURIComponent(c.id)}">جفت خودت را بساز</a>` : ''}</header>
    ${ash ? signature() : ''}
    ${ash && list.length ? `<h2 class="section-title coll-buy">قطعه‌های آشنا</h2>` : ''}
    ${c.status === 'soon' && !list.length ? empty('این مجموعه به‌زودی منتشر می‌شود.', `<a class="btn" href="#/shop">دیدن قطعه‌های موجود</a>`) : list.length ? grid(list) : empty('قطعه‌های این مجموعه به‌زودی روی سایت می‌آیند.', `<a class="btn" href="#/shop">دیدن قطعه‌های موجود</a>`)}`;
}
// Two different single earrings, one for each ear; the price is the two singles together.
function mix(q) {
  const list = mixable(S.items, q.c || '');
  const a = list.find(x => x.id === q.a) || null, b = list.find(x => x.id === q.b) || null, slot = S.mix.slot;
  const c = collOf(q.c);
  const head = crumbs([['خانه', '#/'], ...(c ? [['کالکشن‌ها', '#/collections'], [c.name, '#/collection/' + encodeURIComponent(c.id)]] : []), ['جفت خودت را بساز']]);
  if (list.length < 2) return `${head}${empty('برای ساختن جفت، دست‌کم دو گوشواره‌ای که تکی فروخته می‌شوند لازم است.', `<a class="btn" href="#/shop">مشاهدهٔ فروشگاه</a>`)}`;
  const ear = (k, p, name) => `<button class="ear ${slot === k ? 'on' : ''}" data-mixslot="${k}" aria-pressed="${slot === k}">${p ? photo(p, 0, 'ear-img', true) : `<span class="ear-img empty">${mark()}</span>`}
    <span class="ear-txt"><small>${name}</small><b>${p ? esc(p.title) : 'انتخاب کنید'}</b>${p ? `<small>${shortPrice(p.single)}</small>` : ''}</span></button>`;
  const same = a && b && a.id === b.id, both = a && b && !same;
  const msg = both ? mixMessage(a, b, location.href) : '';
  return `${head}<h1>جفت خودت را بساز</h1>
    <p class="lead">برای هر گوش یک گوشوارهٔ تک انتخاب کنید؛ قیمت، جمع دو لنگه است.</p>
    <div class="ears">${ear('a', a, 'گوش راست')}${ear('b', b, 'گوش چپ')}</div>
    ${same ? `<p class="prep">هر دو لنگه یکی است؛ <a class="link" href="#/p/${encodeURIComponent(a.id)}">جفت همین را ببینید</a>.</p>` : ''}
    ${both ? `<div class="mix-total"><span>جمع</span><b class="price">${toman(mixTotal(a, b))}</b></div>
      ${[a, b].some(p => p.availability === 'made-to-order') ? `<p class="prep">${prepText(S.prep)}؛ پیش از پرداخت هماهنگ می‌شود.</p>` : ''}
      ${S.terms.open ? `<div class="actions"><button class="btn primary" data-addmix="${esc(a.id)}|${esc(b.id)}">${icon('bag')}<span>افزودن هر دو به سبد</span></button></div>` : `<div class="done mix-send">${contactButtons(msg)}</div>`}` : ''}
    <h2 class="section-title">انتخاب برای ${slot === 'a' ? 'گوش راست' : 'گوش چپ'}</h2>
    <div class="mix-list">${list.map(p => `<button class="mix-item ${(slot === 'a' ? a : b) && (slot === 'a' ? a : b).id === p.id ? 'on' : ''}" data-mixpick="${esc(p.id)}">${photo(p, 0, 'mix-img', true)}<span><b>${esc(p.title)}</b><small>${shortPrice(p.single)}</small></span></button>`).join('')}</div>`;
}

// «Leave your number»: the request goes straight to Servin's inbox in the app (contract §2, buy/question); the
// WhatsApp/Instagram buttons stay as they are, and the same text is offered after sending in case the server is out of reach.
function askBox(p) {
  const a = S.ask[p.id] || {}, f = a.f || { type: 'buy' }, e = a.errors || {};
  const err = k => e[k] ? `<p class="err" id="ask-err-${k}">${esc(e[k])}</p>` : '';
  const inv = k => e[k] ? `aria-invalid="true" aria-describedby="ask-err-${k}"` : '';
  const inner = a.message
    ? (a.sent === 'ok'
      ? `<div class="done" role="status"><h2>درخواست به سین‌ژین رسید</h2><p>${a.f.type === 'question' ? 'پاسخ را' : 'برای هماهنگی خرید'} به‌زودی با ${/^[+0-9۰-۹٠-٩\s\-()]+$/.test(String(a.f.contact || '').trim()) ? 'شماره‌ای که گذاشتید' : 'اینستاگرام شما'} ${a.f.type === 'question' ? 'می‌دهیم' : 'تماس می‌گیریم'}.</p><button class="btn ghost" data-asknew="${esc(p.id)}">درخواست دیگر</button></div>`
      : `<div class="done" role="status">${sentNote(a.sent)}<pre class="msg">${esc(a.message)}</pre>${contactButtons(a.message, { compact: true })}<button class="btn ghost" data-asknew="${esc(p.id)}">درخواست دیگر</button></div>`)
    : `<form class="form ask-form" data-ask="${esc(p.id)}" novalidate>
        <div class="radios" role="radiogroup" aria-label="نوع درخواست">${Object.entries(ASK_TYPES).map(([k, v]) => `<label class="radio"><input type="radio" name="type" value="${k}" ${f.type === k ? 'checked' : ''}><span>${v}</span></label>`).join('')}</div>
        <label class="field"><span>نام</span><input name="name" autocomplete="name" value="${esc(f.name || '')}" ${inv('name')}>${err('name')}</label>
        <label class="field"><span>شمارهٔ تماس یا اینستاگرام</span><input name="contact" dir="ltr" autocapitalize="off" autocomplete="tel" value="${esc(f.contact || '')}" placeholder="0912… یا @" ${inv('phone')}>${err('phone')}</label>
        <label class="field"><span>${f.type === 'question' ? 'سؤال شما' : 'توضیح (اختیاری)'}</span><textarea name="note" rows="2" ${inv('note')}>${esc(f.note || '')}</textarea>${err('note')}</label>
        <button class="btn primary wide" type="submit">فرستادن به سین‌ژین</button>
      </form>`;
  return `<details class="more ask" ${a.open || a.message || a.errors ? 'open' : ''} data-askbox="${esc(p.id)}"><summary><span>شماره بگذارید؛ سین‌ژین تماس می‌گیرد</span></summary>${inner}</details>`;
}

// What happened to the request: reached the app, still sending, or message only (always offered as well).
function sentNote(st) {
  if (st === 'ok') return '<h2>درخواست به سین‌ژین رسید</h2><p>به‌زودی با شما تماس می‌گیریم. اگر عکس نمونه دارید، با یکی از راه‌های زیر بفرستید.</p>';
  if (st === 'sending') return '<h2>در حال فرستادن…</h2><p>هم‌زمان می‌توانید با یکی از راه‌های زیر پیام بدهید.</p>';
  return '<h2>پیام آماده است</h2><p>با یکی از راه‌های زیر بفرستید.</p>';
}
function custom() {
  const f = S.form, e = S.form._errors || {};
  const radios = (name, list) => `<div class="radios" role="radiogroup">${list.map(v => `<label class="radio"><input type="radio" name="${name}" value="${esc(v)}" ${f[name] === v ? 'checked' : ''}><span>${esc(v)}</span></label>`).join('')}</div>`;
  const err = k => e[k] ? `<p class="err" id="err-${k}">${esc(e[k])}</p>` : '';
  const result = S.form._message;
  return `${crumbs([['خانه', '#/'], ['سفارش اختصاصی']])}
    <h1>ساخته‌شده برای شما</h1><p class="serif en-sub" lang="en" dir="ltr">Made for You</p>
    <p class="lead">نوع قطعه، سایز، سنگ و جزئیات دلخواه و حدود بودجه را بگویید؛ سین‌ژین قیمت برآوردی و زمان ساخت را اعلام می‌کند.</p>
    <ol class="steps">
      <li><b>طرح و برآورد</b><span>دربارهٔ طرح، فلز و اندازه گفتگو می‌کنیم و قیمت برآوردی را می‌گوییم.</span></li>
      <li><b>بیعانه</b><span>با پرداخت بیعانه، قیمت فلز همان روز ثابت می‌شود.</span></li>
      <li><b>ساخت</b><span>بیعانه فقط پیش از شروع ساخت برمی‌گردد.</span></li>
      <li><b>تحویل و تسویه</b><span>قیمت نهایی با وزن واقعی قطعه.</span></li>
    </ol>
    ${result ? `<div class="done" role="status"><div class="burst" aria-hidden="true">${mark()}</div>${sentNote(S.form._sent)}<pre class="msg">${esc(result)}</pre>${contactButtons(result)}<button class="btn ghost" data-newcustom>ویرایش درخواست</button></div>` : `
    <form class="form" data-custom novalidate>
      <fieldset><legend>چه چیزی بسازیم؟</legend>${radios('kind', CUSTOM_KINDS)}${err('kind')}</fieldset>
      <fieldset><legend>فلز</legend>${radios('metal', CUSTOM_METALS)}</fieldset>
      <fieldset><legend>سنگ</legend>${radios('stone', CUSTOM_STONES)}</fieldset>
      <label class="field"><span>سایز (اختیاری)</span><input name="size" value="${esc(f.size || '')}" placeholder="مثلاً انگشتر ۵۴، یا طول گردنبند ۴۵ سانتی‌متر"></label>
      <fieldset><legend>بودجهٔ تقریبی</legend>${radios('budget', CUSTOM_BUDGETS)}</fieldset>
      <label class="field"><span>طرحی که در ذهن دارید</span><textarea name="idea" rows="4" placeholder="مثلاً: گوشوارهٔ نقره با نقش انار، اندازهٔ متوسط" ${e.idea ? 'aria-invalid="true" aria-describedby="err-idea"' : ''}>${esc(f.idea || '')}</textarea>${err('idea')}</label>
      <label class="field"><span>تا چه زمانی لازم دارید؟ (اختیاری)</span><input name="when" value="${esc(f.when || '')}" placeholder="مثلاً: تا اواخر بهمن"></label>
      <div class="row">
        <label class="field"><span>نام</span><input name="name" autocomplete="name" value="${esc(f.name || '')}" ${e.name ? 'aria-invalid="true" aria-describedby="err-name"' : ''}>${err('name')}</label>
        <label class="field"><span>شمارهٔ تماس</span><input name="phone" type="tel" inputmode="tel" autocomplete="tel" dir="ltr" value="${esc(f.phone || '')}" placeholder="0912…" ${e.phone ? 'aria-invalid="true" aria-describedby="err-phone"' : ''}>${err('phone')}</label>
        <label class="field"><span>اینستاگرام (اختیاری)</span><input name="insta" dir="ltr" autocapitalize="off" value="${esc(f.insta || '')}" placeholder="@"></label>
      </div>
      <p class="muted">عکس نمونه را بعد از ارسال پیام، در همان گفتگو بفرستید.</p>
      <div class="submitbar"><button class="btn primary wide" type="submit" data-cta>${ctaLabel(f)}</button></div>
    </form>`}`;
}

// The button says what will be asked for, built from the choices so far.
function ctaLabel(f) {
  if (!f.kind) return 'آماده کردن پیام';
  const metal = f.metal && f.metal !== 'هنوز نمی‌دانم' ? ' ' + f.metal : '';
  return `درخواست ${f.kind}${metal}`;
}

function saved() {
  const list = S.items.filter(p => S.saved.has(p.id));
  return `${crumbs([['خانه', '#/'], ['ذخیره‌ها']])}<h1>ذخیره‌ها</h1>
    ${list.length ? grid(list) : empty('هنوز قطعه‌ای ذخیره نکرده‌اید. با قلب روی هر قطعه، آن را اینجا نگه دارید.', `<a class="btn" href="#/shop">مشاهدهٔ فروشگاه</a>`)}`;
}

// ---------- customer account (decision 32) ----------
// Signed out: «ورود» or «ثبت‌نام». Signed in: details, edit, password, sign out; orders come with the shop (stage 4).
function account() {
  const a = S.acct, e = a.errors || {}, f = a.f || {};
  const err = k => e[k] ? `<p class="err" id="ae-${k}">${esc(e[k])}</p>` : '';
  const inv = k => e[k] ? `aria-invalid="true" aria-describedby="ae-${k}"` : '';
  const general = e._ ? `<p class="err" role="alert">${esc(e._)}</p>` : '';
  const busy = a.busy ? 'disabled aria-busy="true"' : '';
  const field = (name, label, attrs = '', hint = '') => `<label class="field"><span>${label}</span><input name="${name}" value="${esc(f[name] || '')}" ${attrs} ${inv(name)}>${hint ? `<small class="muted">${hint}</small>` : ''}${err(name)}</label>`;
  const phoneF = field('phone', 'شمارهٔ موبایل', 'type="tel" inputmode="tel" autocomplete="tel" dir="ltr" placeholder="0912…"');
  const pass = (name, label, auto) => `<label class="field"><span>${label}</span><input name="${name}" type="password" autocomplete="${auto}" dir="ltr" ${inv(name)}>${err(name)}</label>`;
  const birth = b => { const p = { y: f.by || b.y, m: f.bm || b.m, d: f.bd || b.d }, sel = (n, ph, opts) => `<select name="${n}" aria-label="${ph}" ${inv('birth')}><option value="">${ph}</option>${opts.map(([v, t]) => `<option value="${v}" ${String(p[n.slice(1)]) === String(v) ? 'selected' : ''}>${t}</option>`).join('')}</select>`;
    const years = []; for (let y = 1405; y >= 1300; y--) years.push([y, faDigits(y)]);
    return `<fieldset class="field"><legend>تاریخ تولد <span class="muted">(اختیاری)</span></legend><div class="birth">
      ${sel('bd', 'روز', Array.from({ length: 31 }, (_, i) => [i + 1, faDigits(i + 1)]))}${sel('bm', 'ماه', MONTHS.map((m, i) => [i + 1, m]))}${sel('by', 'سال', years)}</div>${err('birth')}</fieldset>`; };
  const head = `${crumbs([['خانه', '#/'], ['حساب کاربری']])}`;
  if (a.token && !a.me) return `${head}<div class="loading" aria-busy="true">${mark()}</div>`;
  if (!a.me) {
    const tab = a.tab === 'signup' ? 'signup' : 'login';
    const forgot = a.forgot ? `<div class="done forgot" role="status"><h2>فراموشی رمز</h2><p>به سین‌ژین پیام بدهید؛ یک رمز موقت برایتان فرستاده می‌شود و بعد از ورود می‌توانید آن را عوض کنید.</p>${contactButtons(forgotMessage(cleanPhone(f.phone)), { compact: true })}</div>` : '';
    return `${head}<div class="acct">
      <h1>${tab === 'signup' ? 'ساخت حساب' : 'ورود به حساب'}</h1>
      <p class="lead">برای خرید، پیگیری سفارش‌ها و نگه‌داشتن نشانی.</p>
      <div class="seg" role="tablist" aria-label="ورود یا ثبت‌نام">
        <a href="#/account" role="tab" data-atab="login" aria-selected="${tab === 'login'}" class="${tab === 'login' ? 'on' : ''}">ورود</a>
        <a href="#/account" role="tab" data-atab="signup" aria-selected="${tab === 'signup'}" class="${tab === 'signup' ? 'on' : ''}">ثبت‌نام</a>
      </div>
      ${tab === 'login' ? `<form class="form acct-form" data-acct="login" novalidate>
        ${phoneF}${pass('password', 'رمز', 'current-password')}${general}
        <button class="btn primary wide" type="submit" ${busy}>${a.busy ? 'در حال ورود…' : 'ورود'}</button>
        <button class="btn ghost" type="button" data-forgot>رمز را فراموش کرده‌ام</button>
      </form>${forgot}` : `<form class="form acct-form" data-acct="signup" novalidate>
        ${field('name', 'نام و نام خانوادگی', 'autocomplete="name"')}${phoneF}${birth({ y: '', m: '', d: '' })}
        ${field('email', 'ایمیل <span class="muted">(اختیاری)</span>', 'type="email" autocomplete="email" dir="ltr" inputmode="email"', 'برای بازیابی رمز در آینده.')}
        ${pass('password', 'رمز <span class="muted">(دست‌کم ۸ حرف)</span>', 'new-password')}${general}
        <button class="btn primary wide" type="submit" ${busy}>${a.busy ? 'در حال ساخت حساب…' : 'ساخت حساب'}</button>
      </form>`}
    </div>`;
  }
  const me = a.me, b = birthParts(me.birth);
  const birthText = me.birth ? `${faDigits(b.d)} ${MONTHS[b.m - 1]} ${faDigits(b.y)}` : '—';
  return `${head}<div class="acct">
    <h1>سلام، ${esc(me.name)}</h1>
    ${a.edit ? `<form class="form acct-form" data-acct="profile" novalidate>
        ${field('name', 'نام و نام خانوادگی', 'autocomplete="name"')}${birth(b)}
        ${field('email', 'ایمیل <span class="muted">(اختیاری)</span>', 'type="email" autocomplete="email" dir="ltr" inputmode="email"')}${general}
        <div class="actions"><button class="btn primary" type="submit" ${busy}>ذخیره</button><button class="btn ghost" type="button" data-aedit="0">انصراف</button></div>
      </form>` : `<dl class="specs me">
        <div><dt>شماره</dt><dd dir="ltr">${esc(me.phone)}</dd></div>
        <div><dt>تاریخ تولد</dt><dd>${birthText}</dd></div>
        <div><dt>ایمیل</dt><dd dir="ltr">${esc(me.email || '—')}</dd></div>
      </dl>
      <div class="actions small"><button class="btn ghost" data-aedit="1">ویرایش اطلاعات</button><button class="btn ghost" data-apw="${a.pw ? 0 : 1}">تغییر رمز</button></div>`}
    ${a.pw && !a.edit ? `<form class="form acct-form" data-acct="password" novalidate>
        ${pass('old', 'رمز فعلی', 'current-password')}${pass('password', 'رمز تازه <span class="muted">(دست‌کم ۸ حرف)</span>', 'new-password')}${general}
        <button class="btn primary" type="submit" ${busy}>عوض کردن رمز</button></form>` : ''}
    <section class="section"><h2 class="section-title">سفارش‌های شما</h2>${ordersList()}</section>
    <button class="btn ghost signout" data-signout>خروج از حساب</button>
  </div>`;
}

async function accountSubmit(kind, form) {
  const a = S.acct, d = Object.fromEntries(new FormData(form));
  a.f = { ...a.f, ...d, password: '', old: '' };
  const errors = checkAccount(kind, d);
  if (Object.keys(errors).length) { a.errors = errors; render(); focusError(); return; }
  a.errors = {}; a.busy = true; render();
  const shop = S.site.shop, birth = birthOf(d.by, d.bm, d.bd);
  const res = kind === 'login' ? await callShop(shop, 'shop_login', { p_phone: cleanPhone(d.phone), p_password: d.password })
    : kind === 'signup' ? await callShop(shop, 'shop_signup', { p: { name: d.name.trim(), phone: cleanPhone(d.phone), birth, email: (d.email || '').trim(), password: d.password } })
    : kind === 'profile' ? await callShop(shop, 'shop_update', { p_token: a.token, p: { name: d.name.trim(), birth, email: (d.email || '').trim() } })
    : await callShop(shop, 'shop_password', { p_token: a.token, p_old: d.old, p_new: d.password });
  a.busy = false;
  if (res.error) {
    if (res.error === 'signed out') signOutHere();
    const { field, text } = accountError(res.error); a.errors = { [field || '_']: text }; render(); focusError(); return;
  }
  if (kind === 'login' || kind === 'signup') { a.token = res.data.token; a.me = res.data.me; store.set('token', a.token); a.f = {}; toast(kind === 'signup' ? 'حساب ساخته شد؛ خوش آمدید' : 'خوش آمدید'); S.orders = null; if (a.back) { const b = a.back; a.back = ''; location.hash = b; return; } }
  else if (kind === 'profile') { a.me = res.data; a.edit = false; a.f = {}; toast('اطلاعات ذخیره شد'); }
  else { a.pw = false; toast('رمز عوض شد'); }
  render(); window.scrollTo(0, 0);
}
function signOutHere() { const a = S.acct; a.token = ''; a.me = null; S.orders = null; a.edit = a.pw = false; store.set('token', ''); }
function focusError() { const el = $('.acct [aria-invalid="true"], .acct .err'); if (el) { el.scrollIntoView({ block: 'center', behavior: 'smooth' }); if (el.focus && el.matches('input,select')) el.focus({ preventScroll: true }); } }
// On load: is the saved session still valid?
async function loadAccount() {
  const a = S.acct; a.token = store.get('token', '') || '';
  if (!a.token) return;
  const res = await callShop(S.site.shop, 'shop_me', { p_token: a.token });
  if (res.data) a.me = res.data; else if (res.error === 'signed out') signOutHere(); else a.offline = true;
  if (['account', 'checkout', 'order'].includes(route().page)) render();
}

// ---------- cart, checkout, order (decision 34) ----------
// The cart stays on this device. Paying: card-to-card, then a photo of the receipt; Servin confirms in the app.
async function loadTerms() {
  const res = await callShop(S.site.shop, 'shop_terms', {});
  if (res.data && typeof res.data === 'object') { S.terms = res.data; render(); }
}
async function loadOrders(force) {
  if (!S.acct.token || (S.orders && !force) || loadOrders.busy) return;
  loadOrders.busy = true;
  const res = await callShop(S.site.shop, 'shop_orders', { p_token: S.acct.token });
  loadOrders.busy = false;
  if (res.data) S.orders = res.data; else if (res.error === 'signed out') signOutHere(); else S.orders = S.orders || [];
  render();
}
const lineLabel = l => [l.ch && l.ch.label, l.ch && l.ch.made ? 'ساخته یا آماده می‌شود' : ''].filter(Boolean).join('، ');
function cartPage() {
  const lines = cartLines(S.cart, S.items), ok = lines.filter(l => !l.gone);
  const head = crumbs([['خانه', '#/'], ['سبد خرید']]);
  if (!lines.length) return `${head}${empty('سبد خالی است.', `<a class="btn" href="#/shop">مشاهدهٔ فروشگاه</a>`)}`;
  const t = cartTotals(lines, S.terms, null), sug = suggestion(S.items, lines);
  const row = l => `<div class="cart-row ${l.gone ? 'gone' : ''}">
      <a href="#/p/${encodeURIComponent(l.item.id)}" class="cart-ph">${l.p ? photo(l.p, 0, 'cart-img', true) : `<span class="cart-img nophoto">${mark()}</span>`}</a>
      <div class="cart-txt"><b>${esc(l.p ? l.p.title : 'قطعه')}</b>${l.gone ? '<small class="err">دیگر روی سایت نیست یا قیمتش تغییر کرده؛ بردارید.</small>' : `<small>${esc(lineLabel(l))}</small><span class="price">${toman(l.line)}</span>`}</div>
      <div class="cart-qty">${l.gone ? '' : `<button class="pill" data-cqty="${esc(l.key)}" data-d="-1" aria-label="یکی کمتر" ${l.qty <= 1 ? 'disabled' : ''}>−</button><b>${faDigits(l.qty)}</b><button class="pill" data-cqty="${esc(l.key)}" data-d="1" aria-label="یکی بیشتر" ${l.qty >= 3 ? 'disabled' : ''}>+</button>`}
        <button class="link danger" data-cdel="${esc(l.key)}">حذف</button></div></div>`;
  const msg = ['سلام، می‌خواهم این‌ها را بخرم:', ...ok.map(l => `• ${l.p.title}${l.ch.label ? '، ' + l.ch.label : ''}${l.qty > 1 ? ' × ' + l.qty : ''} (کد ${l.p.id})`)].join('\n');
  return `${head}<h1>سبد خرید</h1>
    <div class="cart">${lines.map(row).join('')}</div>
    <div class="sum"><div><span>جمع قطعه‌ها</span><b>${toman(t.subtotal)}</b></div>
      <p class="muted">هزینهٔ ارسال در قدم بعد، با انتخاب شهر، اضافه می‌شود.${t.freeLeft ? ` با ${toman(t.freeLeft)} خرید بیشتر، ارسال رایگان می‌شود.` : ''}</p>
      ${t.made ? `<p class="prep">${prepText(S.prep)} برای قطعه‌هایی که ساخته یا آماده می‌شوند؛ زمان دقیق پس از پرداخت هماهنگ می‌شود.</p>` : ''}</div>
    ${sug ? `<aside class="suggest"><a href="#/p/${encodeURIComponent(sug.id)}">${photo(sug, 0, 'sug-img', true)}</a><div><small>کنار این سفارش</small><b>${esc(sug.title)}</b><span class="price">${shortPrice(sug.price)}</span>
      <small class="muted">قطعه‌ای آماده و کوچک‌تر از سبد شما</small></div><button class="btn" data-addcart="${esc(sug.id)}">${icon('bag')}<span>افزودن</span></button></aside>` : ''}
    ${S.terms.open ? `<div class="submitbar"><a class="btn primary wide ${canCheckout(lines) ? '' : 'disabled'}" href="#/checkout" ${canCheckout(lines) ? '' : 'aria-disabled="true"'}>ادامه: نشانی و پرداخت</a></div>`
      : `<div class="done"><h2>خرید در سایت فعلاً بسته است</h2><p>همین فهرست را بفرستید تا سین‌ژین هماهنگ کند.</p>${contactButtons(msg)}</div>`}`;
}
function checkout() {
  const head = crumbs([['خانه', '#/'], ['سبد خرید', '#/cart'], ['نشانی و پرداخت']]);
  const lines = cartLines(S.cart, S.items), ok = lines.filter(l => !l.gone);
  if (lines.some(l => l.gone)) return `${head}${empty('سبد تغییر کرده؛ ابتدا قطعه‌های ناموجود یا بدون قیمت را بررسی کنید.', '<a class="btn" href="#/cart">برگشت به سبد</a>')}`;
  if (!ok.length) return `${head}${empty('سبد خالی است.', `<a class="btn" href="#/shop">مشاهدهٔ فروشگاه</a>`)}`;
  if (!S.terms.open) return `${head}${empty('خرید در سایت فعلاً بسته است.', `<a class="btn" href="#/cart">برگشت به سبد</a>`)}`;
  for (const l of ok) signal('checkout', l.p.id);   // decision 37: started paying (once a day per visitor and piece)
  const a = S.acct;
  if (a.token && !a.me) return `${head}<div class="loading" aria-busy="true">${mark()}</div>`;
  if (!a.me) return `${head}<div class="empty">${mark()}<h1>اول وارد شوید</h1><p>برای ثبت سفارش و دیدن وضعیت آن، وارد حساب شوید یا در یک دقیقه حساب بسازید. سبد شما می‌ماند.</p>
    <div class="actions"><a class="btn primary" href="#/account" data-goacct="login">ورود</a><a class="btn" href="#/account" data-goacct="signup">ساخت حساب</a></div></div>`;
  const c = S.co, saved = store.get('addr', {}), f = { region: '', recipient: a.me.name, phone: a.me.phone, city: '', ...saved, ...c.f }, e = c.errors || {};
  if (f.region === 'tehran' && !f.city) f.city = 'تهران';
  const t = cartTotals(lines, S.terms, f.region);
  const err = k => e[k] ? `<p class="err" id="co-${k}">${esc(e[k])}</p>` : '';
  const inv = k => e[k] ? `aria-invalid="true" aria-describedby="co-${k}"` : '';
  const ship = S.terms.ship || {};
  return `${head}<h1>نشانی و پرداخت</h1>
    <form class="form co-form" data-checkout novalidate>
      <fieldset><legend>ارسال به</legend><div class="radios" role="radiogroup">${Object.entries(REGIONS).map(([k, n]) => `<label class="radio"><input type="radio" name="region" value="${k}" ${f.region === k ? 'checked' : ''} ${inv('region')}><span>${n}<small>${ship[k === 'tehran' ? 'tehran' : 'other'] ? shortPrice(ship[k === 'tehran' ? 'tehran' : 'other']) : 'رایگان'}</small></span></label>`).join('')}</div>${err('region')}</fieldset>
      <div class="row">
        <label class="field"><span>نام گیرنده</span><input name="recipient" autocomplete="name" value="${esc(f.recipient || '')}" ${inv('recipient')}>${err('recipient')}</label>
        <label class="field"><span>موبایل گیرنده</span><input name="phone" type="tel" inputmode="tel" autocomplete="tel" dir="ltr" value="${esc(f.phone || '')}" ${inv('phone')}>${err('phone')}</label>
      </div>
      <div class="row">
        <label class="field"><span>شهر</span><input name="city" autocomplete="address-level2" value="${esc(f.city || '')}" ${inv('city')}>${err('city')}</label>
        <label class="field"><span>کد پستی</span><input name="postal" inputmode="numeric" autocomplete="postal-code" dir="ltr" value="${esc(f.postal || '')}" placeholder="۱۰ رقم" ${inv('postal')}>${err('postal')}</label>
      </div>
      <label class="field"><span>نشانی کامل</span><textarea name="address" rows="2" autocomplete="street-address" placeholder="خیابان، کوچه، پلاک، واحد" ${inv('address')}>${esc(f.address || '')}</textarea>${err('address')}</label>
      <fieldset class="gift"><label class="check"><input type="checkbox" name="gift" value="1" ${f.gift ? 'checked' : ''} data-gift><span>این سفارش هدیه است</span></label>
        ${f.gift ? `<label class="field"><span>یادداشت روی کارت هدیه <span class="muted">(اختیاری)</span></span><textarea name="giftNote" rows="2" maxlength="200" placeholder="چند کلمه برای کسی که هدیه را باز می‌کند">${esc(f.giftNote || '')}</textarea></label>
        <p class="muted">قیمت روی بسته نوشته نمی‌شود.</p>` : ''}</fieldset>
      <label class="field"><span>توضیح برای سین‌ژین <span class="muted">(اختیاری)</span></span><textarea name="note" rows="2" placeholder="مثلاً: زمان مناسب تحویل" ${inv('note')}>${esc(f.note || '')}</textarea>${err('note')}</label>
      <div class="sum" aria-live="polite">${ok.map(l => `<div><span>${esc(l.p.title)}${l.ch.label ? `<small>${esc(l.ch.label)}</small>` : ''}${l.qty > 1 ? ` × ${faDigits(l.qty)}` : ''}</span><b>${toman(l.line)}</b></div>`).join('')}
        <div><span>ارسال${f.region ? '، ' + REGIONS[f.region] : ''}</span><b>${t.shipping == null ? 'با انتخاب شهر' : t.shipping ? toman(t.shipping) : 'رایگان'}</b></div>
        <div class="total"><span>جمع پرداخت</span><b>${toman(t.total)}</b></div>
        ${t.made ? `<p class="prep">${prepText(S.prep)} برای قطعه‌های سفارشی یا سایزهای آماده‌نشده؛ پیش از پرداخت این را می‌دانید.</p>` : ''}
        <p class="muted">بعد از ثبت، شمارهٔ کارت سین‌ژین را می‌بینید؛ مبلغ را کارت‌به‌کارت کنید و عکس فیش را بفرستید.</p></div>
      ${e._ ? `<p class="err" role="alert">${esc(e._)}</p>` : ''}
      <div class="submitbar"><button class="btn primary wide" type="submit" ${c.busy ? 'disabled aria-busy="true"' : ''}>${c.busy ? 'در حال ثبت…' : 'ثبت سفارش'}</button></div>
    </form>`;
}
async function checkoutSubmit(form) {
  const c = S.co;
  if (c.busy) return;
  const d = Object.fromEntries(new FormData(form));
  c.f = d;
  const lines = cartLines(S.cart, S.items), errors = checkAddress(d);
  if (!canCheckout(lines)) { c.errors = { _: 'سبد تغییر کرده؛ ابتدا سبد را بررسی کنید.' }; render(); return; }
  if (Object.keys(errors).length) { c.errors = errors; render(); focusFirst('.co-form'); return; }
  c.errors = {}; c.busy = true; render();
  const res = await callShop(S.site.shop, 'shop_order', { p_token: S.acct.token, p: orderPayload(lines, d) });
  c.busy = false;
  if (res.error || !res.data || !res.data.order) {
    if (res.error === 'signed out') { signOutHere(); S.acct.back = '#/checkout'; }
    c.errors = { _: orderError(res.error) }; render(); focusFirst('.co-form'); return;
  }
  const o = res.data.order;
  store.set('addr', { region: d.region, recipient: d.recipient, phone: d.phone, city: d.city, address: d.address, postal: d.postal });
  S.cart = []; saveCart(); c.f = {};
  S.orders = [o, ...(S.orders || []).filter(x => x.id !== o.id)];
  const cartSum = cartTotals(lines, S.terms, d.region).total;
  location.hash = '#/order/' + o.id;
  toast(+o.total !== cartSum ? 'سفارش ثبت شد؛ قیمت با آخرین قیمت قطعه‌ها حساب شد' : 'سفارش ثبت شد');
}
// Decision 38: a custom order's progress, from the link Servin sends. Only the stage, its dates and the expected date.
const TRACK = [['request', 'ثبت شد'], ['deposit', 'بیعانه رسید'], ['making', 'در ساخت'], ['ready', 'آماده'], ['done', 'تحویل شد']];
const TRACK_SAY = { request: 'سفارش ثبت شده و سین‌ژین طرح و قیمت را با شما هماهنگ می‌کند.', deposit: 'بیعانه رسیده؛ ساخت به‌زودی شروع می‌شود.',
  making: 'قطعهٔ شما در کارگاه سین‌ژین در حال ساخت است.', ready: 'قطعهٔ شما آماده است؛ برای تحویل با شما هماهنگ می‌کنیم.', done: 'تحویل شد. امیدواریم با آن حال خوبی داشته باشید.', cancelled: 'این سفارش لغو شده است.' };
function trackPage(token) {
  const head = crumbs([['خانه', '#/'], ['پیگیری سفارش']]);
  const T = S.track || (S.track = {});
  if (T.token !== token) { T.token = token; T.o = undefined;
    callShop(S.site.shop, 'seenzhin_track', { p_token: token }).then(r => { if (T.token !== token) return; T.o = r.error ? (r.error === 'network' ? 'net' : null) : r.data || null; if (route().page === 'track') render(); }); }
  if (T.o === undefined) return `${head}<div class="loading" aria-busy="true">${mark()}</div>`;
  if (T.o === 'net') return `${head}${empty('اتصال برقرار نشد. اینترنت را بررسی کنید و دوباره باز کنید.', `<button class="btn" data-retrack>تلاش دوباره</button>`)}`;
  if (!T.o) return `${head}${empty('این لینک پیگیری پیدا نشد. اگر از پیام سین‌ژین کپی کرده‌اید، کامل کپی شده باشد.', contactButtons('سلام، لینک پیگیری سفارشم باز نمی‌شود.'))}`;
  const o = T.o, at = TRACK.findIndex(([k]) => k === o.stage), A = o.at || {};
  const day = ms => ms ? new Intl.DateTimeFormat('fa-IR-u-ca-persian', { day: 'numeric', month: 'long' }).format(new Date(ms)) : '';
  return `${head}<h1>${esc(o.title)}</h1>
    <p class="lead">${TRACK_SAY[o.stage] || ''}</p>
    ${o.stage !== 'cancelled' ? `<ol class="timeline t5">${TRACK.map(([k, n], i) => `<li class="${i <= at ? 'done' : ''} ${i === at ? 'now' : ''}">${n}${A[k] ? `<small>${esc(day(A[k]))}</small>` : ''}</li>`).join('')}</ol>` : ''}
    ${o.due && o.stage !== 'done' && o.stage !== 'cancelled' ? `<p class="prep">آماده شدن حدود ${esc(day(o.due))}</p>` : ''}
    <p class="muted">هر بار سفارش یک قدم جلو برود، همین صفحه به‌روز می‌شود. سؤالی دارید؟</p>
    ${contactButtons(`سلام، دربارهٔ سفارش «${o.title}» سؤال دارم.`)}`;
}
function ordersList() {
  if (S.orders == null) { loadOrders(); return `<div class="loading" aria-busy="true">${mark()}</div>`; }
  if (!S.orders.length) return empty('هنوز سفارشی ثبت نکرده‌اید.', `<a class="btn" href="#/shop">مشاهدهٔ فروشگاه</a>`);
  return `<div class="orders">${S.orders.map(o => `<a class="order-row" href="#/order/${encodeURIComponent(o.id)}"><span><b>سفارش ${faDigits(o.code)}</b><small>${esc(dateFa(o.createdAt))}، ${faDigits((o.items || []).length)} قطعه</small></span>
    <span><span class="ost ost-${o.status}">${STATUS[o.status] ? STATUS[o.status].name.split('؛')[0] : ''}</span><span class="price">${shortPrice(o.total)}</span></span></a>`).join('')}</div>`;
}
const dateFa = iso8601 => { const d = new Date(iso8601); return isNaN(d) ? '' : new Intl.DateTimeFormat('fa-IR-u-ca-persian', { day: 'numeric', month: 'long', year: 'numeric' }).format(d); };
function copyRow(label, value, shown, ltr = true) {
  return value ? `<div class="copy-row"><span><small>${label}</small><b ${ltr ? 'dir="ltr"' : ''}>${shown || esc(value)}</b></span><button class="btn ghost" data-copy="${esc(value)}" data-copied="${esc(label)} کپی شد">${icon('copy')}<span>کپی</span></button></div>` : '';
}
function orderPage(id) {
  const head = crumbs([['خانه', '#/'], ['حساب کاربری', '#/account'], ['سفارش']]);
  const a = S.acct;
  if (!a.token) return `${head}${empty('برای دیدن سفارش وارد حساب شوید.', `<a class="btn primary" href="#/account" data-goacct="login" data-back="#/order/${esc(id)}">ورود</a>`)}`;
  if (S.orders == null) { loadOrders(); return `${head}<div class="loading" aria-busy="true">${mark()}</div>`; }
  const o = S.orders.find(x => x.id === id);
  if (!o) return `${head}${empty('این سفارش در حساب شما پیدا نشد.', `<a class="btn" href="#/account">سفارش‌های من</a>`)}`;
  const st = STATUS[o.status] || STATUS.await, steps = stepsOf(o.status), ad = o.address || {}, R = o.receipts || [];
  const rc = S.rc[o.id] || {}, e = rc.errors || {};
  const err = k => e[k] ? `<p class="err" id="rc-${k}">${esc(e[k])}</p>` : '';
  const inv = k => e[k] ? `aria-invalid="true" aria-describedby="rc-${k}"` : '';
  const pay = o.pay && (o.status === 'await' || o.status === 'rejected') ? `<section class="paybox">
      <h2>پرداخت کارت‌به‌کارت</h2>
      <p>مبلغ <b>${toman(o.total)}</b> را به این کارت واریز کنید${o.pay.holder ? ` (به نام ${esc(o.pay.holder)})` : ''}.</p>
      ${copyRow('مبلغ (تومان)', String(o.total), iso(fmt(o.total)))}
      ${copyRow('شمارهٔ کارت', o.pay.card, cardGroups(o.pay.card))}
      ${copyRow('شبا', o.pay.sheba, esc(String(o.pay.sheba || '').replace(/(.{4})(?=.)/g, '$1 ')))}
      ${copyRow('نام صاحب حساب', o.pay.holder, esc(o.pay.holder || ''), false)}
      ${o.pay.bank ? `<p class="muted">بانک ${esc(o.pay.bank)}</p>` : ''}
      <form class="form rc-form" data-receipt="${esc(o.id)}" novalidate>
        <h3>فرستادن فیش</h3>
        <div class="row">
          <label class="field"><span>مبلغ واریزی (تومان)</span><input name="amount" inputmode="numeric" dir="ltr" value="${esc(rc.f ? rc.f.amount : fmt(o.total))}" ${inv('amount')}>${err('amount')}</label>
          <label class="field"><span>شمارهٔ پیگیری یا ارجاع</span><input name="ref" inputmode="numeric" dir="ltr" value="${esc(rc.f ? rc.f.ref : '')}" ${inv('ref')}>${err('ref')}</label>
        </div>
        <label class="field file-field"><span>عکس یا اسکرین‌شات فیش</span>
          <span class="file-pick ${rc.image ? 'has' : ''}">${rc.image ? `<img src="${rc.image}" alt="پیش‌نمایش فیش">` : `${icon('share')}<span>انتخاب عکس</span>`}<input type="file" accept="image/*" data-rcfile="${esc(o.id)}" ${inv('image')}></span>${err('image')}</label>
        ${rc.differs ? `<p class="prep">مبلغی که نوشتید با جمع سفارش (${toman(o.total)}) یکی نیست؛ اگر درست است، دوباره بزنید.</p>` : ''}
        ${e._ ? `<p class="err" role="alert">${esc(e._)}</p>` : ''}
        <button class="btn primary wide" type="submit" ${rc.busy ? 'disabled aria-busy="true"' : ''}>${rc.busy ? 'در حال فرستادن…' : 'فرستادن فیش'}</button>
      </form></section>` : '';
  return `${head}<div class="order">
    <h1>سفارش ${faDigits(o.code)}</h1>
    <p class="ostate ost-${o.status}"><b>${st.name}</b><span>${o.status === 'rejected' && o.rejectNote ? esc(o.rejectNote) : st.hint}</span></p>
    ${o.status !== 'cancelled' ? `<ol class="timeline">${steps.map(x => `<li class="${x.done ? 'done' : ''} ${x.now ? 'now' : ''}">${esc(x.name)}${o.times && o.times[x.k] ? `<small>${esc(dateFa(o.times[x.k]))}</small>` : ''}</li>`).join('')}</ol>` : ''}
    ${o.tracking ? `${copyRow('کد رهگیری پست', o.tracking)}` : ''}
    ${pay}
    <section class="sum">${(o.items || []).map(l => `<div><span>${esc(l.title)}${[l.kind === 'single' ? 'لنگهٔ تک' : '', l.size ? 'سایز ' + faDigits(l.size) : ''].filter(Boolean).length ? `<small>${[l.kind === 'single' ? 'لنگهٔ تک' : '', l.size ? 'سایز ' + faDigits(l.size) : ''].filter(Boolean).join('، ')}</small>` : ''}${l.qty > 1 ? ` × ${faDigits(l.qty)}` : ''}</span><b>${toman(l.price * l.qty)}</b></div>`).join('')}
      <div><span>ارسال، ${esc(REGIONS[o.region] || '')}</span><b>${o.shipping ? toman(o.shipping) : 'رایگان'}</b></div>
      <div class="total"><span>جمع</span><b>${toman(o.total)}</b></div></section>
    ${R.length ? `<section class="section"><h2 class="section-title">فیش‌های فرستاده</h2>${R.map(r => `<div class="copy-row"><span><small>${esc(dateFa(r.at))}</small><b>${toman(r.amount)}، پیگیری <span dir="ltr">${esc(faDigits(r.ref))}</span></b></span></div>`).join('')}</section>` : ''}
    <section class="section"><h2 class="section-title">ارسال به</h2><p>${esc(ad.recipient || '')}، <span dir="ltr">${esc(faDigits(ad.phone || ''))}</span><br>${esc(ad.city || '')}، ${esc(ad.address || '')}<br>کد پستی ${esc(faDigits(ad.postal || ''))}</p></section>
    <div class="actions small"><button class="btn ghost" data-reloadorders>به‌روز کردن وضعیت</button><a class="btn ghost" href="#/account">همهٔ سفارش‌ها</a></div>
    <details class="more"><summary><span>پرسشی دربارهٔ این سفارش دارید؟</span></summary>${contactButtons(`سلام، دربارهٔ سفارش ${o.code}:`, { compact: true })}</details>
  </div>`;
}
// A photo of the receipt, made small on the phone (JPEG, at most 1400px) so it travels quickly.
async function shrinkImage(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
    for (const [max, q] of [[1400, 0.72], [1000, 0.6], [800, 0.5]]) {
      const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
      const cv = document.createElement('canvas'); cv.width = Math.round(img.naturalWidth * k); cv.height = Math.round(img.naturalHeight * k);
      cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
      const data = cv.toDataURL('image/jpeg', q);
      if (data.length < 1100000) return data;
    }
    return null;
  } finally { URL.revokeObjectURL(url); }
}
async function receiptSubmit(form) {
  const id = form.dataset.receipt, o = (S.orders || []).find(x => x.id === id); if (!o) return;
  const rc = S.rc[id] = S.rc[id] || {}, d = Object.fromEntries(new FormData(form));
  rc.f = { amount: d.amount, ref: d.ref };
  const chk = checkReceipt({ ...d, image: rc.image }, +o.total);
  if (Object.keys(chk.errors).length) { rc.errors = chk.errors; rc.differs = false; render(); focusFirst('.rc-form'); return; }
  // A different amount is allowed (e.g. paid in two parts), but asked once.
  if (chk.differs && !rc.differs) { rc.differs = true; rc.errors = {}; render(); focusFirst('.rc-form .prep'); return; }
  rc.errors = {}; rc.busy = true; render();
  const res = await callShop(S.site.shop, 'shop_receipt', { p_token: S.acct.token, p_order: id, p: { amount: String(chk.amount), ref: chk.ref, image: rc.image } }, 30000);
  rc.busy = false;
  if (res.error || !res.data || !res.data.order) { if (res.error === 'signed out') signOutHere(); rc.errors = { _: orderError(res.error) }; render(); return; }
  S.orders = S.orders.map(x => x.id === id ? res.data.order : x); delete S.rc[id];
  render(); window.scrollTo(0, 0); toast('فیش رسید؛ سین‌ژین بررسی می‌کند');
}
function focusFirst(sel) { const el = $(`${sel} [aria-invalid="true"], ${sel} .err, ${sel}`); if (el) { el.scrollIntoView({ block: 'center', behavior: 'smooth' }); if (el.focus && el.matches('input,textarea')) el.focus({ preventScroll: true }); } }

function textPage(title, body) { return `${crumbs([['خانه', '#/'], [title]])}<article class="prose"><h1>${title}</h1>${body}</article>`; }
// Decision 37: «دنیای سین‌ژین» answers three questions; workshop photos (site.json → brand.about) when they arrive.
const about = () => { const ph = (B().about || []).filter(Boolean);
  return `${crumbs([['خانه', '#/'], ['دنیای سین‌ژین']])}<article class="prose world"><h1>دنیای سین‌ژین</h1><p class="serif en-sub" lang="en" dir="ltr">The world of SeenZhin</p>
  <p class="lead">${esc(S.site.motto || 'seen for vision, zhin for life')}</p>
  <h2>سین‌ژین چرا به وجود آمد؟</h2>
  <p>برای کسی که سلیقهٔ خودش را دارد: نمی‌خواهد شبیه ترندهای زودگذر لباس بپوشد و زیورآلات تکراری بازار راضی‌اش نمی‌کند. سین‌ژین قطعه‌هایی می‌سازد که شخصیت دارند، بی‌آنکه نمایشی باشند؛ برای قرار دوستانه، محیط کار، مهمانی شبانه یا کنار یک لباس ساده.</p>
  <h2>چرا با بقیه فرق دارد؟</h2>
  <p>هر قطعهٔ سین‌ژین با دست شکل می‌گیرد. از همین رو، هیچ دو قطعه‌ای کاملاً شبیه به هم نیستند؛ تفاوت‌های ظریف، بخشی از شخصیت طبیعی هر قطعه‌اند. در کالکشن آشنا، بافت تورهای آشنا به نقره تبدیل می‌شود و جزئیاتش در فلز می‌ماند.</p>
  <h2>چرا می‌شود به آن اعتماد کرد؟</h2>
  <p>هر طرح در سین‌ژین طراحی می‌شود و پرداخت، لحیم و مونتاژ آن با دست انجام می‌شود. عیار و وزن هر قطعه روی سایت نوشته شده و هر قطعه با شناسنامه و راهنمای نگهداری به دستتان می‌رسد. سازنده همیشه در دسترس است.</p>
  ${ph.length ? `<div class="world-photos">${ph.map(src => img(src, 'کارگاه سین‌ژین', 'world-img')).join('')}</div>` : ''}
  <div class="actions"><a class="btn primary" href="#/shop">مشاهده و خرید محصولات</a><a class="btn" href="#/custom">سفارش اختصاصی</a></div></article>`; };
const care = () => textPage('راهنمای نگهداری', `<ul class="list">
  <li>${esc(S.site.care || 'دور از رطوبت و عطر نگه دارید.')}</li>
  <li>پس از استفاده، با پارچهٔ نرم و خشک پاک کنید و در کیسه یا جعبهٔ دربسته بگذارید.</li>
  <li>هنگام شنا، ورزش و استفاده از مواد شوینده جواهر را در بیاورید.</li>
  <li>تیره شدن نقره طبیعی است و با پارچهٔ مخصوص نقره برطرف می‌شود.</li></ul>`);
const contact = () => textPage('تماس', `<p>برای سفارش، پرسش دربارهٔ یک قطعه یا سفارش اختصاصی پیام بدهید.</p>
  ${contactButtons('سلام، وقت بخیر.')}
  <h2>سفارش از خارج از ایران</h2>
  <p>ارسال به خارج از ایران با هماهنگی انجام می‌شود. پیش از هر پرداختی، در گفتگو هزینهٔ ارسال و روش پرداخت را اعلام می‌کنیم.</p>`);

// Preview with a real catalog exported from the app (Settings → «خروجی کاتالوگ سایت»).
// The file stays in this tab's memory only: nothing is uploaded or saved, a reload returns to the sample.
function preview() {
  return textPage('پیش‌نمایش با کاتالوگ اپ', `<p>فایل «خروجی کاتالوگ سایت» را از اپ سین‌ژین انتخاب کنید تا سایت با محصولات واقعی دیده شود.</p>
    <p class="muted">فایل فقط در همین صفحه خوانده می‌شود؛ جایی فرستاده یا ذخیره نمی‌شود و با بارگذاری دوباره، سایت به دادهٔ نمونه برمی‌گردد.</p>
    <label class="btn primary file">انتخاب فایل کاتالوگ<input type="file" accept="application/json,.json" data-previewfile hidden></label>
    ${S.preview ? `<p class="ok-note" role="status">${esc(S.preview)}</p><p><a class="btn" href="#/shop">مشاهدهٔ فروشگاه</a></p>` : ''}`);
}

function empty(text, extra = '') { return `<div class="empty">${mark()}<p>${text}</p>${extra}</div>`; }
function notfound(text = 'این صفحه پیدا نشد.') { return `<div class="empty">${mark()}<h1>پیدا نشد</h1><p>${esc(text)}</p><a class="btn" href="#/shop">مشاهدهٔ فروشگاه</a></div>`; }

// ---------- render + meta ----------
const TITLES = { track: 'پیگیری سفارش', home: '', ashna: 'Ashna Collection', shop: 'فروشگاه', custom: 'سفارش اختصاصی', saved: 'ذخیره‌ها', about: 'دنیای سین‌ژین', care: 'راهنمای نگهداری', contact: 'ارتباط با ما', preview: 'پیش‌نمایش', notfound: 'پیدا نشد', account: 'حساب کاربری', collections: 'کالکشن‌ها', mix: 'جفت خودت را بساز', cart: 'سبد خرید', checkout: 'نشانی و پرداخت', order: 'سفارش' };
let lastPage = '';
function render() {
  const r = route();
  if (r.page !== 'custom') { delete S.form._message; delete S.form._errors; }
  let html, title = TITLES[r.page] || '';
  if (!S.loaded) html = `<div class="loading" aria-busy="true">${mark()}</div>`;
  else if (S.failed) html = empty('فروشگاه بارگذاری نشد. اتصال اینترنت را بررسی کنید.', `<button class="btn" data-retry>تلاش دوباره</button>`);
  else if (r.page === 'home') html = home();
  else if (r.page === 'shop') { html = shop(r.query); if (r.query.cat) title = catName(r.query.cat); }
  else if (r.page === 'product') { html = product(r.id); const p = S.items.find(x => x.id === r.id); title = p ? p.title : 'پیدا نشد'; setProductMeta(p); }
  else if (r.page === 'custom') html = custom();
  else if (r.page === 'saved') html = saved();
  else if (r.page === 'about') html = about();
  else if (r.page === 'care') html = care();
  else if (r.page === 'contact') html = contact();
  else if (r.page === 'preview') html = preview();
  else if (r.page === 'account') html = account();
  else if (r.page === 'ashna') { html = collection('ashna'); title = 'ASHNA'; }
  else if (r.page === 'collections') html = collections();
  else if (r.page === 'collection') { html = collection(r.id); const c = collOf(r.id); title = c ? collParts(c).en || c.name : 'پیدا نشد'; }
  else if (r.page === 'mix') html = mix(r.query);
  else if (r.page === 'cart') html = cartPage();
  else if (r.page === 'checkout') html = checkout();
  else if (r.page === 'order') html = orderPage(r.id);
  else if (r.page === 'track') html = trackPage(r.id);
  else html = notfound();
  if (r.page !== 'product') setProductMeta(null);
  app.innerHTML = (S.preview && r.page !== 'preview' ? `<p class="preview-bar" role="status">پیش‌نمایش با کاتالوگ اپ؛ فقط روی همین صفحه</p>` : '') + html;
  document.title = title ? `${title} | Seenzhin` : 'Seenzhin | جواهر دست‌ساز نقره';
  const asP = r.page === 'product' && !!collOf((S.items.find(x => x.id === r.id) || {}).collection);
  document.querySelectorAll('[data-nav]').forEach(a => a.toggleAttribute('aria-current', a.dataset.nav === r.page || (r.page === 'product' && a.dataset.nav === 'shop' && !asP) || (a.dataset.nav === 'collections' && (r.page === 'collection' || r.page === 'mix')) || (a.dataset.nav === 'cart' && r.page === 'checkout') || (a.dataset.nav === 'account' && r.page === 'order')));
  // Decision 41: one menu tab per live collection (header and footer), before the other links.
  const navC = S.collections.filter(c => c.status !== 'soon').map(c => [c, collParts(c)]);
  const cur = r.page === 'collection' ? r.id : r.page === 'ashna' ? 'ashna' : r.page === 'product' ? (S.items.find(x => x.id === r.id) || {}).collection : '';
  document.querySelectorAll('[data-navcolls]').forEach(box => {
    box.parentNode.querySelectorAll('[data-navc]').forEach(a => a.remove());
    box.insertAdjacentHTML('beforebegin', navC.map(([c, p]) => `<a href="#/collection/${encodeURIComponent(c.id)}" data-navc ${p.en ? 'lang="en"' : ''} ${c.id === cur ? 'aria-current="page"' : ''}>${esc(p.en || p.fa)}</a>`).join(''));
  });
  const nSaved = S.items.filter(p => S.saved.has(p.id)).length;
  $('#savedCount').textContent = nSaved ? faDigits(nSaved) : '';
  const nCart = cartCount(S.cart), cl = $('.cart-link');
  if (cl) { cl.hidden = !(S.terms.open || nCart); $('#cartCount').textContent = nCart ? faDigits(nCart) : ''; }
  const key = r.page + (r.id || '') + (r.page === 'shop' ? JSON.stringify({ ...r.query, q: '' }) : '');
  if (key !== lastPage) { if (r.page !== 'shop' || !lastPage.startsWith('shop')) window.scrollTo(0, 0); lastPage = key; }
  bindGallery();
  rollPrices();
  driveStage();
  closeMenu();
  if (S.focusSearch && r.page === 'shop') { S.focusSearch = false; const q = $('[data-shopform] input[name=q]'); if (q) { q.scrollIntoView({ block: 'center' }); q.focus(); } }
}

// Product structured data for search engines (schema.org Product).
function setProductMeta(p) {
  let el = $('#ld'); if (el) el.remove();
  if (!p) return;
  el = document.createElement('script'); el.type = 'application/ld+json'; el.id = 'ld';
  el.textContent = JSON.stringify({ '@context': 'https://schema.org', '@type': 'Product', name: p.title, description: p.desc || undefined,
    image: p.photos.map(u => new URL(u, document.baseURI).href), sku: p.id, brand: { '@type': 'Brand', name: 'Seenzhin' },
    offers: p.price ? { '@type': 'Offer', price: p.price * 10, priceCurrency: 'IRR',
      availability: p.availability === 'available' ? 'https://schema.org/InStock' : 'https://schema.org/PreOrder' } : undefined });
  document.head.appendChild(el);
}

// ---------- number roll: the price counts up once when a product opens ----------
// The entrance frame follows the scroll: --e goes 0 → 1 over the first part of the stage (eased), and the CSS
// opens the frame, fades its border and moves the two lines apart. Nothing moves with reduced motion.
let stageRaf = 0;
function driveStage() {
  stageRaf = 0;
  driveStory();
  const st = $('[data-stage]'); if (!st) return;
  const vw = document.documentElement.clientWidth, inner = st.firstElementChild, vh = inner ? inner.clientHeight : innerHeight;
  const fw = Math.min(vw * (vw < 760 ? 0.82 : 0.62), 940), fh = Math.min(vw < 760 ? fw * 1.12 : fw * 0.62, vh * (vw < 760 ? 0.5 : 0.56));
  st.style.setProperty('--fx', ((vw - fw) / 2).toFixed(1) + 'px');
  st.style.setProperty('--fy', ((vh - fh) / 2).toFixed(1) + 'px');
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) { st.style.setProperty('--e', 0); return; }
  const r = st.getBoundingClientRect(), top = inner ? parseFloat(getComputedStyle(inner).top) || 0 : 0, run = Math.max(1, r.height - vh);
  const p = Math.min(1, Math.max(0, (top - r.top) / run)), x = Math.min(1, p / 0.78), e = x * x * (3 - 2 * x);
  st.style.setProperty('--e', e.toFixed(4));
}
const stageTick = () => { if (!stageRaf) stageRaf = requestAnimationFrame(driveStage); };
addEventListener('scroll', stageTick, { passive: true });
addEventListener('resize', stageTick);

function rollPrices() {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  document.querySelectorAll('[data-roll]').forEach(el => {
    const to = +el.dataset.roll, t0 = performance.now(), dur = 900;
    const step = now => {
      const k = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - k, 4);
      el.textContent = `${iso(fmt(Math.round(to * e / 1000) * 1000))} تومان`;
      if (k < 1) requestAnimationFrame(step); else el.textContent = toman(to);
    };
    requestAnimationFrame(step);
  });
}

// ---------- gallery: swipe (scroll snap) + thumbnails ----------
function bindGallery() {
  const g = $('[data-gallery]'); if (!g) return;
  const slides = $('.slides', g), thumbs = [...g.querySelectorAll('.thumb')];
  if (!thumbs.length) return;
  let t;
  slides.addEventListener('scroll', () => {
    clearTimeout(t);
    t = setTimeout(() => {
      const i = Math.round(Math.abs(slides.scrollLeft) / slides.clientWidth);
      thumbs.forEach((b, k) => b.classList.toggle('on', k === i));
    }, 60);
  }, { passive: true });
}
function goSlide(i) {
  const slides = $('.slides'); if (!slides) return;
  document.querySelectorAll('.thumb').forEach((b, k) => b.classList.toggle('on', k === i));
  const rtl = getComputedStyle(slides).direction === 'rtl';
  slides.scrollTo({ left: (rtl ? -1 : 1) * i * slides.clientWidth, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
}

// ---------- copy (card, Sheba, amount): clipboard, or the old way on older phones ----------
async function copyText(v) {
  try { await navigator.clipboard.writeText(v); return true; } catch { /* fall back */ }
  try { const ta = document.createElement('textarea'); ta.value = v; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0'; document.body.appendChild(ta); ta.select(); const ok = document.execCommand('copy'); ta.remove(); return ok; } catch { return false; }
}
function bumpCart() { const c = $('.cart-link'); if (!c || matchMedia('(prefers-reduced-motion: reduce)').matches) return; c.classList.remove('bump'); void c.offsetWidth; c.classList.add('bump'); }

// ---------- toast ----------
let toastT;
function toast(text) {
  const el = $('#toast'); el.textContent = text; el.classList.add('show');
  clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove('show'), 2600);
}

// ---------- menu (phone) ----------
function closeMenu() { document.body.classList.remove('menu-open'); $('#menuBtn').setAttribute('aria-expanded', 'false'); }

// ---------- events ----------
document.addEventListener('click', async e => {
  const t = e.target.closest('button, a'); if (!t) return;
  // Header search (decision 37): straight to the shop with the search field ready.
  if ('search' in t.dataset) { e.preventDefault(); S.focusSearch = true; if (route().page === 'shop') render(); else location.hash = '#/shop'; return; }
  if (t.id === 'menuBtn') { const open = !document.body.classList.contains('menu-open'); document.body.classList.toggle('menu-open', open); t.setAttribute('aria-expanded', String(open)); return; }
  if ('needsize' in t.dataset) { const id = route().id; S.choice[id] = { ...(S.choice[id] || {}), tried: true }; render(); const z = $('#sizes'); if (z) z.scrollIntoView({ block: 'center', behavior: 'smooth' }); return; }
  if (t.dataset.addcart) {
    const p = S.items.find(x => x.id === t.dataset.addcart); if (!p) return;
    const c = choiceOf(p, S.choice[p.id]); if (c.needSize) { location.hash = '#/p/' + encodeURIComponent(p.id); return; }
    S.cart = cartAdd(S.cart, { id: p.id, kind: c.kind, size: c.size }); saveCart(); signal('cart', p.id);
    toast('به سبد اضافه شد'); render(); bumpCart(); return;
  }
  if (t.dataset.addmix) { for (const id of t.dataset.addmix.split('|')) { S.cart = cartAdd(S.cart, { id, kind: 'single' }); signal('cart', id); } saveCart(); toast('هر دو لنگه به سبد اضافه شد'); location.hash = '#/cart'; return; }
  if (t.dataset.cqty) { const l = cartLines(S.cart, S.items).find(x => x.key === t.dataset.cqty); if (l) { S.cart = cartSet(S.cart, l.key, l.qty + +t.dataset.d); saveCart(); render(); } return; }
  if (t.dataset.cdel) { S.cart = cartRemove(S.cart, t.dataset.cdel); saveCart(); toast('از سبد برداشته شد'); render(); return; }
  if (t.dataset.goacct) { S.acct.tab = t.dataset.goacct; S.acct.back = t.dataset.back || (route().page === 'checkout' ? '#/checkout' : ''); return; }
  if (t.dataset.copy != null) { e.preventDefault(); copyText(t.dataset.copy).then(ok => toast(ok ? t.dataset.copied || 'کپی شد' : 'کپی نشد؛ با نگه داشتن انگشت انتخاب کنید')); return; }
  if ('reloadorders' in t.dataset) { loadOrders(true); toast('وضعیت به‌روز شد'); return; }
  if (t.dataset.mixslot) { S.mix.slot = t.dataset.mixslot; render(); return; }
  if (t.dataset.mixpick) {
    const q = { ...route().query, [S.mix.slot]: t.dataset.mixpick };
    S.mix.slot = S.mix.slot === 'a' && !q.b ? 'b' : S.mix.slot;
    history.replaceState(null, '', '#/mix?' + new URLSearchParams(Object.entries(q).filter(([, v]) => v)).toString()); render();
    if (q.a && q.b) { const tot = $('.mix-total'); if (tot) tot.scrollIntoView({ block: 'center', behavior: 'smooth' }); }
    return;
  }
  if (t.dataset.atab) { e.preventDefault(); Object.assign(S.acct, { tab: t.dataset.atab, errors: {}, forgot: false }); render(); return; }
  if ('forgot' in t.dataset) { S.acct.f = { ...S.acct.f, phone: ($('.acct [name="phone"]') || {}).value || '' }; S.acct.forgot = true; render(); $('.forgot').scrollIntoView({ block: 'center', behavior: 'smooth' }); return; }
  if (t.dataset.aedit) { Object.assign(S.acct, { edit: t.dataset.aedit === '1', pw: false, errors: {}, f: t.dataset.aedit === '1' ? { name: S.acct.me.name, email: S.acct.me.email || '' } : {} }); render(); return; }
  if (t.dataset.apw) { Object.assign(S.acct, { pw: t.dataset.apw === '1', errors: {} }); render(); return; }
  if ('signout' in t.dataset) { const tok = S.acct.token; signOutHere(); callShop(S.site.shop, 'shop_logout', { p_token: tok }); toast('از حساب خارج شدید'); render(); return; }
  if (t.dataset.save) {
    e.preventDefault();
    const id = t.dataset.save, on = !S.saved.has(id);
    on ? S.saved.add(id) : S.saved.delete(id); store.set('saved', [...S.saved]);
    if (on) signal('save', id);
    toast(on ? 'ذخیره شد' : 'از ذخیره‌ها برداشته شد');
    render(); return;
  }
  if (t.dataset.slide) { goSlide(+t.dataset.slide); return; }
  if ('share' in t.dataset) {
    const r = route(), url = r.page === 'product' ? pageUrl(r.id) : location.href, data = { title: document.title, url };
    try { if (navigator.share) await navigator.share(data); else { await navigator.clipboard.writeText(url); toast('پیوند کپی شد'); } } catch { /* cancelled */ }
    return;
  }
  if (t.dataset.dm != null) {
    // Instagram cannot prefill a Direct message: copy the text, then open the profile.
    try { await navigator.clipboard.writeText(t.dataset.dm); toast('متن پیام کپی شد؛ در دایرکت بچسبانید'); } catch { toast('صفحهٔ اینستاگرام باز می‌شود'); }
    { const r = route(); if (r.page === 'product') signal('ask', r.id); }
    setTimeout(() => window.open(igLink(S.site.instagram), '_blank', 'noopener'), 350);
    return;
  }
  if (t.dataset.signal === 'ask') { { const r = route(); if (r.page === 'product') signal('ask', r.id); } return; }
  if (t.dataset.asknew) { const a = S.ask[t.dataset.asknew]; if (a) { delete a.message; a.f = { ...a.f, note: '' }; } render(); return; }
  if ('newcustom' in t.dataset) { delete S.form._message; render(); return; }
  if ('retrack' in t.dataset) { if (S.track) S.track.token = null; render(); return; }
  if ('retry' in t.dataset) { S.loaded = false; S.failed = false; render(); load(); }
});

document.addEventListener('submit', e => {
  const f = e.target;
  if (f.matches('[data-checkout]')) { e.preventDefault(); if (!S.co.busy) checkoutSubmit(f); return; }
  if (f.matches('[data-receipt]')) { e.preventDefault(); const rc = S.rc[f.dataset.receipt]; if (!(rc && rc.busy)) receiptSubmit(f); return; }
  if (f.matches('[data-shopform]')) { e.preventDefault(); applyShopForm(f); return; }
  if (f.matches('[data-acct]')) { e.preventDefault(); if (!S.acct.busy) accountSubmit(f.dataset.acct, f); return; }
  if (f.matches('[data-ask]')) {
    e.preventDefault();
    const id = f.dataset.ask, p = S.items.find(x => x.id === id); if (!p) return;
    const d = Object.fromEntries(new FormData(f)), c = String(d.contact || '').trim();
    // One box for phone or Instagram: digits → phone, otherwise an Instagram id.
    const isPhone = /^[+0-9۰-۹٠-٩\s\-()]+$/.test(c);
    const res = productRequest(p, { ...d, phone: isPhone ? c : '', insta: isPhone ? '' : c, choice: choiceOf(p, S.choice[p.id]) });
    const a = Object.assign(S.ask[id] = S.ask[id] || {}, { f: d, open: true, errors: res.ok ? null : res.errors });
    store.set('askme', { name: d.name, contact: d.contact });
    if (res.ok) {
      a.message = res.message; a.sent = 'sending'; signal('ask', id);
      const mine = a.message;
      sendRequest(S.site.requests, res.request).then(ok => { if (a.message === mine) { a.sent = ok ? 'ok' : 'fail'; if (route().id === id) render(); } });
    }
    render();
    const box = $(`[data-askbox="${CSS.escape(id)}"]`); const first = box && (box.querySelector('[aria-invalid="true"]') || box.querySelector('.done'));
    if (first) { first.scrollIntoView({ block: 'center', behavior: 'smooth' }); if (first.focus && first.matches('input,textarea')) first.focus({ preventScroll: true }); }
    return;
  }
  if (f.matches('[data-custom]')) {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(f));
    const res = customRequest(data);
    S.form = { ...data, _sig: S.form._sig, _sent: S.form._sent }; store.set('custom', data);
    if (res.ok) {
      S.form._message = res.message; signal('custom', data.kind);
      // Send once per content (an edit that changes nothing is not sent twice); the message buttons stay either way.
      const sig = JSON.stringify({ ...res.request, id: '', createdAt: '' });
      if (S.form._sig !== sig) {
        S.form._sig = sig; S.form._sent = 'sending';
        sendRequest(S.site.requests, res.request).then(ok => { if (S.form._sig === sig) { S.form._sent = ok ? 'ok' : 'fail'; if (S.form._message) render(); } });
      }
    }
    else S.form._errors = res.errors;
    render();
    const first = $('.err') ? $('[aria-invalid="true"], .err') : $('.done');
    if (first) first.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }
});
// Typing in a field that had an error clears that error (the rest stay until the next try).
document.addEventListener('input', e => {
  const el = e.target; if (!el.closest || !el.closest('.acct') || el.getAttribute('aria-invalid') !== 'true') return;
  const key = el.name === 'by' || el.name === 'bm' || el.name === 'bd' ? 'birth' : el.name;
  if (S.acct.errors) delete S.acct.errors[key];
  el.closest('.field').querySelectorAll('[aria-invalid="true"]').forEach(x => x.removeAttribute('aria-invalid'));
  const m = el.closest('.field').querySelector('.err'); if (m) m.remove();
}, true);
document.addEventListener('toggle', e => {
  const id = e.target.dataset && e.target.dataset.askbox; if (!id) return;
  const a = S.ask[id] = S.ask[id] || {}; a.open = e.target.open;
  // Remembered name and contact (this device only) so a second request is one tap.
  if (a.open && !a.mem) { a.mem = true; const m = store.get('askme', null); if (m && m.name && !(a.f && a.f.name)) { a.f = { type: 'buy', ...(a.f || {}), ...m }; render(); } }
}, true);
document.addEventListener('change', async e => {
  if (e.target.dataset && e.target.dataset.rcfile) {
    const id = e.target.dataset.rcfile, file = e.target.files && e.target.files[0]; if (!file) return;
    const rc = S.rc[id] = S.rc[id] || {}, form = e.target.form, d = Object.fromEntries(new FormData(form));
    rc.f = { amount: d.amount, ref: d.ref };
    try { rc.image = await shrinkImage(file); } catch { rc.image = null; }
    rc.errors = { ...(rc.errors || {}) }; if (rc.image) delete rc.errors.image; else rc.errors.image = 'این عکس خوانده نشد؛ عکس دیگری انتخاب کنید.';
    render(); return;
  }
  if (e.target.matches && e.target.matches('[data-gift]')) {   // decision 37: the note appears with the gift box
    S.co.f = Object.fromEntries(new FormData(e.target.form)); const y = scrollY; render(); scrollTo(0, y);
    if (S.co.f.gift) { const n = $('[name="giftNote"]'); if (n) n.focus({ preventScroll: true }); } return;
  }
  if (e.target.matches && e.target.matches('[data-checkout] [name="region"]')) {
    const form = e.target.form, d = Object.fromEntries(new FormData(form));
    if (d.region === 'tehran' && !String(d.city || '').trim()) d.city = 'تهران';
    if (d.region === 'other' && String(d.city || '').trim() === 'تهران') d.city = '';
    S.co.f = d; if (S.co.errors) delete S.co.errors.region;
    const y = scrollY; render(); scrollTo(0, y); return;
  }
  if (e.target.dataset && e.target.dataset.pick) {
    const id = e.target.dataset.pick, c = S.choice[id] = { ...(S.choice[id] || {}) };
    if (e.target.name === 'opt-kind') c.kind = e.target.value; else c.size = e.target.value;
    const y = scrollY; render(); scrollTo(0, y); return;
  }
  if (e.target.matches('[data-ask] [name="type"]')) {
    const form = e.target.form, id = form.dataset.ask;
    Object.assign(S.ask[id] = S.ask[id] || {}, { f: Object.fromEntries(new FormData(form)), open: true });
    const lab = form.querySelector('[name="note"]').closest('label').querySelector('span');
    lab.textContent = e.target.value === 'question' ? 'سؤال شما' : 'توضیح (اختیاری)';
    return;
  }
  if (e.target.matches('[data-sort]')) { const q = { ...parseRoute(location.hash).query, sort: e.target.value }; history.replaceState(null, '', shopHash(q)); render(); return; }
  if (e.target.matches('[data-previewfile]')) {
    const file = e.target.files && e.target.files[0]; if (!file) return;
    try {
      const raw = JSON.parse(await file.text());
      if (!catalogOk(raw)) throw new Error('version');
      const list = normalize(raw);
      S.items = list; S.preview = `${faDigits(list.length)} محصول از فایل ${file.name} نشان داده می‌شود.`;
    } catch { S.preview = ''; toast('این فایل کاتالوگ سین‌ژین نیست یا نسخه‌اش جدیدتر از سایت است.'); }
    render(); return;
  } const f = e.target.closest('[data-shopform]'); if (f && e.target.name === 'sort') applyShopForm(f); });
let qT;
document.addEventListener('input', e => {
  const f = e.target.closest('[data-shopform]'); if (f && e.target.name === 'q') { clearTimeout(qT); qT = setTimeout(() => applyShopForm(f, true), 250); }
  const c = e.target.closest('[data-custom]');
  if (c) { const d = Object.fromEntries(new FormData(c)); store.set('custom', d); S.form = { ...S.form, ...d }; const b = $('[data-cta]', c); if (b) b.textContent = ctaLabel(d); }
});
function applyShopForm(f, keepFocus) {
  const q = { ...parseRoute(location.hash).query, ...Object.fromEntries(new FormData(f)) };
  const hash = shopHash(q);
  if (hash === location.hash) return;
  history.replaceState(null, '', hash); render();
  if (keepFocus) { const i = $('[data-shopform] input[name=q]'); if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); } }
}
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeMenu(); });

window.addEventListener('hashchange', render);
render();
load();
