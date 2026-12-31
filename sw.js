const CACHE = 'bus-sort-31';
const FILES = [
  './', 'index.html', 'style.css', 'manifest.webmanifest',
  'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png',
  'src/main.js', 'src/render.js', 'src/art.js', 'src/world.js', 'src/street.js', 'src/letters.js', 'src/gl.js', 'src/soft.js', 'src/stage.js', 'src/models.js', 'src/backdrop.js', 'src/crowd.js', 'src/engine.js', 'src/geometry.js', 'src/generator.js', 'src/schedule.js', 'src/lots.js', 'src/lotart.js', 'src/lotshapes.js', 'src/lotmotion.js',
  'src/bots.js', 'src/rng.js', 'src/audio.js', 'src/zoom.js', 'src/screens.js', 'src/backup.js', 'src/worker.js',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => cache.addAll(FILES.map((file) => new Request(file, { cache: 'reload' }))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('bus-sort-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  event.respondWith(
    caches.open(CACHE)
      .then((cache) => cache.match(event.request, { ignoreSearch: true }))
      .then((hit) => hit ?? fetch(event.request)),
  );
});
