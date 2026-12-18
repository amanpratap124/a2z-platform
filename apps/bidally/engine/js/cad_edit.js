/* AutoCAD-style editing for the CAD commands.
 *
 *  - Trim and Extend as in AutoCAD: Standard mode (TR, Enter, Enter: everything is a cutting edge)
 *    or Quick mode; Power Trim (press and drag a path across everything to trim), Fence, Crossing,
 *    Shift+click to do the other one, eRase, Undo.
 *  - Copy with Array, Rotate and Scale with Copy and Reference, Offset with Erase, Fillet and Chamfer
 *    with Polyline, Trim, Multiple, Angle and Undo (Shift+click: a sharp corner), Array rectangular,
 *    polar and along a path.
 *  - Lengthen, Align, Blend, Break at point, Divide, Measure, Overkill, Polyline edit (PEDIT),
 *    Reverse, Draw order, Group, List, Properties, Oops.
 *  - Construction line (XLINE), Ray, Point, Donut, Revision cloud, Text, Multiline text, Leader,
 *    Linear / Aligned / Angular / Radius / Diameter / Continue / Baseline dimensions.
 *  - Zoom (All / Extents / Window / Previous / Object), Pan, Regen, OSNAP.
 *  - Hot grips: click a grip of the selected object: Stretch, then Space cycles Move, Rotate, Scale,
 *    Mirror (Base point, Copy, Undo, eXit), as in AutoCAD.
 * Every command uses AutoCAD's short names (acad.pgp). */
(function () {
  'use strict';
  const GP = window.GP, tr = GP.tr, Cad = GP.Cad, R = Cad.RUN, A = () => GP.annotations;
  const { pathOf, segsOf, cum, at, sub, project, crossings, fromPath, fmtLen, xform, movedCopies, rot, lineish, CANCEL } = Cad;
  const stamp = () => new Date().toISOString();
  const OPEN = new Set(['line', 'arrow', 'polyline', 'm_length', 'm_poly']);
  const isOpen = m => OPEN.has(m.kind);
  const unitDir = (a, b) => { const L = GP.dist(a, b) || 1; return [(b[0] - a[0]) / L, (b[1] - a[1]) / L]; };
  const angOf = (a, b) => Math.atan2(b[1] - a[1], b[0] - a[0]);          // page angle (y down)
  const newId = m => { m.id = GP.uid(); m.created = m.modified = stamp(); return m; };
  const trimMode = () => GP.settings.get('cad_trim_mode', 'standard');

  // ================================================================ Trim and Extend
  /** The lines that cut (or stop) object m: every other object and the drawing's own lines, or
   *  only the chosen edges. */
  function edgeSegs(self, m, edges) {
    const P = pathOf(m), bb = GP.bboxOf(P.pts);
    if (edges === 'all') return self.edges(new Set([m.id]), [bb[0] - 1, bb[1] - 1, bb[2] + 1, bb[3] + 1]);
    const out = [];
    for (const e of self.doc().markups[m.page] || []) if (edges.has(e.id) && e.id !== m.id) { const Q = pathOf(e); if (Q) out.push(...segsOf(Q)); }
    return out;
  }
  /** What's left of m when the part at p is trimmed away: {keep: [paths]} or {msg}. */
  function trimPieces(self, m, p, edges, quick) {
    const P = pathOf(m), C = cum(P);
    const cuts = crossings(C, edgeSegs(self, m, edges));
    const s = project(C, p);
    if (P.closed) {
      if (cuts.length < 2) return quick ? { keep: [] } : { msg: cuts.length ? tr('A closed shape needs two crossings to trim') : tr('That object doesn\'t cross a cutting edge') };
      let k = cuts.findIndex(x => x > s); if (k < 0) k = 0;
      const s1 = cuts[k], s0 = cuts[(k - 1 + cuts.length) % cuts.length];
      return { keep: [sub(C, s1, s0 <= s1 ? s0 + C.L : s0, true)] };
    }
    const inner = cuts.filter(x => x > 1e-4 && x < C.L - 1e-4);
    if (!inner.length) return quick ? { keep: [] } : { msg: tr('That object doesn\'t cross a cutting edge') };
    const before = inner.filter(x => x < s - 1e-6), after = inner.filter(x => x > s + 1e-6);
    const a = before.length ? before[before.length - 1] : 0, b = after.length ? after[0] : C.L;
    const keep = [];
    if (a > 1e-4) keep.push(sub(C, 0, a));
    if (b < C.L - 1e-4) keep.push(sub(C, b, C.L));
    return { keep };
  }
  /** Replace m by the pieces (inside an edit). Pieces of a chosen cutting edge stay cutting edges. */
  function applyTrim(self, m, keep, edges) {
    const arcLike = m.kind === 'arc' || m.kind === 'circle';
    self.remove([m.id]);
    const made = keep.filter(pts => pts.length >= 2).map(pts => self.add(Object.assign(fromPath(m, pts, false, arcLike), { page: m.page })));
    if (edges !== 'all' && edges.has(m.id)) made.forEach(n => edges.add(n.id));
    return made;
  }
  /** Where the end of an open object nearest p would extend to: {k, q, d} or null. */
  function extendTarget(self, m, p, edges) {
    if (!isOpen(m) || !m.pts || m.pts.length < 2) return null;
    const P = m.pts, n = P.length, C = cum({ pts: P, closed: false });
    const first = project(C, p) < C.L / 2;
    const a = first ? P[1] : P[n - 2], e = first ? P[0] : P[n - 1], dir = unitDir(a, e);
    const b = self.doc().bounds(m.page), far = Math.hypot(b[2] - b[0], b[3] - b[1]);
    const ray = [e[0], e[1], e[0] + dir[0] * far, e[1] + dir[1] * far];
    let segs;
    if (edges === 'all') {
      segs = self.edges(new Set([m.id]));
      const v = self.view, step = 18;
      for (let t = 0; t < far; t += step) { const q = [e[0] + dir[0] * t, e[1] + dir[1] * t]; if (q[0] < b[0] || q[0] > b[2] || q[1] < b[1] || q[1] > b[3]) break; segs.push(...v.tools.segsNear(m.page, q, step)); }
    } else { segs = []; for (const o of self.doc().markups[m.page] || []) if (edges.has(o.id) && o.id !== m.id) { const Q = pathOf(o); if (Q) segs.push(...segsOf(Q)); } }
    let best = null;
    for (const g of segs) { const q = GP.geom.cross(ray, g); if (q) { const d = GP.dist(e, q); if (d > 0.05 && (!best || d < best.d)) best = { d, q }; } }
    return best ? { k: first ? 0 : n - 1, q: best.q, d: best.d } : null;
  }
  /** Trim (or extend) everything a path crosses, at the places it crosses. Returns how many. */
  function pathOp(self, path, extending, edges, quick) {
    const i = self.cmd.page;
    let hits = self.crossedBy(i, path, lineish);
    if (extending) hits = hits.filter((h, k) => hits.findIndex(o => o.m.id === h.m.id) === k);       // one end of each object
    if (!hits.length) { self.say(tr('The path doesn\'t cross anything')); return 0; }
    const doc = self.doc(), undoLen = doc.undoStack.length;
    let n = 0;
    self.edit(extending ? tr('Extend') : tr('Trim'), () => {
      const live = new Map();
      for (const h of hits) {
        // the object, or the piece of it left by an earlier cut, that the path crosses here
        const cand = (live.get(h.m.id) || [h.m.id]).map(id => doc.find(id)).filter(Boolean);
        let m = null, bd = 0.75;
        for (const c of cand) { const C = cum(pathOf(c)), d = GP.dist(at(C, project(C, h.q)), h.q); if (d < bd) { bd = d; m = c; } }
        if (!m) continue;
        if (extending) { const t = extendTarget(self, m, h.q, edges); if (t) { m.pts[t.k] = t.q; m.modified = stamp(); n++; } continue; }
        const res = trimPieces(self, m, h.q, edges, quick);
        if (!res.keep) continue;
        const made = applyTrim(self, m, res.keep, edges);
        live.set(h.m.id, (live.get(h.m.id) || [h.m.id]).filter(id => id !== m.id).concat(made.map(x => x.id)));
        n++;
      }
    });
    if (!n && doc.undoStack.length > undoLen) doc.undoStack.pop();
    self.say(n ? (extending ? tr('Extended {n}') : tr('Trimmed {n}')).replace('{n}', n) : extending ? tr('Nothing to extend to') : tr('Nothing to trim there'));
    return n;
  }
  /** Objects a crossing window touches: trimmed where the window's sides cross them; objects
   *  fully inside are trimmed at their middle. */
  function boxOp(self, box, extending, edges, quick) {
    const b = box, path = [[b[0], b[1]], [b[2], b[1]], [b[2], b[3]], [b[0], b[3]], [b[0], b[1]]];
    let n = self.crossedBy(self.cmd.page, path, lineish).length ? pathOp(self, path, extending, edges, quick) : 0;
    if (extending) return n;
    const inside = (self.doc().markups[self.cmd.page] || []).filter(m => lineish(m) && !m.locked && A().allPoints(m).every(q => q[0] >= b[0] && q[0] <= b[2] && q[1] >= b[1] && q[1] <= b[3]));
    if (inside.length) {
      self.edit(tr('Trim'), () => { for (const m of inside) { const C = cum(pathOf(m)), res = trimPieces(self, m, at(C, C.L / 2), edges, quick); if (res.keep) { applyTrim(self, m, res.keep, edges); n++; } } });
    }
    return n;
  }
  /** A fence: points clicked one after another, Enter to finish. */
  async function fence(self) {
    const pts = [(await self.mustPoint(tr('Specify first fence point'))).p];
    for (;;) {
      const r = await self.point(tr('Specify next fence point (Enter to finish)'), { base: pts[pts.length - 1], options: [['U', tr('Undo')]], preview: p => ({ paths: [pts.concat([p])] }) });
      if (!r) break;
      if (r.opt === 'U') { if (pts.length > 1) pts.pop(); continue; }
      if (r.p) pts.push(r.p);
    }
    self.clearPreview();
    return pts.length >= 2 ? pts : null;
  }
  async function chooseEdges(self, extending) {
    const r = await self.objects(extending ? tr('Select boundary edges, or Enter to use everything') : tr('Select cutting edges, or Enter to use everything'),
      { allOnEmpty: true, fresh: true, hint: tr('Click the lines that cut, or press Enter (or Space) to use every line as a cutting edge') });
    self.view.select([]);
    return r === 'all' ? 'all' : new Set(r.map(m => m.id));
  }
  async function trimExtend(extending) {
    let quick = trimMode() === 'quick', edges = 'all';
    const v = this.view;
    // Standard mode: first the cutting (boundary) edges - objects already selected, or chosen
    // now; Enter right away uses everything (TR, Enter, Enter)
    if (!quick) {
      const pre = v.selected().filter(lineish);
      if (pre.length) { edges = new Set(pre.map(m => m.id)); this.cmd.page = pre[0].page; v.select([]); this.say(tr('{n} cutting edges').replace('{n}', pre.length)); }
      else edges = await chooseEdges(this, extending);
    }
    let steps = 0;
    const opts = [['T', tr('cuTting edges')], ['F', tr('Fence')], ['C', tr('Crossing')], ['O', tr('mOde')], ['R', tr('eRase')], ['U', tr('Undo')]];
    for (;;) {
      const pk = await this.pick(extending ? tr('Select object to extend or shift-select to trim') : tr('Select object to trim or shift-select to extend'), {
        filter: lineish, drag: true, options: opts, miss: tr('Click a line, arc, polyline or shape (or press and drag across several)'),
        hint: extending ? tr('Click near the end to extend. Press and drag across several to extend them all. Shift+click trims instead.') : tr('Click the part to cut away. Press and drag across several parts to trim them all (Power Trim). Shift+click extends instead.'),
      });
      if (!pk) return;
      if (pk.opt === 'T') { edges = await chooseEdges(this, extending); continue; }
      if (pk.opt === 'O') {
        quick = !quick; GP.settings.set('cad_trim_mode', quick ? 'quick' : 'standard');
        if (quick) edges = 'all';
        this.say(quick ? tr('Mode: Quick - every line cuts; an object that crosses nothing is erased') : tr('Mode: Standard - choose the cutting edges first (Enter for all)'));
        continue;
      }
      if (pk.opt === 'U') { if (steps) { this.doc().undo(); steps--; this.say(tr('Undone')); } else this.say(tr('Nothing to undo')); continue; }
      if (pk.opt === 'R') {
        const sel = await this.objects(tr('Select objects to erase'), { fresh: true });
        this.edit(tr('Erase'), () => this.remove(sel.map(m => m.id))); v.select([]); steps++; continue;
      }
      if (pk.opt === 'F') { const path = await fence(this); if (path && pathOp(this, path, extending, edges, quick)) steps++; continue; }
      if (pk.opt === 'C') { const w = await this.ask('window', tr('Drag a crossing window over the parts')); if (w && boxOp(this, w.box, extending, edges, quick)) steps++; continue; }
      const other = !!(pk.e && pk.e.shiftKey), ext = extending !== other;
      if (pk.path) { if (pathOp(this, pk.path, ext, edges, quick)) steps++; continue; }
      if (pk.box) { if (boxOp(this, pk.box, ext, edges, quick)) steps++; continue; }
      const m = pk.m;
      if (ext) {
        const t = extendTarget(this, m, pk.p, edges);
        if (!t) { this.say(isOpen(m) ? tr('No line to extend to in that direction') : tr('Only lines and polylines can be extended')); continue; }
        this.edit(tr('Extend'), () => { m.pts[t.k] = t.q; m.modified = stamp(); });
        this.say(tr('Extended {d}').replace('{d}', fmtLen(t.d, this.scale())));
        steps++; continue;
      }
      const res = trimPieces(this, m, pk.p, edges, quick);
      if (!res.keep) { this.say(res.msg); continue; }
      this.edit(tr('Trim'), () => applyTrim(this, m, res.keep, edges));
      steps++;
    }
  }
  R.trim = function () { return trimExtend.call(this, false); };
  R.extend = function () { return trimExtend.call(this, true); };

  // ================================================================ Copy, Rotate, Scale, Offset
  const shift = (dx, dy) => q => [q[0] + dx, q[1] + dy];
  R.copy = async function () {
    const sel = await this.objects(tr('Select objects to copy'));
    const b = await Cad.basePoint(this, sel);
    let n = 0;
    const put = (dx, dy) => sel.forEach(m => { const c = newId(xform(A().clone(m), shift(dx, dy))); this.add(c); });
    for (;;) {
      const r = await this.point(tr('Specify second point (Enter to finish)'), { base: b, options: [['A', tr('Array')]], preview: p => ({ models: movedCopies(sel, shift(p[0] - b[0], p[1] - b[1])), lines: [[b, p]] }) });
      if (!r) break;
      if (r.opt === 'A') {
        const k = Math.max(2, Math.round(((await this.number(tr('Enter number of items to array'), 3)) || { num: 3 }).num));
        let fit = false, r2;
        for (;;) {
          r2 = await this.point(tr('Specify second point'), { base: b, options: [['F', tr('Fit')]], preview: p => { const out = []; for (let j = 1; j < k; j++) { const f = fit ? j / (k - 1) : j; out.push(...movedCopies(sel, shift((p[0] - b[0]) * f, (p[1] - b[1]) * f))); } return { models: out, lines: [[b, p]] }; } });
          if (r2 && r2.opt === 'F') { fit = true; continue; }
          break;
        }
        if (!r2 || !r2.p) break;
        const dx = r2.p[0] - b[0], dy = r2.p[1] - b[1];
        this.edit(tr('Copy'), () => { for (let j = 1; j < k; j++) { const f = fit ? j / (k - 1) : j; put(dx * f, dy * f); } });
        n += k - 1;
        break;
      }
      if (!r.p) break;
      this.edit(tr('Copy'), () => put(r.p[0] - b[0], r.p[1] - b[1]));
      n++;
    }
    if (n) this.say(tr('{n} copies').replace('{n}', n));
  };
  /** An angle answered by a click (from the base point) or typed in degrees (counter-clockwise):
   *  page radians (y down). */
  const angleOf = (r, b) => r.num != null ? -r.num * Math.PI / 180 : angOf(b, r.p);
  R.rotate = async function () {
    const sel = await this.objects(tr('Select objects to rotate'));
    const b = await Cad.basePoint(this, sel);
    let keep = false, ref = 0, r;
    for (;;) {
      r = await this.point(tr('Specify rotation angle (degrees, counter-clockwise) or click'), { base: b, angle: true, ortho: true, options: [['C', tr('Copy')], ['R', tr('Reference')]], preview: p => ({ models: movedCopies(sel, rot(b, angOf(b, p) - ref)).map(m => m), lines: [[b, p]] }) });
      if (r && r.opt === 'C') { keep = true; this.say(tr('Rotating a copy')); continue; }
      if (r && r.opt === 'R') {
        const a = await this.point(tr('Specify the reference angle (degrees, or click two points)'), { angle: true, def: 0 });
        if (a && a.p) { const a2 = (await this.mustPoint(tr('Specify second point'), { base: a.p })).p; ref = angOf(a.p, a2); }
        else if (a && a.num != null) ref = -a.num * Math.PI / 180;
        const nr = await this.point(tr('Specify the new angle (degrees, or click)'), { base: b, angle: true, ortho: true, preview: p => ({ models: movedCopies(sel, rot(b, angOf(b, p) - ref)), lines: [[b, p]] }) });
        if (!nr) return;
        r = nr; break;
      }
      break;
    }
    if (!r) return;
    const ang = angleOf(r, b) - ref;
    this.edit(tr('Rotate'), () => { sel.forEach(m => { const t = keep ? newId(A().clone(m)) : m; xform(t, rot(b, ang), true); if (keep) this.add(t); }); });
    this.say(tr('Rotated {a}°').replace('{a}', (+(-ang * 180 / Math.PI).toFixed(2))));
  };
  R.scale = async function () {
    const sel = await this.objects(tr('Select objects to scale'));
    const b = await Cad.basePoint(this, sel);
    const sc = this.scale(), U = GP.measure.UNITS[sc.unit === 'ft-in' ? 'ft' : sc.unit];
    let f = null, keep = false;
    for (;;) {
      const r = await this.point(tr('Specify scale factor'), { base: b, number: true, options: [['C', tr('Copy')], ['R', tr('Reference')]] });
      if (!r) return;
      if (r.opt === 'C') { keep = true; this.say(tr('Scaling a copy')); continue; }
      if (r.opt === 'R') {
        const a = await this.point(tr('Specify reference length (type it, or click two points)'), { base: b, ortho: false, preview: () => null });
        let ref;
        if (a && a.p && !a.typed) { const p2 = (await this.mustPoint(tr('Specify second point'), { base: a.p })).p; ref = GP.dist(a.p, p2); }
        else if (a && a.p) ref = GP.dist(b, a.p);
        if (!ref) return;
        const nl = await this.point(tr('Specify new length ({u})').replace('{u}', fmtLen(ref, sc)), { base: b, preview: p => { const g = GP.dist(b, p) / ref; return { models: movedCopies(sel, q => [b[0] + (q[0] - b[0]) * g, b[1] + (q[1] - b[1]) * g]) }; } });
        if (!nl || !nl.p) return;
        f = GP.dist(b, nl.p) / ref;
      } else if (r.num != null) f = r.num;
      else if (r.p) f = GP.dist(b, r.p) * sc.f / U;
      break;
    }
    if (!f || !isFinite(f) || f <= 0) return this.say(tr('The factor must be more than 0'));
    this.edit(tr('Scale'), () => { sel.forEach(m => { const t = keep ? newId(A().clone(m)) : m; A().mapPoints(t, q => [b[0] + (q[0] - b[0]) * f, b[1] + (q[1] - b[1]) * f]); if (t.props.fontsize && t.rect) t.props.fontsize *= f; if (keep) this.add(t); }); });
    this.say(tr('Scaled by {f}').replace('{f}', +f.toFixed(4)));
  };
  R.offset = async function () {
    const sc = this.scale();
    let d = this.offsetDist, through = false, erase = !!GP.settings.get('cad_offset_erase', false);
    for (;;) {
      const r = await this.length(tr('Specify offset distance'), { options: [['T', tr('Through')], ['E', tr('Erase')]], def: d ? fmtLen(d, sc) : null });
      if (r && r.opt === 'E') { const e = await this.text(tr('Erase source object after offsetting?'), { options: [['Y', tr('Yes')], ['N', tr('No')]], def: erase ? tr('Yes') : tr('No') }); if (e && e.opt) { erase = e.opt === 'Y'; GP.settings.set('cad_offset_erase', erase); } continue; }
      if (r && r.opt === 'T') through = true;
      else if (r && r.len != null) d = r.len;
      break;
    }
    if (!through && !d) return this.say(tr('Type the offset distance first'));
    if (!through) this.offsetDist = d;
    const ok = m => !!pathOf(m) && m.kind !== 'ink';
    for (;;) {
      const pk = await this.pick(tr('Select object to offset (Enter to finish)'), { filter: ok, options: [['U', tr('Undo')]] });
      if (!pk) return;
      if (pk.opt === 'U') { this.doc().undo(); continue; }
      const m = pk.m, P = pathOf(m);
      const sideOf = q => { const C = cum(P), s = project(C, q), a = at(C, Math.max(0, s - 0.5)), b = at(C, Math.min(C.L, s + 0.5)); return (b[0] - a[0]) * (q[1] - a[1]) - (b[1] - a[1]) * (q[0] - a[0]) > 0 ? 1 : -1; };
      const build = q => {
        const dist = through ? (() => { const C = cum(P), s = project(C, q); return GP.dist(q, at(C, s)); })() : d;
        if (m.kind === 'circle') { const c = m.pts[0], rr = GP.dist(c, m.pts[1]), out = GP.dist(c, q) > rr ? 1 : -1, nr = rr + out * dist; if (nr <= 0) return null; const n = newId(A().clone(m)); n.pts = [c.slice(), [c[0] + nr, c[1]]]; return n; }
        if (m.kind === 'ellipse') { const rr = m.rect, inside = q[0] > rr[0] && q[0] < rr[2] && q[1] > rr[1] && q[1] < rr[3], s = inside ? -dist : dist; const n = newId(A().clone(m)); n.rect = [rr[0] - s, rr[1] - s, rr[2] + s, rr[3] + s]; return n.rect[2] > n.rect[0] && n.rect[3] > n.rect[1] ? n : null; }
        return fromPath(m, Cad.offsetPts(P.pts, P.closed, -sideOf(q) * dist), P.closed, m.kind === 'arc');
      };
      const s = await this.mustPoint(through ? tr('Specify through point') : tr('Specify point on side to offset'), { preview: q => { const n = build(q); return { models: n ? [n] : [] }; } });
      if (!s.p) return;
      const n = build(s.p);
      if (n) this.edit(tr('Offset'), () => { this.add(n); if (erase) this.remove([m.id]); });
    }
  };

  // ================================================================ Fillet and Chamfer
  /** Pick a line or the end part of a polyline: {m, a, b, ia, ib, p, inner, e} or {opt}. */
  async function pickLine(self, prompt, options) {
    for (;;) {
      const pk = await self.pick(prompt, { options, filter: m => ['line', 'arrow', 'polyline', 'm_length'].includes(m.kind), miss: tr('Click a line or the end part of a polyline') });
      if (!pk) return null;
      if (pk.opt) return pk;
      const m = pk.m, P = m.pts, n = P.length;
      let sk = 1, bd = Infinity;
      for (let k = 1; k < n; k++) { const d = GP.segDist(pk.p, P[k - 1], P[k]); if (d < bd) { bd = d; sk = k; } }
      if (n > 2 && sk !== 1 && sk !== n - 1) { self.say(tr('Click the first or last part of a polyline')); continue; }
      const inner = n > 2 ? (sk === 1 ? 1 : n - 2) : -1;
      return { m, a: P[sk - 1], b: P[sk], ia: sk - 1, ib: sk, p: pk.p, inner, e: pk.e };
    }
  }
  /** Where two picked lines meet, and for each line which end moves. */
  function corner(L1, L2) {
    const X = GP.geom.lineX(L1.a, L1.b, L2.a, L2.b);
    if (!X) return null;
    const side = L => {
      const u0 = [L.b[0] - L.a[0], L.b[1] - L.a[1]], t = q => (q[0] - X[0]) * u0[0] + (q[1] - X[1]) * u0[1];
      const ta = t(L.a), tb = t(L.b), tp = t(L.p);
      let keepA;
      if (L.inner >= 0) keepA = L.ia === L.inner;
      else if (Math.sign(ta) === Math.sign(tb)) keepA = Math.abs(ta) >= Math.abs(tb);
      else keepA = Math.sign(ta) === Math.sign(tp);
      const keep = keepA ? L.a : L.b, d = GP.dist(keep, X) || 1;
      return { keep, u: [(keep[0] - X[0]) / d, (keep[1] - X[1]) / d], move: keepA ? L.ib : L.ia };
    };
    return { X, s1: side(L1), s2: side(L2) };
  }
  const setEnd = (L, idx, q) => { L.m.pts[idx] = q; L.m.modified = stamp(); };
  /** Tangent points and arc for a corner X between unit directions u1, u2 and radius r. */
  function filletGeom(X, u1, u2, r) {
    const th = Math.acos(GP.clamp(u1[0] * u2[0] + u1[1] * u2[1], -1, 1));
    if (th < 1e-3 || Math.PI - th < 1e-3) return null;
    const d = r / Math.tan(th / 2), T1 = [X[0] + u1[0] * d, X[1] + u1[1] * d], T2 = [X[0] + u2[0] * d, X[1] + u2[1] * d];
    let bis = [u1[0] + u2[0], u1[1] + u2[1]]; const bl = Math.hypot(bis[0], bis[1]) || 1; bis = [bis[0] / bl, bis[1] / bl];
    const cd = r / Math.sin(th / 2), C0 = [X[0] + bis[0] * cd, X[1] + bis[1] * cd], mid = [C0[0] - bis[0] * r, C0[1] - bis[1] * r];
    return { T1, T2, mid, C0, d };
  }
  /** The points of a rounded corner (for polylines): tangent point, points on the arc, tangent point. */
  function roundCorner(prev, X, next, r, n = 8) {
    const u1 = unitDir(X, prev), u2 = unitDir(X, next), g = filletGeom(X, u1, u2, r);
    if (!g || g.d > GP.dist(X, prev) + 1e-6 || g.d > GP.dist(X, next) + 1e-6) return null;
    const a0 = angOf(g.C0, g.T1), a1 = angOf(g.C0, g.T2);
    let da = a1 - a0; while (da > Math.PI) da -= 2 * Math.PI; while (da < -Math.PI) da += 2 * Math.PI;
    const out = []; for (let k = 0; k <= n; k++) { const t = a0 + da * k / n; out.push([g.C0[0] + r * Math.cos(t), g.C0[1] + r * Math.sin(t)]); }
    return out;
  }
  /** Round (or bevel) every corner of a polyline or polygon. */
  function polyCorners(m, fn) {
    const P = m.pts, closed = m.kind === 'polygon' || m.kind === 'm_area', n = P.length, out = [];
    let done = 0;
    for (let k = 0; k < n; k++) {
      if (!closed && (k === 0 || k === n - 1)) { out.push(P[k].slice()); continue; }
      const prev = P[(k - 1 + n) % n], next = P[(k + 1) % n], c = fn(prev, P[k], next);
      if (c) { out.push(...c); done++; } else out.push(P[k].slice());
    }
    return { pts: out, done };
  }
  R.fillet = async function () {
    let multiple = false, steps = 0;
    const trim = () => GP.settings.get('cad_fillet_trim', true);
    for (;;) {
      const L1 = await pickLine(this, tr('Select first object (radius {r})').replace('{r}', fmtLen(this.filletR, this.scale())), [['U', tr('Undo')], ['P', tr('Polyline')], ['R', tr('Radius')], ['T', tr('Trim')], ['M', tr('Multiple')]]);
      if (!L1) return;
      if (L1.opt === 'R') { const L = await this.length(tr('Specify fillet radius'), { def: fmtLen(this.filletR, this.scale()) }); if (L && L.len != null) this.filletR = L.len; continue; }
      if (L1.opt === 'M') { multiple = true; this.say(tr('Multiple: keep picking pairs; Enter to finish')); continue; }
      if (L1.opt === 'U') { if (steps) { this.doc().undo(); steps--; } continue; }
      if (L1.opt === 'T') { const t = await this.text(tr('Enter Trim mode option'), { options: [['T', tr('Trim')], ['N', tr('No trim')]], def: trim() ? tr('Trim') : tr('No trim') }); if (t && t.opt) GP.settings.set('cad_fillet_trim', t.opt === 'T'); continue; }
      if (L1.opt === 'P') {
        const pk = await this.pick(tr('Select 2D polyline'), { filter: m => ['polyline', 'polygon', 'm_poly', 'm_area'].includes(m.kind) && m.pts.length >= 3 });
        if (!pk) continue;
        const r = this.filletR; if (r <= 0) { this.say(tr('Set a radius first (R)')); continue; }
        const res = polyCorners(pk.m, (a, x, b) => roundCorner(a, x, b, r));
        if (!res.done) { this.say(tr('The corners are too short for that radius')); continue; }
        this.edit(tr('Fillet'), () => { pk.m.pts = res.pts; pk.m.modified = stamp(); });
        this.say(tr('{n} corners filleted').replace('{n}', res.done)); steps++;
        if (!multiple) return; continue;
      }
      const L2 = await pickLine(this, tr('Select second object (Shift+click: a sharp corner)'));
      if (!L2 || L2.opt) return;
      if (L1.m === L2.m) { this.say(tr('Pick two different lines')); continue; }
      const K = corner(L1, L2);
      if (!K) { this.say(tr('The lines are parallel')); continue; }
      const r = L2.e && L2.e.shiftKey ? 0 : this.filletR;
      const g = r > 0 ? filletGeom(K.X, K.s1.u, K.s2.u, r) : null;
      if (r > 0 && !g) { this.say(tr('The lines are parallel')); continue; }
      this.edit(tr('Fillet'), () => {
        if (r <= 0) { setEnd(L1, K.s1.move, K.X.slice()); setEnd(L2, K.s2.move, K.X.slice()); return; }
        if (trim()) { setEnd(L1, K.s1.move, g.T1); setEnd(L2, K.s2.move, g.T2); }
        const arc = A().create('arc', L1.m.page, { pts: [g.T1, g.mid, g.T2] });
        Object.assign(arc.props, { stroke: L1.m.props.stroke, width: L1.m.props.width });
        this.add(arc);
      });
      steps++;
      if (!multiple) return;
    }
  };
  R.chamfer = async function () {
    let multiple = false, steps = 0;
    const trim = () => GP.settings.get('cad_fillet_trim', true);
    const how = () => this.chamferAngle ? tr('length {a}, angle {g}°').replace('{a}', fmtLen(this.chamferAngle[0], this.scale())).replace('{g}', this.chamferAngle[1]) : tr('distances {a}, {b}').replace('{a}', fmtLen(this.chamfer[0], this.scale())).replace('{b}', fmtLen(this.chamfer[1], this.scale()));
    /** The two distances along the lines, for a corner of angle th (radians). */
    const dists = th => { if (!this.chamferAngle) return this.chamfer.slice(); const [d1, g] = this.chamferAngle, al = g * Math.PI / 180, third = Math.PI - th - al; return [d1, third > 1e-6 ? d1 * Math.sin(al) / Math.sin(third) : d1]; };
    for (;;) {
      const L1 = await pickLine(this, tr('Select first line ({how})').replace('{how}', how()), [['U', tr('Undo')], ['P', tr('Polyline')], ['D', tr('Distance')], ['A', tr('Angle')], ['T', tr('Trim')], ['M', tr('Multiple')]]);
      if (!L1) return;
      if (L1.opt === 'D') {
        const a = await this.length(tr('Specify first chamfer distance'), { def: fmtLen(this.chamfer[0], this.scale()) }); if (a && a.len != null) this.chamfer[0] = a.len;
        const b = await this.length(tr('Specify second chamfer distance'), { def: fmtLen(this.chamfer[0], this.scale()) }); this.chamfer[1] = b && b.len != null ? b.len : this.chamfer[0];
        this.chamferAngle = null; continue;
      }
      if (L1.opt === 'A') {
        const a = await this.length(tr('Specify chamfer length on the first line'), { def: fmtLen(this.chamfer[0], this.scale()) });
        const g = await this.number(tr('Specify chamfer angle from the first line'), 45);
        this.chamferAngle = [a && a.len != null ? a.len : this.chamfer[0], g && g.num != null ? g.num : 45]; continue;
      }
      if (L1.opt === 'M') { multiple = true; continue; }
      if (L1.opt === 'U') { if (steps) { this.doc().undo(); steps--; } continue; }
      if (L1.opt === 'T') { const t = await this.text(tr('Enter Trim mode option'), { options: [['T', tr('Trim')], ['N', tr('No trim')]], def: trim() ? tr('Trim') : tr('No trim') }); if (t && t.opt) GP.settings.set('cad_fillet_trim', t.opt === 'T'); continue; }
      if (L1.opt === 'P') {
        const pk = await this.pick(tr('Select 2D polyline'), { filter: m => ['polyline', 'polygon', 'm_poly', 'm_area'].includes(m.kind) && m.pts.length >= 3 });
        if (!pk) continue;
        const res = polyCorners(pk.m, (a, x, b) => {
          const u1 = unitDir(x, a), u2 = unitDir(x, b), th = Math.acos(GP.clamp(u1[0] * u2[0] + u1[1] * u2[1], -1, 1)), [d1, d2] = dists(th);
          if (d1 > GP.dist(x, a) || d2 > GP.dist(x, b) || (d1 <= 0 && d2 <= 0)) return null;
          return [[x[0] + u1[0] * d1, x[1] + u1[1] * d1], [x[0] + u2[0] * d2, x[1] + u2[1] * d2]];
        });
        if (!res.done) { this.say(tr('The corners are too short for those distances')); continue; }
        this.edit(tr('Chamfer'), () => { pk.m.pts = res.pts; pk.m.modified = stamp(); });
        this.say(tr('{n} corners chamfered').replace('{n}', res.done)); steps++;
        if (!multiple) return; continue;
      }
      const L2 = await pickLine(this, tr('Select second line (Shift+click: a sharp corner)')); if (!L2 || L2.opt) return;
      if (L1.m === L2.m) { this.say(tr('Pick two different lines')); continue; }
      const K = corner(L1, L2); if (!K) { this.say(tr('The lines are parallel')); continue; }
      const th = Math.acos(GP.clamp(K.s1.u[0] * K.s2.u[0] + K.s1.u[1] * K.s2.u[1], -1, 1));
      const [d1, d2] = L2.e && L2.e.shiftKey ? [0, 0] : dists(th);
      this.edit(tr('Chamfer'), () => {
        const T1 = [K.X[0] + K.s1.u[0] * d1, K.X[1] + K.s1.u[1] * d1], T2 = [K.X[0] + K.s2.u[0] * d2, K.X[1] + K.s2.u[1] * d2];
        if (trim() || (d1 <= 0 && d2 <= 0)) { setEnd(L1, K.s1.move, T1); setEnd(L2, K.s2.move, T2); }
        if (d1 > 0 || d2 > 0) { const l = A().create('line', L1.m.page, { pts: [T1, T2] }); Object.assign(l.props, { stroke: L1.m.props.stroke, width: L1.m.props.width }); this.add(l); }
      });
      steps++;
      if (!multiple) return;
    }
  };

  // ================================================================ Array
  async function arrayRun(self, type) {
    const sel = await self.objects(tr('Select objects to array'));
    if (!type) {
      const t = await self.text(tr('Enter array type'), { options: [['R', tr('Rectangular')], ['PA', tr('PAth')], ['PO', tr('POlar')]], def: tr('Rectangular') });
      type = t && t.opt ? t.opt : 'R';
    }
    const sc = self.scale();
    if (type === 'R') {
      const rows = Math.max(1, Math.round(((await self.number(tr('Enter the number of rows'), 1)) || { num: 1 }).num));
      const cols = Math.max(1, Math.round(((await self.number(tr('Enter the number of columns'), 4)) || { num: 4 }).num));
      const bb = sel.map(m => A().bbox(m)).reduce((a, b) => GP.rectUnion(a, b));
      let dx = 0, dy = 0;
      if (cols > 1) { const r = await self.length(tr('Specify the distance between columns'), { def: fmtLen(bb[2] - bb[0], sc) }); dx = r && r.len != null ? r.len : bb[2] - bb[0]; }
      if (rows > 1) { const r = await self.length(tr('Specify the distance between rows (down)'), { def: fmtLen(bb[3] - bb[1], sc) }); dy = r && r.len != null ? r.len : bb[3] - bb[1]; }
      self.edit(tr('Array'), () => { for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) if (i || j) sel.forEach(m => self.add(newId(xform(A().clone(m), shift(dx * j, dy * i))))); });
      return self.say(tr('{n} copies').replace('{n}', rows * cols - 1));
    }
    if (type === 'PO') {
      const c = (await self.mustPoint(tr('Specify center point of array'))).p;
      const n = Math.max(2, Math.round(((await self.number(tr('Enter the number of items'), 6)) || { num: 6 }).num));
      const fill = ((await self.number(tr('Specify the angle to fill (+ = counter-clockwise)'), 360)) || { num: 360 }).num;
      const step = (Math.abs(fill) >= 360 ? fill / n : fill / (n - 1)) * Math.PI / 180;
      self.edit(tr('Array'), () => { for (let k = 1; k < n; k++) sel.forEach(m => self.add(newId(xform(A().clone(m), rot(c, -step * k), true)))); });
      return self.say(tr('{n} copies').replace('{n}', n - 1));
    }
    // along a path
    const ids = new Set(sel.map(m => m.id));
    const pk = await self.pick(tr('Select path curve'), { filter: m => lineish(m) && !ids.has(m.id) });
    if (!pk) return;
    const P = pathOf(pk.m), C = cum(P);
    const nr = await self.number(tr('Enter the number of items along the path'), 5);
    const n = Math.max(2, Math.round(nr && nr.num ? nr.num : 5));
    const bb = sel.map(m => A().bbox(m)).reduce((a, b) => GP.rectUnion(a, b));
    const br = await self.point(tr('Specify base point <the middle of the objects>'));
    const base = br && br.p ? br.p : [(bb[0] + bb[2]) / 2, (bb[1] + bb[3]) / 2];
    const al = await self.text(tr('Align items to the path?'), { options: [['Y', tr('Yes')], ['N', tr('No')]], def: tr('Yes') });
    const align = !(al && al.opt === 'N');
    const tangent = s => { const a = at(C, Math.max(0, s - 0.5)), b = at(C, Math.min(C.L, s + 0.5)); return angOf(a, b); };
    const t0 = tangent(0);
    self.edit(tr('Array'), () => {
      for (let k = 0; k < n; k++) {
        const s = P.closed ? C.L * k / n : C.L * k / (n - 1), q = at(C, s), a = align ? tangent(s) - t0 : 0;
        sel.forEach(m => { const t = k ? newId(A().clone(m)) : m; xform(t, p => { const r0 = rot(base, a)(p); return [r0[0] + q[0] - base[0], r0[1] + q[1] - base[1]]; }, true); if (k) self.add(t); });
      }
    });
    self.say(tr('{n} items along the path').replace('{n}', n));
  }
  R.array = function () { return arrayRun(this, null); };
  R.arrayrect = function () { return arrayRun(this, 'R'); };
  R.arraypolar = function () { return arrayRun(this, 'PO'); };
  R.arraypath = function () { return arrayRun(this, 'PA'); };

  // ================================================================ Erase, Oops
  R.erase = async function () {
    const sel = await this.objects(tr('Select objects to erase'));
    this.lastErased = sel.map(m => A().clone(m));
    this.doc().removeMarkups(sel.map(m => m.id), tr('Erase'));
    this.view.select([]);
    this.say(tr('Erased {n}').replace('{n}', sel.length));
  };
  R.oops = async function () {
    const L = this.lastErased; if (!L || !L.length) return this.say(tr('Nothing erased to bring back'));
    this.cmd.page = L[0].page;
    this.edit(tr('Oops'), () => { const d = this.doc(); L.forEach(m => { if (!d.find(m.id)) this.add(A().clone(m)); }); return { pages: L.map(m => m.page) }; });
    this.say(tr('{n} brought back').replace('{n}', L.length)); this.lastErased = null;
  };

  // ================================================================ Lengthen
  /** Change the length of an open object at the end nearest p to newL (points). */
  function relength(m, p, newL) {
    if (m.kind === 'arc') {
      const [a, mid, b] = m.pts, c = GP.geom.circle3(a, mid, b); if (!c) return false;
      const r = GP.dist(c, a), a0 = angOf(c, a), am = angOf(c, mid), a1 = angOf(c, b);
      const norm = x => { while (x < 0) x += 2 * Math.PI; while (x >= 2 * Math.PI) x -= 2 * Math.PI; return x; };
      const dir = norm(am - a0) < norm(a1 - a0) ? 1 : -1, sweep = dir > 0 ? norm(a1 - a0) : norm(a0 - a1);
      const ns = newL / r; if (ns <= 0 || ns >= 2 * Math.PI) return false;
      const atEnd = GP.dist(p, b) <= GP.dist(p, a);
      const pt = t => [c[0] + r * Math.cos(t), c[1] + r * Math.sin(t)];
      if (atEnd) m.pts = [a, pt(a0 + dir * ns / 2), pt(a0 + dir * ns)];
      else { const s0 = a1 - dir * ns; m.pts = [pt(s0), pt(s0 + dir * ns / 2), b]; }
      void sweep; m.modified = stamp(); return true;
    }
    if (!isOpen(m)) return false;
    const P = m.pts, C = cum({ pts: P, closed: false }), atEnd = project(C, p) >= C.L / 2;
    if (newL <= 0) return false;
    if (newL < C.L) m.pts = atEnd ? sub(C, 0, newL) : sub(C, C.L - newL, C.L);
    else {
      const n = P.length, a = atEnd ? P[n - 2] : P[1], e = atEnd ? P[n - 1] : P[0], u = unitDir(a, e), add = newL - C.L;
      const q = [e[0] + u[0] * add, e[1] + u[1] * add];
      if (atEnd) m.pts[n - 1] = q; else m.pts[0] = q;
    }
    m.modified = stamp(); return true;
  }
  const pathLen = m => { if (m.kind === 'arc') { const [a, mid, b] = m.pts, c = GP.geom.circle3(a, mid, b); return c ? cum(pathOf(m)).L : 0; } return cum(pathOf(m)).L; };
  R.lengthen = async function () {
    const sc = this.scale(), ok = m => isOpen(m) || m.kind === 'arc';
    const desc = () => ({ DE: tr('Delta {v}').replace('{v}', fmtLen(this.lenVal || 0, sc)), P: tr('Percent {v}%').replace('{v}', this.lenVal || 100), T: tr('Total {v}').replace('{v}', fmtLen(this.lenVal || 0, sc)), DY: tr('Dynamic') })[this.lenMode || 'DE'];
    for (;;) {
      const pk = await this.pick(tr('Select an object to measure or'), { filter: ok, options: [['DE', tr('DElta')], ['P', tr('Percent')], ['T', tr('Total')], ['DY', tr('DYnamic')]], miss: tr('Click a line, polyline or arc') });
      if (!pk) return;
      if (!pk.opt) { this.say(tr('Current length: {l}').replace('{l}', fmtLen(pathLen(pk.m), sc))); continue; }
      this.lenMode = pk.opt;
      if (pk.opt === 'DE') { const t = await this.text(tr('Enter delta length (negative shortens)'), { def: fmtLen(this.lenVal || 0, sc) }); const v = t && t.text != null ? Cad.parseLen(t.text, sc) : this.lenVal; if (!isFinite(v)) return this.say(tr('Type a length, like 10\' or 6 1/2"')); this.lenVal = v; }
      else if (pk.opt === 'P') { const n = await this.number(tr('Enter percentage length'), this.lenVal || 100); this.lenVal = n && n.num != null ? n.num : 100; }
      else if (pk.opt === 'T') { const L = await this.length(tr('Specify total length'), { def: this.lenVal ? fmtLen(this.lenVal, sc) : null }); if (L && L.len != null) this.lenVal = L.len; }
      break;
    }
    this.say(desc());
    for (;;) {
      const pk = await this.pick(tr('Select an object to change (near the end to change)'), { filter: ok, options: [['U', tr('Undo')]] });
      if (!pk) return;
      if (pk.opt === 'U') { this.doc().undo(); continue; }
      const m = pk.m, L = pathLen(m);
      let newL;
      if (this.lenMode === 'DY') {
        const C = cum(pathOf(m)), atEnd = project(C, pk.p) >= C.L / 2, e = atEnd ? at(C, C.L) : at(C, 0), a = atEnd ? at(C, Math.max(0, C.L - 1)) : at(C, Math.min(C.L, 1)), u = unitDir(a, e);
        const calc = p => L + (p[0] - e[0]) * u[0] + (p[1] - e[1]) * u[1];
        const r = await this.mustPoint(tr('Specify new end point'), { preview: p => { const c = A().clone(m); return { models: relength(c, pk.p, calc(p)) ? [c] : [] }; } });
        if (!r.p) continue;
        newL = calc(r.p);
      } else if (this.lenMode === 'P') newL = L * (this.lenVal || 100) / 100;
      else if (this.lenMode === 'T') newL = this.lenVal;
      else newL = L + (this.lenVal || 0);
      const test = A().clone(m);
      if (!newL || !relength(test, pk.p, newL)) { this.say(tr('That would make it zero length or less')); continue; }
      this.edit(tr('Lengthen'), () => relength(m, pk.p, newL));
      this.say(tr('New length: {l}').replace('{l}', fmtLen(newL, sc)));
    }
  };

  // ================================================================ Align
  R.align = async function () {
    const sel = await this.objects(tr('Select objects to align'));
    this.view.tools.snapSkip = new Set(sel.map(m => m.id));
    const s1 = (await this.mustPoint(tr('Specify first source point'))).p;
    const d1 = (await this.mustPoint(tr('Specify first destination point'), { base: s1 })).p;
    const s2r = await this.point(tr('Specify second source point (Enter to just move)'));
    if (!s2r || !s2r.p) { this.edit(tr('Align'), () => sel.forEach(m => xform(m, shift(d1[0] - s1[0], d1[1] - s1[1])))); return; }
    const s2 = s2r.p, d2 = (await this.mustPoint(tr('Specify second destination point'), { base: d1 })).p;
    const ys = await this.text(tr('Scale objects based on alignment points?'), { options: [['Y', tr('Yes')], ['N', tr('No')]], def: tr('No') });
    const f = ys && ys.opt === 'Y' && GP.dist(s1, s2) > 1e-9 ? GP.dist(d1, d2) / GP.dist(s1, s2) : 1;
    const a = angOf(d1, d2) - angOf(s1, s2), c = Math.cos(a), s = Math.sin(a);
    const fn = q => { const x = (q[0] - s1[0]) * f, y = (q[1] - s1[1]) * f; return [d1[0] + x * c - y * s, d1[1] + x * s + y * c]; };
    this.edit(tr('Align'), () => sel.forEach(m => { xform(m, fn, true); if (m.props.fontsize && m.rect) m.props.fontsize *= f; }));
    this.say(tr('Aligned {n}').replace('{n}', sel.length));
  };

  // ================================================================ Blend, Break at point
  /** The end of an open object nearest p, and its direction outward. */
  function endOf(m, p) {
    const P = pathOf(m).pts, n = P.length, C = cum({ pts: P, closed: false }), atEnd = project(C, p) >= C.L / 2;
    const e = atEnd ? P[n - 1] : P[0], a = atEnd ? P[n - 2] : P[1];
    return { e: e.slice(), u: unitDir(a, e) };
  }
  R.blend = async function () {
    const ok = m => isOpen(m) || m.kind === 'arc' || m.kind === 'curve';
    const a = await this.pick(tr('Select first object (near the end to join)'), { filter: ok, miss: tr('Click an open line, polyline or arc') });
    if (!a) return;
    const b = await this.pick(tr('Select second object (near the end to join)'), { filter: m => ok(m) && m.id !== a.m.id, miss: tr('Click an open line, polyline or arc') });
    if (!b) return;
    const E1 = endOf(a.m, a.p), E2 = endOf(b.m, b.p), k = GP.dist(E1.e, E2.e) / 3;
    if (k < 1e-6) return this.say(tr('The ends already meet'));
    const P1 = [E1.e[0] + E1.u[0] * k, E1.e[1] + E1.u[1] * k], P2 = [E2.e[0] + E2.u[0] * k, E2.e[1] + E2.u[1] * k], pts = [];
    for (let j = 0; j <= 32; j++) { const t = j / 32, s = 1 - t; pts.push([0, 1].map(c => s * s * s * E1.e[c] + 3 * s * s * t * P1[c] + 3 * s * t * t * P2[c] + t * t * t * E2.e[c])); }
    const m = A().create('polyline', a.m.page, { pts });
    Object.assign(m.props, { stroke: a.m.props.stroke, width: a.m.props.width });
    m.subject = tr('Blend');
    this.edit(tr('Blend'), () => this.add(m));
  };
  R.breakatpoint = async function () {
    const pk = await this.pick(tr('Select object to break'), { filter: lineish });
    if (!pk) return;
    const m = pk.m;
    const r = await this.mustPoint(tr('Specify break point'));
    if (!r.p) return;
    const P = pathOf(m), C = cum(P), s = project(C, r.p), arcLike = m.kind === 'arc' || m.kind === 'circle';
    if (!P.closed && (s < 1e-3 || s > C.L - 1e-3)) return this.say(tr('That is the end of the object: nothing to break'));
    this.edit(tr('Break at point'), () => {
      this.remove([m.id]);
      if (P.closed) { this.add(fromPath(m, sub(C, s, s + C.L, true), false, false)); return; }
      this.add(fromPath(m, sub(C, 0, s), false, arcLike)); this.add(fromPath(m, sub(C, s, C.L), false, arcLike));
    });
    this.say(tr('Broken in two'));
  };

  // ================================================================ Points, Divide, Measure
  function pointMark(page, p) {
    const m = A().create('circle', page, { pts: [p.slice(), [p[0] + 1.5, p[1]]] });
    Object.assign(m.props, { stroke: '#0050ff', fill: '#0050ff', width: 0.5, cadpoint: true });
    m.subject = tr('Point');
    return m;
  }
  R.point = async function () {
    for (;;) {
      const r = await this.point(tr('Specify a point (Enter to finish)'));
      if (!r || !r.p) return;
      this.edit(tr('Point'), () => this.add(pointMark(this.cmd.page, r.p)));
    }
  };
  R.divide = async function () {
    const pk = await this.pick(tr('Select object to divide'), { filter: lineish });
    if (!pk) return;
    const nr = await this.number(tr('Enter the number of segments'), 4);
    const n = Math.round(nr && nr.num ? nr.num : 4);
    if (n < 2 || n > 32767) return this.say(tr('Enter a number from 2 to 32767'));
    const P = pathOf(pk.m), C = cum(P), list = [];
    for (let k = P.closed ? 0 : 1; k < n; k++) list.push(at(C, C.L * k / n));
    this.edit(tr('Divide'), () => list.forEach(q => this.add(pointMark(pk.m.page, q))));
    this.say(tr('{n} points, {d} apart').replace('{n}', list.length).replace('{d}', fmtLen(C.L / n, this.scale())));
  };
  R.measure = async function () {
    const pk = await this.pick(tr('Select object to measure (near the end to start from)'), { filter: lineish });
    if (!pk) return;
    const L0 = await this.length(tr('Specify length of segment'));
    if (!L0 || !L0.len) return;
    const P = pathOf(pk.m), C = cum(P), fromEnd = !P.closed && project(C, pk.p) > C.L / 2, list = [];
    for (let s = L0.len; s < C.L - 1e-6; s += L0.len) list.push(at(C, fromEnd ? C.L - s : s));
    if (!list.length) return this.say(tr('The object is shorter than that'));
    this.edit(tr('Measure'), () => list.forEach(q => this.add(pointMark(pk.m.page, q))));
    this.say(tr('{n} points').replace('{n}', list.length));
  };

  // ================================================================ Overkill
  R.overkill = async function () {
    const sel = await this.objects(tr('Select objects (Enter for everything on the page)'), { allOnEmpty: true });
    const list = (sel === 'all' ? (this.doc().markups[this.cmd.page] || []) : sel).filter(m => lineish(m) && !m.locked);
    const tol = 0.1, key = q => Math.round(q[0] / tol) + ',' + Math.round(q[1] / tol);
    const look = m => [m.kind === 'arrow' ? 'arrow' : '', m.props.stroke || '', +(m.props.width || 0).toFixed(2), m.props.dash || ''].join('|');
    const seen = new Map(), dup = [];
    for (const m of list) {
      const P = pathOf(m); let ks = P.pts.map(key);
      if (P.closed) { const k0 = ks.indexOf([...ks].sort()[0]); ks = ks.slice(k0).concat(ks.slice(0, k0)); const rv = [ks[0]].concat(ks.slice(1).reverse()); ks = [ks.join(';'), rv.join(';')].sort(); }
      else ks = [ks.join(';'), ks.slice().reverse().join(';')].sort();
      const k = m.kind.replace(/^(line|polyline|m_length|m_poly)$/, 'open') + '#' + look(m) + '#' + ks[0];
      if (seen.has(k)) dup.push(m.id); else seen.set(k, m);
    }
    // straight lines lying on the same line and overlapping: one line covering them all
    const dupSet = new Set(dup), lines = list.filter(m => m.kind === 'line' && !dupSet.has(m.id)), used = new Set(), merges = [];
    for (let x = 0; x < lines.length; x++) {
      if (used.has(lines[x].id)) continue;
      const a = lines[x], u = unitDir(a.pts[0], a.pts[1]), o = a.pts[0];
      const onLine = q => Math.abs((q[0] - o[0]) * u[1] - (q[1] - o[1]) * u[0]) < tol;
      const t = q => (q[0] - o[0]) * u[0] + (q[1] - o[1]) * u[1];
      let lo = Math.min(t(a.pts[0]), t(a.pts[1])), hi = Math.max(t(a.pts[0]), t(a.pts[1]));
      const group = [a];
      let grew = true;
      while (grew) {
        grew = false;
        for (let y = x + 1; y < lines.length; y++) {
          const b = lines[y]; if (used.has(b.id) || group.includes(b) || look(b) !== look(a) || !onLine(b.pts[0]) || !onLine(b.pts[1])) continue;
          const l2 = Math.min(t(b.pts[0]), t(b.pts[1])), h2 = Math.max(t(b.pts[0]), t(b.pts[1]));
          if (l2 <= hi + tol && h2 >= lo - tol) { lo = Math.min(lo, l2); hi = Math.max(hi, h2); group.push(b); grew = true; }
        }
      }
      if (group.length > 1) { group.forEach(g => used.add(g.id)); merges.push({ keep: a, rest: group.slice(1), pts: [[o[0] + u[0] * lo, o[1] + u[1] * lo], [o[0] + u[0] * hi, o[1] + u[1] * hi]] }); }
    }
    if (!dup.length && !merges.length) return this.say(tr('No duplicates or overlapping lines found'));
    this.edit(tr('Delete duplicates'), () => {
      this.remove(dup.concat(...merges.map(g => g.rest.map(r => r.id))));
      merges.forEach(g => { g.keep.pts = g.pts; g.keep.modified = stamp(); });
    });
    this.say(tr('{d} duplicates deleted, {m} overlapping lines merged').replace('{d}', dup.length).replace('{m}', merges.reduce((s, g) => s + g.rest.length, 0)));
  };

  // ================================================================ Polyline edit, Reverse
  function bspline(pts, closed, per = 10) {
    if (pts.length < 3) return pts.slice();
    const P = closed ? pts.concat(pts.slice(0, 2)) : [pts[0], pts[0]].concat(pts, [pts[pts.length - 1], pts[pts.length - 1]]), out = [];
    for (let k = 0; k + 3 < P.length + (closed ? 0 : 0); k++) {
      const [p0, p1, p2, p3] = [P[k], P[k + 1], P[k + 2], P[k + 3]];
      if (!p3) break;
      for (let j = 0; j < per; j++) {
        const t = j / per, t2 = t * t, t3 = t2 * t;
        const b0 = (1 - t) ** 3 / 6, b1 = (3 * t3 - 6 * t2 + 4) / 6, b2 = (-3 * t3 + 3 * t2 + 3 * t + 1) / 6, b3 = t3 / 6;
        out.push([0, 1].map(c => b0 * p0[c] + b1 * p1[c] + b2 * p2[c] + b3 * p3[c]));
      }
    }
    if (!closed) out.push(pts[pts.length - 1].slice());
    return out;
  }
  R.pedit = async function () {
    const pk = await this.pick(tr('Select polyline'), { filter: lineish, miss: tr('Click a polyline, line or arc') });
    if (!pk) return;
    const id = pk.m.id, doc = this.doc();
    let m = pk.m, steps = 0;
    if (!['polyline', 'polygon', 'm_poly'].includes(m.kind)) {
      const y = await this.text(tr('That isn\'t a polyline. Turn it into one?'), { options: [['Y', tr('Yes')], ['N', tr('No')]], def: tr('Yes') });
      if (y && y.opt === 'N') return;
      const P = pathOf(m);
      this.edit(tr('Polyline edit'), () => { m.kind = P.closed ? 'polygon' : 'polyline'; m.pts = P.pts; m.rect = null; m.strokes = null; m.modified = stamp(); });
      steps++;
    }
    for (;;) {
      m = doc.find(id); if (!m) return;
      const closed = m.kind === 'polygon';
      const r = await this.text(tr('Enter an option'), { options: [closed ? ['O', tr('Open')] : ['C', tr('Close')], ['J', tr('Join')], ['W', tr('Width')], ['F', tr('Fit')], ['S', tr('Spline')], ['D', tr('Decurve')], ['R', tr('Reverse')], ['U', tr('Undo')], ['X', tr('eXit')]] });
      if (!r || !r.opt || r.opt === 'X') return;
      const o = r.opt;
      if (o === 'U') { if (steps) { doc.undo(); steps--; } else this.say(tr('Nothing to undo')); continue; }
      if (o === 'W') { const w = await this.number(tr('Specify new width for all segments (points)'), m.props.width || 1); if (w && w.num > 0) { this.edit(tr('Width'), () => { m.props.width = w.num; m.modified = stamp(); }); steps++; } continue; }
      if (o === 'J') {
        const sel = await this.objects(tr('Select objects to join'), { fresh: true, filter: x => x.id !== id && ['line', 'polyline', 'arrow', 'arc'].includes(x.kind) });
        let chain = m.pts.map(p => p.slice()); const used = [];
        let grew = true;
        while (grew && !closed) {
          grew = false;
          for (const x of sel) {
            if (used.includes(x)) continue;
            const q = pathOf(x).pts, a = chain[0], b = chain[chain.length - 1], tol = 0.75;
            if (GP.dist(b, q[0]) < tol) chain = chain.concat(q.slice(1));
            else if (GP.dist(b, q[q.length - 1]) < tol) chain = chain.concat(q.slice(0, -1).reverse());
            else if (GP.dist(a, q[q.length - 1]) < tol) chain = q.slice(0, -1).concat(chain);
            else if (GP.dist(a, q[0]) < tol) chain = q.slice(1).reverse().concat(chain);
            else continue;
            used.push(x); grew = true;
          }
        }
        this.view.select([]);
        if (!used.length) { this.say(tr('Nothing to join: the ends must touch')); continue; }
        this.edit(tr('Join'), () => { m.pts = chain; m.modified = stamp(); this.remove(used.map(x => x.id)); });
        this.say(tr('{n} segments added to the polyline').replace('{n}', used.length)); steps++; continue;
      }
      this.edit(tr('Polyline edit'), () => {
        const src = m.props.fit_src || m.props.fit;
        if (o === 'C') m.kind = 'polygon';
        else if (o === 'O') m.kind = 'polyline';
        else if (o === 'R') m.pts = m.pts.slice().reverse();
        else if (o === 'F') { const base = src || m.pts; m.props.fit_src = base; m.pts = Cad.spline(closed ? base.concat([base[0]]) : base, 8); if (closed) m.pts.pop(); }
        else if (o === 'S') { const base = src || m.pts; m.props.fit_src = base; m.pts = bspline(base, closed); }
        else if (o === 'D') { if (src) m.pts = src.map(p => p.slice()); delete m.props.fit_src; delete m.props.fit; }
        m.modified = stamp();
      });
      steps++;
    }
  };
  R.reverse = async function () {
    const sel = await this.objects(tr('Select lines, polylines or arcs to reverse'), { filter: m => !!m.pts && m.pts.length >= 2 && m.kind !== 'circle' });
    this.edit(tr('Reverse'), () => sel.forEach(m => { m.pts = m.pts.slice().reverse(); m.modified = stamp(); }));
    this.say(tr('{n} reversed').replace('{n}', sel.length));
  };

  // ================================================================ Draw order, Group, List, Properties
  R.draworder = async function () {
    const sel = await this.objects(tr('Select objects'));
    const o = await this.text(tr('Enter object ordering option'), { options: [['A', tr('Above objects')], ['U', tr('Under objects')], ['F', tr('Front')], ['B', tr('Back')]], def: tr('Back') });
    const opt = (o && o.opt) || 'B', page = sel[0].page, ids = new Set(sel.map(m => m.id));
    let ref = null;
    if (opt === 'A' || opt === 'U') { const rs = await this.objects(tr('Select reference objects'), { fresh: true }); ref = new Set(rs.map(m => m.id)); this.view.select([...ids]); }
    this.edit(tr('Draw order'), () => {
      const d = this.doc(), list = d.markups[page], mine = list.filter(m => ids.has(m.id)), rest = list.filter(m => !ids.has(m.id));
      let out;
      if (opt === 'F') out = rest.concat(mine);
      else if (opt === 'B') out = mine.concat(rest);
      else {
        const idx = rest.map((m, k) => ref.has(m.id) ? k : -1).filter(k => k >= 0);
        const at0 = opt === 'A' ? Math.max(...idx) + 1 : Math.min(...idx);
        out = rest.slice(0, at0).concat(mine, rest.slice(at0));
      }
      d.markups[page] = out;
    });
  };
  R.group = async function () {
    const sel = await this.objects(tr('Select objects to group'));
    const gid = GP.uid();
    this.edit(tr('Group'), () => sel.forEach(m => { m.groupId = gid; }));
    this.say(tr('Group of {n} made: clicking one selects them all').replace('{n}', sel.length));
  };
  R.ungroup = async function () {
    const sel = await this.objects(tr('Select group'));
    this.edit(tr('Ungroup'), () => sel.forEach(m => { delete m.groupId; }));
    this.say(tr('Ungrouped {n}').replace('{n}', sel.length));
  };
  R.list = async function () {
    const sel = await this.objects(tr('Select objects to list'));
    const sc = this.scale(), U = GP.measure.UNITS[sc.unit === 'ft-in' ? 'in' : sc.unit];
    const xy = q => { const u = this.toUnits(q); return fmtLen(u[0] * U / sc.f, sc) + ', ' + fmtLen(u[1] * U / sc.f, sc); };
    const rows = sel.map(m => {
      const P = pathOf(m), out = [`<b>${GP.esc(A().LABELS[m.kind] || m.kind)}</b> · ${tr('page')} ${m.page + 1}${m.groupId ? ' · ' + tr('grouped') : ''}`];
      if (m.kind === 'circle') { const r = GP.dist(m.pts[0], m.pts[1]); out.push(tr('Center') + ': ' + xy(m.pts[0]), tr('Radius') + ': ' + fmtLen(r, sc), tr('Circumference') + ': ' + fmtLen(2 * Math.PI * r, sc)); }
      else if (P) {
        const C = cum(P); out.push((P.closed ? tr('Perimeter') : tr('Length')) + ': ' + fmtLen(C.L, sc));
        if (P.closed) out.push(tr('Area') + ': ' + (GP.measure.area(P.pts) * Math.pow(sc.f / GP.measure.UNITS[sc.unit === 'ft-in' ? 'ft' : sc.unit], 2)).toFixed(2) + (sc.unit === 'ft-in' ? ' sq ft' : ' sq ' + sc.unit));
        if (m.pts && m.pts.length <= 12) m.pts.forEach((q, k) => out.push(tr('Point {n}').replace('{n}', k + 1) + ': ' + xy(q)));
      }
      out.push(tr('Color') + ': ' + (m.props.stroke || '-') + ' · ' + tr('Line width') + ': ' + (m.props.width || 0) + ' pt' + (m.author ? ' · ' + GP.esc(m.author) : ''));
      return '<div class="cad-list-item">' + out.join('<br>') + '</div>';
    }).join('');
    GP.dialogs.html(tr('List'), `<div class="cad-list">${rows}</div>`, { wide: true });
  };
  R.properties = async function () {
    const sel = await this.objects(tr('Select objects'));
    this.view.select(sel.map(m => m.id));
    this.app.showRight('props');
  };

  // ================================================================ Draw: construction lines, points, donut, cloud, text, leader
  /** The part of an infinite line (through p, direction u) inside the page; ray: only forward. */
  function clipLine(b, p, u, ray) {
    let t0 = ray ? 0 : -Infinity, t1 = Infinity;
    for (const [pp, uu, lo, hi] of [[p[0], u[0], b[0], b[2]], [p[1], u[1], b[1], b[3]]]) {
      if (Math.abs(uu) < 1e-12) { if (pp < lo || pp > hi) return null; continue; }
      let a = (lo - pp) / uu, c = (hi - pp) / uu; if (a > c) [a, c] = [c, a];
      t0 = Math.max(t0, a); t1 = Math.min(t1, c);
    }
    if (t1 <= t0) return null;
    return [[p[0] + u[0] * t0, p[1] + u[1] * t0], [p[0] + u[0] * t1, p[1] + u[1] * t1]];
  }
  function conLine(self, p, u, ray) {
    const pts = clipLine(self.doc().bounds(self.cmd.page), p, u, ray); if (!pts) return null;
    const m = self.make('line', pts); Object.assign(m.props, { stroke: '#7a7a7a', width: 0.5 }); m.props[ray ? 'ray' : 'xline'] = true; m.subject = ray ? tr('Ray') : tr('Construction line');
    return m;
  }
  R.xline = async function () {
    const r = await this.point(tr('Specify a point or'), { options: [['H', tr('Hor')], ['V', tr('Ver')], ['A', tr('Ang')]] });
    if (!r) return;
    let fixed = null;
    if (r.opt === 'H') fixed = [1, 0]; else if (r.opt === 'V') fixed = [0, 1];
    else if (r.opt === 'A') { const g = await this.number(tr('Enter angle of construction line (degrees)'), 0); const a = -(g && g.num != null ? g.num : 0) * Math.PI / 180; fixed = [Math.cos(a), Math.sin(a)]; }
    if (fixed) {
      for (;;) {
        const q = await this.point(tr('Specify through point (Enter to finish)'), { preview: p => { const m = conLine(this, p, fixed); return { models: m ? [m] : [] }; } });
        if (!q || !q.p) return;
        const m = conLine(this, q.p, fixed); if (m) this.edit(tr('Construction line'), () => this.add(m));
      }
    }
    const p0 = r.p;
    for (;;) {
      const q = await this.point(tr('Specify through point (Enter to finish)'), { base: p0, preview: p => { const m = GP.dist(p, p0) > 0.01 ? conLine(this, p0, unitDir(p0, p)) : null; return { models: m ? [m] : [] }; } });
      if (!q || !q.p) return;
      if (GP.dist(q.p, p0) < 0.01) continue;
      const m = conLine(this, p0, unitDir(p0, q.p)); if (m) this.edit(tr('Construction line'), () => this.add(m));
    }
  };
  R.ray = async function () {
    const p0 = (await this.mustPoint(tr('Specify start point'))).p;
    for (;;) {
      const q = await this.point(tr('Specify through point (Enter to finish)'), { base: p0, preview: p => { const m = GP.dist(p, p0) > 0.01 ? conLine(this, p0, unitDir(p0, p), true) : null; return { models: m ? [m] : [] }; } });
      if (!q || !q.p) return;
      if (GP.dist(q.p, p0) < 0.01) continue;
      const m = conLine(this, p0, unitDir(p0, q.p), true); if (m) this.edit(tr('Ray'), () => this.add(m));
    }
  };
  R.donut = async function () {
    const sc = this.scale(), def = this.donutD || [9, 18];
    const di = await this.length(tr('Specify inside diameter of donut'), { def: fmtLen(def[0], sc) });
    const dIn = di && di.len != null ? di.len : def[0];
    const dout = await this.length(tr('Specify outside diameter of donut'), { def: fmtLen(def[1], sc) });
    const dOut = dout && dout.len != null ? dout.len : def[1];
    if (dOut <= dIn) return this.say(tr('The outside diameter must be bigger'));
    this.donutD = [dIn, dOut];
    const make = c => {
      const m = A().create('circle', this.cmd.page, { pts: [c.slice(), [c[0] + (dIn + dOut) / 4, c[1]]] });
      Object.assign(m.props, { stroke: '#000000', width: (dOut - dIn) / 2, fill: dIn <= 0 ? '#000000' : null });
      if (dIn <= 0) m.pts[1] = [c[0] + dOut / 4, c[1]], m.props.width = dOut / 2;
      m.subject = tr('Donut'); return m;
    };
    for (;;) {
      const r = await this.point(tr('Specify center of donut (Enter to finish)'), { preview: p => ({ models: [make(p)] }) });
      if (!r || !r.p) return;
      this.edit(tr('Donut'), () => this.add(make(r.p)));
    }
  };
  R.revcloud = async function () {
    const r = await this.point(tr('Specify first corner point or'), { options: [['R', tr('Rectangular')], ['P', tr('Polygonal')], ['O', tr('Object')]] });
    if (!r) return;
    if (r.opt === 'O') {
      const pk = await this.pick(tr('Select object to turn into a cloud'), { filter: m => ['polygon', 'rect', 'ellipse', 'circle', 'm_area'].includes(m.kind) || (pathOf(m) && pathOf(m).closed) });
      if (!pk) return;
      this.edit(tr('Revision cloud'), () => { if (pk.m.kind === 'rect') pk.m.kind = 'cloud'; pk.m.props.cloud = true; pk.m.modified = stamp(); });
      return;
    }
    if (r.opt === 'P') {
      const pts = [(await this.mustPoint(tr('Specify start point'))).p];
      for (;;) {
        const q = await this.point(tr('Specify next point (Enter to finish)'), { base: pts[pts.length - 1], preview: p => { const m = this.make('polygon', pts.concat([p])); m.props.cloud = pts.length >= 2; return { models: [m] }; } });
        if (!q || !q.p) break; pts.push(q.p);
      }
      if (pts.length < 3) return;
      const m = this.make('polygon', pts); m.props.cloud = true; m.subject = tr('Revision cloud');
      this.edit(tr('Revision cloud'), () => this.add(m));
      return;
    }
    const a = r.opt === 'R' ? (await this.mustPoint(tr('Specify first corner point'))).p : r.p;
    const q = await this.mustPoint(tr('Specify opposite corner'), { base: a, ortho: false, preview: p => ({ models: [A().create('cloud', this.cmd.page, { rect: GP.normRect([a[0], a[1], p[0], p[1]]) })] }) });
    if (!q.p) return;
    const rr = GP.normRect([a[0], a[1], q.p[0], q.p[1]]); if (rr[2] - rr[0] < 1 || rr[3] - rr[1] < 1) return;
    this.edit(tr('Revision cloud'), () => this.add(A().create('cloud', this.cmd.page, { rect: rr })));
  };
  /** A text box holding one line of text with its top left at p. */
  function textBox(page, p, text, size) {
    const w = A().textWidth(text, size) + 8, h = size * 1.25 + 4;
    const m = A().create('textbox', page, { rect: [p[0], p[1], p[0] + w, p[1] + h], text });
    Object.assign(m.props, { fontsize: size, stroke: null, width: 0, fill: null, text_color: GP.settings.get('cad_text_color', '#000000') });
    return m;
  }
  async function textHeight(self) {
    const sc = self.scale(), h0 = self.textH || 10;
    const r = await self.length(tr('Specify height'), { def: fmtLen(h0, sc), hint: tr('The height of the letters, in the drawing\'s units') });
    const h = r && r.len ? r.len : h0;
    self.textH = GP.clamp(h, 2, 400);
    return self.textH;
  }
  R.dtext = async function () {
    let p = (await this.mustPoint(tr('Specify start point of text'))).p;
    const h = await textHeight(this);
    for (;;) {
      const t = await this.text(tr('Enter text (Enter on an empty line to finish)'));
      if (!t || !t.text) return;
      const m = textBox(this.cmd.page, p, t.text, h);
      this.edit(tr('Text'), () => this.add(m));
      p = [p[0], p[1] + h * 1.45];
    }
  };
  R.mtext = async function () {
    const a = (await this.mustPoint(tr('Specify first corner'))).p;
    const b = (await this.mustPoint(tr('Specify opposite corner'), { base: a, ortho: false, preview: p => ({ paths: [[a, [p[0], a[1]], p, [a[0], p[1]], a]] }) })).p;
    const h = await textHeight(this);
    const t = await this.text(tr('Enter text'));
    if (!t || !t.text) return;
    const m = A().create('textbox', this.cmd.page, { rect: GP.normRect([a[0], a[1], b[0], b[1]]), text: t.text });
    Object.assign(m.props, { fontsize: h, stroke: null, width: 0, fill: null, text_color: GP.settings.get('cad_text_color', '#000000') });
    this.edit(tr('Text'), () => this.add(m));
  };
  R.leader = async function () {
    const tip = (await this.mustPoint(tr('Specify leader arrowhead location'))).p;
    const land = (await this.mustPoint(tr('Specify leader landing location'), { base: tip })).p;
    const t = await this.text(tr('Enter text'));
    if (!t || !t.text) return;
    const size = (A().style('callout').fontsize || 11), w = A().textWidth(t.text, size) + 10, h = size * 1.3 + 6;
    const right = land[0] >= tip[0];
    const rect = right ? [land[0], land[1] - h / 2, land[0] + w, land[1] + h / 2] : [land[0] - w, land[1] - h / 2, land[0], land[1] + h / 2];
    const m = A().create('callout', this.cmd.page, { pts: [tip.slice()], rect, text: t.text });
    this.edit(tr('Leader'), () => this.add(m));
  };

  // ================================================================ Dimensions
  function dimMark(self, p1, p2, a, b, type) {
    const m = self.make('m_length', [a, b]);
    m.props.ext = [p1.slice(), p2.slice()]; m.props.dim = type; m.subject = tr('Dimension');
    return m;
  }
  /** Linear: horizontal or vertical, by where the dimension line goes (or H / V). */
  function linearAt(p1, p2, loc, force) {
    const mid = [(p1[0] + p2[0]) / 2, (p1[1] + p2[1]) / 2];
    const dx = Math.abs(loc[0] - mid[0]) - Math.abs(p2[0] - p1[0]) / 2, dy = Math.abs(loc[1] - mid[1]) - Math.abs(p2[1] - p1[1]) / 2;
    const hor = force ? force === 'H' : dy >= dx;
    return hor ? { a: [p1[0], loc[1]], b: [p2[0], loc[1]], type: 'h' } : { a: [loc[0], p1[1]], b: [loc[0], p2[1]], type: 'v' };
  }
  function alignedAt(p1, p2, loc) {
    const u = unitDir(p1, p2), n = [-u[1], u[0]], off = (loc[0] - p1[0]) * n[0] + (loc[1] - p1[1]) * n[1];
    return { a: [p1[0] + n[0] * off, p1[1] + n[1] * off], b: [p2[0] + n[0] * off, p2[1] + n[1] * off], type: 'a' };
  }
  async function extOrigins(self) {
    const r = await self.point(tr('Specify first extension line origin or <select object>'));
    if (!r) {
      const pk = await self.pick(tr('Select object to dimension'), { filter: m => isOpen(m) || m.kind === 'polygon' });
      if (!pk) return null;
      const P = pk.m.pts; let k = 1, bd = Infinity;
      const all = pk.m.kind === 'polygon' ? P.concat([P[0]]) : P;
      for (let j = 1; j < all.length; j++) { const d = GP.segDist(pk.p, all[j - 1], all[j]); if (d < bd) { bd = d; k = j; } }
      return [all[k - 1].slice(), all[k].slice()];
    }
    if (!r.p) return null;
    const q = await self.mustPoint(tr('Specify second extension line origin'), { base: r.p });
    if (!q.p || GP.dist(r.p, q.p) < 0.01) return null;
    return [r.p, q.p];
  }
  async function dimRun(self, aligned) {
    const o = await extOrigins(self); if (!o) return;
    const [p1, p2] = o;
    let force = null, r;
    for (;;) {
      r = await self.mustPoint(tr('Specify dimension line location or'), { ortho: false, options: aligned ? null : [['H', tr('Horizontal')], ['V', tr('Vertical')]], preview: p => { const g = aligned ? alignedAt(p1, p2, p) : linearAt(p1, p2, p, force); return { models: [dimMark(self, p1, p2, g.a, g.b, g.type)] }; } });
      if (r.opt) { force = r.opt; continue; }
      break;
    }
    if (!r.p) return;
    const g = aligned ? alignedAt(p1, p2, r.p) : linearAt(p1, p2, r.p, force);
    if (GP.dist(g.a, g.b) < 0.01) return self.say(tr('That dimension would be zero'));
    const m = dimMark(self, p1, p2, g.a, g.b, g.type);
    self.edit(tr('Dimension'), () => self.add(m));
    self.lastDim = { p1, p2, a: g.a, b: g.b, type: g.type, page: self.cmd.page };
    self.say(tr('Dimension text = {t}').replace('{t}', GP.measure.measureText('m_length', m.pts, self.scale(), '', m.props)));
  }
  R.dimlinear = function () { return dimRun(this, false); };
  R.dimaligned = function () { return dimRun(this, true); };
  /** Continue (from the last dimension's second point) or Baseline (from its first point). */
  async function chainRun(self, baseline) {
    let L = self.lastDim && self.lastDim.page === self.cmd.page && self.doc().allMarkups().some(m => m.props && m.props.ext) ? self.lastDim : null;
    if (!L) {
      const pk = await self.pick(baseline ? tr('Select base dimension') : tr('Select continued dimension'), { filter: m => m.kind === 'm_length' && m.props.ext });
      if (!pk) return;
      const m = pk.m; L = { p1: m.props.ext[0], p2: m.props.ext[1], a: m.pts[0], b: m.pts[1], type: m.props.dim || 'a', page: m.page };
    }
    const gap = 18;
    for (;;) {
      const build = p => {
        const from = baseline ? L.p1 : L.p2;
        if (L.type === 'h') { const y = baseline ? L.a[1] + Math.sign((L.a[1] - L.p1[1]) || -1) * gap : L.a[1]; return { p1: from, p2: p, a: [from[0], y], b: [p[0], y], type: 'h' }; }
        if (L.type === 'v') { const x = baseline ? L.a[0] + Math.sign((L.a[0] - L.p1[0]) || -1) * gap : L.a[0]; return { p1: from, p2: p, a: [x, from[1]], b: [x, p[1]], type: 'v' }; }
        const off = [L.a[0] - L.p1[0], L.a[1] - L.p1[1]], ol = Math.hypot(off[0], off[1]) || 1, extra = baseline ? gap : 0, o2 = [off[0] + off[0] / ol * extra, off[1] + off[1] / ol * extra];
        return { p1: from, p2: p, a: [from[0] + o2[0], from[1] + o2[1]], b: [p[0] + o2[0], p[1] + o2[1]], type: 'a' };
      };
      const r = await self.point(tr('Specify next extension line origin (Enter to finish)'), { base: baseline ? L.p1 : L.p2, preview: p => { const g = build(p); return { models: [dimMark(self, g.p1, g.p2, g.a, g.b, g.type)] }; } });
      if (!r || !r.p) return;
      const g = build(r.p);
      if (GP.dist(g.a, g.b) < 0.01) continue;
      self.edit(tr('Dimension'), () => self.add(dimMark(self, g.p1, g.p2, g.a, g.b, g.type)));
      L = baseline ? Object.assign({}, g, { p1: L.p1 }) : g; L.page = self.cmd.page;
      self.lastDim = L;
    }
  }
  R.dimcontinue = function () { return chainRun(this, false); };
  R.dimbaseline = function () { return chainRun(this, true); };
  R.dimangular = async function () {
    const isLine = m => ['line', 'arrow', 'polyline', 'm_length', 'polygon'].includes(m.kind);
    const segAt = (m, p) => { const P = m.kind === 'polygon' ? m.pts.concat([m.pts[0]]) : m.pts; let k = 1, bd = Infinity; for (let j = 1; j < P.length; j++) { const d = GP.segDist(p, P[j - 1], P[j]); if (d < bd) { bd = d; k = j; } } return [P[k - 1], P[k]]; };
    let X, q1, q2;
    const p1 = await this.pick(tr('Select first line or <specify vertex>'), { filter: isLine });
    if (!p1) {
      X = (await this.mustPoint(tr('Specify angle vertex'))).p;
      q1 = (await this.mustPoint(tr('Specify first angle endpoint'), { base: X })).p;
      q2 = (await this.mustPoint(tr('Specify second angle endpoint'), { base: X })).p;
    } else {
      const p2 = await this.pick(tr('Select second line'), { filter: m => isLine(m) });
      if (!p2) return;
      const s1 = segAt(p1.m, p1.p), s2 = segAt(p2.m, p2.p);
      X = GP.geom.lineX(s1[0], s1[1], s2[0], s2[1]);
      if (!X) return this.say(tr('The lines are parallel'));
      const foot = (s, p) => { const t = GP.geom.segParam(p, s[0], s[1]); return [s[0][0] + t * (s[1][0] - s[0][0]), s[0][1] + t * (s[1][1] - s[0][1])]; };
      q1 = foot(s1, p1.p); q2 = foot(s2, p2.p);
    }
    const u1 = unitDir(X, q1), u2 = unitDir(X, q2);
    const loc = await this.point(tr('Specify dimension arc line location'), { ortho: false, preview: p => { const r = GP.dist(X, p); return { models: [this.make('m_angle', [[X[0] + u1[0] * r, X[1] + u1[1] * r], X, [X[0] + u2[0] * r, X[1] + u2[1] * r]])] }; } });
    const r = loc && loc.p ? GP.dist(X, loc.p) : Math.min(GP.dist(X, q1), GP.dist(X, q2));
    const m = this.make('m_angle', [[X[0] + u1[0] * r, X[1] + u1[1] * r], X.slice(), [X[0] + u2[0] * r, X[1] + u2[1] * r]]);
    this.edit(tr('Angular dimension'), () => this.add(m));
    this.say(tr('Dimension text = {t}').replace('{t}', GP.measure.measureText('m_angle', m.pts, this.scale(), '', m.props)));
  };
  async function radialRun(self, dia) {
    const pk = await self.pick(dia ? tr('Select arc or circle (diameter)') : tr('Select arc or circle'), { filter: m => m.kind === 'circle' || m.kind === 'arc' });
    if (!pk) return;
    let c, r;
    if (pk.m.kind === 'circle') { c = pk.m.pts[0]; r = GP.dist(c, pk.m.pts[1]); }
    else { c = GP.geom.circle3(pk.m.pts[0], pk.m.pts[1], pk.m.pts[2]); if (!c) return; r = GP.dist(c, pk.m.pts[0]); }
    const onC = p => { const u = unitDir(c, p); return [c[0] + u[0] * r, c[1] + u[1] * r]; };
    const loc = await self.point(tr('Specify dimension line location'), { ortho: false, preview: p => ({ models: [self.make('m_radius', [c, onC(p)])] }) });
    const e = loc && loc.p ? onC(loc.p) : onC(pk.p);
    const m = self.make('m_radius', [c.slice(), e]); m.subject = dia ? tr('Diameter') : tr('Radius');
    self.edit(dia ? tr('Diameter dimension') : tr('Radius dimension'), () => self.add(m));
    self.say((dia ? tr('Diameter') : tr('Radius')) + ' = ' + fmtLen(dia ? 2 * r : r, self.scale()));
  }
  R.dimradius = function () { return radialRun(this, false); };
  R.dimdiameter = function () { return radialRun(this, true); };

  // ================================================================ Zoom, Pan, Regen, OSNAP, Ortho
  function zoomRect(v, i, r) {
    if (r[2] - r[0] < 1 || r[3] - r[1] < 1) return;
    v.remember && v.remember();
    const z = Math.min(v.el.clientWidth / (r[2] - r[0]), v.el.clientHeight / (r[3] - r[1])) * 0.92;
    v.setZoom(z);
    const place = () => { const pg = v.pages[i], b = v.doc.bounds(i); if (!pg) return; v.el.scrollLeft = pg.div.offsetLeft + ((r[0] + r[2]) / 2 - b[0]) * v.zoom - v.el.clientWidth / 2; v.el.scrollTop = pg.top + ((r[1] + r[3]) / 2 - b[1]) * v.zoom - v.el.clientHeight / 2; };
    place(); requestAnimationFrame(place);
  }
  Cad.zoomRect = zoomRect;
  R.zoom = async function () {
    const r = await this.point(tr('Specify corner of window, or'), { nosnap: true, options: [['A', tr('All')], ['E', tr('Extents')], ['W', tr('Window')], ['P', tr('Previous')], ['O', tr('Object')]] });
    if (!r) return;
    const v = this.view;
    if (r.opt === 'A' || r.opt === 'E') return v.fitPage();
    if (r.opt === 'P') return this.app.run('prev_view');
    if (r.opt === 'O') { const sel = await this.objects(tr('Select objects')); const bb = sel.map(m => A().bbox(m)).reduce((a, b) => GP.rectUnion(a, b)); v.select([]); return zoomRect(v, sel[0].page, [bb[0] - 10, bb[1] - 10, bb[2] + 10, bb[3] + 10]); }
    const a = r.opt === 'W' ? (await this.mustPoint(tr('Specify first corner'), { nosnap: true })).p : r.p;
    const b = (await this.mustPoint(tr('Specify opposite corner'), { nosnap: true, base: a, ortho: false, preview: p => ({ paths: [[a, [p[0], a[1]], p, [a[0], p[1]], a]] }) })).p;
    this.clearPreview();
    zoomRect(v, this.cmd.page, GP.normRect([a[0], a[1], b[0], b[1]]));
  };
  R.pan = async function () { this.app.setTool('hand'); this.say(tr('Pan: drag the page; Esc or V returns to Select')); };
  R.regen = async function () { this.app.redrawAll(); this.say(tr('Regenerated')); };
  R.osnap = async function () { this.app.snapMenu(document.querySelector('.st-toggles [data-tg=osnap]')); };
  R.ortho = async function () { this.app.run('ortho'); };

  // ================================================================ Hot grips
  const GRIP_MODES = ['STRETCH', 'MOVE', 'ROTATE', 'SCALE', 'MIRROR'];
  const mirFn = (p, q) => { const dx = q[0] - p[0], dy = q[1] - p[1], L = dx * dx + dy * dy || 1; return v => { const t = ((v[0] - p[0]) * dx + (v[1] - p[1]) * dy) / L, f = [p[0] + t * dx, p[1] + t * dy]; return [2 * f[0] - v[0], 2 * f[1] - v[1]]; }; };
  R.grip = async function () {
    const g = this.gripCtx; this.gripCtx = null;
    if (!g) return;
    this.cmd.page = g.page;
    const sc = this.scale(), U = GP.measure.UNITS[sc.unit === 'ft-in' ? 'ft' : sc.unit];
    let k = g.h.type === 'v' ? 0 : 1, base = g.h.p.slice(), copy = false, done = 0;
    this.view.tools.snapSkip = new Set([g.id]);
    /** Apply the current mode to a model, for point p (or a typed number). */
    const apply = (t, mode, p, num) => {
      if (mode === 'STRETCH') {
        const i = g.h.i;
        if (t.kind === 'circle') { if (i === 0) xform(t, shift(p[0] - t.pts[0][0], p[1] - t.pts[0][1])); else t.pts[1] = p.slice(); }
        else if (t.pts && t.pts[i]) t.pts[i] = p.slice();
      } else if (mode === 'MOVE') xform(t, shift(p[0] - base[0], p[1] - base[1]));
      else if (mode === 'ROTATE') xform(t, rot(base, num != null ? -num * Math.PI / 180 : angOf(base, p)), true);
      else if (mode === 'SCALE') { const f = num != null ? num : GP.dist(base, p) * sc.f / U; if (f > 0) A().mapPoints(t, q => [base[0] + (q[0] - base[0]) * f, base[1] + (q[1] - base[1]) * f]); }
      else if (mode === 'MIRROR') { if (GP.dist(base, p) > 0.01) xform(t, mirFn(base, p), true); }
      t.modified = stamp();
      return t;
    };
    const prompt = { STRETCH: tr('Specify stretch point'), MOVE: tr('Specify move point'), ROTATE: tr('Specify rotation angle'), SCALE: tr('Specify scale factor'), MIRROR: tr('Specify second point') };
    const names = { STRETCH: tr('STRETCH'), MOVE: tr('MOVE'), ROTATE: tr('ROTATE'), SCALE: tr('SCALE'), MIRROR: tr('MIRROR') };
    for (;;) {
      const m = this.doc().find(g.id); if (!m) return;
      const mode = GRIP_MODES[k];
      const r = await this.point(`** ${names[mode]}${copy ? ' (' + tr('multiple') + ')' : ''} ** ${prompt[mode]}`, {
        base, angle: mode === 'ROTATE', number: mode === 'SCALE', ortho: mode !== 'SCALE',
        options: [['B', tr('Base point')], ['C', tr('Copy')], ['U', tr('Undo')], ['X', tr('eXit')]],
        hint: tr('Space or Enter: next grip mode (Stretch, Move, Rotate, Scale, Mirror). Esc ends.'),
        preview: p => ({ models: [apply(A().clone(m), mode, p)], lines: [[base, p]] }),
      });
      if (!r) { k = (k + 1) % GRIP_MODES.length; if (k === 0 && g.h.type !== 'v') k = 1; continue; }       // Space / Enter: the next mode
      if (r.opt === 'X') return;
      if (r.opt === 'B') { base = (await this.mustPoint(tr('Specify base point'))).p; continue; }
      if (r.opt === 'C') { copy = true; this.say(tr('Copy: each point makes a copy; Enter ends')); continue; }
      if (r.opt === 'U') { if (done) { this.doc().undo(); done--; } continue; }
      this.edit(names[mode], () => { if (copy) this.add(newId(apply(A().clone(m), mode, r.p || base, r.num))); else apply(m, mode, r.p || base, r.num); });
      done++;
      if (!copy) { this.view.select([g.id]); return; }
    }
  };

  // ================================================================ the command list
  // [id, label, AutoCAD short names, repeat with Enter, tip]
  const ADD = [
    ['xline', tr('Construction line'), 'XL XLINE', true, tr('An endless line through two points, or Hor / Ver / Ang through a point')],
    ['ray', tr('Ray'), 'RAY', true, tr('A line from a point out to the edge of the sheet')],
    ['point', tr('Point'), 'PO POINT', true, tr('Point markers')],
    ['donut', tr('Donut'), 'DO DONUT', true, tr('A filled ring: inside and outside diameters, then centers')],
    ['revcloud', tr('Revision cloud'), 'REVCLOUD RC', true, tr('A cloud: two corners, Polygonal, or turn an Object into one')],
    ['dtext', tr('Single-line text'), 'DT TEXT', true, tr('Start point, height, then lines of text')],
    ['mtext', tr('Multiline text'), 'T MT MTEXT', true, tr('A box of text: two corners, height, text')],
    ['leader', tr('Leader'), 'LE MLD MLEADER QLEADER LEADER', true, tr('Arrowhead, landing, text')],
    ['dimlinear', tr('Linear dimension'), 'DLI DIMLINEAR', true, tr('Two points, then where the dimension line goes (horizontal or vertical)')],
    ['dimaligned', tr('Aligned dimension'), 'DAL DIMALIGNED', true, tr('Two points, then the offset; the dimension runs parallel to them')],
    ['dimangular', tr('Angular dimension'), 'DAN DIMANGULAR', true, tr('Two lines (or a vertex and two points), then the arc location')],
    ['dimradius', tr('Radius dimension'), 'DRA DIMRADIUS', true, tr('Click an arc or circle')],
    ['dimdiameter', tr('Diameter dimension'), 'DDI DIMDIAMETER', true, tr('Click an arc or circle')],
    ['dimcontinue', tr('Continue dimension'), 'DCO DIMCONTINUE', true, tr('More dimensions in a chain from the last one')],
    ['dimbaseline', tr('Baseline dimension'), 'DBA DIMBASELINE', true, tr('More dimensions from the same first point, stacked')],
    ['lengthen', tr('Lengthen'), 'LEN LENGTHEN', true, tr('Change a length: DElta, Percent, Total or DYnamic, then click near the end')],
    ['align', tr('Align'), 'AL ALIGN', true, tr('Move and turn objects so two points land on two other points (optionally scale)')],
    ['blend', tr('Blend curves'), 'BLEND', true, tr('A smooth curve joining the ends of two open objects')],
    ['breakatpoint', tr('Break at point'), 'BRP BREAKATPOINT', true, tr('Split an object in two at a point')],
    ['divide', tr('Divide'), 'DIV DIVIDE', true, tr('Points dividing an object into equal parts')],
    ['measure', tr('Measure (points)'), 'ME MEASURE', true, tr('Points along an object every set distance')],
    ['overkill', tr('Delete duplicates'), 'OV OVERKILL', true, tr('Removes duplicate objects and merges overlapping lines')],
    ['pedit', tr('Edit polyline'), 'PE PEDIT', true, tr('Close, Open, Join, Width, Fit, Spline, Decurve, Reverse')],
    ['reverse', tr('Reverse'), 'REVERSE', true, tr('Turn the direction of lines and polylines around')],
    ['arrayrect', tr('Rectangular array'), 'ARRAYRECT', true, tr('Rows and columns of copies')],
    ['arraypolar', tr('Polar array'), 'ARRAYPOLAR', true, tr('Copies around a center')],
    ['arraypath', tr('Path array'), 'ARRAYPATH', true, tr('Copies along a line, polyline or arc')],
    ['draworder', tr('Draw order'), 'DR DRAWORDER', true, tr('Bring to front, send to back, above or under other objects')],
    ['group', tr('Group'), 'G GROUP', true, tr('Group objects: clicking one selects them all')],
    ['ungroup', tr('Ungroup'), 'UNGROUP', true, tr('Take objects out of their group')],
    ['list', tr('List'), 'LI LS LIST', true, tr('Show the details of objects: lengths, areas, points')],
    ['properties', tr('Properties'), 'PR CH MO PROPERTIES', false, tr('Open the Properties panel for objects')],
    ['oops', tr('Oops'), 'OOPS', false, tr('Bring back what the last Erase deleted')],
    ['zoom', tr('Zoom'), 'Z ZOOM', false, tr('A window (two corners), or All / Extents / Previous / Object')],
    ['pan', tr('Pan'), 'P PAN', false, tr('Drag the page around')],
    ['regen', tr('Regenerate'), 'RE REGEN RA REDRAWALL', false, tr('Redraw the pages')],
    ['osnap', tr('Object snap settings'), 'OS OSNAP DS', false, tr('Choose the snap points')],
    ['ortho', tr('Ortho on / off'), 'ORTHO', false, tr('Straight across and up and down (F8)')],
    ['grip', tr('Grip edit'), '', false, ''],
  ];
  // the old commands keep their place; ZE stays for "zoom to the sheet"
  const ze = Cad.COMMANDS.find(c => c[0] === 'zoomext'); if (ze) ze[2] = 'ZE';
  const tip = (id, t) => { const c = Cad.COMMANDS.find(x => x[0] === id); if (c) c[4] = t; };
  tip('trim', tr('Click the parts to cut away; press and drag across several to trim them all (Power Trim). TR, Enter, Enter uses every line as a cutting edge'));
  tip('extend', tr('Click near the end to extend; press and drag across several. Shift+click trims'));
  tip('copy', tr('Base point, then each place a copy goes; A makes a row of copies'));
  tip('rotate', tr('Base point, then the angle; C keeps the original, R rotates from a reference angle'));
  tip('scale', tr('Base point, then the factor; C keeps the original, R scales a known length to a new length'));
  tip('fillet', tr('Two lines meet with a round corner (R radius, P every corner of a polyline, Shift+click: sharp corner)'));
  tip('chamfer', tr('Two lines joined by a bevel (D distances, A length and angle, P every corner of a polyline)'));
  tip('array', tr('Copies in rows and columns, around a center (POlar) or along a path (PAth)'));
  const ar = Cad.COMMANDS.find(c => c[0] === 'array'); if (ar) ar[2] = 'AR ARRAY';
  const er = Cad.COMMANDS.find(c => c[0] === 'erase'); if (er) er[2] = 'E ERASE DEL';
  Cad.COMMANDS.push(...ADD);
  Object.assign(Cad.ICONS, {
    xline: 'c_xline', ray: 'c_ray', point: 'c_point', donut: 'c_donut', revcloud: 'cloud', dtext: 'addtext', mtext: 'textbox', leader: 'callout',
    dimlinear: 'd_linear', dimaligned: 'm_length', dimangular: 'm_angle', dimradius: 'm_radius', dimdiameter: 'd_dia', dimcontinue: 'd_cont', dimbaseline: 'd_base',
    lengthen: 'cm_lengthen', align: 'cm_align', blend: 'cm_blend', breakatpoint: 'cm_brp', divide: 'cm_divide', measure: 'cm_measure', overkill: 'cm_overkill',
    pedit: 'cm_pedit', reverse: 'cm_reverse', arrayrect: 'cm_array', arraypolar: 'cm_arrayp', arraypath: 'cm_arraypath', draworder: 'cm_order', group: 'cm_group', ungroup: 'cm_ungroup',
    list: 'list', properties: 'props', oops: 'undo', zoom: 'zoomin', pan: 'hand', regen: 'redo', osnap: 'osnap', ortho: 'ortho', grip: 'select',
  });
  Cad.DRAW.push('xline', 'ray', 'point', 'donut', 'revcloud');
  Cad.ANNOTATE = ['dtext', 'mtext', 'leader', 'dimlinear', 'dimaligned', 'dimangular', 'dimradius', 'dimdiameter', 'dimcontinue', 'dimbaseline'];
  Cad.MODIFY.push('lengthen', 'align', 'blend', 'breakatpoint', 'divide', 'measure', 'overkill', 'pedit', 'reverse', 'draworder', 'group', 'ungroup');
  Cad.INQUIRY.push('list', 'properties');
  Cad.VIEWCMDS = ['zoom', 'pan', 'regen', 'oops'];
  // the toolbar on the side keeps to the everyday commands
  Cad.TOOLBAR = ['line', 'pline', 'rect', 'circle', 'arc', 'ellipse', 'polygon', 'spline', 'hatch', '|', 'move', 'copy', 'rotate', 'scale', 'mirror', 'offset', 'trim', 'extend', 'fillet', 'chamfer', 'explode', 'join', 'array', 'stretch', 'break', 'lengthen', 'align', 'erase', 'matchprop'];
})();
