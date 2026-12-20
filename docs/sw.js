// Offline shell. Bump V when you change any file so phones pick up the new version.
const V = 'rolodex-public-v1';
const SHELL = ['./', 'index.html', 'style.css', 'wheel.js', 'app.js', 'claude.js', 'examples.js', 'manifest.webmanifest',
  'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png',
  'fonts/nunito.woff2', 'fonts/fraunces.woff2', 'fonts/fraunces-italic.woff2'];
self.addEventListener('install', e => { e.waitUntil(caches.open(V).then(c => c.addAll(SHELL))); self.skipWaiting(); });
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x !== V).map(x => caches.delete(x)))).then(() => self.clients.claim()));
});
// Network first (so updates show up), cache as the fallback when offline. Only our own files; the Claude API is never cached.
self.addEventListener('fetch', e => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== 'GET' || u.origin !== location.origin) return;
  e.respondWith(fetch(r).then(res => {
    if (res.ok) { const cp = res.clone(); caches.open(V).then(c => c.put(r, cp)); }
    return res;
  }).catch(() => caches.match(r, {ignoreSearch: true}).then(m => m || caches.match('index.html'))));
});
