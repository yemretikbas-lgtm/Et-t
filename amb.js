'use strict';
// AMB (Afete Maruz Bölge) hesabı ve haritası. İç/dış hesabı internetsiz çalışır.
const AMB = (() => {
  function icinde(lon, lat, p) {
    let ic = false;
    for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
      if ((p[i + 1] > lat) !== (p[j + 1] > lat) &&
          lon < (p[j] - p[i]) * (lat - p[i + 1]) / (p[j + 1] - p[i + 1]) + p[i]) ic = !ic;
    }
    return ic;
  }

  function kontrol(lon, lat, dogruluk) {
    const mx = 111320 * Math.cos(lat * Math.PI / 180), my = 110540;
    const no = [];
    let sinir = Infinity;
    for (const a of window.AMB_POLYS) {
      const [w, s, e, n] = a.b;
      // Kutunun uzaklığı alt sınırdır; daha yakın sınır bulunduysa çokgene bakmaya gerek yok.
      const kx = Math.max(w - lon, 0, lon - e) * mx, ky = Math.max(s - lat, 0, lat - n) * my;
      if (Math.hypot(kx, ky) >= sinir) continue;
      if (!kx && !ky && icinde(lon, lat, a.p) && !no.includes(a.id)) no.push(a.id);
      const p = a.p;
      for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
        const ax = (p[j] - lon) * mx, ay = (p[j + 1] - lat) * my;
        const dx = (p[i] - p[j]) * mx, dy = (p[i + 1] - p[j + 1]) * my;
        const t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1)));
        sinir = Math.min(sinir, Math.hypot(ax + t * dx, ay + t * dy));
      }
    }
    sinir = Math.round(sinir);
    return { icinde: no.length > 0, no, sinir, yakin: sinir <= Math.max(15, 1.5 * (dogruluk || 0)) };
  }

  const mesafe = m => m < 1000 ? `${m} m` : `${(m / 1000).toFixed(1).replace('.', ',')} km`;

  function yaz(el, r) {
    el.className = 'amb-result' + (!r ? '' : r.icinde ? ' in' : r.yakin ? ' near' : ' out');
    const b = document.createElement('b'), s = document.createElement('span');
    if (!r) { b.textContent = 'AMB sonucu bekleniyor'; s.textContent = 'Konum gelince kendiliğinden hesaplanır.'; }
    else {
      b.textContent = r.icinde ? 'AMB içinde' : 'AMB dışında';
      s.textContent = (r.icinde ? `AMB no: ${r.no.join(', ')}. Sınıra ${mesafe(r.sinir)}.` : `En yakın AMB sınırı ${mesafe(r.sinir)} uzakta.`) +
        (r.yakin ? ' Sınıra çok yakın, resmi CBS kaydından doğrula.' : '');
    }
    el.replaceChildren(b, s);
  }

  // --- Harita: harita kaydırılır, seçilen nokta her zaman ortadaki işarettir. ---
  const $ = id => document.getElementById(id);
  let z = 18, c = [40.52, 41.02], gps = null, secince = null, tiles = new Map(), alanModu=false, alanNoktalar=[], alanKaydet=null;
  let katman='yol', ayar=null, izleme=null, oturum=0, gpsSeri=0, ortala=false, pusula=null, pusulaIzin=false, pusulaDinliyor=false, pusulaTimer=null, yonMesaj='', gpsMesaj='';
  const gecersiz=v=>typeof v!=='number'||!Number.isFinite(v);
  const don=a=>((a%360)+360)%360;
  function ayarOku(){try{const a=JSON.parse(localStorage.getItem('etut-uydu-ayar'));if(a?.provider==='maptiler'&&/^[A-Za-z0-9_-]{8,200}$/.test(a.key))return a;if(a?.provider==='wms'&&a.layer&&a.credit){wmsUrl(a.url,a.layer,10,1,1);return a;}return null;}catch{return null;}}
  function ayarSakla(a){try{localStorage.setItem('etut-uydu-ayar',JSON.stringify(a));return true;}catch{return false;}}
  function wmsUrl(raw,layer,z,x,y){
    const url=new URL(raw);
    if(url.protocol!=='https:'||url.username||url.password)throw Error('HTTPS servis adresi gerekli.');
    // WMS 1.1.1 EPSG:3857, exact bounds of the XYZ cell.
    const S=20037508.342789244,n=2**z,u=2*S/n;
    for(const k of [...url.searchParams.keys()])if(['service','version','request','srs','crs','bbox','width','height','format','layers','styles','transparent'].includes(k.toLowerCase()))url.searchParams.delete(k);
    const params={SERVICE:'WMS',VERSION:'1.1.1',REQUEST:'GetMap',SRS:'EPSG:3857',BBOX:[-S+x*u,S-(y+1)*u,-S+(x+1)*u,S-y*u].join(','),WIDTH:'256',HEIGHT:'256',FORMAT:'image/jpeg',LAYERS:layer,STYLES:'',TRANSPARENT:'FALSE'};
    for(const [k,v] of Object.entries(params))url.searchParams.set(k,v);
    return url.toString();
  }
  function tileUrl(z,x,y){
    const n=2**z; x=((x%n)+n)%n;
    if(katman==='uydu'&&ayar?.provider==='maptiler')return 'https://api.maptiler.com/tiles/satellite-v2/'+z+'/'+x+'/'+y+'.jpg?key='+encodeURIComponent(ayar.key);
    if(katman==='uydu'&&ayar?.provider==='wms')return wmsUrl(ayar.url,ayar.layer,z,x,y);
    return 'https://tile.openstreetmap.org/'+z+'/'+x+'/'+y+'.png';
  }
  function katmanYazi(){
    const uydu=katman==='uydu';
    $('mapLayer').textContent=uydu?'Yol':'Uydu';
    $('mapLayer').setAttribute('aria-pressed',String(uydu));
    const logo=$('mapTilerLogo'),isTiler=uydu&&ayar?.provider==='maptiler';
    logo.hidden=!isTiler;
    if(isTiler&&!logo.firstElementChild.getAttribute('src'))logo.firstElementChild.src='https://api.maptiler.com/resources/logo.svg';
    const credit=$('mapCredit');
    if(isTiler)credit.innerHTML='<a href="https://www.maptiler.com/copyright/" target="_blank" rel="noopener">© MapTiler</a> · <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap</a> · © Maxar / görüntü sağlayıcıları';
    else if(uydu&&ayar?.provider==='wms')credit.textContent=ayar.credit;
    else credit.innerHTML='<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap</a>';
    $('mapTileStatus').textContent=!uydu&&!ayar?'Uydu için Altlık ayarı gerekli.':uydu?'Uydu / ortofoto görüntüsü':'Yol haritası';
  }
  function katmanSec(k){katman=k==='uydu'&&ayar?'uydu':'yol';if(katman==='yol')z=Math.min(z,19);for(const im of tiles.values())im.remove();tiles.clear();katmanYazi();ciz();}
  function uyduPanel(){
    $('mapLayerPanel').hidden=false;$('mapLayerError').textContent='';
    $('mapProvider').value=ayar?.provider||'maptiler';$('mapKey').value=ayar?.key||'';$('mapWmsUrl').value=ayar?.url||'';$('mapWmsLayer').value=ayar?.layer||'';$('mapWmsCredit').value=ayar?.credit||'';
    providerCiz();ciz();
  }
  function providerCiz(){const w=$('mapProvider').value==='wms';$('mapWmsSettings').hidden=!w;$('mapTilerSettings').hidden=w;}
  $('mapLayer').onclick=()=>{if(katman==='uydu')katmanSec('yol');else if(ayar)katmanSec('uydu');else uyduPanel();};
  $('mapLayerAyar').onclick=uyduPanel;
  $('mapProvider').onchange=providerCiz;
  $('mapLayerCancel').onclick=()=>{$('mapLayerPanel').hidden=true;$('mapKey').value='';ciz();};
  $('mapLayerSave').onclick=()=>{
    let a;
    try{
      if($('mapProvider').value==='wms'){
        const raw=$('mapWmsUrl').value.trim(),layer=$('mapWmsLayer').value.trim(),credit=$('mapWmsCredit').value.trim();
        if(!layer||!credit)throw Error('Katman adı ve görüntü kaynağı gerekli.');
        wmsUrl(raw,layer,10,1,1);a={provider:'wms',url:raw,layer,credit};
      }else{
        const key=$('mapKey').value.trim();if(!/^[A-Za-z0-9_-]{8,200}$/.test(key))throw Error('Geçerli bir MapTiler web API anahtarı girin.');
        a={provider:'maptiler',key};
      }
      if(!ayarSakla(a))throw Error('Bu cihaz ayarı saklayamadı.');
      ayar=a;$('mapLayerPanel').hidden=true;$('mapKey').value='';katmanSec('uydu');
    }catch(x){$('mapLayerError').textContent=x.message;}
  };
  function ekranAcisi(){const a=window.screen?.orientation?.angle;return typeof a==='number'?a:typeof window.orientation==='number'?window.orientation:0;}
  function pusulaAcisi(ev,ekran=0){
    if(!gecersiz(ev.webkitCompassHeading)&&ev.webkitCompassHeading>=0&&ev.webkitCompassHeading<360){
      if(!gecersiz(ev.webkitCompassAccuracy)&&(ev.webkitCompassAccuracy<0||ev.webkitCompassAccuracy>45))return null;
      return don(ev.webkitCompassHeading+ekran);
    }
    if((ev.absolute===true||ev.type==='deviceorientationabsolute')&&!gecersiz(ev.alpha)){
      // Project screen-up to the horizontal Earth plane using the W3C Z-X-Y
      // rotation; this also handles a tilted phone in landscape orientation.
      const rad=Math.PI/180,a=ev.alpha*rad,b=(gecersiz(ev.beta)?0:ev.beta)*rad,g=(gecersiz(ev.gamma)?0:ev.gamma)*rad,t=ekran*rad;
      const X=Math.sin(t)*Math.cos(g),Y=Math.cos(t)*Math.cos(b)+Math.sin(t)*Math.sin(g)*Math.sin(b);
      if(Math.hypot(X,Y)<0.10)return null; // no reliable horizontal facing projection
      const east=Math.cos(a)*X-Math.sin(a)*Y,north=Math.sin(a)*X+Math.cos(a)*Y;
      return don(Math.atan2(east,north)/rad);
    }
    return null;
  }
  let sonPusulaOlay=null;
  function pusulaOlay(ev){
    if(!$('mapDialog').open||!pusulaDinliyor)return;
    // Ignore relative yaw events when absolute orientation is not supplied.
    if(gecersiz(ev.webkitCompassHeading)&&ev.absolute!==true&&ev.type!=='deviceorientationabsolute')return;
    clearTimeout(pusulaTimer);sonPusulaOlay=ev;
    pusula=pusulaAcisi(ev,ekranAcisi());
    yonMesaj=pusula===null?'Pusula belirsiz. Telefonu düz tutun.':'Yön '+Math.round(pusula)%360+'°';
    gpsCiz();
  }
  function pusulaDinle(){
    if(pusulaDinliyor)return;pusulaDinliyor=true;
    window.addEventListener('deviceorientation',pusulaOlay);window.addEventListener('deviceorientationabsolute',pusulaOlay);
    $('mapCompass').textContent='Pusula açık';$('mapCompass').setAttribute('aria-pressed','true');
    yonMesaj='Pusula bekleniyor…';gpsCiz();clearTimeout(pusulaTimer);pusulaTimer=setTimeout(()=>{if(pusulaDinliyor&&pusula===null){yonMesaj='Pusula verisi gelmedi. Telefon izinlerini kontrol edin.';gpsCiz();}},7000);
  }
  async function pusulaBaslat(){
    const no=oturum, O=window.DeviceOrientationEvent;
    if(!O){yonMesaj='Bu cihaz yön sensörü sağlamıyor.';gpsCiz();return;}
    try{
      if(typeof O.requestPermission==='function'&&!pusulaIzin){
        if(await O.requestPermission(true)!=='granted'){if(no===oturum){yonMesaj='Yön izni verilmedi.';gpsCiz();}return;}
        pusulaIzin=true;
      }
      if(no!==oturum||!$('mapDialog').open)return;
      pusulaDinle();
    }catch{if(no===oturum){yonMesaj='Yön izni alınamadı. Telefon ayarlarını kontrol edin.';gpsCiz();}}
  }
  $('mapCompass').onclick=pusulaBaslat;
  function gpsCiz(){
    const svg=$('mapGpsSvg'),w=$('mapWrap').clientWidth,h=$('mapWrap').clientHeight;let g='';
    if(gps&&w&&h){
      const q=px(gps.lon,gps.lat),cp=px(...c),x=q[0]-cp[0]+w/2,y=q[1]-cp[1]+h/2;
      const mpp=40075016.68557849*Math.cos(gps.lat*Math.PI/180)/(256*2**z);
      const radius=Number.isFinite(gps.accuracy)&&mpp>0?Math.min(10000,gps.accuracy/mpp):0;
      if(radius>9)g+='<circle cx="'+x+'" cy="'+y+'" r="'+radius+'" fill="#1677ff22" stroke="#1677ff88" stroke-width="1.5"/>';
      if(pusula!==null)g+='<g transform="translate('+x+' '+y+') rotate('+pusula+')"><path d="M 0 -26 L -9 -8 L 0 -12 L 9 -8 Z" fill="#1677ff" stroke="#fff" stroke-width="2.2" stroke-linejoin="round"/></g>';
      g+='<circle cx="'+x+'" cy="'+y+'" r="8" fill="#1677ff" stroke="#fff" stroke-width="3"/>';
    }
    svg.innerHTML=g;$('mapPositionStatus').textContent=[gpsMesaj,yonMesaj].filter(Boolean).join(' · ');
  }
  function gpsIzle(){
    if(izleme!==null)return;
    const no=oturum,serial=++gpsSeri;
    if(!window.isSecureContext||!navigator.geolocation){gpsMesaj='Canlı GPS kullanılamıyor.';gpsCiz();return;}
    gpsMesaj='Canlı GPS aranıyor…';gpsCiz();
    izleme=navigator.geolocation.watchPosition(p=>{
      if(no!==oturum||serial!==gpsSeri||!$('mapDialog').open)return;
      const lat=p.coords.latitude,lon=p.coords.longitude;if(gecersiz(lat)||gecersiz(lon))return;
      gps={lat,lon,accuracy:p.coords.accuracy};
      gpsMesaj='GPS'+(Number.isFinite(gps.accuracy)?' ±'+Math.round(gps.accuracy)+' m':'');
      if(ortala){c=[lon,lat];z=Math.max(z,18);ortala=false;ciz();}else gpsCiz();
    },x=>{if(no!==oturum||serial!==gpsSeri||!$('mapDialog').open)return;gps=null;gpsMesaj=x.code===1?'Konum izni verilmedi.':'Canlı GPS alınamadı.';gpsCiz();},{enableHighAccuracy:true,timeout:20000,maximumAge:2000});
  }
  function konumumaGit(){
    if(gps){c=[gps.lon,gps.lat];z=Math.max(z,18);ciz();}
    else {ortala=true;if(izleme!==null){navigator.geolocation.clearWatch(izleme);izleme=null;}gpsIzle();}
  }
  function konumKapat(){
    oturum++;gpsSeri++;clearTimeout(pusulaTimer);if(izleme!==null){navigator.geolocation?.clearWatch(izleme);izleme=null;}
    window.removeEventListener('deviceorientation',pusulaOlay);window.removeEventListener('deviceorientationabsolute',pusulaOlay);pusulaDinliyor=false;gps=null;pusula=null;sonPusulaOlay=null;ortala=false;gpsMesaj='';yonMesaj='';
    $('mapCompass').textContent='Yönü aç';$('mapCompass').setAttribute('aria-pressed','false');
    $('mapGpsSvg').innerHTML='';$('mapPositionStatus').textContent='';
  }
  $('mapDialog').addEventListener('close',()=>{if(!$('mapDialog').open)konumKapat();});$('mapGps').onclick=konumumaGit;
  addEventListener('orientationchange',()=>{if($('mapDialog').open&&sonPusulaOlay){pusula=pusulaAcisi(sonPusulaOlay,ekranAcisi());gpsCiz();}});
  const px = (lon, lat) => {
    const n = 256 * 2 ** z, s = Math.sin(Math.max(-85.05112878,Math.min(85.05112878,lat)) * Math.PI / 180);
    return [(lon + 180) / 360 * n, (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n];
  };
  const geo = (x, y) => {
    const n = 256 * 2 ** z;
    return [x / n * 360 - 180, 90 - 360 * Math.atan(Math.exp((y / n - 0.5) * 2 * Math.PI)) / Math.PI];
  };

  function ciz() {
    const w = $('mapWrap').clientWidth, h = $('mapWrap').clientHeight;
    if (!w || !h) return;
    const [cx, cy] = px(...c), sol = cx - w / 2, ust = cy - h / 2;
    const gerek = new Map();
    for (let y = Math.floor(ust / 256); y <= (ust + h) / 256; y++)
      for (let x = Math.floor(sol / 256); x <= (sol + w) / 256; x++) {
        if(y<0||y>=2**z)continue;
        const k = `${katman}/${z}/${x}/${y}`;
        let im = tiles.get(k);
        if (!im) {
          im = new Image();
          im.alt = '';
          const source=katman;
          im.onerror = () => { im.style.visibility = 'hidden'; im.dataset.hata='1';if(im.isConnected&&katman===source)$('mapTileStatus').textContent=source==='uydu'?'Uydu yüklenemedi. Bağlantı, anahtar veya WMS ayarını kontrol edin.':'Yol altlığı yüklenemedi.'; };
          im.onload=()=>{if(im.isConnected&&katman===source&&!Array.from(tiles.values()).some(t=>t.dataset.hata))$('mapTileStatus').textContent=source==='uydu'?'Uydu / ortofoto görüntüsü':ayar?'Yol haritası':'Uydu için Altlık ayarı gerekli.';};
          im.src = tileUrl(z,x,y);
          $('mapTiles').append(im);
        }
        im.style.transform = `translate(${Math.round(x * 256 - sol)}px,${Math.round(y * 256 - ust)}px)`;
        gerek.set(k, im);
      }
    for (const [k, im] of tiles) if (!gerek.has(k)) im.remove();
    tiles = gerek;
    const [bw, bn] = geo(sol, ust), [be, bs] = geo(sol + w, ust + h);
    let d = '';
    for (const a of window.AMB_POLYS) {
      if (a.b[2] < bw || a.b[0] > be || a.b[3] < bs || a.b[1] > bn) continue;
      for (let i = 0; i < a.p.length; i += 2) {
        const q = px(a.p[i], a.p[i + 1]);
        d += (i ? 'L' : 'M') + (q[0] - sol).toFixed(1) + ' ' + (q[1] - ust).toFixed(1);
      }
      d += 'Z';
    }
    let g = `<path d="${d}" fill="#d7272733" stroke="#c81f1f" stroke-width="2"/>`;
    if(alanNoktalar.length){
      const xy=alanNoktalar.map(q=>{const v=px(q[0],q[1]);return [v[0]-sol,v[1]-ust];});
      g+=`<polyline points="${xy.map(q=>q.join(',')).join(' ')}${xy.length>=3?' '+xy[0].join(','):''}" fill="${xy.length>=3?'#e58b3044':'none'}" stroke="#e06b00" stroke-width="3"/>`;
      g+=xy.map(q=>`<circle cx="${q[0]}" cy="${q[1]}" r="5" fill="#e06b00" stroke="#fff"/>`).join('');
    }
    $('mapSvg').innerHTML = g;gpsCiz();
    if(alanModu){$('mapStatus').className='amb-result';$('mapStatus').textContent=alanNoktalar.length+' köşe. Haritayı kaydırıp hedefe getir ve Köşe ekle.';}
    else yaz($('mapStatus'), kontrol(c[0], c[1], 0));
  }

  function ac({ nokta, konum, sec, alan, onAlan }) {
    secince = sec || null; alanModu=typeof onAlan==='function';alanKaydet=onAlan||null;alanNoktalar=(alan||[]).map(q=>[...q]);
    $('alanControls').hidden=!alanModu;
    konumKapat();ayar=ayarOku();katman=ayar?'uydu':'yol';for(const im of tiles.values())im.remove();tiles.clear();
    $('mapLayerPanel').hidden=true;katmanYazi();
    // Recorded location sets map center, never the live blue dot.
    if (nokta) { c = [...nokta]; z = 18; } else { z = 12;ortala=true; }
    $('mapUse').hidden = !sec;
    $('mapTitle').textContent = alanModu?'Afet sınırını işaretle':sec?'Noktayı evin üstüne getir':'AMB haritası';
    $('mapDialog').showModal();
    ciz();gpsIzle();
    const O=window.DeviceOrientationEvent;
    if(O&&(pusulaIzin||typeof O.requestPermission!=='function'))pusulaDinle();
    else {yonMesaj='Yön oku için Yönü aç.';gpsCiz();}
  }
  function git(lon, lat) { c = [lon, lat]; z = Math.max(z, 18); ciz(); }

  const parmak = new Map();
  let aralik = 0;
  const uzak = () => { const [a, b] = [...parmak.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
  const yakinlas = n => { z = Math.max(10, Math.min(katman==='uydu'?20:19, z + n)); ciz(); };
  const wrap = $('mapWrap');
  wrap.addEventListener('pointerdown', e => {
    if (e.target.closest('button,a')) return;
    wrap.setPointerCapture(e.pointerId);
    parmak.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (parmak.size === 2) aralik = uzak();
  });
  wrap.addEventListener('pointermove', e => {
    const p = parmak.get(e.pointerId);
    if (!p) return;
    const dx = e.clientX - p.x, dy = e.clientY - p.y;
    p.x = e.clientX; p.y = e.clientY;
    if (parmak.size === 1) { const q = px(...c); c = geo(q[0] - dx, q[1] - dy); ortala=false; ciz(); }
    else if (parmak.size === 2) {
      const u = uzak();
      if (u > aralik * 1.5) { aralik = u; yakinlas(1); }
      else if (u < aralik / 1.5) { aralik = u; yakinlas(-1); }
    }
  });
  for (const t of ['pointerup', 'pointercancel']) wrap.addEventListener(t, e => parmak.delete(e.pointerId));
  wrap.addEventListener('wheel', e => { e.preventDefault(); yakinlas(e.deltaY < 0 ? 1 : -1); }, { passive: false });
  $('zoomIn').onclick = () => yakinlas(1);
  $('zoomOut').onclick = () => yakinlas(-1);
  $('mapUse').onclick = () => { secince?.(c[0], c[1]); $('mapDialog').close(); };
  $('alanAdd').onclick=()=>{if(alanNoktalar.length<500&&!alanNoktalar.some(p=>Math.abs(p[0]-c[0])<1e-9&&Math.abs(p[1]-c[1])<1e-9))alanNoktalar.push([...c]);ciz();};
  $('alanUndo').onclick=()=>{alanNoktalar.pop();ciz();};
  $('alanClear').onclick=()=>{alanNoktalar=[];ciz();};
  $('alanSave').onclick=()=>{
    if(alanNoktalar.length&&!RAPOR.polygonGecerli(alanNoktalar)){ $('mapStatus').textContent='En az üç ayrı köşe seçin; sınır kendi kendini kesmemeli.';return; }
    alanKaydet?.(alanNoktalar.map(p=>[...p])); $('mapDialog').close();
  };
  addEventListener('resize', () => { if ($('mapDialog').open) ciz(); });

  return { kontrol, yaz, ac, git, konumumaGit };
})();
