'use strict';
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const buyuk = s => String(s ?? '').toLocaleUpperCase('tr-TR');

// Seçenek listeleri: yeni seçenek eklemek için yalnızca burayı değiştirmek yeterli.
const AFET = ['Heyelan', 'Akma', 'Kaya düşmesi', 'Su baskını', 'Çığ', 'Deprem', 'Fırtına', 'Yangın', 'Diğer'];
const YAPI = ['Yığma', 'Betonarme', 'Karma', 'Ahşap'];
const YON = ['Arkasında', 'Önünde', 'Sağında', 'Solunda'];
const ILCELER = Object.keys(window.KOYLER);

// --- Kayıt alanı: yalnızca bu cihaz ---
let db;
const dbAc = () => new Promise((ok, no) => {
  const r = indexedDB.open('etut-notlari', 1);
  r.onupgradeneeded = () => { r.result.createObjectStore('etutler', { keyPath: 'id' }); r.result.createObjectStore('taslak', { keyPath: 'id' }); };
  r.onsuccess = () => ok(r.result);
  r.onerror = () => no(r.error);
});
const islem = (depo, mod, f) => new Promise((ok, no) => {
  const t = db.transaction(depo, mod), r = f(t.objectStore(depo));
  t.oncomplete = () => ok(r?.result);
  t.onerror = t.onabort = () => no(t.error);
});
const hepsi = async () => (await islem('etutler', 'readonly', s => s.getAll())).map(yukselt);
const taslakAl = async () => { const t = await islem('taslak', 'readonly', s => s.get('son')); if (t) yukselt(t.etut); return t; };
const hafiza = {
  al(k, d) { try { return JSON.parse(localStorage.getItem('etut-' + k)) ?? d; } catch { return d; } },
  yaz(k, v) { try { localStorage.setItem('etut-' + k, JSON.stringify(v)); } catch { /* kolaylık verisi, kaybı sorun değil */ } }
};

let toastT;
function toast(m) { $('toast').textContent = m; $('toast').classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => $('toast').classList.remove('show'), 3200); }

// --- Etüt ---
let e = null, kayitli = false, urls = [];
const yeniKat = no => ({ no, konut: no < 0 ? 0 : 1, kisiler: [] });
const yeniBina = () => ({ yapi: '', katlar: [yeniKat(0)] });
const gun = (g = new Date()) => `${g.getFullYear()}-${String(g.getMonth() + 1).padStart(2, '0')}-${String(g.getDate()).padStart(2, '0')}`;
const gunYaz = t => t.split('-').reverse().join('.');
const yeniEtut = () => ({
  id: crypto.randomUUID?.() || `${Date.now()}-${Math.random()}`, olusturma: new Date().toISOString(),
  afet: '', afetTarihi: '', etutTarihi: gun(), ekip: hafiza.al('ekip', []).filter(a => EKIP_AD.includes(a)),
  konum: null, amb: null, ilce: hafiza.al('ilce', ''), koy: '',
  binalar: [yeniBina()], olay: { yok: false, binalar: [], yon: '' }, not: '', fotolar: []
});
const EKIP_AD = window.EKIP.flatMap(g => g.kisiler);
// 0.2.0 ve öncesinde tek kişi vardı ve bina yalnızca konut sayısı tutuyordu.
function yukselt(k) {
  if (!k || !Array.isArray(k.binalar) || k.binalar[0]?.katlar) return k;
  k.binalar = k.binalar.map((b, i) => ({ yapi: b.yapi, katlar: [{ no: 0, konut: b.konut, kisiler: i === 0 && (k.ad || k.tc) ? [{ ad: k.ad || '', tc: k.tc || '' }] : [] }] }));
  delete k.ad; delete k.tc;
  k.afet ??= ''; k.afetTarihi ??= ''; k.etutTarihi ??= gun(new Date(k.olusturma)); k.ekip ??= []; k.not ??= '';
  return k;
}
const katAdi = no => no < 0 ? 'Bodrum' : no === 0 ? 'Zemin kat' : `${no}. kat`;
const binaKonut = b => b.katlar.reduce((t, x) => t + x.konut, 0);
const konutTop = k => k.binalar.reduce((t, b) => t + binaKonut(b), 0);
const binaKisi = b => b.katlar.flatMap(x => x.kisiler);
const kisiler = k => k.binalar.flatMap(binaKisi);

function tcGecerli(t) {
  if (!/^[1-9]\d{10}$/.test(t)) return false;
  const d = [...t].map(Number), tek = d[0] + d[2] + d[4] + d[6] + d[8], cift = d[1] + d[3] + d[5] + d[7];
  return ((tek * 7 - cift) % 10 + 10) % 10 === d[9] && d.slice(0, 10).reduce((a, b) => a + b) % 10 === d[10];
}
// Her eksik, tamamlanacağı sekmeyle birlikte döner.
function eksikListe(k) {
  const x = [], kk = kisiler(k);
  if (!k.afet) x.push(['olay', 'afet türü']);
  if (!k.afetTarihi) x.push(['olay', 'afet tarihi']);
  if (!k.etutTarihi) x.push(['olay', 'etüt tarihi']);
  if (!k.ekip.length) x.push(['olay', 'ekip']);
  if (!k.konum) x.push(['yer', 'konum']);
  if (!k.koy) x.push(['yer', 'köy']);
  if (k.binalar.some(b => !b.yapi)) x.push(['bina', 'yapı cinsi']);
  if (!kk.length) x.push(['bina', 'kişi']);
  else if (kk.some(p => !p.ad)) x.push(['bina', 'isim']);
  if (kk.some(p => !tcGecerli(p.tc))) x.push(['bina', 'TC']);
  if (!k.olay.yok && !(k.olay.binalar.length && k.olay.yon)) x.push(['bina', 'olay yeri']);
  return x;
}
const eksikler = k => eksikListe(k).map(x => x[1]);
function olayYazi(k) {
  if (k.olay.yok) return 'Olay yok';
  if (!k.olay.binalar.length || !k.olay.yon) return '';
  return `Olay ${k.olay.binalar.map(i => `${i + 1}. bina`).join(' ve ')} ${k.olay.yon.toLocaleLowerCase('tr-TR')}`;
}

let taslakT = 0;
function taslakYaz() {
  cizSekme();
  clearTimeout(taslakT);
  const k = e;
  taslakT = setTimeout(() => { taslakT = 0; if (e === k) islem('taslak', 'readwrite', s => s.put({ id: 'son', kayitli, etut: k })).catch(console.error); }, 250);
}
const taslakSil = () => { clearTimeout(taslakT); taslakT = 0; return islem('taslak', 'readwrite', s => s.delete('son')); };

// --- Çizim ---
const chip = (grup, v, secili) => `<button type="button" class="chip" data-${grup}="${esc(v)}" aria-pressed="${secili}">${esc(v)}</button>`;
const stepper = (ad, v, min, max, etiket) => `<button type="button" data-step="${ad}" data-d="-1" aria-label="${etiket} azalt" ${v <= min ? 'disabled' : ''}>−</button><output>${v}</output><button type="button" data-step="${ad}" data-d="1" aria-label="${etiket} artır" ${v >= max ? 'disabled' : ''}>＋</button>`;

function evCiz(yon) {
  // Kuşbakışı: alt kenar binanın önü. Kırmızı alan olayın olduğu taraf.
  const yer = { 'Arkasında': 'M6 3h48v11H6z', 'Önünde': 'M6 46h48v11H6z', 'Sağında': 'M46 6h11v48H46z', 'Solunda': 'M3 6h11v48H3z' }[yon];
  return `<svg viewBox="0 0 60 60" aria-hidden="true">${yer ? `<path d="${yer}" fill="#d72727"/>` : ''}<path d="M18 18h24v24H18z" fill="#cfe0d8" stroke="#0f4c3a" stroke-width="2"/><path d="M18 18l12 12 12-12M30 30v12" fill="none" stroke="#0f4c3a" stroke-width="1.5"/><path d="M27 42h6" stroke="#0f4c3a" stroke-width="5"/></svg>`;
}
function cizKonum() {
  AMB.yaz($('ambResult'), e.amb);
  if (e.konum) {
    const k = e.konum, koor = `${k.enlem.toFixed(6)}, ${k.boylam.toFixed(6)}`;
    $('gpsStatus').textContent = k.elle ? `${koor} (haritadan seçildi)` : `${koor} (GPS, ±${Math.round(k.dogruluk)} m)`;
  }
}
function cizYer() {
  $('ilceBtn').textContent = e.ilce || 'İlçe seç';
  $('ilceBtn').classList.toggle('none', !e.ilce);
  $('koyBtn').textContent = e.koy || (e.ilce ? 'Köy veya mahalle seç' : 'Önce ilçe seç');
  $('koyBtn').classList.toggle('none', !e.koy);
  $('koyBtn').disabled = !e.ilce;
}
function cizTc() {
  const h = $('tcHint'), t = $('tcInput').value;
  h.className = 'hint' + (t.length === 11 ? (tcGecerli(t) ? ' good' : ' bad') : '');
  h.textContent = !t ? '' : t.length < 11 ? `${11 - t.length} hane kaldı` : tcGecerli(t) ? 'Numara geçerli' : 'Numara hatalı görünüyor, tekrar kontrol et';
}
function cizOlay() {
  $('afetChips').innerHTML = AFET.map(a => chip('afet', a, a === e.afet)).join('');
  $('ekipOzet').textContent = e.ekip.length ? `${e.ekip.length} kişi` : '';
  // Listeden çıkarılmış bir ekip üyesi eski kayıtta görünmeye devam eder.
  const eski = e.ekip.filter(a => !EKIP_AD.includes(a));
  $('ekipList').innerHTML = [...window.EKIP, ...(eski.length ? [{ meslek: 'Diğer', kisiler: eski }] : [])].map(g => `<div class="label">${esc(g.meslek)}</div><div class="chips">${g.kisiler.map(a => chip('ekip', a, e.ekip.includes(a))).join('')}</div>`).join('');
}
let seciliBina = 0;
function cizBinalar() {
  seciliBina = Math.min(seciliBina, e.binalar.length - 1);
  $('binaOzet').textContent = `${e.binalar.length} bina, ${konutTop(e)} konut`;
  $('binaStep').innerHTML = stepper('bina', e.binalar.length, 1, 30, 'Bina sayısını');
  $('binaKutular').innerHTML = e.binalar.map((b, i) => `<button type="button" class="kutu" data-kutu="${i}" aria-pressed="${i === seciliBina}">${i + 1}. bina<span>${esc(b.yapi || 'Yapı cinsi yok')}</span><span>${b.katlar.length} kat, ${binaKisi(b).length} kişi</span></button>`).join('');
  const b = e.binalar[seciliBina], bodrum = b.katlar[0].no < 0;
  $('binaDetay').innerHTML = `<h4>${seciliBina + 1}. bina</h4>
    <div class="label">Yapı cinsi</div><div class="yapilar" role="group" aria-label="Yapı cinsi">${YAPI.map(y => chip('yapi', y, y === b.yapi)).join('')}</div>
    <div class="row line"><span class="label">Kat sayısı (zemin dahil)</span><span class="stepper">${stepper('kat', b.katlar.length - bodrum, 1, 20, 'Kat sayısını')}</span></div>
    <div class="row line"><span class="label">Bodrum</span><button type="button" class="chip" data-bodrum aria-pressed="${bodrum}">${bodrum ? 'Bodrum var' : 'Bodrum yok'}</button></div>
    ${b.katlar.map((x, n) => `<div class="kat" data-kat="${n}"><div class="row"><b>${katAdi(x.no)}</b><span>Konut <span class="stepper">${stepper('konut', x.konut, 0, 20, katAdi(x.no) + ' konut sayısını')}</span></span></div>${x.kisiler.map((p, m) => `<button type="button" class="kisi" data-kisi="${m}">${esc(p.ad || 'İsim yok')}<span class="${tcGecerli(p.tc) ? '' : 'bad'}">${esc(p.tc ? p.tc : 'TC yok')}</span></button>`).join('')}<button type="button" class="btn secondary small" data-kisi="yeni">＋ Kişi ekle</button></div>`).join('')}`;
  const o = e.olay;
  $('olaySecim').innerHTML = `<div class="label">Hangi binanın?</div><div class="evler">${e.binalar.map((b, i) => `<button type="button" class="ev" data-ev="${i}" aria-pressed="${o.binalar.includes(i)}">${evCiz(o.binalar.includes(i) ? o.yon : '')}${i + 1}. bina</button>`).join('')}</div>
    <div class="label">Neresinde?</div><div class="chips">${YON.map(y => chip('yon', y, y === o.yon)).join('')}<button type="button" class="chip" data-olayyok aria-pressed="${o.yok}">Olay yok</button></div>`;
}

// --- Sekmeler ---
const SEKME = [['olay', 'Olay'], ['yer', 'Yer'], ['bina', 'Binalar'], ['not', 'Not ve foto']];
let sekme = 'olay';
function cizSekme() {
  const x = eksikListe(e);
  for (const [s] of SEKME) {
    const b = $('tab-' + s);
    b.setAttribute('aria-selected', s === sekme);
    b.classList.toggle('tamam', s !== 'not' && !x.some(y => y[0] === s));
    $('bolum-' + s).hidden = s !== sekme;
  }
  $('tab-bina').setAttribute('aria-disabled', !e.afet);
  const n = SEKME.findIndex(s => s[0] === sekme);
  $('ileriBtn').textContent = n < 3 ? `İleri: ${SEKME[n + 1][1]}` : 'Kaydet';
}
function sekmeAc(s) {
  if (s === 'bina' && !e.afet) { toast('Önce afet türünü seç, binalar sonra açılır.'); s = 'olay'; }
  sekme = s; cizSekme(); scrollTo(0, 0);
}

// --- Kattaki kişiler ---
let kisiYeri = null;
function kisiAc(kat, no) {
  const p = kat.kisiler[no];
  kisiYeri = { kat, no };
  $('kisiBaslik').textContent = `${seciliBina + 1}. bina, ${katAdi(kat.no).toLocaleLowerCase('tr-TR')}`;
  $('adInput').value = p?.ad || ''; $('tcInput').value = p?.tc || '';
  $('kisiSil').hidden = !p;
  cizTc();
  $('kisiDialog').showModal();
  $('adInput').focus();
}
function cizFoto() {
  urls.forEach(u => URL.revokeObjectURL(u)); urls = [];
  $('photoCount').textContent = e.fotolar.length ? `${e.fotolar.length} fotoğraf` : '';
  $('photoGrid').innerHTML = e.fotolar.map((f, i) => { const u = URL.createObjectURL(f.blob); urls.push(u); return `<div class="photo"><img src="${u}" alt="Saha fotoğrafı ${i + 1}"><button type="button" data-fsil="${i}" aria-label="Fotoğraf ${i + 1} sil">✕</button></div>`; }).join('');
}
function formAc(k, eski) {
  gpsDur(); micDur();
  e = k; kayitli = eski;
  $('gpsStatus').textContent = '';
  $('afetTarihi').value = e.afetTarihi; $('etutTarihi').value = e.etutTarihi; $('afetTarihi').max = $('etutTarihi').max = gun();
  $('notInput').value = e.not || '';
  $('micStatus').textContent = '';
  $('formTitle').textContent = eski ? 'Etüdü düzenle' : 'Yeni etüt';
  $('deleteBtn').hidden = !eski;
  seciliBina = 0;
  cizOlay(); cizKonum(); cizYer(); cizBinalar(); cizFoto();
  $('homeView').hidden = true; $('formView').hidden = false;
  sekmeAc('olay');
  if (!e.konum) gpsAl();
}
async function anaEkran() {
  gpsDur(); micDur(); e = null;
  $('formView').hidden = true; $('homeView').hidden = false;
  scrollTo(0, 0);
  await liste();
}

let listeUrl = [], listeNo = 0;
async function liste() {
  const no = ++listeNo;
  const [tum, t] = await Promise.all([hepsi(), taslakAl()]);
  if (no !== listeNo) return;
  tum.sort((a, b) => b.olusturma.localeCompare(a.olusturma));
  const q = buyuk($('searchInput').value.trim());
  const gor = tum.filter(k => buyuk(`${kisiler(k).map(p => `${p.ad} ${p.tc}`).join(' ')} ${k.ilce} ${k.koy} ${k.afet} ${k.ekip.join(' ')} ${k.not}`).includes(q));
  listeUrl.forEach(u => URL.revokeObjectURL(u)); listeUrl = [];
  $('countTitle').textContent = `${tum.length} etüt`;
  const eksik = tum.filter(k => eksikler(k).length).length;
  $('countSub').textContent = !tum.length ? 'Henüz kayıt yok.' : eksik ? `${eksik} kayıtta eksik bilgi var` : 'Tüm kayıtlar tamam';
  $('draftBtn').hidden = !t;
  if (t) $('draftText').textContent = `${[kisiler(t.etut)[0]?.ad, t.etut.koy, t.etut.afet].filter(Boolean).join(', ') || 'Henüz bilgi girilmemiş'}. Devam etmek için dokun.`;
  $('emptyState').hidden = gor.length > 0;
  $('emptyState').textContent = tum.length ? 'Aramaya uyan kayıt yok.' : 'Sahaya vardığında “Yeni etüt”e bas. Konum ve AMB sonucu kendiliğinden gelir.';
  $('recordList').innerHTML = gor.map(k => {
    let im = '<span class="noimg">Foto yok</span>';
    if (k.fotolar[0]) { const u = URL.createObjectURL(k.fotolar[0].blob); listeUrl.push(u); im = `<img src="${u}" alt="">`; }
    const x = eksikler(k);
    return `<button type="button" class="record card" data-id="${esc(k.id)}">${im}<span><b>${esc(kisiler(k)[0]?.ad || 'İsimsiz kayıt')}</b><p>${esc([k.koy, k.ilce].filter(Boolean).join(', '))}</p><p>${esc([k.afet, k.etutTarihi && 'etüt ' + gunYaz(k.etutTarihi)].filter(Boolean).join(', '))}</p><p>${k.binalar.length} bina, ${konutTop(k)} konut${olayYazi(k) ? '. ' + esc(olayYazi(k)) : ''}</p>${k.amb ? `<span class="tag ${k.amb.icinde ? 'in' : 'out'}">AMB ${k.amb.icinde ? 'içinde' : 'dışında'}</span>` : ''}${x.length ? `<span class="tag miss">Eksik: ${esc(x.join(', '))}</span>` : ''}</span></button>`;
  }).join('');
}

// --- GPS ---
let izle = null, gpsT;
function gpsDur() { if (izle !== null) navigator.geolocation.clearWatch(izle); izle = null; clearTimeout(gpsT); $('gpsBtn').disabled = false; }
function konumYaz(enlem, boylam, dogruluk, elle) {
  e.konum = { enlem, boylam, dogruluk, elle, zaman: new Date().toISOString() };
  e.amb = AMB.kontrol(boylam, enlem, dogruluk);
  cizKonum(); taslakYaz();
}
const gpsHata = x => ({ 1: 'Konum izni verilmedi. Telefon ayarlarından izin ver ya da noktayı haritadan seç.', 2: 'Konum belirlenemedi. Açık alanda tekrar dene.', 3: 'GPS cevap vermedi. Tekrar dene.' }[x.code] || 'Konum alınamadı.');
function gpsAl() {
  if (!isSecureContext || !navigator.geolocation) { $('gpsStatus').textContent = 'GPS için uygulama https adresinden açılmalı. Noktayı haritadan seçebilirsin.'; return; }
  gpsDur();
  $('gpsBtn').disabled = true;
  $('gpsStatus').textContent = 'Konum aranıyor…';
  let iyi = Infinity;
  izle = navigator.geolocation.watchPosition(p => {
    const c = p.coords;
    if (c.accuracy < iyi) { iyi = c.accuracy; konumYaz(c.latitude, c.longitude, c.accuracy, false); }
    if (iyi <= 8) gpsDur();
  }, x => { gpsDur(); if (iyi === Infinity) $('gpsStatus').textContent = gpsHata(x); }, { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 });
  // İlk ölçümden sonra da kısa süre daha hassas konum beklenir.
  gpsT = setTimeout(() => { if (iyi < Infinity) gpsDur(); else gpsT = setTimeout(() => { gpsDur(); $('gpsStatus').textContent = 'Konum alınamadı. Tekrar dene ya da haritadan seç.'; }, 10000); }, 15000);
}

// --- Fotoğraf ---
async function fotoEkle(input) {
  const k = e, dosyalar = [...input.files];
  input.value = '';
  for (const f of dosyalar) {
    try {
      const im = await createImageBitmap(f, { imageOrientation: 'from-image' });
      const o = Math.min(1, 1600 / Math.max(im.width, im.height)), c = document.createElement('canvas');
      c.width = Math.round(im.width * o); c.height = Math.round(im.height * o);
      c.getContext('2d').drawImage(im, 0, 0, c.width, c.height); im.close();
      const blob = await new Promise((ok, no) => c.toBlob(b => b ? ok(b) : no(new Error('JPEG')), 'image/jpeg', .8));
      k.fotolar.push({ blob, zaman: new Date().toISOString() });
    } catch (x) { console.error(x); toast('Bir fotoğraf açılamadı.'); }
  }
  if (e === k) { cizFoto(); taslakYaz(); }
}

// --- Konuşarak not ---
const Tanima = window.SpeechRecognition || window.webkitSpeechRecognition;
const KLAVYE = 'Not alanına dokunup klavyedeki mikrofon tuşuyla konuşabilirsin.';
let mic = null;
function micDur(mesaj = '') {
  const m = mic;
  mic = null;
  $('micBtn').setAttribute('aria-pressed', 'false');
  $('micYazi').textContent = 'Konuşarak yaz';
  $('micStatus').textContent = mesaj;
  if (m) try { m.stop(); } catch { /* zaten durmuş */ }
}
function micBasla() {
  if (!Tanima) { $('micStatus').textContent = 'Bu telefonda düğmeyle konuşma desteklenmiyor. ' + KLAVYE; $('notInput').focus(); return; }
  const r = new Tanima(), k = e;
  let once = k.not || '', bos = 0, duydu = false;
  r.lang = 'tr-TR'; r.interimResults = true; r.continuous = false;
  // Tarayıcı her duraklamada dinlemeyi bitirir; "Durdur" denene kadar yeniden başlatılır.
  r.onstart = () => { duydu = false; if (mic === r) $('micStatus').textContent = 'Dinliyorum, konuşabilirsin.'; };
  r.onresult = ev => {
    if (e !== k || r.iptal) return;
    const soz = [...ev.results].map(x => x[0].transcript.trim()).filter(Boolean).join(' ');
    if (!soz) return;
    duydu = true;
    k.not = once + (once && !/\s$/.test(once) ? ' ' : '') + soz;
    $('notInput').value = k.not;
    $('notInput').scrollTop = $('notInput').scrollHeight;
    taslakYaz();
  };
  r.onerror = ev => {
    if (mic !== r || ev.error === 'no-speech' || ev.error === 'aborted') return;
    micDur(ev.error === 'not-allowed' ? 'Mikrofon kullanılamadı. Telefon ayarlarından izin ver. ' + KLAVYE
      : ev.error === 'network' ? 'Konuşma tanıma internet istiyor. Bağlantı yoksa yazarak devam et.'
      : 'Konuşma tanınamadı. ' + KLAVYE);
  };
  r.onend = () => {
    if (mic !== r) return;
    once = k.not || '';
    bos = duydu ? 0 : bos + 1;
    if (bos >= 3) return micDur('Ses gelmediği için dinleme durdu.');
    try { r.start(); } catch { micDur('Dinleme durdu. Devam etmek için yeniden bas.'); }
  };
  mic = r;
  $('micBtn').setAttribute('aria-pressed', 'true');
  $('micYazi').textContent = 'Durdur';
  $('micStatus').textContent = 'Mikrofon açılıyor…';
  try { r.start(); } catch (x) { console.error(x); micDur('Mikrofon açılamadı. ' + KLAVYE); }
}

// --- İlçe ve köy seçimi (aynı liste penceresi) ---
let listeTuru = 'koy';
function ilceListe() {
  $('koyList').innerHTML = ILCELER.map(i => `<button type="button" data-ilce="${esc(i)}" aria-current="${i === e.ilce}">${esc(i)}</button>`).join('');
}
function koyListe() {
  if (listeTuru === 'ilce') return ilceListe();
  const ham = $('koySearch').value.trim(), q = buyuk(ham), hep = window.KOYLER[e.ilce];
  const son = q ? [] : hafiza.al('koy-' + e.ilce, []);
  const d = v => `<button type="button" data-koy="${esc(v)}">${esc(v)}</button>`;
  const bul = hep.filter(v => v.includes(q)).sort((a, b) => b.startsWith(q) - a.startsWith(q));
  $('koyList').innerHTML = (son.length ? `<h4>Son seçilenler</h4>${son.map(d).join('')}<h4>Tüm liste</h4>` : '') + bul.map(d).join('') +
    (q && !hep.includes(q) ? `<button type="button" data-koy="${esc(q)}">Listede yok, “${esc(q)}” olarak yaz</button>` : '');
  $('koyList').scrollTop = 0;
}
function secimAc(tur) {
  listeTuru = tur;
  $('koyBaslik').textContent = tur === 'ilce' ? 'İlçe seç' : `${e.ilce}: köy veya mahalle seç`;
  $('koySearch').value = '';
  $('koySearch').hidden = tur === 'ilce';
  koyListe();
  if (!$('koyDialog').open) $('koyDialog').showModal();
}

// --- Yedek ---
const b64 = b => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => no(r.error); r.readAsDataURL(b); });
async function yedekle() {
  const tum = await hepsi();
  if (!tum.length) return toast('Yedeklenecek kayıt yok.');
  const etutler = [];
  for (const k of tum) etutler.push({ ...k, fotolar: await Promise.all(k.fotolar.map(async f => ({ zaman: f.zaman, veri: await b64(f.blob) }))) });
  const a = document.createElement('a'), g = new Date(), iki = n => String(n).padStart(2, '0');
  a.href = URL.createObjectURL(new Blob([JSON.stringify({ tur: 'etut-notlari', surum: 2, etutler })], { type: 'application/json' }));
  a.download = `Etut_Yedek_${g.getFullYear()}-${iki(g.getMonth() + 1)}-${iki(g.getDate())}_${iki(g.getHours())}${iki(g.getMinutes())}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  toast(`${tum.length} kayıt yedeklendi. Dosyada TC numaraları var, güvenli yerde sakla.`);
}
function yedektenCoz(k) {
  if (!k || typeof k.id !== 'string' || !Array.isArray(k.binalar) || !k.binalar.length) throw new Error('bozuk kayıt');
  yukselt(k);
  const b = yeniEtut(), yazi = v => typeof v === 'string' ? v : '';
  const sayi = v => typeof v === 'number' && Number.isFinite(v);
  b.id = k.id; b.olusturma = yazi(k.olusturma) || b.olusturma;
  b.guncelleme = yazi(k.guncelleme) || b.olusturma;
  for (const a of ['ilce', 'koy', 'not']) b[a] = yazi(k[a]);
  for (const a of ['afetTarihi', 'etutTarihi']) b[a] = /^\d{4}-\d\d-\d\d$/.test(k[a]) ? k[a] : '';
  b.afet = AFET.includes(k.afet) ? k.afet : '';
  b.ekip = (k.ekip || []).filter(a => typeof a === 'string');
  if (!ILCELER.includes(b.ilce)) b.ilce = '';
  if (k.konum && sayi(k.konum.enlem) && sayi(k.konum.boylam)) {
    b.konum = { enlem: k.konum.enlem, boylam: k.konum.boylam, dogruluk: sayi(k.konum.dogruluk) ? k.konum.dogruluk : 0, elle: !!k.konum.elle, zaman: yazi(k.konum.zaman) };
    b.amb = AMB.kontrol(b.konum.boylam, b.konum.enlem, b.konum.dogruluk);
  }
  b.binalar = k.binalar.map(x => ({ 
    yapi: YAPI.includes(x.yapi) ? x.yapi : '',
    katlar: x.katlar.map(y => ({ no: Math.trunc(+y.no) || 0, konut: Math.max(0, Math.trunc(+y.konut) || 0), kisiler: y.kisiler.map(p => ({ ad: yazi(p.ad), tc: yazi(p.tc) })) }))
  }));
  if (b.binalar.some(x => !x.katlar.length)) throw new Error('katsız bina');
  b.olay = { yok: !!k.olay?.yok, binalar: (k.olay?.binalar || []).filter(i => b.binalar[i]), yon: YON.includes(k.olay?.yon) ? k.olay.yon : '' };
  b.fotolar = (k.fotolar || []).map(f => {
    const [bas, veri] = f.veri.split(',');
    if (!/^data:image\/jpeg;base64$/.test(bas)) throw new Error('fotoğraf türü');
    return { zaman: yazi(f.zaman), blob: new Blob([Uint8Array.from(atob(veri), c => c.charCodeAt(0))], { type: 'image/jpeg' }) };
  });
  return b;
}
async function yedektenAl(dosya) {
  try {
    const y = JSON.parse(await dosya.text());
    if (y.tur !== 'etut-notlari') throw new Error('tür');
    const gelen = y.etutler.map(yedektenCoz);
    const eski = new Map((await hepsi()).map(k => [k.id, k]));
    // Aynı kayıt iki yerde de varsa son düzenlenen kalır.
    const yaz = gelen.filter(k => !eski.has(k.id) || (eski.get(k.id).guncelleme || '') < k.guncelleme);
    await islem('etutler', 'readwrite', s => { yaz.forEach(k => s.put(k)); });
    toast(`${yaz.length} kayıt alındı, ${gelen.length - yaz.length} kayıt zaten günceldi.`);
    await liste();
  } catch (x) { console.error(x); toast('Bu dosya okunamadı. Uygulamanın yedek dosyasını seç.'); }
}

async function kaydet() {
  const k = e;
  micDur();
  k.guncelleme = new Date().toISOString();
  $('saveBtn').disabled = true;
  try {
    await islem('etutler', 'readwrite', s => s.put(k));
    await taslakSil();
    const x = eksikler(k);
    await anaEkran();
    toast(x.length ? `Kaydedildi. Eksik: ${x.join(', ')}` : 'Etüt kaydedildi.');
  } catch (x) { console.error(x); toast('Kaydedilemedi. Telefonun boş alanını kontrol et.'); }
  finally { $('saveBtn').disabled = false; }
}

let onayla = null;
function onay(metin, dugme, f) { $('confirmText').textContent = metin; $('confirmOk').textContent = dugme; onayla = f; $('confirmDialog').showModal(); }

// --- Olaylar ---
document.addEventListener('click', ev => {
  const b = ev.target.closest('button');
  if (!b) return;
  const d = b.dataset;
  if ('close' in d) return b.closest('dialog').close();
  if (d.id) return hepsi().then(t => { const k = t.find(x => x.id === d.id); if (k) formAc(k, true); });
  if (!e) return;
  const o = e.olay;
  if (d.ilce) { if (e.ilce !== d.ilce) { e.ilce = d.ilce; e.koy = ''; hafiza.yaz('ilce', d.ilce); } cizYer(); taslakYaz(); return secimAc('koy'); }
  if (d.koy) {
    e.koy = d.koy;
    hafiza.yaz('koy-' + e.ilce, [d.koy, ...hafiza.al('koy-' + e.ilce, []).filter(v => v !== d.koy)].slice(0, 4));
    $('koyDialog').close(); cizYer(); return taslakYaz();
  }
  if (d.fsil) { e.fotolar.splice(+d.fsil, 1); cizFoto(); return taslakYaz(); }
  if (d.tab) return sekmeAc(d.tab);
  if (d.afet) { e.afet = e.afet === d.afet ? '' : d.afet; cizOlay(); taslakYaz(); return odak(b); }
  if (d.ekip) {
    e.ekip = e.ekip.includes(d.ekip) ? e.ekip.filter(a => a !== d.ekip) : [...e.ekip, d.ekip];
    hafiza.yaz('ekip', e.ekip); cizOlay(); taslakYaz(); return odak(b);
  }
  const bina = e.binalar[seciliBina], kat = bina.katlar[b.closest('.kat')?.dataset.kat];
  const bitir = () => { cizBinalar(); taslakYaz(); odak(b); };
  // İçinde kişi olan kat veya bina sorulmadan silinmez.
  const sil = (n, ne, f) => {
    if (n) return onay(`${ne} ve içindeki ${n} kişi silinsin mi?`, 'Sil', () => { f(); bitir(); });
    f(); bitir();
  };
  if (d.kisi) return kisiAc(kat, d.kisi === 'yeni' ? kat.kisiler.length : +d.kisi);
  if (d.kutu) { seciliBina = +d.kutu; cizBinalar(); return odak(b); }
  if (d.step === 'bina') {
    if (d.d === '1') e.binalar.push(yeniBina());
    else return sil(binaKisi(e.binalar.at(-1)).length, `${e.binalar.length}. bina`, () => { e.binalar.pop(); o.binalar = o.binalar.filter(i => i < e.binalar.length); });
  } else if (d.step === 'kat') {
    if (d.d === '1') bina.katlar.push(yeniKat(bina.katlar.at(-1).no + 1));
    else return sil(bina.katlar.at(-1).kisiler.length, katAdi(bina.katlar.at(-1).no), () => bina.katlar.pop());
  } else if ('bodrum' in d) {
    if (bina.katlar[0].no < 0) return sil(bina.katlar[0].kisiler.length, 'Bodrum', () => bina.katlar.shift());
    bina.katlar.unshift(yeniKat(-1));
  } else if (d.step === 'konut') kat.konut += +d.d;
  else if (d.yapi) bina.yapi = bina.yapi === d.yapi ? '' : d.yapi;
  else if (d.ev) { const i = +d.ev; o.yok = false; o.binalar = o.binalar.includes(i) ? o.binalar.filter(x => x !== i) : [...o.binalar, i].sort((a, c) => a - c); }
  else if (d.yon) { o.yok = false; o.yon = o.yon === d.yon ? '' : d.yon; if (o.yon && e.binalar.length === 1) o.binalar = [0]; }
  else if ('olayyok' in d) e.olay = { yok: !o.yok, binalar: [], yon: '' };
  else return;
  bitir();
});
// Bölüm yeniden çizilince odak aynı düğmede kalsın.
function odak(b) {
  const izi = Object.entries(b.dataset).map(([k, v]) => `[data-${k}="${CSS.escape(v)}"]`).join(''), kat = b.closest('.kat')?.dataset.kat;
  document.querySelector((kat ? `.kat[data-kat="${kat}"] ` : '#formView ') + izi)?.focus({ preventScroll: true });
}
$('newBtn').onclick = () => {
  if ($('draftBtn').hidden) formAc(yeniEtut(), false);
  else onay('Yarım kalan etüt silinip yenisi açılsın mı?', 'Sil ve yeni aç', async () => { await taslakSil(); formAc(yeniEtut(), false); });
};
$('draftBtn').onclick = async () => { const t = await taslakAl(); if (t) formAc(t.etut, t.kayitli); };
$('backBtn').onclick = async () => {
  // Bekleyen değişiklik hemen yazılır; geri dönünce yarım kalan etüt olarak durur.
  const k = e;
  gpsDur();
  if (taslakT) { clearTimeout(taslakT); taslakT = 0; await islem('taslak', 'readwrite', s => s.put({ id: 'son', kayitli, etut: k })); }
  anaEkran();
};
$('saveBtn').onclick = kaydet;
$('deleteBtn').onclick = () => onay('Bu etüt ve fotoğrafları silinsin mi? Geri alınamaz.', 'Sil', async () => {
  await islem('etutler', 'readwrite', s => s.delete(e.id)); await taslakSil(); await anaEkran(); toast('Etüt silindi.');
});
$('confirmOk').onclick = () => { $('confirmDialog').close(); onayla?.(); };
$('gpsBtn').onclick = gpsAl;
$('ilceBtn').onclick = () => secimAc('ilce');
$('koyBtn').onclick = () => secimAc('koy');
$('micBtn').onclick = () => { if (mic) micDur(); else micBasla(); };
// Elle yazmaya başlanınca dinleme kapanır ki yazılanın üzerine yazılmasın.
$('notInput').oninput = ev => { if (mic) { mic.iptal = true; micDur(); } e.not = ev.target.value; taslakYaz(); };
$('koySearch').oninput = koyListe;
$('ileriBtn').onclick = () => {
  const n = SEKME.findIndex(s => s[0] === sekme);
  if (n < 3) sekmeAc(SEKME[n + 1][0]); else kaydet();
};
for (const a of ['afetTarihi', 'etutTarihi']) $(a).onchange = ev => { e[a] = ev.target.value; taslakYaz(); };
$('tcInput').oninput = ev => { ev.target.value = ev.target.value.replace(/\D/g, ''); cizTc(); };
$('adInput').onkeydown = ev => { if (ev.key === 'Enter') { ev.preventDefault(); $('tcInput').focus(); } };
$('kisiForm').onsubmit = ev => {
  ev.preventDefault();
  const p = { ad: $('adInput').value.trim().replace(/\s+/g, ' '), tc: $('tcInput').value };
  if (!p.ad && !p.tc) return toast('İsim ya da TC gir.');
  kisiYeri.kat.kisiler[kisiYeri.no] = p;
  $('kisiDialog').close(); cizBinalar(); taslakYaz();
};
$('kisiSil').onclick = () => { kisiYeri.kat.kisiler.splice(kisiYeri.no, 1); $('kisiDialog').close(); cizBinalar(); taslakYaz(); };
$('cameraInput').onchange = ev => fotoEkle(ev.target);
$('galleryInput').onchange = ev => fotoEkle(ev.target);
$('searchInput').oninput = liste;
$('backupBtn').onclick = () => yedekle().catch(x => { console.error(x); toast('Yedek alınamadı.'); });
$('restoreBtn').onclick = () => $('restoreInput').click();
$('restoreInput').onchange = async ev => { const f = ev.target.files[0]; ev.target.value = ''; if (f) await yedektenAl(f); };
const haritaSec = () => {
  const n = e.konum && [e.konum.boylam, e.konum.enlem];
  AMB.ac({ nokta: n, konum: n && !e.konum.elle ? n : null, sec: (lon, lat) => { gpsDur(); konumYaz(lat, lon, 0, true); } });
};
$('pickBtn').onclick = $('ambResult').onclick = haritaSec;
$('ambBtn').onclick = () => { AMB.ac({}); haritaGps(); };
$('mapGps').onclick = haritaGps;
function haritaGps() {
  if (!isSecureContext || !navigator.geolocation) return toast('GPS için uygulama https adresinden açılmalı.');
  navigator.geolocation.getCurrentPosition(p => { if ($('mapDialog').open) AMB.git(p.coords.longitude, p.coords.latitude); }, x => toast(gpsHata(x)), { enableHighAccuracy: true, timeout: 20000 });
}
const ag = () => { $('netBadge').textContent = navigator.onLine ? 'Çevrimiçi' : 'Çevrimdışı'; };
addEventListener('online', ag); addEventListener('offline', ag);

(async () => {
  ag();
  try { db = await dbAc(); } catch (x) { console.error(x); $('countSub').textContent = 'Bu tarayıcı kayıt tutmaya izin vermiyor. Gizli sekmede olabilirsin.'; $('newBtn').disabled = true; return; }
  navigator.storage?.persist?.();
  await liste();
  // Yeni sürüm inince ana ekrandayken kendini yeniler; form açıkken beklemede kalır.
  if (navigator.serviceWorker?.controller) navigator.serviceWorker.addEventListener('controllerchange', () => { if (!e) location.reload(); });
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('./sw.js').catch(x => console.warn('Çevrimdışı kurulum yapılamadı:', x));
})();
