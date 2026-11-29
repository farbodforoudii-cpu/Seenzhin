// Piece certificate (decision 37): a small card that goes in the box with the piece. Name, collection, metal and
// purity, weight, size, the date and a number; care notes underneath. Shared as an image or printed, like an invoice.
import { faDigits } from './format.js';

const W = 1080, M = 84, R = W - M, L = M;
const C = { bg: '#d4e1d8', paper: '#fbfaf7', ink: '#33382f', sec: '#626a62', faint: '#8d958d', line: '#bccbc0', gold: '#a8883e' };
const METAL = { silver: 'نقرهٔ ۹۲۵', gold: 'طلای ۱۸ عیار', bronze: 'برنز' };

// The number printed on the card: product code and the day it was issued, so the same piece can be found again.
export function certNumber(p, at = new Date()) {
  const d = new Intl.DateTimeFormat('en-u-ca-persian', { year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(at);
  const g = t => (d.find(x => x.type === t) || {}).value || '';
  return `SZ-${String(p.id || '').slice(-6).toUpperCase()}-${g('year')}${g('month')}${g('day')}`;
}

// The facts on the card (also used by tests): only what is known, never anything about cost.
export function certFacts(p, { collection = '', weightShown = true } = {}) {
  const dims = p.dims || (p.w > 0 && p.h > 0 ? `${p.w} × ${p.h} سانتی‌متر` : '');
  return [
    ['نوع', p.sub || ''],
    ['کالکشن', collection],
    ['فلز', METAL[p.material] || ''],
    ['وزن تقریبی', weightShown && p.weight ? `${p.weight} گرم` : ''],
    ['اندازه', dims],
    ['نوع اتصال', p.clasp || ''],
  ].filter(([, v]) => String(v).trim()).map(([k, v]) => [k, faDigits(v)]);
}

function wrap(ctx, text, maxW) {
  const out = []; let cur = '';
  for (const w of String(text).split(' ')) { const t = cur ? cur + ' ' + w : w; if (ctx.measureText(t).width > maxW && cur) { out.push(cur); cur = w; } else cur = t; }
  if (cur) out.push(cur); return out;
}

// p: product; opts: { collection, weightShown, care, at }; logo, photo: HTMLImageElement | null
export async function renderCertificate(p, opts, logo, photo) {
  try { await Promise.all([document.fonts.load('400 30px Vazirmatn'), document.fonts.load('800 30px Vazirmatn')]); } catch { /* fallback font */ }
  const at = opts.at || new Date(), facts = certFacts(p, opts);
  let H = 3000;
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d'); ctx.direction = 'rtl';
  const font = (w, sz, fam = 'Vazirmatn, sans-serif') => { ctx.font = `${w} ${sz}px ${fam}`; };
  const txt = (s, x, y, align = 'right', color = C.ink) => { ctx.fillStyle = color; ctx.textAlign = align; ctx.fillText(s, x, y); };
  const ltr = (s, x, y, align, color) => { ctx.direction = 'ltr'; txt(s, x, y, align, color); ctx.direction = 'rtl'; };
  const hair = (y, x1 = L, x2 = R, color = C.line, w = 1.5) => { ctx.fillStyle = color; ctx.fillRect(x1, y, x2 - x1, w); };
  ctx.fillStyle = C.bg; ctx.fillRect(0, 0, W, H);

  let y = 64;
  if (logo) { const h = 150, w = Math.min(520, logo.naturalWidth * h / logo.naturalHeight); ctx.drawImage(logo, (W - w) / 2, y, w, h); y += h + 30; }
  font(400, 19, 'Georgia, "Times New Roman", serif'); ctx.letterSpacing = '6px';
  ltr('CERTIFICATE OF CRAFT', W / 2 + 3, y, 'center', C.gold); ctx.letterSpacing = '0px';
  y += 70; font(800, 50); txt('شناسنامهٔ قطعه', W / 2, y, 'center');
  y += 40; hair(y, W / 2 - 60, W / 2 + 60, C.gold, 2);

  // the piece: photo and name on a paper card
  y += 50;
  const cardTop = y, ph = 300;
  ctx.beginPath(); ctx.roundRect(L, y, R - L, ph + 80, 28); ctx.fillStyle = C.paper; ctx.fill();
  const px = R - 40 - ph, py = y + 40;
  ctx.save(); ctx.beginPath(); ctx.roundRect(px, py, ph, ph, 20); ctx.clip();
  if (photo) { const sc = Math.max(ph / photo.naturalWidth, ph / photo.naturalHeight), w = photo.naturalWidth * sc, h = photo.naturalHeight * sc; ctx.drawImage(photo, px + (ph - w) / 2, py + (ph - h) / 2, w, h); }
  else { ctx.fillStyle = C.bg; ctx.fillRect(px, py, ph, ph); }
  ctx.restore();
  const nx = px - 40, nw = nx - L - 40;
  font(800, 44); const nameLines = wrap(ctx, p.title || p.sub || 'قطعهٔ سین‌ژین', nw).slice(0, 2);
  nameLines.forEach((l, k) => txt(l, nx, py + 60 + k * 58));
  let fy = py + 60 + nameLines.length * 58 + 10;
  font(400, 24);
  for (const [k, v] of facts.slice(0, 5)) { if (fy > py + ph - 4) break; txt(`${k}: ${v}`, nx, fy, 'right', C.sec); fy += 40; }
  y = cardTop + ph + 80 + 50;

  // number and date
  font(400, 22); txt('شمارهٔ شناسنامه', R, y, 'right', C.faint); txt('تاریخ', L + 260, y, 'right', C.faint);
  font(700, 28); ltr(certNumber(p, at), R - 200, y + 46, 'left', C.ink);
  txt(new Intl.DateTimeFormat('fa-IR-u-ca-persian', { year: 'numeric', month: 'long', day: 'numeric' }).format(at), L, y + 46, 'left');
  y += 96; hair(y);

  // the promise of handwork
  y += 60; font(400, 26);
  for (const l of wrap(ctx, 'این قطعه با دست در سین‌ژین شکل گرفته است. تفاوت‌های ظریف آن با قطعه‌های هم‌طرح، بخشی از شخصیت طبیعی آن است.', R - L)) { txt(l, W / 2, y, 'center', C.sec); y += 44; }

  // care
  y += 30; font(700, 26); txt('نگهداری', R, y);
  y += 46; font(400, 24);
  const care = (opts.care || 'دور از رطوبت، عطر و مواد شوینده نگه دارید. پس از استفاده با پارچهٔ نرم پاک کنید و در کیسهٔ خودش بگذارید. تیره شدن نقره طبیعی است و با پارچهٔ مخصوص نقره برطرف می‌شود.');
  for (const l of wrap(ctx, care, R - L).slice(0, 5)) { txt(l, R, y, 'right', C.sec); y += 40; }

  H = y + 120;
  font(400, 18, 'Georgia, "Times New Roman", serif'); ctx.letterSpacing = '4px'; ltr('seen for vision, zhin for life', W / 2 + 2, H - 50, 'center', C.gold); ctx.letterSpacing = '0px';
  const out = document.createElement('canvas'); out.width = W; out.height = H;
  out.getContext('2d').drawImage(cv, 0, 0);
  return out;
}
