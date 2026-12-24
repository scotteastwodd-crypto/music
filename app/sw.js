// Чтобы приложение открывалось без интернета. Сначала сеть, при неудаче — сохранённая копия.
const CACHE = 'my-music-v1';
const FILES = ['./', 'index.html', 'style.css', 'mobile.js', 'config.js', 'ios.js', 'compress.js', 'sync.js', 'accounts.js', 'update.js', 'loudness.js', 'eq.js', 'media.js', 'scenes.js', 'scenes-hd.js', 'themes.js', 'autosync.js', 'storage.js', 'app.js', 'queue.js', 'crossfade.js', 'stats.js', 'library.js', 'session.js', 'covers.js', 'tools.js', 'share.js', 'lame.min.js', 'motion.js', 'extra.js', 'handoff.js', 'downloader.js', 'similar.js', 'tg.js', 'help.js', 'remote.js', 'verify.js',
  'manifest.webmanifest', 'icon-192.png', 'icon-512.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)));
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith(fetch(e.request).then((res) => {
    if (res.ok) {
      const copy = res.clone();
      caches.open(CACHE).then((c) => c.put(e.request, copy));
    }
    return res;
  }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});
