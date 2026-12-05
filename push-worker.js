'use strict';

self.addEventListener('push', (event) => {
  event.waitUntil(self.registration.showNotification('Paulen', {
    body: 'Tu sorpresa de hoy te espera.',
    icon: new URL('assets/paulen-icon-192.png', self.registration.scope).href,
    tag: 'paulen-sorpresa',
    renotify: true
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil((async () => {
    const home = new URL('./', self.registration.scope);
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const current = windows.find(({ url }) => new URL('./', url).href === home.href);
    if (current) await current.focus();
    else await self.clients.openWindow(home.href);
  })());
});
