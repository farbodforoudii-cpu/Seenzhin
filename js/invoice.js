// Sales invoices: totals, numbering and a clean image of the invoice (to share in Instagram DMs or print as PDF).
import { fmt, faDigits } from './format.js';

const n = v => (typeof v === 'number' && isFinite(v) ? v : 0);

// subtotal − discount + shipping = total; total − paid = remaining (never below zero).
export function totals(inv) {
  const subtotal = (inv.items || []).reduce((a, it) => a + n(it.price) * (it.qty || 1), 0);
  const total = Math.max(0, subtotal - n(inv.discount) + n(inv.shipping));
  const paid = n(inv.paid);
  const remaining = Math.max(0, total - paid);
  const status = total > 0 && paid >= total ? 'paid' : paid > 0 ? 'deposit' : 'unpaid';
  return { subtotal, total, paid, remaining, status };
}
// Validate the draft before persistence; money is written in whole tomans.
export function invoiceError(inv) {
  const whole = v => Number.isSafeInteger(v) && v >= 0;
  if (!inv.items?.length) return 'حداقل یک محصول را انتخاب کنید';
  if (inv.items.some(it => !whole(it.price) || !Number.isSafeInteger(it.qty ?? 1) || (it.qty ?? 1) < 1)) return 'قیمت و تعداد هر محصول را درست وارد کنید';
  if (![inv.shipping ?? 0, inv.discount ?? 0, inv.paid ?? 0].every(whole)) return 'ارسال، تخفیف و دریافتی باید مبلغ معتبر باشند';
  const t = totals(inv);
  if (!Number.isSafeInteger(t.subtotal) || !Number.isSafeInteger(t.total) || t.total <= 0 || (inv.discount || 0) > t.subtotal + (inv.shipping || 0)) return 'جمع نهایی فاکتور باید مبلغ معتبر و بیشتر از صفر باشد';
  if (t.paid > t.total) return 'دریافتی از جمع فاکتور بیشتر است؛ مبلغ واقعی یا اصلاح مالی را بررسی کنید';
  return null;
}
export const invoiceLines = inv => (inv.items || []).map(it => ({ ...it, qty: it.qty || 1, lineTotal: n(it.price) * (it.qty || 1) }));
export const STATUS_NAME = { paid: 'تسویه شد', deposit: 'بیعانه', unpaid: 'پرداخت نشده' };

export const jYear = d => parseInt(new Intl.DateTimeFormat('en-u-ca-persian', { year: 'numeric' }).format(d), 10);
// Invoice number per Jalali year: 1405-001, 1405-002, …
export function nextNumber(invoices, now = new Date()) {
  const y = jYear(now);
  const seq = invoices.filter(i => i.no && i.no.startsWith(y + '-')).map(i => parseInt(i.no.split('-')[1], 10) || 0);
  return `${y}-${String((seq.length ? Math.max(...seq) : 0) + 1).padStart(3, '0')}`;
}
// Shown left-to-right as one piece so RTL text can never flip it into «۰۰۱-۱۴۰۵».
// In the app: «شمارهٔ ۱» (the year is on the invoice image, drawn left-to-right there).
export const noFa = no => 'شمارهٔ ' + faDigits(parseInt(String(no).split('-')[1], 10) || 0);
const dateFa = ts => new Intl.DateTimeFormat('fa-IR-u-ca-persian', { year: 'numeric', month: 'long', day: 'numeric' }).format(new Date(ts));

// Amount in words for the invoice: 19000000 → «نوزده میلیون»
const ONES = ['', 'یک', 'دو', 'سه', 'چهار', 'پنج', 'شش', 'هفت', 'هشت', 'نه'];
const TEENS = ['ده', 'یازده', 'دوازده', 'سیزده', 'چهارده', 'پانزده', 'شانزده', 'هفده', 'هجده', 'نوزده'];
const TENS = ['', '', 'بیست', 'سی', 'چهل', 'پنجاه', 'شصت', 'هفتاد', 'هشتاد', 'نود'];
const HUNDREDS = ['', 'صد', 'دویست', 'سیصد', 'چهارصد', 'پانصد', 'ششصد', 'هفتصد', 'هشتصد', 'نهصد'];
const SCALES = ['', 'هزار', 'میلیون', 'میلیارد'];
function three(n) {
  const out = [], h = Math.floor(n / 100), r = n % 100;
  if (h) out.push(HUNDREDS[h]);
  if (r >= 10 && r < 20) out.push(TEENS[r - 10]);
  else { if (Math.floor(r / 10)) out.push(TENS[Math.floor(r / 10)]); if (r % 10) out.push(ONES[r % 10]); }
  return out.join(' و ');
}
export function words(n) {
  n = Math.round(Math.abs(n));
  if (!n) return 'صفر';
  const g = []; let i = 0;
  while (n > 0 && i < SCALES.length) { const x = n % 1000; if (x) g.unshift(three(x) + (SCALES[i] ? ' ' + SCALES[i] : '')); n = Math.floor(n / 1000); i++; }
  return g.join(' و ');
}

// ---------- customer-facing commercial invoice (not a tax-system invoice) ----------
const W = 1080, L = 50, R = W - L;
const C = { paper: '#fffefa', ink: '#29382f', sec: '#52665a', faint: '#65736a', line: '#d8e0d9', mint: '#e8efe9', gold: '#a8883e', ok: '#3e664e' };
const METAL = { silver: 'نقره', gold: 'طلا', bronze: 'برنز' };
function spec(it) {
  return [it.sub, METAL[it.material], it.weight ? `${faDigits(it.weight)} گرم` : '', it.detail && !it.sub ? it.detail : ''].filter(Boolean).join('، ');
}
function wrap(ctx, text, maxW) {
  const out = [];
  for (const paragraph of String(text || '').split('\n')) {
    let line = '';
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      // Break even a very long unspaced name or note, without dropping text.
      for (const part of (ctx.measureText(word).width > maxW ? [...word] : [word])) {
        const join = line && part === word ? ' ' : '';
        const next = line + join + part;
        if (line && ctx.measureText(next).width > maxW) { out.push(line); line = part; }
        else line = next;
      }
    }
    out.push(line);
  }
  return out;
}
export async function renderInvoice(inv, brand = {}, logo, photo = () => null) {
  try { await Promise.all([document.fonts.load('400 28px Vazirmatn'), document.fonts.load('700 28px Vazirmatn'), document.fonts.load('800 28px Vazirmatn')]); } catch {}
  const T = totals(inv), rows = invoiceLines(inv);
  const cv = document.createElement('canvas');
  // Same layout pass with and without drawing; exact document height, no fixed 4000px cut-off.
  const layout = (ctx, draw) => {
    ctx.direction = 'rtl';
    const font = (weight, size) => { ctx.font = `${weight} ${size}px Vazirmatn, sans-serif`; };
    const text = (value, x, y, {align='right', color=C.ink, max=Infinity, ltr=false}={}) => {
      if (!draw) return;
      ctx.fillStyle=color; ctx.textAlign=align; ctx.direction=ltr?'ltr':'rtl';
      const v=String(value ?? '');
      // fit (maxWidth) rather than truncating financial values.
      if (Number.isFinite(max)) ctx.fillText(v,x,y,max); else ctx.fillText(v,x,y);
      ctx.direction='rtl';
    };
    const rect = (x,y,w,h,color) => { if(draw) { ctx.fillStyle=color; ctx.fillRect(x,y,w,h); } };
    const line = y => rect(L,y,R-L,2,C.line);
    const block = (value,x,y,width,size=25,weight=400,color=C.sec) => {
      font(weight,size); const ls=wrap(ctx,value,width); ls.forEach((v,i)=>text(v,x,y+i*(size+13),{color})); return ls.length*(size+13);
    };
    let y=54;
    rect(L,y,R-L,5,C.gold); y+=30;
    if (logo?.naturalWidth && logo?.naturalHeight) {
      const ratio=Math.min(170/logo.naturalHeight,300/logo.naturalWidth);
      if(draw)ctx.drawImage(logo,R-logo.naturalWidth*ratio,y,logo.naturalWidth*ratio,logo.naturalHeight*ratio);
    } else { font(800,43); text('سین‌ژین',R,y+52); }
    font(800,43); text('فاکتور فروش',L,y+48,{align:'left'});
    font(400,25); text('شماره فاکتور',L+425,y+92,{align:'right'});
    text(faDigits(inv.no || '—'),L,y+92,{align:'left',max:240,ltr:true});
    text(`تاریخ: ${dateFa(inv.date)}`,L,y+130,{align:'left',max:480});
    y+=192; line(y); y+=44;
    const seller=[brand.instagram ? '@'+brand.instagram.replace(/^@/,'') : '',brand.phone?faDigits(brand.phone):''].filter(Boolean).join(' | ');
    font(700,26); text('فروشنده',R,y); text('خریدار',L+445,y);
    const a=block('سین‌ژین',R,y+46,445,31,700,C.ink);
    const b=block(inv.customer?.name || 'مشتری گرامی',L+445,y+46,445,31,700,C.ink);
    font(400,22);
    if(seller)text(seller,R,y+46+a,{color:C.sec,max:445,ltr:true});
    if(inv.customer?.phone)text(faDigits(inv.customer.phone),L+445,y+46+b,{color:C.sec,ltr:true,max:445});
    y+=46+Math.max(a,b)+57;
    // Fixed, non-overlapping columns: total | unit price | qty | product | row no.
    const col={total:L+12,unit:L+230,qty:L+445,product:R-116,no:R-16};
    rect(L,y,R-L,60,C.mint); font(700,23);
    text('ردیف',col.no,y+38); text('شرح کالا',col.product,y+38);
    text('تعداد',col.qty,y+38,{align:'center'});
    text('قیمت واحد',col.unit,y+38,{align:'left'}); text('مبلغ (تومان)',col.total,y+38,{align:'left'});
    y+=60;
    rows.forEach((it,i)=>{
      const img = it.photo ? photo(it.photo) : null;
      const photoOK=img?.naturalWidth && img?.naturalHeight;
      const x=col.product-(photoOK?82:0), width=photoOK?242:324;
      font(700,27); const titles=wrap(ctx,it.title||'محصول',width);
      font(400,20); const detail=spec(it); const details=detail?wrap(ctx,detail,width):[];
      const rh=Math.max(100,28+titles.length*39+details.length*31);
      if(i%2===1)rect(L,y,R-L,rh,'#f6f7f3');
      if(draw && photoOK) {
        const size=68, scale=Math.max(size/img.naturalWidth,size/img.naturalHeight);
        ctx.save();ctx.beginPath();ctx.rect(col.product-size,y+(rh-size)/2,size,size);ctx.clip();
        ctx.drawImage(img,col.product-size+(size-img.naturalWidth*scale)/2,y+(rh-img.naturalHeight*scale)/2,img.naturalWidth*scale,img.naturalHeight*scale);ctx.restore();
      }
      font(700,27);titles.forEach((t,k)=>text(t,x,y+38+k*39));
      font(400,20);details.forEach((t,k)=>text(t,x,y+38+titles.length*39+k*31,{color:C.sec}));
      font(400,24);text(faDigits(i+1),col.no,y+rh/2+8);
      text(faDigits(it.qty),col.qty,y+rh/2+8,{align:'center',ltr:true});
      text(fmt(it.price),col.unit,y+rh/2+8,{align:'left',max:185,ltr:true});
      font(700,25);text(fmt(it.lineTotal),col.total,y+rh/2+8,{align:'left',max:190,ltr:true});
      y+=rh;line(y);
    });
    y+=36;
    const amounts=[['جمع اقلام',T.subtotal],['تخفیف',-(inv.discount||0)],['هزینه ارسال',inv.shipping||0],['مبلغ نهایی',T.total],['دریافتی',T.paid],['مانده قابل پرداخت',T.remaining]];
    const start=y, cardW=665;
    rect(L,start,cardW,amounts.length*58+16,C.mint);
    amounts.forEach(([label,value],i)=>{
      const strong=i===3||i===5; font(strong?800:400,strong?30:25);
      text(label,L+cardW-24,start+43+i*58,{max:350,color:strong?C.ink:C.sec});
      text(fmt(value),L+24,start+43+i*58,{align:'left',max:260,ltr:true});
    });
    font(700,27);text(STATUS_NAME[T.status],R,start+43,{color:C.ok,max:280});
    y=start+amounts.length*58+58;
    y+=block(`به حروف: ${words(T.total)} تومان`,R,y,R-L,24,400)+20;
    if(inv.note?.trim()){font(700,25);text('توضیحات',R,y);y+=43;y+=block(inv.note,R,y,R-L,24)+24;}
    if(inv.terms && T.status!=='paid'){font(700,25);text('شرایط سفارش',R,y);y+=43;y+=block(inv.terms,R,y,R-L,23)+24;}
    line(y); y+=44;
    y+=block(brand.thanks||'از انتخاب شما سپاسگزاریم',R,y,R-L,26,700,C.ink)+15;
    y+=block(brand.care || 'نگهداری: جواهر نقره را دور از رطوبت، عطر و مواد شیمیایی نگه دارید.',R,y,R-L,22)+12;
    font(400,20);text('HANDCRAFTED FOR SELF & SPACE',L,y,{align:'left',color:C.gold,ltr:true});
    return y+50;
  };
  cv.width=W;cv.height=1;
  const height=Math.ceil(layout(cv.getContext('2d'),false));
  // Keep the canvas inside common mobile pixel limits even for very long invoices.
  const scale=Math.min(1,Math.sqrt(12_000_000/(W*height)),16000/height);
  cv.width=Math.floor(W*scale); cv.height=Math.ceil(height*scale);
  const ctx=cv.getContext('2d');ctx.scale(scale,scale);ctx.fillStyle=C.paper;ctx.fillRect(0,0,W,height);layout(ctx,true);
  return cv;
}
