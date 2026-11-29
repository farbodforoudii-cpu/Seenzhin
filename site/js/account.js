// Customer accounts on the site (decision 32): checks before sending, and the server's short codes in Persian.
// Pure logic (tested in Node); the pages live in main.js, the server functions in supabase/shop-accounts.sql.
import { latinDigits } from './catalog.js';

export const MONTHS = ['فروردین', 'اردیبهشت', 'خرداد', 'تیر', 'مرداد', 'شهریور', 'مهر', 'آبان', 'آذر', 'دی', 'بهمن', 'اسفند'];

// Server code → which field it belongs to and what to say. Unknown codes get a general sentence.
const ERR = {
  'bad phone': ['phone', 'شماره درست به نظر نمی‌رسد.'],
  'short password': ['password', 'رمز دست‌کم ۸ حرف باشد.'],
  'bad name': ['name', 'نام را بنویسید (دست‌کم ۲ حرف).'],
  'bad birth': ['birth', 'تاریخ تولد کامل نیست.'],
  'bad email': ['email', 'ایمیل درست به نظر نمی‌رسد.'],
  'phone taken': ['phone', 'با این شماره قبلاً حساب ساخته شده است؛ وارد شوید.'],
  'wrong phone or password': ['password', 'شماره یا رمز درست نیست.'],
  'locked': ['password', 'چند بار رمز اشتباه وارد شد؛ ۱۵ دقیقهٔ دیگر دوباره امتحان کنید.'],
  'busy, try later': ['', 'الان امکان ثبت‌نام نیست؛ کمی بعد دوباره امتحان کنید.'],
  'wrong password': ['old', 'رمز فعلی درست نیست.'],
  'signed out': ['', 'از حساب خارج شده‌اید؛ دوباره وارد شوید.'],
  'network': ['', 'اتصال برقرار نشد. اینترنت را بررسی کنید و دوباره امتحان کنید.'],
};
export function accountError(code) {
  const [field, text] = ERR[code] || ['', 'کاری انجام نشد؛ دوباره امتحان کنید.'];
  return { field, text };
}

// Iranian mobile → 09xxxxxxxxx, other countries → +digits (same rule as the server's shop_phone). '' when not a phone.
export function cleanPhone(s) {
  const x = latinDigits(s).replace(/[\s\-()]/g, '');
  if (/^(\+98|0098|98)?0?9\d{9}$/.test(x)) return '0' + x.slice(-10);
  if (/^(\+|00)[1-9]\d{7,14}$/.test(x)) return '+' + x.replace(/^(\+|00)/, '');
  return '';
}

export const birthOf = (y, m, d) => (y && m && d ? `${latinDigits(y)}/${String(latinDigits(m)).padStart(2, '0')}/${String(latinDigits(d)).padStart(2, '0')}` : '');
export const birthParts = b => { const m = /^(\d{4})\/(\d{2})\/(\d{2})$/.exec(b || ''); return m ? { y: +m[1], m: +m[2], d: +m[3] } : { y: '', m: '', d: '' }; };

// Checks before sending (the server checks again). kind: 'signup' | 'login' | 'profile' | 'password'.
export function checkAccount(kind, f) {
  const e = {};
  if (kind === 'signup' || kind === 'profile') {
    if (String(f.name || '').trim().length < 2) e.name = ERR['bad name'][1];
    const parts = [f.by, f.bm, f.bd].filter(Boolean).length;
    if (parts && parts < 3) e.birth = ERR['bad birth'][1];
    if (f.email && !/^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(String(f.email).trim())) e.email = ERR['bad email'][1];
  }
  if (kind === 'signup' || kind === 'login') {
    if (!cleanPhone(f.phone)) e.phone = ERR['bad phone'][1];
  }
  if (kind === 'signup' && String(f.password || '').length < 8) e.password = ERR['short password'][1];
  if (kind === 'login' && !f.password) e.password = 'رمز را بنویسید.';
  if (kind === 'password') {
    if (!f.old) e.old = 'رمز فعلی را بنویسید.';
    if (String(f.password || '').length < 8) e.password = ERR['short password'][1];
  }
  return e;
}

// Message for Servin when a customer without email forgot the password (Servin sets a temporary one in the app).
export const forgotMessage = phone => ['سلام، وقت بخیر.', 'رمز حسابم در سایت سین‌ژین را فراموش کرده‌ام.', phone ? `شمارهٔ حساب: ${phone}` : ''].filter(Boolean).join('\n');
