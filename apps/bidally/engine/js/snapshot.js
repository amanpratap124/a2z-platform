/* Snapshots: copy an area of a sheet and paste it anywhere — at the mouse, on any page of any open
 * document, as many times as needed — as a picture markup you can select, move and resize (it
 * keeps its proportions). The system clipboard gets it too, so it pastes into Word or an email.
 *
 * On screen it is a sharp picture (about 300 dpi). In the saved PDF it is the sheet's own drawing
 * (vector lines and text, not pixels) when the sheet it came from is not turned, so it prints and
 * zooms like the original. */
(function () {
  'use strict';
  const GP = window.GP, tr = GP.tr;
  const SN = GP.snapshot = {};
  const b64 = bytes => { let s = ''; for (let k = 0; k < bytes.length; k += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(k, k + 0x8000)); return btoa(s); };
  const unb64 = s => { const b = atob(s), o = new Uint8Array(b.length); for (let k = 0; k < b.length; k++) o[k] = b.charCodeAt(k); return o; };

  /** Take a snapshot of area r (page points) of page i: {type:'snap', img, w, h, snap, pngSize}. */
  SN.take = function (doc, i, r, withMarkups = true) {
    const M = GP.engine, b = doc.bounds(i), w = r[2] - r[0], h = r[3] - r[1];
    if (!(w > 1 && h > 1)) return null;
    // the picture: ~300 dpi, at most 16 million pixels
    const s = Math.min(300 / 72, Math.sqrt(16e6 / (w * h)));
    const copy = doc.renderCopy(!!withMarkups), page = copy.loadPage(i);
    const box = [Math.floor((r[0] - b[0]) * s), Math.floor((r[1] - b[1]) * s), Math.ceil((r[2] - b[0]) * s), Math.ceil((r[3] - b[1]) * s)];
    const pix = new M.Pixmap(M.ColorSpace.DeviceRGB, box, false); pix.clear(255);
    const dev = new M.DrawDevice(M.Matrix.identity, pix);
    page.run(dev, M.Matrix.concat(M.Matrix.translate(-b[0], -b[1]), M.Matrix.scale(s, s))); dev.close();
    const png = pix.asPNG().slice();
    try { pix.destroy(); } catch (e) { }
    const clip = { type: 'snap', img: 'data:image/png;base64,' + b64(png), w, h, png, pngSize: png.length, from: { doc, page: i, rect: r.slice() } };
    // the drawing itself, for the saved PDF (only from an upright sheet: the box maps straight across)
    try {
      const xf = doc.pageXf(i);
      if (Math.abs(xf[1]) < 1e-9 && Math.abs(xf[2]) < 1e-9 && xf[0] > 0 && xf[3] < 0) {
        const cap = GP.contentEdit.snapshot(doc, i, r);
        const inv = M.Matrix.invert(xf), T = (x, y) => [x * inv[0] + y * inv[2] + inv[4], x * inv[1] + y * inv[3] + inv[5]];
        const box2 = GP.bboxOf([T(r[0], r[1]), T(r[2], r[3])]);
        clip.snap = { pdf: b64(cap.mdoc.saveToBuffer('').asUint8Array()), num: cap.xobj.asIndirect(), box: box2 };
        // markups drawn over that area go along as part of the picture only (the drawing is the sheet's)
        if (withMarkups && (doc.markups[i] || []).some(m => { const q = GP.annotations.bbox(m); return q[0] < r[2] && q[2] > r[0] && q[1] < r[3] && q[3] > r[1]; })) clip.snap.markupsInPicture = true;
      }
    } catch (e) { console.warn('snapshot vector', e); }
    return clip;
  };

  /** Copy it to the app and to the system clipboard. */
  SN.copy = async function (app, clip) {
    app.clip = clip; app._clipFresh = true;
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': new Blob([clip.png], { type: 'image/png' }) })]);
      app.status(tr('Snapshot copied: Ctrl+V pastes it at the mouse (any page, any open document), or into Word or an email'));
    } catch (e) { app.status(tr('Snapshot copied: Ctrl+V pastes it at the mouse (any page, any open document)')); }
  };

  /** Paste it on page i of view v: centred on `at` (or the middle of what is on screen). Returns the markup. */
  SN.paste = function (app, v, i, clip, at, corner) {
    const doc = v.doc, pb = doc.bounds(i);
    let w = clip.w, h = clip.h;
    // bigger than the sheet: shrunk to fit
    const k = Math.min(1, (pb[2] - pb[0]) * 0.95 / w, (pb[3] - pb[1]) * 0.95 / h);
    w *= k; h *= k;
    let c = at;
    if (!c) {
      const mid = v.pageAtClient(v.el.clientWidth / 2, v.el.clientHeight / 2);
      c = mid && mid.page === i ? mid.pt : [(pb[0] + pb[2]) / 2, (pb[1] + pb[3]) / 2];
    }
    let x = corner ? c[0] : c[0] - w / 2, y = corner ? c[1] : c[1] - h / 2;
    x = GP.clamp(x, pb[0], pb[2] - w); y = GP.clamp(y, pb[1], pb[3] - h);
    const m = GP.annotations.create('image', i, { rect: [x, y, x + w, y + h] });
    m.props.img = clip.img;
    if (clip.snap && !clip.snap.markupsInPicture) m.props.snap = clip.snap;
    m.subject = tr('Snapshot');
    doc.addMarkup(m, tr('Paste snapshot'));
    if (app.tool !== 'select') app.setTool('select');
    v.select([m.id]);
    app.status(tr('Snapshot pasted: drag it to move it, drag a corner to resize it'));
    return m;
  };

  /** The appearance for a pasted snapshot in the saved PDF: the sheet's own drawing, clipped to the box. */
  SN.writeVector = function (m, a, ctx) {
    const M = GP.engine, sn = m.props.snap, doc = ctx.doc;
    const key = sn.pdf.length + ':' + sn.num + ':' + sn.pdf.slice(0, 64) + sn.pdf.slice(-64);
    ctx._snapX = ctx._snapX || new Map();
    let x = ctx._snapX.get(key);
    if (!x) { const src = M.Document.openDocument(unb64(sn.pdf), 'application/pdf').asPDF(); x = doc.graftObject(src.newIndirect(sn.num)); ctx._snapX.set(key, x); }
    const inv = M.Matrix.invert(ctx.pageXf), T = (px, py) => [px * inv[0] + py * inv[2] + inv[4], px * inv[1] + py * inv[3] + inv[5]];
    const r = m.rect, q = GP.bboxOf([T(r[0], r[1]), T(r[2], r[1]), T(r[2], r[3]), T(r[0], r[3])]);
    const s0 = sn.box, sx = (q[2] - q[0]) / (s0[2] - s0[0]), sy = (q[3] - q[1]) / (s0[3] - s0[1]);
    const f = v => (Math.round(v * 10000) / 10000).toString();
    const op = (m.props.opacity != null && m.props.opacity < 1 ? '/GSo gs\n' : '') + `q 1 g ${f(q[0])} ${f(q[1])} ${f(q[2] - q[0])} ${f(q[3] - q[1])} re f Q q ${f(q[0])} ${f(q[1])} ${f(q[2] - q[0])} ${f(q[3] - q[1])} re W n ${f(sx)} 0 0 ${f(sy)} ${f(q[0] - s0[0] * sx)} ${f(q[1] - s0[1] * sy)} cm /S0 Do Q`;
    const res = { XObject: { S0: x } };
    if (m.props.opacity != null && m.props.opacity < 1) res.ExtGState = { GSo: { CA: m.props.opacity, ca: m.props.opacity } };
    a.setAppearance(null, null, M.Matrix.identity, q, doc.addObject(res), op);
    a.getObject().put('Rect', q);
  };
})();
