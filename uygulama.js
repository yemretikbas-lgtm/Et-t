'use strict';
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const buyuk = s => String(s ?? '').toLocaleUpperCase('tr-TR');

// Seçenek listeleri: yeni seçenek eklemek için yalnızca burayı değiştirmek yeterli.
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
const hepsi = () => islem('etutler', 'readonly', s => s.getAll());
const hafiza = {
  al(k, d) { try { return JSON.parse(localStorage.getItem('etut-' + k)) ?? d; } catch { return d; } },
  yaz(k, v) { try { localStorage.setItem('etut-' + k, JSON.stringify(v)); } catch { /* kolaylık verisi, kaybı sorun değil */ } }
};

let toastT;
function toast(m) { $('toast').textContent = m; $('toast').classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => $('toast').classList.remove('show'), 3200); }

// --- Etüt ---
let e = null, kayitli = false, urls = [];
const yeniBina = () => ({ yapi: '', konut: 1 });
const yeniEtut = () => ({
  id: crypto.randomUUID?.() || `${Date.now()}-${Math.random()}`, olusturma: new Date().toISOString(),
  konum: null, amb: null, ilce: hafiza.al('ilce', ''), koy: '', ad: '', tc: '',
  binalar: [yeniBina()], olay: { yok: false, binalar: [], yon: '' }, fotolar: []
});
const konutTop = k => k.binalar.reduce((t, b) => t + b.konut, 0);

function tcGecerli(t) {
  if (!/^[1-9]\d{10}$/.test(t)) return false;
  const d = [...t].map(Number), tek = d[0] + d[2] + d[4] + d[6] + d[8], cift = d[1] + d[3] + d[5] + d[7];
  return ((tek * 7 - cift) % 10 + 10) % 10 === d[9] && d.slice(0, 10).reduce((a, b) => a + b) % 10 === d[10];
}
function eksikler(k) {
  const x = [];
  if (!k.konum) x.push('konum');
  if (!k.koy) x.push('köy');
  if (!k.ad.trim()) x.push('isim');
  if (!tcGecerli(k.tc)) x.push('TC');
  if (k.binalar.some(b => !b.yapi)) x.push('yapı türü');
  if (!k.olay.yok && !(k.olay.binalar.length && k.olay.yon)) x.push('olay yeri');
  return x;
}
function olayYazi(k) {
  if (k.olay.yok) return 'Olay yok';
  if (!k.olay.binalar.length || !k.olay.yon) return '';
  return `Olay ${k.olay.binalar.map(i => `Bina ${i + 1}`).join(' ve ')} ${k.olay.yon.toLocaleLowerCase('tr-TR')}`;
}

let taslakT = 0;
function taslakYaz() {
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
  $('ilceChips').innerHTML = ILCELER.map(i => chip('ilce', i, i === e.ilce)).join('');
  $('koyBtn').textContent = e.koy || (e.ilce ? 'Köy veya mahalle seç' : 'Önce ilçe seç');
  $('koyBtn').classList.toggle('none', !e.koy);
  $('koyBtn').disabled = !e.ilce;
}
function cizTc() {
  const h = $('tcHint'), t = e.tc;
  h.className = 'hint' + (t.length === 11 ? (tcGecerli(t) ? ' good' : ' bad') : '');
  h.textContent = !t ? '' : t.length < 11 ? `${11 - t.length} hane kaldı` : tcGecerli(t) ? 'Numara geçerli' : 'Numara hatalı görünüyor, tekrar kontrol et';
}
function cizBinalar() {
  $('binaOzet').textContent = `${e.binalar.length} bina, ${konutTop(e)} konut`;
  $('binaStep').innerHTML = stepper('bina', e.binalar.length, 1, 30, 'Bina sayısını');
  $('binaList').innerHTML = e.binalar.map((b, i) => `<div class="bina" data-i="${i}"><div class="row"><b>Bina ${i + 1}</b><span>Konut <span class="stepper">${stepper('konut', b.konut, 0, 99, 'Konut sayısını')}</span></span></div><div class="chips" role="group" aria-label="Bina ${i + 1} yapı türü">${YAPI.map(y => chip('yapi', y, y === b.yapi)).join('')}</div></div>`).join('');
  const o = e.olay;
  $('olaySecim').innerHTML = `<div class="label">Hangi binanın?</div><div class="evler">${e.binalar.map((b, i) => `<button type="button" class="ev" data-ev="${i}" aria-pressed="${o.binalar.includes(i)}">${evCiz(o.binalar.includes(i) ? o.yon : '')}Bina ${i + 1}</button>`).join('')}</div>
    <div class="label">Neresinde?</div><div class="chips">${YON.map(y => chip('yon', y, y === o.yon)).join('')}<button type="button" class="chip" data-olayyok aria-pressed="${o.yok}">Olay yok</button></div>`;
}
function cizFoto() {
  urls.forEach(u => URL.revokeObjectURL(u)); urls = [];
  $('photoCount').textContent = e.fotolar.length ? `${e.fotolar.length} fotoğraf` : '';
  $('photoGrid').innerHTML = e.fotolar.map((f, i) => { const u = URL.createObjectURL(f.blob); urls.push(u); return `<div class="photo"><img src="${u}" alt="Saha fotoğrafı ${i + 1}"><button type="button" data-fsil="${i}" aria-label="Fotoğraf ${i + 1} sil">✕</button></div>`; }).join('');
}
function formAc(k, eski) {
  gpsDur();
  e = k; kayitli = eski;
  $('gpsStatus').textContent = '';
  $('adInput').value = e.ad; $('tcInput').value = e.tc;
  $('formTitle').textContent = eski ? 'Etüdü düzenle' : 'Yeni etüt';
  $('deleteBtn').hidden = !eski;
  cizKonum(); cizYer(); cizTc(); cizBinalar(); cizFoto();
  $('homeView').hidden = true; $('formView').hidden = false;
  scrollTo(0, 0);
  if (!e.konum) gpsAl();
}
async function anaEkran() {
  gpsDur(); e = null;
  $('formView').hidden = true; $('homeView').hidden = false;
  scrollTo(0, 0);
  await liste();
}

let listeUrl = [], listeNo = 0;
async function liste() {
  const no = ++listeNo;
  const [tum, t] = await Promise.all([hepsi(), islem('taslak', 'readonly', s => s.get('son'))]);
  if (no !== listeNo) return;
  tum.sort((a, b) => b.olusturma.localeCompare(a.olusturma));
  const q = buyuk($('searchInput').value.trim());
  const gor = tum.filter(k => buyuk(`${k.ad} ${k.tc} ${k.ilce} ${k.koy}`).includes(q));
  listeUrl.forEach(u => URL.revokeObjectURL(u)); listeUrl = [];
  $('countTitle').textContent = `${tum.length} etüt`;
  const eksik = tum.filter(k => eksikler(k).length).length;
  $('countSub').textContent = !tum.length ? 'Henüz kayıt yok.' : eksik ? `${eksik} kayıtta eksik bilgi var` : 'Tüm kayıtlar tamam';
  $('draftBtn').hidden = !t;
  if (t) $('draftText').textContent = `${[t.etut.ad, t.etut.koy].filter(Boolean).join(', ') || 'İsim ve köy girilmemiş'}. Devam etmek için dokun.`;
  $('emptyState').hidden = gor.length > 0;
  $('emptyState').textContent = tum.length ? 'Aramaya uyan kayıt yok.' : 'Sahaya vardığında “Yeni etüt”e bas. Konum ve AMB sonucu kendiliğinden gelir.';
  $('recordList').innerHTML = gor.map(k => {
    let im = '<span class="noimg">Foto yok</span>';
    if (k.fotolar[0]) { const u = URL.createObjectURL(k.fotolar[0].blob); listeUrl.push(u); im = `<img src="${u}" alt="">`; }
    const x = eksikler(k);
    return `<button type="button" class="record card" data-id="${esc(k.id)}">${im}<span><b>${esc(k.ad || 'İsimsiz kayıt')}</b><p>${esc([k.koy, k.ilce].filter(Boolean).join(', '))}</p><p>${k.binalar.length} bina, ${konutTop(k)} konut${olayYazi(k) ? '. ' + esc(olayYazi(k)) : ''}</p>${k.amb ? `<span class="tag ${k.amb.icinde ? 'in' : 'out'}">AMB ${k.amb.icinde ? 'içinde' : 'dışında'}</span>` : ''}${x.length ? `<span class="tag miss">Eksik: ${esc(x.join(', '))}</span>` : ''}</span></button>`;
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

// --- Köy seçimi ---
function koyListe() {
  const ham = $('koySearch').value.trim(), q = buyuk(ham), hep = window.KOYLER[e.ilce];
  const son = q ? [] : hafiza.al('koy-' + e.ilce, []);
  const d = v => `<button type="button" data-koy="${esc(v)}">${esc(v)}</button>`;
  const bul = hep.filter(v => v.includes(q)).sort((a, b) => b.startsWith(q) - a.startsWith(q));
  $('koyList').innerHTML = (son.length ? `<h4>Son seçilenler</h4>${son.map(d).join('')}<h4>Tüm liste</h4>` : '') + bul.map(d).join('') +
    (q && !hep.includes(q) ? `<button type="button" data-koy="${esc(q)}">Listede yok, “${esc(q)}” olarak yaz</button>` : '');
  $('koyList').scrollTop = 0;
}
function koyAc() { $('koySearch').value = ''; koyListe(); $('koyDialog').showModal(); $('koyList').focus?.(); }

// --- Yedek ---
const b64 = b => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => no(r.error); r.readAsDataURL(b); });
async function yedekle() {
  const tum = await hepsi();
  if (!tum.length) return toast('Yedeklenecek kayıt yok.');
  const etutler = [];
  for (const k of tum) etutler.push({ ...k, fotolar: await Promise.all(k.fotolar.map(async f => ({ zaman: f.zaman, veri: await b64(f.blob) }))) });
  const a = document.createElement('a'), g = new Date(), iki = n => String(n).padStart(2, '0');
  a.href = URL.createObjectURL(new Blob([JSON.stringify({ tur: 'etut-notlari', surum: 1, etutler })], { type: 'application/json' }));
  a.download = `Etut_Yedek_${g.getFullYear()}-${iki(g.getMonth() + 1)}-${iki(g.getDate())}_${iki(g.getHours())}${iki(g.getMinutes())}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  toast(`${tum.length} kayıt yedeklendi. Dosyada TC numaraları var, güvenli yerde sakla.`);
}
function yedektenCoz(k) {
  if (!k || typeof k.id !== 'string' || !Array.isArray(k.binalar) || !k.binalar.length) throw new Error('bozuk kayıt');
  const b = yeniEtut(), yazi = v => typeof v === 'string' ? v : '';
  const sayi = v => typeof v === 'number' && Number.isFinite(v);
  b.id = k.id; b.olusturma = yazi(k.olusturma) || b.olusturma;
  b.guncelleme = yazi(k.guncelleme) || b.olusturma;
  for (const a of ['ilce', 'koy', 'ad', 'tc']) b[a] = yazi(k[a]);
  if (!ILCELER.includes(b.ilce)) b.ilce = '';
  if (k.konum && sayi(k.konum.enlem) && sayi(k.konum.boylam)) {
    b.konum = { enlem: k.konum.enlem, boylam: k.konum.boylam, dogruluk: sayi(k.konum.dogruluk) ? k.konum.dogruluk : 0, elle: !!k.konum.elle, zaman: yazi(k.konum.zaman) };
    b.amb = AMB.kontrol(b.konum.boylam, b.konum.enlem, b.konum.dogruluk);
  }
  b.binalar = k.binalar.map(x => ({ yapi: YAPI.includes(x.yapi) ? x.yapi : '', konut: Math.max(0, Math.trunc(+x.konut) || 0) }));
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
  k.ad = k.ad.trim().replace(/\s+/g, ' ');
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
  if (d.ilce) { if (e.ilce !== d.ilce) { e.ilce = d.ilce; e.koy = ''; hafiza.yaz('ilce', d.ilce); } cizYer(); taslakYaz(); return koyAc(); }
  if (d.koy) {
    e.koy = d.koy;
    hafiza.yaz('koy-' + e.ilce, [d.koy, ...hafiza.al('koy-' + e.ilce, []).filter(v => v !== d.koy)].slice(0, 4));
    $('koyDialog').close(); cizYer(); return taslakYaz();
  }
  if (d.fsil) { e.fotolar.splice(+d.fsil, 1); cizFoto(); return taslakYaz(); }
  const bina = e.binalar[b.closest('.bina')?.dataset.i];
  if (d.step === 'bina') {
    if (d.d === '1') e.binalar.push(yeniBina());
    else { e.binalar.pop(); o.binalar = o.binalar.filter(i => i < e.binalar.length); }
  } else if (d.step === 'konut') bina.konut += +d.d;
  else if (d.yapi) bina.yapi = bina.yapi === d.yapi ? '' : d.yapi;
  else if (d.ev) { const i = +d.ev; o.yok = false; o.binalar = o.binalar.includes(i) ? o.binalar.filter(x => x !== i) : [...o.binalar, i].sort((a, c) => a - c); }
  else if (d.yon) { o.yok = false; o.yon = o.yon === d.yon ? '' : d.yon; if (o.yon && e.binalar.length === 1) o.binalar = [0]; }
  else if ('olayyok' in d) e.olay = { yok: !o.yok, binalar: [], yon: '' };
  else return;
  const izi = Object.entries(d).map(([k, v]) => `[data-${k}="${CSS.escape(v)}"]`).join(''), sira = b.closest('.bina')?.dataset.i;
  cizBinalar(); taslakYaz();
  document.querySelector((sira ? `.bina[data-i="${sira}"] ` : '#formView ') + izi)?.focus({ preventScroll: true });
});
$('newBtn').onclick = () => {
  if ($('draftBtn').hidden) formAc(yeniEtut(), false);
  else onay('Yarım kalan etüt silinip yenisi açılsın mı?', 'Sil ve yeni aç', async () => { await taslakSil(); formAc(yeniEtut(), false); });
};
$('draftBtn').onclick = async () => { const t = await islem('taslak', 'readonly', s => s.get('son')); if (t) formAc(t.etut, t.kayitli); };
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
$('koyBtn').onclick = koyAc;
$('koySearch').oninput = koyListe;
$('adInput').oninput = ev => { e.ad = ev.target.value; taslakYaz(); };
$('tcInput').oninput = ev => { e.tc = ev.target.value = ev.target.value.replace(/\D/g, ''); cizTc(); taslakYaz(); };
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
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('./sw.js').catch(x => console.warn('Çevrimdışı kurulum yapılamadı:', x));
})();
