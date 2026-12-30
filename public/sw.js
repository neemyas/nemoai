// Service worker do NemoAI (PWA / app Android).
// Regra de ouro: NUNCA guardar resposta de API nem dado de conta.
// Só arquivos estáticos (JS/CSS/ícones) e a página de "sem internet".
const CACHE = 'nemoai-static-v1';
const PRECACHE = ['/offline.html', '/logo.svg', '/icons/icon-192', '/icons/icon-512'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(PRECACHE)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  // API e autenticação: sempre rede, nunca cache.
  if (url.pathname.startsWith('/api/')) return;

  // Navegação: rede primeiro; sem internet, página offline simples.
  if (req.mode === 'navigate') {
    event.respondWith(fetch(req).catch(() => caches.match('/offline.html')));
    return;
  }

  // Estáticos do Next e ícones: cache primeiro, atualiza em segundo plano.
  const isStatic =
    url.pathname.startsWith('/_next/static/') ||
    url.pathname.startsWith('/icons/') ||
    url.pathname === '/logo.svg' ||
    url.pathname === '/offline.html';
  if (!isStatic) return;
  event.respondWith(
    caches.match(req).then((cached) => {
      const network = fetch(req)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE).then((cache) => cache.put(req, copy));
          }
          return res;
        })
        .catch(() => cached);
      return cached || network;
    })
  );
});
