// Service Worker Atualizado Área VIP - Limpa Caches Antigos
self.addEventListener('install', (event) => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.map((key) => caches.delete(key)))).then(() => self.clients.claim())
  );
});

// Sem interceptação de cache para garantir dados sempre atualizados
self.addEventListener('fetch', (event) => {
  return;
});
