// Keeps the ski map usable without signal. Only touches files in this folder.
const V = 'ski-21';
const SHELL = ['./', 'app.css', 'app.js', 'router.js', 'map.json', 'contours.json', 'icon.png', 'lib/leaflet.js', 'lib/leaflet.css', 'tiles/list.json'];
self.addEventListener('install', e => e.waitUntil((async () => {
  const c = await caches.open(V); await c.addAll(SHELL.map(u => new Request(u, { cache: 'reload' })));
  const list = await (await c.match('tiles/list.json')).json();
  // Background tiles in small batches; one that fails is picked up when it is first shown.
  for (let i = 0; i < list.length; i += 12) await Promise.all(list.slice(i, i + 12).map(t => c.add('tiles/' + t).catch(() => 0)));
  await self.skipWaiting();
})()));
self.addEventListener('activate', e => e.waitUntil((async () => { for (const k of await caches.keys()) if (k.startsWith('ski-') && k !== V) await caches.delete(k); await self.clients.claim(); })()));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || !u.href.startsWith(self.registration.scope)) return;
  if (u.pathname.endsWith('/version.txt')) return;
  const tile = u.pathname.includes('/tiles/') && u.pathname.endsWith('.webp');
  e.respondWith((async () => {
    const c = await caches.open(V), key = e.request.mode === 'navigate' ? './' : e.request, hit = await c.match(key, { ignoreSearch: true });
    if (tile && hit) return hit;
    try {
      const r = await fetch(tile ? e.request : u.origin + u.pathname + u.search, { ...(tile ? {} : { cache: 'no-cache' }), ...(hit ? { signal: AbortSignal.timeout(4000) } : {}) });
      if (r.ok) c.put(key, r.clone()); return r;
    } catch (x) { if (hit) return hit; throw x; }
  })());
});
