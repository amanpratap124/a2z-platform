/* Dynamic Fill: click inside areas of the drawing to fill them, the fill stopping at the drawing's
 * lines (gaps closed as the one-click room area does); Shift+click takes an area away (a cutout).
 * Then make an Area, Perimeter or Polygon markup from what is filled: one per separate piece, with
 * cutouts where the fill has holes.
 *
 * The walls bitmap and the gap closing are the room finder's (GP.room.walls); this keeps a mask of
 * what is filled, shows it over the page, and traces it into outlines when done. */
(function () {
  'use strict';
  const GP = window.GP, tr = GP.tr;
  const DF = GP.dfill = {};
  let S = null;            // {app, view, page, w (walls), ops [{x0,y0,w,h,data,add}], mask, box, url}

  DF.active = () => !!S;
  DF.state = () => S && { page: S.page, ops: S.ops.length, filled: S.count || 0 };

  /** The bitmap fill around page point p: a crop {x0,y0,w,h,data} of the walls bitmap, or {message}. */
  function fillAt(view, i, p, holes) {
    const w = GP.room.walls(view, i, p), X = GP.room._px;
    const { block, W, H, gap } = w;
    let sx = Math.round(w.X(p[0])), sy = Math.round(w.Y(p[1]));
    if (sx < 0 || sy < 0 || sx >= W || sy >= H) return { message: tr('Click inside the sheet') };
    if (block[sy * W + sx]) {
      let found = false;
      for (let r = 1; r < 10 && !found; r++) for (let dy = -r; dy <= r && !found; dy++) for (let dx = -r; dx <= r && !found; dx++) { const x = sx + dx, y = sy + dy; if (x >= 0 && y >= 0 && x < W && y < H && !block[y * W + x]) { sx = x; sy = y; found = true; } }
      if (!found) return { message: tr('Click inside an area, away from its lines') };
    }
    const f = X.fill(block, W, H, sx, sy);
    if (f.edge || f.count > W * H * 0.85) return { message: tr('That area is not closed: draw a line across the opening and click again (or raise the gap in Room area settings)') };
    if (f.count < 20) return { message: tr('That area is too small: zoom in or click inside it') };
    const m0 = gap + 3, x0 = Math.max(0, f.x0 - m0), y0 = Math.max(0, f.y0 - m0), x1 = Math.min(W - 1, f.x1 + m0), y1 = Math.min(H - 1, f.y1 + m0);
    const cw = x1 - x0 + 1, ch = y1 - y0 + 1, crop = new Uint8Array(cw * ch);
    for (let y = y0; y <= y1; y++) crop.set(f.mask.subarray(y * W + x0, y * W + x1 + 1), (y - y0) * cw);
    // grow back by the gap that was closed (the fill stops that far short of the lines)
    let data = X.dilate(crop, cw, ch, gap);
    if (!holes) {                    // objects inside (a table, a column) are filled over
      const out = X.fill(data, cw, ch, 0, 0).mask;
      data = new Uint8Array(cw * ch); for (let q = 0; q < cw * ch; q++) data[q] = out[q] ? 0 : 1;
    }
    return { x0, y0, w: cw, h: ch, data, walls: w };
  }

  function compose() {
    const { W, H } = S.w, mask = new Uint8Array(W * H);
    let bx0 = W, by0 = H, bx1 = -1, by1 = -1;
    for (const o of S.ops) {
      for (let y = 0; y < o.h; y++) {
        const row = (o.y0 + y) * W + o.x0, src = y * o.w;
        for (let x = 0; x < o.w; x++) if (o.data[src + x]) mask[row + x] = o.add ? 1 : 0;
      }
      if (o.add) { bx0 = Math.min(bx0, o.x0); by0 = Math.min(by0, o.y0); bx1 = Math.max(bx1, o.x0 + o.w - 1); by1 = Math.max(by1, o.y0 + o.h - 1); }
    }
    let count = 0; for (let q = 0; q < W * H; q++) count += mask[q];
    S.mask = mask; S.count = count; S.box = bx1 >= 0 ? [bx0, by0, bx1, by1] : null; S.url = null;
  }

  /** A picture of the fill (for the overlay). */
  function picture() {
    if (S.url !== null || !S.box) return S.url;
    const [x0, y0, x1, y1] = S.box, w = x1 - x0 + 1, h = y1 - y0 + 1, W = S.w.W;
    const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
    const g = cv.getContext('2d'), img = g.createImageData(w, h), c = GP.settings.get('dfill_color', '#2f7fd8');
    const r = parseInt(c.slice(1, 3), 16), gg = parseInt(c.slice(3, 5), 16), b = parseInt(c.slice(5, 7), 16);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (S.mask[(y0 + y) * W + x0 + x]) { const k = (y * w + x) * 4; img.data[k] = r; img.data[k + 1] = gg; img.data[k + 2] = b; img.data[k + 3] = 110; }
    g.putImageData(img, 0, 0);
    S.url = cv.toDataURL();
    return S.url;
  }

  DF.overlay = function (view, i) {
    if (!S || S.view !== view || S.page !== i || !S.box) return '';
    const url = picture(), k = S.w.k, b = S.w.b, [x0, y0, x1, y1] = S.box;
    return `<image class="dfill-img" href="${url}" x="${b[0] + (x0 - 1) / k}" y="${b[1] + (y0 - 1) / k}" width="${(x1 - x0 + 1) / k}" height="${(y1 - y0 + 1) / k}" preserveAspectRatio="none" pointer-events="none" style="image-rendering:pixelated"/>`;
  };

  /** A click with the Dynamic Fill tool: fill there (sub = take it away). */
  DF.click = function (app, view, i, p, sub) {
    if (S && (S.view !== view || S.page !== i)) DF.clear(app);
    if (sub && !S) { app.status(tr('Dynamic Fill: fill an area first; Shift+click then takes an area out of it')); return false; }
    const r = fillAt(view, i, p, GP.settings.get('dfill_islands', false));
    if (r.message) { app.status(r.message); GP.dialogs.toast(r.message); return false; }
    if (!S) S = { app, view, page: i, ops: [] };
    S.w = r.walls; delete r.walls;
    r.add = !sub;
    S.ops.push(r);
    compose();
    view.drawOverlay(i);
    bar(app);
    app.status(tr('Dynamic Fill: {n} area(s) filled. Click to add, Shift+click to take away; then Area, Perimeter or Polygon').replace('{n}', pieces().length));
    return true;
  };

  DF.undo = function (app) {
    if (!S || !S.ops.length) return;
    S.ops.pop();
    if (!S.ops.length) return DF.clear(app);
    compose(); S.view.drawOverlay(S.page); bar(app);
  };

  DF.clear = function (app) {
    if (!S) return;
    const v = S.view, i = S.page;
    S = null;
    try { v.drawOverlay(i); } catch (e) { }
    bar(app);
  };
  /** Leaving the tool ends it (what was filled and not made into a markup is dropped). */
  DF.stop = function (app) { DF.clear(app); const el = document.querySelector('.dfill-bar'); if (el) el.remove(); };

  /** The separate pieces of the fill, each {outer: [pts], holes: [[pts]]} in page points. */
  function pieces() {
    if (!S || !S.box) return [];
    const X = GP.room._px, { W, k, b, gap, extra } = S.w, [bx0, by0, bx1, by1] = S.box;
    const m0 = 2, x0 = Math.max(0, bx0 - m0), y0 = Math.max(0, by0 - m0), x1 = Math.min(W - 1, bx1 + m0), y1 = Math.min(S.w.H - 1, by1 + m0);
    const w = x1 - x0 + 1, h = y1 - y0 + 1, mask = new Uint8Array(w * h);
    for (let y = y0; y <= y1; y++) mask.set(S.mask.subarray(y * W + x0, y * W + x1 + 1), (y - y0) * w);
    const inv = new Uint8Array(w * h); for (let q = 0; q < w * h; q++) inv[q] = mask[q] ? 0 : 1;
    const seen = new Uint8Array(w * h), out = [];
    const toPage = P => P.map(q => [b[0] + (q[0] + x0 - 1) / k, b[1] + (q[1] + y0 - 1) / k]);
    const minHole = Math.max(12, 4 * k * k);                       // smaller holes (specks) are ignored
    const shape = (region, refineIt) => {
      let P = X.trace(region, w, h);
      if (P.length < 3) return null;
      P = toPage(X.simplify(P, 0.9));
      if (refineIt) P = X.refine(S.view, S.page, P, (gap + 2.5) / k, extra);
      return P.length >= 3 && GP.measure.area(P) >= 0.5 ? P : null;
    };
    for (let q = 0; q < w * h; q++) {
      if (!mask[q] || seen[q]) continue;
      const comp = X.fill(inv, w, h, q % w, (q / w) | 0);          // this piece (inv blocks everything not filled)
      for (let r = 0; r < w * h; r++) if (comp.mask[r]) seen[r] = 1;
      if (comp.count < 20) continue;
      const outside = X.fill(comp.mask, w, h, 0, 0).mask;           // the corner is outside: there is a margin
      const solid = new Uint8Array(w * h); for (let r = 0; r < w * h; r++) solid[r] = outside[r] ? 0 : 1;
      const outer = shape(solid, true);
      if (!outer) continue;
      // the holes: inside the outline, not filled
      const holeMask = new Uint8Array(w * h), hb = new Uint8Array(w * h);
      for (let r = 0; r < w * h; r++) { holeMask[r] = solid[r] && !comp.mask[r] ? 1 : 0; hb[r] = holeMask[r] ? 0 : 1; }
      const hseen = new Uint8Array(w * h), holes = [];
      for (let r = 0; r < w * h; r++) {
        if (!holeMask[r] || hseen[r]) continue;
        const hc = X.fill(hb, w, h, r % w, (r / w) | 0);
        for (let t = 0; t < w * h; t++) if (hc.mask[t]) hseen[t] = 1;
        if (hc.count < minHole) continue;
        const H = shape(hc.mask, true);
        if (H) holes.push(H);
      }
      out.push({ outer, holes });
    }
    return out;
  }
  DF.pieces = pieces;

  /** Make markups from the fill: kind 'area' | 'perimeter' | 'polygon'. Returns the markups. */
  DF.finish = function (app, kind) {
    if (!S || !S.box) { app.status(tr('Dynamic Fill: nothing is filled yet')); return []; }
    const view = S.view, doc = view.doc, i = S.page, P = pieces();
    if (!P.length) { app.status(tr('No area found there')); return []; }
    const A = GP.annotations, list = [];
    const view0 = GP.views ? GP.views.at(doc, i, P[0].outer[0], { auto: true }) : null;
    doc.pushUndo(tr('Dynamic Fill'));
    for (const pc of P) {
      const k = kind === 'perimeter' ? 'm_perimeter' : kind === 'polygon' ? 'polygon' : 'm_area';
      const m = A.create(k, i, { pts: pc.outer });
      m.props.dfill = true;
      if (pc.holes.length && k !== 'polygon') m.props.holes = pc.holes;
      if (k === 'm_perimeter' && pc.holes.length) m.props.holePerim = true;
      if (k === 'm_area' && !m.props.fill) m.props.fill = GP.settings.get('room_fill', '#7f9330');
      if (k !== 'polygon' && view0 && view0.auto) m.props.scale = GP.measure.encodeScale(GP.views.scaleOf(view0).f, GP.views.scaleOf(view0).unit, GP.views.scaleOf(view0).label);
      if (k === 'm_area') { const name = GP.room.nameInside(doc, i, pc.outer); if (name) m.text = name; }
      doc.onCurrentLayer && doc.onCurrentLayer(m);
      GP.emit('markup-adding', doc, m);
      if (m._drop) { delete m._drop; continue; }
      doc.markups[i].push(m);
      list.push(m);
      // a polygon gets its cutouts as polygons of their own
      if (k === 'polygon') for (const h of pc.holes) { const hm = A.create('polygon', i, { pts: h }); hm.props.dfill = true; doc.markups[i].push(hm); list.push(hm); }
    }
    doc.changed('markups', i);
    const shown = list.filter(m => m.kind !== 'polygon');
    app.status(tr('Dynamic Fill: {n} markup(s) made').replace('{n}', list.length) + (shown.length ? ': ' + shown.map(m => GP.measure.measureText(m.kind, m.pts, doc.scaleFor(m), '', m.props).split('\n')[0]).join(', ') : ''));
    DF.clear(app);
    view.select(list.map(m => m.id));
    return list;
  };

  /** The floating bar with the choices, while the tool is on. */
  function bar(app) {
    let el = document.querySelector('.dfill-bar');
    if (!(app && app.tool === 'dfill')) { if (el) el.remove(); return; }
    const host = (app.view() && app.view().el && app.view().el.parentElement) || document.body;
    if (!el) {
      el = document.createElement('div');
      el.className = 'dfill-bar';
      const B = (cls, label, tip, fn) => { const x = document.createElement('button'); x.className = cls; x.textContent = label; x.title = tip; x.onclick = e => { e.stopPropagation(); fn(); }; return x; };
      el.append(
        B('df-area primary', tr('Area'), tr('Make an Area measurement from the fill (with cutouts where it has holes)'), () => DF.finish(app, 'area')),
        B('df-perim', tr('Perimeter'), tr('Make a Perimeter measurement from the fill'), () => DF.finish(app, 'perimeter')),
        B('df-poly', tr('Polygon'), tr('Make a polygon markup from the fill'), () => DF.finish(app, 'polygon')),
        B('df-undo', tr('Undo'), tr('Take back the last click'), () => DF.undo(app)),
        B('df-clear', tr('Clear'), tr('Start again'), () => DF.clear(app)));
      const lab = document.createElement('label'); lab.className = 'df-isl';
      const cb = document.createElement('input'); cb.type = 'checkbox'; cb.checked = GP.settings.get('dfill_islands', false);
      cb.onchange = () => GP.settings.set('dfill_islands', cb.checked);
      lab.append(cb, document.createTextNode(' ' + tr('Leave out objects inside')));
      lab.title = tr('On: a table or column drawn inside an area is left out of the fill (a cutout). Off: it is filled over');
      const close = B('df-close', '✕', tr('Close Dynamic Fill'), () => app.setTool('select'));
      el.append(lab, close);
      host.appendChild(el);
    }
    const has = !!(S && S.box);
    el.querySelectorAll('.df-area,.df-perim,.df-poly,.df-undo,.df-clear').forEach(b => { b.disabled = !has; });
  }
  DF.showBar = app => bar(app);
})();
