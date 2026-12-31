const cacheName = 'doitrip-BUILD_VERSION';
const assets = BUILD_ASSETS;

async function install() {
  const cache = await caches.open(cacheName);
  try {
    // Reject a mixed deployment even when every URL responded with 200.
    for (const [path,expected] of Object.entries(assets)) {
      const response = await fetch(path,{cache:'no-store'});
      if (!response.ok || response.redirected) throw Error('Missing '+path);
      const bytes = await response.clone().arrayBuffer();
      const digest = new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
      const hash = Array.from(digest,v=>v.toString(16).padStart(2,'0')).join('');
      if (hash!==expected) throw Error('Version mismatch '+path);
      await cache.put(path,response);
    }
  } catch (error) {
    await caches.delete(cacheName);
    throw error;
  }
}

// No skipWaiting. A recording, replay or export can outlive a deployment.
self.addEventListener('install',event=>event.waitUntil(install()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
  const old = (await caches.keys()).filter(key=>key.startsWith('doitrip-') && key!==cacheName);
  await Promise.all(old.map(key=>caches.delete(key)));
})()));

self.addEventListener('message',event=>{
  if (event.data?.type!=='check-shell') return;
  event.waitUntil((async()=>{
    const reply = ready=>event.ports[0].postMessage(ready);
    if (event.data.release!==cacheName) return reply(false);
    if (event.data.claim) {
      // claim() is scope-wide. Never take over an unrelated first-load tab.
      const windows = await self.clients.matchAll({type:'window',includeUncontrolled:true});
      if (windows.length!==1 || windows[0].id!==event.source.id) return reply(false);
      await self.clients.claim();
    }
    const cache = await caches.open(cacheName);
    const paths = new Set((await cache.keys()).map(req=>new URL(req.url).pathname));
    reply(Object.keys(assets).every(path=>paths.has(path)));
  })());
});

self.addEventListener('fetch',event=>{
  const url = new URL(event.request.url);
  if (event.request.method!=='GET' || url.origin!==self.location.origin) return;
  const path = event.request.mode==='navigate' ? '/index.html' : url.pathname;
  if (!Object.hasOwn(assets,path)) return;
  // Never substitute a live asset from a different release on eviction.
  event.respondWith(caches.open(cacheName).then(async cache=>
    (await cache.match(path)) ?? new Response('Incomplete offline release',{status:503})));
});
