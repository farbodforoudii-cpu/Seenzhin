// Live catalog on the site (decision 36): a change in the app shows at once; unreachable or empty server → saved catalog.
const { chromium, devices } = require('playwright');
const fs = require('fs');
const OUT = process.env.OUT || '/tmp/seenzhin-site-shots/'; fs.mkdirSync(OUT, { recursive: true });
let fail = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fail++; };
const saved = JSON.parse(fs.readFileSync(__dirname + '/../fixtures/site-sample-catalog.json', 'utf8'));
const CAT = { 'جواهرات': 'jewelry', 'تابلوی نقره': 'panel', 'تندیس و مجسمه': 'statue' }, MAT = { 'نقره': 'silver', 'برنز': 'bronze', 'طلا': 'gold' };
// The server's public source as the app would send it, built from the saved catalog, then changed as Servin would.
const product = i => ({ id: i.id, title: i.title, desc: i.desc || '', cat: CAT[i.category] || 'jewelry', sub: i.type, material: MAT[i.material] || 'silver', weight: i.weight || 8,
  photos: ['x'], onSite: true, approved: i.price ? { price: i.price } : undefined, stock: null, status: 'available', createdAt: 0 });
const first = saved.items[0], gone = saved.items[1], ear = saved.items.find(i => i.type === 'گوشواره' && i !== first && i !== gone);
const src = { app: 'seenzhin', kind: 'site-source', v: 1, suppliers: { silver: 'self', bronze: 'workshop', gold: 'self' }, sales: [], photos: {}, prep: { min: 7, max: 9 },
  collections: [{ id: 'live-test', name: 'مجموعهٔ آزمایشی', desc: '', status: 'live' }],
  products: saved.items.filter(i => i !== gone).map(i => ({ ...product(i), ...(i === first ? { approved: { price: first.price + 1000000 } } : {}), ...(i === ear ? { collection: 'live-test', single: 6000000 } : {}) })) };
const fa = n => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '٬').replace(/\d/g, d => '۰۱۲۳۴۵۶۷۸۹'[d]);
(async () => {
  const b = await chromium.launch(), errs = [];
  for (const mode of ['live', 'down', 'empty']) {
    const ctx = await b.newContext({ ...devices['iPhone 14'] });
    await ctx.route('**/site/data/catalog.json', r => r.fulfill({ json: saved }));
    await ctx.route('**/site/img/sample/**', r => r.fulfill({ path: __dirname + '/../fixtures/site-sample-img/' + r.request().url().split('/img/sample/')[1] }));
    let asked = 0;
    await ctx.route(/supabase\.co/, r => { const u = r.request().url();
      if (u.endsWith('/seenzhin_site_catalog')) { asked++; const body = JSON.parse(r.request().postData() || '{}');
        if (body.p_photos !== false) return r.fulfill({ status: 400, json: { message: 'photos asked' } });
        return mode === 'down' ? r.abort() : r.fulfill({ json: mode === 'empty' ? { ...src, products: [] } : src }); }
      return r.fulfill({ json: true }); });
    const pg = await ctx.newPage(); pg.on('pageerror', e => errs.push(mode + ': ' + e.message)); pg.on('console', m => m.type() === 'error' && !/ERR_FAILED/.test(m.text()) && errs.push(mode + ': ' + m.text()));
    await pg.goto(`http://localhost:8771/site/#/p/${first.id}`); await pg.waitForTimeout(1800);
    const price = await pg.locator('.info .price.big').innerText();
    if (mode === 'live') {
      ok(asked === 1, 'live: server asked once, without photos');
      ok(price.includes(fa(first.price + 1000000)), `live: new price on the product page (${price})`);
      ok(await pg.locator('.slide img').count() >= 1, 'live: photos still from the saved catalog');
      await pg.goto('http://localhost:8771/site/#/shop'); await pg.waitForTimeout(600);
      ok(await pg.locator('.card').count() === saved.items.length - 1 && !(await pg.locator(`[href="#/p/${gone.id}"]`).count()), 'live: piece taken off the site disappears');
      ok(await pg.locator('footer a[data-navc][href="#/collection/live-test"]').isVisible(), 'live: collection appears in navigation');
      await pg.goto(`http://localhost:8771/site/#/p/${ear.id}`); await pg.waitForTimeout(600);
      ok(await pg.locator('label.radio', { hasText: 'لنگهٔ تک' }).count() === 1, 'live: single earring option shows');
      await pg.screenshot({ path: OUT + 'live-earring.png' });
    } else ok(price.includes(fa(first.price)) && await pg.locator('.info .price.big').count() === 1, `${mode}: saved catalog shown as before (${price})`);
    await ctx.close();
  }
  ok(!errs.length, 'no console errors ' + errs.join(' | '));
  await b.close(); console.log(fail ? `${fail} FAILED` : 'ALL PASS'); process.exit(fail ? 1 : 0);
})();
