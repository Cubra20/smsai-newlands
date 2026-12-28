self.addEventListener('push', e => {
  const d = e.data.json();
  e.waitUntil(self.registration.showNotification(d.title, { body: d.body, tag: d.url, requireInteraction: true, renotify: true, data: d.url, icon: 'images/logo.png.png', vibrate: [300, 150, 300] }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(clients.openWindow(e.notification.data));
});

// ---- Installable POS: keep the register openable when the connection drops ----
const CACHE = 'nl-pos-v1';
const SHELL = ['/pos.html', '/style.css', '/app.css', '/theme.css', '/ui.css', '/toast.js', '/shop.js', '/pos.js', '/posapp.js', '/register.js', '/celebrate.js', '/offline.js'];
const DATA = /^\/api\/(shops\/\d+\/menu|staff\/(me|till|pos-settings))$/;
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  const image = url.pathname.startsWith('/images/');
  if (!image && !SHELL.includes(url.pathname) && !DATA.test(url.pathname)) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE), saved = await cache.match(e.request, { ignoreSearch: true });
    if (image && saved) return saved;
    const fresh = fetch(e.request).then(r => {
      // A signed-out answer removes the saved copy, so a cached sign-in never outlives the real one.
      if (r.ok && !r.redirected) cache.put(e.request, r.clone()); else if (r.status === 401) cache.delete(e.request);
      return r;
    });
    if (!saved) return fresh;
    // Network first; fall back to the saved copy after 3 seconds or on failure.
    return Promise.race([fresh, new Promise((_, no) => setTimeout(no, 3000))]).catch(() => saved);
  })());
});
