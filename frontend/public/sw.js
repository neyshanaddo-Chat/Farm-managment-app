// Lets the app install and open without a connection. Pages and files are fetched
// fresh when online and served from the saved copy when offline. API calls are never cached.
const CACHE = 'farm-app-v3';
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(['/', '/index.html', '/manifest.webmanifest', '/icon-192.png', '/pitchfork-icon.svg'])));
  self.skipWaiting();
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))));
  self.clients.claim();
});
// Answers that come back slower than this on a page open are served from the saved copy instead, so a weak
// signal (common on farms) opens the app at once rather than after a long wait. The fresh copy is still saved.
const SLOW_MS = 4000;
const FONTS = ['https://fonts.googleapis.com', 'https://fonts.gstatic.com'];
const save = (req, res) => {
  // Only good answers are kept: an error page from a redeploy or a server hiccup must never become the saved copy.
  if (res.ok && res.type === 'basic') { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
  return res;
};
self.addEventListener('fetch', (e) => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== 'GET') return;
  // The font is kept after the first download, so the lettering does not change when there is no signal.
  if (FONTS.includes(url.origin)) {
    e.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((res) => {
      if (res.ok || res.type === 'opaque') { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
      return res;
    })));
    return;
  }
  if (url.origin !== location.origin || url.pathname.startsWith('/api')) return;
  const saved = () => caches.match(req).then((r) => r || (req.mode === 'navigate' ? caches.match('/index.html') : undefined));
  if (req.mode === 'navigate') {
    // Opening the app: fresh page if it comes quickly and is good, otherwise the saved one.
    e.respondWith(new Promise((resolve) => {
      let done = false;
      const fallback = () => saved().then((r) => { if (!done && r) { done = true; resolve(r); } return r; });
      const timer = setTimeout(fallback, SLOW_MS);
      fetch(req).then((res) => {
        save(req, res);
        if (done) return;
        if (res.status >= 500) return fallback().then((r) => { if (!done) { done = true; resolve(res); } });
        done = true; clearTimeout(timer); resolve(res);
      }).catch(() => fallback().then((r) => { if (!done) { done = true; resolve(r || Response.error()); } }));
    }));
    return;
  }
  e.respondWith(fetch(req).then((res) => save(req, res)).catch(() => saved().then((r) => r || Response.error())));
});

// On install, also save the app's own script and style files named in the page, so the very first visit can
// open later with no signal. Without this, the app could open to a blank screen offline until a second visit.
self.addEventListener('install', (e) => {
  e.waitUntil(fetch('/index.html', { cache: 'no-cache' }).then((res) => (res.ok ? res.text() : '')).then((html) => {
    const files = [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((m) => m[1]);
    return caches.open(CACHE).then((c) => c.addAll(files));
  }).catch(() => undefined));
});
