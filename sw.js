// Dosyalardan biri değişince SURUM artırılmalı; telefonlar yeni sürümü o zaman indirir.
const ONEK = 'etut-notlari-';
const SURUM = ONEK + 'v0.5.6';
const DOSYALAR = ['./', './index.html', './stil.css', './koyler.js', './ekip.js', './amb-verisi.js', './saha-harita.js', './rapor.js', './amb.js', './parsel.js', './uygulama.js', './manifest.webmanifest', './icon-192.png', './icon-512.png'];

self.addEventListener('install', e => e.waitUntil(
  caches.open(SURUM).then(c => c.addAll(DOSYALAR.map(d => new Request(d, { cache: 'reload' })))).then(() => self.skipWaiting())
));
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(k => Promise.all(k.filter(x => x.startsWith(ONEK) && x !== SURUM).map(x => caches.delete(x)))).then(() => self.clients.claim())
));
// Önce cihazdaki kopya: zayıf çekimde de hemen açılır.
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.open(SURUM).then(c => c.match(e.request, { ignoreSearch: true })).then(r => r || fetch(e.request)));
});
