// Offline cache: the game works without a connection after the first launch.
const V = 'vertex-tower-v6';
self.addEventListener('install', e => e.waitUntil(caches.open(V).then(c => c.addAll([
  './', './index.html', './manifest.webmanifest', './fonts/fonts.css',
  './js/game.js', './js/vrboot.js', './js/start.js', './js/skins.js', './js/armory.js', './js/skins_catalog.js', './js/RoomEnvironment.js', './js/SkeletonUtils.js', './js/RGBELoader.js', './js/map.js', './js/audio.js', './js/models.js', './js/three.module.js', './js/GLTFLoader.js', './js/BufferGeometryUtils.js',
].map(u => new Request(u, { cache: 'reload' }))).catch(() => {})).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== V).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  e.respondWith(caches.match(e.request).then(r => r || fetch(e.request).then(res => {
    if (res.ok && new URL(e.request.url).origin === location.origin) { const cp = res.clone(); caches.open(V).then(c => c.put(e.request, cp)); }
    return res;
  })));
});
