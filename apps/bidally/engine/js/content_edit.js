/* Editing the page's own content by area: move or copy everything drawn in a box (lines, text,
 * pictures) to another place on the page, and Snapshot: copy an area of a page and paste it -
 * still as vector drawing - on any page of any open document.
 *
 * The area is taken as a picture-free copy of the page's drawing (a form object clipped to the
 * box), so it stays sharp at any zoom and prints as lines. Moving hides the original area (its text
 * is removed; lines and pictures are clipped out) and draws the copy at the new place. */
(function () {
  'use strict';
  const GP = window.GP, tr = GP.tr;
  const CE = GP.contentEdit = {};

  /** The page's drawing as a form object (stream) in its own document, plus the box. */
  CE.capture = function (doc, i, r) {
    const md = doc.mdoc, obj = doc.page(i).getObject();
    const get = k => obj.getInheritable ? obj.getInheritable(k) : obj.get(k);
    const box = get('MediaBox'), mb = [0, 1, 2, 3].map(k => box.get(k).asNumber());
    const cont = obj.get('Contents');
    let bytes = '';
    const read = s2 => { try { return s2.readStream().asString(); } catch (e) { return ''; } };
    if (cont && !cont.isNull()) { const c = cont.resolve(); if (c.isArray()) for (let k = 0; k < c.length; k++) bytes += read(c.get(k)) + '\n'; else bytes = read(cont); }
    // a copy of the resources dictionary (the page's own may be rewritten when its text is removed)
    const res = get('Resources'), rc = md.newDictionary();
    if (res && !res.isNull()) res.resolve().forEach((val, key) => rc.put(key, val));
    const x = md.addStream(bytes, { Type: 'XObject', Subtype: 'Form', BBox: mb, Resources: rc });
    return { mdoc: md, rect: r.slice(), xobj: x, xf: doc.pageXf(i) };
  };
  /** A capture kept in its own document (a snapshot for the clipboard). */
  CE.snapshot = function (doc, i, r) {
    const tmp = CE.capture(doc, i, r), own = new GP.engine.PDFDocument();
    const x = own.graftObject(tmp.xobj);
    try { doc.mdoc.deleteObject(tmp.xobj.asIndirect()); } catch (e) { }
    return { mdoc: own, rect: tmp.rect, xobj: x, xf: tmp.xf, w: r[2] - r[0], h: r[3] - r[1] };
  };
  /** Page point -> PDF space of page i. */
  function toPdf(doc, i) {
    const inv = GP.engine.Matrix.invert(doc.pageXf(i));
    return (x, y) => [x * inv[0] + y * inv[2] + inv[4], x * inv[1] + y * inv[3] + inv[5]];
  }
  /** Draw a capture on page i of `doc` with its box's top-left corner at `at` (page points). */
  CE.place = function (doc, i, cap, at) {
    const md = doc.mdoc, pobj = doc.page(i).getObject();
    let x = cap.xobj;
    if (cap.mdoc !== md) x = md.graftObject(cap.xobj);                    // from another document
    const r = cap.rect, w = r[2] - r[0], h = r[3] - r[1];
    const T = toPdf(doc, i), inv = GP.engine.Matrix.invert(cap.xf), Ts = (px, py) => [px * inv[0] + py * inv[2] + inv[4], px * inv[1] + py * inv[3] + inv[5]];
    // where the box goes, in this page's PDF space, and the shift from the source's PDF space
    const q = GP.bboxOf([T(at[0], at[1]), T(at[0] + w, at[1]), T(at[0] + w, at[1] + h), T(at[0], at[1] + h)]);
    const s0 = GP.bboxOf([Ts(r[0], r[1]), Ts(r[2], r[1]), Ts(r[2], r[3]), Ts(r[0], r[3])]);
    const dx = q[0] - s0[0], dy = q[1] - s0[1];
    // a name for it in the page's resources
    const res = (() => { let rr = pobj.getInheritable ? pobj.getInheritable('Resources') : pobj.get('Resources'); if (!rr || rr.isNull()) { rr = md.newDictionary(); pobj.put('Resources', rr); } else if (!pobj.get('Resources') || pobj.get('Resources').isNull()) { const c = md.newDictionary(); rr.resolve().forEach((v, k) => c.put(k, v)); pobj.put('Resources', c); rr = c; } return rr.resolve(); })();
    let xd = res.get('XObject'); if (!xd || xd.isNull()) { xd = md.newDictionary(); res.put('XObject', xd); } xd = xd.resolve();
    let n = 0; while (!xd.get('GPC' + n).isNull()) n++;
    const name = 'GPC' + n; xd.put(name, x);
    const f = v => (Math.round(v * 1000) / 1000).toString();
    const op = `%GPCE\nq ${f(q[0])} ${f(q[1])} ${f(q[2] - q[0])} ${f(q[3] - q[1])} re W n 1 0 0 1 ${f(dx)} ${f(dy)} cm /${name} Do Q\n`;
    const cont = pobj.get('Contents'), arr = md.newArray();
    if (cont && !cont.isNull()) { const c = cont.resolve(); if (c.isArray()) for (let k = 0; k < c.length; k++) arr.push(c.get(k)); else arr.push(cont); }
    arr.push(md.addStream(op, {}));
    pobj.put('Contents', arr);
  };
  /** Hide the original area: its text removed, lines and pictures clipped out. */
  CE.clear = function (doc, i, r) {
    const page = doc.page(i);
    try { const red = page.createAnnotation('Redact'); red.setRect(r); page.applyRedactions(false, 0, 0, 0); } catch (e) { console.warn('content clear', e); }
    doc.clipOut(i, r);
  };
  /** Move (or copy) an area of page i by (dx, dy) points. */
  CE.moveArea = function (doc, i, r, dx, dy, keep) {
    return doc.docOp(keep ? tr('Copy content') : tr('Move content'), () => {
      const cap = CE.capture(doc, i, r);
      if (!keep) CE.clear(doc, i, r);
      CE.place(doc, i, cap, [r[0] + dx, r[1] + dy]);
      return true;
    });
  };
  /** Paste a snapshot on page i with its top-left corner at `at`. */
  CE.paste = function (doc, i, cap, at) {
    return doc.docOp(tr('Paste content'), () => { CE.place(doc, i, cap, at); return true; });
  };

  // ---- CAD-style commands (they use the command engine's prompts, snaps and typed distances) ----
  const outline = (r, dx, dy) => [[r[0] + dx, r[1] + dy], [r[2] + dx, r[1] + dy], [r[2] + dx, r[3] + dy], [r[0] + dx, r[3] + dy], [r[0] + dx, r[1] + dy]];
  async function moveCopy(keep) {
    const w = await this.ask('window', keep ? tr('Drag a box over the content to copy') : tr('Drag a box over the content to move'), { hint: tr('Everything the page draws inside the box: lines, text and pictures') });
    if (!w) return;
    const r = w.box, i = w.page;
    this.setPreview(i, { paths: [outline(r, 0, 0)] });
    const b = (await this.mustPoint(tr('Specify base point'))).p;
    for (;;) {
      const s2 = await this.point(tr('Specify second point'), { base: b, preview: p => ({ paths: [outline(r, 0, 0), outline(r, p[0] - b[0], p[1] - b[1])], lines: [[b, p]] }) });
      if (!s2 || !s2.p) return;
      CE.moveArea(this.view.doc, i, r, s2.p[0] - b[0], s2.p[1] - b[1], keep);
      this.say(keep ? tr('Content copied') : tr('Content moved'));
      if (!keep) return;
    }
  }
  CE.register = function () {
    const Cad = GP.Cad;
    Cad.COMMANDS.push(
      ['cmove', tr('Move page content'), 'CMOVE MC', true, tr('Drag a box over the page\'s own drawing, then base point and new point')],
      ['ccopy', tr('Copy page content'), 'CCOPY CC', true, tr('Like Move page content, keeping the original; several copies')],
      ['snapshot', tr('Snapshot'), 'SNAP SNAPSHOT', true, tr('Copy an area of the page (as drawing) to paste on any page: Ctrl+V'),],
    );
    Object.assign(Cad.ICONS, { cmove: 'cm_move', ccopy: 'cm_copy', snapshot: 'capture' });
    Cad.RUN.cmove = function () { return moveCopy.call(this, false); };
    Cad.RUN.ccopy = function () { return moveCopy.call(this, true); };
    Cad.RUN.snapshot = async function () {
      const w = await this.ask('window', tr('Drag a box over the area to copy'), {});
      if (!w) return;
      const doc = this.view.doc;
      // a snapshot you can paste anywhere and move: a picture on screen, the sheet's own drawing when saved
      const clip = GP.snapshot.take(doc, w.page, w.box, true);
      if (clip) await GP.snapshot.copy(this.app, clip);
      this.say(tr('Snapshot copied: Ctrl+V pastes it at the mouse, on any page; then drag it to move it'));
    };
  };
  CE.register();
})();
