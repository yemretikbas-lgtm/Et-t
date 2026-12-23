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
  let z = 17, c = [40.52, 41.02], gps = null, secince = null, tiles = new Map(), alanModu=false, alanNoktalar=[], alanKaydet=null;
  const px = (lon, lat) => {
    const n = 256 * 2 ** z, s = Math.sin(lat * Math.PI / 180);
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
        const k = `${z}/${x}/${y}`;
        let im = tiles.get(k);
        if (!im) {
          im = new Image();
          im.alt = '';
          im.onerror = () => { im.style.visibility = 'hidden'; im.dataset.hata = '1'; };
          im.src = `https://tile.openstreetmap.org/${k}.png`;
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
    if (gps) {
      const q = px(gps[0], gps[1]);
      g += `<circle cx="${q[0] - sol}" cy="${q[1] - ust}" r="8" fill="#1677ff" stroke="#fff" stroke-width="3"/>`;
    }
    if(alanNoktalar.length){
      const xy=alanNoktalar.map(q=>{const v=px(q[0],q[1]);return [v[0]-sol,v[1]-ust];});
      g+=`<polyline points="${xy.map(q=>q.join(',')).join(' ')}${xy.length>=3?' '+xy[0].join(','):''}" fill="${xy.length>=3?'#e58b3044':'none'}" stroke="#e06b00" stroke-width="3"/>`;
      g+=xy.map(q=>`<circle cx="${q[0]}" cy="${q[1]}" r="5" fill="#e06b00" stroke="#fff"/>`).join('');
    }
    $('mapSvg').innerHTML = g;
    if(alanModu){$('mapStatus').className='amb-result';$('mapStatus').textContent=alanNoktalar.length+' köşe. Haritayı kaydırıp hedefe getir ve Köşe ekle.';}
    else yaz($('mapStatus'), kontrol(c[0], c[1], 0));
  }

  function ac({ nokta, konum, sec, alan, onAlan }) {
    secince = sec || null; alanModu=typeof onAlan==='function';alanKaydet=onAlan||null;alanNoktalar=(alan||[]).map(q=>[...q]);
    $('alanControls').hidden=!alanModu;
    gps = konum || null;
    if (nokta) { c = [...nokta]; z = 17; } else z = 12;
    $('mapUse').hidden = !sec;
    $('mapTitle').textContent = alanModu?'Afet sınırını işaretle':sec?'Noktayı evin üstüne getir':'AMB haritası';
    $('mapDialog').showModal();
    ciz();
  }
  function git(lon, lat) { gps = [lon, lat]; c = [lon, lat]; z = Math.max(z, 17); ciz(); }

  const parmak = new Map();
  let aralik = 0;
  const uzak = () => { const [a, b] = [...parmak.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
  const yakinlas = n => { z = Math.max(10, Math.min(19, z + n)); ciz(); };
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
    if (parmak.size === 1) { const q = px(...c); c = geo(q[0] - dx, q[1] - dy); ciz(); }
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

  return { kontrol, yaz, ac, git };
})();
