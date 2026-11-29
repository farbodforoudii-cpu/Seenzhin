// Site customer accounts (site/js/account.js, decision 32): same phone rule as the server, checks, messages.
import assert from 'node:assert/strict';
import { cleanPhone, checkAccount, accountError, birthOf, birthParts, forgotMessage, MONTHS } from '../site/js/account.js';

assert.equal(cleanPhone('۰۹۱۲ ۳۴۵ ۶۷۸۹'), '09123456789');
assert.equal(cleanPhone('+98 912 345 6789'), '09123456789');
assert.equal(cleanPhone('9123456789'), '09123456789');
assert.equal(cleanPhone('00491701234567'), '+491701234567');
assert.equal(cleanPhone('12345'), '');
assert.equal(cleanPhone(''), '');

assert.equal(birthOf('۱۳۷۵', '5', '2'), '1375/05/02');
assert.equal(birthOf('1375', '', '2'), '');
assert.deepEqual(birthParts('1375/05/02'), { y: 1375, m: 5, d: 2 });
assert.deepEqual(birthParts(null), { y: '', m: '', d: '' });
assert.equal(MONTHS.length, 12);

let e = checkAccount('signup', {});
assert.ok(e.name && e.phone && e.password && !e.birth && !e.email);
e = checkAccount('signup', { name: 'مریم', phone: '09123456789', password: 'secret-123', by: '1375', bm: '', bd: '' });
assert.ok(e.birth && !e.name && !e.phone && !e.password, 'half a birth date is an error');
e = checkAccount('signup', { name: 'مریم', phone: '09123456789', password: 'secret-123', email: 'not-an-email' });
assert.ok(e.email);
assert.deepEqual(checkAccount('signup', { name: 'مریم', phone: '09123456789', password: 'secret-123', email: 'm@x.com', by: '1375', bm: '5', bd: '2' }), {});
assert.deepEqual(checkAccount('login', { phone: '09123456789', password: 'x' }), {});
assert.ok(checkAccount('login', { phone: '0912', password: '' }).password);
assert.ok(checkAccount('password', { old: '', password: 'short' }).old);
assert.deepEqual(checkAccount('profile', { name: 'سارا' }), {});

assert.deepEqual(accountError('phone taken'), { field: 'phone', text: 'با این شماره قبلاً حساب ساخته شده است؛ وارد شوید.' });
assert.equal(accountError('locked').field, 'password');
assert.equal(accountError('something new').field, '');
assert.ok(forgotMessage('09123456789').includes('09123456789'));
assert.ok(!forgotMessage('').includes('شمارهٔ حساب'));
console.log('site accounts ok');
