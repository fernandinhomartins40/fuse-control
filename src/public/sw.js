// Avisos do Fuse Control no celular: mostra o aviso e, no toque, abre a tela certa.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data.json(); } catch { /* aviso sem dados */ }
  e.waitUntil(self.registration.showNotification(d.titulo || 'Fuse Control', {
    body: d.texto || '', tag: d.marca, renotify: Boolean(d.marca), icon: '/static/icone-192.png', badge: '/static/icone-192.png', data: { url: d.url || '/avisos' },
  }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = new URL(e.notification.data?.url || '/avisos', self.location.origin).href;
  e.waitUntil(self.clients.openWindow(url));
});
