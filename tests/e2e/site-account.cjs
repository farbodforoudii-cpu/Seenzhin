// Customer accounts on the site (decision 32), against an in-memory copy of supabase/shop-accounts.sql.
// Run: python3 -m http.server 8771 (repo root), then NODE_PATH=$(npm root -g) node tests/e2e/site-account.cjs
const { chromium, devices } = require('playwright');
const OUT = process.env.OUT || '/tmp/seenzhin-site-shots/';
require('fs').mkdirSync(OUT, { recursive: true });
let fail = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fail++; };
const users = new Map(), sessions = new Map(); let calls = [];
const phoneOf = p => { const x = String(p || '').replace(/[\s\-()]/g, ''); return /^(\+98|0098|98)?0?9\d{9}$/.test(x) ? '0' + x.slice(-10) : null; };
const prof = u => ({ id: u.id, phone: u.phone, name: u.name, birth: u.birth, email: u.email, since: '2026-11-29' });
const tok = u => { const t = Math.random().toString(16).slice(2).padEnd(64, '0'); sessions.set(t, u.phone); return t; };
async function handle(route) {
  const fn = route.request().url().split('/rpc/')[1], a = JSON.parse(route.request().postData() || '{}'); calls.push(fn);
  const bad = m => route.fulfill({ status: 400, json: { message: m } }), good = j => route.fulfill({ json: j });
  const who = () => users.get(sessions.get(a.p_token));
  if (fn === 'shop_signup') { const p = a.p, ph = phoneOf(p.phone); if (!ph) return bad('bad phone'); if ((p.password || '').length < 8) return bad('short password');
    if (users.has(ph)) return bad('phone taken'); const u = { id: 'u' + users.size, phone: ph, name: p.name, birth: p.birth || null, email: p.email || null, pw: p.password, fails: 0 };
    users.set(ph, u); return good({ token: tok(u), me: prof(u) }); }
  if (fn === 'shop_login') { const u = users.get(phoneOf(a.p_phone)); if (!u) return good({ error: 'wrong phone or password' }); if (u.fails >= 5) return good({ error: 'locked' });
    if (u.pw !== a.p_password) { u.fails++; return good({ error: 'wrong phone or password' }); } u.fails = 0; return good({ token: tok(u), me: prof(u) }); }
  if (fn === 'shop_me') { const u = who(); return u ? good(prof(u)) : bad('signed out'); }
  if (fn === 'shop_update') { const u = who(); if (!u) return bad('signed out'); Object.assign(u, { name: a.p.name, birth: a.p.birth || null, email: a.p.email || null }); return good(prof(u)); }
  if (fn === 'shop_password') { const u = who(); if (!u) return bad('signed out'); if (u.pw !== a.p_old) return bad('wrong password'); u.pw = a.p_new; return good(true); }
  if (fn === 'shop_logout') { sessions.delete(a.p_token); return good(true); }
  return route.fulfill({ status: 200, body: 'true' });
}
(async () => {
  const b = await chromium.launch();
  for (const [dev, scheme] of [['iPhone 14', 'light'], ['iPhone 14', 'dark'], ['iPad Pro 11', 'light']]) {
    users.clear(); sessions.clear(); calls = [];
    const ctx = await b.newContext({ ...devices[dev], colorScheme: scheme }); await ctx.route(/supabase\.co/, handle);
    const pg = await ctx.newPage(); const errs = []; pg.on('pageerror', e => errs.push(e.message)); pg.on('console', m => m.type() === 'error' && errs.push(m.text()));
    const tag = `${dev === 'iPhone 14' ? 'phone' : 'ipad'}-${scheme}`;
    await pg.goto('http://localhost:8771/site/#/account'); await pg.waitForTimeout(1200);
    ok(await pg.locator('h1').innerText() === 'ورود به حساب', `${tag}: header icon page shows login`);
    await pg.locator('[data-atab="signup"]').click(); await pg.waitForTimeout(200);
    await pg.locator('.acct button[type=submit]').click(); await pg.waitForTimeout(200);
    ok(await pg.locator('.acct [aria-invalid="true"]').count() >= 3 && !calls.includes('shop_signup'), `${tag}: empty signup → field errors, nothing sent`);
    await pg.screenshot({ path: OUT + `acct-signup-errors-${tag}.png` });
    await pg.fill('[name=name]', 'مریم کاظمی'); await pg.fill('[name=phone]', '۰۹۱۲ ۳۴۵ ۶۷۸۹');
    await pg.selectOption('[name=bd]', '12'); await pg.selectOption('[name=bm]', '5'); await pg.selectOption('[name=by]', '1375');
    await pg.fill('[name=email]', 'maryam@example.com'); await pg.fill('[name=password]', 'secret-123');
    await pg.screenshot({ path: OUT + `acct-signup-${tag}.png` });
    await pg.locator('.acct button[type=submit]').click(); await pg.waitForTimeout(800);
    const u = users.get('09123456789');
    ok(u && u.birth === '1375/05/12' && u.email === 'maryam@example.com' && u.name === 'مریم کاظمی', `${tag}: signup sends clean phone, Jalali birth, email`);
    ok((await pg.locator('h1').innerText()).includes('مریم کاظمی'), `${tag}: signed in after signup`);
    ok((await pg.locator('.specs.me').innerText()).includes('۱۲ مرداد ۱۳۷۵'), `${tag}: birth shown as «۱۲ مرداد ۱۳۷۵»`);
    await pg.screenshot({ path: OUT + `acct-me-${tag}.png` });
    // session survives a reload
    await pg.reload(); await pg.waitForTimeout(1200);
    ok((await pg.locator('h1').innerText()).includes('مریم'), `${tag}: still signed in after reload`);
    // edit
    await pg.locator('[data-aedit="1"]').click(); await pg.fill('[name=name]', 'مریم ک'); await pg.fill('[name=email]', ''); await pg.locator('.acct button[type=submit]').click(); await pg.waitForTimeout(600);
    ok(u.name === 'مریم ک' && u.email === null && u.birth === '1375/05/12', `${tag}: edit keeps birth, clears email`);
    // password: wrong old, then right
    await pg.locator('[data-apw="1"]').click(); await pg.fill('[name=old]', 'nope'); await pg.fill('[name=password]', 'new-secret-456'); await pg.locator('[data-acct=password] button[type=submit]').click(); await pg.waitForTimeout(500);
    ok((await pg.locator('.acct .err').innerText()).includes('رمز فعلی درست نیست'), `${tag}: wrong current password explained`);
    await pg.fill('[name=old]', 'secret-123'); await pg.fill('[name=password]', 'new-secret-456'); await pg.locator('[data-acct=password] button[type=submit]').click(); await pg.waitForTimeout(500);
    ok(u.pw === 'new-secret-456', `${tag}: password changed`);
    // sign out, wrong login, right login
    await pg.locator('[data-signout]').click(); await pg.waitForTimeout(400);
    ok(await pg.locator('h1').innerText() === 'ورود به حساب' && sessions.size === 0, `${tag}: signed out here and on the server`);
    await pg.fill('[name=phone]', '+98 912 345 6789'); await pg.fill('[name=password]', 'secret-123'); await pg.locator('.acct button[type=submit]').click(); await pg.waitForTimeout(500);
    ok((await pg.locator('.acct .err').innerText()).includes('شماره یا رمز درست نیست'), `${tag}: wrong password explained`);
    await pg.locator('[data-forgot]').click(); await pg.waitForTimeout(300);
    const wa = await pg.locator('.forgot a[href*="wa.me"]').getAttribute('href');
    ok(decodeURIComponent(wa).includes('09123456789'), `${tag}: «forgot» offers a message to Seen Zhin with the phone`);
    await pg.screenshot({ path: OUT + `acct-login-${tag}.png` });
    await pg.fill('[name=password]', 'new-secret-456'); await pg.locator('.acct button[type=submit]').click(); await pg.waitForTimeout(600);
    ok((await pg.locator('h1').innerText()).includes('مریم'), `${tag}: login with the new password`);
    // a session the server no longer knows → signed out quietly
    sessions.clear(); await pg.reload(); await pg.waitForTimeout(1200);
    ok(await pg.locator('h1').innerText() === 'ورود به حساب', `${tag}: expired session → login page`);
    ok(await pg.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${tag}: no horizontal scroll`);
    ok(errs.filter(x => !/status of 400/.test(x)).length === 0, `${tag}: no console errors (400 = the test's wrong password and expired session) ${errs.join(' | ')}`);
    await ctx.close();
  }
  await b.close();
  console.log(fail ? `${fail} failed` : 'all passed'); process.exit(fail ? 1 : 0);
})();
