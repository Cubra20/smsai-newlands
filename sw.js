self.addEventListener('push', e => {
  const d = e.data.json();
  e.waitUntil(self.registration.showNotification(d.title, { body: d.body, tag: d.url, requireInteraction: true, renotify: true, data: d.url, icon: 'images/logo.png.png', vibrate: [300, 150, 300] }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(clients.openWindow(e.notification.data));
});
