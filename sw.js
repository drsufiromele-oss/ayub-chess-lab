/* Ayub Chess Lab — service worker (luar talian)
   Strategi: rangkaian dahulu (supaya kemas kini sampai), cache sandaran bila luar talian. */
var CACHE = 'ayubchess-v6';
var ASSETS = [
  './', './index.html', './styles.css', './app.js', './data.js',
  './vendor/chess.global.js', './vendor/sf/stockfish.asm.js', './manifest.webmanifest',
  './icons/icon-192.png', './icons/icon-512.png',
  './pieces/wK.svg', './pieces/wQ.svg', './pieces/wR.svg', './pieces/wB.svg', './pieces/wN.svg', './pieces/wP.svg',
  './pieces/bK.svg', './pieces/bQ.svg', './pieces/bR.svg', './pieces/bB.svg', './pieces/bN.svg', './pieces/bP.svg'
];
self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(ASSETS); }).then(function () { return self.skipWaiting(); }));
});
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (ks) {
    return Promise.all(ks.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});
self.addEventListener('fetch', function (e) {
  if (e.request.method !== 'GET') return;
  e.respondWith(
    fetch(e.request).then(function (resp) {
      var copy = resp.clone();
      caches.open(CACHE).then(function (c) { c.put(e.request, copy); });
      return resp;
    }).catch(function () {
      return caches.match(e.request).then(function (r) { return r || caches.match('./index.html'); });
    })
  );
});
