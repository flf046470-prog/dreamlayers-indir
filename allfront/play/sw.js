// Offline cache: the game works without a connection after the first launch.
const V = 'allfront-v9';
self.addEventListener('install', e => e.waitUntil(caches.open(V).then(c => c.addAll([
  './', './index.html', './manifest.webmanifest', './fonts/fonts.css',
  './sfx/explosion_1.mp3', './sfx/explosion_2.mp3', './sfx/explosion_3.mp3', './sfx/explosion_4.mp3', './sfx/pistol_1.mp3', './sfx/pistol_2.mp3', './sfx/pistol_3.mp3', './sfx/pistol_4.mp3', './sfx/ricochet_1.mp3', './sfx/rifle_1.mp3', './sfx/rifle_2.mp3', './sfx/rifle_3.mp3', './sfx/rifle_4.mp3', './sfx/shotgun_1.mp3', './sfx/shotgun_2.mp3', './sfx/shotgun_3.mp3', './sfx/smg_1.mp3', './sfx/smg_2.mp3', './sfx/smg_3.mp3', './sfx/sniper_1.mp3', './sfx/sniper_2.mp3', './sfx/sniper_3.mp3', './sfx/suppressed_1.mp3', './js/BufferGeometryUtils.js', './js/GLTFLoader.js', './js/RGBELoader.js', './js/SkeletonUtils.js', './js/armory.js', './js/audio.js', './js/career.js', './js/game.js', './js/vrboot.js', './js/start.js', './js/license.js', './js/unlock.js', './js/i18n.js', './js/i18n_ext.js', './js/attachments.js', './js/missions.js', './js/maps.js', './js/models.js', './js/peerjs.min.js', './js/skins.js', './js/skins_catalog.js', './js/three.module.js', './js/voice.js', './js/weapons.js', './js/maps/forgepoint.js', './js/maps/holdline.js', './js/maps/hullgrave.js', './js/maps/nightsafe.js', './js/maps/nightsafe_layout.js', './js/maps/northgate.js', './js/maps/saltwell.js', './js/maps/sandglass.js', './js/maps/spillway.js', './js/maps/sublevel.js', './js/maps/sunstone.js', './js/maps/tailwind.js', './js/maps/timberfall.js', './js/maps/vertex-tower.js',
].map(u => new Request(u, { cache: 'reload' }))).catch(() => {})).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== V).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  e.respondWith(caches.match(e.request).then(r => r || fetch(e.request).then(res => {
    if (res.ok && new URL(e.request.url).origin === location.origin) { const cp = res.clone(); caches.open(V).then(c => c.put(e.request, cp)); }
    return res;
  })));
});
