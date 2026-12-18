/* Capture: site photos inside a markup.
 *
 * A punch item is a cloud and a sentence until somebody can see what the sentence means. Here a
 * markup carries its photos - from a phone or tablet camera, or files - and they travel inside the
 * PDF itself, as attachments any PDF reader can open, linked to the markup by name. The review log
 * puts them in the Word report beside the comment. A 360 photo (the 2:1 kind a 360 camera takes)
 * opens in a viewer you drag to look round; a video plays.
 *
 * Photos are made smaller on the way in (a phone photo is 4-12 MB; 2000 pixels across is plenty to
 * see a scribe gap), and the original size is kept in the markup if you want to know it. */
(function () {
  'use strict';
  const GP = window.GP, tr = GP.tr;
  const D = () => GP.dialogs;
  const P = {};
  const MAXPX = 2000, MAX360 = 4096;

  const nameFor = (m, k, ext) => `GP-photo-${m.id}-${k}.${ext}`;
  P.of = m => (m && m.props && Array.isArray(m.props.photos)) ? m.props.photos : [];

  /** Shrink a picture file to a JPEG no wider than max. Returns {bytes, w, h, w0, h0}. */
  async function shrink(file, max) {
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error(tr('That file is not a picture this computer can read'))); i.src = url; });
      const w0 = img.naturalWidth, h0 = img.naturalHeight;
      const f = Math.min(1, max / Math.max(w0, h0));
      const c = document.createElement('canvas');
      c.width = Math.round(w0 * f); c.height = Math.round(h0 * f);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.85));
      return { bytes: new Uint8Array(await blob.arrayBuffer()), w: c.width, h: c.height, w0, h0 };
    } finally { URL.revokeObjectURL(url); }
  }
  /** Is this a 360 photo? The 2:1 shape, or the GPano tag a 360 camera writes. */
  async function is360(file, w, h) {
    if (Math.abs(w / h - 2) < 0.02) return true;
    try { const head = new TextDecoder('latin1').decode(new Uint8Array(await file.slice(0, 65536).arrayBuffer())); return /GPano:ProjectionType[^<]*equirectangular/i.test(head) || /ProjectionType="equirectangular"/i.test(head); }
    catch (e) { return false; }
  }

  /** Add photos (or a video) to a markup. files: File objects. */
  P.add = async function (doc, m, files) {
    const md = doc.mdoc;
    const list = P.of(m).slice();
    let k = list.reduce((n, p) => Math.max(n, p.n || 0), 0);
    const added = [];
    for (const f of files) {
      const video = /^video\//.test(f.type);
      let entry;
      if (video) {
        if (f.size > 200e6) throw new Error(tr('{f} is too big to keep inside a drawing (over 200 MB)').replace('{f}', f.name));
        const bytes = new Uint8Array(await f.arrayBuffer());
        const ext = (/\.(\w+)$/.exec(f.name) || [, 'mp4'])[1].toLowerCase();
        entry = { n: ++k, file: nameFor(m, k, ext), kind: 'video', type: f.type, bytes, name: f.name };
      } else {
        const probe = await shrink(f, 64);
        const pano = await is360(f, probe.w0, probe.h0);
        const s = await shrink(f, pano ? MAX360 : MAXPX);
        entry = { n: ++k, file: nameFor(m, k, 'jpg'), kind: pano ? '360' : 'photo', type: 'image/jpeg', bytes: s.bytes, w: s.w, h: s.h, w0: s.w0, h0: s.h0, name: f.name };
      }
      added.push(entry);
    }
    doc.docOp(tr('Add photos'), () => {
      for (const e of added) {
        const fs = md.addEmbeddedFile(e.file, e.type, e.bytes, new Date(), new Date());
        md.insertEmbeddedFile(e.file, fs);
      }
    });
    const mm = doc.find(m.id) || m;
    mm.props = Object.assign({}, mm.props, {
      photos: list.concat(added.map(e => ({ n: e.n, file: e.file, kind: e.kind, w: e.w, h: e.h, w0: e.w0, h0: e.h0, name: e.name, taken: new Date().toISOString(), by: GP.author ? GP.author() : '' }))),
    });
    doc.changed('markups');
    return added.length;
  };
  /** The bytes of one photo. */
  P.bytes = function (doc, p) {
    try {
      const files = doc.mdoc.getEmbeddedFiles() || {};
      const ref = files[p.file];
      if (!ref) return null;
      const b = doc.mdoc.getEmbeddedFileContents(ref);
      return b ? b.asUint8Array().slice() : null;
    } catch (e) { return null; }
  };
  P.remove = function (doc, m, p) {
    doc.pushUndo(tr('Remove photo'), true);
    try { doc.mdoc.deleteEmbeddedFile(p.file); } catch (e) { }
    const mm = doc.find(m.id) || m;
    mm.props = Object.assign({}, mm.props, { photos: P.of(mm).filter(x => x.file !== p.file) });
    doc.changed('markups');
  };

  // ---------------------------------------------------------------- the commands
  /** Ask for photos for the selected markup: the camera on a phone or tablet, files elsewhere. */
  P.pick = async function (app) {
    const v = app.view(), doc = app.doc();
    if (!doc || !v) return;
    const sel = [...v.selection].map(id => doc.find(id)).filter(Boolean);
    if (sel.length !== 1) return D().alert(tr('Select one markup first, then add the photos to it.'), tr('Add photos'));
    const input = document.createElement('input');
    input.type = 'file'; input.multiple = true;
    input.accept = 'image/*,video/*';
    input.setAttribute('capture', 'environment');           // a phone or tablet opens its camera
    const files = await new Promise(res => { input.onchange = () => res([...input.files]); input.click(); });
    if (!files.length) return;
    try {
      const n = await D().busy(tr('Adding photos...'), async () => P.add(doc, sel[0], files));
      D().toast(tr('{n} added to the markup').replace('{n}', n));
      app.refreshSide();
    } catch (e) { D().alert(e.message, tr('Add photos')); }
  };
  /** The strip shown in the Properties panel for a selected markup. */
  P.strip = function (app, doc, m) {
    const list = P.of(m);
    const el = document.createElement('div');
    el.className = 'ph-strip';
    el.innerHTML = `<div class="ph-head"><b>${tr('Photos')}</b> <i>${list.length || ''}</i><button type="button" data-a="add">${tr('Add...')}</button></div>
      <div class="ph-row">${list.map((p, k) => `<button type="button" class="ph-t" data-k="${k}" title="${GP.esc(p.name || '')}">${p.kind === 'video' ? '<span class="ph-v">▶</span>' : `<img alt="" data-k="${k}">`}${p.kind === '360' ? '<span class="ph-360">360°</span>' : ''}</button>`).join('')}</div>`;
    // thumbnails are filled after, from the attachments
    el.querySelectorAll('img[data-k]').forEach(img => {
      const b = P.bytes(doc, list[+img.dataset.k]);
      if (b) { img.src = URL.createObjectURL(new Blob([b], { type: 'image/jpeg' })); img.onload = () => URL.revokeObjectURL(img.src); }
    });
    el.onclick = e => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.a === 'add') return P.pick(app);
      if (b.dataset.k != null) P.view(app, doc, m, +b.dataset.k);
    };
    return el;
  };
  /** Look at one photo: full size, 360 with drag-to-look, or a video. */
  P.view = async function (app, doc, m, k) {
    const list = P.of(m);
    const p = list[k];
    if (!p) return;
    const b = P.bytes(doc, p);
    if (!b) return D().alert(tr('That photo is no longer in the file.'), tr('Photos'));
    const url = URL.createObjectURL(new Blob([b], { type: p.kind === 'video' ? (p.type || 'video/mp4') : 'image/jpeg' }));
    const body = document.createElement('div');
    body.className = 'ph-view';
    body.innerHTML = p.kind === 'video' ? `<video src="${url}" controls playsinline></video>`
      : p.kind === '360' ? `<canvas class="ph-pano" width="960" height="540"></canvas><p class="hint">${tr('Drag to look round. Scroll to zoom.')}</p>`
        : `<img src="${url}" alt="">`;
    body.insertAdjacentHTML('beforeend', `<p class="ph-cap">${GP.esc(m.text || '')}<br><i>${GP.esc(p.name || '')} · ${new Date(p.taken).toLocaleString()}${p.by ? ' · ' + GP.esc(p.by) : ''}${p.w0 ? ' · ' + tr('taken at {w} × {h}').replace('{w}', p.w0).replace('{h}', p.h0) : ''}</i></p>`);
    if (p.kind === '360') pano(body.querySelector('canvas'), url);
    const r = await D().modal(tr('Photo {n} of {m}').replace('{n}', k + 1).replace('{m}', list.length), body, [
      { label: tr('Remove'), value: 'rm' },
      { label: tr('Save a copy'), value: 'save' },
      ...(list.length > 1 ? [{ label: tr('Next'), value: 'next' }] : []),
      { label: tr('Close'), value: null, primary: true },
    ], { wide: true });
    URL.revokeObjectURL(url);
    if (r === 'rm') { if (await D().confirm(tr('Take this photo out of the markup?'), tr('Photos'), tr('Remove'))) { P.remove(doc, m, p); app.refreshSide(); } }
    else if (r === 'save') GP.download(b, p.name || p.file, p.kind === 'video' ? p.type : 'image/jpeg');
    else if (r === 'next') P.view(app, doc, doc.find(m.id) || m, (k + 1) % list.length);
  };

  /** A 360 photo: an equirectangular picture drawn as the view from inside it. */
  function pano(canvas, url) {
    const img = new Image();
    let yaw = 0, pitch = 0, fov = 90 * Math.PI / 180, src = null;
    const g = canvas.getContext('2d');
    img.onload = () => {
      const c = document.createElement('canvas');
      c.width = img.naturalWidth; c.height = img.naturalHeight;
      const cg = c.getContext('2d'); cg.drawImage(img, 0, 0);
      src = cg.getImageData(0, 0, c.width, c.height);
      draw();
    };
    img.src = url;
    function draw() {
      if (!src) return;
      const W = canvas.width, H = canvas.height, out = g.createImageData(W, H);
      const SW = src.width, SH = src.height, sd = src.data, od = out.data;
      const f = (W / 2) / Math.tan(fov / 2);
      const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
      for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
          // a ray through the pixel, turned by pitch then yaw, to longitude and latitude
          let dx = x - W / 2, dy = y - H / 2, dz = f;
          const ry = dy * cp - dz * sp, rz = dy * sp + dz * cp;
          const rx = dx * cy + rz * sy, rz2 = -dx * sy + rz * cy;
          const lon = Math.atan2(rx, rz2), lat = Math.atan2(ry, Math.hypot(rx, rz2));
          const u = Math.floor(((lon / (2 * Math.PI)) + 0.5) * SW) % SW, v = Math.min(SH - 1, Math.max(0, Math.floor(((lat / Math.PI) + 0.5) * SH)));
          const si = (v * SW + (u < 0 ? u + SW : u)) * 4, oi = (y * W + x) * 4;
          od[oi] = sd[si]; od[oi + 1] = sd[si + 1]; od[oi + 2] = sd[si + 2]; od[oi + 3] = 255;
        }
      }
      g.putImageData(out, 0, 0);
    }
    let drag = null, raf = 0;
    const redraw = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(draw); };
    canvas.onpointerdown = e => { drag = [e.clientX, e.clientY, yaw, pitch]; canvas.setPointerCapture(e.pointerId); };
    canvas.onpointermove = e => {
      if (!drag) return;
      yaw = drag[2] - (e.clientX - drag[0]) * 0.006;
      pitch = Math.max(-1.45, Math.min(1.45, drag[3] - (e.clientY - drag[1]) * 0.006));
      redraw();
    };
    canvas.onpointerup = () => { drag = null; };
    canvas.onwheel = e => { e.preventDefault(); fov = Math.max(0.5, Math.min(2.2, fov * (e.deltaY > 0 ? 1.08 : 0.92))); redraw(); };
  }

  GP.photos = P;
})();
