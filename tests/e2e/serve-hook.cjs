// Usage (when no local web server may run): NODE_PATH=$(npm root -g) node -r ./tests/e2e/serve-hook.cjs tests/e2e/<name>.cjs
// Serves http://localhost:8771/* from the repo inside Playwright (no listening server).
const fs = require('fs'), path = require('path');
const ROOT = process.env.REPO || require('path').resolve(__dirname, '../..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json', '.xml': 'application/xml', '.ico': 'image/x-icon' };
async function route(ctx) {
  await ctx.route(/^http:\/\/localhost:8771\//, r => {
    let p = decodeURIComponent(new URL(r.request().url()).pathname);
    let f = path.join(ROOT, p);
    if (fs.existsSync(f) && fs.statSync(f).isDirectory()) f = path.join(f, 'index.html');
    if (!fs.existsSync(f)) return r.fulfill({ status: 404, body: 'not found' });
    r.fulfill({ status: 200, body: fs.readFileSync(f), headers: { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-store' } });
  });
}
const pw = require(require.resolve('playwright', { paths: [require('child_process').execSync('npm root -g').toString().trim()] }));
for (const t of [pw.chromium, pw.webkit, pw.firefox]) {
  const launch = t.launch.bind(t);
  t.launch = async (...a) => {
    const b = await launch(...a);
    const nc = b.newContext.bind(b);
    b.newContext = async (...o) => { const c = await nc(...o); await route(c); return c; };
    const np = b.newPage.bind(b);
    b.newPage = async (...o) => { const c = await b.newContext(...o); const pg = await c.newPage(); return pg; };
    return b;
  };
}
