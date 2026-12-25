// Dosyalardan biri değişince SURUM artırılmalı; telefonlar yeni sürümü o zaman indirir.
const ONEK = 'etut-notlari-';
const SURUM = ONEK + 'v0.8.1';
const DOSYALAR = ['./', './index.html', './stil.css', './koyler.js', './ekip.js', './amb-verisi.js', './saha-harita.js', './rapor.js', './amb.js', './dilekce.js', './cizim.js', './uygulama.js', './manifest.webmanifest', './icon-192.png', './icon-512.png'];
// Dilekçe okuma dosyaları büyük ve seyrek değişir; sürüm değişince yeniden indirilmez. Değişirse OKUMA artırılmalı.
const OKUMA = 'etut-okuma-1';
const OKUMA_DOSYALAR = ['./okuma-tesseract.js', './okuma-isci.js', './okuma-cekirdek.js', './tur.traineddata.gz', './okuma-pdf.js', './okuma-pdf-isci.js'];
async function okumaIndir() {
  const c = await caches.open(OKUMA);
  for (const d of OKUMA_DOSYALAR) if (!await c.match(d)) await c.add(d);
}
self.addEventListener('message', e => { if (e.data === 'okuma-indir') e.waitUntil(okumaIndir().catch(x => console.warn('Okuma dosyaları sonra indirilecek', x))); });

self.addEventListener('install', e => e.waitUntil(
  caches.open(SURUM).then(c => c.addAll(DOSYALAR.map(d => new Request(d, { cache: 'reload' })))).then(() => self.skipWaiting())
));
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(k => Promise.all(k.filter(x => (x.startsWith(ONEK) && x !== SURUM) || (x.startsWith('etut-okuma-') && x !== OKUMA)).map(x => caches.delete(x)))).then(() => self.clients.claim())
));
// Önce cihazdaki kopya: zayıf çekimde de hemen açılır.
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.open(SURUM).then(c => c.match(e.request, { ignoreSearch: true })).then(r => r || caches.open(OKUMA).then(c => c.match(e.request))).then(r => r || fetch(e.request)));
});
