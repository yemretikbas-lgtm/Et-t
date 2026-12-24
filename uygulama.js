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
  const r = indexedDB.open('etut-notlari', 2);
  r.onupgradeneeded = () => {
    const d = r.result;
    if (!d.objectStoreNames.contains('etutler')) d.createObjectStore('etutler', {keyPath:'id'});
    if (!d.objectStoreNames.contains('taslak')) d.createObjectStore('taslak', {keyPath:'id'});
    if (!d.objectStoreNames.contains('ayarlar')) d.createObjectStore('ayarlar', {keyPath:'id'});
    const t = r.transaction.objectStore('taslak'), eski = t.get('son');
    eski.onsuccess = () => { const x = eski.result; if (x?.etut?.id) { t.put({...x,id:x.etut.id}); t.delete('son'); } };
  };
  r.onsuccess = () => { r.result.onversionchange=()=>r.result.close(); ok(r.result); };
  r.onblocked=()=>{ $('countSub').textContent='Uygulamanın diğer açık sekmelerini kapatıp yeniden deneyin.'; };
  r.onerror = () => no(r.error);
});
const islem = (depo, mod, f) => new Promise((ok, no) => {
  const t = db.transaction(depo, mod), r = f(t.objectStore(depo));
  t.oncomplete = () => ok(r?.result);
  t.onerror = t.onabort = () => no(t.error);
});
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
const yeniBina = () => ({ yapi: '', olayYon: '', haritaKonum:null, bakisYon:null,bakisKaynak:'',bakisZaman:'',bakisDogruluk:null,bakisKural:null, katlar: [yeniKat(0)] });
const gun = (g = new Date()) => `${g.getFullYear()}-${String(g.getMonth() + 1).padStart(2, '0')}-${String(g.getDate()).padStart(2, '0')}`;
const gunYaz = t => t.split('-').reverse().join('.');
const yeniEtut = () => ({
  id: crypto.randomUUID?.() || `${Date.now()}-${Math.random()}`, olusturma: new Date().toISOString(),
  afet: '', dilekceTarihi: '', dilekce: null, etutTarihi: gun(), ekip: hafiza.al('ekip', []).filter(a => EKIP_AD.includes(a)),
  konum: null, amb: null, ambKaynak: null, ilce: hafiza.al('ilce', ''), koy: '',
  binalar: [yeniBina()], not: '', alanSiniri:[], haritaGorsel:null, fotolar: []
});
const EKIP_AD = window.EKIP.flatMap(g => g.kisiler);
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
  k.afet ??= ''; k.dilekceTarihi ??= ''; k.dilekce ??= null; k.etutTarihi ??= gun(new Date(k.olusturma)); k.ekip ??= []; k.not ??= '';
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
    b.haritaKonum=SAHA.nokta(b.haritaKonum);b.bakisYon=SAHA.bakis(b.bakisYon);b.bakisKaynak=typeof b.bakisKaynak==='string'?b.bakisKaynak:'';b.bakisZaman=typeof b.bakisZaman==='string'?b.bakisZaman:'';b.bakisDogruluk=Number.isFinite(b.bakisDogruluk)?b.bakisDogruluk:null;b.bakisKural=b.bakisKural===2?2:null;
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

let taslakT = 0, taslakKuyruk = Promise.resolve(), ilkHal = null;
// Kullanıcının girdikleri; kendiliğinden gelen GPS konumu sayılmaz.
const imza = k => JSON.stringify([k.afet, k.dilekceTarihi, !!k.dilekce, k.etutTarihi, k.ekip, k.konum?.elle ? 1 : 0, k.ilce, k.koy, k.binalar, k.not, !!k.haritaGorsel, k.fotolar.length]);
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
  else if (!taslakT) taslakT = setTimeout(() => taslagiSakla().catch(taslakHata), 600);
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
let seciliBina = 0, yonAcik = false;
let fotoKuyruk=Promise.resolve();
function cizBinalar() {
  seciliBina = Math.min(seciliBina, e.binalar.length - 1);
  $('binaOzet').textContent = `${e.binalar.length} bina, ${konutTop(e)} konut`;
  $('binaStep').innerHTML = stepper('bina', e.binalar.length, 1, 30, 'Bina sayısını');
  $('binaKutular').innerHTML = e.binalar.map((b, i) => `<button type="button" class="kutu" data-kutu="${i}" aria-pressed="${i === seciliBina}">${i + 1}. bina<span>${esc(b.yapi || 'Yapı cinsi yok')}</span><span>${b.katlar.length} kat, ${binaKisi(b).length} kişi</span><span>${esc(b.olayYon || 'Olay yeri seçilmedi')}</span></button>`).join('');
  const b = e.binalar[seciliBina], bodrum = b.katlar[0].no < 0;
  $('binaDetay').innerHTML = `<h4>${seciliBina + 1}. bina</h4>
    <div class="label">Bu binaya göre afet nerede?</div>
    ${yonIzgara(b.olayYon, seciliBina + 1)}
    <div class="label">Yapı cinsi</div><div class="yapilar" role="group" aria-label="Yapı cinsi">${YAPI.map(y => chip('yapi', y, y === b.yapi)).join('')}</div>
    <div class="row line"><span class="label">Kat sayısı (zemin dahil)</span><span class="stepper">${stepper('kat', b.katlar.length - bodrum, 1, 20, 'Kat sayısını')}</span></div>
    <div class="row line"><span class="label">Bodrum</span><button type="button" class="chip" data-bodrum aria-pressed="${bodrum}">${bodrum ? 'Bodrum var' : 'Bodrum yok'}</button></div>
    ${b.katlar.map((x, n) => `<div class="kat" data-kat="${n}"><div class="row"><b>${katAdi(x.no)}</b><span>Konut <span class="stepper">${stepper('konut', x.konut, 0, 20, katAdi(x.no) + ' konut sayısını')}</span></span></div>${x.kisiler.map((p, m) => `<button type="button" class="kisi" data-kisi="${m}">${esc(p.ad || 'İsim yok')}<span class="${tcGecerli(p.tc) ? '' : 'bad'}">${esc(p.tc ? p.tc : 'TC yok')}</span></button>`).join('')}<button type="button" class="btn secondary small" data-kisi="yeni">＋ Kişi ekle</button></div>`).join('')}
    <details class="kutu-detay" id="yonDetay" ${yonAcik ? 'open' : ''}><summary>Harita noktası ve pusula yönü (isteğe bağlı)</summary>
    <div class="label">Haritada bina noktası</div>
    <button type="button" class="btn secondary wide" data-bina-harita="1">${b.haritaKonum?'Bina noktasını düzelt':'Haritada bina noktasını doğrula'}</button>
    <p class="hint">${b.haritaKonum?b.haritaKonum.enlem.toFixed(6)+', '+b.haritaKonum.boylam.toFixed(6):'GPS etüt noktası bina konumu sayılmaz; bina üstünü seç.'}</p>
    ${b.haritaKonum?'<button type="button" class="btn ghost small" data-bina-nokta-sil="1">Bina noktasını kaldır</button>':''}
    <div class="label">Senin baktığın yön (seçim anı)</div>
    <div class="row"><button type="button" class="btn secondary small" data-pusula-ac="1">Pusulayı aç</button><span id="binaPusulaCanli" class="hint">Pusula bekleniyor</span></div>
    <p class="hint">Binanın önünde dur, telefonun üst kenarını binaya doğrult. Afetin yönünü seçtiğinde o anki pusula yönü saklanır.</p>
    <p class="status">Kayıtlı bakış: ${b.bakisYon===null||b.bakisYon===undefined?'Belirtilmemiş':Math.round(b.bakisYon)%360+'° ('+esc(b.bakisKaynak||'Kayıtlı')+(Number.isFinite(b.bakisDogruluk)?', ±'+Math.round(b.bakisDogruluk)+'°':'')+')'} ${SAHA.azimut(b.olayYon,b.bakisYon,b.bakisKural)===null?'':' · Afet: '+Math.round(SAHA.azimut(b.olayYon,b.bakisYon,b.bakisKural))%360+'°'}</p>
    <button type="button" class="btn secondary small" data-bakis-al="1">Şimdiki bakış yönümü kaydet</button>
    <details><summary>Pusula yoksa baktığın yönü elle seç</summary><div class="chips" role="group" aria-label="Bakış yönü">${SAHA.YONLER.map((y,i)=>chip('bakis',y,b.bakisKaynak==='Elle'&&b.bakisYon===i*45)).join('')}</div></details>
    </details>`;
  $('yonDetay').ontoggle = ev => { yonAcik = ev.target.open; };
  binaPusulaYazi();
}

// --- Bina yönü: kullanıcının baktığı anlık pusula yönü; bina başına dondurulur ---
let binaCanli=null,binaPusulaDinliyor=false,binaPusulaIzin=false,binaPusulaMesaj='',binaPusulaSeri=0,binaPusulaT=null;
function binaPusulaYazi(){
  const el=document.querySelector('#binaPusulaCanli');
  if(el)el.textContent=binaCanli&&Date.now()-binaCanli.zaman<5000?'Canlı: '+Math.round(binaCanli.a)%360+'°'+(binaCanli.accuracy!==null?' (±'+Math.round(binaCanli.accuracy)+'°)':''):(binaPusulaMesaj||'Pusula bekleniyor');
}
function binaPusulaOlay(ev){
  if(!binaPusulaDinliyor||!e||sekme!=='bina'||document.hidden)return;
  if(!Number.isFinite(ev.webkitCompassHeading)&&ev.absolute!==true&&ev.type!=='deviceorientationabsolute')return;
  const a=AMB.pusulaAcisi(ev,AMB.ekranAcisi());
  const accuracy=Number.isFinite(ev.webkitCompassAccuracy)&&ev.webkitCompassAccuracy>=0?ev.webkitCompassAccuracy:null;
  binaCanli=a===null?null:{a,zaman:Date.now(),accuracy};binaPusulaMesaj=a===null?'Pusula belirsiz; telefonu düz tut.':'';
  clearTimeout(binaPusulaT);binaPusulaYazi();binaPusulaT=setTimeout(()=>{binaCanli=null;binaPusulaMesaj='Pusula verisi güncel değil.';binaPusulaYazi();},5000);
}
function binaPusulaDur(){
  ++binaPusulaSeri;
  if(binaPusulaDinliyor){window.removeEventListener('deviceorientation',binaPusulaOlay);window.removeEventListener('deviceorientationabsolute',binaPusulaOlay);}
  binaPusulaDinliyor=false;binaCanli=null;clearTimeout(binaPusulaT);
}
function binaPusulaDinle(){
  if(binaPusulaDinliyor||!e||sekme!=='bina'||document.hidden||!window.DeviceOrientationEvent)return;
  binaPusulaDinliyor=true;binaPusulaMesaj='Pusula bekleniyor…';
  window.addEventListener('deviceorientation',binaPusulaOlay);window.addEventListener('deviceorientationabsolute',binaPusulaOlay);
  binaPusulaYazi();
}
async function binaPusulaAc(){
  const O=window.DeviceOrientationEvent,seri=binaPusulaSeri;
  if(!O){binaPusulaMesaj='Pusula yok; bakış yönünü elle seç.';binaPusulaYazi();return;}
  try{
    if(typeof O.requestPermission==='function'&&!binaPusulaIzin){
      if(await O.requestPermission(true)!=='granted'){if(seri===binaPusulaSeri){binaPusulaMesaj='İzin verilmedi; elle seç.';binaPusulaYazi();}return;}
      binaPusulaIzin=true;
    }
    if(seri===binaPusulaSeri)binaPusulaDinle();
  }catch{if(seri===binaPusulaSeri){binaPusulaMesaj='Pusula izni alınamadı; elle seç.';binaPusulaYazi();}}
}
function binaPusulaOtomatik(){
  const O=window.DeviceOrientationEvent;
  if(O&&(binaPusulaIzin||typeof O.requestPermission!=='function'))binaPusulaDinle();
}
function bakiKaydet(b){
  if(!binaCanli||Date.now()-binaCanli.zaman>=5000)return false;
  b.bakisYon=binaCanli.a;b.bakisKaynak='Pusula (yaklaşık)';b.bakisZaman=new Date(binaCanli.zaman).toISOString();b.bakisDogruluk=binaCanli.accuracy;b.bakisKural=2;return true;
}
document.addEventListener('visibilitychange',()=>{if(document.hidden)binaPusulaDur();else if(e&&sekme==='bina')binaPusulaOtomatik();});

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
  if(sekme==='not'&&s!=='not'&&mic){micDur();micKaydet(true);}
  if(s!=='bina')binaPusulaDur();sekme = s; cizSekme();if(s==='bina')binaPusulaOtomatik();scrollTo(0, 0);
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
  gpsDur(); micDur(); binaPusulaDur();
  e = yukselt(k); kayitli = eski; ilkHal = null; delete e._taslak; delete e._kayitli;
  $('gpsStatus').textContent = '';
  $('dilekceTarihi').value = e.dilekceTarihi; $('etutTarihi').value = e.etutTarihi; $('dilekceTarihi').max = $('etutTarihi').max = gun();
  $('notInput').value = e.not || '';
  $('tcRapor').checked=false; cizAlan(); cizDilekce(); elleKapat(); yonAcik = false;
  micDugme(false);
  $('formTitle').textContent = eski ? 'Etüdü düzenle' : 'Yeni etüt';
  $('deleteBtn').hidden = false;
  seciliBina = 0;
  cizOlay(); cizKonum(); cizYer(); cizBinalar(); cizFoto();
  $('homeView').hidden = true; $('formView').hidden = false;
  sekmeAc('olay');
  if (!e.konum) gpsAl();
}
async function anaEkran() {
  gpsDur(); micDur(); binaPusulaDur(); if(haritaUrl)URL.revokeObjectURL(haritaUrl);haritaUrl=null; e = null;
  $('formView').hidden = true; $('homeView').hidden = false;
  scrollTo(0, 0);
  await liste();
}

let listeUrl = [], listeNo = 0;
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
  const gor=tum.filter(k=>(filtre.value==='*'||(filtre.value==='-'?!k.ilce:k.ilce===filtre.value))&&buyuk(`${kisiler(k).map(p=>p.ad+' '+p.tc).join(' ')} ${k.ilce} ${k.koy} ${k.afet} ${k.ekip.join(' ')} ${k.not} ${k.parsel?.ada||''} ${k.parsel?.parsel||''}`).includes(q));
  listeUrl.forEach(u=>URL.revokeObjectURL(u)); listeUrl=[];
  $('countTitle').textContent=tum.length+' etüt';
  const draft=tum.filter(k=>k._taslak).length;
  $('countSub').textContent=tum.length? (tum.length-draft)+' kayıtlı · '+draft+' taslak':'Henüz kayıt yok.';
  $('ilceOzet').innerHTML=iller.filter(i=>adet(i)).map(i=>`<button class="chip" type="button" data-filtre="${esc(i)}" aria-pressed="${filtre.value===i}">${esc(i)} · ${adet(i)}</button>`).join('')+(adet('')?`<button class="chip" type="button" data-filtre="-" aria-pressed="${filtre.value==='-'}">İlçesiz · ${adet('')}</button>`:'');
  $('emptyState').hidden=gor.length>0;
  $('emptyState').textContent=tum.length?'Filtreye uyan etüt yok.':'Sahaya vardığında “Yeni etüt”e bas. Her etüt kendi kaydı olarak saklanır.';
  const kart=k=>{
    let im='<span class="noimg">Foto yok</span>';
    if(k.fotolar[0]){const u=URL.createObjectURL(k.fotolar[0].blob);listeUrl.push(u);im=`<img src="${u}" alt="">`;}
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
async function cizAlan(){
  const no=++haritaNo,kap=$('haritaOnizleme');
  if(haritaUrl)URL.revokeObjectURL(haritaUrl);haritaUrl=null;kap.replaceChildren();
  const g=e?.haritaGorsel;$('haritaIpucu').hidden=!!g;
  if(!g?.blob)return;
  let blob=g.blob;
  if(g.cizim?.length)try{blob=await CIZIM.birlestir(g.blob,g.cizim);}catch(x){console.warn('Çizim gösterilemedi',x);}
  if(no!==haritaNo)return;
  haritaUrl=URL.createObjectURL(blob);
  kap.innerHTML=`<img class="harita-resim" src="${haritaUrl}" alt="Olay yeri görüntüsü"><div class="photo-buttons"><button type="button" class="btn primary" id="cizBtn">${g.cizim?.length?'Çizimi düzelt':'Olayı çiz'}</button><button type="button" class="btn secondary" id="haritaSil">Görüntüyü kaldır</button></div>`;
  $('cizBtn').onclick=olayiCiz;
  $('haritaSil').onclick=()=>onay('Görüntü ve üzerindeki çizim silinsin mi?','Sil',()=>{e.haritaGorsel=null;cizAlan();taslakYaz(true);});
}
function olayiCiz(){
  const k=e,g=k?.haritaGorsel;if(!g)return;
  CIZIM.ac(g.blob,g.cizim,c=>{if(e!==k||k.haritaGorsel!==g)return;g.cizim=c;cizAlan();taslakYaz(true);}).catch(x=>{console.error(x);toast('Görüntü açılamadı.');});
}
function indir(blob,ad){const a=document.createElement('a'),u=URL.createObjectURL(blob);a.href=u;a.download=ad;a.click();setTimeout(()=>URL.revokeObjectURL(u),60000);}
function raporAd(k,uzanti){return 'Etut_'+(k.ilce||'Rize').replace(/[^a-zA-Z0-9ğüşıöçĞÜŞİÖÇ_-]/g,'_')+'_'+(k.etutTarihi||gun())+'_'+k.id.slice(0,8)+'.'+uzanti;}
$('haritaInput').onchange=async ev=>{
  const f=ev.target.files[0],k=e; ev.target.value='';if(!f||!k)return;
  if(!['image/jpeg','image/png'].includes(f.type))return toast('JPG veya PNG görüntüsü seçin.');
  if(f.size>20*1024*1024)return toast('20 MB altı görüntü seçin.');
  // Atıf ve görüntü bilgisi kırpılmadan orijinal dosya korunur.
  k.haritaGorsel={blob:new Blob([await f.arrayBuffer()],{type:f.type}),kaynak:'Google Maps ekran görüntüsü',tarih:gunYaz(gun()),cizim:[]};
  if(e!==k)return;
  cizAlan();taslakYaz(true);olayiCiz();
};
$('wordBtn').onclick=async ()=>{
  if(!e)return;const k=e,b=$('wordBtn');b.disabled=true;
  try{ await fotoKuyruk.catch(()=>{});await taslagiSakla();const roles=Object.fromEntries(window.EKIP.flatMap(g=>g.kisiler.map(n=>[n,g.meslek])));
    // Çizimli görüntü varken yalnız tek nokta gösteren boş krokiler rapora eklenmez.
    const krokiGerek=!k.haritaGorsel||RAPOR.polygonGecerli(k.alanSiniri), binaKrokiGerek=!k.haritaGorsel||k.binalar.some(b=>b.haritaKonum);
    let sketch=null;if(krokiGerek)try{sketch=await RAPOR.kroki(k);}catch(x){console.warn('Kroki çizilemedi',x);}
    let uydu=null,uyduHata='';
    try{uydu=await SAHA.raporGorsel(k,AMB.ayarOku());}catch(x){uyduHata=x.message;console.warn(x);}
    let sahaKroki=null;if(!uydu&&binaKrokiGerek)try{sahaKroki=await SAHA.kroki(k);}catch(x){console.warn('Bina krokisi oluşturulamadı',x);}
    let harita=null;if(k.haritaGorsel?.cizim?.length)harita=await CIZIM.birlestir(k.haritaGorsel.blob,k.haritaGorsel.cizim);
    const blob=await RAPOR.word(k,{harita,roles,tc:$('tcRapor').checked,sketch,uydu,uyduHata,sahaKroki});indir(blob,raporAd(k,'docx'));toast(uyduHata?'Word hazır; otomatik ortofoto alınamadı.':'Word raporu hazır.');
  }catch(x){console.error(x);toast('Rapor oluşturulamadı.');}finally{b.disabled=false;}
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
let dilekceUrl = null, dilekceNo = 0;
const dilekceMesaj = m => { $('dilekceDurum').textContent = m; };
function cizDilekce() {
  if (dilekceUrl) URL.revokeObjectURL(dilekceUrl);
  dilekceUrl = null; ++dilekceNo; dilekceMesaj(''); dilekceBilgi();
}
function dilekceBilgi() {
  const d = e.dilekce, kap = $('dilekceBilgi');
  if (dilekceUrl) URL.revokeObjectURL(dilekceUrl); dilekceUrl = null;
  if (!d) return kap.replaceChildren();
  const tarih = (d.tarihler || []).filter(t => t !== e.dilekceTarihi), yer = (d.yerler || []).filter(y => y.ilce !== e.ilce || y.koy !== e.koy);
  dilekceUrl = d.onizleme ? URL.createObjectURL(d.onizleme) : null;
  kap.innerHTML = (tarih.length ? `<div class="label">Dilekçedeki ${e.dilekceTarihi ? 'diğer ' : ''}tarihler</div><div class="chips">${tarih.slice(0, 4).map(t => `<button type="button" class="chip" data-dtarih="${t}">${gunYaz(t)}</button>`).join('')}</div>` : '') +
    (yer.length ? `<div class="label">Dilekçedeki yer bunlardan biri mi?</div><div class="chips">${yer.map(y => `<button type="button" class="chip" data-dyer="${esc(y.koy)}" data-dilce="${esc(y.ilce)}">${esc(y.koy)}, ${esc(y.ilce)}</button>`).join('')}</div>` : '') +
    `<details><summary>Dilekçeyi göster</summary>${dilekceUrl ? `<img src="${dilekceUrl}" alt="Dilekçe">` : '<p class="hint">Bu PDF önizlenemiyor.</p>'}<button type="button" class="btn ghost small" data-dsil="1">Dilekçeyi kaldır</button></details>`;
}
const yerYaz = y => { e.ilce = y.ilce; e.koy = y.koy; hafiza.yaz('ilce', y.ilce); cizYer(); };
async function dilekceAl(input) {
  const f = input.files[0], k = e; input.value = '';
  if (!f || !k) return;
  if (f.size > 25 * 1024 * 1024) return toast('25 MB altı bir dosya seç.');
  const no = ++dilekceNo, gecerli = () => e === k && no === dilekceNo;
  dilekceMesaj('Dilekçe açılıyor…');
  let h;
  try { h = await DILEKCE.hazirla(f); } catch (x) { console.error(x); if (gecerli()) dilekceMesaj('Bu dosya açılamadı. Fotoğraf veya PDF seç.'); return; }
  if (!gecerli()) return;
  k.dilekce = { ad: f.name, blob: h.blob, onizleme: h.onizleme, zaman: new Date().toISOString(), tarihler: [], yerler: [] };
  dilekceBilgi(); taslakYaz(true); dilekceMesaj('Dilekçe okunuyor…');
  try {
    const metin = await DILEKCE.oku(h, y => { if (gecerli()) dilekceMesaj(`Dilekçe okunuyor… %${y}`); });
    if (!gecerli()) return;
    const t = DILEKCE.tarihler(metin), y = DILEKCE.yer(metin, k.ilce), alinan = [];
    k.dilekce.tarihler = t; k.dilekce.yerler = y.adaylar;
    // Elle girilmiş bilgi değiştirilmez; bulunan değer düğme olarak önerilir.
    if (t[0] && !k.dilekceTarihi) { k.dilekceTarihi = $('dilekceTarihi').value = t[0]; alinan.push(`tarih ${gunYaz(t[0])}`); }
    if (y.kesin && !k.koy) { yerYaz(y.adaylar[0]); alinan.push(`${k.koy}, ${k.ilce}`); }
    dilekceMesaj(alinan.length ? `Dilekçeden alındı: ${alinan.join(' · ')}. Kontrol et.` : t.length || y.adaylar.length ? 'Bulunanlar aşağıda, uygun olana dokun.' : 'Tarih ve mahalle okunamadı. El yazısı çoğu zaman okunamaz; elle seç.');
    dilekceBilgi(); taslakYaz(true);
  } catch (x) { console.error(x); if (gecerli()) dilekceMesaj('Dilekçe eklendi ama okunamadı. Tarihi ve mahalleyi elle seç.'); }
}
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
      const blob = await new Promise((ok, no) => c.toBlob(b => b ? ok(b) : no(new Error('JPEG')), 'image/jpeg', .8));
      k.fotolar.push({ blob, zaman: new Date().toISOString() });
    } catch (x) { console.error(x); toast('Bir fotoğraf açılamadı.'); }
  }
  if (e === k) { cizFoto(); taslakYaz(true); }
}

// --- Konuşarak not: her oturum önceki metnin SONUNDAN devam eder ---
const Tanima = window.SpeechRecognition || window.webkitSpeechRecognition;
const KLAVYE = 'Alternatif: not alanındaki iPhone klavyesinin mikrofon tuşunu kullan.';
let mic = null;
function micDugme(dinliyor, mesaj='') {
  $('micBtn').setAttribute('aria-pressed',String(dinliyor));
  $('micYazi').textContent=dinliyor?'Durdur':$('notInput').value?'Devam et':'Konuşarak yaz';
  $('micStatus').textContent=mesaj;
}
function notEkle(once,son){
  const a=String(once??''),b=String(son??'').trim();
  return !b?a:a+(a&&!/\s$/.test(a)?' ':'')+b;
}
function motorAyir(oturum){
  clearTimeout(oturum.timer);clearTimeout(oturum.stopTimer);
  const r=oturum.engine;oturum.engine=null;
  if(r){r.onresult=r.onend=r.onstart=r.onerror=null;try{r.abort();}catch{}}
}
// Formdan ayrılma, elle yazma ve izin hatasında geç kalan callback'leri iptal et.
// Görünür son metin oturumun etüt nesnesinde zaten kaydedilmiştir.
function micDur(mesaj=''){
  const eski=mic;mic=null;if(eski)motorAyir(eski);
  micDugme(false,mesaj);
}
function micKaydet(hemen=false){
  if(!e)return;
  // Çok uzun metnin her kısmi hecesinde tam IndexedDB kopyası sıraya yığılmasın.
  // Her 400ms'de ilerleme, her kesin sonuçta ve duruşta anında kaydet.
  taslakYaz(hemen);
}
function micDinle(o){
  if(mic!==o||e!==o.etut||!o.istiyor)return;
  clearTimeout(o.timer);o.stopping=false;
  let r;
  try{r=new Tanima();}catch(x){micDur('Mikrofon açılamadı. '+KLAVYE);return;}
  o.engine=r;
  const taban=String(e.not??'');let duydu=false;
  const aktif=()=>mic===o&&o.engine===r&&e===o.etut;
  const bitir=()=>{
    if(!aktif())return;
    clearTimeout(o.stopTimer);o.engine=null;
    r.onresult=r.onend=r.onstart=r.onerror=null;
    micKaydet(true);
    if(!o.istiyor){mic=null;micDugme(false,'Not saklandı. Devam et ile yeniden konuşabilirsin.');return;}
    o.stopping=false;
    o.bos=duydu?0:o.bos+1;
    micDugme(true,'Dinleme yeniden açılıyor…');
    // Sessizlik nedeniyle tarayıcı kendiliğinden kapatsa bile kullanıcı durdurana kadar
    // yeniden dene; her boş oturumda artan kısa bekleme, re-start fırtınasını önler.
    o.timer=setTimeout(()=>micDinle(o),duydu?180:Math.min(1800,300+o.bos*200));
  };
  r.lang='tr-TR';r.interimResults=true;r.continuous=true;
  r.onstart=()=>{if(aktif()){o.tekrar=0;micDugme(o.istiyor,o.stopping?'Son sözler alınıyor…':'Dinliyorum, konuşabilirsin.');}};
  r.onresult=ev=>{
    if(!aktif())return;
    // Web Speech sonuçları bir oturumun tüm kesin + geçici sonuç listesidir.
    // Kısmi sözcük düzeltilince önceki sürüm yinelenmez; eski oturumlar tabanda kalır.
    const son=Array.from(ev.results??[]).map(x=>String(x?.[0]?.transcript??'').trim()).filter(Boolean).join(' ');
    if(!son)return; // servis boş ara sonuç döndürürse görünen son metni koru
    duydu=true;o.bos=0;
    o.etut.not=notEkle(taban,son);
    $('notInput').value=o.etut.not;
    $('notInput').scrollTop=$('notInput').scrollHeight;
    const kesin=Array.from(ev.results??[]).slice(ev.resultIndex??0).some(x=>x.isFinal);
    micKaydet(kesin);
  };
  r.onend=bitir;
  r.onerror=ev=>{
    if(!aktif())return;
    if(ev.error==='no-speech')return; // normal onend otomatik yeniden açar
    if(o.stopping&&ev.error==='aborted'){bitir();return;}
    if(ev.error==='aborted'&&o.tekrar<3){o.tekrar++;bitir();return;}
    const mesaj=ev.error==='not-allowed'||ev.error==='service-not-allowed'?
      'Mikrofon iznini veya tarayıcının konuşma hizmetini kontrol et. '+KLAVYE:
      ev.error==='network'?'Konuşma hizmetinde bağlantı sorunu. Not korundu; Devam et ile yeniden dene. '+KLAVYE:
      'Konuşma hizmeti kesildi. Not korundu; Devam et ile yeniden dene. '+KLAVYE;
    micKaydet(true);micDur(mesaj);
  };
  try{r.start();}catch(x){
    if(!aktif())return;
    o.engine=null;r.onresult=r.onend=r.onstart=r.onerror=null;
    // İlk start kullanıcı dokunuşuyla eşzamanlı; eski motor kapanmadıysa kısa tekrar.
    if(x.name==='InvalidStateError'&&o.tekrar<3){o.tekrar++;o.timer=setTimeout(()=>micDinle(o),250*o.tekrar);}
    else {micKaydet(true);micDur('Mikrofon açılamadı. Tekrar dokun. '+KLAVYE);}
  }
}
function micBasla(){
  if(!e)return;
  if(!Tanima){micDugme(false,'Bu tarayıcıda uygulama mikrofonu desteklenmiyor. '+KLAVYE);klavyeSon();return;}
  if(mic?.stopping){
    // stop() sonucu henüz geliyor. Son sözler kaybolmadan motor kapanınca başla.
    mic.istiyor=true;micDugme(true,'Son sözler tamamlanıyor, sonra dinlenecek…');return;
  }
  e.not=$('notInput').value;
  const o={etut:e,engine:null,timer:0,stopTimer:0,bos:0,tekrar:0,istiyor:true,stopping:false};
  mic=o;micDugme(true,'Mikrofon açılıyor…');micDinle(o);
}
function micDurdur(){
  const o=mic;if(!o)return;
  o.istiyor=false;clearTimeout(o.timer);
  micKaydet(true);
  if(o.stopping){micDugme(false,'Son sözler tamamlanıyor…');return;}
  const r=o.engine;
  if(!r){micDur('Not saklandı. Devam et ile yeniden konuşabilirsin.');return;}
  o.stopping=true;micDugme(false,'Son sözler tamamlanıyor…');
  // stop() son konuşmayı yazıya çevirmeye çalışır; abort() sonucu atar.
  // Sonucun hiç gelmediği tarayıcılarda mevcut metni sakla ve düğmeyi kilitleme.
  o.stopTimer=setTimeout(()=>{
    if(mic!==o||o.engine!==r)return;
    const devam=o.istiyor;motorAyir(o);o.stopping=false;
    micKaydet(true);
    if(devam){micDugme(true,'Mikrofon açılıyor…');micDinle(o);}
    else{mic=null;micDugme(false,'Not saklandı. Devam et ile yeniden konuşabilirsin.');}
  },2000);
  try{r.stop();}catch{
    const devam=o.istiyor;motorAyir(o);o.stopping=false;
    if(devam)micDinle(o);else{mic=null;micDugme(false,'Not saklandı. Devam et ile yeniden konuşabilirsin.');}
  }
}
function klavyeSon(){
  micDur('Klavye açıldığında mikrofon simgesine dokun; imleç notun sonunda.');
  const t=$('notInput');t.focus();t.setSelectionRange(t.value.length,t.value.length);
  t.scrollTop=t.scrollHeight;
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
  const [tum,tas] = await Promise.all([hepsi(),taslaklar()]);
  if (!tum.length && !tas.length) return toast('Yedeklenecek kayıt yok.');
  const encode=async k=>({...k,haritaGorsel:k.haritaGorsel?.blob?{kaynak:k.haritaGorsel.kaynak,tarih:k.haritaGorsel.tarih,cizim:k.haritaGorsel.cizim||[],veri:await b64(k.haritaGorsel.blob)}:null,dilekce:k.dilekce?.blob?{...k.dilekce,blob:undefined,veri:await b64(k.dilekce.blob),onizleme:k.dilekce.onizleme?await b64(k.dilekce.onizleme):null}:null,fotolar:await Promise.all(k.fotolar.map(async f=>({zaman:f.zaman,veri:await b64(f.blob)})))});
  const etutler=await Promise.all(tum.map(encode));
  const taslak=await Promise.all(tas.map(async t=>({id:t.id,kayitli:t.kayitli,etut:await encode(t.etut)})));
  const a = document.createElement('a'), g = new Date(), iki = n => String(n).padStart(2, '0');
  a.href = URL.createObjectURL(new Blob([JSON.stringify({ tur: 'etut-notlari', surum: 5, etutler, taslaklar:taslak })], { type: 'application/json' }));
  a.download = `Etut_Yedek_${g.getFullYear()}-${iki(g.getMonth() + 1)}-${iki(g.getDate())}_${iki(g.getHours())}${iki(g.getMinutes())}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  toast(`${tum.length} kayıt, ${tas.length} taslak yedeklendi. Dosyayı güvenli yerde sakla.`);
}
function yedektenCoz(k) {
  if (!k || typeof k.id !== 'string' || !Array.isArray(k.binalar) || !k.binalar.length) throw new Error('bozuk kayıt');
  yukselt(k);
  const b = yeniEtut(), yazi = v => typeof v === 'string' ? v : '';
  const sayi = v => typeof v === 'number' && Number.isFinite(v);
  b.id = k.id; b.olusturma = yazi(k.olusturma) || b.olusturma;
  b.guncelleme = yazi(k.guncelleme) || b.olusturma;
  for (const a of ['ilce', 'koy', 'not']) b[a] = yazi(k[a]);
  if(RAPOR.polygonGecerli(k.alanSiniri)) b.alanSiniri=k.alanSiniri.map(q=>[...q]);
  if(k.haritaGorsel?.veri){const [bas,veri]=k.haritaGorsel.veri.split(',');if(!/^data:image\/(jpeg|png);base64$/.test(bas))throw Error('Harita görüntüsü türü');b.haritaGorsel={kaynak:yazi(k.haritaGorsel.kaynak),tarih:yazi(k.haritaGorsel.tarih),cizim:CIZIM.gecerli(k.haritaGorsel.cizim),blob:new Blob([Uint8Array.from(atob(veri),c=>c.charCodeAt(0))],{type:bas.includes('png')?'image/png':'image/jpeg'})};}
  const tarihMi = t => /^\d{4}-\d\d-\d\d$/.test(t);
  for (const a of ['dilekceTarihi', 'etutTarihi']) b[a] = tarihMi(k[a]) ? k[a] : '';
  if (tarihMi(k.afetTarihi)) b.afetTarihi = k.afetTarihi;
  if (k.dilekce?.veri) {
    const coz = (v, turler) => { const [bas, veri] = v.split(','), tur = bas.match(/^data:([^;]+);base64$/)?.[1]; if (!turler.includes(tur)) throw Error('dilekçe türü'); return new Blob([Uint8Array.from(atob(veri), c => c.charCodeAt(0))], { type: tur }); };
    b.dilekce = { ad: yazi(k.dilekce.ad), zaman: yazi(k.dilekce.zaman), blob: coz(k.dilekce.veri, ['image/jpeg', 'application/pdf']), onizleme: k.dilekce.onizleme ? coz(k.dilekce.onizleme, ['image/jpeg']) : null,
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
    haritaKonum:SAHA.nokta(x.haritaKonum),bakisYon:SAHA.bakis(x.bakisYon),bakisKaynak:yazi(x.bakisKaynak),bakisZaman:yazi(x.bakisZaman),bakisDogruluk:sayi(x.bakisDogruluk)?x.bakisDogruluk:null,bakisKural:x.bakisKural===2?2:null,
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
    await new Promise((ok,no)=>{const tr=db.transaction(['etutler','taslak'],'readwrite'); yaz.forEach(k=>tr.objectStore('etutler').put(k)); yeniTas.forEach(t=>tr.objectStore('taslak').put(t));tr.oncomplete=ok;tr.onerror=tr.onabort=()=>no(tr.error);});
    toast(`${yaz.length} kayıt ve ${yeniTas.length} taslak alındı.`);
    await liste();
  } catch (x) { console.error(x); toast('Bu dosya okunamadı. Uygulamanın yedek dosyasını seç.'); }
}

async function kaydet() {
  const k = e;
  gpsDur(); micDur(); clearTimeout(taslakT); taslakT = 0;
  await fotoKuyruk.catch(()=>{});
  k.guncelleme = new Date().toISOString();
  $('saveBtn').disabled = true;
  try {
    await taslakKuyruk.catch(()=>{});
    await new Promise((ok,no)=>{ const t=db.transaction(['etutler','taslak'],'readwrite'); t.objectStore('etutler').put(k); t.objectStore('taslak').delete(k.id); t.oncomplete=ok;t.onerror=t.onabort=()=>no(t.error); });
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
  if(d.filtre){$('ilceFiltre').value=d.filtre;hafiza.yaz('ilce-filtre',d.filtre);return liste();}
  if(d.id) return etutleriBirlesik().then(t=>{const k=t.find(x=>x.id===d.id);if(k)formAc(k,k._kayitli);});
  if (!e) return;
  if (d.ilce) { if (e.ilce !== d.ilce) { e.ilce = d.ilce; e.koy = ''; hafiza.yaz('ilce', d.ilce); } cizYer(); taslakYaz(); return secimAc('koy'); }
  if (d.koy) {
    e.koy = d.koy;
    hafiza.yaz('koy-' + e.ilce, [d.koy, ...hafiza.al('koy-' + e.ilce, []).filter(v => v !== d.koy)].slice(0, 4));
    $('koyDialog').close(); cizYer(); return taslakYaz();
  }
  if (d.dtarih) { e.dilekceTarihi = $('dilekceTarihi').value = d.dtarih; dilekceBilgi(); return taslakYaz(); }
  if (d.dyer) { yerYaz({ ilce: d.dilce, koy: d.dyer }); dilekceBilgi(); return taslakYaz(); }
  if (d.dsil) return onay('Dilekçe dosyası bu etütten kaldırılsın mı? Tarih ve mahalle kalır.', 'Kaldır', () => { e.dilekce = null; cizDilekce(); taslakYaz(true); });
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
  if (d.binaHarita) {
    const k=e, q=bina.haritaKonum||e.konum;
    return AMB.ac({nokta:SAHA.valid(q)?[q.boylam,q.enlem]:null,saha:()=>e,baslik:(seciliBina+1)+'. bina — evin üstünü seç',sec:(lon,lat)=>{
      if(e!==k||!k.binalar.includes(bina))return;
      bina.haritaKonum={enlem:lat,boylam:lon};cizBinalar();taslakYaz();
    }});
  }
  if(d.binaNoktaSil){bina.haritaKonum=null;return bitir();}
  if(d.pusulaAc)return binaPusulaAc();
  if(d.bakisAl){if(!bakiKaydet(bina))return toast('Güncel pusula yönü yok; pusulayı aç veya elle seç.');return bitir();}
  if(d.bakis){const i=SAHA.YONLER.indexOf(d.bakis);if(i<0)return;bina.bakisYon=i*45;bina.bakisKaynak='Elle';bina.bakisKural=2;bina.bakisZaman=new Date().toISOString();bina.bakisDogruluk=null;return bitir();}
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
    if(!bina.olayYon||bina.olayYon==='Olay yok'){bina.bakisYon=null;bina.bakisKaynak='';bina.bakisZaman='';bina.bakisDogruluk=null;}
    else if(!bakiKaydet(bina)&&bina.bakisKaynak!=='Elle'){bina.bakisYon=null;bina.bakisKaynak='';bina.bakisZaman='';bina.bakisDogruluk=null;}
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
  const k = yeniEtut(); formAc(k, false); ilkHal = imza(k);
};
$('backBtn').onclick = async () => {
  gpsDur(); micDur();
  try { await fotoKuyruk.catch(()=>{}); const bos = bosEtut() && e.id; await taslagiSakla(); if (bos) await taslakSil(bos); await anaEkran(); } catch(x) { console.error(x); toast('Taslak saklanamadı; tekrar deneyin.'); }
};
$('saveBtn').onclick = kaydet;
$('deleteBtn').onclick = () => onay('Yalnızca bu etüt ve fotoğrafları silinsin mi? Geri alınamaz.', 'Sil', async () => {
  gpsDur();micDur();clearTimeout(taslakT);taslakT=0;const id=e.id; await fotoKuyruk.catch(()=>{}); await taslakKuyruk.catch(()=>{});
  await new Promise((ok,no)=>{const t=db.transaction(['etutler','taslak'],'readwrite');t.objectStore('etutler').delete(id);t.objectStore('taslak').delete(id);t.oncomplete=ok;t.onerror=t.onabort=()=>no(t.error);});
  await anaEkran();toast('Etüt silindi.');
});
$('confirmOk').onclick = () => { $('confirmDialog').close(); onayla?.(); };
$('gpsBtn').onclick = gpsAl;
$('ilceBtn').onclick = () => secimAc('ilce');
$('koyBtn').onclick = () => secimAc('koy');
$('micBtn').onclick = () => { if (mic?.istiyor) micDurdur(); else micBasla(); };
$('klavyeMic').onclick=klavyeSon;
// Elle yazmaya başlanınca dinleme kapanır ki yazılanın üzerine yazılmasın.
$('notInput').oninput = ev => { if (mic) micDur(); e.not = ev.target.value; micDugme(false); taslakYaz(); };
document.addEventListener('visibilitychange',()=>{if(document.hidden&&mic){micDur('Dinleme duraklatıldı. Devam et ile aç.');micKaydet(true);}});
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
$('backupBtn').onclick = () => yedekle().catch(x => { console.error(x); toast('Yedek alınamadı.'); });
$('restoreBtn').onclick = () => $('restoreInput').click();
$('restoreInput').onchange = async ev => { const f = ev.target.files[0]; ev.target.value = ''; if (f) await yedektenAl(f); };
const haritaSec = () => {
  const n = e.konum && [e.konum.boylam, e.konum.enlem];
  AMB.ac({ nokta: n, saha:()=>e, sec: (lon, lat) => { gpsDur(); konumYaz(lat, lon, 0, true, 'harita'); } });
};
$('pickBtn').onclick = $('ambResult').onclick = haritaSec;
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
  await liste();
  // Yeni sürüm inince ana ekrandayken kendini yeniler; form açıkken beklemede kalır.
  if (navigator.serviceWorker?.controller) navigator.serviceWorker.addEventListener('controllerchange', () => { if (!e) location.reload(); });
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    navigator.serviceWorker.register('./sw.js').catch(x => console.warn('Çevrimdışı kurulum yapılamadı:', x));
    // Dilekçe okuma dosyaları (8 MB) uygulama açıldıktan sonra arkada iner.
    navigator.serviceWorker.ready.then(r => r.active?.postMessage('okuma-indir'));
  }
})();
