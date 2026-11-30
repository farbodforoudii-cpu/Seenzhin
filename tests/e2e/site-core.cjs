// Website core on phone (iPhone, Android), iPad and laptop, light and dark:
// every page, no horizontal scroll, filters, gallery, save, custom-order form, phone menu, zero console errors.
// Run: python3 -m http.server 8771 (repo root), then node tests/e2e/site-core.cjs   → screenshots in $OUT
const { chromium, devices } = require('playwright');
const OUT = process.env.OUT || '/tmp/seenzhin-site-shots/';
require('fs').mkdirSync(OUT, { recursive: true });
const BASE = 'http://localhost:8771/site/';
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
const SITE = { instagram: 'example_brand', whatsapp: '09120000000', telegram: '', tagline: 'HANDCRAFTED FOR SELF & SPACE', requests: { url: 'https://requests.test/rpc', key: 'k' }, signals: { url: 'https://signals.test/rpc', key: 'k' } };

const DEVICES = [
  ['iphone', { ...devices['iPhone 14'] }],
  ['android', { ...devices['Pixel 7'] }],
  ['android-small', { ...devices['Galaxy S8'] }],          // 360 px, the most common narrow Android width
  ['iphone-se', { ...devices['iPhone SE'] }],              // 320 px, the narrowest supported
  ['ipad', { ...devices['iPad Pro 11'] }],
  ['laptop', { viewport: { width: 1440, height: 900 } }],
];

// The site's own catalog follows the app (real products); these checks run on a fixed sample instead.
const FIX = require('path').join(__dirname, '..', 'fixtures');
const sample = async pg => {
  await pg.route('**/site/data/catalog.json', r => r.fulfill({ path: FIX + '/site-sample-catalog.json' }));
  await pg.route('**/site/img/sample/**', r => r.fulfill({ path: FIX + '/site-sample-img/' + r.request().url().split('/img/sample/')[1] }));
};
(async () => {
  const b = await chromium.launch();
  for (const [name, dev] of DEVICES) for (const scheme of name === 'iphone' || name === 'laptop' ? ['light', 'dark'] : ['light']) {
    const tag = `${name}-${scheme}`, errors = [];
    const ctx = await b.newContext({ ...dev, colorScheme: scheme, locale: 'fa-IR', deviceScaleFactor: 1 });
    const pg = await ctx.newPage();
    await pg.route('**/site/data/site.json', r => r.fulfill({ json: SITE }));
    // Fake server for requests (contract §2): records what arrives; the iPhone run sees the server fail once.
    const got = [], sig = [];
    await pg.route('https://signals.test/rpc', r => { sig.push(JSON.parse(r.request().postData())); return r.fulfill({ json: true }); });
    await pg.route('https://requests.test/rpc', r => { got.push(JSON.parse(r.request().postData())); return r.fulfill(name === 'iphone-se' ? { status: 503, body: 'down' } : { json: { ok: true, id: 'rtest' } }); });
    await sample(pg);
    pg.on('pageerror', e => errors.push(e.message)); pg.on('console', m => m.type() === 'error' && !(name === 'iphone-se' && /status of 503/.test(m.text())) && errors.push(m.text())); // the 503 is the test's own fake outage
    // Phones zoom a too-wide page out instead of scrolling, so compare with the device's real width, not innerWidth.
    const W = (dev.viewport || {}).width;
    const noOverflow = async page => { const [sw, iw] = await pg.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
      ok(sw <= W + 1 && iw <= W + 1, `${tag} ${page}: no horizontal scroll (page ${sw}, window ${iw}, device ${W})`); };
    const shot = async page => pg.screenshot({ path: `${OUT}${tag}-${page}.png`, fullPage: true });

    await pg.goto(BASE); await pg.waitForSelector('.card');
    ok(await pg.locator('.card').count() === 8, `${tag} home: 8 featured`);
    await noOverflow('home'); await shot('home');

    // phone menu
    if (/iphone|android/.test(name)) {
      await pg.click('#menuBtn'); await pg.waitForTimeout(250);
      ok(await pg.isVisible('#nav a[href="#/custom"]'), `${tag}: phone menu opens`);
      await pg.screenshot({ path: `${OUT}${tag}-menu.png` });
      ok(await pg.locator('#nav [data-navc]').first().innerText() === 'ASHNA', `${tag}: ASHNA first in the menu`);   // decision 41
      await pg.click('#nav a[href="#/custom"]'); await pg.waitForTimeout(200);
    }
    await pg.evaluate(() => { location.hash = '#/shop'; });
    await pg.waitForSelector('.tools');
    ok(await pg.locator('.card').count() === 8, `${tag} shop: all 8`);
    await pg.click('.chip:has-text("برای فضا")'); await pg.waitForTimeout(150);   // decision 37: panel + sculpture
    ok(await pg.locator('.card').count() === 2, `${tag} shop: category filter`);
    await pg.click('.chip:has-text("همه")'); await pg.click('.seg a:has-text("موجود")'); await pg.waitForTimeout(150);
    ok(await pg.locator('.card').count() === 5, `${tag} shop: only available → 5`);
    await pg.click('.seg a:has-text("سفارشی")'); await pg.waitForTimeout(150);
    ok(await pg.locator('.card').count() === 3, `${tag} shop: made to order → 3`);
    await pg.click('.seg a:has-text("موجود")'); await pg.waitForTimeout(150);
    await pg.selectOption('select[name=sort]', 'dear'); await pg.waitForTimeout(150);
    ok((await pg.locator('.card-title').first().innerText()).includes('تابلو'), `${tag} shop: most expensive first`);
    await pg.fill('input[name=q]', 'باران'); await pg.waitForTimeout(400);
    ok(await pg.locator('.card').count() === 0, `${tag} shop: search respects «only available»`);
    await pg.goto(BASE + '#/shop?q=' + encodeURIComponent('باران')); await pg.waitForTimeout(200);
    ok(await pg.locator('.card').count() === 1, `${tag} shop: search finds one`);
    await pg.goto(BASE + '#/shop'); await pg.waitForTimeout(200);
    await noOverflow('shop'); await shot('shop');

    // product
    await pg.click('.card-link >> nth=0'); await pg.waitForSelector('.pdp');
    await pg.waitForTimeout(1100);
    ok((await pg.locator('.price.big').innerText()).includes('۱۴٬۵۰۰٬۰۰۰'), `${tag} product: price rolls to the exact value`);
    const phone = (dev.viewport || {}).width < 760;
    ok(await pg.isVisible('.buybar') === phone, `${tag} product: bottom order bar ${phone ? 'shown' : 'hidden'}`);
    if (phone) ok(/سفارش در واتس‌اپ/.test(await pg.locator('.buybar').innerText()), `${tag} product: bar names the action`);
    ok(await pg.locator('.thumb').count() === 3, `${tag} product: 3 photos`);
    await pg.click('.thumb >> nth=2'); await pg.waitForTimeout(700);
    ok(await pg.locator('.thumb.on').getAttribute('data-slide') === '2', `${tag} product: thumbnail moves gallery`);
    const wa = await pg.getAttribute('a[href^="https://wa.me/98912"]', 'href');
    ok(wa && decodeURIComponent(wa).includes('کد محصول: s01'), `${tag} product: WhatsApp message has product code`);
    ok(await pg.locator('[data-dm]').count() >= 1, `${tag} product: Instagram button`);
    ok(await pg.locator('script#ld').count() === 1, `${tag} product: structured data for search engines`);
    await pg.click('.info [data-save]'); await pg.waitForTimeout(150);
    ok(await pg.locator('#savedCount').innerText() === '۱', `${tag} product: saved, header shows ۱`);
    await noOverflow('product'); await shot('product');
    await pg.goto(BASE + '#/saved'); await pg.waitForTimeout(200);
    ok(await pg.locator('.card').count() === 1, `${tag} saved page lists it`);
    await pg.reload(); await pg.waitForSelector('.card');
    ok(await pg.locator('.card').count() === 1, `${tag} saved survives reload`);

    // custom order
    await pg.goto(BASE + '#/custom'); await pg.waitForSelector('[data-custom]');
    await pg.click('[data-custom] button[type=submit]'); await pg.waitForTimeout(200);
    ok(await pg.locator('.err').count() >= 3, `${tag} custom: errors shown`);
    await noOverflow('custom-errors'); await shot('custom-errors');
    await pg.click('.radio:has(input[name=kind][value="جواهر"])'); await pg.click('.radio:has(input[name=metal][value="نقره"])');
    ok((await pg.locator('[data-cta]').innerText()) === 'درخواست جواهر نقره', `${tag} custom: button names the request`);
    await pg.fill('textarea[name=idea]', 'گوشوارهٔ نقره با نقش انار');
    await pg.fill('input[name=name]', 'آزمایش'); await pg.fill('input[name=phone]', '۰۹۱۲۰۰۰۰۰۰۰');
    await pg.click('[data-custom] button[type=submit]'); await pg.waitForSelector('.done');
    ok((await pg.locator('.msg').innerText()).includes('تماس: 09120000000'), `${tag} custom: message ready with digits normalised`);
    await pg.waitForTimeout(300);
    const r0 = got[0] && got[0].p_req;
    ok(got.length === 1 && r0.type === 'custom' && r0.name === 'آزمایش' && r0.phone === '09120000000' && /طرح: گوشوارهٔ نقره/.test(r0.message), `${tag} custom: one request sent to the app`);
    const h2 = await pg.locator('.done h2').innerText();
    ok(name === 'iphone-se' ? h2 === 'پیام آماده است' : h2 === 'درخواست به سین‌ژین رسید', `${tag} custom: says whether it reached the app («${h2}»)`);
    ok(await pg.locator('.done .btn').count() >= 2, `${tag} custom: message buttons still offered`);
    await pg.click('[data-newcustom]'); await pg.click('[data-custom] button[type=submit]'); await pg.waitForSelector('.done'); await pg.waitForTimeout(300);
    ok(got.length === 1, `${tag} custom: unchanged request is not sent twice`);
    await noOverflow('custom-done'); await shot('custom-done');

    for (const p of ['about', 'care', 'contact', 'p/nope', 'nope']) { await pg.goto(BASE + '#/' + p); await pg.waitForTimeout(150); await noOverflow(p); }
    // Demand signals: a product seen twice today counts once; a question is sent once.
    if (name === 'iphone') {
      const pid = await pg.evaluate(async () => (await (await fetch('data/catalog.json')).json()).items[0].id);
      const n0 = sig.length;
      await pg.goto(BASE + '#/p/' + pid); await pg.waitForTimeout(300); await pg.goto(BASE + '#/'); await pg.waitForTimeout(150); await pg.goto(BASE + '#/p/' + pid); await pg.waitForTimeout(300);
      const views = sig.filter(x => x.p_kind === 'view' && x.p_product === pid).length; void n0;
      ok(views === 1, `${tag} signals: product seen twice → one view sent (${views})`);
      const ask = pg.locator('[data-signal="ask"]:visible').first();
      if (await ask.count()) { await ask.evaluate(a => { a.removeAttribute('target'); a.addEventListener('click', e => e.preventDefault()); }); await ask.click(); await pg.waitForTimeout(300);
        ok(sig.some(x => x.p_kind === 'ask' && x.p_product === pid), `${tag} signals: question sent`); }
      ok(sig.every(x => Object.keys(x).sort().join() === 'p_kind,p_product'), `${tag} signals: nothing about the visitor is sent`);
    }
    await pg.goto(BASE + '#/p/nope'); await pg.waitForTimeout(150);
    ok((await pg.locator('main h1').innerText()) === 'پیدا نشد', `${tag}: missing product → not found page`);

    // preview with a catalog exported from the app (contract v1, photo as data URL), memory only
    if (name === 'laptop' && scheme === 'light') {
      const px = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
      const file = { app: 'seenzhin', kind: 'catalog', v: 1, at: new Date().toISOString(), currency: 'IRT', items: [
        { id: 'real1', title: 'اثر از اپ', desc: '', category: 'جواهرات', type: 'گوشواره', material: 'نقره', weight: 8, price: 12000000, availability: 'available', photos: [{ id: 'ph', data: px }] },
        { id: 'real2', title: 'بدون قیمت', desc: '', category: 'تابلوی نقره', type: 'بزرگ', material: 'نقره', weight: null, price: null, availability: 'made-to-order', photos: [] }] };
      await pg.goto(BASE + '#/preview'); await pg.waitForSelector('[data-previewfile]', { state: 'attached' });
      await pg.setInputFiles('[data-previewfile]', { name: 'seenzhin-catalog-2026-11-28.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(file)) });
      await pg.waitForSelector('.ok-note');
      await pg.click('a[href="#/shop"].btn'); await pg.waitForSelector('.card');
      ok(await pg.locator('.card').count() === 2 && await pg.isVisible('.preview-bar'), `${tag} preview: 2 products from the app file, banner shown`);
      ok((await pg.locator('.card:has-text("بدون قیمت") .price').innerText()) === 'تماس بگیرید', `${tag} preview: no price → «تماس بگیرید»`);
      await shot('preview');
      await pg.goto(BASE + '#/preview');
      await pg.setInputFiles('[data-previewfile]', { name: 'x.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ ...file, v: 2 })) });
      await pg.waitForTimeout(200);
      ok(await pg.locator('#toast.show').count() === 1, `${tag} preview: newer catalog version refused`);
      await pg.reload(); await pg.goto(BASE + '#/shop'); await pg.waitForSelector('.card');
      ok(await pg.locator('.card').count() === 8, `${tag} preview: reload returns to sample`);
    }

    // catalog failure → friendly message with retry
    const ctx2 = await b.newContext({ ...dev, colorScheme: scheme });
    const pg2 = await ctx2.newPage(); await sample(pg2);
    await pg2.route('**/site/data/catalog.json', r => r.fulfill({ status: 500, body: '' }));
    await pg2.goto(BASE); await pg2.waitForSelector('[data-retry]');
    ok(true, `${tag}: catalog failure shows retry`); await ctx2.close();

    // Reduced motion: logo only fades, no movement; hover effects never run on touch screens.
    const ctx3 = await b.newContext({ ...dev, colorScheme: scheme, reducedMotion: 'reduce' });
    const pg3 = await ctx3.newPage(); await sample(pg3); await pg3.goto(BASE); await pg3.waitForSelector('.h-img, .brandmark');
    // Decision 37: the hero is a photo (the logo only when no piece has one); with reduced motion it does not move.
    ok(await pg3.evaluate(() => { const h = document.querySelector('.h-img'); return h ? getComputedStyle(h).animationName === 'none' : getComputedStyle(document.querySelector('.brandmark')).animationName === 'fade'; }), `${tag}: reduced motion → hero does not move`);
    await ctx3.close();

    ok(!errors.length, `${tag}: no console errors ${errors.join(' | ')}`);
    await ctx.close();
  }
  await b.close();
})();
