/* Constraints, as in AutoCAD's parametric drawing.
 *
 *  Geometric  GCHORIZONTAL (GCH), GCVERTICAL (GCV), GCPARALLEL (GCPA), GCPERPENDICULAR (GCP),
 *             GCCOLLINEAR (GCCOL), GCCOINCIDENT (GCCO), GCEQUAL (GCE), GCFIX (GCF),
 *             GCCONCENTRIC (GCCN), GEOMCONSTRAINT (GCON), AUTOCONSTRAIN (AUTOC).
 *  Dimensional DCLINEAR (DCL), DCHORIZONTAL (DCH), DCVERTICAL (DCV), DCALIGNED (DCA),
 *             DCRADIUS (DCR), DCDIAMETER (DCD), DCANGULAR (DCAN): a named value (d1 = 10') or an
 *             expression (d2 = d1/2); PARAMETERS (PAR) lists and changes them.
 *  DELCONSTRAINT (DELCON) removes them from objects; CONSTRAINTBAR (CBAR) shows or hides them.
 *
 * A constraint ties points of markups together (a line's end points, a polyline's corners, a
 * circle's center and size). Whenever a constrained markup changes - moved, stretched, a grip
 * dragged, a value edited - the others are moved to keep every constraint true; what was just
 * changed stays where it was put, and fixed points never move. Constraints are kept in the PDF
 * with the drawing (GPDocument.cad.cons). They show on screen only, never in print. */
(function () {
  'use strict';
  const GP = window.GP, tr = GP.tr, Cad = GP.Cad, R = Cad.RUN;
  const C = GP.constraints = {};
  const KINDS = new Set(['line', 'arrow', 'polyline', 'polygon', 'm_length', 'm_poly', 'm_area', 'circle']);
  const closedKind = m => m.kind === 'polygon' || m.kind === 'm_area';
  const key = r => r.m + ':' + r.k;
  const stamp = () => new Date().toISOString();

  // ---------------------------------------------------------------- references to points
  function ptOf(doc, r) { const m = doc.find(r.m); return m && m.pts && m.pts[r.k] ? m.pts[r.k] : null; }
  function segOf(doc, r) {
    const m = doc.find(r.m); if (!m || !m.pts) return null;
    const n = m.pts.length, k2 = closedKind(m) ? (r.s + 1) % n : r.s + 1;
    if (!m.pts[r.s] || !m.pts[k2]) return null;
    return { m, a: { m: r.m, k: r.s }, b: { m: r.m, k: k2 } };
  }
  function circleOf(doc, r) { const m = doc.find(r.m); return m && m.kind === 'circle' ? m : null; }
  /** The segment of markup m nearest p: {m: id, s}. */
  function segAt(m, p) {
    const P = m.pts, n = P.length, last = closedKind(m) ? n : n - 1;
    let best = 0, bd = Infinity;
    for (let s = 0; s < last; s++) { const d = GP.segDist(p, P[s], P[(s + 1) % n]); if (d < bd) { bd = d; best = s; } }
    return { m: m.id, s: best };
  }
  /** The corner of markup m nearest p: {m: id, k}. */
  function vertexAt(m, p) {
    let best = 0, bd = Infinity;
    m.pts.forEach((q, k) => { const d = GP.dist(q, p); if (d < bd) { bd = d; best = k; } });
    return { m: m.id, k: best };
  }
  /** Every point the constraints touch, with the markup's other points (circles move as one). */
  function allKeys(doc) {
    const ids = new Set();
    for (const c of doc.cad.cons) for (const r of [c.a, c.b]) if (r) ids.add(r.m);
    const out = new Map();
    ids.forEach(id => { const m = doc.find(id); if (m && m.pts) m.pts.forEach((q, k) => out.set(id + ':' + k, [q[0], q[1]])); });
    return out;
  }

  // ---------------------------------------------------------------- values and expressions
  /** A dimensional constraint's value in points (lengths) or degrees (angles). */
  C.value = function (doc, c, seen = new Set()) {
    if (seen.has(c.name)) throw new Error(tr('{n} refers to itself').replace('{n}', c.name));
    seen.add(c.name);
    const sc = doc.scale(pageOf(doc, c)), angle = c.t === 'DANG';
    let ex = String(c.v).trim();
    if (!angle && /^\d+(\.\d+)?$/.test(ex)) return Cad.parseLen(ex, sc);
    // length literals (10', 6 1/2", 2.5 m) become points
    if (!angle) ex = ex.replace(/\d+(?:\.\d+)?\s*'(?:\s*-?\s*\d+(?:\.\d+)?(?:\s+\d+\/\d+)?\s*")?|\d+(?:\.\d+)?(?:\s+\d+\/\d+)?\s*"|\d+(?:\.\d+)?\s*(?:mm|cm|m|in|ft)\b/g, t => '(' + Cad.parseLen(t, sc) + ')');
    // names of other constraints
    ex = ex.replace(/[A-Za-z_][A-Za-z0-9_]*/g, n => {
      const o = doc.cad.cons.find(x => x.name && x.name.toLowerCase() === n.toLowerCase());
      if (!o) throw new Error(tr('No parameter called {n}').replace('{n}', n));
      return '(' + C.value(doc, o, new Set(seen)) + ')';
    });
    if (!/^[0-9.+\-*/()\s eE]+$/.test(ex)) throw new Error(tr('Use numbers, lengths, names and + - * / ( )'));
    const v = Function('"use strict"; return (' + ex + ');')();
    if (!isFinite(v)) throw new Error(tr('That expression has no value'));
    return v;
  };
  function pageOf(doc, c) { const m = doc.find((c.a || c.b).m); return m ? m.page : 0; }
  C.fmt = (doc, c) => { try { const v = C.value(doc, c); return c.t === 'DANG' ? (+v.toFixed(2)) + '°' : Cad.fmtLen(v, doc.scale(pageOf(doc, c))); } catch (e) { return '?'; } };

  // ---------------------------------------------------------------- the solver
  /** Move the points so every constraint holds. `drivers`: keys of points just changed (they stay). */
  C.solve = function (doc, drivers = new Set()) {
    const cons = doc.cad.cons; if (!cons.length) return new Set();
    const fixed = new Set(drivers);
    cons.forEach(c => { if (c.t === 'FIX') { if (c.a.k != null) fixed.add(key(c.a)); else { const m = doc.find(c.a.m); if (m && m.pts) m.pts.forEach((q, k) => fixed.add(c.a.m + ':' + k)); } } });
    const changed = new Set();
    let moved = 0;
    const set = (r, x, y) => {
      const m = doc.find(r.m), q = m && m.pts[r.k]; if (!q) return;
      const d = Math.hypot(x - q[0], y - q[1]); if (d < 1e-9) return;
      if (m.kind === 'circle' && r.k === 0 && m.pts[1]) { m.pts[1][0] += x - q[0]; m.pts[1][1] += y - q[1]; }      // a circle moves as a whole
      q[0] = x; q[1] = y; moved = Math.max(moved, d); changed.add(r.m);
    };
    const free = r => !fixed.has(key(r));
    const L = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);
    /** Turn segment g (keeping the end that can't move, or its first end) to direction u. */
    const turn = (g, u, same) => {
      const A0 = ptOf(doc, g.a), B0 = ptOf(doc, g.b), len = L(A0, B0);
      let d = u; if (same != null) { const cur = [B0[0] - A0[0], B0[1] - A0[1]]; if (cur[0] * u[0] + cur[1] * u[1] < 0) d = [-u[0], -u[1]]; }
      if (free(g.b)) set(g.b, A0[0] + d[0] * len, A0[1] + d[1] * len);
      else if (free(g.a)) set(g.a, B0[0] - d[0] * len, B0[1] - d[1] * len);
      else return false;
      return true;
    };
    const dirOf = g => { const a = ptOf(doc, g.a), b = ptOf(doc, g.b), l = L(a, b) || 1; return [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; };
    const segFree = g => free(g.a) || free(g.b);
    for (let it = 0; it < 80; it++) {
      moved = 0;
      for (const c of cons) {
        try {
          if (c.t === 'H' || c.t === 'V') {
            const g = segOf(doc, c.a); if (!g) continue;
            const a = ptOf(doc, g.a), b = ptOf(doc, g.b), ax = c.t === 'H' ? 1 : 0;
            if (free(g.b)) set(g.b, ax ? b[0] : a[0], ax ? a[1] : b[1]); else if (free(g.a)) set(g.a, ax ? a[0] : b[0], ax ? b[1] : a[1]);
          } else if (c.t === 'PAR' || c.t === 'PER' || c.t === 'COL') {
            let ga = segOf(doc, c.a), gb = segOf(doc, c.b); if (!ga || !gb) continue;
            if (!segFree(gb) && segFree(ga)) [ga, gb] = [gb, ga];
            let u = dirOf(ga); if (c.t === 'PER') u = [-u[1], u[0]];
            turn(gb, u, true);
            if (c.t === 'COL') {
              const o = ptOf(doc, ga.a), v = dirOf(ga);
              for (const r of [gb.a, gb.b]) if (free(r)) { const q = ptOf(doc, r), t = (q[0] - o[0]) * v[0] + (q[1] - o[1]) * v[1]; set(r, o[0] + v[0] * t, o[1] + v[1] * t); }
            }
          } else if (c.t === 'COI') {
            const a = ptOf(doc, c.a), b = ptOf(doc, c.b); if (!a || !b) continue;
            if (free(c.b)) set(c.b, a[0], a[1]); else if (free(c.a)) set(c.a, b[0], b[1]);
          } else if (c.t === 'EQ') {
            const ma = doc.find(c.a.m), mb = doc.find(c.b.m); if (!ma || !mb) continue;
            if (ma.kind === 'circle' && mb.kind === 'circle') {
              const r = L(ma.pts[0], ma.pts[1]), e = { m: mb.id, k: 1 };
              if (free(e)) { const ctr = mb.pts[0], cur = mb.pts[1], l = L(ctr, cur) || 1; set(e, ctr[0] + (cur[0] - ctr[0]) / l * r, ctr[1] + (cur[1] - ctr[1]) / l * r); }
              continue;
            }
            let ga = segOf(doc, c.a), gb = segOf(doc, c.b); if (!ga || !gb) continue;
            if (!segFree(gb) && segFree(ga)) [ga, gb] = [gb, ga];
            const len = L(ptOf(doc, ga.a), ptOf(doc, ga.b)), A0 = ptOf(doc, gb.a), B0 = ptOf(doc, gb.b), u = dirOf(gb);
            if (free(gb.b)) set(gb.b, A0[0] + u[0] * len, A0[1] + u[1] * len); else if (free(gb.a)) set(gb.a, B0[0] - u[0] * len, B0[1] - u[1] * len);
          } else if (c.t === 'CON') {
            const ma = circleOf(doc, c.a), mb = circleOf(doc, c.b); if (!ma || !mb) continue;
            const ca = { m: ma.id, k: 0 }, cb = { m: mb.id, k: 0 };
            if (free(cb)) set(cb, ma.pts[0][0], ma.pts[0][1]); else if (free(ca)) set(ca, mb.pts[0][0], mb.pts[0][1]);
          } else if (c.t === 'DH' || c.t === 'DV' || c.t === 'DA') {
            const a = ptOf(doc, c.a), b = ptOf(doc, c.b); if (!a || !b) continue;
            const v = C.value(doc, c), ax = c.t === 'DH' ? 0 : 1;
            if (c.t === 'DA') {
              const l = L(a, b) || 1, u = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
              if (free(c.b)) set(c.b, a[0] + u[0] * v, a[1] + u[1] * v); else if (free(c.a)) set(c.a, b[0] - u[0] * v, b[1] - u[1] * v);
            } else {
              const sg = Math.sign(b[ax] - a[ax]) || 1;
              if (free(c.b)) { const q = b.slice(); q[ax] = a[ax] + sg * v; set(c.b, q[0], q[1]); }
              else if (free(c.a)) { const q = a.slice(); q[ax] = b[ax] - sg * v; set(c.a, q[0], q[1]); }
            }
          } else if (c.t === 'DR' || c.t === 'DD') {
            const m = circleOf(doc, c.a); if (!m) continue;
            const r = C.value(doc, c) / (c.t === 'DD' ? 2 : 1), e = { m: m.id, k: 1 }, ctr = m.pts[0], cur = m.pts[1], l = L(ctr, cur) || 1;
            if (free(e)) set(e, ctr[0] + (cur[0] - ctr[0]) / l * r, ctr[1] + (cur[1] - ctr[1]) / l * r);
          } else if (c.t === 'DANG') {
            let ga = segOf(doc, c.a), gb = segOf(doc, c.b); if (!ga || !gb) continue;
            if (!segFree(gb) && segFree(ga)) [ga, gb] = [gb, ga];
            const ua = dirOf(ga), ub = dirOf(gb), want = C.value(doc, c) * Math.PI / 180;
            // keep the turn's direction (counter-clockwise on screen is negative in page space)
            const cross = ua[0] * ub[1] - ua[1] * ub[0], sgn = cross < 0 ? -1 : 1, base = Math.atan2(ua[1], ua[0]) + sgn * want;
            turn(gb, [Math.cos(base), Math.sin(base)]);
          }
        } catch (e) { /* a bad expression: that constraint waits */ }
      }
      if (moved < 1e-7) break;
    }
    changed.forEach(id => { const m = doc.find(id); if (m) m.modified = stamp(); });
    return changed;
  };
  /** After markups changed: find what moved, and solve around it. */
  let busy = false;
  C.check = function (doc) {
    if (busy || !doc || !doc.cad || !doc.cad.cons.length) { if (doc) doc._conCache = null; return; }
    // constraints on markups that are gone go too
    doc.cad.cons = doc.cad.cons.filter(c => [c.a, c.b].every(r => !r || doc.find(r.m)));
    const now = allKeys(doc), was = doc._conCache || now, drivers = new Set();
    now.forEach((q, k) => { const o = was.get(k); if (o && (Math.abs(o[0] - q[0]) > 1e-7 || Math.abs(o[1] - q[1]) > 1e-7)) drivers.add(k); });
    let changed = new Set();
    if (drivers.size) changed = C.solve(doc, drivers);
    doc._conCache = allKeys(doc);
    if (changed.size) {
      busy = true;
      try { new Set([...changed].map(id => doc.find(id).page)).forEach(p => doc.changed('markups', p)); } finally { busy = false; }
    }
  };
  GP.on('doc-changed', (doc, what) => { if (what === 'markups' || what === 'doc') C.check(doc); });
  // remember where the constrained points are just before any change, so the next check knows
  // what the user moved
  C.beforeChange = function (doc) { if (!busy && doc.cad && doc.cad.cons.length) doc._conCache = allKeys(doc); };
  /** Add a constraint (undoable) and apply it: the first object stays, the second moves. */
  C.add = function (self, c, stay) {
    const doc = self.doc();
    if (c.t[0] === 'D' && c.t !== 'DANG' || c.t === 'DANG') {
      if (!c.name) { let n = 1; while (doc.cad.cons.some(x => x.name === 'd' + n)) n++; c.name = 'd' + n; }
    }
    c.id = GP.uid();
    let changed;
    self.edit(tr('Constraint'), () => {
      doc.cad.cons.push(c);
      const drivers = new Set(); (stay || []).forEach(r => { const m = doc.find(r.m); if (!m) return; if (r.k != null) drivers.add(key(r)); else m.pts.forEach((q, k) => drivers.add(r.m + ':' + k)); });
      changed = C.solve(doc, drivers);
      doc._conCache = allKeys(doc);
      return { pages: [...new Set([...changed, (c.a || c.b).m].map(id => (doc.find(id) || {}).page).filter(p => p != null))] };
    });
    return changed;
  };

  // ---------------------------------------------------------------- on screen
  const GLYPH = { H: '—', V: '|', PAR: '//', PER: '⊥', COL: '≡', COI: '▪', EQ: '=', FIX: '⚓', CON: '◎' };
  C.svg = function (view, i) {
    const doc = view.doc; if (!doc.cad || !doc.cad.cons.length || !doc.cad.conShow) return '';
    const z = view.zoom, fs = 9 / z, out = [];
    const badge = (p, t, n) => { const w = (t.length * 6 + 6) / z, h = 12 / z, x = p[0] + n * (w + 2 / z), y = p[1] + 6 / z; out.push(`<g class="con"><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${2 / z}" fill="#e8f0fd" stroke="#2a6fdb" stroke-width="${0.8 / z}"/><text x="${x + w / 2}" y="${y + h * 0.78}" font-size="${fs}" text-anchor="middle" fill="#1d4ea8" font-family="Arial">${GP.esc(t)}</text></g>`); };
    const count = new Map(), slot = id => { const n = count.get(id) || 0; count.set(id, n + 1); return n; };
    for (const c of doc.cad.cons) {
      const m = doc.find((c.a || {}).m); if (!m || m.page !== i) continue;
      try {
        if (GLYPH[c.t]) {
          let p;
          if (c.a.k != null) p = ptOf(doc, c.a);
          else if (c.a.s != null) { const g = segOf(doc, c.a); const a = ptOf(doc, g.a), b = ptOf(doc, g.b); p = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; }
          else p = m.pts[0];
          if (p) badge(p, GLYPH[c.t], slot(c.a.m + (c.a.s != null ? ':s' + c.a.s : '')));
          if (c.b && ['PAR', 'PER', 'COL', 'EQ', 'CON'].includes(c.t)) {
            const mb = doc.find(c.b.m); let q;
            if (mb && c.b.s != null) { const g = segOf(doc, c.b); const a = ptOf(doc, g.a), b = ptOf(doc, g.b); q = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; } else if (mb) q = mb.pts[0];
            if (q) badge(q, GLYPH[c.t], slot(c.b.m + (c.b.s != null ? ':s' + c.b.s : '')));
          }
          continue;
        }
        // dimensional: a light dimension with its name and value
        let a, b;
        if (c.t === 'DR' || c.t === 'DD') { const cm = circleOf(doc, c.a); a = cm.pts[0]; b = cm.pts[1]; if (c.t === 'DD') a = [2 * a[0] - b[0], 2 * a[1] - b[1]]; }
        else if (c.t === 'DANG') { const g = segOf(doc, c.b); a = ptOf(doc, g.a); b = ptOf(doc, g.b); }
        else { a = ptOf(doc, c.a); b = ptOf(doc, c.b); }
        if (!a || !b) continue;
        const off = 14 / z;
        let p1 = a, p2 = b;
        if (c.t === 'DH') { const y = Math.min(a[1], b[1]) - off; p1 = [a[0], y]; p2 = [b[0], y]; }
        else if (c.t === 'DV') { const x = Math.max(a[0], b[0]) + off; p1 = [x, a[1]]; p2 = [x, b[1]]; }
        else if (c.t === 'DA') { const l = GP.dist(a, b) || 1, n = [(a[1] - b[1]) / l * off, (b[0] - a[0]) / l * off]; p1 = [a[0] + n[0], a[1] + n[1]]; p2 = [b[0] + n[0], b[1] + n[1]]; }
        const mid = [(p1[0] + p2[0]) / 2, (p1[1] + p2[1]) / 2], txt = `${c.name} = ${C.fmt(doc, c)}`;
        out.push(`<g class="con"><line x1="${p1[0]}" y1="${p1[1]}" x2="${p2[0]}" y2="${p2[1]}" stroke="#2a6fdb" stroke-width="${0.8 / z}" stroke-dasharray="${4 / z} ${2 / z}"/>` +
          (c.t !== 'DANG' && c.t !== 'DR' && c.t !== 'DD' ? `<line x1="${a[0]}" y1="${a[1]}" x2="${p1[0]}" y2="${p1[1]}" stroke="#2a6fdb" stroke-width="${0.6 / z}"/><line x1="${b[0]}" y1="${b[1]}" x2="${p2[0]}" y2="${p2[1]}" stroke="#2a6fdb" stroke-width="${0.6 / z}"/>` : '') +
          `<rect x="${mid[0] - (txt.length * 2.8 + 4) / z}" y="${mid[1] - 7 / z}" width="${(txt.length * 5.6 + 8) / z}" height="${13 / z}" fill="#ffffff" fill-opacity="0.9" stroke="#2a6fdb" stroke-width="${0.6 / z}"/>` +
          `<text x="${mid[0]}" y="${mid[1] + 3.5 / z}" font-size="${fs}" text-anchor="middle" fill="#1d4ea8" font-family="Arial">${GP.esc(txt)}</text></g>`);
      } catch (e) { /* skip it */ }
    }
    return out.length ? `<g class="cons" pointer-events="none">${out.join('')}</g>` : '';
  };

  // ---------------------------------------------------------------- commands
  const lineOk = m => KINDS.has(m.kind) && m.kind !== 'circle' && m.pts && m.pts.length >= 2;
  const circleOk = m => m.kind === 'circle';
  const anyOk = m => KINDS.has(m.kind) && m.pts && m.pts.length >= 2;
  async function pickSeg(self, prompt) { const pk = await self.pick(prompt, { filter: lineOk, miss: tr('Click a line, polyline or polygon') }); return pk ? Object.assign(segAt(pk.m, pk.p), { p: pk.p, mm: pk.m }) : null; }
  async function pickVertex(self, prompt, filter) { const pk = await self.pick(prompt, { filter: filter || anyOk, miss: tr('Click near the end of a line, a corner, or a circle') }); if (!pk) return null; if (pk.m.kind === 'circle') return { m: pk.m.id, k: 0 }; return vertexAt(pk.m, pk.p); }
  const done = (self, t) => self.say(tr('Constraint applied: {t}').replace('{t}', t));
  /** H or V: the end nearest the click stays. */
  async function hv(self, t) {
    for (;;) {
      const g = await pickSeg(self, t === 'H' ? tr('Select a line to make horizontal') : tr('Select a line to make vertical'));
      if (!g) return;
      const sg = segOf(self.doc(), g), a = ptOf(self.doc(), sg.a), b = ptOf(self.doc(), sg.b);
      const stay = GP.dist(g.p, a) <= GP.dist(g.p, b) ? sg.a : sg.b;
      C.add(self, { t, a: { m: g.m, s: g.s } }, [stay]);
      done(self, t === 'H' ? tr('Horizontal') : tr('Vertical'));
    }
  }
  async function pair(self, t, label, kind) {
    const pickA = kind === 'circle' ? async p => { const pk = await self.pick(p, { filter: circleOk }); return pk ? { m: pk.m.id } : null; } : kind === 'any' ? async p => { const pk = await self.pick(p, { filter: m => lineOk(m) || circleOk(m) }); return pk ? (pk.m.kind === 'circle' ? { m: pk.m.id } : segAt(pk.m, pk.p)) : null; } : p => pickSeg(self, p);
    const a = await pickA(tr('Select first object (it stays)')); if (!a) return;
    const b = await pickA(tr('Select second object (it moves)')); if (!b) return;
    if (a.m === b.m && a.s === b.s) return self.say(tr('Pick two different objects'));
    const strip = r => r.s != null ? { m: r.m, s: r.s } : { m: r.m };
    C.add(self, { t, a: strip(a), b: strip(b) }, [{ m: a.m }]);
    done(self, label);
  }
  R.gchorizontal = function () { return hv(this, 'H'); };
  R.gcvertical = function () { return hv(this, 'V'); };
  R.gcparallel = function () { return pair(this, 'PAR', tr('Parallel')); };
  R.gcperpendicular = function () { return pair(this, 'PER', tr('Perpendicular')); };
  R.gccollinear = function () { return pair(this, 'COL', tr('Collinear')); };
  R.gcequal = function () { return pair(this, 'EQ', tr('Equal'), 'any'); };
  R.gcconcentric = function () { return pair(this, 'CON', tr('Concentric'), 'circle'); };
  R.gccoincident = async function () {
    const a = await pickVertex(this, tr('Select first point (near an end or corner; it stays)')); if (!a) return;
    const b = await pickVertex(this, tr('Select second point (it moves)')); if (!b) return;
    if (a.m === b.m && a.k === b.k) return this.say(tr('Pick two different points'));
    C.add(this, { t: 'COI', a, b }, [a]);
    done(this, tr('Coincident'));
  };
  R.gcfix = async function () {
    const pk = await this.pick(tr('Select a point (near an end or corner) or an object to fix'), { filter: anyOk });
    if (!pk) return;
    const v = pk.m.kind === 'circle' ? { m: pk.m.id, k: 0 } : vertexAt(pk.m, pk.p);
    C.add(this, { t: 'FIX', a: v }, [v]);
    done(this, tr('Fix'));
  };
  R.geomconstraint = async function () {
    const o = await this.text(tr('Enter constraint type'), { options: [['H', tr('Horizontal')], ['V', tr('Vertical')], ['PA', tr('PArallel')], ['P', tr('Perpendicular')], ['COL', tr('COLlinear')], ['C', tr('Coincident')], ['E', tr('Equal')], ['F', tr('Fix')], ['CON', tr('CONcentric')]], def: tr('Horizontal') });
    const t = (o && o.opt) || 'H';
    return R[{ H: 'gchorizontal', V: 'gcvertical', PA: 'gcparallel', P: 'gcperpendicular', COL: 'gccollinear', C: 'gccoincident', E: 'gcequal', F: 'gcfix', CON: 'gcconcentric' }[t]].call(this);
  };
  /** A point of a markup at (or very near) where the user clicked. */
  function refAtPoint(doc, i, p) {
    let best = null, bd = 1.5;
    for (const m of doc.markups[i] || []) { if (!anyOk(m) || doc.layerOff(m)) continue; m.pts.forEach((q, k) => { if (m.kind === 'circle' && k) return; const d = GP.dist(q, p); if (d < bd) { bd = d; best = { m: m.id, k }; } }); }
    return best;
  }
  async function dimPoints(self) {
    const r1 = await self.point(tr('Specify first constraint point (an end point or corner) or <select object>'));
    if (!r1) {
      const g = await pickSeg(self, tr('Select a line')); if (!g) return null;
      const sg = segOf(self.doc(), g); return [sg.a, sg.b];
    }
    if (!r1.p) return null;
    const a = refAtPoint(self.doc(), self.cmd.page, r1.p); if (!a) { self.say(tr('Click exactly on an end point or corner (snap helps)')); return null; }
    const r2 = await self.mustPoint(tr('Specify second constraint point'), { base: r1.p });
    if (!r2.p) return null;
    const b = refAtPoint(self.doc(), self.cmd.page, r2.p); if (!b) { self.say(tr('Click exactly on an end point or corner (snap helps)')); return null; }
    if (a.m === b.m && a.k === b.k) return null;
    return [a, b];
  }
  async function askValue(self, cur, angle) {
    const t = await self.text(angle ? tr('Enter the angle (degrees) or an expression') : tr('Enter the value or an expression (like 10\' or d1/2)'), { def: cur, hint: tr('Other constraints can be used by name: d1*2, d1+6"') });
    return t && t.text != null && String(t.text).trim() ? String(t.text).trim() : cur;
  }
  async function dimRun(self, t) {
    const pts = await dimPoints(self); if (!pts) return;
    const doc = self.doc(), a = ptOf(doc, pts[0]), b = ptOf(doc, pts[1]);
    let tt = t;
    if (t === 'DL') tt = Math.abs(b[0] - a[0]) >= Math.abs(b[1] - a[1]) ? 'DH' : 'DV';
    const cur = tt === 'DH' ? Math.abs(b[0] - a[0]) : tt === 'DV' ? Math.abs(b[1] - a[1]) : GP.dist(a, b);
    const v = await askValue(self, Cad.fmtLen(cur, self.scale()));
    const c = { t: tt, a: pts[0], b: pts[1], v };
    try { C.value(doc, Object.assign({ name: '_new' }, c)); } catch (e) { return self.say(e.message); }
    C.add(self, c, [pts[0]]);
    self.say(tr('{n} = {v}').replace('{n}', c.name).replace('{v}', C.fmt(doc, c)));
  }
  R.dclinear = function () { return dimRun(this, 'DL'); };
  R.dchorizontal = function () { return dimRun(this, 'DH'); };
  R.dcvertical = function () { return dimRun(this, 'DV'); };
  R.dcaligned = function () { return dimRun(this, 'DA'); };
  async function radRun(self, t) {
    const pk = await self.pick(tr('Select a circle'), { filter: circleOk }); if (!pk) return;
    const r = GP.dist(pk.m.pts[0], pk.m.pts[1]);
    const v = await askValue(self, Cad.fmtLen(t === 'DD' ? 2 * r : r, self.scale()));
    const c = { t, a: { m: pk.m.id }, v };
    C.add(self, c, [{ m: pk.m.id, k: 0 }]);
    self.say(tr('{n} = {v}').replace('{n}', c.name).replace('{v}', C.fmt(self.doc(), c)));
  }
  R.dcradius = function () { return radRun(this, 'DR'); };
  R.dcdiameter = function () { return radRun(this, 'DD'); };
  R.dcangular = async function () {
    const a = await pickSeg(this, tr('Select first line (it stays)')); if (!a) return;
    const b = await pickSeg(this, tr('Select second line (it turns)')); if (!b) return;
    const doc = this.doc(), ga = segOf(doc, a), gb = segOf(doc, b);
    const u = [ptOf(doc, ga.b)[0] - ptOf(doc, ga.a)[0], ptOf(doc, ga.b)[1] - ptOf(doc, ga.a)[1]], w = [ptOf(doc, gb.b)[0] - ptOf(doc, gb.a)[0], ptOf(doc, gb.b)[1] - ptOf(doc, gb.a)[1]];
    const cur = Math.acos(GP.clamp((u[0] * w[0] + u[1] * w[1]) / (Math.hypot(...u) * Math.hypot(...w) || 1), -1, 1)) * 180 / Math.PI;
    const v = await askValue(this, String(+cur.toFixed(2)), true);
    const c = { t: 'DANG', a: { m: a.m, s: a.s }, b: { m: b.m, s: b.s }, v };
    C.add(this, c, [{ m: a.m }]);
    this.say(tr('{n} = {v}').replace('{n}', c.name).replace('{v}', C.fmt(doc, c)));
  };
  R.parameters = async function () {
    const doc = this.doc(), dims = doc.cad.cons.filter(c => c.name);
    if (!dims.length) return this.say(tr('No dimensional constraints yet: use DCLINEAR, DCALIGNED, DCRADIUS or DCANGULAR'));
    const body = document.createElement('div'); body.className = 'no-enter';
    body.innerHTML = `<table class="mk-table par-table"><tr><th>${tr('Name')}</th><th>${tr('Expression')}</th><th>${tr('Value')}</th><th></th></tr>${dims.map(c => `<tr data-c="${c.id}"><td><input data-k="name" value="${GP.esc(c.name)}"></td><td><input data-k="v" value="${GP.esc(c.v)}"></td><td class="val">${GP.esc(C.fmt(doc, c))}</td><td><button data-k="del" title="${tr('Delete')}">✕</button></td></tr>`).join('')}</table><p class="hint">${tr('Change a value or write an expression using other names (d1/2, d1+6"). Enter or leaving the box applies it.')}</p>`;
    const apply = (c, k, val) => {
      const old = c[k]; c[k] = val;
      try { C.value(doc, c); } catch (e) { c[k] = old; GP.dialogs.toast(e.message); return false; }
      c[k] = old;
      this.edit(tr('Change parameter'), () => { c[k] = val; C.solve(doc, new Set()); doc._conCache = null; return { pages: [...new Set(doc.allMarkups().map(m => m.page))] }; });
      C.check(doc);
      return true;
    };
    body.addEventListener('change', e => {
      const row = e.target.closest('[data-c]'); if (!row) return;
      const c = doc.cad.cons.find(x => x.id === row.dataset.c), k = e.target.dataset.k, val = e.target.value.trim();
      if (k === 'name') { if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(val) || doc.cad.cons.some(x => x !== c && x.name === val)) { e.target.value = c.name; return GP.dialogs.toast(tr('A name: letters, digits and _, not used by another')); } doc.cad.cons.filter(x => x.name).forEach(x => { x.v = String(x.v).replace(new RegExp('\\b' + c.name + '\\b', 'g'), val); }); c.name = val; doc.dirty = true; }
      else if (!apply(c, 'v', val)) e.target.value = c.v;
      body.querySelectorAll('[data-c]').forEach(r => { const cc = doc.cad.cons.find(x => x.id === r.dataset.c); if (cc) { r.querySelector('.val').textContent = C.fmt(doc, cc); r.querySelector('[data-k=v]').value = cc.v; } });
    });
    body.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter' && e.target.tagName === 'INPUT') e.target.blur(); });
    body.addEventListener('click', e => {
      if (e.target.dataset.k !== 'del') return;
      const row = e.target.closest('[data-c]'), id = row.dataset.c;
      this.edit(tr('Delete constraint'), () => { doc.cad.cons = doc.cad.cons.filter(x => x.id !== id); });
      row.remove();
    });
    await GP.dialogs.modal(tr('Parameters'), body, [{ label: tr('Close'), value: true, primary: true }], { wide: true });
  };
  R.delconstraint = async function () {
    const sel = await this.objects(tr('Select objects to remove constraints from'));
    const ids = new Set(sel.map(m => m.id)), doc = this.doc(), n0 = doc.cad.cons.length;
    this.edit(tr('Delete constraints'), () => { doc.cad.cons = doc.cad.cons.filter(c => ![c.a, c.b].some(r => r && ids.has(r.m))); });
    this.say(tr('{n} constraints removed').replace('{n}', n0 - doc.cad.cons.length));
  };
  R.constraintbar = async function () {
    const d = this.doc(); d.cad.conShow = !d.cad.conShow; d.dirty = true; this.app.redrawAll();
    this.say(d.cad.conShow ? tr('Constraints shown') : tr('Constraints hidden'));
  };
  R.autoconstrain = async function () {
    const sel = await this.objects(tr('Select objects to constrain'), { filter: anyOk });
    const doc = this.doc(), list = sel.filter(lineOk), add = [];
    const has = (t, a, b) => doc.cad.cons.some(c => c.t === t && JSON.stringify(c.a) === JSON.stringify(a) && JSON.stringify(c.b || null) === JSON.stringify(b || null));
    for (const m of list) {
      const n = m.pts.length, last = closedKind(m) ? n : n - 1;
      for (let s = 0; s < last; s++) {
        const a = m.pts[s], b = m.pts[(s + 1) % n], ang = Math.abs(Math.atan2(b[1] - a[1], b[0] - a[0]) * 180 / Math.PI) % 180;
        if (Math.min(ang, 180 - ang) < 1 && !has('H', { m: m.id, s })) add.push({ t: 'H', a: { m: m.id, s } });
        else if (Math.abs(ang - 90) < 1 && !has('V', { m: m.id, s })) add.push({ t: 'V', a: { m: m.id, s } });
      }
    }
    // touching end points of different objects
    for (let x = 0; x < list.length; x++) for (let y = x + 1; y < list.length; y++) {
      const A0 = list[x], B0 = list[y];
      A0.pts.forEach((p, i) => B0.pts.forEach((q, j) => { if (GP.dist(p, q) < 0.75 && !has('COI', { m: A0.id, k: i }, { m: B0.id, k: j })) add.push({ t: 'COI', a: { m: A0.id, k: i }, b: { m: B0.id, k: j } }); }));
    }
    if (!add.length) return this.say(tr('No constraints to add'));
    this.edit(tr('Autoconstrain'), () => { add.forEach(c => { c.id = GP.uid(); doc.cad.cons.push(c); }); C.solve(doc, new Set()); doc._conCache = allKeys(doc); });
    this.say(tr('{n} constraints added').replace('{n}', add.length));
  };

  const ADD = [
    ['gchorizontal', tr('Horizontal constraint'), 'GCH GCHORIZONTAL', true, tr('Keep a line horizontal')],
    ['gcvertical', tr('Vertical constraint'), 'GCV GCVERTICAL', true, tr('Keep a line vertical')],
    ['gcparallel', tr('Parallel constraint'), 'GCPA GCPARALLEL', true, tr('Keep two lines parallel')],
    ['gcperpendicular', tr('Perpendicular constraint'), 'GCP GCPERPENDICULAR', true, tr('Keep two lines at a right angle')],
    ['gccollinear', tr('Collinear constraint'), 'GCCOL GCCOLLINEAR', true, tr('Keep two lines on one line')],
    ['gccoincident', tr('Coincident constraint'), 'GCCO GCCOINCIDENT', true, tr('Keep two points together')],
    ['gcequal', tr('Equal constraint'), 'GCE GCEQUAL', true, tr('Keep two lines the same length, or two circles the same size')],
    ['gcfix', tr('Fix constraint'), 'GCF GCFIX', true, tr('A point that never moves')],
    ['gcconcentric', tr('Concentric constraint'), 'GCCN GCCONCENTRIC', true, tr('Keep two circles on one center')],
    ['geomconstraint', tr('Geometric constraint'), 'GCON GEOMCONSTRAINT', true, tr('Choose a constraint type, then the objects')],
    ['autoconstrain', tr('Autoconstrain'), 'AUTOC AUTOCONSTRAIN', true, tr('Add horizontal, vertical and coincident constraints where the drawing already has them')],
    ['dclinear', tr('Linear constraint'), 'DCL DCLINEAR DCON DIMCONSTRAINT', true, tr('Two points kept a set distance apart, across or up and down')],
    ['dchorizontal', tr('Horizontal distance constraint'), 'DCH DCHORIZONTAL', true, tr('Two points a set distance apart, across')],
    ['dcvertical', tr('Vertical distance constraint'), 'DCV DCVERTICAL', true, tr('Two points a set distance apart, up and down')],
    ['dcaligned', tr('Aligned constraint'), 'DCA DCALIGNED', true, tr('Two points a set distance apart, measured straight')],
    ['dcradius', tr('Radius constraint'), 'DCR DCRADIUS', true, tr('A circle of a set radius')],
    ['dcdiameter', tr('Diameter constraint'), 'DCD DCDIAMETER', true, tr('A circle of a set diameter')],
    ['dcangular', tr('Angle constraint'), 'DCAN DCANGULAR', true, tr('Two lines at a set angle')],
    ['parameters', tr('Parameters'), 'PAR PARAMETERS', false, tr('The named values of the constraints: change them, or write d2 = d1/2')],
    ['delconstraint', tr('Delete constraints'), 'DELCON DELCONSTRAINT', true, tr('Remove every constraint from objects')],
    ['constraintbar', tr('Show / hide constraints'), 'CBAR CONSTRAINTBAR CSHOW', false, tr('Show or hide the constraint marks')],
  ];
  Cad.COMMANDS.push(...ADD);
  Object.assign(Cad.ICONS, { gchorizontal: 'cn_h', gcvertical: 'cn_v', gcparallel: 'cn_par', gcperpendicular: 'cn_per', gccollinear: 'cn_par', gccoincident: 'cn_coi', gcequal: 'cn_eq', gcfix: 'lock', gcconcentric: 'cn_con', geomconstraint: 'cn_h', autoconstrain: 'cn_auto', dclinear: 'cn_dim', dchorizontal: 'cn_dim', dcvertical: 'cn_dim', dcaligned: 'cn_dim', dcradius: 'm_radius', dcdiameter: 'd_dia', dcangular: 'm_angle', parameters: 'cn_par2', delconstraint: 'cn_del', constraintbar: 'cn_show' });
  Cad.CONSTRAINTS = ['gchorizontal', 'gcvertical', 'gcparallel', 'gcperpendicular', 'gccollinear', 'gccoincident', 'gcequal', 'gcfix', 'gcconcentric', 'autoconstrain', '|', 'dclinear', 'dcaligned', 'dcradius', 'dcdiameter', 'dcangular', 'parameters', 'delconstraint', 'constraintbar'];
})();
