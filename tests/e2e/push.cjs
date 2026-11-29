// Notifications row in settings (decision 35): states, turning on (subscription sent with the sync key), test, off.
// The browser's push service is simulated: headless Chromium cannot reach Apple/Google push servers.
const { chromium } = require('playwright');
const OUT = process.env.OUT || '/tmp/seenzhin-shots/';
require('fs').mkdirSync(OUT, { recursive: true });
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
const KEY = 'k'.repeat(64);
(async () => {
  const b = await chromium.launch(), errors = [];
  for (const scheme of ['light', 'dark']) {
    const calls = [];
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, colorScheme: scheme, locale: 'fa-IR', deviceScaleFactor: 2 });
    await ctx.addInitScript(() => {
      let sub = null, perm = 'default';
      window.Notification = { get permission() { return perm; }, requestPermission: async () => (perm = 'granted') };
      const fake = { endpoint: 'https://web.push.apple.com/test-endpoint', toJSON() { return { endpoint: this.endpoint, keys: { p256dh: 'B'.repeat(87), auth: 'a'.repeat(22) } }; }, unsubscribe: async () => { sub = null; return true; } };
      window.PushManager = function () {};
      PushManager.prototype.getSubscription = async () => sub;
      PushManager.prototype.subscribe = async () => (sub = fake);
      const reg = { pushManager: new PushManager(), update: async () => {} };
      Object.defineProperty(navigator, 'serviceWorker', { value: { ready: Promise.resolve(reg), getRegistration: async () => reg, register: async () => reg, addEventListener() {}, controller: null } });
    });
    const pg = await ctx.newPage();
    await pg.route('**/hesab-man/data/prices.json', r => r.fulfill({ json: { at: '2026-11-26T18:25:35Z', now: { silver: { p: 150000 } } } }));
    await pg.route(/supabase\.co/, r => { const u = r.request().url(); const body = r.request().postData(); calls.push([u.split('/').pop(), body ? JSON.parse(body) : null]);
      if (u.includes('/functions/v1/seenzhin-push')) return r.fulfill({ json: r.request().method() === 'GET' ? { publicKey: 'BNT8R_lwXHIKnGM4SNu8pCgnaQHHND61yNUfNLdreyqVP-zzBF9mmPem44eCSxza8NJQCIoAqsf6Juhd3GYE5VE' } : { ok: true } });
      if (u.endsWith('eco_pull')) return r.fulfill({ json: [] });
      return r.fulfill({ json: true }); });
    pg.on('pageerror', e => errors.push(e.message)); pg.on('console', m => m.type() === 'error' && errors.push(m.text()));
    await pg.goto('http://localhost:8771/'); await pg.waitForTimeout(400);
    await pg.evaluate(async key => {
      const db = await new Promise(r => { const q = indexedDB.open('seenzhin', 8); q.onsuccess = () => r(q.result); });
      const put = (o, k) => new Promise(r => { const t = db.transaction('kv', 'readwrite'); t.objectStore('kv').put(o, k); t.oncomplete = r; });
      await put(key, 'syncKey'); await put('seenzhin-test', 'syncUser'); await put('https://kqldulgljqrpwrndiwgc.supabase.co', 'syncServer'); await put(6, 'syncKinds'); await put('servin', 'who');
    }, KEY);
    await pg.reload(); await pg.waitForTimeout(900);
    await pg.click('nav >> text=تنظیمات'); await pg.waitForTimeout(600);
    const on = pg.locator('[data-pushon]');
    ok(await on.count() === 1, scheme + ': «روشن کردن خبرها روی این گوشی»');
    await on.scrollIntoViewIfNeeded(); await pg.screenshot({ path: `${OUT}push-off-${scheme}.png` });
    await on.click(); await pg.waitForTimeout(700);
    const sub = calls.find(c => c[0] === 'push_subscribe');
    ok(sub && sub[1].p_key === KEY && sub[1].p_sub.endpoint.includes('apple') && sub[1].p_label === 'سروین', scheme + ': subscription sent with the sync key and «سروین»');
    ok(await pg.locator('[data-pushtest]').count() === 1, scheme + ': shows «روشن است» with «آزمایش»');
    await pg.locator('[data-pushtest]').scrollIntoViewIfNeeded(); await pg.screenshot({ path: `${OUT}push-on-${scheme}.png` });
    await pg.click('[data-pushtest]'); await pg.waitForTimeout(500);
    ok(calls.some(c => c[0] === 'seenzhin-push' && c[1] && c[1].test), scheme + ': test asks the server for one notification to this phone');
    await pg.click('[data-pushoff]'); await pg.waitForTimeout(600);
    ok(calls.some(c => c[0] === 'push_unsubscribe') && await pg.locator('[data-pushon]').count() === 1, scheme + ': off → server forgets this phone');
    // opened from a notification → site orders
    await pg.goto('http://localhost:8771/?go=requests'); await pg.waitForTimeout(1000);
    ok(!pg.url().includes('go=') && await pg.locator('nav [aria-current], nav .on', { hasText: 'فروش' }).count() >= 1, scheme + ': «?go=requests» opens Sales and cleans the address');
    await ctx.close();
  }
  ok(!errors.length, 'no console errors ' + errors.join(' | '));
  await b.close();
})();
