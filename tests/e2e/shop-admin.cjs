// App → site customer accounts (decision 32): list and temporary password, only with the account's key.
// Run: python3 -m http.server 8771 (repo root), then NODE_PATH=$(npm root -g) node tests/e2e/shop-admin.cjs
const { chromium } = require('playwright');
const OUT = process.env.OUT || '/tmp/seenzhin-shots/'; require('fs').mkdirSync(OUT, { recursive: true });
let fail = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fail++; };
(async () => {
  const b = await chromium.launch();
  const spaces = new Set(); let resets = [];
  const custs = [{ id: 'c1', phone: '09123456789', name: 'مریم کاظمی', email: 'm@example.com' }, { id: 'c2', phone: '09350000000', name: 'سارا', email: null }];
  const handle = async route => {
    const fn = route.request().url().split('/rpc/')[1], a = JSON.parse(route.request().postData());
    if (fn === 'eco_create_space') { spaces.add(a.p_key); return route.fulfill({ json: true }); }
    if (!spaces.has(a.p_key)) return route.fulfill({ status: 400, json: { message: 'unknown sync key' } });
    if (fn === 'eco_pull') return route.fulfill({ json: [] });
    if (fn === 'eco_push') return route.fulfill({ json: a.p_rows.length });
    if (fn === 'shop_admin_customers') return route.fulfill({ json: custs });
    if (fn === 'shop_admin_reset') { resets.push(a.p_customer); return route.fulfill({ json: '48213907' }); }
    return route.fulfill({ status: 400, json: { message: '?' } });
  };
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block', permissions: ['clipboard-read', 'clipboard-write'] });
  await ctx.route('**/rest/v1/rpc/*', handle);
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('dialog', d => d.accept());
  await p.goto('http://localhost:8771/'); await p.waitForTimeout(800);
  await p.click('[data-tab="settings"]');
  ok(await p.locator('[data-shopload]').count() === 0, 'not signed in → no customer accounts box');
  await p.fill('#su', 'zz-shop-' + Date.now().toString(36)); await p.fill('#sp', 'test-pass-123'); await p.click('[data-signin]'); await p.waitForTimeout(5000);
  await p.click('[data-tab="settings"]'); await p.waitForTimeout(300);
  await p.click('[data-shopload]'); await p.waitForTimeout(600);
  ok(await p.locator('[data-shopreset]').count() === 2, 'list shows both customers');
  await p.click('[data-shopreset="c2"]'); await p.waitForTimeout(600);
  ok(resets.join() === 'c2' && (await p.locator('.cell.sub b[dir=ltr]').innerText()) === '48213907', 'temporary password made and shown once');
  await p.locator('[data-shopmsg]').scrollIntoViewIfNeeded();
  await p.screenshot({ path: OUT + 'app-shop-accounts.png' });
  await p.click('[data-shopmsg]'); await p.waitForTimeout(300);
  const msg = await p.evaluate(() => navigator.clipboard.readText());
  ok(msg.includes('48213907') && msg.includes('09350000000'), 'message for the customer has the phone and the password');
  ok(errs.length === 0, 'no errors ' + errs.join(' | '));
  await b.close(); console.log(fail ? `${fail} failed` : 'all passed'); process.exit(fail ? 1 : 0);
})();
