'use strict';
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const buyuk = s => String(s ?? '').toLocaleUpperCase('tr-TR');

// Seçenek listeleri: yeni seçenek eklemek için yalnızca burayı değiştirmek yeterli.
const AFET = ['Heyelan', 'Akma', 'Kaya düşmesi', 'Su baskını', 'Çığ', 'Deprem', 'Fırtına', 'Yangın', 'Diğer'];
const YAPI = ['Yığma', 'Betonarme', 'Karma', 'Ahşap'];
// Kuşbakışı ızgara sırası; ortadaki boş yer binanın kendisi.
const YON = ['Sol arkasında', 'Arkasında', 'Sağ arkasında', 'Solunda', 'Sağında', 'Sol önünde', 'Önünde', 'Sağ önünde'];
const ILCELER = Object.keys(window.KOYLER);

// --- Kayıt alanı: yalnızca bu cihaz ---
let db;
const dbAc = () => new Promise((ok, no) => {
  const r = indexedDB.open('etut-notlari', 3);
  r.onupgradeneeded = () => {
    const d = r.result;
    if (!d.objectStoreNames.contains('etutler')) d.createObjectStore('etutler', {keyPath:'id'});
    if (!d.objectStoreNames.contains('taslak')) d.createObjectStore('taslak', {keyPath:'id'});
    if (!d.objectStoreNames.contains('ayarlar')) d.createObjectStore('ayarlar', {keyPath:'id'});
    if (!d.objectStoreNames.contains('gorseller')) d.createObjectStore('gorseller', {keyPath:'id'});
    const t = r.transaction.objectStore('taslak'), eski = t.get('son');
    eski.onsuccess = () => { const x = eski.result; if (x?.etut?.id) { t.put({...x,id:x.etut.id}); t.delete('son'); } };
  };
  r.onsuccess = () => { r.result.onversionchange=()=>r.result.close(); ok(r.result); };
  r.onblocked=()=>{ $('countSub').textContent='Uygulamanın diğer açık sekmelerini kapatıp yeniden deneyin.'; };
  r.onerror = () => no(r.error);
});
const sureli = (p, ms, ad) => { let t; return Promise.race([p, new Promise((_, no) => { t = setTimeout(() => no(Error(ad + ': süre doldu')), ms); })]).finally(() => clearTimeout(t)); };
const islemBir = (depo, mod, f) => new Promise((ok, no) => {
  const t = db.transaction(depo, mod), r = f(Array.isArray(depo) ? t : t.objectStore(depo));
  t.oncomplete = () => ok(r?.result);
  t.onerror = t.onabort = () => no(t.error || Error('Kayıt işlemi kesildi'));
});
// iPhone, başka uygulamaya geçilince kayıt bağlantısını koparabilir; o zaman bağlantı yenilenip bir kez daha denenir.
async function islem(depo, mod, f) {
  const once = db;
  try { return await sureli(islemBir(depo, mod, f), 15000, 'Kayıt'); }
  catch (x) {
    if (x?.name === 'QuotaExceededError') throw x;
    console.warn('Kayıt bağlantısı yenileniyor', x);
    if (db === once) { const yeni = await sureli(dbAc(), 8000, 'Bağlantı'); try { once.close(); } catch { /* zaten kapalı */ } db = yeni; }
    return sureli(islemBir(depo, mod, f), 15000, 'Kayıt');
  }
}
// --- Görüntüler ---
// iPhone, kayıttaki Blob'ları uygulamadan çıkıp dönünce okuyamaz hale getirebiliyor. Bu yüzden görüntü
// ayrı depoda ham bayt olarak durur, etütte yalnız anahtarı (gid) bulunur ve her kullanımda yeniden okunur.
async function gorselYaz(etutId, blob) {
  const id = etutId + '/' + (crypto.randomUUID?.() || `${Date.now()}-${Math.random()}`), veri = await sureli(blob.arrayBuffer(), 15000, 'Görüntü');
  if (!veri.byteLength) throw Error('Görüntü boş');
  await islem('gorseller', 'readwrite', s => s.put({ id, tur: blob.type, veri }));
  return id;
}
async function gorselOku(gid) {
  const g = gid && await islem('gorseller', 'readonly', s => s.get(gid));
  if (!g?.veri) throw Error('Görüntü kayıtta bulunamadı');
  return new Blob([g.veri], { type: g.tur });
}
async function kucukResim(kaynak) {
  const im = kaynak instanceof Blob ? await createImageBitmap(kaynak) : kaynak, c = document.createElement('canvas'), k = Math.min(im.width, im.height);
  c.width = c.height = 128;
  c.getContext('2d').drawImage(im, (im.width - k) / 2, (im.height - k) / 2, k, k, 0, 0, 128, 128);
  return c.toDataURL('image/jpeg', .7);
}
const gidler = k => k ? [...(k.fotolar || []).map(f => f.gid), k.uydu?.gid, k.haritaGorsel?.gid, k.dilekce?.gid, k.dilekce?.onizlemeGid, k.dilekce?.asilGid, ...(k.dilekce?.sayfalar || []).map(s => s.gid)] : [];
// Etüdün ne kaydında ne taslağında geçen görüntüleri siler. Yalnız kayıt yazıldıktan sonra çağrılır.
const gorselTemizle = id => islem(['etutler', 'taslak', 'gorseller'], 'readwrite', t => {
  const a = t.objectStore('etutler').get(id), b = t.objectStore('taslak').get(id), g = t.objectStore('gorseller'), h = g.getAllKeys(IDBKeyRange.bound(id + '/', id + '0', false, true));
  h.onsuccess = () => { const kalan = new Set([...gidler(a.result), ...gidler(b.result?.etut)]); for (const x of h.result) if (!kalan.has(x)) g.delete(x); };
});
// iPhone, eski biçimde saklanan görüntüleri birbiriyle karıştırabiliyordu (uydu görüntüsü yerine saha fotoğrafı gibi).
// Uydu görüntüsü hep aynı boyutta üretilir; boyutu tutmayan görüntü uydu değildir.
async function uyduMu(blob) {
  const im = await createImageBitmap(blob), ok = im.width === SAHA.boyut[0] && im.height === SAHA.boyut[1];
  im.close(); return ok;
}
// Aynı içerik iki ayrı yerde duruyorsa biri diğerinin yerine geçmiş olabilir. Silinmez, kullanıcıya sorulur.
async function gorselDenetle(k) {
  const l = [...k.fotolar.map((f, i) => [`${i + 1}. fotoğraf`, f.gid]), ['Google görüntüsü', k.haritaGorsel?.gid], ...(k.dilekce?.sayfalar || []).map((s, i) => [`dilekçenin ${i + 1}. sayfası`, s.gid])], gorulen = [], ayni = [];
  if (k.uydu?.gid) { const b = await gorselOku(k.uydu.gid).catch(() => null); if (!b || !await uyduMu(b).catch(() => false)) k.uydu = null; else l.push(['uydu görüntüsü', k.uydu.gid]); }
  for (const [ad, gid] of l) {
    if (!gid) continue;
    const b = await gorselOku(gid).catch(() => null);
    if (!b) continue;
    const veri = new Uint8Array(await b.arrayBuffer()), es = gorulen.find(g => g.veri.length === veri.length && g.veri.every((v, i) => v === veri[i]));
    if (es) ayni.push(`${es.ad} ile ${ad}`); else gorulen.push({ ad, veri });
  }
  k.denetlendi = true;
  return ayni;
}
const eskiBicim = k => !!(k && ((k.fotolar || []).some(f => f.blob) || k.uydu?.blob || k.haritaGorsel?.blob || k.dilekce?.blob));
// Blob taşıyan (eski veya yedekten gelen) etüdü yeni biçime çevirir; okunamayan görüntü sayısını döner.
async function gorselTasi(k) {
  let eksik = 0;
  const yaz = async b => { try { return await gorselYaz(k.id, b); } catch (x) { if (x?.name === 'QuotaExceededError') throw x; console.warn('Görüntü okunamadı', x); return null; } };
  const cevir = async g => {
    if (!g?.blob) return g;
    const { blob, ...c } = g, gid = await yaz(blob);
    if (gid) c.gid = gid; else { c.bozuk = true; eksik++; }
    return c;
  };
  const fotolar = [];
  for (const f of k.fotolar || []) {
    const c = await cevir(f);
    if (f.blob && c.gid) c.kucuk = await gorselOku(c.gid).then(kucukResim).catch(() => '');
    fotolar.push(c);
  }
  k.fotolar = fotolar;
  k.haritaGorsel = await cevir(k.haritaGorsel);
  if (k.haritaGorsel?.bozuk) k.haritaGorsel = null;
  if (k.dilekce?.blob) {
    const { onizleme, ...d } = k.dilekce;
    k.dilekce = await cevir(d);
    k.dilekce.onizlemeGid = onizleme ? await yaz(onizleme) : null;
  }
  if (k.dilekce?.sayfalar) {
    const l = [];
    for (const s of k.dilekce.sayfalar) { const c = await cevir(s); if (!c.bozuk) l.push(c); }
    k.dilekce.sayfalar = l;
    if (!l.length) k.dilekce = null;
    if (k.dilekce?.asil) { k.dilekce.asilGid = await yaz(k.dilekce.asil); delete k.dilekce.asil; }
  }
  // Uydu görüntüsü okunamazsa kayıp sayılmaz, yeniden indirilir.
  if (k.uydu?.blob) { const { blob, ...c } = k.uydu, gid = await yaz(blob); k.uydu = gid ? { ...c, gid } : null; }
  return eksik;
}
// Açılışta bir kez: görüntüsü tam okunabilen kayıtlar çevrilir, okunamayan kayıt olduğu gibi bırakılıp sonraki açılışta denenir.
async function eskileriTasi() {
  if (hafiza.al('gorsel-tasindi', false)) return;
  let kalan = 0;
  for (const depo of ['etutler', 'taslak']) for (const id of await islem(depo, 'readonly', s => s.getAllKeys())) {
    try {
      const x = await islem(depo, 'readonly', s => s.get(id)), k = depo === 'taslak' ? x?.etut : x;
      if (!eskiBicim(k)) continue;
      $('countSub').textContent = 'Fotoğraflar yeni biçime taşınıyor, uygulamayı kapatma…';
      if (await gorselTasi(k)) { kalan++; await gorselTemizle(k.id); continue; }
      await islem(depo, 'readwrite', s => s.put(x));
    } catch (x) { console.error(x); kalan++; }
  }
  if (!kalan) hafiza.yaz('gorsel-tasindi', true);
}
const hepsi = async () => (await islem('etutler', 'readonly', s => s.getAll())).map(yukselt);
const taslaklar = async () => (await islem('taslak','readonly',s=>s.getAll())).filter(t=>t?.etut?.id).map(t=>({...t,etut:yukselt(t.etut)}));
const hafiza = {
  al(k, d) { try { return JSON.parse(localStorage.getItem('etut-' + k)) ?? d; } catch { return d; } },
  yaz(k, v) { try { localStorage.setItem('etut-' + k, JSON.stringify(v)); } catch { /* kolaylık verisi, kaybı sorun değil */ } }
};

let toastT;
function toast(m) { $('toast').textContent = m; $('toast').classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => $('toast').classList.remove('show'), 3200); }

// --- Etüt ---
let e = null, kayitli = false, urls = [];
const yeniKat = no => ({ no, konut: no < 0 ? 0 : 1, kisiler: [] });
const yeniBina = () => ({ yapi: '', olayYon: '', haritaKonum:null, bakisYon:null,bakisKaynak:'',bakisZaman:'',bakisDogruluk:null,bakisKural:null,cekim:null, katlar: [yeniKat(0)] });
const gun = (g = new Date()) => `${g.getFullYear()}-${String(g.getMonth() + 1).padStart(2, '0')}-${String(g.getDate()).padStart(2, '0')}`;
const gunYaz = t => t.split('-').reverse().join('.');
const yeniEtut = () => ({
  id: crypto.randomUUID?.() || `${Date.now()}-${Math.random()}`, olusturma: new Date().toISOString(),
  afet: '', dilekceTarihi: '', dilekce: null, etutTarihi: gun(), ekip: hafiza.al('ekip', []).filter(a => EKIP_AD.includes(a)),
  konum: null, amb: null, ambKaynak: null, ilce: hafiza.al('ilce', ''), koy: '',
  binalar: [yeniBina()], not: '', ekNot: '', alanSiniri:[], haritaGorsel:null, fotolar: [], denetlendi: true
});
const EKIP_AD = window.EKIP.flatMap(g => g.kisiler);
// 0.8.3 ve öncesinde dilekçe tek dosyaydı ve okunan metni saklanmıyordu. Asıl dosya PDF ise metin okunurken bütün sayfaları açılır.
function dilekceYukselt(d) {
  if (!d || d.sayfalar || !(d.gid || d.onizlemeGid)) return d;
  const { gid, onizlemeGid, tarihler, yerler, zaman } = d, sayfa = onizlemeGid || gid;
  return { zaman, tarihler: tarihler || [], yerler: yerler || [], goruntu: null, asilGid: gid && gid !== sayfa ? gid : null, sayfalar: [yeniSayfa(sayfa)] };
}
const yeniSayfa = (gid, metin = null) => ({ gid, metin, guven: metin ? 100 : 0, kontrol: false });
// 0.2.0 ve öncesinde tek kişi vardı ve bina yalnızca konut sayısı tutuyordu.
function yukselt(k) {
  if (!k) return k;
  // Hem eski kayıtlar hem taslaklar ve eski yedekler aynı dönüşümden geçer.
  k.not=RAPOR.notMetni(k);
  delete k.teknik;
  if (!Array.isArray(k.binalar)) return k;
  if (!k.binalar[0]?.katlar) {
    k.binalar = k.binalar.map((b, i) => ({ yapi: b.yapi, katlar: [{ no: 0, konut: b.konut, kisiler: i === 0 && (k.ad || k.tc) ? [{ ad: k.ad || '', tc: k.tc || '' }] : [] }] }));
    delete k.ad; delete k.tc;
  }
  k.afet ??= ''; k.dilekceTarihi ??= ''; k.dilekce = dilekceYukselt(k.dilekce) ?? null; k.etutTarihi ??= gun(new Date(k.olusturma)); k.ekip ??= []; k.not ??= ''; k.ekNot ??= '';
  // 0.4.0 ada ve parseli ayrı iki yazı olarak tutuyordu.
  if (typeof k.ada === 'string' || typeof k.parsel === 'string') {
    const ada = k.ada || '', parsel = typeof k.parsel === 'string' ? k.parsel : '';
    k.parsel = ada || parsel ? { ada, parsel, ilce: k.ilce || '', mahalle: k.koy || '', kaynak: 'Elle girildi (önceki sürüm)', zaman: '', belirsiz: true } : null;
    delete k.ada; delete k.parselKonum;
  }
  // Eski ortak yönü yalnız daha önce seçilmiş binalara taşı. Yeni alanı asla tekrar ezme.
  const eski = k.olay;
  for (const [i,b] of k.binalar.entries()) {
    if (b.olayYon === undefined) b.olayYon = eski?.yok ? 'Olay yok' :
      eski?.binalar?.includes(i) && YON.includes(eski.yon) ? eski.yon : '';
    if (![...YON,'Olay yok',''].includes(b.olayYon)) b.olayYon='';
    b.haritaKonum=SAHA.nokta(b.haritaKonum);b.cekim=SAHA.nokta(b.cekim);b.bakisYon=SAHA.bakis(b.bakisYon);b.bakisKaynak=typeof b.bakisKaynak==='string'?b.bakisKaynak:'';b.bakisZaman=typeof b.bakisZaman==='string'?b.bakisZaman:'';b.bakisDogruluk=Number.isFinite(b.bakisDogruluk)?b.bakisDogruluk:null;b.bakisKural=b.bakisKural===2?2:null;
  }
  delete k.olay;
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
  if (!k.dilekceTarihi) x.push(['olay', 'dilekçe tarihi']);
  if (!k.etutTarihi) x.push(['olay', 'etüt tarihi']);
  if (!k.ekip.length) x.push(['olay', 'ekip']);
  if (!k.konum) x.push(['yer', 'konum']);
  if (!k.koy) x.push(['yer', 'köy']);
  if (k.binalar.some(b => !b.yapi)) x.push(['bina', 'yapı cinsi']);
  if (!kk.length) x.push(['bina', 'kişi']);
  else if (kk.some(p => !p.ad)) x.push(['bina', 'isim']);
  if (kk.some(p => !tcGecerli(p.tc))) x.push(['bina', 'TC']);
  if (k.binalar.some(b => !b.olayYon)) x.push(['bina', 'binaya göre olay yeri']);
  return x;
}
const eksikler = k => eksikListe(k).map(x => x[1]);

let taslakT = 0, taslakIlk = 0, taslakKuyruk = Promise.resolve(), ilkHal = null;
// Kullanıcının girdikleri; kendiliğinden gelen GPS konumu sayılmaz.
const imza = k => JSON.stringify([k.afet, k.dilekceTarihi, !!k.dilekce, k.etutTarihi, k.ekip, k.konum?.elle ? 1 : 0, k.ilce, k.koy, k.binalar, k.not, k.ekNot, !!k.haritaGorsel, k.fotolar.length]);
const bosEtut = () => ilkHal !== null && imza(e) === ilkHal;
function taslagiSakla() {
  if (!e) return taslakKuyruk;
  if (bosEtut()) { clearTimeout(taslakT); taslakT = 0; return taslakKuyruk; }
  clearTimeout(taslakT); taslakT = 0;
  const k = structuredClone(e), eski = kayitli;
  k.guncelleme = new Date().toISOString(); e.guncelleme = k.guncelleme;
  taslakKuyruk = taslakKuyruk.catch(()=>{}).then(()=>islem('taslak','readwrite',s=>s.put({id:k.id,kayitli:eski,etut:k})));
  return taslakKuyruk;
}
const taslakHata = x => { console.error(x); toast('Taslak saklanamadı. Cihaz depolamasını kontrol edin.'); };
// Fotoğraflı etüt her harfte baştan yazılmasın diye değişiklikler kısa aralıkla toplanır.
function taslakYaz(hemen = false) {
  cizSekme();
  // Her etüt kendi anahtarıyla yazılır; başka etüdün taslağı asla silinmez.
  if (hemen) taslagiSakla().catch(taslakHata);
  else {
    // Yazma durunca saklanır; ara verilmezse en geç 5 saniyede bir.
    if (!taslakT) taslakIlk = Date.now();
    clearTimeout(taslakT);
    taslakT = setTimeout(() => taslagiSakla().catch(taslakHata), Math.max(0, Math.min(900, 5000 - (Date.now() - taslakIlk))));
  }
}
const taslakBosalt = () => { if (taslakT) taslagiSakla().catch(taslakHata); };
document.addEventListener('visibilitychange', () => { if (document.hidden) taslakBosalt(); });
addEventListener('pagehide', taslakBosalt);
const taslakSil = id => islem('taslak','readwrite',s=>s.delete(id));
async function etutleriBirlesik() {
  const [kayitlar,taslak] = await Promise.all([hepsi(),taslaklar()]);
  const m = new Map(kayitlar.map(k=>[k.id,{...k,_taslak:false,_kayitli:true}]));
  for(const t of taslak) m.set(t.etut.id,{...t.etut,_taslak:true,_kayitli:t.kayitli || m.has(t.etut.id)});
  return [...m.values()];
}

// --- Çizim ---
const chip = (grup, v, secili) => `<button type="button" class="chip" data-${grup}="${esc(v)}" aria-pressed="${secili}">${esc(v)}</button>`;
const stepper = (ad, v, min, max, etiket) => `<button type="button" data-step="${ad}" data-d="-1" aria-label="${etiket} azalt" ${v <= min ? 'disabled' : ''}>−</button><output>${v}</output><button type="button" data-step="${ad}" data-d="1" aria-label="${etiket} artır" ${v >= max ? 'disabled' : ''}>＋</button>`;

const EV = '<svg viewBox="12 12 36 36" aria-hidden="true"><path d="M18 18h24v24H18z" fill="#cfe0d8" stroke="#0f4c3a" stroke-width="2"/><path d="M18 18l12 12 12-12M30 30v12" fill="none" stroke="#0f4c3a" stroke-width="1.5"/><path d="M27 42h6" stroke="#0f4c3a" stroke-width="5"/></svg>';
const yonIzgara = (secili, no) => {
  const d = YON.map(y => `<button type="button" data-yon="${y}" aria-pressed="${y === secili}">${y}</button>`);
  d.splice(4, 0, `<div>${EV}</div>`);
  return `<div class="yon-izgara" role="group" aria-label="${no}. binaya göre afet yönü">${d.join('')}</div><button type="button" class="chip yon-yok" data-yon="Olay yok" aria-pressed="${secili === 'Olay yok'}">Olay yok</button>`;
};
function cizKonum() {
  AMB.yaz($('ambResult'), e.amb);
  $('ambKaynakStatus').textContent = e.amb ? 'Kaydedilen AMB katmanı: '+(e.ambKaynak?.surum || 'Eski kayıt — sürüm bilinmiyor') : '';
  if (e.konum) {
    const k = e.konum, koor = `${k.enlem.toFixed(6)}, ${k.boylam.toFixed(6)}`;
    $('gpsStatus').textContent = k.elle ? `${koor} (${k.kaynak === 'elle' ? 'elle girildi' : 'haritadan seçildi'})` : `${koor} (GPS, ±${Math.round(k.dogruluk)} m)`;
  }
  $('googleAc').disabled = !e.konum;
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
let fotoKuyruk=Promise.resolve();
function cizBinalar() {
  seciliBina = Math.min(seciliBina, e.binalar.length - 1);
  $('binaOzet').textContent = `${e.binalar.length} bina, ${konutTop(e)} konut`;
  $('binaStep').innerHTML = stepper('bina', e.binalar.length, 1, 30, 'Bina sayısını');
  $('binaKutular').innerHTML = e.binalar.map((b, i) => `<button type="button" class="kutu" data-kutu="${i}" aria-pressed="${i === seciliBina}">${i + 1}. bina<span>${esc(b.yapi || 'Yapı cinsi yok')}</span><span>${b.katlar.length} kat, ${binaKisi(b).length} kişi</span><span>${esc(b.olayYon || 'Olay yeri seçilmedi')}</span></button>`).join('');
  const b = e.binalar[seciliBina], bodrum = b.katlar[0].no < 0;
  $('binaDetay').innerHTML = `<h4>${seciliBina + 1}. bina</h4>
    <div class="label">Bu binaya göre afet nerede?</div>
    <p class="hint">Binanın önünde dur, telefonun üst kenarını binaya doğrult, sonra afetin yerine dokun.</p>
    ${yonIzgara(b.olayYon, seciliBina + 1)}
    <div class="label">Yapı cinsi</div><div class="yapilar" role="group" aria-label="Yapı cinsi">${YAPI.map(y => chip('yapi', y, y === b.yapi)).join('')}</div>
    <div class="row line"><span class="label">Kat sayısı (zemin dahil)</span><span class="stepper">${stepper('kat', b.katlar.length - bodrum, 1, 20, 'Kat sayısını')}</span></div>
    <div class="row line"><span class="label">Bodrum</span><button type="button" class="chip" data-bodrum aria-pressed="${bodrum}">${bodrum ? 'Bodrum var' : 'Bodrum yok'}</button></div>
    ${b.katlar.map((x, n) => `<div class="kat" data-kat="${n}"><div class="row"><b>${katAdi(x.no)}</b><span>Konut <span class="stepper">${stepper('konut', x.konut, 0, 20, katAdi(x.no) + ' konut sayısını')}</span></span></div>${x.kisiler.map((p, m) => `<button type="button" class="kisi" data-kisi="${m}">${esc(p.ad || 'İsim yok')}<span class="${tcGecerli(p.tc) ? '' : 'bad'}">${esc(p.tc ? p.tc : 'TC yok')}</span></button>`).join('')}<button type="button" class="btn secondary small" data-kisi="yeni">＋ Kişi ekle</button></div>`).join('')}`;
  cizUydu();
}

// --- Telefonun yeri ve baktığı yön: yalnız Binalar sekmesinde izlenir, yer seçilince binaya kaydedilir ---
let canliYon = null, canliKonum = null, yonIzin = false, yonDinliyor = false, yonBekleyen = null, konumIzle = null, yonCizim = 0;
const taze = (x, ms) => x && Date.now() - x.zaman < ms ? x : null;
const simdiYon = () => taze(canliYon, 3000)?.a ?? null;
function yonOlay(ev) {
  if (!Number.isFinite(ev.webkitCompassHeading) && ev.absolute !== true && ev.type !== 'deviceorientationabsolute') return;
  const a = AMB.pusulaAcisi(ev, AMB.ekranAcisi());
  if (a === null) return;
  canliYon = { a, zaman: Date.now(), dogruluk: ev.webkitCompassAccuracy >= 0 ? ev.webkitCompassAccuracy : null };
  // İzin sorusu ilk dokunuşta çıktıysa yön, cevaptan hemen sonra o binaya işlenir.
  if (yonBekleyen) {
    const w = yonBekleyen; yonBekleyen = null;
    if (e === w.etut && e.binalar.includes(w.bina) && Date.now() - w.zaman < 8000 && yonKaydet(w.bina)) { cizUydu(); taslakYaz(); return; }
  }
  if (!yonCizim) yonCizim = setTimeout(() => { yonCizim = 0; if (e && sekme === 'bina') cizUyduSvg(); }, 150);
}
function sahaIzle() {
  if (!e || sekme !== 'bina' || document.hidden) return;
  const O = window.DeviceOrientationEvent;
  if (O && !yonDinliyor && (yonIzin || typeof O.requestPermission !== 'function')) {
    yonDinliyor = true;
    addEventListener('deviceorientation', yonOlay); addEventListener('deviceorientationabsolute', yonOlay);
  }
  if (konumIzle === null && isSecureContext && navigator.geolocation) konumIzle = navigator.geolocation.watchPosition(p => {
    canliKonum = { enlem: p.coords.latitude, boylam: p.coords.longitude, dogruluk: p.coords.accuracy, zaman: Date.now() };
    if (e && sekme === 'bina') cizUyduSvg();
  }, () => {}, { enableHighAccuracy: true, maximumAge: 2000, timeout: 20000 });
}
function sahaDur() {
  removeEventListener('deviceorientation', yonOlay); removeEventListener('deviceorientationabsolute', yonOlay);
  yonDinliyor = false; canliYon = canliKonum = yonBekleyen = null; clearTimeout(yonCizim); yonCizim = 0;
  if (konumIzle !== null) navigator.geolocation.clearWatch(konumIzle);
  konumIzle = null;
}
// iPhone yön iznini yalnız bir dokunuş sırasında sorar; bu yüzden etüt açılırken istenir.
function yonIzniIste() {
  const O = window.DeviceOrientationEvent;
  if (yonIzin || typeof O?.requestPermission !== 'function') return;
  O.requestPermission().then(c => { if (c === 'granted') { yonIzin = true; sahaIzle(); } if (e) cizUyduDurum(); }).catch(x => console.warn('Yön izni alınamadı', x));
}
// Etüt yerinden uzakta (ör. ofiste) yapılan düzeltme, sahada alınan yer ve yönü değiştirmez.
function yonKaydet(b) {
  const p = taze(canliKonum, 20000), yon = taze(canliYon, 3000);
  if (p && e.konum && SAHA.mesafe(p, e.konum) > 300) return false;
  if (p && p.dogruluk <= 40) b.cekim = SAHA.nokta(p);
  else if (!b.cekim && e.konum && !e.konum.elle) b.cekim = SAHA.nokta(e.konum);
  if (!yon) return false;
  b.bakisYon = yon.a; b.bakisKaynak = 'Pusula'; b.bakisZaman = new Date(yon.zaman).toISOString(); b.bakisDogruluk = yon.dogruluk; b.bakisKural = 2;
  return true;
}
document.addEventListener('visibilitychange', () => { if (document.hidden) sahaDur(); else sahaIzle(); });

// --- Uydu görüntüsü: kendiliğinden iner, etütle saklanır, işaretler üzerine çizilir ---
let uyduUrl = null, uyduGid = null, uyduNo = 0, uyduIs = null, uyduHata = '';
function uyduAl(k) {
  if (SAHA.kapsar(k.uydu, k) || (!k.konum && !k.binalar.some(b => b.cekim || b.haritaKonum))) return Promise.resolve();
  if (uyduIs?.k === k) return uyduIs.p;
  const p = (async () => {
    try {
      if (!navigator.onLine) throw Error('İnternet yok');
      const { blob, ...g } = await SAHA.indir(k, AMB.ayarOku());
      g.gid = await gorselYaz(k.id, blob);
      k.uydu = g; uyduHata = '';
      if (e === k) taslakYaz(true);
    } catch (x) { console.warn('Uydu görüntüsü alınamadı', x); uyduHata = navigator.onLine ? 'Uydu görüntüsü şu an alınamadı; raporu oluştururken yeniden denenecek.' : 'İnternet yok; uydu görüntüsü bağlantı gelince alınacak.'; }
    uyduIs = null;
    if (e === k) cizUyduResim();
  })();
  uyduIs = { k, p };
  return p;
}
function cizUyduDurum() {
  const b = e.binalar[seciliBina], var_ = !!e.uydu?.gid;
  $('uyduDurum').textContent = !e.konum && !var_ ? 'Konum alınınca görüntü kendiliğinden gelir.' : uyduIs ? 'Uydu görüntüsü alınıyor…' : !var_ ? uyduHata :
    !b.olayYon || b.olayYon === 'Olay yok' ? 'Mavi: sen ve baktığın yön.' :
    SAHA.bakis(b.bakisYon) === null ? 'Yön alınamadı. Hareket ve yön iznini verip afetin yerine yeniden dokun.' : 'Mavi: durduğun yer ve baktığın yön. Kırmızı: afetin tarafı (yaklaşık).';
  $('binaNoktaBtn').textContent = `${seciliBina + 1}. binanın yerini haritada düzelt`;
}
function cizUyduSvg() {
  if (!e?.uydu?.gid) return;
  const q = taze(canliKonum, 20000), yakin = q && (!e.konum || SAHA.mesafe(q, e.konum) < 300);
  // Seçili binanın yeri kaydedilmediyse telefonun anlık yeri ve yönü gösterilir.
  const canli = yakin && !e.binalar[seciliBina]?.cekim ? { q, yon: simdiYon() } : null;
  $('uyduSvg').innerHTML = SAHA.svg(e, e.uydu, canli);
}
function cizUyduResim() {
  const g = e?.uydu?.gid || null, k = e;
  if (g !== uyduGid) {
    const no = ++uyduNo;
    if (uyduUrl) URL.revokeObjectURL(uyduUrl);
    uyduGid = g; uyduUrl = null; $('uyduImg').removeAttribute('src');
    if (g) gorselOku(g).then(async b => { if (!await uyduMu(b)) throw Error('Uydu görüntüsü yerinde başka görüntü var'); if (no === uyduNo) $('uyduImg').src = uyduUrl = URL.createObjectURL(b); })
      .catch(x => { console.warn(x); if (no === uyduNo && e === k && k.uydu?.gid === g) { k.uydu = null; cizUydu(); } });
  }
  $('uyduKutu').hidden = !g;
  if (!e) return;
  cizUyduSvg(); cizUyduDurum();
}
function cizUydu() { if (sekme === 'bina') uyduAl(e); cizUyduResim(); }
addEventListener('online', () => { if (e && sekme === 'bina') cizUydu(); });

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
  if (s !== 'bina') sahaDur();
  const once = sekme; sekme = s; cizSekme();
  if (s === 'yer' && once !== 'yer' && e.haritaGorsel?.mavi) cizAlan();
  if (s === 'bina') { sahaIzle(); cizUydu(); }
  scrollTo(0, 0);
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
let fotoNo = 0;
async function cizFoto() {
  const no = ++fotoNo, liste = [...e.fotolar], yeni = [];
  $('photoCount').textContent = liste.length ? `${liste.length} fotoğraf` : '';
  for (const f of liste) { yeni.push(await gorselOku(f.gid).then(b => URL.createObjectURL(b)).catch(() => null)); if (no !== fotoNo) return yeni.forEach(u => u && URL.revokeObjectURL(u)); }
  urls.forEach(u => u && URL.revokeObjectURL(u)); urls = yeni;
  $('photoGrid').innerHTML = yeni.map((u, i) => `<div class="photo">${u ? `<img src="${u}" alt="Saha fotoğrafı ${i + 1}">` : '<span class="hint">Bu fotoğraf okunamadı</span>'}<button type="button" data-fsil="${i}" aria-label="Fotoğraf ${i + 1} sil">✕</button></div>`).join('');
}
// Başka uygulamadan dönünce iPhone'un düşürdüğü görüntüler kayıttan yeniden açılır.
document.addEventListener('visibilitychange', () => { if (document.hidden || !e) return; cizFoto(); cizAlan(); dilekceResim(); uyduGid = null; cizUyduResim(); });
function formAc(k, eski) {
  gpsDur(); sahaDur(); sekme = 'olay'; uyduHata = '';
  e = yukselt(k); kayitli = eski; ilkHal = null; delete e._taslak; delete e._kayitli;
  $('gpsStatus').textContent = '';
  $('dilekceTarihi').value = e.dilekceTarihi; $('etutTarihi').value = e.etutTarihi; $('dilekceTarihi').max = $('etutTarihi').max = gun();
  $('notInput').value = e.not || ''; $('ekNotInput').value = e.ekNot || '';
  $('tcRapor').checked=false; cizAlan(); cizDilekce(); elleKapat();
  $('formTitle').textContent = eski ? 'Etüdü düzenle' : 'Yeni etüt';
  $('deleteBtn').hidden = false;
  seciliBina = 0;
  cizOlay(); cizKonum(); cizYer(); cizBinalar(); cizFoto();
  $('homeView').hidden = true; $('formView').hidden = false;
  sekmeAc('olay');
  if (!e.konum) gpsAl();
}
async function anaEkran() {
  gpsDur(); sahaDur(); if(haritaUrl)URL.revokeObjectURL(haritaUrl);haritaUrl=null; e = null; cizUyduResim();
  $('formView').hidden = true; $('homeView').hidden = false;
  scrollTo(0, 0);
  await liste();
}

let listeNo = 0;
async function liste() {
  const no = ++listeNo, tum = await etutleriBirlesik();
  if (no !== listeNo) return;
  tum.sort((a,b)=>(b.guncelleme||b.olusturma).localeCompare(a.guncelleme||a.olusturma));
  const filtre=$('ilceFiltre'), once=filtre.value || hafiza.al('ilce-filtre','*');
  const iller=[...new Set([...ILCELER,...tum.map(k=>k.ilce).filter(Boolean)])].sort((a,b)=>a.localeCompare(b,'tr'));
  const adet=i=>tum.filter(k=>(k.ilce||'')===i).length;
  filtre.innerHTML='<option value="*">Tüm ilçeler ('+tum.length+')</option>'+iller.map(i=>'<option value="'+esc(i)+'">'+esc(i)+' ('+adet(i)+')</option>').join('')+'<option value="-">İlçesi girilmemiş ('+adet('')+')</option>';
  filtre.value=[...filtre.options].some(o=>o.value===once)?once:'*';
  const q=buyuk($('searchInput').value.trim());
  const gor=tum.filter(k=>(filtre.value==='*'||(filtre.value==='-'?!k.ilce:k.ilce===filtre.value))&&buyuk(`${kisiler(k).map(p=>p.ad+' '+p.tc).join(' ')} ${k.ilce} ${k.koy} ${k.afet} ${k.ekip.join(' ')} ${k.not} ${k.ekNot} ${k.parsel?.ada||''} ${k.parsel?.parsel||''}`).includes(q));
  $('countTitle').textContent=tum.length+' etüt';
  const draft=tum.filter(k=>k._taslak).length;
  $('countSub').textContent=tum.length? (tum.length-draft)+' kayıtlı · '+draft+' taslak':'Henüz kayıt yok.';
  $('ilceOzet').innerHTML=iller.filter(i=>adet(i)).map(i=>`<button class="chip" type="button" data-filtre="${esc(i)}" aria-pressed="${filtre.value===i}">${esc(i)} · ${adet(i)}</button>`).join('')+(adet('')?`<button class="chip" type="button" data-filtre="-" aria-pressed="${filtre.value==='-'}">İlçesiz · ${adet('')}</button>`:'');
  $('emptyState').hidden=gor.length>0;
  $('emptyState').textContent=tum.length?'Filtreye uyan etüt yok.':'Sahaya vardığında “Yeni etüt”e bas. Her etüt kendi kaydı olarak saklanır.';
  const kart=k=>{
    let im='<span class="noimg">Foto yok</span>';
    const kucuk=k.fotolar.find(f=>f.kucuk)?.kucuk;if(kucuk)im=`<img src="${esc(kucuk)}" alt="">`;else if(k.fotolar.length)im=`<span class="noimg">${k.fotolar.length} foto</span>`;
    const x=eksikler(k), ap=k.parsel;
    return `<button type="button" class="record card" data-id="${esc(k.id)}">${im}<span><b>${esc(kisiler(k)[0]?.ad||k.koy||'İsimsiz etüt')}</b><p>${esc([k.koy,k.ilce].filter(Boolean).join(', '))}</p><p>${esc([k.afet,k.etutTarihi&&'etüt '+gunYaz(k.etutTarihi)].filter(Boolean).join(', '))}</p><p>${k.binalar.length} bina, ${konutTop(k)} konut</p>${ap?`<p>Ada ${esc(ap.ada)} / Parsel ${esc(ap.parsel)}${ap.belirsiz?' (doğrula)':''}</p>`:''}${k._taslak?'<span class="tag miss">Taslak – devam et</span>':''}${k.amb?`<span class="tag ${k.amb.icinde?'in':'out'}">AMB ${k.amb.icinde?'içinde':'dışında'}</span>`:''}${x.length?`<span class="tag miss">Eksik: ${esc(x.join(', '))}</span>`:''}</span></button>`;
  };
  const gruplar=new Map();
  for(const k of gor){const grup=k.ilce||'İlçesi girilmemiş'; if(!gruplar.has(grup))gruplar.set(grup,[]);gruplar.get(grup).push(k);}
  $('recordList').innerHTML=[...gruplar.entries()].sort(([a],[b])=>a.localeCompare(b,'tr')).map(([i,kk])=>`<h3 class="grup-baslik">${esc(i)} · ${kk.length}</h3>${kk.map(kart).join('')}`).join('');
}

// --- Rapor ve saha sınırı (aynı etüdün içinde saklanır) ---
let haritaUrl=null;
$('googleAc').onclick=()=>{if(e?.konum)window.open(SAHA.googleUrl(e.konum),'_blank','noopener,noreferrer');};

let haritaNo=0;
// Elle çizim yoksa, mavi nokta ve kaydedilen yönden kendiliğinden çizilir.
function haritaCizim(k){
  const g=k.haritaGorsel;if(!g)return [];
  if(g.cizim?.length||g.elle)return g.cizim;
  const b=SAHA.binalar(k).find(x=>x.a!==null);
  return g.mavi&&b?CIZIM.otoAlan(g.mavi,b.a):[];
}
async function cizAlan(){
  const no=++haritaNo,kap=$('haritaOnizleme');
  if(haritaUrl)URL.revokeObjectURL(haritaUrl);haritaUrl=null;kap.replaceChildren();
  const g=e?.haritaGorsel;$('haritaIpucu').hidden=!!g;
  if(!g?.gid)return;
  let blob;const cizim=haritaCizim(e);
  try{blob=await gorselOku(g.gid);}catch(x){console.error(x);if(no===haritaNo)kap.innerHTML='<p class="hint">Görüntü okunamadı, yeniden ekle.</p>';return;}
  if(cizim.length)try{blob=await CIZIM.birlestir(blob,cizim);}catch(x){console.warn('Çizim gösterilemedi',x);}
  if(no!==haritaNo)return;
  haritaUrl=URL.createObjectURL(blob);
  kap.innerHTML=`<img class="harita-resim" src="${haritaUrl}" alt="Olay yeri görüntüsü"><div class="photo-buttons"><button type="button" class="btn primary" id="cizBtn">${cizim.length?'Çizimi düzelt':'Olayı çiz'}</button><button type="button" class="btn secondary" id="haritaSil">Görüntüyü kaldır</button></div>`;
  $('cizBtn').onclick=olayiCiz;
  $('haritaSil').onclick=()=>onay('Görüntü ve üzerindeki çizim silinsin mi?','Sil',()=>{e.haritaGorsel=null;cizAlan();taslakYaz(true);});
}
function olayiCiz(){
  const k=e,g=k?.haritaGorsel;if(!g)return;
  gorselOku(g.gid).then(b=>CIZIM.ac(b,haritaCizim(k),c=>{if(e!==k||k.haritaGorsel!==g)return;g.cizim=c;g.elle=true;cizAlan();taslakYaz(true);})).catch(x=>{console.error(x);toast('Görüntü açılamadı.');});
}
// Telefon, dosyayı yalnız doğrudan bir dokunuşla açtırır. Bu yüzden dosya önce hazırlanır, sonra düğmeyle açılır.
let dosya=null,dosyaUrl=null;
function dosyaHazir(blob,ad,baslik,not=''){
  if(dosyaUrl)URL.revokeObjectURL(dosyaUrl);
  dosya=new File([blob],ad,{type:blob.type});dosyaUrl=URL.createObjectURL(dosya);
  $('dosyaBaslik').textContent=baslik;$('dosyaNot').textContent=[not,ad].filter(Boolean).join(' ');
  $('dosyaIndir').href=dosyaUrl;$('dosyaIndir').download=ad;
  let paylas=false;try{paylas=!!navigator.canShare?.({files:[dosya]});}catch{/* desteklenmiyor */}
  $('dosyaPaylas').hidden=!paylas;
  if(!$('dosyaDialog').open)$('dosyaDialog').showModal();
}
$('dosyaPaylas').onclick=()=>navigator.share({files:[dosya]}).catch(x=>{if(x?.name==='AbortError')return;console.warn('Paylaşılamadı',x);$('dosyaNot').textContent='Paylaşım açılamadı. "Telefona indir"e dokun.';});
function raporAd(k,uzanti){return 'Etut_'+(k.ilce||'Rize').replace(/[^a-zA-Z0-9ğüşıöçĞÜŞİÖÇ_-]/g,'_')+'_'+(k.etutTarihi||gun())+'_'+k.id.slice(0,8)+'.'+uzanti;}
$('haritaInput').onchange=async ev=>{
  const f=ev.target.files[0],k=e; ev.target.value='';if(!f||!k)return;
  if(!['image/jpeg','image/png'].includes(f.type))return toast('JPG veya PNG görüntüsü seçin.');
  if(f.size>20*1024*1024)return toast('20 MB altı görüntü seçin.');
  // Atıf ve görüntü bilgisi kırpılmadan orijinal dosya korunur.
  let gid;try{gid=await gorselYaz(k.id,f);}catch(x){console.error(x);return toast('Görüntü eklenemedi. Yeniden dene.');}
  k.haritaGorsel={gid,kaynak:'Google Maps ekran görüntüsü',tarih:gunYaz(gun()),cizim:[],mavi:await CIZIM.maviNokta(f).catch(()=>null)};
  if(e!==k)return;
  cizAlan();taslakYaz(true);if(!k.haritaGorsel.mavi)olayiCiz();else toast('Mavi nokta bulundu; afet yönü kendiliğinden çizilir.');
};
async function raporYap(k){
  // Görüntüler her raporda kayıttan yeniden okunur.
  let eksikFoto=0;const fotolar=[];
  for(const f of k.fotolar)try{fotolar.push({...f,blob:await gorselOku(f.gid)});}catch(x){console.warn(x);eksikFoto++;}
  const roles=Object.fromEntries(window.EKIP.flatMap(g=>g.kisiler.map(n=>[n,g.meslek])));
  let sketch=null;if(RAPOR.polygonGecerli(k.alanSiniri))try{sketch=await RAPOR.kroki(k);}catch(x){console.warn('Kroki çizilemedi',x);}
  // Google görüntüsü eklendiyse rapora o, eklenmediyse uydu görüntüsü girer.
  let uydu=null,harita=null,haritaGorsel=null;const cizim=haritaCizim(k);
  if(k.haritaGorsel)haritaGorsel={...k.haritaGorsel,blob:await gorselOku(k.haritaGorsel.gid)};
  if(cizim.length)harita=await CIZIM.birlestir(haritaGorsel.blob,cizim);
  if(!k.haritaGorsel){
    if(k.uydu?.gid&&!await gorselOku(k.uydu.gid).then(uyduMu).catch(()=>false))k.uydu=null;
    await sureli(uyduAl(k),20000,'Uydu').catch(x=>console.warn(x));
    if(SAHA.kapsar(k.uydu,k))uydu={...k.uydu,blob:await SAHA.raporGorsel(k,{...k.uydu,blob:await gorselOku(k.uydu.gid)})};
  }
  // Dilekçe metni ek olarak girer; güvenilir okunamayan metin yerine sayfanın okunamadığı yazılır.
  let dilekce=null,eksikDilekce=0;const tc=$('tcRapor').checked;
  if(k.dilekce){
    dilekce=[];const gorsel=goruntuGirer(k.dilekce);
    for(const s of k.dilekce.sayfalar){
      const metin=DILEKCE.guvenilir(s)?(tc?s.metin.trim():DILEKCE.gizle(s.metin.trim())):'',blob=gorsel?await gorselOku(s.gid).catch(x=>{console.warn(x);return null;}):null;
      if(!metin&&!blob)eksikDilekce++;
      dilekce.push({metin,kontrol:s.kontrol,blob});
    }
  }
  return {blob:await RAPOR.word({...k,fotolar,haritaGorsel},{harita,roles,tc,sketch,uydu,dilekce}),eksikFoto,eksikDilekce,eksikGorsel:!uydu&&!k.haritaGorsel};
}
let raporSuruyor=false;
$('wordBtn').onclick=async ()=>{
  if(!e||raporSuruyor)return;
  const k=e,b=$('wordBtn'),yazi=b.textContent;raporSuruyor=true;b.disabled=true;b.textContent='Rapor hazırlanıyor…';
  try{
    await sureli(fotoKuyruk,30000,'Fotoğraf').catch(x=>console.warn(x));
    if(k.dilekce?.sayfalar.some(s=>s.metin===null))await sureli(dilekceKuyruk,60000,'Dilekçe').catch(x=>console.warn(x));
    // Kayıt gecikse de rapor ekrandaki bilgilerle hazırlanır.
    await sureli((async()=>taslagiSakla())(),5000,'Taslak').catch(x=>console.warn(x));
    let r;
    try{r=await sureli(raporYap(k),60000,'Rapor');}
    catch(x){
      console.warn('Rapor yeniden deneniyor',x);
      r=await sureli(raporYap(k),60000,'Rapor');
    }
    if(e!==k)return;
    dosyaHazir(r.blob,raporAd(k,'docx'),'Word raporu hazır',(r.eksikFoto?r.eksikFoto+' fotoğraf okunamadı ve rapora girmedi. ':'')+(r.eksikDilekce?'Dilekçenin '+r.eksikDilekce+' sayfasının ne metni ne görüntüsü rapora girdi. ':'')+(r.eksikGorsel?'Uydu görüntüsü eklenemedi. '+(k.konum?'İnternet varken yeniden oluştur.':'Önce konum al.'):''));
  }catch(x){console.error(x);toast('Rapor oluşturulamadı: '+(x?.message||'bilinmeyen hata'));}
  finally{raporSuruyor=false;b.disabled=false;b.textContent=yazi;}
};

// --- GPS ---
let izle = null, gpsT;
function gpsDur() { if (izle !== null) navigator.geolocation.clearWatch(izle); izle = null; clearTimeout(gpsT); $('gpsBtn').disabled = false; }
function konumYaz(enlem, boylam, dogruluk, elle, kaynak = '') {
  e.konum = { enlem, boylam, dogruluk, elle, kaynak, zaman: new Date().toISOString() };
  e.amb = AMB.kontrol(boylam, enlem, dogruluk);
  e.ambKaynak={surum:'Rize 2026 (paket v0.3.0 katmanı)',zaman:e.konum.zaman};
  cizKonum(); taslakYaz();
}
const gpsHata = x => ({ 1: 'Konum izni verilmedi. Telefon ayarlarından izin ver ya da noktayı haritadan seç.', 2: 'Konum belirlenemedi. Açık alanda tekrar dene.', 3: 'GPS cevap vermedi. Tekrar dene.' }[x.code] || 'Konum alınamadı.');
function gpsAl() {
  if (!isSecureContext || !navigator.geolocation) { $('gpsStatus').textContent = 'GPS için uygulama https adresinden açılmalı. Noktayı haritadan seçebilirsin.'; return; }
  gpsDur();
  $('gpsBtn').disabled = true;
  $('gpsStatus').textContent = 'Konum aranıyor…';
  let iyi = Infinity; const gpsEtut=e;
  izle = navigator.geolocation.watchPosition(p => {
    if(e!==gpsEtut)return;
    const c = p.coords;
    if (c.accuracy < iyi) { iyi = c.accuracy; konumYaz(c.latitude, c.longitude, c.accuracy, false); }
    if (iyi <= 8) gpsDur();
  }, x => { gpsDur(); if (iyi === Infinity) $('gpsStatus').textContent = gpsHata(x); }, { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 });
  // İlk ölçümden sonra da kısa süre daha hassas konum beklenir.
  gpsT = setTimeout(() => { if (iyi < Infinity) gpsDur(); else gpsT = setTimeout(() => { gpsDur(); $('gpsStatus').textContent = 'Konum alınamadı. Tekrar dene ya da haritadan seç.'; }, 10000); }, 15000);
}

// --- Konumu elle girme ---
function elleKapat() { $('elleKonum').hidden = true; $('elleBtn').setAttribute('aria-expanded', 'false'); }
const ELLE_IPUCU = $('elleHata').textContent;
function elleMesaj(m) { $('elleHata').textContent = m || ELLE_IPUCU; $('elleHata').className = 'hint' + (m ? ' bad' : ''); }
$('elleBtn').onclick = () => {
  if (!$('elleKonum').hidden) return elleKapat();
  gpsDur();
  $('enlemInput').value = e.konum ? e.konum.enlem.toFixed(6) : ''; $('boylamInput').value = e.konum ? e.konum.boylam.toFixed(6) : '';
  elleMesaj(''); $('elleKonum').hidden = false; $('elleBtn').setAttribute('aria-expanded', 'true');
};
// Ondalık (nokta veya virgül) ya da derece-dakika-saniye kabul edilir.
function derece(t) {
  const s = t.trim().replace(/[NSEWKGDB]/gi, '').replace(/,/g, '.');
  if (/^\d{1,3}(\.\d+)?\s*°?$/.test(s)) return parseFloat(s);
  const m = s.match(/^(\d{1,3})\s*[°\s]\s*(\d{1,2}(?:\.\d+)?)\s*['′’\s]?\s*(?:(\d{1,2}(?:\.\d+)?)\s*(?:["″”]|''|’’)?)?$/);
  return m && +m[2] < 60 && +(m[3] || 0) < 60 ? +m[1] + m[2] / 60 + (m[3] || 0) / 3600 : NaN;
}
// "41.0114, 40.7242" gibi iki değer tek kutuya yapıştırılırsa ikiye ayrılır.
$('enlemInput').onpaste = ev => {
  const p = ev.clipboardData.getData('text').trim().replace(/^\(|\)$/g, ''), m = p.match(/^(.*\d\.\d+)\s*[,;\s]\s*(\d.*)$/) || p.match(/^(.+?["″”]\s*[NK]?)[,\s]+(\d.*)$/i) || p.match(/^(\d+,\d+)\s*[;,]?\s+(\d+,\d+)$/);
  if (!m) return;
  ev.preventDefault(); $('enlemInput').value = m[1].trim(); $('boylamInput').value = m[2].trim();
};
$('elleKonum').onsubmit = ev => {
  ev.preventDefault();
  const en = derece($('enlemInput').value), boy = derece($('boylamInput').value), k = e;
  if (!Number.isFinite(en) || !Number.isFinite(boy) || en > 85 || boy > 180) return elleMesaj('Koordinat anlaşılamadı. Örnek: 41,012345 ve 40,712345');
  const yaz = () => { if (e !== k) return; gpsDur(); konumYaz(en, boy, 0, true, 'elle'); elleKapat(); };
  // Rize ve yakın çevresi dışı çoğunlukla yazım hatasıdır.
  if (en < 40.3 || en > 41.4 || boy < 40.2 || boy > 41.6) return elleMesaj('Bu nokta Rize dışında kalıyor. Rakamları kontrol et.');
  elleMesaj(''); yaz();
};

// --- Dilekçe: telefonda okunur, tarih ve mahalle önerilir ---
// Dilekçe birden çok fotoğraf veya PDF sayfasından oluşabilir. Her sayfanın görüntüsü, metni ve okuma güveni ayrı durur.
const DILEKCE_SAYFA = 10;
let dilekceUrl = [], dilekceNo = 0, okunan = null, dilekceKuyruk = Promise.resolve();
const dilekceMesaj = m => { $('dilekceDurum').textContent = m; };
const sayfaBul = gid => e?.dilekce?.sayfalar.find(s => s.gid === gid);
const sayfaKutu = gid => $('dilekceSayfalar').querySelector(`[data-dsayfa="${gid}"]`);
const goruntuGirer = d => d.goruntu ?? d.sayfalar.some(s => !DILEKCE.guvenilir(s));
function cizDilekce() { dilekceMesaj(''); dilekceBilgi(); dilekceSayfalar(); }
function dilekceBilgi() {
  const d = e.dilekce, kap = $('dilekceBilgi');
  if (!d) return kap.replaceChildren();
  const tarih = (d.tarihler || []).filter(t => t !== e.dilekceTarihi), yer = (d.yerler || []).filter(y => y.ilce !== e.ilce || y.koy !== e.koy);
  kap.innerHTML = (tarih.length ? `<div class="label">Dilekçedeki ${e.dilekceTarihi ? 'diğer ' : ''}tarihler</div><div class="chips">${tarih.slice(0, 4).map(t => `<button type="button" class="chip" data-dtarih="${t}">${gunYaz(t)}</button>`).join('')}</div>` : '') +
    (yer.length ? `<div class="label">Dilekçedeki yer bunlardan biri mi?</div><div class="chips">${yer.map(y => `<button type="button" class="chip" data-dyer="${esc(y.koy)}" data-dilce="${esc(y.ilce)}">${esc(y.koy)}, ${esc(y.ilce)}</button>`).join('')}</div>` : '');
}
function dilekceSayfalar() {
  $('dilekceSayfalar').innerHTML = (e.dilekce?.sayfalar || []).map((s, i) => `<div class="dsayfa" data-dsayfa="${esc(s.gid)}">
    <div class="row"><b>Dilekçe, ${i + 1}. sayfa</b><div>${i ? `<button type="button" class="btn ghost small" data-dyukari="${esc(s.gid)}" aria-label="${i + 1}. sayfayı öne al">Öne al</button>` : ''}<button type="button" class="btn ghost small" data-dsil="${esc(s.gid)}" aria-label="${i + 1}. sayfayı kaldır">Kaldır</button></div></div>
    <p class="hint" role="status"></p>
    <button type="button" class="btn secondary small" data-doku="${esc(s.gid)}">Metni oku</button>
    <details><summary>Sayfayı göster</summary><img alt="Dilekçe, ${i + 1}. sayfa"></details>
    <label>Okunan metin<textarea rows="6" data-dmetin="${esc(s.gid)}" placeholder="Metin okunamadıysa yaz ya da klavyenin mikrofonuyla söyle"></textarea></label>
    <label class="tc-opsiyon"><input type="checkbox" data-dkontrol="${esc(s.gid)}"> Sayfayla karşılaştırdım, metin doğru</label></div>`).join('');
  for (const s of e.dilekce?.sayfalar || []) { sayfaKutu(s.gid).querySelector('textarea').value = s.metin || ''; sayfaDurum(s); }
  dilekceResim(); dilekceRapor();
}
// Yazarken klavye kapanmasın diye sayfa yeniden çizilmez, yalnız durumu değişir.
function sayfaDurum(s, yuzde) {
  const kap = sayfaKutu(s.gid);
  if (!kap) return;
  const okunuyor = okunan === s.gid, p = kap.querySelector('p');
  p.textContent = okunuyor ? `Okunuyor… %${yuzde || 0}` : s.kontrol && s.metin?.trim() ? 'Metin kontrol edildi.' : s.metin === null ? 'Metin henüz okunmadı.' :
    DILEKCE.guvenilir(s) ? 'Metin telefonda okundu. Okuma hatası olabilir, sayfayla karşılaştır.' : 'Yazı güvenilir okunamadı, el yazısı olabilir. Metni düzeltip alttaki kutuyu işaretlemezsen rapora girmez.';
  p.className = 'hint' + (okunuyor || s.metin === null || DILEKCE.guvenilir(s) ? '' : ' bad');
  kap.querySelector('[data-doku]').hidden = okunuyor || !!s.metin?.trim();
  kap.querySelector('textarea').readOnly = okunuyor;
  kap.querySelector('[data-dkontrol]').checked = s.kontrol;
}
function dilekceRapor() {
  const d = e.dilekce; $('dilekceRapor').hidden = !d;
  if (!d) return;
  const g = goruntuGirer(d), n = d.sayfalar.filter(s => !DILEKCE.guvenilir(s)).length;
  $('dilekceGoruntu').checked = g;
  $('dilekceRaporNot').textContent = 'Dilekçe metni rapora eklenir. ' + ($('tcRapor').checked ? 'T.C. kimlik ve telefon numaraları açık yazılır. ' : 'Metindeki T.C. kimlik ve telefon numaraları gizlenir, ad ve adres kalır. ') +
    (g ? 'Sayfa görüntüsünde T.C. kimlik no, telefon ve adres açık görünür.' : n ? `${n} sayfanın metni okunamadı. Görüntü eklenmezse o sayfalar raporda eksik kalır.` : '');
  $('dilekceRaporNot').className = 'hint' + (g || n || $('tcRapor').checked ? ' bad' : '');
}
async function dilekceResim() {
  const no = ++dilekceNo, yeni = [];
  for (const s of e?.dilekce?.sayfalar || []) { yeni.push([s.gid, await gorselOku(s.gid).then(b => URL.createObjectURL(b)).catch(x => { console.warn(x); return null; })]); if (no !== dilekceNo) return yeni.forEach(([, u]) => u && URL.revokeObjectURL(u)); }
  dilekceUrl.forEach(u => u && URL.revokeObjectURL(u)); dilekceUrl = yeni.map(x => x[1]);
  for (const [gid, url] of yeni) { const img = sayfaKutu(gid)?.querySelector('img'); if (!img) continue; if (url) img.src = url; else img.alt = 'Sayfa görüntüsü okunamadı'; }
}
const yerYaz = y => { e.ilce = y.ilce; e.koy = y.koy; hafiza.yaz('ilce', y.ilce); cizYer(); };
// Eklenen sayfalar önce kaydedilir, sonra sırayla okunur; arada başka etüde geçilirse okuma bırakılır.
const dilekceSirala = f => dilekceKuyruk = dilekceKuyruk.then(f).catch(x => { console.error(x); dilekceMesaj('Dilekçe işlenemedi. Yeniden dene.'); });
function dilekceAl(input) {
  const l = [...input.files], k = e; input.value = '';
  if (l.length && k) dilekceSirala(() => dilekceEkle(k, l));
}
async function dilekceEkle(k, dosyalar) {
  const uyari = [];
  for (const f of dosyalar) {
    if (e !== k) return;
    if (f.size > 25 * 1024 * 1024) { uyari.push('25 MB üstü dosya alınmadı.'); continue; }
    const yer = DILEKCE_SAYFA - (k.dilekce?.sayfalar.length || 0);
    if (yer < 1) { uyari.push(`En çok ${DILEKCE_SAYFA} sayfa eklenebilir, kalanı alınmadı.`); break; }
    dilekceMesaj('Dilekçe açılıyor…');
    try {
      const n = await DILEKCE.sayfalar(f, yer, async (blob, metin) => {
        const gid = await gorselYaz(k.id, blob);
        if (e !== k) throw Error('Etüt değişti');
        k.dilekce ??= { zaman: new Date().toISOString(), tarihler: [], yerler: [], goruntu: null, asilGid: null, sayfalar: [] };
        k.dilekce.sayfalar.push(yeniSayfa(gid, metin));
        dilekceSayfalar(); taslakYaz(true);
      });
      if (n > yer) uyari.push(`En çok ${DILEKCE_SAYFA} sayfa eklenebilir, kalanı alınmadı.`);
    } catch (x) { console.error(x); uyari.push(x?.name === 'QuotaExceededError' ? 'Telefonda boş yer kalmadığı için sayfa kaydedilemedi.' : 'Bir dosya açılamadı. Fotoğraf veya PDF seç.'); }
  }
  if (e === k) await dilekceOku(k, uyari);
}
async function dilekceOku(k, uyari = []) {
  const d = k.dilekce;
  if (!d) return dilekceMesaj(uyari.join(' '));
  // Eski sürümde yalnız ilk sayfası gösterilen PDF'in bütün sayfaları açılır.
  if (d.asilGid) {
    const asil = await gorselOku(d.asilGid).catch(() => null);
    if (asil?.type === 'application/pdf') {
      const l = [];
      await DILEKCE.sayfalar(asil, DILEKCE_SAYFA, async (blob, metin) => { l.push(yeniSayfa(await gorselYaz(k.id, blob), metin)); });
      if (e !== k || k.dilekce !== d) return;
      // Bu arada eklenmiş ya da elle yazılmış sayfalar korunur.
      d.sayfalar = [...l, ...d.sayfalar.slice(1)];
    }
    d.asilGid = null; dilekceSayfalar(); taslakYaz(true);
  }
  const bekleyen = d.sayfalar.filter(s => s.metin === null);
  let hata = false, w = null;
  if (bekleyen.length) {
    dilekceMesaj('Dilekçe okunuyor…');
    try {
      w = await DILEKCE.okuyucu(y => { const s = sayfaBul(okunan); if (s) sayfaDurum(s, y); });
      for (const s of bekleyen) {
        if (e !== k || k.dilekce !== d) return;
        // Kaldırılan veya bu arada elle yazılan sayfa okunmaz.
        if (!d.sayfalar.includes(s) || s.metin !== null) continue;
        okunan = s.gid; sayfaDurum(s);
        try { Object.assign(s, await w.oku(await gorselOku(s.gid))); }
        catch (x) { console.error(x); hata = true; }
        okunan = null;
        if (e !== k) return;
        const kutu = sayfaKutu(s.gid); if (kutu) kutu.querySelector('textarea').value = s.metin || '';
        sayfaDurum(s); dilekceRapor(); taslakYaz(true);
      }
    } catch (x) { console.error(x); hata = true; }
    finally { okunan = null; w?.kapat().catch?.(() => {}); }
  }
  if (e !== k || k.dilekce !== d) return;
  d.sayfalar.forEach(s => sayfaDurum(s));
  const metin = d.sayfalar.map(s => s.metin || '').join('\n'), t = DILEKCE.tarihler(metin), y = DILEKCE.yer(metin, k.ilce), alinan = [];
  d.tarihler = t; d.yerler = y.adaylar;
  // Elle girilmiş bilgi değiştirilmez; bulunan değer düğme olarak önerilir.
  if (t[0] && !k.dilekceTarihi) { k.dilekceTarihi = $('dilekceTarihi').value = t[0]; alinan.push(`tarih ${gunYaz(t[0])}`); }
  if (y.kesin && !k.koy) { yerYaz(y.adaylar[0]); alinan.push(`${k.koy}, ${k.ilce}`); }
  dilekceMesaj([...uyari, hata ? 'Bazı sayfalar okunamadı. "Metni oku" ile yeniden dene ya da metni elle yaz.' :
    alinan.length ? `Dilekçeden alındı: ${alinan.join(' · ')}. Kontrol et.` : t.length || y.adaylar.length ? 'Bulunanlar aşağıda, uygun olana dokun.' : 'Tarih ve mahalle okunamadı. El yazısı çoğu zaman okunamaz; elle seç.'].join(' '));
  dilekceBilgi(); taslakYaz(true);
}
$('dilekceSayfalar').addEventListener('input', ev => {
  const s = sayfaBul(ev.target.dataset.dmetin);
  if (!s) return;
  s.metin = ev.target.value; s.kontrol &&= !!s.metin.trim(); sayfaDurum(s); dilekceRapor(); taslakYaz();
});
$('dilekceSayfalar').addEventListener('change', ev => {
  const s = sayfaBul(ev.target.dataset.dkontrol);
  if (!s) return;
  s.kontrol = ev.target.checked && !!s.metin?.trim();
  if (ev.target.checked && !s.kontrol) toast('Önce metni yaz.');
  sayfaDurum(s); dilekceRapor(); taslakYaz();
});
$('dilekceGoruntu').onchange = ev => { e.dilekce.goruntu = ev.target.checked; dilekceRapor(); taslakYaz(); };
$('tcRapor').addEventListener('change', dilekceRapor);
$('dilekceKamera').onchange = $('dilekceDosya').onchange = ev => dilekceAl(ev.target);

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
      const kucuk = await kucukResim(c), blob = await new Promise((ok, no) => c.toBlob(b => b ? ok(b) : no(new Error('JPEG')), 'image/jpeg', .8));
      k.fotolar.push({ gid: await gorselYaz(k.id, blob), kucuk, zaman: new Date().toISOString() });
    } catch (x) { console.error(x); toast(x?.name === 'QuotaExceededError' ? 'Telefonda yer kalmadı, fotoğraf eklenemedi.' : 'Bir fotoğraf eklenemedi.'); }
  }
  if (e === k) { cizFoto(); taslakYaz(true); }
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
// Yedeğe girecek etütler ilçe ilçe listeden seçilir; başta hepsi işaretlidir.
const yedekKutulari = () => [...$('yedekListe').querySelectorAll('[data-yedek]')];
function yedekOzet() {
  const k = yedekKutulari(), n = k.filter(x => x.checked).length;
  $('yedekAl').textContent = n ? `${n} etüdü yedekle` : 'Etüt seçilmedi'; $('yedekAl').disabled = !n;
  $('yedekHepsi').textContent = n === k.length ? 'Seçimi kaldır' : 'Hepsini seç';
  for (const g of $('yedekListe').querySelectorAll('[data-yedek-grup]')) {
    const x = k.filter(y => y.dataset.ilce === g.dataset.yedekGrup), s = x.filter(y => y.checked).length;
    g.checked = s === x.length; g.indeterminate = s > 0 && s < x.length;
  }
}
async function yedekSec() {
  const tum = await etutleriBirlesik();
  if (!tum.length) return toast('Yedeklenecek kayıt yok.');
  tum.sort((a, b) => (b.guncelleme || b.olusturma).localeCompare(a.guncelleme || a.olusturma));
  const ilceler = [...new Set(tum.map(k => k.ilce || ''))].sort((a, b) => a.localeCompare(b, 'tr'));
  $('yedekListe').innerHTML = ilceler.map(i => `<label class="grup"><input type="checkbox" data-yedek-grup="${esc(i)}">${esc(i || 'İlçesi girilmemiş')}</label>` + tum.filter(k => (k.ilce || '') === i).map(k =>
    `<label><input type="checkbox" checked data-yedek="${esc(k.id)}" data-ilce="${esc(i)}"><span>${esc(kisiler(k)[0]?.ad || k.koy || 'İsimsiz etüt')}<span>${esc([kisiler(k)[0]?.ad && k.koy, k.afet, k.etutTarihi && gunYaz(k.etutTarihi), k._taslak && 'taslak'].filter(Boolean).join(' · '))}</span></span></label>`).join('')).join('');
  yedekOzet(); $('yedekDialog').showModal();
}
$('yedekListe').onchange = ev => {
  const g = ev.target.dataset.yedekGrup;
  if (g !== undefined) for (const x of yedekKutulari()) if (x.dataset.ilce === g) x.checked = ev.target.checked;
  yedekOzet();
};
$('yedekHepsi').onclick = () => { const k = yedekKutulari(), v = !k.every(x => x.checked); for (const x of k) x.checked = v; yedekOzet(); };
$('yedekAl').onclick = async () => {
  const b = $('yedekAl'); b.disabled = true; b.textContent = 'Hazırlanıyor…';
  try { await yedekle(new Set(yedekKutulari().filter(x => x.checked).map(x => x.dataset.yedek))); $('yedekDialog').close(); $('dosyaBaslik').focus(); }
  catch (x) { console.error(x); toast('Yedek alınamadı.'); yedekOzet(); }
};
async function yedekle(secili) {
  // Kaydedilmiş hali ve üzerindeki taslak birlikte yedeklenir.
  const [tum, tas] = (await Promise.all([hepsi(), taslaklar()])).map(l => l.filter(k => secili.has(k.id)));
  let eksik = 0;
  // Okunamayan tek görüntü bütün yedeği durdurmaz, sayısı bildirilir. Henüz taşınmamış kayıtta görüntü Blob olarak durur.
  const veri = async (gid, blob) => { try { return await b64(blob || await gorselOku(gid)); } catch (x) { console.warn(x); eksik++; return null; } };
  const ekli = async g => { if (!g || (!g.gid && !g.blob)) return null; const v = await veri(g.gid, g.blob); return v && { ...g, blob: undefined, gid: undefined, veri: v }; };
  const encode = async k => {
    const fotolar = [];
    for (const f of k.fotolar) { const v = f.bozuk ? (eksik++, null) : await veri(f.gid, f.blob); if (v) fotolar.push({ zaman: f.zaman, veri: v }); }
    if (k.dilekce?.sayfalar) {
      const { asilGid, ...d } = k.dilekce, sayfalar = [];
      for (const s of d.sayfalar) { const v = await ekli(s); if (v) sayfalar.push(v); }
      return { ...k, uydu: await ekli(k.uydu), haritaGorsel: await ekli(k.haritaGorsel), dilekce: { ...d, sayfalar, asil: asilGid ? await veri(asilGid) : null }, fotolar };
    }
    const dilekce = await ekli(k.dilekce), on = k.dilekce?.onizlemeGid || k.dilekce?.onizleme;
    if (dilekce) { dilekce.onizleme = !on ? null : on === k.dilekce.gid ? dilekce.veri : await veri(k.dilekce.onizlemeGid, k.dilekce.onizleme); dilekce.onizlemeGid = undefined; }
    return { ...k, uydu: await ekli(k.uydu), haritaGorsel: await ekli(k.haritaGorsel), dilekce, fotolar };
  };
  const etutler=await Promise.all(tum.map(encode));
  const taslak=await Promise.all(tas.map(async t=>({id:t.id,kayitli:t.kayitli,etut:await encode(t.etut)})));
  const g = new Date(), iki = n => String(n).padStart(2, '0');
  dosyaHazir(new Blob([JSON.stringify({ tur: 'etut-notlari', surum: 6, etutler, taslaklar: taslak })], { type: 'application/json' }),
    `Etut_Yedek_${g.getFullYear()}-${iki(g.getMonth() + 1)}-${iki(g.getDate())}_${iki(g.getHours())}${iki(g.getMinutes())}.json`,
    `${secili.size} etütlük yedek hazır`, (eksik ? `${eksik} görüntü okunamadı ve yedeğe girmedi. ` : '') + 'Güvenli bir yere kaydet.');
}
function yedektenCoz(k) {
  if (!k || typeof k.id !== 'string' || !Array.isArray(k.binalar) || !k.binalar.length) throw new Error('bozuk kayıt');
  yukselt(k);
  const b = yeniEtut(), yazi = v => typeof v === 'string' ? v : '';
  const sayi = v => typeof v === 'number' && Number.isFinite(v);
  b.id = k.id; b.olusturma = yazi(k.olusturma) || b.olusturma;
  b.guncelleme = yazi(k.guncelleme) || b.olusturma;
  for (const a of ['ilce', 'koy', 'not', 'ekNot']) b[a] = yazi(k[a]);
  if(RAPOR.polygonGecerli(k.alanSiniri)) b.alanSiniri=k.alanSiniri.map(q=>[...q]);
  if(k.haritaGorsel?.veri){const [bas,veri]=k.haritaGorsel.veri.split(',');if(!/^data:image\/(jpeg|png);base64$/.test(bas))throw Error('Harita görüntüsü türü');b.haritaGorsel={kaynak:yazi(k.haritaGorsel.kaynak),tarih:yazi(k.haritaGorsel.tarih),cizim:CIZIM.gecerli(k.haritaGorsel.cizim),elle:!!k.haritaGorsel.elle,mavi:['x','y','oran'].every(a=>sayi(k.haritaGorsel.mavi?.[a])&&k.haritaGorsel.mavi[a]>0)?{x:k.haritaGorsel.mavi.x,y:k.haritaGorsel.mavi.y,oran:k.haritaGorsel.mavi.oran}:null,blob:new Blob([Uint8Array.from(atob(veri),c=>c.charCodeAt(0))],{type:bas.includes('png')?'image/png':'image/jpeg'})};}
  if (SAHA.gecerli(k.uydu) && /^data:image\/jpeg;base64,/.test(k.uydu.veri)) b.uydu = { x: k.uydu.x, y: k.uydu.y, z: k.uydu.z, kaynak: yazi(k.uydu.kaynak), zaman: yazi(k.uydu.zaman), blob: new Blob([Uint8Array.from(atob(k.uydu.veri.split(',')[1]), c => c.charCodeAt(0))], { type: 'image/jpeg' }) };
  const tarihMi = t => /^\d{4}-\d\d-\d\d$/.test(t);
  for (const a of ['dilekceTarihi', 'etutTarihi']) b[a] = tarihMi(k[a]) ? k[a] : '';
  if (tarihMi(k.afetTarihi)) b.afetTarihi = k.afetTarihi;
  if (k.dilekce?.veri || Array.isArray(k.dilekce?.sayfalar)) {
    const coz = (v, turler) => { const [bas, veri] = v.split(','), tur = bas.match(/^data:([^;]+);base64$/)?.[1]; if (!turler.includes(tur)) throw Error('dilekçe türü'); return new Blob([Uint8Array.from(atob(veri), c => c.charCodeAt(0))], { type: tur }); };
    b.dilekce = { zaman: yazi(k.dilekce.zaman), ...(k.dilekce.veri ? { blob: coz(k.dilekce.veri, ['image/jpeg', 'application/pdf']), onizleme: k.dilekce.onizleme ? coz(k.dilekce.onizleme, ['image/jpeg']) : null } : {
      goruntu: typeof k.dilekce.goruntu === 'boolean' ? k.dilekce.goruntu : null, asil: k.dilekce.asil ? coz(k.dilekce.asil, ['image/jpeg', 'application/pdf']) : null,
      sayfalar: k.dilekce.sayfalar.map(s => ({ blob: coz(s.veri, ['image/jpeg']), metin: typeof s.metin === 'string' ? s.metin : null, guven: sayi(s.guven) ? s.guven : 0, kontrol: s.kontrol === true })) }),
      tarihler: (k.dilekce.tarihler || []).filter(tarihMi), yerler: (k.dilekce.yerler || []).filter(y => window.KOYLER[y?.ilce]?.includes(y.koy)).map(({ ilce, koy }) => ({ ilce, koy })) };
  }
  b.afet = AFET.includes(k.afet) ? k.afet : '';
  b.ekip = (k.ekip || []).filter(a => typeof a === 'string');
  if (!ILCELER.includes(b.ilce)) b.ilce = '';
  if (k.konum && sayi(k.konum.enlem) && sayi(k.konum.boylam)) {
    b.konum = { enlem: k.konum.enlem, boylam: k.konum.boylam, dogruluk: sayi(k.konum.dogruluk) ? k.konum.dogruluk : 0, elle: !!k.konum.elle, kaynak: yazi(k.konum.kaynak), zaman: yazi(k.konum.zaman) };
    // Eski gözlemi yeni katmanla değiştirme. Eski sürüm bilinmiyorsa açıkça belirt.
    if(k.amb && typeof k.amb.icinde==='boolean' && Array.isArray(k.amb.no)) {
      b.amb={icinde:k.amb.icinde,no:k.amb.no.map(String),sinir:Number.isFinite(k.amb.sinir)?k.amb.sinir:0,yakin:!!k.amb.yakin};
      b.ambKaynak=k.ambKaynak&&typeof k.ambKaynak.surum==='string'?{surum:k.ambKaynak.surum,zaman:yazi(k.ambKaynak.zaman)}:{surum:'Eski kayıt — sürüm bilinmiyor',zaman:''};
    }
  }
  if(k.parsel && typeof k.parsel.ada==='string' && typeof k.parsel.parsel==='string') b.parsel={ada:k.parsel.ada,parsel:k.parsel.parsel,ilce:yazi(k.parsel.ilce),mahalle:yazi(k.parsel.mahalle),kaynak:yazi(k.parsel.kaynak),zaman:yazi(k.parsel.zaman),belirsiz:!!k.parsel.belirsiz};
  b.binalar = k.binalar.map(x => ({ 
    yapi: YAPI.includes(x.yapi) ? x.yapi : '',
    olayYon: [...YON,'Olay yok'].includes(x.olayYon) ? x.olayYon : '',
    haritaKonum:SAHA.nokta(x.haritaKonum),bakisYon:SAHA.bakis(x.bakisYon),bakisKaynak:yazi(x.bakisKaynak),bakisZaman:yazi(x.bakisZaman),bakisDogruluk:sayi(x.bakisDogruluk)?x.bakisDogruluk:null,bakisKural:x.bakisKural===2?2:null,cekim:SAHA.nokta(x.cekim),
    katlar: x.katlar.map(y => ({ no: Math.trunc(+y.no) || 0, konut: Math.max(0, Math.trunc(+y.konut) || 0), kisiler: y.kisiler.map(p => ({ ad: yazi(p.ad), tc: yazi(p.tc) })) }))
  }));
  if (b.binalar.some(x => !x.katlar.length)) throw new Error('katsız bina');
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
    if(!Array.isArray(y.etutler)) throw Error('Kayıt listesi yok');
    const gelen = y.etutler.map(yedektenCoz);
    const dt=(y.taslaklar||[]).map(t=>{const etut=yedektenCoz(t.etut);return {id:etut.id,kayitli:!!t.kayitli,etut};});
    const eski = new Map((await hepsi()).map(k => [k.id, k]));
    // Aynı kayıt iki yerde de varsa son düzenlenen kalır.
    const yaz = gelen.filter(k => !eski.has(k.id) || (eski.get(k.id).guncelleme || '') < k.guncelleme);
    const eskiTas=new Map((await taslaklar()).map(t=>[t.id,t]));
    const sonKayit=new Map(eski);for(const k of yaz)sonKayit.set(k.id,k);
    const yeniTas=dt.filter(t=>{
      const zaman=t.etut.guncelleme||t.etut.olusturma||'';
      const onceki=eskiTas.get(t.id)?.etut;
      return (!onceki||(onceki.guncelleme||onceki.olusturma||'')<zaman) && (!sonKayit.has(t.id)||(sonKayit.get(t.id).guncelleme||sonKayit.get(t.id).olusturma||'')<=zaman);
    });
    for(const k of [...yaz,...yeniTas.map(t=>t.etut)])await gorselTasi(k);
    await islem(['etutler','taslak'],'readwrite',t=>{yaz.forEach(k=>t.objectStore('etutler').put(k));yeniTas.forEach(x=>t.objectStore('taslak').put(x));});
    for(const id of new Set([...yaz,...yeniTas].map(x=>x.id)))await gorselTemizle(id);
    toast(`${yaz.length} kayıt ve ${yeniTas.length} taslak alındı.`);
    await liste();
  } catch (x) { console.error(x); toast('Bu dosya okunamadı. Uygulamanın yedek dosyasını seç.'); }
}

async function kaydet() {
  const k = e;
  gpsDur(); clearTimeout(taslakT); taslakT = 0;
  await fotoKuyruk.catch(()=>{});
  k.guncelleme = new Date().toISOString();
  $('saveBtn').disabled = true;
  try {
    await taslakKuyruk.catch(()=>{});
    await islem(['etutler','taslak'],'readwrite',t=>{t.objectStore('etutler').put(k);t.objectStore('taslak').delete(k.id);});
    await gorselTemizle(k.id).catch(x=>console.warn(x));
    const x = eksikler(k);
    await anaEkran();
    toast(x.length ? `Kaydedildi. Eksik: ${x.join(', ')}` : 'Etüt kaydedildi.');
  } catch (x) { console.error(x); toast('Kaydedilemedi. Telefonun boş alanını kontrol et.'); }
  finally { $('saveBtn').disabled = false; }
}

async function etutAc(id) {
  const k = (await etutleriBirlesik()).find(x => x.id === id);
  if (!k) return;
  const eksik = eskiBicim(k) ? await gorselTasi(k) : 0;
  if (!eksik) {
    const ayni = k.denetlendi ? [] : await gorselDenetle(k).catch(x => { console.warn(x); return []; });
    formAc(k, k._kayitli);
    if (ayni.length) onay(`Bu etütte ${ayni.join(', ')} aynı görünüyor. Eski sürümde karışmış olabilir; kontrol edip doğrusunu galeriden yeniden ekle.`, 'Tamam', () => {});
    return;
  }
  onay(`Bu etütte ${eksik} görüntü şu an okunamıyor. Vazgeçip uygulamayı tamamen kapatıp açarsan düzelebilir. Şimdi açıp değiştirirsen bu görüntüler kaybolur.`, 'Yine de aç', () => formAc(k, k._kayitli));
}
let onayla = null;
function onay(metin, dugme, f) { $('confirmText').textContent = metin; $('confirmOk').textContent = dugme; onayla = f; $('confirmDialog').showModal(); }

// --- Olaylar ---
document.addEventListener('click', ev => {
  const b = ev.target.closest('button');
  if (!b) return;
  const d = b.dataset;
  if ('close' in d) return b.closest('dialog').close();
  if(d.filtre){$('ilceFiltre').value=d.filtre;hafiza.yaz('ilce-filtre',d.filtre);return liste();}
  if(d.id) yonIzniIste();
  if(d.id) return etutAc(d.id).catch(x=>{console.error(x);toast('Etüt açılamadı. Yeniden dene.');});
  if (!e) return;
  if (d.ilce) { if (e.ilce !== d.ilce) { e.ilce = d.ilce; e.koy = ''; hafiza.yaz('ilce', d.ilce); } cizYer(); taslakYaz(); return secimAc('koy'); }
  if (d.koy) {
    e.koy = d.koy;
    hafiza.yaz('koy-' + e.ilce, [d.koy, ...hafiza.al('koy-' + e.ilce, []).filter(v => v !== d.koy)].slice(0, 4));
    $('koyDialog').close(); cizYer(); return taslakYaz();
  }
  if (d.dtarih) { e.dilekceTarihi = $('dilekceTarihi').value = d.dtarih; dilekceBilgi(); return taslakYaz(); }
  if (d.dyer) { yerYaz({ ilce: d.dilce, koy: d.dyer }); dilekceBilgi(); return taslakYaz(); }
  if (d.doku) { const k = e, s = sayfaBul(d.doku); if (!s) return; if (!s.metin?.trim()) s.metin = null; b.hidden = true; return dilekceSirala(() => e === k ? dilekceOku(k) : null); }
  if (d.dyukari) { const l = e.dilekce.sayfalar, i = l.findIndex(s => s.gid === d.dyukari); if (i > 0) l.splice(i - 1, 0, ...l.splice(i, 1)); dilekceSayfalar(); return taslakYaz(true); }
  if (d.dsil) return onay(`Dilekçenin ${e.dilekce.sayfalar.findIndex(s => s.gid === d.dsil) + 1}. sayfası ve metni kaldırılsın mı? Tarih ve mahalle kalır.`, 'Kaldır', () => {
    const k = e.dilekce; k.sayfalar = k.sayfalar.filter(s => s.gid !== d.dsil); if (!k.sayfalar.length) e.dilekce = null;
    dilekceBilgi(); dilekceSayfalar(); taslakYaz(true);
  });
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
  if (d.kutu !== undefined) { seciliBina = +d.kutu; cizBinalar(); return odak(b); }
  if (d.step === 'bina') {
    if (d.d === '1') e.binalar.push(yeniBina());
    else return sil(binaKisi(e.binalar.at(-1)).length, `${e.binalar.length}. bina`, () => { e.binalar.pop(); });
  } else if (d.step === 'kat') {
    if (d.d === '1') bina.katlar.push(yeniKat(bina.katlar.at(-1).no + 1));
    else return sil(bina.katlar.at(-1).kisiler.length, katAdi(bina.katlar.at(-1).no), () => bina.katlar.pop());
  } else if ('bodrum' in d) {
    if (bina.katlar[0].no < 0) return sil(bina.katlar[0].kisiler.length, 'Bodrum', () => bina.katlar.shift());
    bina.katlar.unshift(yeniKat(-1));
  } else if (d.step === 'konut') kat.konut += +d.d;
  else if (d.yapi) bina.yapi = bina.yapi === d.yapi ? '' : d.yapi;
  else if (d.yon) {
    bina.olayYon = bina.olayYon === d.yon ? '' : d.yon;
    if (!bina.olayYon || bina.olayYon === 'Olay yok') yonBekleyen = null;
    else if (!yonKaydet(bina)) { yonBekleyen = { etut: e, bina, zaman: Date.now() }; yonIzniIste(); }
  }
  else return;
  bitir();
});
// Bölüm yeniden çizilince odak aynı düğmede kalsın.
function odak(b) {
  const izi = Object.entries(b.dataset).map(([k, v]) => `[data-${k}="${CSS.escape(v)}"]`).join(''), kat = b.closest('.kat')?.dataset.kat;
  document.querySelector((kat ? `.kat[data-kat="${kat}"] ` : '#formView ') + izi)?.focus({ preventScroll: true });
}
$('newBtn').onclick = () => {
  yonIzniIste();
  const k = yeniEtut(); formAc(k, false); ilkHal = imza(k);
};
$('backBtn').onclick = async () => {
  gpsDur();
  try { await fotoKuyruk.catch(()=>{}); const bos = bosEtut() && e.id; await taslagiSakla(); if (bos) { await taslakSil(bos); await gorselTemizle(bos).catch(x=>console.warn(x)); } await anaEkran(); } catch(x) { console.error(x); toast('Taslak saklanamadı; tekrar deneyin.'); }
};
$('saveBtn').onclick = kaydet;
$('deleteBtn').onclick = () => onay('Yalnızca bu etüt ve fotoğrafları silinsin mi? Geri alınamaz.', 'Sil', async () => {
  gpsDur();clearTimeout(taslakT);taslakT=0;const id=e.id; await fotoKuyruk.catch(()=>{}); await taslakKuyruk.catch(()=>{});
  await islem(['etutler','taslak'],'readwrite',t=>{t.objectStore('etutler').delete(id);t.objectStore('taslak').delete(id);});
  await gorselTemizle(id).catch(x=>console.warn(x));
  await anaEkran();toast('Etüt silindi.');
});
$('confirmOk').onclick = () => { $('confirmDialog').close(); onayla?.(); };
$('gpsBtn').onclick = gpsAl;
$('ilceBtn').onclick = () => secimAc('ilce');
$('koyBtn').onclick = () => secimAc('koy');
// Tarayıcının konuşma hizmeti iPhone'da ekranı kilitlediği için telefon klavyesinin mikrofonu kullanılır.
for (const b of document.querySelectorAll('[data-mic]')) b.onclick = () => { const t = $(b.dataset.mic); t.focus(); t.setSelectionRange(t.value.length, t.value.length); t.scrollTop = t.scrollHeight; t.nextElementSibling.textContent = 'Klavye açıldı. Mikrofon tuşuna dokunup konuş.'; };
for (const [id, alan] of [['notInput', 'not'], ['ekNotInput', 'ekNot']]) $(id).oninput = ev => { e[alan] = ev.target.value; taslakYaz(); };
$('koySearch').oninput = koyListe;
$('ileriBtn').onclick = () => {
  const n = SEKME.findIndex(s => s[0] === sekme);
  if (n < 3) sekmeAc(SEKME[n + 1][0]); else kaydet();
};
for (const a of ['dilekceTarihi', 'etutTarihi']) $(a).onchange = ev => { e[a] = ev.target.value; taslakYaz(); };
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
const fotoIsle=ev=>{fotoKuyruk=Promise.all([fotoKuyruk.catch(()=>{}),fotoEkle(ev.target)]);};
$('cameraInput').onchange = $('galleryInput').onchange = fotoIsle;
$('searchInput').oninput = liste;
$('ilceFiltre').onchange=()=>{hafiza.yaz('ilce-filtre',$('ilceFiltre').value);liste();};
$('backupBtn').onclick = () => yedekSec().catch(x => { console.error(x); toast('Yedek alınamadı.'); });
$('restoreBtn').onclick = () => $('restoreInput').click();
$('restoreInput').onchange = async ev => { const f = ev.target.files[0]; ev.target.value = ''; if (f) await yedektenAl(f); };
const haritaSec = () => {
  const n = e.konum && [e.konum.boylam, e.konum.enlem];
  AMB.ac({ nokta: n, saha:()=>e, sec: (lon, lat) => { gpsDur(); konumYaz(lat, lon, 0, true, 'harita'); } });
};
$('pickBtn').onclick = $('ambResult').onclick = haritaSec;
$('binaNoktaBtn').onclick = () => {
  const k = e, bina = e.binalar[seciliBina], q = SAHA.binalar(e)[seciliBina].q || e.konum;
  AMB.ac({ nokta: SAHA.valid(q) ? [q.boylam, q.enlem] : null, saha: () => e, baslik: `${seciliBina + 1}. bina: evin üstünü ortala`, sec: (lon, lat) => {
    if (e !== k || !k.binalar.includes(bina)) return;
    bina.haritaKonum = { enlem: lat, boylam: lon }; cizBinalar(); taslakYaz();
  } });
};
$('ambBtn').onclick = () => AMB.ac({});
const ag = () => { $('netBadge').textContent = navigator.onLine ? 'Çevrimiçi' : 'Çevrimdışı'; };
addEventListener('online', ag); addEventListener('offline', ag);

// --- Ekranı açık tut: yalnızca bu uygulama görünürken, varsayılan açık ---
let ekranIstiyor=hafiza.al('ekrani-acik-tut',true)!==false;
let ekranKilit=null, ekranBekleyen=false, ekranNesil=0, ekranSayfaAktif=true;
let ekranHata='', ekranSonDeneme=0;
const ekranDestek=()=>typeof navigator.wakeLock?.request==='function';
const ekranGorunur=()=>ekranSayfaAktif&&!document.hidden;
const ekranEtkin=()=>!!ekranKilit&&!ekranKilit.released;
function ekranCiz(){
  const b=$('ekranAcikBtn'), aktif=ekranEtkin();
  b.setAttribute('aria-pressed',String(ekranIstiyor));
  b.dataset.active=String(aktif);
  b.textContent=aktif?'Ekran açık tutuluyor':!ekranIstiyor?'Ekran: normal':!ekranDestek()?'Ekran: destek yok':ekranBekleyen?'Ekran: bekleniyor':'Ekran: beklemede';
  $('ekranAcikDurum').textContent=!ekranIstiyor||aktif?'':!ekranDestek()?'Otomatik Kilit ayarını kullanın.':ekranHata;
}
function ekranBirak(){
  ++ekranNesil;
  const k=ekranKilit; ekranKilit=null;
  if(k&&!k.released)k.release().catch(()=>{});
  ekranCiz();
}
async function ekranIste(){
  if(!ekranIstiyor||!ekranGorunur()||!ekranDestek()||ekranEtkin()||ekranBekleyen){ekranCiz();return;}
  ekranBekleyen=true; ekranHata=''; ekranSonDeneme=Date.now(); const nesil=ekranNesil;
  ekranCiz();
  try{
    const k=await navigator.wakeLock.request('screen');
    if(nesil!==ekranNesil||!ekranIstiyor||!ekranGorunur()){
      if(!k.released)await k.release().catch(()=>{});
    }else if(!k.released){
      ekranKilit=k;
      k.addEventListener('release',()=>{
        if(ekranKilit!==k)return;
        ekranKilit=null;
        ekranHata=ekranGorunur()?'Telefon kilidi bıraktı; ekrana dokunarak tekrar deneyin.':'';
        ekranCiz();
      });
    }else{
      ekranHata='Telefon kilidi bıraktı; ekrana dokunarak tekrar deneyin.';
    }
  }catch{
    if(nesil===ekranNesil)ekranHata='Telefon izin vermedi; tekrar deneyin veya Otomatik Kilit ayarına bakın.';
  }finally{
    ekranBekleyen=false; ekranCiz();
    // Bekleyen istek sırasında sayfa yeniden görünür olduysa yeni nesli başlat.
    if(nesil!==ekranNesil&&ekranIstiyor&&ekranGorunur())void ekranIste();
  }
}
$('ekranAcikBtn').onclick=()=>{
  ekranIstiyor=!ekranIstiyor; hafiza.yaz('ekrani-acik-tut',ekranIstiyor);
  ekranHata='';
  if(!ekranIstiyor)ekranBirak();else void ekranIste();
};
document.addEventListener('visibilitychange',()=>{
  if(document.hidden){ekranHata='';ekranBirak();}
  else void ekranIste();
});
addEventListener('pagehide',()=>{ekranSayfaAktif=false;ekranHata='';ekranBirak();});
addEventListener('pageshow',()=>{ekranSayfaAktif=true;void ekranIste();});
// Sistem düşük güç vb. nedenle serbest bırakırsa sürekli istek döngüsü yoktur.
// Bir sonraki gerçek kullanıcı etkileşiminde yeniden denenir.
document.addEventListener('pointerup',ev=>{
  if(ev.target.closest?.('#ekranAcikBtn'))return;
  if(ekranIstiyor&&!ekranEtkin()&&Date.now()-ekranSonDeneme>1500)void ekranIste();
});
void ekranIste();

(async () => {
  ag();
  try { db = await dbAc(); } catch (x) { console.error(x); $('countSub').textContent = 'Bu tarayıcı kayıt tutmaya izin vermiyor. Gizli sekmede olabilirsin.'; $('newBtn').disabled = true; return; }
  navigator.storage?.persist?.();
  $('newBtn').disabled = true;
  await eskileriTasi().catch(x => console.error(x));
  $('newBtn').disabled = false;
  await liste();
  // Yeni sürüm inince ana ekrandayken kendini yeniler; form açıkken beklemede kalır.
  if (navigator.serviceWorker?.controller) navigator.serviceWorker.addEventListener('controllerchange', () => { if (!e) location.reload(); });
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    navigator.serviceWorker.register('./sw.js').catch(x => console.warn('Çevrimdışı kurulum yapılamadı:', x));
    // Dilekçe okuma dosyaları (8 MB) uygulama açıldıktan sonra arkada iner.
    navigator.serviceWorker.ready.then(r => r.active?.postMessage('okuma-indir'));
  }
})();
