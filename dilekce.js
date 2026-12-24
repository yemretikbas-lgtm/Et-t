'use strict';
// Dilekçeyi telefonda okur (internet hizmetine gönderilmez) ve tarih ile mahalle/köy adını arar.
const DILEKCE = (() => {
  const AY = ['OCAK', 'SUBAT', 'MART', 'NISAN', 'MAYIS', 'HAZIRAN', 'TEMMUZ', 'AGUSTOS', 'EYLUL', 'EKIM', 'KASIM', 'ARALIK'];
  // Türkçe harf farkları okuma hatasında sık karıştığı için karşılaştırma sade harflerle yapılır.
  const sade = s => String(s ?? '').toLocaleUpperCase('tr-TR').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/I|İ|ı/g, 'I');
  const iki = n => String(n).padStart(2, '0');

  async function tuval(kaynak, w, h, enBuyuk) {
    const o = Math.min(1, enBuyuk / Math.max(w, h)), c = document.createElement('canvas');
    c.width = Math.round(w * o); c.height = Math.round(h * o);
    c.getContext('2d').drawImage(kaynak, 0, 0, c.width, c.height);
    return c;
  }
  const jpeg = (c, kalite = .8) => new Promise((ok, no) => c.toBlob(b => b ? ok(b) : no(Error('JPEG')), 'image/jpeg', kalite));

  async function pdfHazirla(dosya) {
    const pdf = await import('./okuma-pdf.js');
    pdf.GlobalWorkerOptions.workerSrc = new URL('./okuma-pdf-isci.js', location.href).href;
    const is = pdf.getDocument({ data: new Uint8Array(await dosya.arrayBuffer()), isEvalSupported: false });
    const d = await is.promise, sayfalar = [];
    let metin = '';
    try {
      for (let n = 1; n <= Math.min(3, d.numPages); n++) {
        const s = await d.getPage(n), ic = await s.getTextContent();
        metin += ic.items.map(x => x.str + (x.hasEOL ? '\n' : ' ')).join('') + '\n';
        const g = s.getViewport({ scale: 1 }), v = s.getViewport({ scale: 2200 / Math.max(g.width, g.height) });
        const c = document.createElement('canvas');
        c.width = Math.round(v.width); c.height = Math.round(v.height);
        await s.render({ canvas: c, canvasContext: c.getContext('2d'), viewport: v }).promise;
        sayfalar.push(c);
      }
    } finally { await is.destroy(); }
    return { metin, sayfalar };
  }
  // Saklanacak dosya ile okunacak sayfaları hazırlar.
  async function hazirla(dosya) {
    if (dosya.type === 'application/pdf' || /\.pdf$/i.test(dosya.name)) {
      const blob = new Blob([dosya], { type: 'application/pdf' });
      try {
        const p = await pdfHazirla(dosya);
        return { blob, onizleme: await jpeg(await tuval(p.sayfalar[0], p.sayfalar[0].width, p.sayfalar[0].height, 1400)), ...p };
      } catch (x) { console.error(x); return { blob, onizleme: null, metin: '', sayfalar: [] }; }
    }
    const im = await createImageBitmap(dosya, { imageOrientation: 'from-image' });
    const c = await tuval(im, im.width, im.height, 2400); im.close();
    const k = await jpeg(await tuval(c, c.width, c.height, 1800));
    return { blob: k, onizleme: k, metin: '', sayfalar: [c] };
  }

  const betik = src => new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => no(Error('Okuma dosyası yüklenemedi')); document.head.append(s); });
  async function oku(hazir, ilerleme) {
    // Yazısı seçilebilen PDF'te görüntü okumaya gerek yok.
    if (hazir.metin.replace(/\s/g, '').length > 60) return hazir.metin;
    if (!hazir.sayfalar.length) throw Error('Sayfa açılamadı');
    if (!window.Tesseract) await betik('./okuma-tesseract.js');
    const yol = d => new URL(d, location.href).href;
    const w = await Tesseract.createWorker('tur', 1, {
      workerPath: yol('./okuma-isci.js'), corePath: yol('./okuma-cekirdek.js'), langPath: yol('.').replace(/\/$/, ''),
      workerBlobURL: false, cacheMethod: 'none',
      logger: m => { if (m.status === 'recognizing text') ilerleme?.(Math.round(m.progress * 100)); }
    });
    try {
      let t = '';
      for (const c of hazir.sayfalar) t += (await w.recognize(c)).data.text + '\n';
      return t;
    } finally { await w.terminate(); }
  }

  function tarihler(metin, bugun = new Date()) {
    const s = sade(metin), bulunan = new Map();
    const son = `${bugun.getFullYear()}-${iki(bugun.getMonth() + 1)}-${iki(bugun.getDate())}`, ilk = `${bugun.getFullYear() - 3}-01-01`;
    const ekle = (g, a, y, bas, bit) => {
      g = +g; a = +a; y = +y; if (y < 100) y += 2000;
      const d = new Date(y, a - 1, g);
      if (d.getMonth() !== a - 1 || d.getDate() !== g) return;
      const t = `${y}-${iki(a)}-${iki(g)}`;
      // Doğum tarihi ve gelecekteki tarihler dilekçe tarihi olamaz.
      if (t < ilk || t > son) return;
      const once = s.slice(s.lastIndexOf('\n', bas) + 1, bas), sonra = s.slice(bit).split('\n')[0];
      let p = 0;
      if (/TARIH\w*\s*[:;.]?\s*$/.test(once)) p += 3;
      if (!once.trim() && !sonra.trim()) p += 2;
      else if (!sonra.trim()) p += 1;
      // "20.11.2026 tarihinde heyelan oldu" olay tarihidir.
      if (/^\s*['’]?\s*(TARIHINDE|TARIHLI|TARIHINDEN|GUNU|GECESI|DE\b|DA\b|TE\b|TA\b)/.test(sonra)) p -= 3;
      if (/DOGUM/.test(once)) p -= 5;
      if (!bulunan.has(t) || bulunan.get(t) < p) bulunan.set(t, p);
    };
    for (const m of s.matchAll(/(?<!\d)(\d{1,2})\s?[.\/\-]\s?(\d{1,2})\s?[.\/\-]\s?(20\d\d|\d\d)(?!\d)/g)) ekle(m[1], m[2], m[3], m.index, m.index + m[0].length);
    for (const m of s.matchAll(new RegExp(`(?<!\\d)(\\d{1,2})\\s+(${AY.join('|')})\\s+(20\\d\\d)`, 'g'))) ekle(m[1], AY.indexOf(m[2]) + 1, m[3], m.index, m.index + m[0].length);
    return [...bulunan].sort((a, b) => b[1] - a[1] || b[0].localeCompare(a[0])).map(x => x[0]);
  }

  // En çok bir harf farkı kabul edilir.
  function yakin(a, b) {
    if (a === b) return true;
    if (Math.min(a.length, b.length) < 6 || Math.abs(a.length - b.length) > 1) return false;
    let i = 0; while (i < a.length && a[i] === b[i]) i++;
    let j = 0; while (j < Math.min(a.length, b.length) - i && a.at(-1 - j) === b.at(-1 - j)) j++;
    return Math.max(a.length, b.length) - i - j <= 1;
  }
  let yerler = null;
  function yerListesi() {
    return yerler ??= Object.entries(window.KOYLER).flatMap(([ilce, koyler]) => koyler.map(koy => ({
      ilce, koy, mahalle: /MAHALLESİ/.test(koy), belde: sade(koy.match(/\((.+)\)/)?.[1] || ''),
      ad: sade(koy.replace(/\(.*\)/, '').replace(/ (MAHALLESİ|KÖYÜ)\s*$/, '')).replace(/[^A-Z0-9]/g, '')
    })));
  }
  function yer(metin, seciliIlce = '') {
    const k = sade(metin).replace(/[^A-Z0-9]+/g, ' ').trim().split(' '), hepsi = ' ' + k.join(' ') + ' ';
    const ilceVar = i => i !== 'MERKEZ' && hepsi.includes(' ' + sade(i));
    const puan = new Map();
    k.forEach((s, i) => {
      const mah = /^(MAHALLE|MAH$|MH$)/.test(s), koy = /^KOY(U|$)/.test(s);
      if (!mah && !koy) return;
      for (let n = 1; n <= 3 && n <= i; n++) {
        const ad = k.slice(i - n, i).join('');
        for (const y of yerListesi()) if (yakin(ad, y.ad)) puan.set(y, Math.max(puan.get(y) || 0, 4 + (ad === y.ad ? 2 : 0) + n + (y.mahalle === mah ? 1 : 0)));
      }
    });
    // Köy/mahalle sözcüğü okunamadıysa yalnız ilçesi de geçen uzun adlar aranır.
    if (!puan.size) for (const y of yerListesi()) if (y.ad.length >= 5 && k.includes(y.ad) && ilceVar(y.ilce) && y.ad !== sade(y.ilce)) puan.set(y, 1);
    const varsa = [...puan].map(([y, p]) => ({ ...y, p: p + (ilceVar(y.ilce) ? 4 : 0) + (y.belde && hepsi.includes(' ' + y.belde) ? 1 : 0) + (y.ilce === seciliIlce ? .5 : 0) })).sort((a, b) => b.p - a.p);
    // Yarım puanlık fark yalnız son kullanılan ilçedir; tek başına kesinlik saymaz.
    return { adaylar: varsa.slice(0, 4).map(({ ilce, koy }) => ({ ilce, koy })), kesin: varsa.length > 0 && varsa[0].p >= 5 && (varsa.length === 1 || varsa[0].p - varsa[1].p >= 1) };
  }
  return { hazirla, oku, tarihler, yer };
})();
