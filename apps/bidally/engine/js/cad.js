/* CAD drawing and editing commands, with a command line.
 *
 * Commands work as in a CAD program: start one (toolbar button, menu, or type its name or alias
 * in the command line - L, PL, REC, C, M, CO, RO, TR, ...), then answer its prompts by clicking
 * on the page (snap points apply) or typing: a length (10', 10'6", 6 1/2, 2.5 m), coordinates
 * (x,y), relative coordinates (@dx,dy), a distance and angle (@10'<45), or an option letter.
 * Enter, Space or a right-click finishes; Esc cancels. Enter on an empty command line repeats the
 * last command.
 *
 * Everything drawn is a markup (shown in every PDF viewer, listed, measurable and editable). */
(function () {
  'use strict';
  const GP = window.GP, tr = GP.tr;
  const A = () => GP.annotations;
  const CANCEL = { cancel: true };

  // ---- geometry of markups as paths ------------------------------------------------------
  const CLOSED = new Set(['polygon', 'm_area', 'm_perimeter', 'm_volume']);
  const ring = (c, r, n = 180, rx, ry) => { const out = []; for (let k = 0; k < n; k++) { const t = 2 * Math.PI * k / n; out.push([c[0] + (rx || r) * Math.cos(t), c[1] + (ry || r) * Math.sin(t)]); } return out; };
  /** A markup as a path: {pts, closed}, or null for kinds that aren't lines. */
  function pathOf(m) {
    const k = m.kind;
    if (CLOSED.has(k)) return { pts: m.pts.map(p => p.slice()), closed: true };
    if (['line', 'arrow', 'm_length', 'polyline', 'm_poly'].includes(k)) return { pts: m.pts.map(p => p.slice()), closed: false };
    if (k === 'arc' || k === 'curve') return { pts: A().geomPoints(m).map(p => p.slice()), closed: false, arc: k === 'arc' };
    if (k === 'circle') { const r = GP.dist(m.pts[0], m.pts[1]); return { pts: ring(m.pts[0], r), closed: true, circle: { c: m.pts[0].slice(), r } }; }
    if (k === 'ellipse' && m.rect) { const r = m.rect; return { pts: ring([(r[0] + r[2]) / 2, (r[1] + r[3]) / 2], 0, 120, (r[2] - r[0]) / 2, (r[3] - r[1]) / 2), closed: true }; }
    if (['rect', 'cloud', 'mask'].includes(k) && m.rect) { const r = m.rect; return { pts: [[r[0], r[1]], [r[2], r[1]], [r[2], r[3]], [r[0], r[3]]], closed: true }; }
    if (k === 'ink' && m.strokes && m.strokes.length) return { pts: m.strokes[0].map(p => p.slice()), closed: false };
    return null;
  }
  const segsOf = P => { const pts = P.closed ? P.pts.concat([P.pts[0]]) : P.pts, out = []; for (let k = 1; k < pts.length; k++) out.push([pts[k - 1][0], pts[k - 1][1], pts[k][0], pts[k][1]]); return out; };
  /** Arc-length positions along a path. */
  function cum(P) { const pts = P.closed ? P.pts.concat([P.pts[0]]) : P.pts, c = [0]; for (let k = 1; k < pts.length; k++) c.push(c[k - 1] + GP.dist(pts[k - 1], pts[k])); return { pts, c, L: c[c.length - 1] }; }
  function at(C, s) {
    const { pts, c } = C;
    if (s <= 0) return pts[0].slice();
    for (let k = 1; k < c.length; k++) if (s <= c[k] + 1e-9) { const t = (s - c[k - 1]) / ((c[k] - c[k - 1]) || 1); return [pts[k - 1][0] + t * (pts[k][0] - pts[k - 1][0]), pts[k - 1][1] + t * (pts[k][1] - pts[k - 1][1])]; }
    return pts[pts.length - 1].slice();
  }
  /** The part of a path from s0 to s1 (arc lengths; s1 may go past the end of a closed path). */
  function sub(C, s0, s1, closed) {
    const L = C.L, out = [at(C, s0 % (L || 1))];
    const add = (a, b, off) => { for (let k = 1; k < C.c.length - 1; k++) { const s = C.c[k] + off; if (s > a + 1e-6 && s < b - 1e-6) out.push(C.pts[k].slice()); } };
    if (closed && s1 > L) { add(s0, L + 1e-9, 0); out.push(C.pts[0].slice()); add(L, s1, L); out.push(at(C, s1 - L)); }
    else { add(s0, s1, 0); out.push(at(C, s1)); }
    return out.filter((p, k) => !k || GP.dist(p, out[k - 1]) > 1e-6);
  }
  /** Arc length of the path point nearest p. */
  function project(C, p) {
    let best = 0, bd = Infinity;
    for (let k = 1; k < C.pts.length; k++) {
      const a = C.pts[k - 1], b = C.pts[k], t = GP.clamp(GP.geom.segParam(p, a, b), 0, 1), q = [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])], d = GP.dist(p, q);
      if (d < bd) { bd = d; best = C.c[k - 1] + t * (C.c[k] - C.c[k - 1]); }
    }
    return best;
  }
  /** Arc lengths where a path crosses the given segments. */
  function crossings(C, segs) {
    const out = [];
    for (let k = 1; k < C.pts.length; k++) {
      const g = [C.pts[k - 1][0], C.pts[k - 1][1], C.pts[k][0], C.pts[k][1]], len = C.c[k] - C.c[k - 1];
      for (const h of segs) {
        const q = GP.geom.cross(g, h);
        if (q) out.push(C.c[k - 1] + GP.dist(C.pts[k - 1], q));
      }
      void len;
    }
    return out.sort((a, b) => a - b).filter((s, k, a) => !k || s - a[k - 1] > 1e-4);
  }
  /** Offset points of a path by d (positive = left of its direction, y down). */
  function offsetPts(P, closed, d) {
    const n = P.length, nrm = (a, b) => { const L = GP.dist(a, b) || 1; return [(b[1] - a[1]) / L, -(b[0] - a[0]) / L]; };
    return P.map((p, k) => {
      const prev = closed ? P[(k - 1 + n) % n] : P[Math.max(0, k - 1)], next = closed ? P[(k + 1) % n] : P[Math.min(n - 1, k + 1)];
      const n1 = k || closed ? nrm(prev, p) : nrm(p, next), n2 = k < n - 1 || closed ? nrm(p, next) : n1;
      let nx = n1[0] + n2[0], ny = n1[1] + n2[1]; const L = Math.hypot(nx, ny) || 1; nx /= L; ny /= L;
      const cosh = nx * n1[0] + ny * n1[1] || 1;
      return [p[0] + nx * d / cosh, p[1] + ny * d / cosh];
    });
  }
  /** Smooth curve through points (Catmull-Rom), as a polyline. */
  function spline(pts, per = 12) {
    if (pts.length < 3) return pts.slice();
    const out = [], P = [pts[0]].concat(pts, [pts[pts.length - 1]]);
    for (let k = 1; k < P.length - 2; k++) {
      const [p0, p1, p2, p3] = [P[k - 1], P[k], P[k + 1], P[k + 2]];
      for (let j = 0; j < per; j++) {
        const t = j / per, t2 = t * t, t3 = t2 * t;
        out.push([0, 1].map(c => 0.5 * (2 * p1[c] + (-p0[c] + p2[c]) * t + (2 * p0[c] - 5 * p1[c] + 4 * p2[c] - p3[c]) * t2 + (-p0[c] + 3 * p1[c] - 3 * p2[c] + p3[c]) * t3)));
      }
    }
    out.push(pts[pts.length - 1].slice());
    return out;
  }
  /** A new markup like `m` (same look) with the given path. */
  function fromPath(m, pts, closed, wasArc) {
    let kind;
    if (wasArc && pts.length >= 3) { const mid = pts[Math.floor(pts.length / 2)]; return Object.assign(A().clone(m), { id: GP.uid(), kind: 'arc', pts: [pts[0], mid, pts[pts.length - 1]], rect: null }); }
    if (closed) kind = A().isMeasure(m.kind) && CLOSED.has(m.kind) ? m.kind : 'polygon';
    else if (pts.length === 2) kind = ['m_length', 'm_poly'].includes(m.kind) ? 'm_length' : m.kind === 'arrow' ? 'arrow' : 'line';
    else kind = m.kind === 'm_poly' || m.kind === 'm_length' ? 'm_poly' : 'polyline';
    const c = A().clone(m);
    Object.assign(c, { id: GP.uid(), kind, pts: pts.map(p => p.slice()), rect: null, strokes: null, quads: null, modified: new Date().toISOString() });
    if (!A().isMeasure(kind)) { const d = A().DEFAULTS[kind] || {}; for (const key of Object.keys(c.props)) if (!(key in d) && !['stroke', 'width', 'opacity', 'dash', 'fill', 'cloud'].includes(key)) delete c.props[key]; }
    return c;
  }

  // ---- parsing what's typed ------------------------------------------------------------------
  /** Length typed in the page's units -> points. ft-in pages: 10', 10'6", 10'-6 1/2", 6" (a bare
   *  number is inches, as on architectural drawings). Other pages: the page unit, or a suffix. */
  function parseLen(text, sc) {
    let t = String(text).trim().toLowerCase().replace(/[”″]/g, '"').replace(/[’′]/g, "'");
    if (!t) return NaN;
    const neg = t.startsWith('-') ? -1 : 1; if (neg < 0) t = t.slice(1).trim();
    const M = GP.measure, U = M.UNITS;
    let meters = NaN;
    const unitM = t.match(/^([\d.\s/]+)\s*(mm|cm|km|m|in|ft|yd|mi)$/);
    if (unitM) { const v = M.parseInches(unitM[1]); meters = v * U[unitM[2]]; }
    else if (/['"]/.test(t) || sc.unit === 'ft-in') {
      const m = t.match(/^(?:([\d.]+)\s*')?\s*-?\s*(?:([\d.\s/]+)\s*"?)?$/);
      if (!m || (!m[1] && !m[2])) return NaN;
      const ft = m[1] ? parseFloat(m[1]) : 0, inch = m[2] && m[2].trim() ? M.parseInches(m[2]) : 0;
      if (!/'/.test(t) && sc.unit !== 'ft-in' && !/"/.test(t)) return NaN;
      meters = (ft * 12 + inch) * 0.0254;
    } else {
      const v = M.parseInches(t);
      meters = v * U[sc.unit === 'ft-in' ? 'in' : sc.unit];
    }
    return isFinite(meters) ? neg * meters / sc.f : NaN;
  }
  const fmtLen = (pts, sc) => GP.measure.fmtLength(pts * sc.f, sc.unit);

  // ---- the command engine ---------------------------------------------------------------------
  class Cad {
    constructor(app) {
      this.app = app;
      this.cmd = null;            // the running command {id, label}
      this.req = null;            // what it's waiting for: {kind, resolve, reject, opts}
      this.preview = null;        // {page, models[], lines[[a,b]]}
      this.last = GP.settings.get('cad_last', 'line');
      this.offsetDist = null; this.filletR = 0; this.chamfer = [0, 0];
      this.buildLine();
    }
    get view() { return this.app.view(); }
    busy() { return !!this.cmd; }

    // ---- the command line ----
    buildLine() {
      const app = this.app, el = this.el = document.createElement('div');
      el.className = 'cad-cmd';
      el.innerHTML = `<span class="cc-ic">${GP.icon('cm_cmd', 14)}</span><span class="cc-hist"></span><span class="cc-prompt">${tr('Command:')}</span><span class="cmd-chips"></span><input class="cc-in" spellcheck="false" autocomplete="off" placeholder="${tr('Type a command (L, PL, REC, C, M, CO, RO, TR, EX, O, F...) or a value')}"><button class="cc-help" title="${tr('List of commands')}">?</button><button class="cc-x" title="${tr('Hide the command line')}">✕</button>`;
      this.input = el.querySelector('.cc-in');
      this.promptEl = el.querySelector('.cc-prompt');
      this.optsEl = el.querySelector('.cmd-chips');
      this.histEl = el.querySelector('.cc-hist');
      // suggestions as you type a command (AutoComplete), and earlier entries with Up / Down
      this.sugg = document.createElement('div'); this.sugg.className = 'cc-sugg'; this.sugg.hidden = true; el.appendChild(this.sugg);
      this.sugg.addEventListener('pointerdown', e => { const it = e.target.closest('[data-id]'); if (!it) return; e.preventDefault(); this.hideSugg(); this.input.value = ''; this.start(it.dataset.id); });
      this.input.addEventListener('input', () => this.suggest());
      this.history = []; this.hIdx = -1;
      this.input.addEventListener('keydown', e => {
        e.stopPropagation();
        if (!this.sugg.hidden && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) { e.preventDefault(); this.moveSugg(e.key === 'ArrowDown' ? 1 : -1); return; }
        if (!this.sugg.hidden && e.key === 'Tab') { e.preventDefault(); const it = this.sugg.querySelector('.on') || this.sugg.querySelector('[data-id]'); if (it) { this.input.value = it.dataset.al; this.suggest(); } return; }
        if (this.sugg.hidden && !this.req && (e.key === 'ArrowUp' || e.key === 'ArrowDown') && this.history.length) {
          e.preventDefault(); this.hIdx = GP.clamp(this.hIdx + (e.key === 'ArrowUp' ? 1 : -1), -1, this.history.length - 1);
          this.input.value = this.hIdx < 0 ? '' : this.history[this.history.length - 1 - this.hIdx]; return;
        }
        if ((e.key === 'Enter' || (e.key === ' ' && this.spaceSubmits(this.input.value))) && !this.sugg.hidden && this.sugg.querySelector('.on')) { e.preventDefault(); const id = this.sugg.querySelector('.on').dataset.id; this.hideSugg(); this.input.value = ''; this.start(id); return; }
        if (e.key === 'Enter' || (e.key === ' ' && this.spaceSubmits(this.input.value))) { e.preventDefault(); const v = this.input.value; this.input.value = ''; this.hideSugg(); if (v.trim() && !this.req) { this.history.push(v.trim()); if (this.history.length > 50) this.history.shift(); } this.hIdx = -1; this.submit(v); }
        else if (e.key === 'Escape') { e.preventDefault(); this.input.value = ''; this.hideSugg(); this.cancel(); this.app.view() && this.app.view().el.focus({ preventScroll: true }); }
        else if (e.key === 'PageDown' || e.key === 'PageUp') { /* the app turns the page */ }
      });
      el.querySelector('.cc-help').onclick = () => this.help();
      el.querySelector('.cc-x').onclick = () => this.showLine(false);
      this.shown = GP.settings.get('cad_cmdline', true);
      const sb = app.root.querySelector('.statusbar');
      app.root.insertBefore(el, sb);
      el.hidden = !this.shown;
      this.buildDyn();
      this.onPage = false;
      document.addEventListener('pointermove', e => {
        const on = !!(e.target && e.target.closest && e.target.closest('.docview'));
        if (on === this.onPage) return;
        this.onPage = on;
        if (!on && this.req && this.dynOn) this.placeDyn();
      }, { passive: true, capture: true });
    }
    // ---- dynamic input: fields beside the cursor for the length and angle (or width and height,
    // or X and Y), typed straight in; Tab moves between them, Enter or Space applies ----
    buildDyn() {
      const d = this.dyn = document.createElement('div');
      d.className = 'cad-dyn'; d.hidden = true;
      d.innerHTML = '<span class="dy-p"></span><input class="dy-1" spellcheck="false"><span class="dy-sep"></span><input class="dy-2" spellcheck="false">';
      document.body.appendChild(d);
      this.dynOn = GP.settings.get('cad_dyn', true);
      const [f1, f2] = [d.querySelector('.dy-1'), d.querySelector('.dy-2')];
      this.dynF = [f1, f2];
      for (const f of this.dynF) f.addEventListener('keydown', e => {
        e.stopPropagation();
        if (e.key === 'Tab') { e.preventDefault(); const o = f === f1 ? f2 : f1; if (!o.hidden) { o.focus(); o.select(); } }
        else if (e.key === 'Enter' || (e.key === ' ' && this.spaceSubmits(f.value))) { e.preventDefault(); this.submitDyn(); }
        else if (e.key === 'Escape') { e.preventDefault(); this.clearDyn(); this.cancel(); this.app.view() && this.app.view().el.focus({ preventScroll: true }); }
        else if (e.key === 'PageDown' || e.key === 'PageUp') { }
      });
    }
    toggleDyn(on) { this.dynOn = on == null ? !this.dynOn : !!on; GP.settings.set('cad_dyn', this.dynOn); if (!this.dynOn) this.hideDyn(); this.app.updateToggles && this.app.updateToggles(); }
    hideDyn() { if (this.dyn) { this.dyn.hidden = true; if (this.dyn.contains(document.activeElement) && this.view) this.view.el.focus({ preventScroll: true }); } }
    clearDyn() { if (this.dynF) this.dynF.forEach(f => { f.value = ''; }); }
    /** Where the fields are and what they show. */
    placeDyn(cx, cy) {
      const r = this.req, d = this.dyn;
      if (!this.dynOn || !r || !d) return this.hideDyn();
      if (cx != null) this.lastClient = [cx, cy];
      // with the mouse off the drawing (on the ribbon, a panel...), the fields park beside the
      // base point, or at the foot of the view, and still take what's typed
      const parked = !this.onPage;
      d.classList.toggle('parked', parked);
      const at = parked ? this.parkAt() : (this.lastClient || this.parkAt());
      const [f1, f2] = this.dynF, sep = d.querySelector('.dy-sep');
      let mode = 'one';
      if (r.kind === 'point') mode = r.opts.dyn === 'rect' ? 'rect' : r.opts.base ? 'polar' : 'xy';
      if (r.kind === 'select' || r.kind === 'pick' || r.kind === 'window') mode = 'none';
      this.dynMode = mode;
      d.querySelector('.dy-p').textContent = (r.prompt || '').replace(/ \(.*\)$/, '');
      f1.hidden = mode === 'none'; f2.hidden = mode === 'one' || mode === 'none'; sep.textContent = mode === 'rect' ? '\u00d7' : mode === 'polar' ? '<' : mode === 'xy' ? ',' : '';
      const sc = this.cmd ? this.scale() : null, c = this.cursor, b = r.opts.base;
      if (sc && c) {
        if (mode === 'polar' && b) { f1.placeholder = fmtLen(GP.dist(b, c), sc); f2.placeholder = (+((Math.atan2(b[1] - c[1], c[0] - b[0]) * 180 / Math.PI + 360) % 360).toFixed(1)) + '\u00b0'; }
        else if (mode === 'rect' && b) { f1.placeholder = fmtLen(Math.abs(c[0] - b[0]), sc); f2.placeholder = fmtLen(Math.abs(c[1] - b[1]), sc); }
        else if (mode === 'xy') { const u = this.toUnits(c), U = GP.measure.UNITS[sc.unit === 'ft-in' ? 'in' : sc.unit]; f1.placeholder = fmtLen(u[0] * U / sc.f, sc); f2.placeholder = fmtLen(u[1] * U / sc.f, sc); }
        else { f1.placeholder = r.opts.def != null ? String(r.opts.def) : ''; }
      } else f1.placeholder = r.opts.def != null ? String(r.opts.def) : '';
      d.hidden = false;
      d.style.left = Math.max(4, Math.min(window.innerWidth - d.offsetWidth - 8, at[0] + 18)) + 'px';
      d.style.top = Math.max(4, Math.min(window.innerHeight - 40, at[1] + 20)) + 'px';
    }
    /** Where the fields go when the mouse isn't on the drawing: by the base point when it's in
     *  sight, otherwise centred near the foot of the view. */
    parkAt() {
      const v = this.view || this.app.view();
      if (!v) return [window.innerWidth / 2 - 120, window.innerHeight - 140];
      const vr = v.el.getBoundingClientRect(), r = this.req, b = (r && r.opts && r.opts.base) || this.lastPt, i = this.cmd && this.cmd.page;
      const pg = b && i != null && v.pages && v.pages[i];
      if (pg && pg.div) {
        const pr = pg.div.getBoundingClientRect(), bb = v.doc.bounds(i), z = v.zoom;
        const x = pr.left + (b[0] - bb[0]) * z, y = pr.top + (b[1] - bb[1]) * z;
        if (x > vr.left + 10 && x < vr.right - 40 && y > vr.top + 10 && y < vr.bottom - 50) return [x, y];
      }
      return [vr.left + vr.width / 2 - 140, vr.bottom - 96];
    }
    /** Apply what's typed in the fields. */
    submitDyn() {
      const r = this.req; if (!r) return this.hideDyn();
      const [f1, f2] = this.dynF, a = f1.value.trim(), bb = f2.value.trim(), mode = this.dynMode;
      this.clearDyn();
      this.view && this.view.el.focus({ preventScroll: true });
      if (!a && !bb) { this.enter(); return; }
      // options, coordinates and other typed forms go through the command line's rules
      if (!bb && (mode !== 'xy' || /[@<,]/.test(a) || /^[a-z]+$/i.test(a) || r.opts.angle || r.opts.number)) return this.answer(a);
      if (r.kind !== 'point') return this.answer(a);
      const sc = this.scale(), b = r.opts.base, c = this.cursor || b || this.origin();
      let p = null;
      if (mode === 'polar' && b) {
        const L = a ? parseLen(a, sc) : GP.dist(b, c), A = bb ? parseFloat(bb) * Math.PI / 180 : Math.atan2(b[1] - c[1], c[0] - b[0]);
        if (!isFinite(L) || !isFinite(A)) return this.say(tr('Type a length and an angle'));
        p = [b[0] + L * Math.cos(A), b[1] - L * Math.sin(A)];
      } else if (mode === 'rect' && b) {
        const w = a ? parseLen(a, sc) : Math.abs(c[0] - b[0]), h = bb ? parseLen(bb, sc) : Math.abs(c[1] - b[1]);
        if (!isFinite(w) || !isFinite(h)) return this.say(tr('Type the width and height'));
        p = [b[0] + (c[0] >= b[0] ? 1 : -1) * Math.abs(w), b[1] + (c[1] >= b[1] ? 1 : -1) * Math.abs(h)];
      } else {
        const sc2 = sc, O = this.origin(), u = this.toUnits(c), U = GP.measure.UNITS[sc2.unit === 'ft-in' ? 'in' : sc2.unit];
        const x = a ? parseLen(a, sc2) : u[0] * U / sc2.f, y = bb ? parseLen(bb, sc2) : u[1] * U / sc2.f;
        if (!isFinite(x) || !isFinite(y)) return this.say(tr('Type X and Y'));
        p = [O[0] + x, O[1] - y];
      }
      this.lastPt = p;
      this.req = null; r.resolve({ p, page: this.cmd.page, typed: true });
    }
    _textReq() { return this.req && this.req.kind === 'text'; }
    /** Space acts as Enter (as in CAD programs), except inside typed text, and after a number on
     *  feet-and-inches drawings where a fraction may follow (6 1/2). */
    spaceSubmits(val) {
      const t = String(val || '');
      if (this.req && this.req.kind === 'text' && t.trim()) return false;
      if (!t.trim()) return true;
      if (this.req && ['point', 'length'].includes(this.req.kind) && /\d$/.test(t) && !/[,<]/.test(t) && this.view && this.scale().unit === 'ft-in' && !/\d\s+\d+$/.test(t)) return false;
      return true;
    }
    showLine(on) {
      this.shown = on == null ? !this.shown : !!on; GP.settings.set('cad_cmdline', this.shown);
      this.el.hidden = !this.shown;
      this.app.allViews().forEach(v => v._schedule());
      this.app.refreshChecks();
    }
    /** Keys typed on the page go to the command line (main window, when it's shown). */
    takeKey(e) {
      if (e.ctrlKey || e.altKey || e.metaKey) return false;
      if (e.key.length !== 1 || e.key === ' ') return false;
      if (!/[A-Za-z0-9@<.,'"\-/]/.test(e.key) || (e.shiftKey && /[A-Za-z]/.test(e.key))) return false;
      // a command is asking: the typing goes into the fields beside the cursor
      if (this.req && this.dynOn && this.dyn && this.dynMode !== 'none') {
        if (this.dyn.hidden) this.placeDyn();
        const f = this.dynF.includes(document.activeElement) ? document.activeElement : this.dynF[0];
        f.focus(); f.value += e.key; e.preventDefault();
        return true;
      }
      if (!this.shown) return false;
      this.input.focus();
      this.input.value += e.key;
      e.preventDefault();
      return true;
    }
    /** Commands whose short name or name starts with what's typed (exact short names first). */
    suggest() {
      const t = this.input.value.trim().toUpperCase();
      if (this.req || !t || !/^[A-Z][A-Z0-9]*$/.test(t)) return this.hideSugg();
      const hits = [];
      for (const c of Cad.COMMANDS) {
        if (!c[2]) continue;
        const als = c[2].split(' '), exact = als.includes(t), pre = als.find(a => a.startsWith(t)) || (c[1].toUpperCase().startsWith(t) ? als[0] : null);
        if (exact || pre) hits.push({ c, rank: exact ? 0 : als[0].startsWith(t) ? 1 : 2, al: exact ? t : pre });
      }
      hits.sort((a, b) => a.rank - b.rank || a.al.length - b.al.length);
      if (!hits.length) return this.hideSugg();
      this.sugg.innerHTML = hits.slice(0, 9).map(h => `<div data-id="${h.c[0]}" data-al="${GP.esc(h.al)}"><b>${GP.esc(h.al)}</b> <span>${GP.esc(h.c[1])}</span></div>`).join('');
      this.sugg.hidden = false;
    }
    hideSugg() { if (this.sugg) { this.sugg.hidden = true; this.sugg.innerHTML = ''; } }
    moveSugg(d) {
      const items = [...this.sugg.querySelectorAll('[data-id]')]; if (!items.length) return;
      let k = items.findIndex(x => x.classList.contains('on')); items.forEach(x => x.classList.remove('on'));
      k = (k + d + items.length) % items.length; items[k].classList.add('on');
    }
    say(msg) {
      const s = document.createElement('span'); s.textContent = msg;
      this.histEl.textContent = ''; this.histEl.appendChild(s);
      this.app.status(msg);
    }
    setPrompt(t) {
      this.promptEl.textContent = t || tr('Command:'); this.el.classList.toggle('active', !!t);
      // the options as buttons: click one instead of typing its letters
      const box = this.optsEl; box.innerHTML = '';
      for (const [k, l] of this.optionList(t)) box.appendChild(this.chip(k, l));
      GP.emit('cad-prompt', this);
    }
    /** The options of what's being asked now, as [key, label]. */
    optionList(t = true) {
      const r = this.req;
      if (!t || !r) return [];
      if (r.opts.options) return r.opts.options;
      if (r.kind === 'select') return [['ALL', tr('All')], ['W', tr('Window')], ['C', tr('Crossing')], ['F', tr('Fence')], ['R', tr('Remove')]];
      return [];
    }
    /** A button for one option, with its key letters underlined. */
    chip(k, l) {
      const b = document.createElement('button'); b.className = 'cmd-chip'; b.dataset.opt = k;
      const at = l.toUpperCase().indexOf(k.toUpperCase());
      b.innerHTML = at >= 0 ? GP.esc(l.slice(0, at)) + '<u>' + GP.esc(l.slice(at, at + k.length)) + '</u>' + GP.esc(l.slice(at + k.length)) : GP.esc(l) + ` <u>${GP.esc(k)}</u>`;
      b.title = tr('Type {k}').replace('{k}', k);
      b.addEventListener('pointerdown', e => e.preventDefault());
      b.onclick = () => { if (this.req) this.answer(k); };
      return b;
    }

    /** Text from the command line. */
    submit(v) {
      const t = v.trim();
      if (this.req) return this.answer(t);
      if (!t) return this.start(this.last);                       // Enter / Space repeats
      const id = Cad.alias(t);
      if (id) return this.start(id);
      // any other command of the app, by its key or its name
      const app = this.app, up = t.toUpperCase();
      const hit = Object.values(app.actions).find(a => a.shortcut && a.shortcut.split(',').map(s => s.trim().toUpperCase()).includes(up))
        || Object.values(app.actions).find(a => a.label && a.label.replace(/\.\.\.$/, '').toLowerCase() === t.toLowerCase())
        || Object.values(app.actions).find(a => a.label && a.label.toLowerCase().startsWith(t.toLowerCase()) && t.length >= 3);
      if (hit) { this.say(hit.label.replace(/\.\.\.$/, '')); return app.run(hit.id); }
      this.say(tr('Unknown command "{c}". Press ? for the list.').replace('{c}', t));
    }
    static alias(t) {
      const k = t.trim().toUpperCase();
      for (const [id, , al] of Cad.COMMANDS) if (al.split(' ').includes(k) || id.toUpperCase() === k) return id;
      return null;
    }

    // ---- running a command ----
    async start(id) {
      const def = Cad.COMMANDS.find(c => c[0] === id);
      if (!def) return;
      const v = this.view;
      if (!v) { this.app.status(tr('Open a PDF first')); return; }
      if (this.cmd) this.cancel();
      if (v.tools.draft) v.tools.cancel();
      if (this.app.tool !== 'select' && this.app.tool !== 'hand') this.app.setTool('select');
      const run = Cad.RUN[id];
      if (def[3]) { this.last = id; GP.settings.set('cad_last', id); }
      const me = this.cmd = { id, label: def[1], page: v.currentPage() };
      this.app.root.classList.add('cad-busy');
      this.say(def[1]);
      try { await run.call(this, me); }
      catch (e) { if (e !== CANCEL) { console.error(e); this.say(String(e && e.message || e)); } else if (this.cmd === me) this.say(tr('*Cancel*')); }
      finally {
        if (this.cmd === me && me.usedSel && !['properties', 'grip', 'group', 'ungroup'].includes(me.id) && this.view) this.view.select([]);
        if (this.cmd === me) { this.cmd = null; this.req = null; this.clearPreview(); this.setPrompt(''); this.clearDyn(); this.hideDyn(); this.view && this.view.tools.clearTracks(); this.app.root.classList.remove('cad-busy'); const t = this.view && this.view.tools; if (t) { t.snapSkip = null; if (t.snapMark) { const pg = t.snapMark.page; t.snapMark = null; t.redraw(pg); } } }
      }
    }
    /** A grip (handle) of the selected object clicked without dragging: edit with it, as in CAD -
     *  Stretch, then Space or Enter cycles Move, Rotate, Scale, Mirror. */
    grip(m, h, page) {
      if (this.cmd || m.locked) return;
      this.gripCtx = { id: m.id, h, page };
      this.start('grip');
    }
    cancel() {
      if (!this.cmd) return false;
      const r = this.req; this.req = null;
      if (r && r.win) { this.box = null; }
      this.clearDyn(); this.hideDyn(); this.hideSugg();
      if (r) r.reject(CANCEL); else { this.cmd = null; this.clearPreview(); this.setPrompt(''); this.app.root.classList.remove('cad-busy'); }
      return true;
    }
    /** Enter / Space / right-click: finish what's being asked (or the command). */
    enter() {
      if (!this.req) return false;
      if (this.input.value.trim()) { const v = this.input.value; this.input.value = ''; this.answer(v.trim()); return true; }
      const r = this.req;
      if (r.kind === 'select' && r.fence) { this.endFence(r); return true; }       // Enter ends the fence, not the selection
      if (r.win) { r.win = null; this.box = null; this.view && this.view.tools.redraw(this.cmd.page); }
      this.req = null; r.resolve(null);
      return true;
    }
    // ---- selecting, as in a CAD program: click, window (left to right), crossing (right to left),
    // and typed options: ALL, Fence, Window, Crossing, Last, Previous, Remove, Add, Undo ----
    selOption(t, r) {
      const v = this.view, i = this.cmd.page != null ? this.cmd.page : v.currentPage(), up = t.toUpperCase();
      const ok = m => !m.locked && !v.doc.layerOff(m) && (!r.opts.filter || r.opts.filter(m));
      const add = ids => { r.hist = r.hist || []; const before = new Set(v.selection); if (r.remove) { ids.forEach(id => v.selection.delete(id)); v.select([...v.selection]); } else v.select([...new Set([...v.selection, ...ids])]); r.hist.push(before); this.say(tr('{n} selected').replace('{n}', v.selection.size)); };
      if (up === 'ALL') return add((v.doc.markups[i] || []).filter(ok).map(m => m.id));
      if (up === 'L' || up === 'LAST') { const l = (v.doc.markups[i] || []).filter(ok); return l.length ? add([l[l.length - 1].id]) : this.say(tr('Nothing to select')); }
      if (up === 'P' || up === 'PREVIOUS') return add((this.prevSel || []).filter(id => { const m = v.doc.find(id); return m && ok(m); }));
      if (up === 'R' || up === 'REMOVE') { r.remove = true; this.setPrompt(tr('Remove objects') + ':'); return; }
      if (up === 'A' || up === 'ADD') { r.remove = false; this.setPrompt((r.prompt || tr('Select objects')) + ':'); return; }
      if (up === 'W' || up === 'WINDOW') { r.boxMode = 'W'; return this.say(tr('Window: drag a box; only objects fully inside it are selected')); }
      if (up === 'C' || up === 'CROSSING') { r.boxMode = 'C'; return this.say(tr('Crossing: drag a box; objects inside it or touching it are selected')); }
      if (up === 'F' || up === 'FENCE') { r.fence = []; this.setPrompt(tr('Fence: click points, Enter to finish') + ':'); return; }
      if (up === 'U' || up === 'UNDO') { const h = r.hist && r.hist.pop(); if (h) { v.select([...h]); this.say(tr('{n} selected').replace('{n}', v.selection.size)); } return; }
      this.say(tr('Click objects or drag a box, or type ALL, F (fence), W, C, L, P, R (remove), U; Enter when done'));
    }
    /** Objects a path (a fence or a drawn line) crosses: [{m, q (where), s (segment index)}]. */
    crossedBy(i, path, filter) {
      const fence = []; for (let k = 1; k < path.length; k++) fence.push([path[k - 1][0], path[k - 1][1], path[k][0], path[k][1]]);
      const out = [];
      for (const m of this.view.doc.markups[i] || []) {
        if (m.locked || this.view.doc.layerOff(m) || (filter && !filter(m))) continue;
        const P = pathOf(m); if (!P) continue;
        const mine = [];
        for (const g of segsOf(P)) for (const f of fence) { const q = GP.geom.cross(g, f); if (q && !mine.some(o => GP.dist(o.q, q) < 0.5)) mine.push({ m, q }); }      // (a path point right on the line counts once)
        out.push(...mine);
      }
      return out;
    }
    endFence(r) {
      const i = this.cmd.page, pts = r.fence; r.fence = null; this.clearPreview();
      if (pts.length < 2) return;
      const ids = [...new Set(this.crossedBy(i, pts, m => !m.locked && (!r.opts.filter || r.opts.filter(m))).map(h => h.m.id))];
      const v = this.view; r.hist = r.hist || []; r.hist.push(new Set(v.selection));
      if (r.remove) { ids.forEach(id => v.selection.delete(id)); v.select([...v.selection]); } else v.select([...new Set([...v.selection, ...ids])]);
      this.setPrompt((r.prompt || tr('Select objects')) + ':');
      this.say(tr('{n} selected').replace('{n}', v.selection.size));
    }
    ask(kind, prompt, opts = {}) {
      return new Promise((resolve, reject) => {
        this.req = { kind, resolve, reject, opts, prompt };
        const o = opts.options ? ' [' + opts.options.map(x => x[1]).join('/') + ']' : '';
        const d = opts.def != null ? ` <${opts.def}>` : '';
        this.setPrompt(prompt + o + d + ':');
        if (opts.hint) this.app.status(opts.hint);
        this.clearDyn(); this.placeDyn();
        if (kind === 'text' && this.shown && !this.dynOn) setTimeout(() => this.input.focus(), 0);
      });
    }
    /** Typed answer to the current question. */
    answer(t) {
      const r = this.req; if (!r) return;
      const done = v => { this.req = null; r.resolve(v); };
      if (!t) return done(null);
      const o = r.opts, up = t.toUpperCase();
      if (o.options) {
        // an option: its key letters (the capitals in the prompt), its whole name, or the start of its name
        const opt = o.options.find(x => x[0] === up) || o.options.find(x => x[1].toUpperCase() === up) || o.options.find(x => x[1].toUpperCase().startsWith(up));
        if (opt) return done({ opt: opt[0] });
      }
      if (r.kind === 'text') return done({ text: t });
      if (r.kind === 'number') { const n = parseFloat(t); if (isFinite(n)) return done({ num: n }); return this.say(tr('Type a number')); }
      if (r.kind === 'length') { const n = parseLen(t, this.scale()); if (isFinite(n)) return done({ len: Math.abs(n) }); return this.say(tr('Type a length, like 10\' or 6 1/2"')); }
      if (r.kind === 'point') {
        const p = this.parsePoint(t, o);
        if (p) return done({ p, page: this.cmd.page, typed: true });
        if (o.angle) { const a = parseFloat(t); if (isFinite(a)) return done({ num: a }); }
        if (o.number) { const n = parseFloat(t); if (isFinite(n)) return done({ num: n }); }
        return this.say(tr('Click a point, or type a length, x,y or @dx,dy'));
      }
      if (r.kind === 'select') return this.selOption(t, r);
      if (r.kind === 'pick') return this.say(r.opts.miss || tr('Click the object on the page'));
    }
    scale() { const v = this.view; return v.doc.scale(this.cmd ? this.cmd.page : v.currentPage()); }
    /** Page point <-> drawing coordinates (in the page's units, origin at the lower left, y up). */
    toUnits(p) { const v = this.view, i = this.cmd.page, b = v.doc.bounds(i), sc = v.doc.scale(i), U = GP.measure.UNITS[sc.unit === 'ft-in' ? 'in' : sc.unit]; return [(p[0] - b[0]) * sc.f / U, (b[3] - p[1]) * sc.f / U]; }
    parsePoint(t, o) {
      const sc = this.scale(), base = o.base, cur = this.cursor;
      t = t.replace(/\s+/g, ' ').trim();
      let m = t.match(/^(@)?\s*([^,<]+)\s*<\s*(-?[\d.]+)$/);                 // distance<angle
      if (m) {
        const d = parseLen(m[2], sc), a = parseFloat(m[3]) * Math.PI / 180, from = m[1] ? (base || this.lastPt) : this.origin();
        if (!isFinite(d) || !from) return null;
        return [from[0] + d * Math.cos(a), from[1] - d * Math.sin(a)];
      }
      m = t.match(/^(@)?\s*([^,]+),\s*([^,]+)$/);                              // x,y or @dx,dy
      if (m) {
        const x = parseLen(m[2], sc), y = parseLen(m[3], sc);
        if (!isFinite(x) || !isFinite(y)) return null;
        if (m[1]) { const from = base || this.lastPt; if (!from) return null; return [from[0] + x, from[1] - y]; }
        const O = this.origin(); return [O[0] + x, O[1] - y];
      }
      if (t === '@' && (base || this.lastPt)) return (base || this.lastPt).slice();
      if (base && !o.angle && !o.number) {                                     // a distance in the direction of the mouse
        const d = parseLen(t, sc);
        if (!isFinite(d)) return null;
        let dir = cur && GP.dist(cur, base) > 1e-6 ? [cur[0] - base[0], cur[1] - base[1]] : [1, 0];
        const L = Math.hypot(dir[0], dir[1]); dir = [dir[0] / L, dir[1] / L];
        return [base[0] + dir[0] * d, base[1] + dir[1] * d];
      }
      return null;
    }
    origin() { const b = this.view.doc.bounds(this.cmd.page); return [b[0], b[3]]; }

    // ---- questions ----
    async point(prompt, opts = {}) {
      for (;;) {
        const r = await this.ask('point', prompt, opts);
        if (r && r.p) { this.lastPt = r.p; if (r.page != null) this.cmd.page = r.page; }
        return r;
      }
    }
    async mustPoint(prompt, opts) { const r = await this.point(prompt, opts); if (!r) throw CANCEL; if (r.opt || r.num != null) return r; return r; }
    number(prompt, def) { return this.ask('number', prompt, { def }); }
    length(prompt, opts = {}) { return this.ask('length', prompt, opts); }
    text(prompt, opts = {}) { return this.ask('text', prompt, opts); }
    /** Objects to work on: the selected markups, or ask for them. */
    async objects(prompt, opts = {}) {
      const v = this.view, pre = v.selected().filter(m => !m.locked && (!opts.filter || opts.filter(m)));
      this.cmd.usedSel = true;
      if (pre.length && !opts.fresh) { this.cmd.page = pre[0].page; this.prevSel = pre.map(m => m.id); return pre; }
      v.select([]);
      const r = await this.ask('select', prompt || tr('Select objects'), Object.assign({ hint: tr('Click objects or drag a box (left to right: inside it; right to left: touching it), then Enter or right-click') }, opts));
      const sel = v.selected().filter(m => !m.locked && (!opts.filter || opts.filter(m)));
      void r;
      if (!sel.length) { if (opts.allOnEmpty) return 'all'; throw CANCEL; }
      this.cmd.page = sel[0].page;
      this.prevSel = sel.map(m => m.id);
      return sel;
    }
    /** One object, picked by clicking it: {m, p}. */
    async pick(prompt, opts = {}) {
      const r = await this.ask('pick', prompt, opts);
      if (!r) return null;
      return r;
    }

    // ---- the mouse (called by the page tools) ----
    down(e, pg, raw) {
      const r = this.req, v = this.view;
      if (!r) return;
      const i = pg.i, tools = v.tools;
      if (r.kind === 'point') {
        if (this.cmd.page != null && r.opts.base && i !== this.cmd.page) return this.say(tr('Stay on the same page'));
        const p = this.snapPt(e, i, raw);
        this.clearDyn();
        this.req = null; r.resolve({ p, page: i });
      } else if (r.kind === 'pick') {
        const m = tools.markupAt(i, raw);
        const okM = m && (!r.opts.filter || r.opts.filter(m));
        if (r.opts.drag) {
          // the second corner of a crossing window started by clicking an empty spot
          if (r.win) { const a = r.win.a; r.win = null; this.box = null; tools.redraw(i); this.cmd.page = i; this.req = null; return r.resolve({ box: GP.normRect([a[0], a[1], raw[0], raw[1]]), page: i, e }); }
          // press and drag: a freehand path (Power Trim); a click on an object picks it; a click on
          // an empty spot starts a crossing window
          const path = [raw]; let free = false; const x0 = e.clientX, y0 = e.clientY;
          tools._track(ev => {
            if (!free && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 5) return;
            free = true; const q = tools._pgPoint(ev, i); path.push(q); this.setPreview(i, { paths: [path] });
          }, () => {
            if (this.req !== r) return;
            if (free) { this.clearPreview(); this.cmd.page = i; this.req = null; return r.resolve({ path, page: i, e }); }
            if (okM) { this.cmd.page = i; this.req = null; return r.resolve({ m, p: raw, e }); }
            r.win = { a: raw, page: i }; this.box = { page: i, box: [raw[0], raw[1], raw[0], raw[1]] };
            this.say(tr('Specify opposite corner (crossing window)'));
          });
          return;
        }
        if (!okM) return this.say(r.opts.miss || tr('Click a line, polyline or shape'));
        this.cmd.page = i;
        this.req = null; r.resolve({ m, p: raw, e });
      } else if (r.kind === 'select') {
        if (r.fence) { r.fence.push(raw); this.cmd.page = i; this.setPreview(i, { paths: [r.fence.slice()] }); return; }
        let m = tools.markupAt(i, raw);
        if (m && m.locked) { this.say(m.layerLocked ? tr('That object is on a locked layer') : tr('That object is locked')); return; }
        if (m && r.opts.filter && !r.opts.filter(m)) m = null;
        const removing = r.remove || e.shiftKey;                      // Shift+click takes an object out, as in CAD
        if (m) { r.hist = r.hist || []; r.hist.push(new Set(v.selection)); if (removing || v.selection.has(m.id)) { v.selection.delete(m.id); v.select([...v.selection]); } else v.select([m.id], true); this.say(tr('{n} selected').replace('{n}', v.selection.size)); return; }
        // a window: left to right selects what's inside it, right to left what it touches
        const d = { page: i, box: [raw[0], raw[1], raw[0], raw[1]] };
        this.box = d;
        tools._track(ev => { const q = tools._pgPoint(ev, i); d.box[2] = q[0]; d.box[3] = q[1]; tools.redraw(i); }, () => {
          this.box = null;
          const rr = GP.normRect(d.box), crossing = r.boxMode ? r.boxMode === 'C' : d.box[2] < d.box[0];
          if ((rr[2] - rr[0]) * v.zoom < 3 && (rr[3] - rr[1]) * v.zoom < 3) { tools.redraw(i); return; }
          const hits = (v.doc.markups[i] || []).filter(mm => !mm.locked && !v.doc.layerOff(mm) && (!r.opts.filter || r.opts.filter(mm))).filter(mm => { const bb = A().bbox(mm); return crossing ? GP.rectsIntersect(bb, rr) : bb[0] >= rr[0] && bb[1] >= rr[1] && bb[2] <= rr[2] && bb[3] <= rr[3]; }).map(mm => mm.id);
          r.hist = r.hist || []; r.hist.push(new Set(v.selection)); r.boxMode = null;
          if (removing) { hits.forEach(id => v.selection.delete(id)); v.select([...v.selection]); }
          else v.select([...new Set([...v.selection, ...hits])]);
          this.say(tr('{n} selected').replace('{n}', v.selection.size));
          tools.redraw(i);
        });
      } else if (r.kind === 'window') {
        const d = { page: i, box: [raw[0], raw[1], raw[0], raw[1]] };
        this.box = d;
        tools._track(ev => { const q = tools._pgPoint(ev, i); d.box[2] = q[0]; d.box[3] = q[1]; tools.redraw(i); }, () => {
          this.box = null; tools.redraw(i);
          this.cmd.page = i;
          this.req = null; r.resolve({ box: GP.normRect(d.box), page: i });
        });
      }
    }
    snapPt(e, i, raw) {
      const r = this.req, tools = this.view.tools, base = r && r.opts && r.opts.base;
      let p = r && r.opts.nosnap ? raw : tools.snap(raw, i, e, base || undefined);
      if (r && r.opts.nosnap) return p;
      if (base && r.opts.ortho !== false) p = tools.constrain(base, p, e);           // Ortho, or polar and tracking guides
      else if (!e.shiftKey && !e.altKey) p = tools.track(p, i, null);                 // tracking guides from acquired points
      return p;
    }
    move(e, pg, raw) {
      const r = this.req; if (!r) return;
      const i = pg.i, tools = this.view.tools;
      if (r.kind === 'point') {
        const was = tools.snapMark, wasG = tools.guides;
        const p = this.snapPt(e, i, raw);
        this.cursor = p;
        this.placeDyn(e.clientX, e.clientY);
        if (wasG || tools.guides) tools.redraw(i);
        if (r.opts.preview && (this.cmd.page === i || this.cmd.page == null)) { try { this.setPreview(i, r.opts.preview(p)); } catch (err) { console.warn(err); } }
        else if (r.opts.base && this.cmd.page === i) this.setPreview(i, { lines: [[r.opts.base, p]] });
        if (was || tools.snapMark) { if (was && was.page !== i) tools.redraw(was.page); tools.redraw(i); }
      } else {
        this.cursor = raw; this.placeDyn(e.clientX, e.clientY);
        if (r.win && r.win.page === i && this.box) { this.box.box[2] = raw[0]; this.box.box[3] = raw[1]; tools.redraw(i); }
        if (r.kind === 'select' && r.fence && r.fence.length && this.cmd.page === i) this.setPreview(i, { paths: [r.fence.concat([raw])] });
      }
    }
    setPreview(i, pv) { this.preview = pv ? Object.assign({ page: i }, pv) : null; this.view.tools.redraw(i); }
    clearPreview() { const p = this.preview; this.preview = null; if (p && this.view) this.view.tools.redraw(p.page); }
    /** What's drawn over the page while a command runs. */
    overlay(i, z, scale) {
      let s = '';
      const pv = this.preview;
      if (pv && pv.page === i) {
        for (const m of pv.models || []) s += `<g opacity="0.75" pointer-events="none">${A().svg(m, { scale })}</g>`;
        for (const [a, b] of pv.lines || []) s += `<line x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}" stroke="#1a73e8" stroke-width="${1 / z}" stroke-dasharray="${5 / z} ${3 / z}" pointer-events="none"/>`;
        for (const g of pv.hl || []) s += `<line x1="${g[0]}" y1="${g[1]}" x2="${g[2]}" y2="${g[3]}" stroke="#e8710a" stroke-width="${3 / z}" stroke-opacity="0.6" pointer-events="none"/>`;
        for (const P of pv.paths || []) s += `<polyline points="${P.map(q => q[0] + ',' + q[1]).join(' ')}" fill="none" stroke="#d93025" stroke-width="${2.5 / z}" stroke-opacity="0.7" pointer-events="none"/>`;
      }
      if (this.box && this.box.page === i) {
        const b = this.box.box, r = GP.normRect(b), crossing = b[2] < b[0], c = crossing ? '#2e9d4b' : '#1a73e8';
        s += `<rect x="${r[0]}" y="${r[1]}" width="${r[2] - r[0]}" height="${r[3] - r[1]}" fill="${c}" fill-opacity="0.1" stroke="${c}" stroke-width="${1 / z}" ${crossing ? `stroke-dasharray="${4 / z} ${3 / z}"` : ''} pointer-events="none"/>`;
      }
      return s;
    }

    // ---- helpers for commands ----
    doc() { return this.view.doc; }
    edit(label, fn) {
      const doc = this.doc();
      doc.pushUndo(label);
      const out = fn() || {};
      const pages = new Set([this.cmd.page]);
      (out.pages || []).forEach(p => pages.add(p));
      pages.forEach(p => doc.changed('markups', p));
      return out;
    }
    add(m) { this.doc().onCurrentLayer(m); this.doc().markups[m.page].push(m); return m; }
    remove(ids) { const set = new Set(ids), d = this.doc(); d.markups = d.markups.map(l => l.filter(m => !set.has(m.id))); }
    make(kind, pts, extra = {}) {
      const m = A().create(kind, this.cmd.page, Object.assign({ pts: pts ? pts.map(p => p.slice()) : null }, extra));
      return m;
    }
    /** The lines objects can be cut or stopped by: every other markup, and the drawing's own lines. */
    edges(exclude, near) {
      const v = this.view, i = this.cmd.page, out = [];
      for (const m of v.doc.markups[i] || []) { if ((exclude && exclude.has(m.id)) || v.doc.layerOff(m)) continue; const P = pathOf(m); if (P) out.push(...segsOf(P)); }
      if (near) { const c = [(near[0] + near[2]) / 2, (near[1] + near[3]) / 2], r = Math.hypot(near[2] - near[0], near[3] - near[1]) / 2 + 2; out.push(...v.tools.segsNear(i, c, r)); }
      return out;
    }
    help() {
      const rows = Cad.COMMANDS.filter(c => c[2]).map(c => `<tr><td><b>${GP.esc(c[2].split(' ')[0])}</b>${c[2].split(' ').length > 1 ? ' <small>' + GP.esc(c[2].split(' ').slice(1).join(', ')) + '</small>' : ''}</td><td>${GP.esc(c[1])}</td><td class="hint">${GP.esc(c[4] || '')}</td></tr>`).join('');
      GP.dialogs.html(tr('Commands'), `<p class="hint">${tr('Type a command and press Enter (or click its button). Then click points on the page or type values: a length (10\', 10\'6", 6 1/2), x,y, @dx,dy or @distance<angle. Enter, Space or right-click finishes; Esc cancels; Enter on an empty line repeats the last command.')}</p><table class="cad-help">${rows}</table>`, { wide: true });
    }
  }
  Cad.CANCEL = CANCEL;
  Cad.parseLen = parseLen; Cad.pathOf = pathOf; Cad.spline = spline; Cad.offsetPts = offsetPts;
  Object.assign(Cad, { segsOf, cum, at, sub, project, crossings, fromPath, fmtLen });

  // ---- the commands: [id, label, aliases, repeatable, tip] ----------------------------------------
  Cad.COMMANDS = [
    ['line', tr('Line'), 'L LINE', true, tr('Lines from point to point; C closes, U undoes the last one')],
    ['pline', tr('Polyline'), 'PL PLINE', true, tr('One connected line through the points; C closes it')],
    ['rect', tr('Rectangle'), 'REC RECTANG', true, tr('Two opposite corners, or a corner and @width,height')],
    ['circle', tr('Circle'), 'C CIRCLE', true, tr('Center, then radius (a point or a length); D for diameter')],
    ['arc', tr('Arc'), 'A ARC', true, tr('Start point, a point on the arc, end point')],
    ['ellipse', tr('Ellipse'), 'EL ELLIPSE', true, tr('Center, then a corner of the box around it')],
    ['polygon', tr('Regular polygon'), 'POL POLYGON', true, tr('Number of sides, center, then a corner')],
    ['spline', tr('Spline'), 'SPL SPLINE', true, tr('A smooth curve through the points')],
    ['hatch', tr('Hatch (fill an area)'), 'H HATCH BH', true, tr('Click inside an enclosed area to fill it')],
    ['move', tr('Move'), 'M MOVE', true, tr('Base point, then where it goes')],
    ['copy', tr('Copy'), 'CO CP COPY', true, tr('Base point, then each place a copy goes')],
    ['rotate', tr('Rotate'), 'RO ROTATE', true, tr('Base point, then the angle (click or type degrees); C keeps the original')],
    ['scale', tr('Scale'), 'SC SCALE', true, tr('Base point, then the factor; R scales a known length to a new length')],
    ['mirror', tr('Mirror'), 'MI MIRROR', true, tr('Two points on the mirror line; keep or erase the originals')],
    ['offset', tr('Offset'), 'O OFFSET', true, tr('Distance, the object, then the side')],
    ['trim', tr('Trim'), 'TR TRIM', true, tr('Click the parts to cut away at the lines they cross')],
    ['extend', tr('Extend'), 'EX EXTEND', true, tr('Click near the end of a line to extend it to the next line')],
    ['fillet', tr('Fillet'), 'F FILLET', true, tr('Two lines meet at a corner, or are joined by an arc (R sets the radius)')],
    ['chamfer', tr('Chamfer'), 'CHA CHAMFER', true, tr('Two lines joined by a bevel (D sets the distances)')],
    ['explode', tr('Explode'), 'X EXPLODE', true, tr('Polylines, polygons and rectangles into single lines')],
    ['join', tr('Join'), 'J JOIN', true, tr('Lines and polylines that touch, into one polyline')],
    ['array', tr('Array'), 'AR ARRAY', true, tr('Copies in rows and columns, or around a center')],
    ['stretch', tr('Stretch'), 'S STRETCH', true, tr('Drag a box over the points to move, then base point and new point')],
    ['break', tr('Break'), 'BR BREAK', true, tr('Click the object at the first point, then the second point; the part between is removed')],
    ['erase', tr('Erase'), 'E ERASE DEL', true, tr('Delete the objects')],
    ['matchprop', tr('Match properties'), 'MA MATCHPROP', true, tr('Click the object to copy the look from, then the objects to give it to')],
    ['dist', tr('Distance'), 'DI DIST', true, tr('Two points: the distance, angle and X/Y between them')],
    ['idpoint', tr('Point coordinates'), 'ID', false, tr('Click a point to see its coordinates')],
    ['dim', tr('Dimension'), 'DIM', true, tr('A dimension (a length measurement) between two points')],
    ['area', tr('Area'), 'AA AREA', true, tr('Area and perimeter by clicking the corners (Enter to finish)')],
    ['room', tr('Room area (one click)'), 'ROOM RA', true, tr('Click inside a room: its area, perimeter and linear feet')],
    ['undo', tr('Undo'), 'U UNDO', false, ''],
    ['redo', tr('Redo'), 'REDO', false, ''],
    ['zoomext', tr('Zoom to the whole sheet'), 'Z ZE ZOOM', false, ''],
  ];

  Cad.ICONS = { line: 'c_line', pline: 'polyline', rect: 'c_rect', circle: 'circle', arc: 'arc', ellipse: 'ellipse', polygon: 'c_ngon', spline: 'c_spline', hatch: 'c_hatch',
    move: 'cm_move', copy: 'cm_copy', rotate: 'cm_rotate', scale: 'cm_scale', mirror: 'cm_mirror', offset: 'cm_offset', trim: 'cm_trim', extend: 'cm_extend', fillet: 'cm_fillet', chamfer: 'cm_chamfer',
    explode: 'cm_explode', join: 'cm_join', array: 'cm_array', stretch: 'cm_stretch', break: 'cm_break', erase: 'cm_erase', matchprop: 'cm_match', dist: 'm_length', idpoint: 'c_point', dim: 'm_length', area: 'm_area', room: 'm_room',
    undo: 'undo', redo: 'redo', zoomext: 'fitp' };
  Cad.DRAW = ['line', 'pline', 'rect', 'circle', 'arc', 'ellipse', 'polygon', 'spline', 'hatch'];
  Cad.MODIFY = ['move', 'copy', 'rotate', 'scale', 'mirror', 'offset', 'trim', 'extend', 'fillet', 'chamfer', 'explode', 'join', 'array', 'stretch', 'break', 'erase', 'matchprop'];
  Cad.INQUIRY = ['dist', 'idpoint', 'dim', 'area', 'room'];
  // each command runs with `this` = the Cad engine and its {page} record
  const R = Cad.RUN = {};
  const sty = (kind) => A().style(kind);

  R.line = async function (c) {
    const first = await this.mustPoint(tr('Specify first point'));
    let a = first.p; const made = [], start = a;
    for (;;) {
      const r = await this.point(tr('Specify next point'), { base: a, options: made.length >= 2 ? [['C', tr('Close')], ['U', tr('Undo')]] : [['U', tr('Undo')]], preview: p => ({ models: [this.make('line', [a, p])] }) });
      if (!r) break;
      if (r.opt === 'U') { const m = made.pop(); if (m) { this.doc().undo(); a = m.pts[0]; } continue; }
      const b = r.opt === 'C' ? start : r.p;
      const m = this.make('line', [a, b]);
      this.doc().addMarkup(m, tr('Line'));
      made.push(m);
      if (r.opt === 'C') break;
      a = b;
    }
    void c;
  };
  R.pline = async function () {
    const pts = [(await this.mustPoint(tr('Specify start point'))).p];
    let closed = false;
    for (;;) {
      const base = pts[pts.length - 1];
      const r = await this.point(tr('Specify next point'), { base, options: pts.length >= 3 ? [['C', tr('Close')], ['U', tr('Undo')]] : [['U', tr('Undo')]], preview: p => ({ models: [this.make('polyline', pts.concat([p]))] }) });
      if (!r) break;
      if (r.opt === 'U') { if (pts.length > 1) pts.pop(); continue; }
      if (r.opt === 'C') { closed = true; break; }
      pts.push(r.p);
    }
    if (pts.length < 2) return;
    const m = this.make(closed ? 'polygon' : 'polyline', pts);
    if (closed) Object.assign(m.props, { stroke: sty('polyline').stroke, width: sty('polyline').width });
    this.doc().addMarkup(m, tr('Polyline'));
  };
  const rectPts = (a, b) => [[a[0], a[1]], [b[0], a[1]], [b[0], b[1]], [a[0], b[1]]];
  R.rect = async function () {
    const a = (await this.mustPoint(tr('Specify first corner'))).p;
    const r = await this.mustPoint(tr('Specify other corner (or @width,height)'), { base: a, ortho: false, dyn: 'rect', preview: p => ({ models: [this.make('polygon', rectPts(a, p))] }) });
    if (!r.p || GP.dist(a, r.p) < 0.01) return;
    const m = this.make('polygon', rectPts(a, r.p)); m.props.shape = 'rect';
    this.doc().addMarkup(m, tr('Rectangle'));
  };
  R.circle = async function () {
    const c = (await this.mustPoint(tr('Specify center point'))).p;
    let dia = false;
    for (;;) {
      const r = await this.point(dia ? tr('Specify diameter') : tr('Specify radius'), { base: c, ortho: false, options: dia ? null : [['D', tr('Diameter')]], preview: p => ({ models: [this.make('circle', [c, dia ? [(c[0] + p[0]) / 2, (c[1] + p[1]) / 2] : p])] }) });
      if (!r) return;
      if (r.opt === 'D') { dia = true; continue; }
      let e = r.p;
      if (r.typed) { const d = GP.dist(c, e); e = [c[0] + d, c[1]]; }
      if (dia) e = [c[0] + (e[0] - c[0]) / 2, c[1] + (e[1] - c[1]) / 2];
      if (GP.dist(c, e) < 0.01) return;
      this.doc().addMarkup(this.make('circle', [c, e]), tr('Circle'));
      return;
    }
  };
  R.arc = async function () {
    const a = (await this.mustPoint(tr('Specify start point of arc'))).p;
    const b = (await this.mustPoint(tr('Specify second point of arc'), { base: a })).p;
    const r = await this.mustPoint(tr('Specify end point of arc'), { base: b, ortho: false, preview: p => ({ models: [this.make('arc', [a, b, p])] }) });
    if (!r.p) return;
    this.doc().addMarkup(this.make('arc', [a, b, r.p]), tr('Arc'));
  };
  R.ellipse = async function () {
    const c = (await this.mustPoint(tr('Specify center of ellipse'))).p;
    const box = p => { const dx = Math.abs(p[0] - c[0]), dy = Math.abs(p[1] - c[1]); return [c[0] - dx, c[1] - dy, c[0] + dx, c[1] + dy]; };
    const r = await this.mustPoint(tr('Specify a corner of its box (or @half width,half height)'), { base: c, ortho: false, dyn: 'rect', preview: p => ({ models: [A().create('ellipse', this.cmd.page, { rect: box(p) })] }) });
    if (!r.p) return;
    const rr = box(r.p); if (rr[2] - rr[0] < 0.01 || rr[3] - rr[1] < 0.01) return;
    this.doc().addMarkup(A().create('ellipse', this.cmd.page, { rect: rr }), tr('Ellipse'));
  };
  R.polygon = async function () {
    const n0 = GP.settings.get('cad_sides', 6);
    const r0 = await this.number(tr('Enter number of sides'), n0);
    const n = GP.clamp(Math.round(r0 && r0.num ? r0.num : n0), 3, 1024); GP.settings.set('cad_sides', n);
    const c = (await this.mustPoint(tr('Specify center of polygon'))).p;
    const ngon = p => { const r = GP.dist(c, p), a0 = Math.atan2(p[1] - c[1], p[0] - c[0]), out = []; for (let k = 0; k < n; k++) out.push([c[0] + r * Math.cos(a0 + 2 * Math.PI * k / n), c[1] + r * Math.sin(a0 + 2 * Math.PI * k / n)]); return out; };
    const r = await this.mustPoint(tr('Specify a corner (or the radius)'), { base: c, preview: p => ({ models: [this.make('polygon', ngon(p))] }) });
    if (!r.p || GP.dist(c, r.p) < 0.01) return;
    this.doc().addMarkup(this.make('polygon', ngon(r.p)), tr('Regular polygon'));
  };
  R.spline = async function () {
    const pts = [(await this.mustPoint(tr('Specify first point'))).p];
    for (;;) {
      const r = await this.point(tr('Specify next point'), { base: pts[pts.length - 1], options: [['U', tr('Undo')]], preview: p => ({ models: [this.make('polyline', spline(pts.concat([p])))] }) });
      if (!r) break;
      if (r.opt === 'U') { if (pts.length > 1) pts.pop(); continue; }
      pts.push(r.p);
    }
    if (pts.length < 2) return;
    const m = this.make('polyline', spline(pts)); m.props.fit = pts;
    this.doc().addMarkup(m, tr('Spline'));
  };
  R.hatch = async function () {
    for (;;) {
      const r = await this.point(tr('Click inside the area to fill'), { nosnap: true });
      if (!r || !r.p) return;
      const res = await GP.room.detect(this.view, this.cmd.page, r.p);
      if (!res.ok) { this.say(res.message); continue; }
      const m = this.make('polygon', res.pts);
      Object.assign(m.props, { fill: GP.settings.get('cad_hatch_color', '#7f9330'), stroke: GP.settings.get('cad_hatch_color', '#7f9330'), width: 0.5, opacity: 0.45 });
      m.subject = tr('Hatch');
      this.doc().addMarkup(m, tr('Hatch'));
    }
  };

  // ---- modify ----
  function movedCopies(sel, fn) { return sel.map(m => { const c = A().clone(m); xform(c, fn); return c; }); }
  /** Apply fn to every point of a markup (rect-based kinds keep their size, centred on the new point). */
  function xform(m, fn, rotating) {
    if (m.rect && !m.pts && !m.strokes && !m.quads && rotating) {
      // a rectangle turned by an angle that isn't a quarter turn becomes a polygon
      const r = m.rect, corners = [[r[0], r[1]], [r[2], r[1]], [r[2], r[3]], [r[0], r[3]]].map(fn);
      if (['rect'].includes(m.kind)) { Object.assign(m, { kind: 'polygon', pts: corners, rect: null }); return m; }
      const c = fn([(r[0] + r[2]) / 2, (r[1] + r[3]) / 2]), w = r[2] - r[0], h = r[3] - r[1];
      m.rect = [c[0] - w / 2, c[1] - h / 2, c[0] + w / 2, c[1] + h / 2]; return m;
    }
    if (m.kind === 'circle') { const c = fn(m.pts[0]), e = fn(m.pts[1]); m.pts = [c, e]; return m; }
    return A().mapPoints(m, fn);
  }
  Cad.xform = xform;
  Cad.movedCopies = movedCopies;
  async function basePoint(self, sel, verb) {
    self.view.tools.snapSkip = new Set(sel.map(m => m.id));
    const b = await self.mustPoint(tr('Specify base point'), { hint: verb });
    return b.p;
  }
  R.move = async function () {
    const sel = await this.objects(tr('Select objects to move'));
    const b = await basePoint(this, sel);
    const r = await this.mustPoint(tr('Specify second point'), { base: b, preview: p => ({ models: movedCopies(sel, q => [q[0] + p[0] - b[0], q[1] + p[1] - b[1]]), lines: [[b, p]] }) });
    if (!r.p) return;
    const dx = r.p[0] - b[0], dy = r.p[1] - b[1];
    this.edit(tr('Move'), () => { sel.forEach(m => xform(m, q => [q[0] + dx, q[1] + dy])); });
    this.say(tr('Moved {n} by {d}').replace('{n}', sel.length).replace('{d}', fmtLen(Math.hypot(dx, dy), this.scale())));
  };
  Cad.basePoint = (self, sel, verb) => basePoint(self, sel, verb);
  const rot = (b, a) => { const c = Math.cos(a), s = Math.sin(a); return q => [b[0] + (q[0] - b[0]) * c - (q[1] - b[1]) * s, b[1] + (q[0] - b[0]) * s + (q[1] - b[1]) * c]; };
  R.mirror = async function () {
    const sel = await this.objects(tr('Select objects to mirror'));
    const a = await basePoint(this, sel);
    const mir = (p, q) => { const dx = q[0] - p[0], dy = q[1] - p[1], L = dx * dx + dy * dy || 1; return v => { const t = ((v[0] - p[0]) * dx + (v[1] - p[1]) * dy) / L, f = [p[0] + t * dx, p[1] + t * dy]; return [2 * f[0] - v[0], 2 * f[1] - v[1]]; }; };
    const r = await this.mustPoint(tr('Specify second point of mirror line'), { base: a, preview: p => ({ models: GP.dist(a, p) > 0.01 ? movedCopies(sel, mir(a, p)) : [], lines: [[a, p]] }) });
    if (!r.p || GP.dist(a, r.p) < 0.01) return;
    const e = await this.text(tr('Erase source objects?'), { options: [['Y', tr('Yes')], ['N', tr('No')]], def: tr('No') });
    const erase = e && e.opt === 'Y';
    const fn = mir(a, r.p);
    this.edit(tr('Mirror'), () => {
      sel.forEach(m => { const t = erase ? m : A().clone(m); xform(t, fn, true); if (!erase) { t.id = GP.uid(); this.add(t); } });
    });
  };
  const lineish = m => !!pathOf(m) && m.kind !== 'ink' && m.kind !== 'm_count';
  Cad.lineish = lineish; Cad.rot = rot;
  R.explode = async function () {
    const sel = await this.objects(tr('Select objects to explode'), { filter: m => ['polyline', 'polygon', 'rect', 'm_poly', 'm_area', 'm_perimeter'].includes(m.kind) });
    let n = 0;
    this.edit(tr('Explode'), () => {
      for (const m of sel) {
        const P = pathOf(m); if (!P) continue;
        this.remove([m.id]);
        for (const g of segsOf(P)) { const l = A().create('line', m.page, { pts: [[g[0], g[1]], [g[2], g[3]]] }); Object.assign(l.props, { stroke: m.props.stroke || '#0050ff', width: m.props.width || 1, opacity: m.props.opacity == null ? 1 : m.props.opacity }); this.add(l); n++; }
      }
    });
    this.say(tr('{n} lines').replace('{n}', n));
  };
  R.join = async function () {
    const sel = await this.objects(tr('Select lines and polylines to join'), { filter: m => ['line', 'polyline', 'arrow'].includes(m.kind) });
    const pieces = sel.map(m => ({ m, pts: m.pts.map(p => p.slice()) }));
    const tol = 0.75, made = [];
    while (pieces.length) {
      const first = pieces.shift(); let chain = first.pts; const used = [first.m];
      let grew = true;
      while (grew) {
        grew = false;
        for (let k = 0; k < pieces.length; k++) {
          const q = pieces[k].pts, a = chain[0], b = chain[chain.length - 1];
          if (GP.dist(b, q[0]) < tol) chain = chain.concat(q.slice(1));
          else if (GP.dist(b, q[q.length - 1]) < tol) chain = chain.concat(q.slice(0, -1).reverse());
          else if (GP.dist(a, q[q.length - 1]) < tol) chain = q.slice(0, -1).concat(chain);
          else if (GP.dist(a, q[0]) < tol) chain = q.slice(1).reverse().concat(chain);
          else continue;
          used.push(pieces[k].m); pieces.splice(k, 1); grew = true; break;
        }
      }
      if (used.length > 1) made.push({ used, chain });
    }
    if (!made.length) return this.say(tr('Nothing to join: the ends must touch'));
    this.edit(tr('Join'), () => {
      for (const { used, chain } of made) {
        const closed = chain.length > 3 && GP.dist(chain[0], chain[chain.length - 1]) < tol;
        const pts = closed ? chain.slice(0, -1) : chain;
        const n = A().create(closed ? 'polygon' : 'polyline', used[0].page, { pts });
        Object.assign(n.props, { stroke: used[0].props.stroke, width: used[0].props.width, opacity: used[0].props.opacity == null ? 1 : used[0].props.opacity });
        this.remove(used.map(m => m.id)); this.add(n);
      }
    });
    this.say(tr('Joined into {n}').replace('{n}', made.length));
  };
  R.stretch = async function () {
    const w = await this.ask('window', tr('Drag a box over the points to stretch'), { hint: tr('Points inside the box move; objects fully inside move whole') });
    if (!w) return;
    const box = w.box, inside = q => q[0] >= box[0] && q[0] <= box[2] && q[1] >= box[1] && q[1] <= box[3];
    const list = (this.doc().markups[w.page] || []).filter(m => !m.locked && A().allPoints(m).some(inside));
    if (!list.length) return this.say(tr('No points in the box'));
    this.view.select(list.map(m => m.id));
    const b = await basePoint(this, list);
    const apply = (m, dx, dy) => {
      const all = A().allPoints(m).every(inside);
      if (all || !m.pts || m.kind === 'circle') return xform(m, q => [q[0] + dx, q[1] + dy]);
      m.pts = m.pts.map(q => inside(q) ? [q[0] + dx, q[1] + dy] : q); m.modified = new Date().toISOString(); return m;
    };
    const r = await this.mustPoint(tr('Specify second point'), { base: b, preview: p => ({ models: list.map(m => apply(A().clone(m), p[0] - b[0], p[1] - b[1])), lines: [[b, p]] }) });
    if (!r.p) return;
    this.edit(tr('Stretch'), () => list.forEach(m => apply(m, r.p[0] - b[0], r.p[1] - b[1])));
  };
  R.break = async function () {
    const pk = await this.pick(tr('Select object (where you click is the first break point)'), { filter: lineish });
    if (!pk) return;
    const m = pk.m, P = pathOf(m), C = cum(P);
    const p1 = this.view.tools.snap(pk.p, m.page, pk.e);
    const r = await this.mustPoint(tr('Specify second break point (@ = the same point)'), { base: p1 });
    let s1 = project(C, p1), s2 = project(C, r.p || p1);
    const arcLike = m.kind === 'arc' || m.kind === 'circle';
    this.edit(tr('Break'), () => {
      this.remove([m.id]);
      if (P.closed) {
        if (Math.abs(s1 - s2) < 1e-6) { this.add(fromPath(m, sub(C, s1, s1 + C.L, true), false, false)); return; }
        const keep = sub(C, s2, s1 > s2 ? s1 : s1 + C.L, true);           // from the second point round to the first
        this.add(fromPath(m, keep, false, arcLike));
        return;
      }
      if (s1 > s2) [s1, s2] = [s2, s1];
      if (s1 > 1e-4) this.add(fromPath(m, sub(C, 0, s1), false, arcLike));
      if (s2 < C.L - 1e-4) this.add(fromPath(m, sub(C, s2, C.L), false, arcLike));
    });
  };
  R.matchprop = async function () {
    const src = await this.pick(tr('Select source object'));
    if (!src) return;
    const P = src.m.props, keys = ['stroke', 'fill', 'width', 'opacity', 'dash', 'cloud', 'fontsize', 'font', 'text_color', 'head'];
    let n = 0;
    for (;;) {
      const t = await this.pick(tr('Select destination objects (Enter to finish)'));
      if (!t) break;
      if (t.m === src.m) continue;
      this.edit(tr('Match properties'), () => { for (const k of keys) if (k in P && (k in t.m.props || A().DEFAULTS[t.m.kind] && k in A().DEFAULTS[t.m.kind])) t.m.props[k] = P[k]; t.m.modified = new Date().toISOString(); });
      n++;
    }
    if (n) this.say(tr('{n} changed').replace('{n}', n));
  };
  R.dist = async function () {
    const a = (await this.mustPoint(tr('Specify first point'))).p;
    const r = await this.mustPoint(tr('Specify second point'), { base: a });
    if (!r.p) return;
    const sc = this.scale(), b = r.p, d = GP.dist(a, b), ang = Math.atan2(a[1] - b[1], b[0] - a[0]) * 180 / Math.PI;
    this.say(`${tr('Distance')} = ${fmtLen(d, sc)},  ${tr('Angle')} = ${(+((ang + 360) % 360).toFixed(2))}°,  ΔX = ${fmtLen(b[0] - a[0], sc)},  ΔY = ${fmtLen(a[1] - b[1], sc)}`);
  };
  R.idpoint = async function () {
    const r = await this.mustPoint(tr('Specify point'));
    if (!r.p) return;
    const sc = this.scale(), U = GP.measure.UNITS[sc.unit === 'ft-in' ? 'in' : sc.unit], u = this.toUnits(r.p);
    this.say(`X = ${fmtLen(u[0] * U / sc.f, sc)}   Y = ${fmtLen(u[1] * U / sc.f, sc)}`);
  };
  R.dim = async function () {
    const a = (await this.mustPoint(tr('Specify first point'))).p;
    const r = await this.mustPoint(tr('Specify second point'), { base: a, preview: p => ({ models: [this.make('m_length', [a, p])] }) });
    if (!r.p || GP.dist(a, r.p) < 0.01) return;
    const m = this.make('m_length', [a, r.p]);
    this.doc().addMarkup(m, tr('Dimension'));
    this.say(GP.measure.measureText('m_length', m.pts, this.scale(), '', m.props));
  };
  R.area = async function () {
    const pts = [(await this.mustPoint(tr('Specify first corner'))).p];
    for (;;) {
      const r = await this.point(tr('Specify next corner (Enter to finish)'), { base: pts[pts.length - 1], options: [['U', tr('Undo')]], preview: p => ({ models: [this.make(pts.length >= 2 ? 'm_area' : 'm_length', pts.concat([p]))] }) });
      if (!r) break;
      if (r.opt === 'U') { if (pts.length > 1) pts.pop(); continue; }
      pts.push(r.p);
    }
    if (pts.length < 3) return;
    const m = this.make('m_area', pts);
    this.doc().addMarkup(m, tr('Area'));
    this.say(GP.measure.measureText('m_area', pts, this.scale(), '', m.props).replace(/\n/g, '  '));
  };
  R.room = async function () {
    for (;;) {
      const r = await this.point(tr('Click inside a room (Enter to finish)'), { nosnap: true });
      if (!r || !r.p) return;
      await GP.room.measureAt(this.app, this.view, this.cmd.page, r.p);
    }
  };
  R.undo = async function () { this.view.undo(); };
  R.redo = async function () { this.view.redo(); };
  R.zoomext = async function () { this.view.fitPage(); };

  GP.Cad = Cad;
})();
