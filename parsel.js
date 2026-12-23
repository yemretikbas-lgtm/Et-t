'use strict';
// Yalnızca kullanıcının kurumca yetkilendirilmiş WGS84 GeoJSON katmanını işler.
// Harici sorgu veya veri aktarımı yapmaz.
const PARSEL = (() => {
  const norm = x => String(x ?? '').toLocaleLowerCase('tr-TR').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ı/g, 'i').replace(/[^a-z0-9]/g, '');
  const al = (p, keys) => {
    const m = Object.fromEntries(Object.entries(p || {}).map(([k,v]) => [norm(k),v]));
    for (const k of keys) if (m[k] !== undefined && m[k] !== null && String(m[k]).trim() !== '') return String(m[k]).trim();
    return '';
  };
  const adaKeys=['ada','adano','adanumara','adanumarasi','block','blockno'], parselKeys=['parsel','parselno','parselnumara','parselnumarasi','parcel','parcelno'];
  const nokta = p => Array.isArray(p) && p.length >= 2 && Number.isFinite(p[0]) && Number.isFinite(p[1]) && Math.abs(p[0])<=180 && Math.abs(p[1])<=90;
  function halka(r) {
    if (!Array.isArray(r) || r.length<4 || !r.every(nokta) || r[0][0]!==r.at(-1)[0] || r[0][1]!==r.at(-1)[1]) throw Error('Geçersiz çokgen halkası');
    return r.map(p=>[p[0],p[1]]);
  }
  function poligon(p) {
    if (!Array.isArray(p) || !p.length) throw Error('Geçersiz çokgen');
    return p.map(halka);
  }
  function hazirla(obj) {
    if (obj?.type!=='FeatureCollection' || !Array.isArray(obj.features)) throw Error('GeoJSON FeatureCollection gerekli.');
    if (obj.crs && !/4326|crs84/i.test(JSON.stringify(obj.crs))) throw Error('Katmanı WGS84 (EPSG:4326) olarak dışa aktarın.');
    const sonuc=[];
    for (const f of obj.features) {
      const g=f?.geometry, p=f?.properties, ada=al(p,adaKeys), parsel=al(p,parselKeys);
      if (!ada || !parsel || !g || !['Polygon','MultiPolygon'].includes(g.type)) continue;
      const pp=g.type==='Polygon'?[poligon(g.coordinates)]:g.coordinates.map(poligon);
      if (!pp.length) continue;
      let b=[Infinity,Infinity,-Infinity,-Infinity];
      for (const pol of pp) for (const [x,y] of pol[0]) {
        if (x<26 || x>45 || y<35 || y>43) throw Error('Koordinatlar Türkiye/WGS84 aralığında değil.');
        b=[Math.min(b[0],x),Math.min(b[1],y),Math.max(b[2],x),Math.max(b[3],y)];
      }
      sonuc.push({ada,parsel,ilce:al(p,['ilce','ilceadi','district']),mahalle:al(p,['mahalle','mahalleadi','koy','koyadi','neighborhood']), pp,b});
    }
    if (!sonuc.length) throw Error('Ada/parsel alanı bulunan geçerli Polygon veya MultiPolygon yok.');
    return sonuc;
  }
  function ringTest(lon,lat,r,mx,my) {
    let inside=false, distance=Infinity;
    for(let i=1;i<r.length;i++){
      const [x0,y0]=r[i-1],[x1,y1]=r[i];
      if((y0>lat)!==(y1>lat) && lon<(x1-x0)*(lat-y0)/(y1-y0)+x0) inside=!inside;
      const ax=(x0-lon)*mx, ay=(y0-lat)*my, dx=(x1-x0)*mx,dy=(y1-y0)*my;
      const t=Math.max(0,Math.min(1,-(ax*dx+ay*dy)/(dx*dx+dy*dy||1)));
      distance=Math.min(distance,Math.hypot(ax+t*dx,ay+t*dy));
    }
    return {inside,distance};
  }
  function sorgu(veri, lon,lat,accuracy=0) {
    const mx=111320*Math.cos(lat*Math.PI/180),my=110540,tolerans=Math.max(2,Number(accuracy)||0),aday=[];
    for (const f of veri || []) {
      if(lon<f.b[0]-tolerans/mx||lon>f.b[2]+tolerans/mx||lat<f.b[1]-tolerans/my||lat>f.b[3]+tolerans/my) continue;
      let ic=false,sinir=Infinity;
      for(const pol of f.pp){
        const tt=pol.map(r=>ringTest(lon,lat,r,mx,my));
        ic ||= tt[0].inside && !tt.slice(1).some(t=>t.inside);
        sinir=Math.min(sinir,...tt.map(t=>t.distance));
      }
      if(ic||sinir<=tolerans) aday.push({ada:f.ada,parsel:f.parsel,ilce:f.ilce,mahalle:f.mahalle,icinde:ic,mesafe:Math.round(sinir)});
    }
    const tek=[];
    for(const a of aday) { const k=[a.ilce,a.mahalle,a.ada,a.parsel].join('|'); const eski=tek.find(t=>t.k===k); if(!eski) tek.push({k,...a}); else {eski.icinde ||= a.icinde; eski.mesafe=Math.min(eski.mesafe,a.mesafe);} }
    return tek.map(({k,...a})=>a).sort((a,b)=>Number(b.icinde)-Number(a.icinde)||a.mesafe-b.mesafe);
  }
  return {hazirla,sorgu};
})();
