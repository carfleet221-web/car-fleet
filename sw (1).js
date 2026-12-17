// Service worker: shows the car-maintenance push on the phone, even when the page is closed.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));

self.addEventListener('push', event => {
  let data = { title: 'تنظيم سيارات القسم', body: '', url: './' };
  try { data = Object.assign(data, event.data.json()); } catch (e) {}
  event.waitUntil(self.registration.showNotification(data.title, {
    body: data.body,
    icon: 'icon.png',
    badge: 'icon.png',
    dir: 'rtl',
    lang: 'ar',
    tag: 'fleet-maintenance',
    data: { url: data.url || './' }
  }));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const target = (event.notification.data && event.notification.data.url) || './';
  event.waitUntil(self.clients.openWindow(target));
});
