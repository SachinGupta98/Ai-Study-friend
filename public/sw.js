// Only cache immutable, same-origin build assets. Never cache sessions or API data.
const version = 'vidya-assets-2.1';
self.addEventListener('install', event => event.waitUntil(self.skipWaiting()));
self.addEventListener('activate', event => event.waitUntil((async()=>{
  for(const key of await caches.keys()) if(key.startsWith('vidya') && key!==version) await caches.delete(key);
  await self.clients.claim();
})()));
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if(event.request.method!=='GET' || url.origin!==location.origin || !url.pathname.startsWith('/assets/')) return;
  event.respondWith((async()=>{
    const cache = await caches.open(version);
    const found = await cache.match(event.request);
    if(found) return found;
    const response = await fetch(event.request);
    if(response.ok) await cache.put(event.request,response.clone()).catch(()=>{});
    return response;
  })());
});
