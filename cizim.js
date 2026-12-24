'use strict';
// Görüntü üzerine olay çizimi. Çizgiler 0-1 arası oranla saklanır; asıl görüntü değişmez.
const CIZIM = (() => {
  const $ = id => document.getElementById(id);
  const gecerli = c => Array.isArray(c) ? c.filter(x => ['alan', 'ok'].includes(x?.tur) && Array.isArray(x.n) && x.n.length >= 2 && x.n.length <= 5000 && x.n.every(p => Array.isArray(p) && p.length === 2 && p.every(v => Number.isFinite(v) && v >= 0 && v <= 1))) : [];
  function ciz(g, w, h, cizimler) {
    const k = Math.max(3, Math.max(w, h) / 220);
    g.lineJoin = g.lineCap = 'round';
    for (const c of cizimler) {
      const p = c.n.map(([x, y]) => [x * w, y * h]);
      const yol = () => {
        g.beginPath();
        if (c.tur === 'alan') { p.forEach((q, i) => i ? g.lineTo(...q) : g.moveTo(...q)); g.closePath(); return; }
        const [a, b] = [p[0], p.at(-1)], t = Math.atan2(b[1] - a[1], b[0] - a[0]), u = k * 5;
        g.moveTo(...a); g.lineTo(...b);
        for (const s of [-.5, .5]) { g.moveTo(...b); g.lineTo(b[0] - u * Math.cos(t + s), b[1] - u * Math.sin(t + s)); }
      };
      yol(); if (c.tur === 'alan') { g.fillStyle = '#e22b2947'; g.fill(); }
      g.strokeStyle = '#fff'; g.lineWidth = k * 1.9; g.stroke();
      yol(); g.strokeStyle = '#d91f1f'; g.lineWidth = k; g.stroke();
    }
  }
  async function birlestir(blob, cizimler) {
    const im = await createImageBitmap(blob), o = Math.min(1, 1800 / Math.max(im.width, im.height)), c = document.createElement('canvas');
    c.width = Math.round(im.width * o); c.height = Math.round(im.height * o);
    const g = c.getContext('2d'); g.drawImage(im, 0, 0, c.width, c.height); im.close();
    ciz(g, c.width, c.height, gecerli(cizimler));
    return new Promise((ok, no) => c.toBlob(b => b ? ok(b) : no(Error('Görüntü')), 'image/jpeg', .88));
  }

  let im = null, liste = [], tur = 'alan', canli = null, bitince = null;
  const tuval = $('cizimTuval');
  function boya() {
    if (!im) return;
    const g = tuval.getContext('2d');
    g.drawImage(im, 0, 0, tuval.width, tuval.height);
    ciz(g, tuval.width, tuval.height, canli ? [...liste, canli] : liste);
    $('cizimGeri').disabled = $('cizimSil').disabled = !liste.length;
    for (const t of ['alan', 'ok']) $('cizim-' + t).setAttribute('aria-pressed', t === tur);
    $('cizimIpucu').textContent = tur === 'alan' ? 'Olay alanının çevresini parmağınla dolaş; bırakınca kapanır.' : 'Akma veya düşme yönünde parmağını sürükle.';
  }
  async function ac(blob, cizimler, f) {
    im?.close(); im = await createImageBitmap(blob); bitince = f; canli = null; tur = 'alan';
    liste = structuredClone(gecerli(cizimler));
    const o = Math.min(1, 1600 / Math.max(im.width, im.height));
    tuval.width = Math.round(im.width * o); tuval.height = Math.round(im.height * o);
    $('cizimDialog').showModal(); boya();
  }
  const nokta = ev => { const r = tuval.getBoundingClientRect(), s = v => Math.min(1, Math.max(0, v)); return [s((ev.clientX - r.left) / r.width), s((ev.clientY - r.top) / r.height)]; };
  tuval.onpointerdown = ev => { if (canli) return; ev.preventDefault(); tuval.setPointerCapture(ev.pointerId); const p = nokta(ev); canli = { tur, n: [p, p], id: ev.pointerId }; };
  tuval.onpointermove = ev => {
    if (canli?.id !== ev.pointerId) return;
    const p = nokta(ev), s = canli.n.at(-1);
    if (tur === 'ok') canli.n[1] = p;
    else if (Math.hypot(p[0] - s[0], p[1] - s[1]) > .004) canli.n.push(p);
    boya();
  };
  tuval.onpointerup = ev => {
    if (canli?.id !== ev.pointerId) return;
    const { tur: t, n } = canli, xs = n.map(p => p[0]), ys = n.map(p => p[1]);
    canli = null;
    // Yanlışlıkla dokunma çizim sayılmaz.
    if (Math.max(...xs) - Math.min(...xs) + Math.max(...ys) - Math.min(...ys) > .03 && (t === 'ok' || n.length > 4)) liste.push({ tur: t, n });
    boya();
  };
  tuval.onpointercancel = () => { canli = null; boya(); };
  for (const t of ['alan', 'ok']) $('cizim-' + t).onclick = () => { tur = t; boya(); };
  $('cizimGeri').onclick = () => { liste.pop(); boya(); };
  $('cizimSil').onclick = () => { liste = []; boya(); };
  $('cizimBitti').onclick = () => { $('cizimDialog').close(); bitince?.(structuredClone(liste)); };
  return { ac, birlestir, gecerli };
})();
