// Offline-first service worker: app shell is cached; bump VERSION on every release.
// Every app on this site shares one Cache Storage: each app only ever touches caches with its own prefix.
const PREFIX = 'seenzhin-', VERSION = PREFIX + 'v49', LEGACY = ['v12'];
const SHELL = [
  './', 'index.html', 'app.css', 'manifest.webmanifest',
  'js/app.js', 'js/market.js', 'js/backup.js', 'js/model.js', 'js/analysis.js', 'js/invoice.js', 'js/db.js', 'js/format.js', 'js/sync.js', 'js/config.js', 'js/orders.js', 'js/site.js', 'js/money.js', 'js/requests.js', 'js/shopopts.js', 'js/push.js', 'js/certificate.js',
  'fonts/Vazirmatn.woff2', 'brand/logo-sun.png', 'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png',
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION && (k.startsWith(PREFIX) || LEGACY.includes(k))).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  // Live market prices (hesab-man's feed) must never come from this app's cache.
  if (url.pathname.endsWith('/data/prices.json')) return;
  // The public website (site/) is a separate product with its own caching; never serve it from the app's cache.
  if (url.pathname.includes('/site/')) return;
  e.respondWith(caches.open(VERSION).then(async cache => {
    const hit = await cache.match(e.request, { ignoreSearch: true });
    const net = fetch(e.request).then(res => { if (res.ok) cache.put(e.request, res.clone()); return res; }).catch(() => hit);
    return hit || net;
  }));
});

// Notifications (decision 35): a new site order, receipt or request; tapping opens the app on the orders.
self.addEventListener('push', e => {
  let m = {}; try { m = e.data ? e.data.json() : {}; } catch { m = { body: e.data && e.data.text() }; }
  e.waitUntil(self.registration.showNotification(m.title || 'سین‌ژین', { body: m.body || '', icon: 'icons/icon-192.png', badge: 'icons/icon-192.png', lang: 'fa', dir: 'rtl', data: { url: m.url || './' }, tag: 'seenzhin-' + Date.now() }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || './', self.registration.scope).href;
  e.waitUntil(clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
    const w = list.find(c => c.url.startsWith(self.registration.scope));
    if (w) { w.postMessage({ go: new URL(url).searchParams.get('go') || '' }); return w.focus(); }
    return clients.openWindow(url);
  }));
});
