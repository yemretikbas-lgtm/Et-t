'use strict';
// Yerel, internetsiz OpenXML Word ve KML üretimi; kişisel veri sunucuya gönderilmez.
const RAPOR = (() => {
  const te=new TextEncoder(), xe=s=>String(s??'').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g,'').replace(/[<>&"']/g,c=>({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;',"'":'&apos;'}[c]));
  const crcTable=Array.from({length:256},(_,i)=>{for(let j=0;j<8;j++)i=i&1?(i>>>1)^0xedb88320:i>>>1;return i>>>0;});
  const crc=b=>{let c=0xffffffff;for(const x of b)c=(c>>>8)^crcTable[(c^x)&255];return (c^0xffffffff)>>>0;};
  function zip(files){
    const local=[],central=[];let off=0,cdSize=0;
    for(const [name,value] of Object.entries(files)){
      const n=te.encode(name),v=typeof value==='string'?te.encode(value):value, sum=crc(v);
      const l=new Uint8Array(30+n.length),ld=new DataView(l.buffer),c=new Uint8Array(46+n.length),d=new DataView(c.buffer);
      ld.setUint32(0,0x04034b50,true);ld.setUint16(4,20,true);ld.setUint16(6,0x800,true);ld.setUint32(14,sum,true);ld.setUint32(18,v.length,true);ld.setUint32(22,v.length,true);ld.setUint16(26,n.length,true);l.set(n,30);
      d.setUint32(0,0x02014b50,true);d.setUint16(4,20,true);d.setUint16(6,20,true);d.setUint16(8,0x800,true);d.setUint32(16,sum,true);d.setUint32(20,v.length,true);d.setUint32(24,v.length,true);d.setUint16(28,n.length,true);d.setUint32(42,off,true);c.set(n,46);
      local.push(l,v);central.push(c);off+=l.length+v.length;cdSize+=c.length;
    }
    const e=new Uint8Array(22),d=new DataView(e.buffer);d.setUint32(0,0x06054b50,true);d.setUint16(8,central.length,true);d.setUint16(10,central.length,true);d.setUint32(12,cdSize,true);d.setUint32(16,off,true);return new Blob([...local,...central,e],{type:'application/vnd.openxmlformats-officedocument.wordprocessingml.document'});
  }
  const utc=()=>new Date().toISOString(), trdate=s=>s? (/^\d{4}-\d\d-\d\d$/.test(s)?s.split('-').reverse().join('.'):new Date(s).toLocaleString('tr-TR')):'Belirtilmemiş';
  const katAdi=n=>n<0?'Bodrum':n===0?'Zemin':n+'. kat', val=x=>String(x??'').trim()||'Belirtilmemiş';
  function polygonGecerli(p){
    if(!Array.isArray(p)||p.length<3||p.length>500||p.some(x=>!Array.isArray(x)||x.length!==2||!x.every(Number.isFinite)||Math.abs(x[0])>180||Math.abs(x[1])>90))return false;
    if(new Set(p.map(x=>x.join(','))).size!==p.length)return false;
    const cross=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
    const on=(a,b,c)=>Math.abs(cross(a,b,c))<1e-14&&c[0]>=Math.min(a[0],b[0])-1e-12&&c[0]<=Math.max(a[0],b[0])+1e-12&&c[1]>=Math.min(a[1],b[1])-1e-12&&c[1]<=Math.max(a[1],b[1])+1e-12;
    for(let i=0;i<p.length;i++)for(let j=i+1;j<p.length;j++){
      if(j===i+1||(i===0&&j===p.length-1))continue;
      const a=p[i],b=p[(i+1)%p.length],c=p[j],d=p[(j+1)%p.length],ab1=cross(a,b,c),ab2=cross(a,b,d),cd1=cross(c,d,a),cd2=cross(c,d,b);
      if((ab1*ab2<0&&cd1*cd2<0)||on(a,b,c)||on(a,b,d)||on(c,d,a)||on(c,d,b))return false;
    }
    return alan(p)>0.1;
  }
  function alan(p){
    if(!p?.length)return 0;
    const lon=p[0][0],lat=p[0][1],mx=111320*Math.cos(lat*Math.PI/180),my=110540;
    let a=0;for(let i=0;i<p.length;i++){const q=p[i],r=p[(i+1)%p.length];a+=(q[0]-lon)*mx*(r[1]-lat)*my-(r[0]-lon)*mx*(q[1]-lat)*my;}return Math.abs(a)/2;
  }
  function kml(k){
    const p=k.alanSiniri||[], nokta=k.konum, coords=p.length>=3?[...p,p[0]].map(x=>x.map(v=>v.toFixed(7)).join(',')+',0').join(' '):'';
    return '<?xml version="1.0" encoding="UTF-8"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>Etüt - saha geometrisi</name><Style id="a"><LineStyle><color>ff0000ff</color><width>3</width></LineStyle><PolyStyle><color>440000ff</color></PolyStyle></Style>'+
    (nokta?'<Placemark><name>Etüt konumu</name><Point><coordinates>'+nokta.boylam.toFixed(7)+','+nokta.enlem.toFixed(7)+',0</coordinates></Point></Placemark>':'')+
    (polygonGecerli(p)?'<Placemark><name>Sahada çizilen afet sınırı (yaklaşık)</name><styleUrl>#a</styleUrl><Polygon><outerBoundaryIs><LinearRing><coordinates>'+coords+'</coordinates></LinearRing></outerBoundaryIs></Polygon></Placemark>':'')+'</Document></kml>';
  }
  // No satellite illustration is fabricated. This is only the geographic sketch of the user-drawn geometry.
  async function kroki(k){
    const p=k.alanSiniri||[],gps=k.konum?[k.konum.boylam,k.konum.enlem]:null;
    if(!p.length&&!gps)return null;
    const pts=[...p,...(gps?[gps]:[])], lon=pts[0][0],lat=pts[0][1],mx=111320*Math.cos(lat*Math.PI/180),my=110540,xy=q=>[(q[0]-lon)*mx,(q[1]-lat)*my];
    const pp=pts.map(xy),xs=pp.map(q=>q[0]),ys=pp.map(q=>q[1]),minX=Math.min(...xs),maxX=Math.max(...xs),minY=Math.min(...ys),maxY=Math.max(...ys);
    const c=document.createElement('canvas');c.width=960;c.height=650;
    const g=c.getContext('2d');g.fillStyle='#fff';g.fillRect(0,0,c.width,c.height);g.strokeStyle='#8b9c94';g.strokeRect(12,12,936,626);
    const z=Math.min(760/Math.max(30,maxX-minX),410/Math.max(30,maxY-minY)),cx=(minX+maxX)/2,cy=(minY+maxY)/2,px=q=>[480+(q[0]-cx)*z,310-(q[1]-cy)*z];
    if(p.length){g.beginPath();p.map(xy).map(px).forEach((q,i)=>i?g.lineTo(...q):g.moveTo(...q));if(p.length>=3)g.closePath();g.fillStyle='#ffe0dc';if(p.length>=3)g.fill();g.lineWidth=4;g.strokeStyle='#b52424';g.stroke();}
    if(gps){const [x,y]=px(xy(gps));g.beginPath();g.arc(x,y,8,0,2*Math.PI);g.fillStyle='#1474bb';g.fill();}
    g.fillStyle='#111';g.font='bold 22px Arial';g.fillText('SAHA KONUM KROKİSİ (UYDU GÖRÜNTÜSÜ DEĞİLDİR)',25,42);
    g.font='20px Arial';g.fillText('K',895,85);g.beginPath();g.moveTo(905,95);g.lineTo(895,126);g.lineTo(915,126);g.closePath();g.fill();
    const bar=Math.pow(10,Math.floor(Math.log10(140/z)));g.strokeStyle='#111';g.lineWidth=4;g.beginPath();g.moveTo(35,560);g.lineTo(35+bar*z,560);g.stroke();g.fillText('≈ '+bar+' m',35,590);
    g.fillStyle='#111';g.font='18px Arial';g.fillText('Mavi: etüt konumu     Kırmızı: sahada çizilen yaklaşık sınır',25,620);
    return new Promise(ok=>c.toBlob(ok,'image/png'));
  }
  const p=(s='',style='Normal',extra='')=>'<w:p><w:pPr><w:pStyle w:val="'+style+'"/>'+extra+'</w:pPr>'+String(s).split('\n').map((v,i)=>(i?'<w:r><w:br/></w:r>':'')+'<w:r><w:t xml:space="preserve">'+xe(v)+'</w:t></w:r>').join('')+'</w:p>';
  const pageBreak='<w:p><w:r><w:br w:type="page"/></w:r></w:p>';
  function table(rows,widths){
    const border=['top','left','bottom','right','insideH','insideV'].map(x=>'<w:'+x+' w:val="single" w:sz="4" w:color="BBBBBB"/>').join('');
    return '<w:tbl><w:tblPr><w:tblW w:w="9638" w:type="dxa"/><w:tblBorders>'+border+'</w:tblBorders><w:tblLayout w:type="fixed"/><w:tblCellMar><w:top w:w="90" w:type="dxa"/><w:left w:w="90" w:type="dxa"/><w:bottom w:w="90" w:type="dxa"/><w:right w:w="90" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>'+widths.map(x=>'<w:gridCol w:w="'+x+'"/>').join('')+'</w:tblGrid>'+
      rows.map((r,i)=>'<w:tr><w:trPr><w:cantSplit/>'+(i===0?'<w:tblHeader/>':'')+'</w:trPr>'+r.map((v,j)=>'<w:tc><w:tcPr><w:tcW w:type="dxa" w:w="'+widths[j]+'"/>'+(i===0?'<w:shd w:val="clear" w:color="auto" w:fill="E9E9E9"/>':'')+'</w:tcPr>'+p(v,i===0?'TableHead':'TableBody')+'</w:tc>').join('')+'</w:tr>').join('')+'</w:tbl>';
  }
  async function dimensions(blob){
    if(typeof createImageBitmap==='function'){try{const i=await createImageBitmap(blob);let d=[i.width,i.height];i.close();return d;}catch{}}
    try{
      const a=new Uint8Array(await blob.arrayBuffer()),d=new DataView(a.buffer);
      if(blob.type==='image/png'&&a.length>24){const w=d.getUint32(16),h=d.getUint32(20);if(w&&h)return [w,h];}
      if(blob.type==='image/jpeg'){for(let i=2;i+8<a.length;){if(a[i]!==255){i++;continue;}const m=a[i+1];if(m===216||m===217){i+=2;continue;}const len=d.getUint16(i+2);if([192,193,194,195,197,198,199,201,202,203,205,206,207].includes(m)){const h=d.getUint16(i+5),w=d.getUint16(i+7);if(w&&h)return [w,h];}if(len<2)break;i+=2+len;}}
    }catch{}
    return [4,3];
  }
  // Eski iki kutunun içeriğini kayıpsız tek not alanına taşı.
  function notMetni(k){
    const a=typeof k?.not==='string'?k.not:'', b=typeof k?.teknik==='string'?k.teknik:'';
    if(!b) return a;
    if(!a) return b;
    if(a===b) return a;
    return a+'\n\n'+b;
  }
  async function word(k,opt={}){
    const files={},imgrels=[],doc=[],bina=k.binalar||[],roles=opt.roles||{};
    let imgId=0;
    async function image(blob,caption,enY=4100000){
      if(!blob||!['image/jpeg','image/png'].includes(blob.type))return;
      const ext=blob.type==='image/png'?'png':'jpg',id=++imgId,path='word/media/image'+id+'.'+ext;
      files[path]=new Uint8Array(await blob.arrayBuffer());imgrels.push('<Relationship Id="rIdImg'+id+'" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/image'+id+'.'+ext+'"/>');
      const [w,h]=await dimensions(blob);const scale=Math.min(5400000/w,enY/h),cx=Math.max(1,Math.round(w*scale)),cy=Math.max(1,Math.round(h*scale));
      doc.push('<w:p><w:pPr><w:keepNext/><w:jc w:val="center"/></w:pPr><w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="'+cx+'" cy="'+cy+'"/><wp:docPr id="'+id+'" name="Görsel '+id+'"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="'+id+'" name="'+xe(caption)+'"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rIdImg'+id+'"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="'+cx+'" cy="'+cy+'"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>',p(caption,'Caption'));
    }
    const rows=[['Bina','Yapı türü','Kat','Konut','Oturan kişi / kişiler']],kisiler=bina.flatMap(b=>(b.katlar||[]).flatMap(x=>x.kisiler||[])),konut=bina.reduce((n,b)=>n+(b.katlar||[]).reduce((a,x)=>a+(+x.konut||0),0),0);
    doc.push(p('AFET ETÜDÜ SAHA İNCELEME RAPORU','Title'),p('RAPOR TASLAĞI — Kontrol ve imza öncesi','Subtitle'),p('1. İnceleme bilgileri','Heading1'));
    const loc=k.konum?`${k.konum.enlem.toFixed(6)}, ${k.konum.boylam.toFixed(6)} (WGS84; ${k.konum.elle?(k.konum.kaynak==='elle'?'elle girildi':'haritadan seçildi'):'GPS ±'+Math.round(k.konum.dogruluk||0)+' m'})`:'Alınmamış';
    doc.push(table([['Bilgi','Kayıt'],['İl / ilçe','Rize / '+val(k.ilce)],['Köy / mahalle',val(k.koy)],['Afet türü',val(k.afet)],['Dilekçe tarihi',trdate(k.dilekceTarihi)],...(k.afetTarihi?[['Afet tarihi',trdate(k.afetTarihi)]]:[]),['Etüt tarihi',trdate(k.etutTarihi)],['Koordinat',loc],...(k.parsel?[['Ada / parsel',`${k.parsel.ada} / ${k.parsel.parsel}${k.parsel.belirsiz?' (doğrulama gerekli)':''}\nKaynak: ${val(k.parsel.kaynak)}`]]:[]),['AMB kaydı',k.amb? (k.amb.icinde?'İçinde':'Dışında')+(k.amb.no?.length?' — '+k.amb.no.join(', '):'')+'\nKatman: '+val(k.ambKaynak?.surum):'Sorgulanmamış']],[2300,7338]));
    doc.push(p('2. Saha tespiti','Heading1'),p(`${trdate(k.etutTarihi)} tarihinde ${val(k.ilce)} ilçesine bağlı ${val(k.koy)} mevkiinde ${val(k.afet).toLocaleLowerCase('tr-TR')} başlığı altında saha kaydı oluşturulmuştur. Kayıtta ${bina.length} bina, ${konut} konut ve ${kisiler.length} kişi bilgisi bulunmaktadır.`));
    const yonler=bina.map((b,i)=>{const y=b.olayYon ?? (k.olay?.yok?'Olay yok':k.olay?.binalar?.includes(i)?k.olay.yon:'');return [i+1+'. bina',y||'Belirtilmemiş',SAHA.bakis(b.bakisYon)===null?'Belirtilmemiş':Math.round(b.bakisYon)%360+'° ('+(b.bakisKaynak||'Kayıtlı')+')',SAHA.valid(b.haritaKonum)?b.haritaKonum.enlem.toFixed(6)+', '+b.haritaKonum.boylam.toFixed(6)+' (haritadan)':SAHA.valid(b.cekim)?b.cekim.enlem.toFixed(6)+', '+b.cekim.boylam.toFixed(6)+' (bina önünde GPS)':'Belirtilmemiş'];});
    doc.push(p('Binalara göre afet konumu:'),table([['Bina','Afet yeri','Ekibin baktığı yön','Bina noktası (WGS84)'],...yonler],[1200,2300,2300,3838]));
    doc.push(p('3. Bina, kat ve oturanlar','Heading1'));
    bina.forEach((b,i)=>(b.katlar||[]).forEach(x=>rows.push([String(i+1),val(b.yapi),katAdi(x.no),String(x.konut??''),(x.kisiler||[]).map(t=>val(t.ad)+(opt.tc&&t.tc?' (T.C.: '+t.tc+')':'')).join('\n')||'Kişi kaydı yok'])));
    doc.push(table(rows,[900,1700,1550,1100,4388]),p('4. Saha notları ve teknik değerlendirme','Heading1'),p(notMetni(k)||'Saha notu ve değerlendirme girilmemiş.'),...(k.ekNot?.trim()?[p('Ek notlar','Heading2'),p(k.ekNot.trim())]:[]),p('Not: Bu metin girilen saha kayıtlarından oluşturulan düzenlenebilir taslaktır. Kaydedilmemiş ölçüm, hasar derecesi, stabilite sonucu veya idari karar varsayılmamıştır.'));
    if(k.alanSiniri?.length||k.haritaGorsel||opt.uydu){
      doc.push(p('5. Konum ve afet alanı','Heading1'));
      if(polygonGecerli(k.alanSiniri))doc.push(p('Ekip tarafından işaretlenen yaklaşık sınır: '+k.alanSiniri.length+' köşe, yaklaşık '+Math.round(alan(k.alanSiniri))+' m². Ölçülmüş kesin afet sınırı yerine geçmez.'));
      if(opt.sketch)await image(opt.sketch,'Kaydedilen konum ve önceki kayıtta çizilen yaklaşık sınır krokisi.');
      if(opt.uydu)await image(opt.uydu.blob,'Olay yeri uydu görüntüsü. Kaynak: '+val(opt.uydu.kaynak)+'; erişim: '+trdate(opt.uydu.zaman.slice(0,10))+'. Mavi: ekibin durduğu yer ve baktığı yön. Yeşil: bina. Kırmızı: bildirilen afet tarafı (yaklaşık, ölçülmüş sınır değildir).');
      if(k.haritaGorsel?.blob)await image(opt.harita||k.haritaGorsel.blob,'Olay yeri görüntüsü. Kaynak: '+val(k.haritaGorsel.kaynak)+'; tarih: '+val(k.haritaGorsel.tarih)+'.'+(opt.harita?' Kırmızı çizim ekibin yaklaşık işaretlemesidir, ölçülmüş sınır değildir.':''));
    }
    if(k.fotolar?.length){doc.push(p('6. Saha fotoğrafları','Heading1'));for(let i=0;i<k.fotolar.length;i++){let f=k.fotolar[i];await image(f.blob,`Fotoğraf ${i+1} — ${trdate(f.zaman)}`);}}
    doc.push(pageBreak,p('Etüt ekibi ve imzalar','Heading1'),p('Aşağıdaki imza alanları etüde katılan ve programda seçilen ekip üyeleri için açılmıştır.'));
    if(k.ekip?.length){const rs=[['Adı soyadı / unvanı','İmza']];k.ekip.forEach(n=>rs.push([n+'\n'+(roles[n]||'Unvan belirtilmemiş')+'\nTarih: ____ / ____ / ______','\n\n\n']));doc.push(table(rs,[5800,3838]));}
    else doc.push(p('Ekip kaydı girilmemiştir. İmza öncesi tamamlayınız.\n\nAdı soyadı: _______________________    İmza: _______________________'));
    // Dilekçe rapora ek olarak, okunduğu haliyle girer. Okunamayan yer açıkça yazılır ki eksik bilgi tahminle doldurulmasın.
    if(opt.dilekce?.length){
      doc.push(pageBreak,p('EK: Dilekçe metni','Heading1'),p('Dilekçe tarihi: '+trdate(k.dilekceTarihi)+'. Sayfa sayısı: '+opt.dilekce.length+'. Bu bölüm başvuru sahibinin dilekçesidir, ekibin tespiti değildir.'+(opt.tc?'':' Metindeki T.C. kimlik ve telefon numaraları gizlenmiştir.')));
      opt.dilekce.forEach((s,i)=>doc.push(p((i+1)+'. sayfa','Heading2'),p(s.metin?(s.kontrol?'Metin ekip tarafından dilekçe sayfasıyla karşılaştırılmıştır.':'Metin telefonda otomatik okunmuştur, kontrol edilmemiştir; okuma hatası içerebilir.'):s.blob?'Bu sayfanın metni otomatik okunamadı. Aşağıdaki sayfa görüntüsü esas alınmalıdır.':'Bu sayfanın metni okunamadı. İçeriği tahmin edilmemeli, dilekçenin aslına bakılmalıdır.','Caption'),...(s.metin?[p(s.metin)]:[])));
      for(let i=0;i<opt.dilekce.length;i++)await image(opt.dilekce[i].blob,'Dilekçe, '+(i+1)+'. sayfa görüntüsü',8000000);
    }
    const ns='xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"';
    files['word/document.xml']='<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document '+ns+'><w:body>'+doc.join('')+p()+'<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="500" w:footer="500" w:gutter="0"/></w:sectPr></w:body></w:document>';
    function style(id,name,sz,bold=false,center=false,keep=false){return '<w:style w:type="paragraph"'+(id==='Normal'?' w:default="1"':'')+' w:styleId="'+id+'"><w:name w:val="'+name+'"/>'+(id==='Normal'?'':'<w:basedOn w:val="Normal"/>')+'<w:qFormat/><w:pPr>'+(keep?'<w:keepNext/>':'')+'<w:spacing w:before="'+(keep?160:0)+'" w:after="100" w:line="260" w:lineRule="auto"/>'+(center?'<w:jc w:val="center"/>':'')+'</w:pPr><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:eastAsia="Times New Roman" w:cs="Times New Roman"/>'+(bold?'<w:b/>':'')+'<w:sz w:val="'+sz+'"/><w:szCs w:val="'+sz+'"/></w:rPr></w:style>';}
    files['word/styles.xml']='<?xml version="1.0" encoding="UTF-8"?><w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'+style('Normal','Normal',24)+style('Title','Title',32,true,true,true)+style('Subtitle','Subtitle',22,false,true,true)+style('Heading1','heading 1',28,true,false,true)+style('Heading2','heading 2',24,true,false,true)+style('TableHead','Table Header',22,true)+style('TableBody','Table Body',22)+style('Caption','Caption',20,false,true)+'</w:styles>';
    files['word/_rels/document.xml.rels']='<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>'+imgrels.join('')+'</Relationships>';
    files['_rels/.rels']='<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>';
    files['[Content_Types].xml']='<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="jpg" ContentType="image/jpeg"/><Default Extension="png" ContentType="image/png"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>';
    return zip(files);
  }
  return {word,kml,alan,polygonGecerli,kroki,notMetni};
})();
