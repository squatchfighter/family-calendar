// The ski map is closed. Phones that still run the old saved copy pick this up:
// it deletes that copy, removes itself and reloads any open map, which then shows the closed page.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('ski-')) await caches.delete(k);
  await self.clients.claim();
  const open = await self.clients.matchAll({ type: 'window' });
  await self.registration.unregister();
  for (const c of open) c.navigate(c.url).catch(() => { });
})()));
