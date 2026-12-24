'use strict';
// Kuzey yukarı. Kırmızı sembol ölçülmüş sınır veya hareket vektörü değil.
const SAHA = (() => {
 const S=20037508.342789244,W=640,H=400;
 const YONLER=['Kuzey','Kuzeydoğu','Doğu','Güneydoğu','Güney','Güneybatı','Batı','Kuzeybatı'];
 const valid=q=>q&&Number.isFinite(q.enlem)&&Math.abs(q.enlem)<=85.05112878&&Number.isFinite(q.boylam)&&Math.abs(q.boylam)<=180;
 const nokta=q=>valid(q)?{enlem:q.enlem,boylam:q.boylam}:null;
 const bakis=v=>typeof v==='number'&&Number.isFinite(v)?((v%360)+360)%360:null;
 const azimut=(y,on)=>{
   const a=bakis(on);const offsets={'Önünde':0,'Arkasında':180,'Sağında':90,'Solunda':-90};
   return a===null||!Object.prototype.hasOwnProperty.call(offsets,y)?null:(a+offsets[y]+360)%360;
 };
 const binalar=k=>(k?.binalar||[]).map((b,i)=>{
   const kesin=nokta(b.haritaKonum);
   const q=kesin||(k.binalar.length===1?nokta(k.konum):null);
   return {i:i+1,q,kesin:!!kesin,yon:b.olayYon||'',bakis:bakis(b.bakisYon),a:azimut(b.olayYon,b.bakisYon)};
 });
 const merc=q=>[S*q.boylam/180,S*Math.log(Math.tan(Math.PI/4+q.enlem*Math.PI/360))/Math.PI];
 function cerceve(k){
   const bs=binalar(k), pts=bs.filter(b=>b.q).map(b=>merc(b.q));
   if(!pts.length&&valid(k?.konum))pts.push(merc(k.konum));
   if(!pts.length)return null;
   const xs=pts.map(p=>p[0]),ys=pts.map(p=>p[1]);
   const x=(Math.min(...xs)+Math.max(...xs))/2,y=(Math.min(...ys)+Math.max(...ys))/2;
   const scale=Math.max(2*S/(256*2**18),(Math.max(...xs)-Math.min(...xs))/(W-140),(Math.max(...ys)-Math.min(...ys))/(H-140));
   // MapTiler static uses 512-pixel tile pyramid. Same Mercator bbox as WMS.
   const z=Math.min(17,Math.log2(2*S/(512*scale))), mpp=2*S/(512*2**z);
   const lon=x/S*180,lat=(2*Math.atan(Math.exp(y*Math.PI/S))-Math.PI/2)*180/Math.PI;
   return {lon,lat,z,bbox:[x-W*mpp/2,y-H*mpp/2,x+W*mpp/2,y+H*mpp/2],bs,mpp};
 }
 function xy(q,f){const [x,y]=merc(q);return [(x-f.bbox[0])/f.mpp,(f.bbox[3]-y)/f.mpp];}
 function wmsUrl(a,f){
   const u=new URL(a.url);if(u.protocol!=='https:'||u.username||u.password)throw Error('Yetkili HTTPS WMS gerekli');
   for(const k of [...u.searchParams.keys()])if(['service','version','request','srs','crs','bbox','width','height','format','layers','styles','transparent'].includes(k.toLowerCase()))u.searchParams.delete(k);
   for(const [k,v] of Object.entries({SERVICE:'WMS',VERSION:'1.1.1',REQUEST:'GetMap',SRS:'EPSG:3857',BBOX:f.bbox.join(','),WIDTH:W,HEIGHT:H,FORMAT:'image/png',LAYERS:a.layer,STYLES:'',TRANSPARENT:'FALSE'}))u.searchParams.set(k,v);
   return u.toString();
 }
 function url(a,f){
   if(a?.provider==='wms')return wmsUrl(a,f);
   if(a?.provider==='maptiler')return 'https://api.maptiler.com/maps/hybrid-v4/static/'+f.lon+','+f.lat+','+f.z+'/'+W+'x'+H+'.png?key='+encodeURIComponent(a.key);
   return '';
 }
 // Only coordinate and map key go to imagery providers. Labels and hazard symbols generated locally.
 function tilePlan(a,f){
   if(a?.provider!=='maptiler')return [];
   const z=Math.max(0,Math.min(19,Math.floor(f.z+1+1e-9))),n=2**z,tile=2*S/n;
   const [west,south,east,north]=f.bbox, result=[];
   for(let y=Math.floor((S-north)/tile);y<Math.ceil((S-south)/tile);y++)for(let x=Math.floor((west+S)/tile);x<Math.ceil((east+S)/tile);x++){
     if(y<0||y>=n)continue;
     const xx=((x%n)+n)%n;
     result.push({src:'https://api.maptiler.com/maps/hybrid-v4/256/'+z+'/'+xx+'/'+y+'.png?key='+encodeURIComponent(a.key),
       left:(-S+x*tile-west)/(east-west)*100,top:(north-(S-y*tile))/(north-south)*100,width:tile/(east-west)*100,height:tile/(north-south)*100});
   }
   return result;
 }
 function symbols(bs,project){
   let svg='';
   for(const b of bs){if(!b.q)continue;const [x,y]=project(b.q);if(!Number.isFinite(x)||!Number.isFinite(y))continue;
     svg+='<g transform="translate('+x.toFixed(2)+' '+y.toFixed(2)+')">';
     if(b.a!==null&&b.kesin){
       svg+='<g transform="rotate('+b.a+')"><path d="M-17 -24 Q0 -52 17 -24 L10 -17 0 -24 -10 -17Z" fill="#e22b29" fill-opacity=".75" stroke="#fff" stroke-width="2" stroke-dasharray="4 3"/><path d="M0 -15V-37" stroke="#fff" stroke-width="2" stroke-dasharray="3 3"/></g>';
     }
     svg+='<rect x="-10" y="-10" width="20" height="20" rx="3" fill="'+(b.kesin?'#136c52':'#797979')+'" stroke="#fff" stroke-width="2" '+(!b.kesin?'stroke-dasharray="3 2"':'')+'/><text y="4" text-anchor="middle" font-size="11" font-weight="bold" fill="#fff">'+b.i+'</text></g>';
   }return svg;
 }
 function svg(f){return symbols(f.bs,q=>xy(q,f));}
 function googleUrl(q){return valid(q)?'https://www.google.com/maps/@?api=1&map_action=map&center='+encodeURIComponent(q.enlem+','+q.boylam)+'&zoom=18&basemap=satellite':'';}
 async function raporGorsel(k,a){
   if(a?.provider!=='wms'||a.exportAllowed!==true)return null;
   const f=cerceve(k);if(!f)return null;
   const im=new Image();im.crossOrigin='anonymous';
   await new Promise((ok,no)=>{const t=setTimeout(()=>{im.src='';no(Error('WMS zaman aşımı'));},12000);im.onload=()=>{clearTimeout(t);ok()};im.onerror=()=>{clearTimeout(t);no(Error('WMS görüntüsü alınamadı (CORS/erişim)'))};im.src=url(a,f)});
   const blob=await cizim(f,im,a.credit);
   return {blob,kaynak:a.credit,zaman:new Date().toISOString()};
 }
 async function cizim(f,im,credit){
   const c=document.createElement('canvas');c.width=W;c.height=H+62;const g=c.getContext('2d');
   if(im)g.drawImage(im,0,0,W,H);else{g.fillStyle='#eef2ef';g.fillRect(0,0,W,H);g.strokeStyle='#aebcb7';g.strokeRect(1,1,W-2,H-2);g.fillStyle='#111';g.font='bold 14px Arial';g.fillText('Koordinat krokisi — uydu görüntüsü değildir',8,20);}
   for(const b of f.bs){if(!b.q)continue;const [x,y]=xy(b.q,f);g.save();g.translate(x,y);
     if(b.a!==null&&b.kesin){g.save();g.rotate(b.a*Math.PI/180);g.fillStyle='#e22b29bf';g.strokeStyle='#fff';g.lineWidth=2;g.setLineDash([4,3]);g.beginPath();g.moveTo(-17,-24);g.quadraticCurveTo(0,-52,17,-24);g.lineTo(10,-17);g.lineTo(0,-24);g.lineTo(-10,-17);g.closePath();g.fill();g.stroke();g.restore();}
     g.fillStyle=b.kesin?'#136c52':'#797979';g.fillRect(-10,-10,20,20);g.strokeStyle='#fff';g.lineWidth=2;g.strokeRect(-10,-10,20,20);g.fillStyle='#fff';g.font='bold 11px Arial';g.textAlign='center';g.fillText(String(b.i),0,4);g.restore();
   }
   g.fillStyle='#fff';g.fillRect(0,H,W,62);g.fillStyle='#111';g.font='12px Arial';g.fillText('Kuzey yukarı • Kırmızı: bildirilen afet tarafı (sembolik, sınır değil)',8,H+15);
   g.fillText('Yeşil: seçilen bina noktası • Gri: yaklaşık etüt konumu',8,H+30);
   g.fillText('Kaynak: '+credit,8,H+46,W-16);
   const blob=await new Promise((ok,no)=>{try{c.toBlob(b=>b?ok(b):no(Error('Görüntü oluşturulamadı')),'image/png')}catch(x){no(x)}});
   return blob;
 }
 async function kroki(k){const f=cerceve(k);return f&&f.bs.some(b=>b.q)?cizim(f,null,'Saha kaydı (WGS84); sembolik işaretler') : null;}
 return {YONLER,valid,nokta,bakis,azimut,binalar,cerceve,xy,url,tilePlan,svg,symbols,googleUrl,raporGorsel,kroki};
})();
