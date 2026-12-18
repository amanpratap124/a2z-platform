/* What each tool does with
 * the mouse on a page. Coordinates are page points (page space). */
(function () {
  'use strict';
  const GP = window.GP, tr = GP.tr, A = () => GP.annotations;

  const RECT_DRAG = new Set(['textbox', 'rect', 'ellipse', 'cloud', 'mask', 'image', 'redactbox', 'placeholder', 'link', 'crop',
    'erasecontent', 'capture', 'vsearch', 'f_text', 'f_check', 'f_radio', 'f_combo', 'f_sign', 'f_initials', 'signature', 'initials', 'stamp', 'legend', 'table']);
  const CLICK = new Set(['note', 'date', 'attach', 'm_count', 'addtext', 'edittext', 'eraser', 'm_room', 'dfill']);
  const TWO_PT = new Set(['line', 'arrow', 'm_length', 'm_radius', 'm_diameter', 'm_calibrate', 'circle', 'callout']);
  const POLY = new Set(['polygon', 'polyline', 'm_poly', 'm_area', 'm_angle', 'm_perimeter', 'm_volume']);
  const CLOSED = new Set(['polygon', 'm_area', 'm_perimeter', 'm_volume']);       // these close themselves when finished
  const THREE = new Set(['arc', 'curve']);
  const SNAPPY = new Set([...TWO_PT, ...POLY, ...THREE, 'm_count', 'm_between']);
  const TEXT_SEL = new Set(['highlight', 'underline', 'strikeout', 'comment']);
  GP.TOOL_SETS = { RECT_DRAG, CLICK, TWO_PT, POLY, THREE, TEXT_SEL };
  // the tools whose whole job is a piece of text: they finish when the words do
  const TEXT_TOOLS = new Set(['textbox', 'callout', 'note', 'comment', 'date']);

  class PageTools {
    constructor(view) {
      this.view = view;
      this.draft = null;          // {page, kind, pts, rect, ...}
      this.textSel = null;        // {page, quads, a, b}
      this.flashRect = null;
      this.inkSession = null;
    }
    get app() { return this.view.app; }
    get doc() { return this.view.doc; }
    get tool() { return this.app.tool; }

    attach(pg) {
      pg.div.addEventListener('pointerdown', e => this.down(e, pg));
      pg.div.addEventListener('pointermove', e => this.hover(e, pg));
      pg.div.addEventListener('dblclick', e => this.dbl(e, pg));
      pg.div.addEventListener('contextmenu', e => this.context(e, pg));
      // the pointer left the sheet: nothing is under it any more, so nothing should still be lit
      pg.div.addEventListener('pointerleave', () => {
        if (this.hoverMk && this.hoverMk.page === pg.i) { this.hoverMk = null; this.redraw(pg.i); }
      });
    }
    toPage(e, pg) {
      const r = pg.div.getBoundingClientRect(), b = this.doc.bounds(pg.i), z = this.view.zoom;
      if (this.view.rot) { const u = this.view.slotToPx(pg, e.clientX - r.left, e.clientY - r.top); return [b[0] + u[0] / z, b[1] + u[1] / z]; }
      return [b[0] + (e.clientX - r.left) / z, b[1] + (e.clientY - r.top) / z];
    }
    tol() { return 5 / this.view.zoom; }

    // ---- snapping: grid, markup points, the drawing's own lines, page edges ----
    /** The drawing's line segments near a point, from a grid index built once per page. */
    segsNear(i, p, r) {
      if (!this._seg) this._seg = new Map();
      const key = i + ':' + (this.doc.mdoc && this.doc.mdoc.pointer) + ':' + (this.doc._ver || 0);
      let ix = this._seg.get(key);
      if (!ix) {
        const C = 24, grid = new Map(), segs = [];
        let vec = [];
        try { vec = this.doc.vectors(i); } catch (e) { }
        for (const v of vec) {
          const pts = v.closed ? v.pts.concat([v.pts[0]]) : v.pts;
          for (let k = 1; k < pts.length && segs.length < 250000; k++) {
            const a = pts[k - 1], b = pts[k];
            if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 0.05) continue;
            // part of a curve: flag 1 (its own ends aren't snap points), | 2 = it starts the path, | 4 = it ends it
            const cv = v.curved && v.curved.has(k) ? 1 | (k === 1 ? 2 : 0) | (k === pts.length - 1 ? 4 : 0) : 0;
            const id = segs.length; segs.push(cv ? [a[0], a[1], b[0], b[1], cv] : [a[0], a[1], b[0], b[1]]);
            const x0 = Math.floor(Math.min(a[0], b[0]) / C), x1 = Math.floor(Math.max(a[0], b[0]) / C), y0 = Math.floor(Math.min(a[1], b[1]) / C), y1 = Math.floor(Math.max(a[1], b[1]) / C);
            if ((x1 - x0 + 1) * (y1 - y0 + 1) > 4000) continue;
            for (let gx = x0; gx <= x1; gx++) for (let gy = y0; gy <= y1; gy++) {
              const kk = gx + ',' + gy; let l = grid.get(kk); if (!l) grid.set(kk, l = []); l.push(id);
            }
          }
        }
        ix = { C, grid, segs };
        this._seg.clear(); this._seg.set(key, ix);
      }
      const out = new Set();
      for (let gx = Math.floor((p[0] - r) / ix.C); gx <= Math.floor((p[0] + r) / ix.C); gx++)
        for (let gy = Math.floor((p[1] - r) / ix.C); gy <= Math.floor((p[1] + r) / ix.C); gy++) (ix.grid.get(gx + ',' + gy) || []).forEach(id => out.add(id));
      return [...out].map(id => ix.segs[id]);
    }
    /** Snap a point: to the drawing's endpoints, intersections, midpoints, perpendicular foot (from
     *  the point already placed), or onto its lines; to markup points; to the page; to the grid.
     *  Sets this.snapMark = {p, type, seg} so the snap is shown. */
    snap(p, i, e, from) {
      this._pageOf = i; this.guides = null;
      if (e && e.altKey) { this.snapMark = null; return p; }
      // measuring and CAD tools get a stronger pull, and also snap onto lines and square to them
      const app = this.app, t = this.tool || '', precise = /^m_|^c_/.test(t) || !!(app.cad && app.cad.busy()), tol = (precise ? 12 : 8) / this.view.zoom;
      const M = app.snapModes || { end: true, mid: true, int: true, cen: true, perp: true, near: true };
      // a definite point (endpoint, midpoint, intersection, centre, perpendicular) always beats
      // "nearest", which only applies when there's nothing definite within reach
      let best = null, near = null;
      const consider = (q, type, w, seg) => {
        const d = GP.dist(p, q) * w;
        if (d >= tol) return;
        if (type === 'on') { if (!near || d < near.d) near = { d, p: q, type, seg }; return; }
        if (!best || d < best.d) best = { d, p: q, type, seg };
      };
      if (from === undefined && this.draft && this.draft.page === i && this.draft.pts && this.draft.pts.length > 1) from = this.draft.pts[this.draft.pts.length - 2];
      if (app.snapObjects) {
        const skip = this.snapSkip || null;            // (markups being moved don't snap to themselves)
        for (const m of this.doc.markups[i] || []) {
          if ((skip && skip.has(m.id)) || this.doc.layerOff(m)) continue;
          if (M.end && m.pts) m.pts.forEach(q => consider(q, 'end', 1));
          // Corners, midpoints and centres are definite points, so every tool can snap to them, not
          // only the measuring ones: that is what lets you draw a line straight from one snap point
          // to another. Only "nearest point anywhere along a line" stays with the precise tools,
          // because that one is sticky everywhere and gets in the way of drawing freehand.
          if (M.end && m.rect && !m.pts && ['rect', 'cloud', 'mask'].includes(m.kind)) { const r = m.rect; [[r[0], r[1]], [r[2], r[1]], [r[2], r[3]], [r[0], r[3]]].forEach(q => consider(q, 'end', 1)); }
          if (M.mid && m.pts && m.pts.length > 1 && !['ink', 'arc', 'curve', 'circle', 'm_count'].includes(m.kind)) for (let k = 1; k < m.pts.length; k++) consider([(m.pts[k - 1][0] + m.pts[k][0]) / 2, (m.pts[k - 1][1] + m.pts[k][1]) / 2], 'mid', 1.15);
          if (M.cen) {
            if (m.kind === 'circle' || m.kind === 'm_radius') consider(m.pts[0], 'cen', 1);
            else if (m.kind === 'ellipse' && m.rect) consider([(m.rect[0] + m.rect[2]) / 2, (m.rect[1] + m.rect[3]) / 2], 'cen', 1);
            else if (m.kind === 'arc' && m.pts.length >= 3) { const c = GP.geom.circle3(m.pts[0], m.pts[1], m.pts[2]); if (c) consider(c, 'cen', 1); }
          }
          if (precise && M.near && m.pts && m.pts.length > 1 && !['m_count'].includes(m.kind)) {
            const P = ['polygon', 'm_area', 'm_perimeter', 'm_volume'].includes(m.kind) ? m.pts.concat([m.pts[0]]) : GP.annotations.geomPoints(m);
            for (let k = 1; k < P.length; k++) consider(closest(p, P[k - 1], P[k]), 'on', 1.6, [P[k - 1][0], P[k - 1][1], P[k][0], P[k][1]]);
          }
        }
        if (M.end && this.draft && this.draft.pts) this.draft.pts.slice(0, -1).forEach(q => consider(q, 'end', 1));
        const segs = this.segsNear(i, p, tol);
        for (const g of segs) {
          const a = [g[0], g[1]], b = [g[2], g[3]], cv = g[4] || 0;
          if (M.end && (!cv || cv & 2)) consider(a, 'end', 1, g);
          if (M.end && (!cv || cv & 4)) consider(b, 'end', 1, g);
          if (M.mid && !cv) consider([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], 'mid', 1.15, g);
          const n = closest(p, a, b);
          if (from && precise && M.perp) {          // the foot of the perpendicular from the point already placed
            const f = foot(from, a, b), dn = GP.dist(p, n) * 1.05, tt = segParam(f, a, b);
            if (dn < tol * 0.6 && tt > -0.02 && tt < 1.02 && GP.dist(from, f) > 0.5 && (!best || dn < best.d)) best = { d: dn, p: f, type: 'perp', seg: g };
          }
          if (precise && M.near) consider(n, 'on', 1.6, g);
        }
        // where two of the drawing's lines cross
        if (M.int) {
          const near = segs.filter(g => distSeg(p, g) < tol).slice(0, 40);
          for (let x = 0; x < near.length; x++) for (let y = x + 1; y < near.length; y++) { const q = cross(near[x], near[y]); if (q) consider(q, 'int', 1, near[x]); }
        }
      }
      if (app.snapPage) {
        const b = this.doc.bounds(i);
        [[b[0], b[1]], [b[2], b[1]], [b[0], b[3]], [b[2], b[3]], [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2]].forEach(q => consider(q, 'end', 1));
      }
      if (!best) best = near;
      if (best) { this.snapMark = { p: best.p, type: best.type, seg: best.seg, page: i }; this._acquire(best, i); return best.p.slice(); }
      this.snapMark = null; this._acq0 = null;
      if (app.snapGrid) { const st = app.gridStep || 18; return [Math.round(p[0] / st) * st, Math.round(p[1] / st) * st]; }
      return p;
    }
    // ---- tracking: guide lines from the last point (polar angles) and from snap points the
    // cursor rested on (straight across and up and down from them), as in a CAD program ----
    /** A snap point the cursor rests on for a moment is "acquired" as a tracking point. */
    _acquire(b, i) {
      if (!this.app.otrack || b.type === 'on') { this._acq0 = null; return; }
      const now = performance.now(), a = this._acq0;
      if (a && a.page === i && GP.dist(a.p, b.p) < 1e-6) {
        if (!a.done && now - a.t > 350) {
          a.done = true;
          const L = (this.tracks = (this.tracks || []).filter(q => q.page === i && GP.dist(q.p, b.p) > 1e-6));
          L.push({ p: b.p.slice(), page: i }); if (L.length > 6) L.shift();
          this.redraw(i);
        }
      } else this._acq0 = { p: b.p.slice(), page: i, t: now };
    }
    clearTracks() { const pg = this.tracks && this.tracks[0] && this.tracks[0].page; this.tracks = []; this.guides = null; if (pg != null) this.redraw(pg); }
    /** Lay a free point onto a guide line: polar angles from `base`, and horizontal / vertical lines
     *  through acquired points; where two guides cross, their crossing. Sets this.guides. */
    track(p, i, base, objTracks = true) {
      this.guides = null;
      const app = this.app, z = this.view.zoom;
      // Already sitting on a snap point: the point is fixed and must not be nudged, but the guide is
      // still worth drawing - seeing the line run back to the point you started from (or one you
      // rested on) is how you know the two are in line. A tight tolerance, so it only claims a line
      // when there really is one.
      const fixed = !!this.snapMark;
      const tol = (fixed ? 0.75 : 7) / z;
      const rays = [];
      if (base && app.polar) {
        const inc = (GP.settings.get('polar_inc', 90) || 90) * Math.PI / 180;
        const ang = Math.atan2(-(p[1] - base[1]), p[0] - base[0]);
        const k = Math.round(ang / inc), a = k * inc;
        rays.push({ o: base, u: [Math.cos(a), -Math.sin(a)], fwd: true, kind: 'polar', ang: ((a * 180 / Math.PI) % 360 + 360) % 360 });
      }
      if (app.otrack && objTracks) for (const t of this.tracks || []) if (t.page === i) { rays.push({ o: t.p, u: [1, 0], kind: 'track', ang: 0 }, { o: t.p, u: [0, 1], kind: 'track', ang: 90 }); }
      const hits = [];
      for (const r of rays) {
        const d = [p[0] - r.o[0], p[1] - r.o[1]], t = d[0] * r.u[0] + d[1] * r.u[1];
        if (r.fwd && t <= 0) continue;
        const q = [r.o[0] + r.u[0] * t, r.o[1] + r.u[1] * t], dist = GP.dist(p, q);
        if (dist < tol) hits.push(Object.assign({ q, dist, t }, r));
      }
      if (!hits.length) return p;
      hits.sort((a, b) => a.dist - b.dist);
      if (fixed) {        // show the line, leave the point where the snap put it
        const sc0 = this.doc.scale(i), h = hits[0];
        this.guides = { page: i, lines: [{ o: h.o, p, u: h.u, kind: h.kind, ang: h.ang }], p,
          label: (h.kind === 'polar' ? tr('Polar') : tr('Tracking')) + ': ' + GP.measure.fmtLength(GP.dist(h.o, p) * sc0.f, sc0.unit) + ' < ' + (+h.ang.toFixed(1)) + '\u00b0' };
        return p;
      }
      let out = hits[0].q, used = [hits[0]];
      // two guides from different points: their crossing
      for (const h of hits.slice(1)) {
        if (GP.dist(h.o, hits[0].o) < 1e-6 && h.kind === hits[0].kind) continue;
        const x = GP.geom.lineX(hits[0].o, [hits[0].o[0] + hits[0].u[0], hits[0].o[1] + hits[0].u[1]], h.o, [h.o[0] + h.u[0], h.o[1] + h.u[1]]);
        if (x && GP.dist(x, p) < tol * 1.5) { out = x; used = [hits[0], h]; break; }
      }
      const sc = this.doc.scale(i);
      this.guides = { page: i, lines: used.map(h => ({ o: h.o, p: out, u: h.u, kind: h.kind, ang: h.ang })), p: out,
        label: used.length > 1 ? tr('Intersection') : (used[0].kind === 'polar' ? tr('Polar') : tr('Tracking')) + ': ' + GP.measure.fmtLength(GP.dist(used[0].o, out) * sc.f, sc.unit) + ' < ' + (+used[0].ang.toFixed(1)) + '\u00b0' };
      return out.slice();
    }
    /** The drawing line under a point (for Distance between lines). */
    lineAt(i, p) {
      const tol = 8 / this.view.zoom;
      let best = null, bd = tol;
      for (const g of this.segsNear(i, p, tol)) { const d = distSeg(p, g); if (d < bd) { bd = d; best = g; } }
      return best;
    }
    constrain(a, p, e) {
      if (!e || !e.shiftKey) {
        // Ortho: straight across or straight up and down (a snap point, when there is one, wins)
        const pi = this._pageOf != null ? this._pageOf : (this.draft ? this.draft.page : 0);
        // Guide lines now run while you draw any markup, not only inside a CAD command: rest the
        // cursor on a snap point and the line that lines up with it is drawn, so you can see the
        // straight run between two snap points before you commit to it.
        if (this.snapMark) { this.track(p, pi, a, true); return p; }
        if (!a) return this.track(p, pi, null, true);
        if (!this.app.ortho) return this.track(p, pi, a, true);
        this.guides = null;
        return Math.abs(p[0] - a[0]) >= Math.abs(p[1] - a[1]) ? [p[0], a[1]] : [a[0], p[1]];
      }
      const dx = p[0] - a[0], dy = p[1] - a[1], L = Math.hypot(dx, dy);
      const ang = Math.round(Math.atan2(dy, dx) / (Math.PI / 12)) * (Math.PI / 12);
      return [a[0] + L * Math.cos(ang), a[1] + L * Math.sin(ang)];
    }

    // ---- hit testing ----
    markupAt(i, p) {
      const list = this.doc.markups[i] || [], tol = this.tol();
      for (let k = list.length - 1; k >= 0; k--) if (!this.doc.layerOff(list[k]) && GP.annotations.hit(list[k], p, tol)) return list[k];
      return null;
    }
    handleAt(i, p) {
      if (this.view.selection.size !== 1) return null;           // grips only show on one markup
      const sel = this.view.selected();
      if (sel.length !== 1 || sel[0].page !== i || sel[0].locked) return null;
      const hs = this.handles(sel[0]), r = 6 / this.view.zoom;
      for (let k = 0; k < hs.length; k++) if (GP.dist(hs[k].p, p) <= r) return Object.assign({ m: sel[0] }, hs[k]);
      return null;
    }
    handles(m) {
      const Am = GP.annotations;
      if (Am.TEXT_KINDS.has(m.kind) || m.kind === 'ink' || m.kind === 'm_count') return this.boxHandles(m, m.kind === 'ink');
      if (m.kind === 'callout') return this.boxHandles(m, true, m.rect).concat([{ type: 'v', i: 0, p: m.pts[0] }]);
      if (m.pts && !m.rect) return m.pts.map((p, i) => ({ type: 'v', i, p }));
      return this.boxHandles(m, true, m.rect);
    }
    boxHandles(m, resizable, r) {
      if (!resizable) return [];
      r = r || GP.bboxOf(GP.annotations.allPoints(m));
      const cx = (r[0] + r[2]) / 2, cy = (r[1] + r[3]) / 2;
      return [[r[0], r[1]], [cx, r[1]], [r[2], r[1]], [r[2], cy], [r[2], r[3]], [cx, r[3]], [r[0], r[3]], [r[0], cy]].map((p, i) => ({ type: 'b', i, p, r }));
    }
    textLines(i) {
      if (!this._lines) this._lines = new Map();
      const key = i + ':' + (this.doc._ver || 0);
      if (this._lines.has(key)) return this._lines.get(key);
      const out = [];
      try {
        const js = JSON.parse(this.doc.stext(i).asJSON());
        for (const b of js.blocks || []) for (const l of b.lines || []) {
          const bb = l.bbox;
          out.push({ rect: [bb.x, bb.y, bb.x + bb.w, bb.y + bb.h], text: l.text, font: l.font || {}, x: l.x, y: l.y });
        }
      } catch (e) { }
      this._lines.set(key, out);
      return out;
    }
    textAt(i, p) { return this.textLines(i).find(l => GP.rectContains(l.rect, p, 1)); }
    /** For the mouse cursor only: don't stop to read a page's text while the mouse moves - read
     *  it when the app is idle and answer from it next time. */
    textAtReady(i, p) {
      const key = i + ':' + (this.doc._ver || 0);
      if (this._lines && this._lines.has(key)) return this.textAt(i, p);
      if (!this._lineRects) this._lineRects = new Map();
      const rk = i + ':' + (this.doc._cver || 0), have = this._lineRects.get(rk);
      if (Array.isArray(have)) return have.find(r => GP.rectContains(r, p, 1)) || null;
      if (have) return null;                                     // being read
      const R = GP.renderer;
      if (R && R.ok) { this._lineRects.set(rk, true); R.lines(this.doc, i).then(rects => this._lineRects.set(rk, rects || [])); return null; }
      if (!this._warming) {
        this._warming = true;
        const W = this.view.win || window, idle = W.requestIdleCallback || (f => W.setTimeout(f, 200));
        idle(() => { this._warming = false; try { this.textLines(i); } catch (e) { } }, { timeout: 1500 });
      }
      return null;
    }
    /** The page's text as runs with each character's box (see find_replace.js), cached. */
    pageRuns(i) {
      if (!this._runs) this._runs = new Map();
      const key = i + ':' + (this.doc._ver || 0) + ':' + (this.doc.mdoc && this.doc.mdoc.pointer);
      if (!this._runs.has(key)) { try { this._runs.set(key, GP.findReplace.runs(this.doc, i)); } catch (e) { this._runs.set(key, []); } }
      return this._runs.get(key);
    }
    runAt(i, p) { return GP.findReplace.runAt(this.pageRuns(i), p, 1); }
    /** Select characters [a, b) of a run (as Word shows a selection). */
    _selectChars(i, run, a, b) {
      const cs = run.chars.slice(a, b);
      if (!cs.length) return;
      const quads = mergeQuads(cs.map(c => c.box.slice()));
      const box = c => c.box;
      this.textSel = { page: i, quads, a: [box(cs[0])[0] + 0.1, (box(cs[0])[1] + box(cs[0])[3]) / 2], b: [box(cs[cs.length - 1])[2] - 0.1, (box(cs[cs.length - 1])[1] + box(cs[cs.length - 1])[3]) / 2], text: cs.map(c => c.c).join(''), run };
      this.redraw(i);
      this.app.status(tr('Selected text: Ctrl+C copies, F2 or right-click edits it'));
    }
    /** Double-click: the word under the point; triple-click: the whole line of text. */
    selectWordAt(i, p, line) {
      const run = this.runAt(i, p);
      if (!run) return false;
      if (line) { this._selectChars(i, run, 0, run.chars.length); return true; }
      let k = run.chars.findIndex(c => GP.rectContains(c.box, p, 0.5));
      if (k < 0) k = run.chars.reduce((best, c, j) => Math.abs((c.box[0] + c.box[2]) / 2 - p[0]) < Math.abs((run.chars[best].box[0] + run.chars[best].box[2]) / 2 - p[0]) ? j : best, 0);
      const word = ch => /[\p{L}\p{N}_@&'\-./#]/u.test(ch);
      if (!word(run.chars[k].c)) { this._selectChars(i, run, k, k + 1); return true; }
      let a = k, b = k + 1;
      while (a > 0 && word(run.chars[a - 1].c)) a--;
      while (b < run.chars.length && word(run.chars[b].c)) b++;
      while (b - 1 > a && /[.,;:'\-/]/.test(run.chars[b - 1].c)) b--;            // not the full stop after it
      this._selectChars(i, run, a, b);
      return true;
    }

    // ---- overlay (draft shapes, handles, text selection, flash) ----
    overlay(i) {
      let s = GP.dfill ? GP.dfill.overlay(this.view, i) : '';
      const z = this.view.zoom;
      if (this.hoverRun && this.hoverRun.page === i && this.tool === 'edittext') { const r = GP.findReplace.box(this.hoverRun); s += `<rect x="${r[0] - 2}" y="${r[1] - 2}" width="${r[2] - r[0] + 4}" height="${r[3] - r[1] + 4}" fill="#7f9330" fill-opacity="0.08" stroke="#657326" stroke-width="${1 / z}" stroke-dasharray="${3 / z} ${2 / z}" pointer-events="none"/>`; }
      if (this.textSel && this.textSel.page === i)
        s += this.textSel.quads.map(q => `<rect x="${q[0]}" y="${q[1]}" width="${q[2] - q[0]}" height="${q[3] - q[1]}" fill="#7f9330" fill-opacity="0.3" pointer-events="none"/>`).join('');
      const d = this.draft;
      if (d && d.page === i) {
        if (d.preview) s += `<g opacity="0.85" pointer-events="none">${GP.annotations.svg(d.preview, { scale: this.doc.scaleFor(d.preview) })}</g>`;
        if (d.box) { const r = GP.normRect(d.box), ec = ['eraser', 'erasecontent'].includes(d.kind) ? '#d93025' : '#7f9330'; s += `<rect x="${r[0]}" y="${r[1]}" width="${r[2] - r[0]}" height="${r[3] - r[1]}" fill="${ec}" fill-opacity="0.08" stroke="${ec}" stroke-width="${1 / z}" stroke-dasharray="${4 / z} ${3 / z}" pointer-events="none"/>`; }
        // a callout is a box on a leader: show the leader, and ring the point it will be fixed to,
        // so you can see what you are pointing at before you let go
        if (d.kind === 'callout' && d.pts && d.box) {
          const r = GP.normRect(d.box), a = d.pts[0];
          const cx = GP.clamp(a[0], r[0], r[2]), cy = GP.clamp(a[1], r[1], r[3]);
          const col = (GP.annotations.style('callout') || {}).stroke || '#d00000';
          s += `<path d="M${a[0]} ${a[1]}L${cx} ${cy}" stroke="${col}" stroke-width="${1.4 / z}" fill="none" pointer-events="none"/>`;
          s += `<circle cx="${a[0]}" cy="${a[1]}" r="${4 / z}" fill="none" stroke="${col}" stroke-width="${1.4 / z}" pointer-events="none"/>`;
          s += `<path d="M${a[0] - 7 / z} ${a[1]}H${a[0] + 7 / z}M${a[0]} ${a[1] - 7 / z}V${a[1] + 7 / z}" stroke="${col}" stroke-width="${1 / z}" stroke-opacity="0.6" pointer-events="none"/>`;
        }
      }
      // what the pointer is over: a soft outline and a word about what a click or a drag will do
      const hv = this.hoverMk;
      if (hv && hv.page === i && this.tool === 'select' && !this.view.selection.has(hv.id) && !this._tracking) {
        const m = this.doc.find(hv.id);
        if (m) {
          const bb = GP.annotations.bbox(m), pad = 2 / z;
          s += `<rect class="mk-hover" x="${bb[0] - pad}" y="${bb[1] - pad}" width="${bb[2] - bb[0] + pad * 2}" height="${bb[3] - bb[1] + pad * 2}" fill="#1a73e8" fill-opacity="0.06" stroke="#1a73e8" stroke-width="${1.2 / z}" stroke-dasharray="${5 / z} ${3 / z}" pointer-events="none"/>`;
          if (hv.at && GP.settings.get('hover_tip', true)) {
            const what = m.subject || GP.annotations.LABELS[m.kind] || m.kind;
            s += tipSvg([hv.at[0], hv.at[1] + 16 / z], what + ' \u2014 ' + tr('click to select, drag to move'), z);
          }
        }
      }
      // the selection boxes as one path (thousands of separate dashed boxes are slow to paint)
      let boxes = '';
      const single = this.view.selection.size === 1;
      for (const m of this.view.selected()) {
        if (m.page !== i) continue;
        const b = GP.annotations.bbox(m);
        boxes += `M${b[0]} ${b[1]}H${b[2]}V${b[3]}H${b[0]}Z`;
        if (single && !m.locked) {
          const F = GP.cursorFx ? GP.cursorFx.get() : { handleSize: 7, selColor: '#657326' }, hs = F.handleSize / z;
          for (const h of this.handles(m)) s += `<rect x="${h.p[0] - hs / 2}" y="${h.p[1] - hs / 2}" width="${hs}" height="${hs}" fill="#fff" stroke="${F.selColor}" stroke-width="${1.2 / z}" pointer-events="none"/>`;
        }
      }
      if (boxes) s += `<path d="${boxes}" fill="none" stroke="${GP.cursorFx ? GP.cursorFx.get().selColor : '#657326'}" stroke-width="${1 / z}" ${this.view.selection.size > 300 ? '' : `stroke-dasharray="${3 / z} ${2 / z}"`} pointer-events="none"/>`;
      if (this.between && this.between.page === i) { const g = this.between.seg; s += `<line x1="${g[0]}" y1="${g[1]}" x2="${g[2]}" y2="${g[3]}" stroke="#1a73e8" stroke-width="${1 / z}" stroke-opacity="0.9" pointer-events="none"/>`; }
      if (this.between && this.between.page === i && this.snapMark && this.snapMark.page === i && this.tool === 'm_between') { const a = this.between.a, q = this.snapMark.p; s += `<line x1="${a[0]}" y1="${a[1]}" x2="${q[0]}" y2="${q[1]}" stroke="#d93025" stroke-width="${1.2 / z}" stroke-dasharray="${4 / z} ${3 / z}" pointer-events="none"/>`; }
      if (this.app.cad) s += this.app.cad.overlay(i, z, this.doc.scale(i));
      if (this.snapMark && this.snapMark.page === i) s += snapSvg(this.snapMark, z);
      // Tracking: the points the cursor rested on. These used to stay painted on the sheet, so a page
      // of markups ended up littered with green crosses long after they were any use. Now one shows
      // only while the cursor is on it, or while a guide line is running through it, and it is a
      // small thin cross rather than a dot.
      {
        const live = new Set();
        if (this.guides && this.guides.page === i) for (const l of this.guides.lines) live.add(l.o[0].toFixed(3) + ',' + l.o[1].toFixed(3));
        const at = this.hoverAt && this.hoverAt.page === i ? this.hoverAt.p : null;
        for (const t of this.tracks || []) {
          if (t.page !== i) continue;
          const shown = live.has(t.p[0].toFixed(3) + ',' + t.p[1].toFixed(3)) || (at && GP.dist(at, t.p) * z < 14);
          if (!shown) continue;
          const a = 3.5 / z;
          s += `<path class="snap-track" d="M${t.p[0] - a} ${t.p[1]}H${t.p[0] + a}M${t.p[0]} ${t.p[1] - a}V${t.p[1] + a}" stroke="#2e9d4b" stroke-width="${0.7 / z}" pointer-events="none"/>`;
        }
      }
      const G = this.guides;
      if (G && G.page === i) {
        for (const l of G.lines) { const far = 4000; const a = [l.o[0] - (l.kind === 'polar' ? 0 : l.u[0] * far), l.o[1] - (l.kind === 'polar' ? 0 : l.u[1] * far)], b = [G.p[0] + l.u[0] * far * (Math.sign((G.p[0] - l.o[0]) * l.u[0] + (G.p[1] - l.o[1]) * l.u[1]) || 1), G.p[1] + l.u[1] * far * (Math.sign((G.p[0] - l.o[0]) * l.u[0] + (G.p[1] - l.o[1]) * l.u[1]) || 1)]; s += `<line x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}" stroke="#2e9d4b" stroke-width="${0.6 / z}" stroke-dasharray="${6 / z} ${4 / z}" pointer-events="none"/>`; }
        s += `<path d="M${G.p[0] - 4 / z} ${G.p[1] - 4 / z}L${G.p[0] + 4 / z} ${G.p[1] + 4 / z}M${G.p[0] + 4 / z} ${G.p[1] - 4 / z}L${G.p[0] - 4 / z} ${G.p[1] + 4 / z}" stroke="#2e9d4b" stroke-width="${0.8 / z}" pointer-events="none"/>`;
        s += tipSvg(G.p, G.label, z);
      } else if (this.snapMark && this.snapMark.page === i && SNAPNAME[this.snapMark.type]) s += tipSvg(this.snapMark.p, SNAPNAME[this.snapMark.type](), z);
      if (this.flashRect && this.flashRect.page === i) { const r = this.flashRect.r; s += `<rect class="flash" x="${r[0] - 3}" y="${r[1] - 3}" width="${r[2] - r[0] + 6}" height="${r[3] - r[1] + 6}" fill="#ffeb3b" fill-opacity="0.35" stroke="#f57c00" stroke-width="${2 / z}" pointer-events="none"/>`; }
      if (this.app.searchHits && this.app.searchHits.doc === this.doc)
        for (const h of this.app.searchHits.hits) if (h.page === i) s += `<rect x="${h.r[0]}" y="${h.r[1]}" width="${h.r[2] - h.r[0]}" height="${h.r[3] - h.r[1]}" fill="${h.current ? '#ff9800' : '#ffeb3b'}" fill-opacity="0.45" pointer-events="none"/>`;
      if (this.tool === 'link' || this.app.showLinks) {
        try { for (const l of this.doc.links(i)) { const r = l.getBounds(); s += `<rect x="${r[0]}" y="${r[1]}" width="${r[2] - r[0]}" height="${r[3] - r[1]}" fill="#1a73e8" fill-opacity="0.08" stroke="#1a73e8" stroke-width="${1 / z}" pointer-events="none"/>`; } } catch (e) { }
      }
      if (this.app.hlFields) {
        try { for (const w of this.doc.page(i).getWidgets()) { const r = w.getBounds(); s += `<rect x="${r[0]}" y="${r[1]}" width="${r[2] - r[0]}" height="${r[3] - r[1]}" fill="#6fa8ff" fill-opacity="0.25" pointer-events="none"/>`; } } catch (e) { }
      }
      return s;
    }
    redraw(i) { this.view.drawMarkups(i); }
    flash(i, r) {
      this.flashRect = { page: i, r };
      this.redraw(i);
      clearTimeout(this._ft);
      this._ft = setTimeout(() => { this.flashRect = null; this.redraw(i); }, 1400);
    }

    // ---- mouse ----
    hover(e, pg) {
      const p = this.toPage(e, pg);
      GP.emit('cursor', this.view, pg.i, p);
      if (this.app.cad && this.app.cad.busy()) { pg.div.style.cursor = 'crosshair'; this.app.cad.move(e, pg, p); return; }
      const t = this.tool;
      let cur = 'default';
      let over = null;
      if (t === 'hand') cur = this._panning ? 'grabbing' : 'grab';
      else if (t === 'select') {
        const h = this.handleAt(pg.i, p);
        over = h ? null : this.markupAt(pg.i, p);
        if (h) cur = 'crosshair';
        else if (over) cur = 'move';
        else if (this.linkAt(pg.i, p) || this.widgetAt(pg.i, p)) cur = 'pointer';
        else if (this.textAtReady(pg.i, p)) cur = 'text';
      } else if (TEXT_SEL.has(t) || t === 'edittext' || t === 'addtext') cur = 'text';
      // Redact does both: it blacks out words where there are words, and an area of the drawing
      // where there are none, so it says which one it is about to do
      else if (t === 'redact') cur = this.textAtReady(pg.i, p) ? 'text' : 'crosshair';
      // the highlighter too: over the PDF's text it selects text (only the part dragged across);
      // elsewhere it draws freehand (Alt held: always freehand)
      else if (t === 'ink_hl') cur = !e.altKey && this.textAtReady(pg.i, p) ? 'text' : 'crosshair';
      else cur = 'crosshair';
      // The markup under the pointer lights up and says what a click or a drag would do, so you can
      // tell what you are about to take hold of before you take hold of it.
      {
        const id = over ? over.id : null;
        const had = this.hoverMk && this.hoverMk.id;
        if (id !== had) {
          const was = this.hoverMk;
          this.hoverMk = over ? { id, page: pg.i, at: p } : null;
          if (was && was.page !== pg.i) this.redraw(was.page);
          this.redraw(pg.i);
        } else if (this.hoverMk) {
          const moved = !this.hoverMk.at || Math.hypot(p[0] - this.hoverMk.at[0], p[1] - this.hoverMk.at[1]) * this.view.zoom > 6;
          this.hoverMk.at = p;
          if (moved) this.redraw(pg.i);                 // the little label follows the pointer
        }
      }
      // which text a click would edit (bookkeeping: it must not undo the cursor chosen above)
      if (t === 'edittext') {
        const run = this.runAt(pg.i, p) || null;
        if (run !== this.hoverRun) { const was = this.hoverRun; this.hoverRun = run; if (was && was.page !== pg.i) this.redraw(was.page); this.redraw(pg.i); }
      } else if (this.hoverRun) { const was = this.hoverRun; this.hoverRun = null; this.redraw(was.page); }
      pg.div.style.cursor = cur;
      this.hoverAt = { page: pg.i, p };          // which tracking point, if any, the cursor is on
      // the CAD crosshair hides the mouse pointer to draw its own, so it has to stand down whenever
      // the I-beam is what should be showing
      const ibeam = cur === 'text';
      if (!!this.app.textCursor !== ibeam) { this.app.textCursor = ibeam; if (GP.cursorFx) GP.cursorFx.refresh(this.view); }
      if (this.draft && this.draft.page === pg.i && this.draft.mode === 'two') {
        const d = this.draft, q = d.kind === 'circle' ? this.snap(p, pg.i, e, d.pts[0]) : this.constrain(d.pts[0], this.snap(p, pg.i, e, d.pts[0]), e);
        d.pts[1] = q;
        d.preview = GP.annotations.create(d.kind === 'm_calibrate' ? 'line' : d.kind, pg.i, { pts: d.pts.slice() });
        this.redraw(pg.i);
        return;
      }
      if (!this.draft && SNAPPY.has(t)) {             // show what a click would snap to before clicking
        const was = this.snapMark;
        if (t === 'm_between') {
          const g = this.lineAt(pg.i, p), B = this.between && this.between.page === pg.i;
          this.snapMark = g ? { p: B ? GP.geom.foot(this.between.a, [g[0], g[1]], [g[2], g[3]]) : GP.geom.closest(p, [g[0], g[1]], [g[2], g[3]]), type: B ? 'perp' : 'on', seg: g, page: pg.i } : null;
        }
        else this.snap(p, pg.i, e);
        if (was || this.snapMark) { if (was && was.page !== pg.i) this.redraw(was.page); this.redraw(pg.i); }
      }
      if (this.draft && this.draft.page === pg.i && this.draft.mode === 'poly') {
        const d = this.draft, last = d.pts[d.pts.length - 1];
        const q = this.constrain(d.pts[d.pts.length - 2] || last, this.snap(p, pg.i, e), e);
        d.pts[d.pts.length - 1] = q;
        this._updatePreview();
        this.redraw(pg.i);
      }
    }
    linkAt(i, p) { try { return this.doc.links(i).find(l => GP.rectContains(l.getBounds(), p)); } catch (e) { return null; } }
    widgetAt(i, p) { try { return this.doc.page(i).getWidgets().find(w => GP.rectContains(w.getBounds(), p)); } catch (e) { return null; } }

    down(e, pg) {
      if (this.app.inlineEditor && e.target.closest('.inline-editor')) return;
      const t = this.tool, i = pg.i;
      this.view.el.focus({ preventScroll: true });
      // middle button / CAD mouse / hand tool: pan
      // clicking the page takes the keyboard back from the command line and the fields beside the cursor
      const ae = document.activeElement;
      if (ae && ae !== this.view.el && ae.closest && ae.closest('.cad-cmd, .cad-dyn, .qat, .ribbon, .toolbar')) this.view.el.focus({ preventScroll: true });
      if (e.button === 1 || (e.button === 0 && (t === 'hand' || this.app.spaceDown))) { if (this.app.spaceDown) this.app.spacePanned = true; this._pan(e); return; }
      if (e.button !== 0) return;
      e.preventDefault();
      // Clicking away from a text box being typed in finishes it, and does nothing else. Without
      // this the same click drew a second, empty box on top of the first.
      if (this.app.inlineEditor && !this.app.inlineEditor.contains(e.target) && e.target !== this.app.inlineEditor) {
        const ed = this.app.inlineEditor;
        ed.blur();
        if (document.activeElement === ed) ed.dispatchEvent(new Event('blur'));
        this.view.el.focus({ preventScroll: true });
        return;
      }
      // count clicks ourselves (pointer events don't): double and triple clicks select words and lines
      const now = Date.now(), lc = this._lastClick;
      this.clicks = lc && now - lc.t < 450 && Math.hypot(e.clientX - lc.x, e.clientY - lc.y) < 5 ? lc.n + 1 : 1;
      this._lastClick = { t: now, x: e.clientX, y: e.clientY, n: this.clicks };
      const raw = this.toPage(e, pg);
      if (this.app.cad && this.app.cad.busy()) return this.app.cad.down(e, pg, raw);
      if (t === 'select') return this._selectDown(e, pg, raw);
      if (t === 'eraser') return this._eraserDown(e, pg, raw);
      if (TEXT_SEL.has(t) || t === 'redact') {
        if (t === 'redact' && !this.textAt(i, raw)) return this._boxDrag(e, pg, raw, 'redactbox');
        return this._textDrag(e, pg, raw, t);
      }
      if (this.draft && this.draft.mode === 'two') return this._finishTwo(this.draft.pts[1]);
      if (t === 'm_between') return this._between(i, raw);
      if (t === 'm_room' || t === 'dfill') return this._click(t, i, raw, e);
      const p = this.snap(raw, i, e);
      if (CLICK.has(t)) return this._click(t, i, p, e);
      if (RECT_DRAG.has(t)) return this._boxDrag(e, pg, p, t);
      if (TWO_PT.has(t)) return this._twoDrag(e, pg, p, t);
      if (POLY.has(t) || THREE.has(t)) return this._polyClick(e, pg, p, t);
      if (t === 'ink_hl' && !e.altKey && this.textAt(i, raw)) return this._textDrag(e, pg, raw, 'highlight', undefined, 'ink_hl');      // on text: highlight just the text dragged across
      if (t === 'ink' || t === 'ink_hl') return this._ink(e, pg, p, t === 'ink_hl');
      if (t === 'lasso') return this._lasso(e, pg, p);
    }
    dbl(e, pg) {
      if (this.app.cad && this.app.cad.busy()) return;
      const p = this.toPage(e, pg), t = this.tool;
      if (this.draft && this.draft.mode === 'poly') { this.finishPoly(); return; }
      if (t === 'select') {
        const m = this.markupAt(pg.i, p);
        if (m) {
          if (['textbox', 'date', 'callout', 'note', 'comment'].includes(m.kind)) this.editText(m);
          else if (m.kind === 'stamp' && GP.stamps.formFields(m.props.label || '')) this.app.fillFormStamp(m);
          else if (m.kind === 'attach' && m.props.fileData) GP.download(GP.dataURLtoBytes(m.props.fileData), m.props.fileName || 'file');
          else this.app.showProperties(true);
        }
      }
    }
    context(e, pg) {
      e.preventDefault();
      if (this.app.cad && this.app.cad.busy()) { this.app.cad.enter(); return; }
      if (this.draft && this.draft.mode === 'poly') { this.finishPoly(); return; }
      const p = this.toPage(e, pg), m = this.markupAt(pg.i, p);
      if (m && !this.view.selection.has(m.id)) this.view.select([m.id]);
      this.app.markupMenu(e.clientX, e.clientY, m, pg.i, p);
    }

    _pan(e) {
      const el = this.view.el, sx = e.clientX, sy = e.clientY, l0 = el.scrollLeft, t0 = el.scrollTop;
      this._panning = true;
      const mv = ev => { el.scrollLeft = l0 - (ev.clientX - sx); el.scrollTop = t0 - (ev.clientY - sy); };
      const W = this.view.win || window;
      const up = () => { this._panning = false; W.removeEventListener('pointermove', mv); W.removeEventListener('pointerup', up); };
      W.addEventListener('pointermove', mv); W.addEventListener('pointerup', up);
      e.preventDefault();
    }
    _track(onMove, onUp) {
      // the mouse moves are handled at most once a frame, with the latest position: with thousands of
      // markups a move can take longer than the next one takes to arrive, and they must not pile up
      const W = this.view.win || window;
      let last = null, raf = 0;
      const run = () => { raf = 0; const ev = last; last = null; if (ev) onMove(ev); };
      const mv = ev => { last = ev; if (!raf) raf = W.requestAnimationFrame(run); };
      const up = ev => {
        W.removeEventListener('pointermove', mv); W.removeEventListener('pointerup', up);
        if (raf) { W.cancelAnimationFrame(raf); raf = 0; }
        if (last) run();
        this._tracking = false;
        onUp(ev);
      };
      this._tracking = true;
      W.addEventListener('pointermove', mv); W.addEventListener('pointerup', up);
    }
    _pgPoint(ev, i) { const pg = this.view.pages[i]; return this.toPage(ev, pg); }

    // ---- select tool ----
    _selectDown(e, pg, p) {
      const i = pg.i;
      const h = this.handleAt(i, p);
      if (h) return this._handleDrag(e, i, h);
      const m = this.markupAt(i, p);
      if (m) {
        if (e.ctrlKey || e.metaKey) { if (this.view.selection.has(m.id)) { this.view.selection.delete(m.id); this.view.select([...this.view.selection]); } else this.view.select([m.id], true); return; }
        if (!this.view.selection.has(m.id)) this.view.select([m.id]);
        // the reading of a measurement moves on its own, leaving a leader behind it
        const lb = GP.annotations.labelBoxes[m.id];
        if (GP.annotations.isMeasure(m.kind) && m.kind !== 'm_count' && lb && GP.rectContains(lb, p, 0) && !m.locked) return this._labelDrag(e, i, m, p);
        return this._moveDrag(e, i, p);
      }
      const w = this.widgetAt(i, p);
      if (w) return this.app.forms.activate(this.view, i, w);
      const l = this.linkAt(i, p);
      if (l) return this._followLink(l);
      if (this.textAt(i, p) || this.runAt(i, p)) {
        this.view.select([]);
        if (this.clicks >= 2 && this.selectWordAt(i, p, this.clicks >= 3)) return;              // double / triple click, as in Word
        if (e.shiftKey && this.textSel && this.textSel.page === i) return this._textDrag(e, pg, this.textSel.a, 'select', p);   // Shift+click extends
        return this._textDrag(e, pg, p, 'select');
      }
      // rubber band
      this.view.select([]);
      this.textSel = null;
      const d = this.draft = { page: i, box: [p[0], p[1], p[0], p[1]] };
      this._track(ev => { const q = this._pgPoint(ev, i); d.box[2] = q[0]; d.box[3] = q[1]; this.view.drawOverlay(i); }, () => {
        const r = GP.normRect(d.box);
        this.draft = null;
        const ids = (this.doc.markups[i] || []).filter(m2 => !this.doc.layerOff(m2) && GP.rectsIntersect(GP.annotations.bbox(m2), r)).map(m2 => m2.id);
        this.view.select(ids);
      });
    }
    _followLink(l) {
      try {
        if (l.isExternal()) { if (confirm(tr('Open this link?') + '\n' + l.getURI())) window.open(l.getURI(), '_blank', 'noopener'); }
        else {
          const d = this.doc.mdoc.resolveLinkDestination(l);
          if (d.page < 0) return;
          if ((d.type === 'FitR' || d.type === 'XYZ') && isFinite(d.x) && isFinite(d.y) && (d.x || d.y)) this.view.showDetail(d.page, [d.x, d.y, d.x + (d.width || 0), d.y + (d.height || 0)]);
          else this.view.gotoPage(d.page);
        }
      } catch (err) { console.warn(err); }
    }
    _moveDrag(e, i, p0) {
      const sel = this.view.selected().filter(m => !m.locked);
      if (!sel.length) return;
      // in a Studio session, a markup somebody else is moving is held for them
      if (GP.studio && GP.studio.readOnly && GP.studio.readOnly()) return this.app.status(GP.tr('You are in this room to look, not to mark up. Ask the host to change that.'));
      if (GP.studioLive && !GP.studioLive.mayEdit(this.app, sel)) return;
      const orig = sel.map(m => GP.annotations.clone(m));
      let moved = false, held = false, dx = 0, dy = 0;
      // many markups: slide what is drawn (one transform each) and move the markups themselves on release
      const BIG = 150, pg = this.view.pages[i];
      const els = sel.length > BIG && pg && pg.svg ? [...pg.svg.querySelectorAll(':scope > g.mk.sel')].concat([...pg.svg.querySelectorAll(':scope > g.ovl')]) : null;
      const place = () => sel.forEach((m, k) => { const o = GP.annotations.clone(orig[k]); GP.annotations.move(o, dx, dy); Object.assign(m, o); });
      this._track(ev => {
        const q = this._pgPoint(ev, i);
        dx = q[0] - p0[0]; dy = q[1] - p0[1];
        if (ev.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
        if (!moved && Math.hypot(dx, dy) * this.view.zoom < 3) { dx = dy = 0; return; }
        if (!moved) { this.doc.pushUndo(tr('Move')); moved = true; }
        if (!held) { held = true; GP.studioLive && GP.studioLive.holding(sel.map(x => x.id)); }
        if (els) { const t = `translate(${dx} ${dy})`; for (const el of els) el.setAttribute('transform', t); return; }
        place();
        this.view.redrawSome(i, sel);
      }, () => {
        if (held) GP.studioLive && GP.studioLive.holding(null);
        if (!moved) return;
        if (els) place();
        this.doc.updateMarkups(sel);
      });
    }
    _handleDrag(e, i, h) {
      const m = h.m, orig = GP.annotations.clone(m), x0 = e.clientX, y0 = e.clientY;
      if (GP.studio && GP.studio.readOnly && GP.studio.readOnly()) return;
      if (GP.studioLive && !GP.studioLive.mayEdit(this.app, [m])) return;
      let started = false;
      this._track(ev => {
        if (!started && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 3) return;      // (a click, not a drag: a hot grip)
        let q = this.snap(this._pgPoint(ev, i), i, ev);
        if (!started) { this.doc.pushUndo(tr('Change')); started = true; GP.studioLive && GP.studioLive.holding([m.id]); }
        const o = GP.annotations.clone(orig);
        if (h.type === 'v') {
          if (m.kind === 'callout') o.pts[0] = q; else { const prev = o.pts[h.i - 1] || o.pts[h.i + 1]; o.pts[h.i] = prev ? this.constrain(prev, q, ev) : q; }
        } else {
          const r = h.r.slice();
          const idx = h.i;
          if ([0, 6, 7].includes(idx)) r[0] = q[0];
          if ([2, 3, 4].includes(idx)) r[2] = q[0];
          if ([0, 1, 2].includes(idx)) r[1] = q[1];
          if ([4, 5, 6].includes(idx)) r[3] = q[1];
          if (ev.shiftKey || ['stamp', 'image'].includes(m.kind)) {     // keep the aspect ratio
            const ar = (h.r[2] - h.r[0]) / ((h.r[3] - h.r[1]) || 1);
            const w = r[2] - r[0];
            if ([0, 6].includes(idx)) r[3] = r[1] + Math.abs(w) / ar * Math.sign(r[3] - r[1] || 1);
            else r[3] = r[1] + w / ar;
          }
          const nr = GP.normRect(r);
          if (m.kind === 'callout') { o.rect = nr; }
          else if (o.rect && !o.pts) GP.annotations.resize(o, GP.normRect(h.r), nr), o.rect = nr;
          else GP.annotations.resize(o, GP.normRect(h.r), nr);
        }
        Object.assign(m, o);
        this.view.redrawSome(i, [m]);
      }, () => {
        // Narrowing a text box rewraps its words, which can need more lines than the box now has:
        // it grows so nothing written in it is pushed out of sight.
        if (started && m.text) GP.annotations.fitBox(m);
        if (started) { GP.studioLive && GP.studioLive.holding(null); this.doc.updateMarkups([m]); }
        else if (this.app.cad && GP.settings.get('cad_grips', true) && GP.Cad.pathOf(m)) this.app.cad.grip(m, h, i);   // a hot grip, as in CAD
      });
    }

    /** Drag a measurement's reading away from the measurement. It keeps a leader back to where it
     *  belongs, so a reading moved into clear space still says what it is measuring. Dropping it
     *  back on the measurement puts it on the line again, turned to match, as a dimension reads. */
    _labelDrag(e, i, m, p0) {
      const start = ((m.props.loff && m.props.loff.slice()) || [0, 0]);
      const z0 = this.view.zoom;
      let started = false;
      this._track(ev => {
        const p = this._pgPoint(ev, i);
        const off = [start[0] + (p[0] - p0[0]), start[1] + (p[1] - p0[1])];
        if (!started && Math.hypot(off[0] - start[0], off[1] - start[1]) * z0 < 3) return;   // a click, not a drag
        if (!started) { this.doc.pushUndo(tr('Move the reading')); started = true; GP.studioLive && GP.studioLive.holding([m.id]); }
        // dropped back where it started: back on the measurement, turned with it
        const snapBack = Math.hypot(off[0], off[1]) * z0 < 8;
        if (snapBack) delete m.props.loff; else m.props.loff = off;
        m.modified = new Date().toISOString();
        this.redraw(i);
      }, () => {
        if (started) { GP.studioLive && GP.studioLive.holding(null); this.doc.updateMarkups([m]); }
      });
    }

    // ---- text selection (the PDF engine's own stext.highlight / copy) ----
    /** The characters of a page's text, for the markup tools' whole-character selection. */
    _chars(i, st) {
      if (this._charCache && this._charCache.st === st) return this._charCache.list;
      const list = [];
      try { st.walk({ onChar(c, o, f, s, q) { if (!/\s/.test(c)) list.push({ q, b: [Math.min(q[0], q[2], q[4], q[6]), Math.min(q[1], q[3], q[5], q[7]), Math.max(q[0], q[2], q[4], q[6]), Math.max(q[1], q[3], q[5], q[7])] }); } }); } catch (err) { }
      this._charCache = { st, list };
      return list;
    }
    /** A markup tool's text selection takes every character the drag starts or ends on, whole (a
     *  plain text selection follows the usual rule: a character counts once you are past its middle). */
    _hlQuads(i, st, a, b, whole) {
      const H = (x, y) => st.highlight(x, y);
      if (!whole) return { quads: H(a, b), a, b };
      const at = p => this._chars(i, st).find(c => p[0] >= c.b[0] && p[0] <= c.b[2] && p[1] >= c.b[1] && p[1] <= c.b[3] && (!GP.pointInPoly || GP.pointInPoly(p, [[c.q[0], c.q[1]], [c.q[2], c.q[3]], [c.q[6], c.q[7]], [c.q[4], c.q[5]]])));
      const ends = (p, c) => { if (!c) return [p]; const q = c.q, L = [(q[0] + q[4]) / 2, (q[1] + q[5]) / 2], R = [(q[2] + q[6]) / 2, (q[3] + q[7]) / 2], f = t => [L[0] + (R[0] - L[0]) * t, L[1] + (R[1] - L[1]) * t]; return [f(0.05), f(0.95)]; };
      const ca = at(a), cb = at(b);
      if (!ca && !cb) return { quads: H(a, b), a, b };
      let best = null, area = -1;
      for (const x of ends(a, ca)) for (const y of ends(b, cb)) {
        const qs = H(x, y), ar = qs.reduce((s2, Q) => s2 + Math.hypot(Q[2] - Q[0], Q[3] - Q[1]) * Math.hypot(Q[4] - Q[0], Q[5] - Q[1]), 0);
        if (ar > area) { area = ar; best = { quads: qs, a: x, b: y }; }
      }
      return best;
    }
    _textDrag(e, pg, p, tool, to, from) {
      const i = pg.i, st = this.doc.stext(i), whole = tool !== 'select';
      this.textSel = { page: i, quads: [], a: p, b: to || p };
      if (to) { try { const h = this._hlQuads(i, st, p, to, whole); this.textSel.ends = [h.a, h.b]; this.textSel.quads = h.quads.map(Q => GP.bboxOf([[Q[0], Q[1]], [Q[2], Q[3]], [Q[4], Q[5]], [Q[6], Q[7]]])); } catch (err) { } }
      this._track(ev => {
        const q = this._pgPoint(ev, i);
        if (!to && Math.hypot(q[0] - p[0], q[1] - p[1]) * this.view.zoom < 2) return;     // a plain click is not a selection
        this.textSel.b = q;
        try { const h = this._hlQuads(i, st, p, q, whole); this.textSel.ends = [h.a, h.b]; this.textSel.quads = h.quads.map(Q => GP.bboxOf([[Q[0], Q[1]], [Q[2], Q[3]], [Q[4], Q[5]], [Q[6], Q[7]]])); } catch (err) { }
        this.redraw(i);
      }, () => {
        const sel = this.textSel;
        if (!sel.quads.length) {
          this.textSel = null; this.redraw(i);
          const dragged = Math.hypot(sel.b[0] - sel.a[0], sel.b[1] - sel.a[1]) * this.view.zoom >= 2;
          // dragged across the drawing with a text tool and caught nothing: say why, instead of
          // appearing to do nothing at all
          if (tool !== 'select' && dragged) this.app.status(tr('{t} works on text in the PDF, and there is none there. For a mark on the drawing itself use a Rectangle, Cloud or Pen.').replace('{t}', GP.annotations.LABELS[tool] || tool));
          if (tool !== 'select' && !dragged) this.app.leaveTool(this.view, i, p);
          return;
        }
        let text = '';
        try { const en = whole && sel.ends ? sel.ends : [sel.a, sel.b]; text = st.copy(en[0], en[1]); } catch (err) { }
        sel.text = text;
        if (tool === 'select') { this.app.status(tr('Selected text: Ctrl+C copies')); return; }
        this.textSel = null;
        const quads = mergeQuads(sel.quads);
        if (tool === 'redact') {
          const m = GP.annotations.create('redact', i, { quads: null, rect: GP.bboxOf(quads.flatMap(q => [[q[0], q[1]], [q[2], q[3]]])) });
          m.props.quads = quads; m.text = text;
          // one mark per line
          quads.forEach(q => this.doc.addMarkup(GP.annotations.create('redact', i, { rect: q, text }), tr('Mark for redaction')));
          return;
        }
        const m = GP.annotations.create(tool, i, { quads });
        m.props.selected_text = text;
        if (from === 'ink_hl') m.props.stroke = GP.annotations.style('ink_hl').stroke || m.props.stroke;     // the highlighter's own colour
        this.doc.addMarkup(m);
        if (tool === 'comment') { this.view.select([m.id]); this.editText(m); }
      });
    }
    copySelectedText() { return this.textSel && this.textSel.text; }

    /** Eraser: click a markup to delete it, or drag a box to delete every markup in it. */
    _eraserDown(e, pg, p) {
      const i = pg.i, d = this.draft = { page: i, box: [p[0], p[1], p[0], p[1]], kind: 'eraser' };
      this._track(ev => { const q = this._pgPoint(ev, i); d.box[2] = q[0]; d.box[3] = q[1]; this.view.drawOverlay(i); }, () => {
        this.draft = null;
        const r = GP.normRect(d.box);
        if ((r[2] - r[0]) * this.view.zoom < 4 && (r[3] - r[1]) * this.view.zoom < 4) {
          const m = this.markupAt(i, p); if (m) this.doc.removeMarkups([m.id], tr('Delete'));
          this.redraw(i); return;
        }
        const ids = GP.commands.markupsInArea(this.doc, i, r).map(m => m.id);
        if (ids.length) { this.doc.removeMarkups(ids, tr('Erase')); this.app.status(tr('Erased {n} markups').replace('{n}', ids.length)); }
        this.redraw(i);
      });
    }

    // ---- creating markups ----
    _boxDrag(e, pg, p, t) {
      const i = pg.i;
      const d = this.draft = { page: i, box: [p[0], p[1], p[0], p[1]], kind: t };
      this._track(ev => {
        let q = this.snap(this._pgPoint(ev, i), i, ev);
        if (ev.shiftKey) { const s = Math.max(Math.abs(q[0] - p[0]), Math.abs(q[1] - p[1])); q = [p[0] + s * Math.sign(q[0] - p[0] || 1), p[1] + s * Math.sign(q[1] - p[1] || 1)]; }
        d.box[2] = q[0]; d.box[3] = q[1];
        if (['rect', 'ellipse', 'cloud', 'mask'].includes(t)) d.preview = GP.annotations.create(t, i, { rect: GP.normRect(d.box) });
        this.redraw(i);
      }, () => {
        this.draft = null; this.snapMark = null;
        let r = GP.normRect(d.box);
        const small = (r[2] - r[0]) * this.view.zoom < 4 && (r[3] - r[1]) * this.view.zoom < 4;
        this.redraw(i);
        this.app.finishBox(this.view, t, i, r, small, p);
      });
    }
    _twoDrag(e, pg, p, t) {
      const i = pg.i;
      const kind = t === 'm_calibrate' ? 'line' : t === 'm_diameter' ? 'm_length' : t;
      const d = this.draft = { page: i, kind: t, pts: [p, p] };
      this._track(ev => {
        const q = t === 'circle' ? this.snap(this._pgPoint(ev, i), i, ev) : this.constrain(p, this.snap(this._pgPoint(ev, i), i, ev), ev);
        d.pts[1] = q;
        if (t === 'callout') d.box = [q[0], q[1], q[0] + 120, q[1] + 36];
        else d.preview = Object.assign(GP.annotations.create(kind, i, { pts: d.pts.slice() }), t === 'm_calibrate' ? { props: { stroke: '#e8710a', width: 1.5, dash: true, opacity: 1 } } : {});
        this.redraw(i);
      }, () => {
        this.draft = null; this.snapMark = null;
        this.redraw(i);
        const [a, b] = d.pts;
        if (GP.dist(a, b) * this.view.zoom < 3) {
          if (t === 'callout') { /* click: put the box beside the point */ d.pts[1] = [a[0] + 40, a[1] - 50]; }
          else { this.draft = { page: i, kind: t, mode: 'two', pts: [a, a] }; this.app.status(tr('Click the second point (Esc cancels)')); return; }   // click, move, click
        }
        this._makeTwo(i, t, a, b);
      });
    }
    _finishTwo(b) {
      const d = this.draft;
      this.draft = null; this.snapMark = null;
      this.redraw(d.page);
      if (GP.dist(d.pts[0], b) * this.view.zoom < 3) return;
      this._makeTwo(d.page, d.kind, d.pts[0], b);
    }
    _makeTwo(i, t, a, b) {
      const kind = t === 'm_calibrate' ? 'line' : t;
      {
        if (t === 'm_calibrate') return this.app.calibrate(this.view, i, a, b);
        if (t === 'callout') {
          const q = b;
          const size = GP.annotations.fitFont(this.doc, i, 'callout');
          const m = GP.annotations.create('callout', i, { pts: [a], rect: [q[0], q[1], q[0] + Math.max(120, size * 11), q[1] + Math.max(36, size * 2.4)] });
          m.props.fontsize = size;
          this.doc.addMarkup(m); this.view.select([m.id]); this.editText(m, { fresh: true });
          return;
        }
        if (t === 'm_diameter') {          // a Diameter: across the circle, kept as a radius from its middle
          const c = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], m = GP.annotations.create('m_radius', i, { pts: [c, b] });
          m.props = Object.assign({}, GP.annotations.style('m_radius'), GP.annotations.style('m_diameter'), { dia: true });
          this.doc.addMarkup(m);
          this.app.status(GP.measure.measureText('m_radius', m.pts, this.doc.scaleFor(m), '', m.props).replace(/\n/g, '  '));
          return;
        }
        const m = GP.annotations.create(kind, i, { pts: [a, b] });
        this.doc.addMarkup(m);
        if (GP.annotations.isMeasure(kind)) this.app.status(GP.measure.measureText(kind, m.pts, this.doc.scaleFor(m), '', m.props).replace(/\n/g, '  '));
      }
    }
    /** Distance between lines: click one line of the drawing, then another; the perpendicular
     *  distance between them is measured (a Length measurement). */
    _between(i, p) {
      const g = this.lineAt(i, p);
      if (!g) { this.app.status(tr('Click on a line of the drawing')); return; }
      const A = GP.geom.closest(p, [g[0], g[1]], [g[2], g[3]]);
      if (!this.between || this.between.page !== i) {
        this.between = { page: i, seg: g, a: A };
        this.app.status(tr('Now click the other line'));
        this.redraw(i); return;
      }
      const f = this.between, a = f.a;
      const B = GP.geom.foot(a, [g[0], g[1]], [g[2], g[3]]);
      this.between = null; this.snapMark = null;
      if (GP.dist(a, B) < 0.01) { this.redraw(i); this.app.status(tr('Those lines touch there: pick two separate lines')); return; }
      const ang = (x => Math.abs(((x % 180) + 180) % 180))((Math.atan2(g[3] - g[1], g[2] - g[0]) - Math.atan2(f.seg[3] - f.seg[1], f.seg[2] - f.seg[0])) * 180 / Math.PI);
      const m = GP.annotations.create('m_length', i, { pts: [a, B] });
      if (!(GP.settings.get('style.m_length', null) || {}).width) m.props.width = 0.5;      // a fine line between the two (unless a width of their own is set)
      this.doc.addMarkup(m, tr('Distance between lines'));
      const txt = GP.measure.measureText('m_length', m.pts, this.doc.scaleFor(m), '', m.props).replace(/\n/g, '  ');
      this.app.status(txt + (Math.min(ang, 180 - ang) > 1 ? '  ' + tr('(the lines are not parallel: measured square to the second line from where you clicked the first)') : ''));
    }
    _polyClick(e, pg, p, t) {
      const i = pg.i;
      if (this.draft && this.draft.mode === 'poly' && this.draft.page !== i) this.cancel();
      if (!this.draft || this.draft.mode !== 'poly') {
        this.draft = { page: i, kind: t, mode: 'poly', pts: [p, p] };
      } else {
        const d = this.draft;
        const q = this.constrain(d.pts[d.pts.length - 2], p, e);
        d.pts[d.pts.length - 1] = q;
        // clicking the first point closes the shape
        if (d.pts.length > 3 && GP.dist(q, d.pts[0]) * this.view.zoom < 8 && !['polyline', 'm_poly'].includes(t)) { d.pts.pop(); this.finishPoly(true); return; }
        d.pts.push(q.slice());
        if ((t === 'm_angle' || THREE.has(t)) && d.pts.length > 3) { d.pts.pop(); this.finishPoly(true); return; }
      }
      this._updatePreview();
      this.redraw(i);
      this._sayHowToFinish();
    }
    /** While points are being clicked, the status line says how to finish and come out. */
    _sayHowToFinish() {
      const info = this.draftInfo();
      if (!info) return;
      const n = info.pts.length;
      const msg = info.closed
        ? tr('{n} corners. Enter, double-click or click the first corner to finish; Esc closes the boundary and comes out; Backspace removes the last corner')
        : tr('{n} points. Enter or double-click to finish; Esc finishes it and comes out; Backspace removes the last point');
      this.app.status(msg.replace('{n}', n));
    }
    _updatePreview() {
      const d = this.draft;
      if (!d || !d.pts) return;
      let kind = d.kind, pts = d.pts;
      if (THREE.has(kind) && pts.length < 3) kind = 'polyline';
      d.preview = GP.annotations.create(kind === 'polygon' && pts.length < 3 ? 'polyline' : kind, d.page, { pts: pts.slice() });
    }
    /** Finish the shape being drawn with the points so far (an area closes itself). Returns the
     *  markup, or null when there are too few points to make one. */
    finishPoly(already, quiet) {
      const d = this.draft;
      if (!d || d.mode !== 'poly') return null;
      this.draft = null; this.snapMark = null;
      let pts = d.pts.slice();
      if (!already) pts.pop();                       // the point following the mouse
      // drop doubled points (from a double-click)
      pts = pts.filter((q, k) => !k || GP.dist(q, pts[k - 1]) > 0.01);
      const need = { polygon: 3, m_area: 3, m_perimeter: 3, m_volume: 3, m_angle: 3, arc: 3, curve: 3 }[d.kind] || 2;
      this.redraw(d.page);
      if (pts.length < need) return null;
      const m = GP.annotations.create(d.kind, d.page, { pts });
      this.doc.addMarkup(m);
      if (!quiet && GP.annotations.isMeasure(d.kind)) this.app.status(GP.measure.measureText(d.kind, pts, this.doc.scale(d.page), '', m.props).replace(/\n/g, '  '));
      return m;
    }
    /** What the shape being drawn would come to if it were finished now. */
    draftInfo() {
      const d = this.draft;
      if (!d || d.mode !== 'poly') return null;
      const pts = d.pts.slice(0, -1).filter((q, k, a) => !k || GP.dist(q, a[k - 1]) > 0.01);
      const need = { polygon: 3, m_area: 3, m_perimeter: 3, m_volume: 3, m_angle: 3, arc: 3, curve: 3 }[d.kind] || 2;
      return { kind: d.kind, page: d.page, pts, enough: pts.length >= need, closed: CLOSED.has(d.kind) };
    }
    cancel() {
      const pg = this.draft && this.draft.page;
      const bp = this.between && this.between.page;
      this.draft = null; this.textSel = null; this.snapMark = null; this.between = null;
      const tp = this.tracks && this.tracks.length ? this.tracks[0].page : null;
      this.tracks = []; this.guides = null;
      if (tp != null && tp !== pg) this.redraw(tp);
      if (pg != null) this.redraw(pg);
      if (bp != null && bp !== pg) this.redraw(bp);
    }
    removeLastPoint() {
      const d = this.draft;
      if (d && d.mode === 'poly' && d.pts.length > 2) { d.pts.splice(d.pts.length - 2, 1); this._updatePreview(); this.redraw(d.page); }
    }
    _ink(e, pg, p, hl) {
      const i = pg.i;
      const stroke = [p];
      const d = this.draft = { page: i, kind: 'ink' };
      const mk = st => { const m = GP.annotations.create('ink', i, { strokes: [st] }); if (hl) m.props = GP.annotations.style('ink_hl'); return m; };
      d.preview = mk(stroke);
      this._track(ev => {
        const q = this._pgPoint(ev, i);
        if (GP.dist(q, stroke[stroke.length - 1]) * this.view.zoom > 1.5) { stroke.push(q); this.redraw(i); }
      }, () => {
        this.draft = null;
        if (stroke.length < 2) { this.redraw(i); return; }
        // pen strokes drawn in quick succession on one page make one markup (as handwriting); every
        // highlighter stroke is a markup of its own, so each one can be selected, moved or deleted alone
        const s = this.inkSession;
        const m = !hl && s && s.page === i && !s.hl && Date.now() - s.t < 1500 ? this.doc.find(s.id) : null;
        if (m) { this.doc.pushUndo(hl ? tr('Highlighter') : tr('Pen')); m.strokes.push(stroke); this.doc.updateMarkups([m]); }
        else { const nm = mk(stroke); this.doc.addMarkup(nm, hl ? tr('Highlighter') : undefined); this.inkSession = { id: nm.id, page: i, hl }; }
        this.inkSession.t = Date.now();
      });
    }
    /** Lasso: draw round markups; the ones wholly inside are selected (Shift adds to the selection). */
    _lasso(e, pg, p) {
      const i = pg.i, path = [p], add = e.shiftKey;
      const d = this.draft = { page: i, kind: 'lasso' };
      d.preview = Object.assign(GP.annotations.create('polyline', i, { pts: path }), { props: { stroke: '#1a73e8', width: 1 / Math.max(0.25, this.view.zoom) * 1.2, lstyle: 'dash', opacity: 1 } });
      this._track(ev => {
        const q = this._pgPoint(ev, i);
        if (GP.dist(q, path[path.length - 1]) * this.view.zoom > 3) { path.push(q); d.preview.pts = path.concat([path[0]]); this.redraw(i); }
      }, () => {
        this.draft = null; this.redraw(i);
        if (path.length < 3) { if (!add) this.view.select([]); return; }
        const A2 = GP.annotations;
        const inside = m => { if (m.locked && !this.app.selectLocked) return false; const pts = A2.allPoints(m); const b = A2.bbox(m); const test = pts.length ? pts : [[b[0], b[1]], [b[2], b[3]]]; return test.every(q => GP.pointInPoly(q, path)); };
        const hits = (this.doc.markups[i] || []).filter(m => !this.doc.layerOff || !this.doc.layerOff(m)).filter(inside).map(m => m.id);
        this.view.select(add ? [...new Set([...this.view.selection, ...hits])] : hits);
        this.app.status(tr('{n} markups selected with the lasso').replace('{n}', this.view.selection.size));
        if (hits.length) this.app.setTool('select');          // ready to move or change them
      });
    }
    _click(t, i, p, e) {
      const A2 = GP.annotations;
      if (t === 'note') {
        const m = A2.create('note', i, { rect: [p[0], p[1], p[0] + 20, p[1] + 20] });
        this.doc.addMarkup(m); this.view.select([m.id]); this.editText(m);
      } else if (t === 'date') {
        const m = A2.create('date', i, {});
        const size = m.props.fontsize || 11, txt = GP.today();
        m.text = txt; m.rect = [p[0], p[1], p[0] + A2.textWidth(txt, size, m.props.font) + 8, p[1] + size * 1.2 + 4];
        this.doc.addMarkup(m);
      } else if (t === 'm_count') {
        const m = A2.create('m_count', i, { pts: [p] });
        this.doc.addMarkup(m);
        const n = this.doc.allMarkups().filter(x => x.kind === 'm_count' && x.props.group === m.props.group).length;
        this.app.status(`${m.props.group}: ${n}`);
      } else if (t === 'attach') this.app.attachFile(this.view, i, p);
      else if (t === 'addtext') this.addTextAt(i, p);
      else if (t === 'm_room') GP.room.measureAt(this.app, this.view, i, p);
      else if (t === 'dfill') GP.dfill.click(this.app, this.view, i, p, !!(e && e.shiftKey));
      else if (t === 'edittext') this.editPageText(i, p);
    }

    // ---- inline text editing ----
    editText(m, opts) {
      const pg = this.view.pages[m.page];
      if (!pg) return;
      const isRich = GP.rich && (m.kind === 'textbox' || m.kind === 'callout');
      let bar = null;
      const ed = isRich ? GP.rich.editor(m, this.view.zoom, (e, br) => { bar = br; }) : document.createElement('textarea');
      if (!isRich) ed.className = 'inline-editor';
      const z = this.view.zoom, b = this.doc.bounds(m.page);
      let r = m.rect;
      if (['note', 'comment'].includes(m.kind)) {
        const anchor = m.rect || m.quads[0];
        r = [anchor[0], anchor[3] + 4, anchor[0] + 220, anchor[3] + 110];
        ed.classList.add('note-editor');
        ed.placeholder = tr('Type a comment');
      }
      Object.assign(ed.style, { left: (r[0] - b[0]) * z + 'px', top: (r[1] - b[1]) * z + 'px', width: Math.max(60, (r[2] - r[0]) * z) + 'px', height: Math.max(24, (r[3] - r[1]) * z) + 'px' });
      // Wrap where the sheet wraps. The drawn box keeps 3pt either side for the words, so the
      // editor is given the box's full width with that same padding inside it - otherwise lines
      // break in one place while you type and somewhere else once you are done.
      const fits = ['textbox', 'callout'].includes(m.kind);
      if (fits) Object.assign(ed.style, { boxSizing: 'border-box', padding: (2 * z) + 'px ' + (3 * z) + 'px', lineHeight: '1.2', overflow: 'hidden' });
      if (m.props.fontsize && !ed.classList.contains('note-editor')) Object.assign(ed.style, { fontSize: m.props.fontsize * z + 'px', fontFamily: GP.annotations.FONTS[m.props.font || 'Helvetica'], color: m.props.text_color || '#000' });
      if (!isRich) ed.value = m.text || '';
      pg.div.appendChild(ed);
      if (bar) { Object.assign(bar.style, { left: (r[0] - b[0]) * z + 'px', top: Math.max(0, (r[1] - b[1]) * z - 34) + 'px' }); pg.div.appendChild(bar); }
      const oldRich = JSON.stringify(m.rich || null);
      // The box grows under your hands as you type, so you can see the whole of what you wrote
      // rather than scrolling a window the size of the box you happened to drag.
      const grow = () => {
        if (!fits || !ed.parentNode) return;
        const probe = { kind: m.kind, rect: m.rect, props: m.props, text: ed.value || '' };
        if (isRich) { try { probe.rich = ed.rich(); } catch (e) { } }
        const need = GP.annotations.fitHeight(probe);
        const h = Math.max(24, (m.rect[3] - m.rect[1]) * z, need * z);
        if (ed.style.height !== h + 'px') ed.style.height = h + 'px';
      };
      if (fits) { ed.addEventListener('input', grow); setTimeout(grow, 0); }
      this.app.inlineEditor = ed;
      const old = m.text;
      const g = this.view.pages[m.page].svg.querySelector(`[data-id="${m.id}"]`);
      if (g && !ed.classList.contains('note-editor')) g.style.visibility = 'hidden';
      setTimeout(() => ed.focus(), 0);
      let closed = false;
      const done = commit => {
        if (closed || !ed.parentNode) return;
        closed = true;                       // (removing it blurs it: done again, from inside remove)
        const val = ed.value, rich = isRich ? ed.rich() : null;
        if (ed._cleanup) ed._cleanup();
        ed.remove(); this.app.inlineEditor = null;
        // a box just drawn and left empty was never meant: take it away again, and the undo step
        // that put it there, so Ctrl+Z does not bring an empty box back
        const willHave = commit ? String(val || '') : String(old || '');     // Escape throws the typing away
        if (opts && opts.fresh && !willHave.trim()) {
          const list = this.doc.markups[m.page] || [];
          this.doc.markups[m.page] = list.filter(x => x.id !== m.id);
          if (this.doc.undoStack && this.doc.undoStack.length) this.doc.undoStack.pop();
          this.view.select([]);
          this.doc.changed('markups', m.page);
          const t0 = this.app.tool;
          if (TEXT_TOOLS.has(t0)) {
            const beh0 = (GP.customize && GP.customize.toolBehaviour) ? GP.customize.toolBehaviour(t0) : {};
            if (beh0.after !== 'stay') setTimeout(() => { if (this.app.tool === t0) this.app.setTool('select'); }, 0);
          }
          return;
        }
        if (commit && (val !== old || (isRich && JSON.stringify(rich) !== oldRich))) {
          this.doc.pushUndo(tr('Edit text'));
          m.text = val; m.modified = new Date().toISOString();
          if (isRich) { if (rich) m.rich = rich; else delete m.rich; }
          if (m.text) GP.annotations.fitBox(m);        // the box keeps whatever was written in it
          this.doc.updateMarkups([m]);
        } else this.redraw(m.page);
        // text is one thing at a time: the tool lets go when the words are finished, unless the
        // person has set that tool to stay (Tool settings > Then)
        const t = this.app.tool;
        if (TEXT_TOOLS.has(t)) {
          const beh = (GP.customize && GP.customize.toolBehaviour) ? GP.customize.toolBehaviour(t) : {};
          if (beh.after !== 'stay') setTimeout(() => { if (this.app.tool === t) this.app.setTool('select'); }, 0);
        }
      };
      // (with rich text, the toolbar's size and color pickers take the focus for a moment)
      ed.addEventListener('blur', () => { if (!bar) return done(true); setTimeout(() => { if (!bar.contains(document.activeElement) && document.activeElement !== ed) done(true); }, 0); });
      if (bar) bar.addEventListener('focusout', () => setTimeout(() => { if (!bar.contains(document.activeElement) && document.activeElement !== ed) done(true); }, 0));
      ed.addEventListener('keydown', ev => {
        ev.stopPropagation();
        if (ev.key === 'Escape') done(false);
        if (ev.key === 'Enter' && (ev.ctrlKey || ev.metaKey)) done(true);
      });
    }
    /** Add text written into the page itself. */
    addTextAt(i, p) {
      const st = GP.annotations.style('addtext');
      const size = st.fontsize || 11;
      this._pageEditor(i, [p[0], p[1], p[0] + 240, p[1] + size * 1.4 + 6], '', size, st.font || 'Helvetica', st.text_color || '#000000', txt => {
        if (!txt.trim()) return;
        GP.textEdit.writeText(this.doc, i, [p[0], p[1]], txt, size, st.font || 'Helvetica', st.text_color || '#000000', tr('Add text'));
      });
    }
    /** Edit a line of the page's own text in place. */
    /** Edit text in place: the line of text under the point opens in an editor right over it,
     *  in its own size, font and color; Enter (or clicking away) writes it into the page. */
    editPageText(i, p, run) {
      run = run || this.runAt(i, p);
      if (!run) { this.app.status(tr('Click a line of text to edit it')); return false; }
      const st = GP.findReplace.style(run), box = GP.findReplace.box(run), old = run.text.trim();
      this.hoverRun = null; this.textSel = null;
      const r = st.vertical ? [box[0] - 2, box[1], box[0] + Math.max(260, (box[3] - box[1]) * 1.05), box[1] + st.size * 1.6] : [box[0] - 2, box[1] - 1, Math.max(box[2] + 60, box[0] + 140), box[3] + 2];
      this._pageEditor(i, r, old, st.size, st.font === 'Helvetica-Bold' ? 'Helvetica' : st.font, st.color, txt => {
        if (txt.trim() === old) return;
        this.doc.docOp(tr('Edit text'), () => GP.findReplace.rewrite(this.doc, i, [{ run, text: txt.replace(/\n/g, ' ') }]));
        this.app.status(tr('Text changed. Ctrl+Z undoes it.'));
      }, st.font === 'Helvetica-Bold');
      return true;
    }
    _pageEditor(i, r, text, size, font, color, onCommit, bold) {
      const pg = this.view.pages[i], z = this.view.zoom, b = this.doc.bounds(i);
      const ed = document.createElement('textarea');
      ed.className = 'inline-editor page-text';
      Object.assign(ed.style, { left: (r[0] - b[0]) * z + 'px', top: (r[1] - b[1]) * z + 'px', width: (r[2] - r[0]) * z + 'px', height: Math.max(20, (r[3] - r[1]) * z) + 'px', fontSize: size * z + 'px', fontFamily: GP.annotations.FONTS[font] || GP.annotations.FONTS.Helvetica, fontWeight: bold ? 'bold' : 'normal', color, lineHeight: 1.15 });
      ed.value = text;
      pg.div.appendChild(ed);
      this.app.inlineEditor = ed;
      setTimeout(() => { ed.focus(); ed.select(); }, 0);
      let finished = false;
      const done = commit => { if (finished) return; finished = true; ed.remove(); this.app.inlineEditor = null; if (commit) onCommit(ed.value); };
      ed.addEventListener('blur', () => done(true));
      ed.addEventListener('keydown', ev => { ev.stopPropagation(); if (ev.key === 'Escape') done(false); if (ev.key === 'Enter' && !ev.shiftKey) { ev.preventDefault(); done(true); } });
    }
  }
  function segParam(p, a, b) { const dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy; return L ? ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L : 0; }
  function closest(p, a, b) { const t = GP.clamp(segParam(p, a, b), 0, 1); return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]; }
  function foot(p, a, b) { const t = segParam(p, a, b); return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]; }        // on the whole line
  function distSeg(p, g) { return GP.dist(p, closest(p, [g[0], g[1]], [g[2], g[3]])); }
  function cross(g, h) {
    const d = (g[2] - g[0]) * (h[3] - h[1]) - (g[3] - g[1]) * (h[2] - h[0]);
    if (Math.abs(d) < 1e-9) return null;
    const t = ((h[0] - g[0]) * (h[3] - h[1]) - (h[1] - g[1]) * (h[2] - h[0])) / d, u = ((h[0] - g[0]) * (g[3] - g[1]) - (h[1] - g[1]) * (g[2] - g[0])) / d;
    return t >= -1e-6 && t <= 1 + 1e-6 && u >= -1e-6 && u <= 1 + 1e-6 ? [g[0] + t * (g[2] - g[0]), g[1] + t * (g[3] - g[1])] : null;
  }
  /** Center of the circle through three points (or null when they are in line). */
  function circle3(a, b, c) {
    const d = 2 * (a[0] * (b[1] - c[1]) + b[0] * (c[1] - a[1]) + c[0] * (a[1] - b[1]));
    if (Math.abs(d) < 1e-9) return null;
    const A2 = a[0] * a[0] + a[1] * a[1], B2 = b[0] * b[0] + b[1] * b[1], C2 = c[0] * c[0] + c[1] * c[1];
    return [(A2 * (b[1] - c[1]) + B2 * (c[1] - a[1]) + C2 * (a[1] - b[1])) / d, (A2 * (c[0] - b[0]) + B2 * (a[0] - c[0]) + C2 * (b[0] - a[0])) / d];
  }
  /** Where two infinite lines (a1-a2, b1-b2) meet, or null if parallel. */
  function lineX(a1, a2, b1, b2) {
    const d = (a2[0] - a1[0]) * (b2[1] - b1[1]) - (a2[1] - a1[1]) * (b2[0] - b1[0]);
    if (Math.abs(d) < 1e-9) return null;
    const t = ((b1[0] - a1[0]) * (b2[1] - b1[1]) - (b1[1] - a1[1]) * (b2[0] - b1[0])) / d;
    return [a1[0] + t * (a2[0] - a1[0]), a1[1] + t * (a2[1] - a1[1])];
  }
  GP.geom = { segParam, closest, foot, distSeg, cross, circle3, lineX };
  /** The snap marker: the line it's on lit up, and a symbol for the kind of snap. */
  const SNAPNAME = { end: () => tr('Endpoint'), mid: () => tr('Midpoint'), int: () => tr('Intersection'), cen: () => tr('Center'), perp: () => tr('Perpendicular'), on: () => tr('Nearest') };
  /** A small label beside the cursor (snap name, tracking reading). */
  function tipSvg(q, text, z) {
    const fs = 10 / z, w = (String(text).length * 5.6 + 8) / z, h = 15 / z, x = q[0] + 12 / z, y = q[1] + 12 / z;
    return `<g pointer-events="none"><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${2 / z}" fill="#fffde7" stroke="#8a8a6a" stroke-width="${0.6 / z}"/><text x="${x + 4 / z}" y="${y + 11 / z}" font-size="${fs}" font-family="Segoe UI, Arial, sans-serif" fill="#222">${GP.esc(text)}</text></g>`;
  }
  function snapSvg(m, z) {
    const F = GP.cursorFx ? GP.cursorFx.get() : { snapSize: 5, snapThick: 1.6, snapColor: '#e8710a' };
    const q = m.p, r = F.snapSize / z, w = F.snapThick / z, c = F.snapColor;
    let s = m.seg ? `<line x1="${m.seg[0]}" y1="${m.seg[1]}" x2="${m.seg[2]}" y2="${m.seg[3]}" stroke="${c}" stroke-width="${1 / z}" stroke-opacity="0.85" pointer-events="none"/>` : '';
    const sh = {
      end: `<rect x="${q[0] - r}" y="${q[1] - r}" width="${2 * r}" height="${2 * r}"/>`,
      mid: `<path d="M${q[0]} ${q[1] - r * 1.2}L${q[0] + r * 1.1} ${q[1] + r * 0.8}L${q[0] - r * 1.1} ${q[1] + r * 0.8}Z"/>`,
      int: `<path d="M${q[0] - r} ${q[1] - r}L${q[0] + r} ${q[1] + r}M${q[0] + r} ${q[1] - r}L${q[0] - r} ${q[1] + r}"/>`,
      perp: `<path d="M${q[0] - r} ${q[1] - r}V${q[1] + r}H${q[0] + r}M${q[0] - r} ${q[1]}H${q[0]}V${q[1] + r}"/>`,
      cen: `<circle cx="${q[0]}" cy="${q[1]}" r="${r}"/><path d="M${q[0] - r * 0.4} ${q[1]}H${q[0] + r * 0.4}M${q[0]} ${q[1] - r * 0.4}V${q[1] + r * 0.4}"/>`,
      on: `<path d="M${q[0] - r} ${q[1] - r}L${q[0] + r} ${q[1] + r}M${q[0] + r} ${q[1] - r}L${q[0] - r} ${q[1] + r}"/><circle cx="${q[0]}" cy="${q[1]}" r="${r * 0.9}"/>`,
    }[m.type] || '';
    return s + `<g fill="none" stroke="${c}" stroke-width="${w}" pointer-events="none">${sh}</g>`;
  }
  function mergeQuads(qs) {
    // one rect per text line
    const out = [];
    for (const q of qs) {
      const l = out.find(o => Math.abs(o[1] - q[1]) < 2 && Math.abs(o[3] - q[3]) < 2 && q[0] <= o[2] + 3);
      if (l) { l[0] = Math.min(l[0], q[0]); l[2] = Math.max(l[2], q[2]); } else out.push(q.slice());
    }
    return out;
  }
  GP.PageTools = PageTools;
})();
