/* VisualSearch: draw a box round a symbol, find every one like it, and count them.
 *
 * Two ways of looking, chosen by how the symbol is drawn:
 *
 * On a CAD drawing (lines in the PDF) Guava matches the drawing's own geometry. The pieces of line
 * inside your box are the symbol. Its most unusual piece - the one with fewest look-alikes on the
 * sheet - is looked up by length and size in an index of every piece on the page; each candidate
 * says where the symbol would be (and turned which way), and the whole symbol is then checked
 * there both ways: every part of the symbol has to be on the drawing, and nothing extra may be
 * inside it (a third line, a "GFI" beside it, a second circle). Lines that run on past the symbol -
 * the wall it sits against, a leader - are not counted against it. Exact to a fraction of a point,
 * and it takes milliseconds a sheet.
 *
 * On a scan (a picture) it compares pictures: ink drawn at about 48 pixels across the symbol, a
 * quick 3 x 3 ink layout test to throw out most of the sheet, then the same two-way check on the
 * pixels, with a pixel of give for a line that fell a hair to one side.
 *
 * Either way the score is the worse of the two checks, so a symbol with a line missing and one with
 * a line too many both score low and are listed, unticked, as near misses. */
(function () {
  'use strict';
  const GP = window.GP, tr = GP.tr;
  const D = () => GP.dialogs;
  const V = {};

  V.NEAR = 92;                  // below this a hit is listed but not ticked (line work: true copies score 98-100)
  V.NEAR_PICTURE = 93;          // the same for a scan, where a look-alike can score higher
  V.ticked = h => h.score >= (h.need || (h.kind === 'picture' ? V.NEAR_PICTURE : V.NEAR));
  V.LIST = 0.6;                 // below this it is not listed at all (line work)
  V.LIST_PICTURE = 0.86;        // a scan has much more that is vaguely alike: list only the close ones

  // ================================================================ the drawing's own geometry
  const CELL = 10;              // points per grid cell of the segment index
  const geoCache = new Map();

  /** Every piece of line work on a page (curves flattened), with an index by place and by length.
   *  A piece is one subpath; text characters are pieces too (their box), so lettering counts. */
  /** A colour as a short key, near enough that the same colour always gives the same key. */
  function colourKey(c) {
    if (!c || !c.length) return null;
    let r, g, b;
    if (c.length === 1) r = g = b = c[0];
    else if (c.length === 3) [r, g, b] = c;
    else if (c.length === 4) { const k = c[3]; r = (1 - c[0]) * (1 - k); g = (1 - c[1]) * (1 - k); b = (1 - c[2]) * (1 - k); }
    else return null;
    const q = v => Math.round(GP.clamp(v, 0, 1) * 15).toString(16);
    return q(r) + q(g) + q(b);
  }
  V._colourKey = colourKey;
  function geometry(doc, i) {
    const key = (doc._vsid || (doc._vsid = Math.random().toString(36).slice(2))) + ':' + i + ':' + (doc._cver || 0) + ':' + (doc.mdoc && doc.mdoc.pointer);
    if (geoCache.has(key)) return geoCache.get(key);
    const mp = GP.engine, b = doc.bounds(i);
    const sx0 = [], sy0 = [], sx1 = [], sy1 = [], spc = [];
    const pieces = [];
    let cur = null;                                        // the piece being built
    let col = null;                                         // the colour of the path being read
    const begin = () => { end(); cur = { s0: sx0.length, L: 0, mx: 0, my: 0, x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity, col }; };
    const end = () => {
      if (cur && sx0.length > cur.s0 && cur.L > 0.05) {
        cur.s1 = sx0.length; cur.cx = cur.mx / cur.L; cur.cy = cur.my / cur.L;
        cur.w = cur.x1 - cur.x0; cur.h = cur.y1 - cur.y0;
        pieces.push(cur);
      } else if (cur) { sx0.length = sy0.length = sx1.length = sy1.length = spc.length = cur.s0; }
      cur = null;
    };
    const seg = (ax, ay, bx, by) => {
      const L = Math.hypot(bx - ax, by - ay);
      if (L < 1e-4) return;
      sx0.push(ax); sy0.push(ay); sx1.push(bx); sy1.push(by); spc.push(pieces.length);
      cur.L += L; cur.mx += (ax + bx) / 2 * L; cur.my += (ay + by) / 2 * L;
      if (ax < cur.x0) cur.x0 = ax; if (bx < cur.x0) cur.x0 = bx; if (ax > cur.x1) cur.x1 = ax; if (bx > cur.x1) cur.x1 = bx;
      if (ay < cur.y0) cur.y0 = ay; if (by < cur.y0) cur.y0 = by; if (ay > cur.y1) cur.y1 = ay; if (by > cur.y1) cur.y1 = by;
    };
    const grab = (path, ctm) => {
      const T = (x, y) => [x * ctm[0] + y * ctm[2] + ctm[4], x * ctm[1] + y * ctm[3] + ctm[5]];
      let p = null, start = null;
      path.walk({
        moveTo: (x, y) => { begin(); p = T(x, y); start = p; },
        lineTo: (x, y) => { if (!cur) begin(); const q = T(x, y); if (p) seg(p[0], p[1], q[0], q[1]); p = q; },
        curveTo: (x1, y1, x2, y2, x3, y3) => {
          if (!cur) begin();
          const q3 = T(x3, y3);
          if (!p) { p = q3; return; }
          const q1 = T(x1, y1), q2 = T(x2, y2);
          // the control polygon's length does not change when the symbol is turned, so every copy of
          // a curve is cut into the same number of pieces
          const poly = Math.hypot(q1[0] - p[0], q1[1] - p[1]) + Math.hypot(q2[0] - q1[0], q2[1] - q1[1]) + Math.hypot(q3[0] - q2[0], q3[1] - q2[1]);
          const n = Math.max(2, Math.min(32, Math.ceil(poly / 1.2)));
          let lx = p[0], ly = p[1];
          for (let k = 1; k <= n; k++) {
            const t = k / n, u = 1 - t, a = u * u * u, bb = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t;
            const x = a * p[0] + bb * q1[0] + c * q2[0] + d * q3[0], y = a * p[1] + bb * q1[1] + c * q2[1] + d * q3[1];
            seg(lx, ly, x, y); lx = x; ly = y;
          }
          p = q3;
        },
        closePath: () => { if (p && start && cur) seg(p[0], p[1], start[0], start[1]); p = start; },
      });
      end();
    };
    try {
      const dev = new mp.Device({
        fillPath: (path, eo, ctm, cs, c) => { col = colourKey(c); grab(path, ctm); col = null; },
        strokePath: (path, st, ctm, cs, c) => { col = colourKey(c); grab(path, ctm); col = null; },
      });
      doc.page(i).runPageContents(dev, mp.Matrix.identity);
      dev.close();
    } catch (e) { console.warn('VisualSearch geometry', e); }
    // lettering: each character is a small box piece carrying its letter
    try {
      doc.stext(i).walk({
        onChar(c, origin, font, size, q) {
          if (!c || !c.trim()) return;
          begin();
          seg(q[0], q[1], q[2], q[3]); seg(q[2], q[3], q[6], q[7]); seg(q[6], q[7], q[4], q[5]); seg(q[4], q[5], q[0], q[1]);
          const pc = cur; end();
          if (pieces[pieces.length - 1] === pc) pc.ch = c;
        },
      });
    } catch (e) { }
    const n = sx0.length;
    const g = { b, n, x0: Float64Array.from(sx0), y0: Float64Array.from(sy0), x1: Float64Array.from(sx1), y1: Float64Array.from(sy1), pc: Int32Array.from(spc), pieces };
    // index by place: each segment in every cell its box touches
    g.gx = Math.floor(b[0] / CELL); g.gy = Math.floor(b[1] / CELL);
    g.cols = Math.ceil(b[2] / CELL) - g.gx + 1; g.rows = Math.ceil(b[3] / CELL) - g.gy + 1;
    const cells = new Array(g.cols * g.rows);
    for (let s = 0; s < n; s++) {
      const ax = Math.floor(Math.min(g.x0[s], g.x1[s]) / CELL) - g.gx, bx = Math.floor(Math.max(g.x0[s], g.x1[s]) / CELL) - g.gx;
      const ay = Math.floor(Math.min(g.y0[s], g.y1[s]) / CELL) - g.gy, by = Math.floor(Math.max(g.y0[s], g.y1[s]) / CELL) - g.gy;
      for (let cy = Math.max(0, ay); cy <= Math.min(g.rows - 1, by); cy++) for (let cx = Math.max(0, ax); cx <= Math.min(g.cols - 1, bx); cx++) {
        const k = cy * g.cols + cx; (cells[k] || (cells[k] = [])).push(s);
      }
    }
    g.cells = cells;
    // each piece's spread about its centre (radius of gyration R) and which way it lies (theta, with
    // how strongly it has a direction: aniso 0 for a circle, 1 for a straight line). These do not change
    // when the piece is turned or mirrored, and R grows with the piece, so they find turned, mirrored
    // and resized copies.
    for (const pc of pieces) {
      let ixx = 0, iyy = 0, ixy = 0;
      for (let s = pc.s0; s < pc.s1; s++) {
        const ax = g.x0[s] - pc.cx, ay = g.y0[s] - pc.cy, bx = g.x1[s] - pc.cx, by = g.y1[s] - pc.cy, L = Math.hypot(bx - ax, by - ay);
        ixx += L * (ax * ax + ax * bx + bx * bx) / 3; iyy += L * (ay * ay + ay * by + by * by) / 3; ixy += L * (2 * ax * ay + ax * by + bx * ay + 2 * bx * by) / 6;
      }
      ixx /= pc.L; iyy /= pc.L; ixy /= pc.L;
      pc.R = Math.sqrt(ixx + iyy);
      const tr2 = ixx + iyy, det = Math.sqrt((ixx - iyy) * (ixx - iyy) + 4 * ixy * ixy);
      pc.aniso = tr2 > 1e-9 ? det / tr2 : 0;
      pc.theta = 0.5 * Math.atan2(2 * ixy, ixx - iyy);
      pc.q = pc.R > 1e-6 ? pc.L / pc.R : 0;
    }
    // index by length, in 4% steps; and by shape alone (length over spread, and directedness) for
    // copies drawn bigger or smaller
    g.byL = new Map(); g.byQ = new Map();
    pieces.forEach((pc, k) => {
      const key = Math.round(Math.log(pc.L) / 0.04); (g.byL.get(key) || g.byL.set(key, []).get(key)).push(k);
      if (pc.q > 0) { const kq = Math.round(Math.log(pc.q) / 0.03) * 16 + Math.round(pc.aniso * 10); (g.byQ.get(kq) || g.byQ.set(kq, []).get(kq)).push(k); }
    });
    g.stamp = new Uint32Array(n); g.tick = 0;
    if (geoCache.size > 8) geoCache.delete(geoCache.keys().next().value);
    geoCache.set(key, g);
    return g;
  }
  V._geometry = geometry;

  const segDist = (px, py, ax, ay, bx, by) => {
    const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy;
    let t = L2 ? ((px - ax) * dx + (py - ay) * dy) / L2 : 0;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const qx = ax + t * dx - px, qy = ay + t * dy - py;
    return Math.sqrt(qx * qx + qy * qy);
  };
  /** Is there line work within tol of (x, y)? */
  function near(g, x, y, tol, cols) {
    const c0 = Math.floor((x - tol) / CELL) - g.gx, c1 = Math.floor((x + tol) / CELL) - g.gx;
    const r0 = Math.floor((y - tol) / CELL) - g.gy, r1 = Math.floor((y + tol) / CELL) - g.gy;
    for (let r = Math.max(0, r0); r <= Math.min(g.rows - 1, r1); r++) for (let c = Math.max(0, c0); c <= Math.min(g.cols - 1, c1); c++) {
      const list = g.cells[r * g.cols + c]; if (!list) continue;
      for (let k = 0; k < list.length; k++) {
        const s = list[k];
        if (cols) { const pc = g.pieces[g.pc[s]]; if (!pc.ch && !cols.has(pc.col)) continue; }      // lettering carries no colour here
        if (segDist(x, y, g.x0[s], g.y0[s], g.x1[s], g.y1[s]) <= tol) return true;
      }
    }
    return false;
  }
  // ---------------------------------------------------------------- placing the symbol
  // A placement is the symbol turned by theta, mirrored or not, and resized by s, with its anchor's
  // centre at (cx, cy): page point = (cx, cy) + s * Rot(theta) * Mirror * (template point).
  function place(cx, cy, s, theta, mirror) {
    const co = Math.cos(theta) * s, si = Math.sin(theta) * s, m = mirror ? -1 : 1;
    return { a: co * m, b: -si, c: si * m, d: co, cx, cy, s, theta, mirror };
  }
  const apply = (P, x, y) => [P.cx + P.a * x + P.b * y, P.cy + P.c * x + P.d * y];
  const TAU = Math.PI * 2;
  const normAngle = t => { t %= TAU; if (t < 0) t += TAU; return t; };
  const angleOff = (t, step) => { const r = normAngle(t) % step; return Math.min(r, step - r); };

  /** The symbol inside a box, as line work. Null when there is no line work in it (a scan). */
  function vectorTemplate(doc, i, rect) {
    const g = geometry(doc, i);
    if (!g.pieces.length) return null;
    const pad = 1;
    const inside = [];
    g.pieces.forEach((p, k) => { if (p.x0 >= rect[0] - pad && p.y0 >= rect[1] - pad && p.x1 <= rect[2] + pad && p.y1 <= rect[3] + pad) inside.push(k); });
    const lines = inside.filter(k => !g.pieces[k].ch);
    if (!lines.length) return null;                        // only lettering, or nothing: use the picture
    let bx0 = Infinity, by0 = Infinity, bx1 = -Infinity, by1 = -Infinity;
    for (const k of inside) { const p = g.pieces[k]; bx0 = Math.min(bx0, p.x0); by0 = Math.min(by0, p.y0); bx1 = Math.max(bx1, p.x1); by1 = Math.max(by1, p.y1); }
    const size = Math.max(bx1 - bx0, by1 - by0);
    if (size < 3) throw new Error(tr('Draw the box round the symbol, not a point'));
    const T = { kind: 'vector', doc, page: i, rect: [bx0, by0, bx1, by1], size, tolP: 0.25 + 0.015 * size, tolD: 0.4 + 0.025 * size };
    T.lines = lines.map(k => g.pieces[k]);
    T.colours = new Set(T.lines.map(p => p.col));
    T.chars = inside.filter(k => g.pieces[k].ch).map(k => g.pieces[k]);
    T.text = T.chars.map(p => p.ch).sort().join('');
    T.hasText = T.chars.length > 0;
    T.sp = GP.clamp(size / 70, 0.12, 2);
    // the symbol's own segments, with and without its lettering, relative to the anchor's centre
    // (worked out per search, because which piece is the best anchor depends on what is asked)
    T.g = g;
    return T;
  }
  /** Get the template ready for one kind of search: choose the anchor, and a second piece to tell
   *  which way the symbol is turned when the anchor itself has no direction (a circle). */
  function prepare(T, o) {
    const key = [o.angles, !!o.mirror, !!o.scale, !!o.ignoreText, !!o.sameColour].join();
    if (T._prep && T._prep.key === key) return T._prep;
    const g = T.g;
    // the anchor: the piece with fewest look-alikes on its sheet (ties: the longest)
    let A = null, An = Infinity;
    for (const p of T.lines) {
      const n = pieceMatches(g, p, T, o).length;
      if (n < An || (n === An && p.L > A.L)) { A = p; An = n; }
    }
    const pieces = T.lines.concat(o.ignoreText ? [] : T.chars);
    const segs = [];
    for (const p of pieces) for (let s = p.s0; s < p.s1; s++) segs.push([g.x0[s] - A.cx, g.y0[s] - A.cy, g.x1[s] - A.cx, g.y1[s] - A.cy]);
    const box = [T.rect[0] - A.cx, T.rect[1] - A.cy, T.rect[2] - A.cx, T.rect[3] - A.cy];
    // a second piece, as far from the anchor as possible, to fix the turn when the anchor cannot
    // (several, furthest first, so a copy with one of them missing is still placed and then shown as
    // a near miss rather than not found at all)
    const Bs = A.aniso < 0.15 ? T.lines.filter(p => p !== A && Math.hypot(p.cx - A.cx, p.cy - A.cy) > 0.12 * T.size)
      .sort((p, q) => Math.hypot(q.cx - A.cx, q.cy - A.cy) - Math.hypot(p.cx - A.cx, p.cy - A.cy)).slice(0, 3) : [];
    T._prep = { key, cols: o.sameColour ? T.colours : null, A, Bs: Bs.map(B => ({ B, v: [B.cx - A.cx, B.cy - A.cy] })), segs, pts: sample(segs, T.sp), box, text: o.ignoreText ? null : T.text };
    return T._prep;
  }
  function sample(segs, sp) {
    const out = [];
    for (const [x0, y0, x1, y1] of segs) {
      const L = Math.hypot(x1 - x0, y1 - y0), n = Math.max(1, Math.round(L / sp));
      for (let k = 0; k < n; k++) { const t = (k + 0.5) / n; out.push([x0 + (x1 - x0) * t, y0 + (y1 - y0) * t]); }
    }
    return out;
  }
  const SCALE_MIN = 0.4, SCALE_MAX = 2.5;
  /** Pieces on the page that could be piece p of the symbol: the same length and spread (or, for any
   *  size, the same shape at some size), and the same letter for lettering. [{k, s}] */
  function pieceMatches(g, p, T, o) {
    const out = [];
    if (!o.scale) {
      const key = Math.round(Math.log(p.L) / 0.04), tolL = 0.3 + 0.03 * p.L;
      for (let d = -1; d <= 1; d++) {
        const list = g.byL.get(key + d); if (!list) continue;
        for (const k of list) {
          const c = g.pieces[k];
          if (Math.abs(c.L - p.L) > tolL || Math.abs(c.R - p.R) > T.tolD * 0.5 + 0.02 * p.R || Math.abs(c.aniso - p.aniso) > 0.12) continue;
          if (!!c.ch !== !!p.ch || (p.ch && c.ch !== p.ch)) continue;
          if (o.sameColour && !p.ch && c.col !== p.col) continue;
          // upright only: the piece must lie the same way, so it is quicker
          if (o.angles === 'upright' && (Math.abs(c.w - p.w) > T.tolD || Math.abs(c.h - p.h) > T.tolD)) continue;
          if (o.angles === 'quarter' && !((Math.abs(c.w - p.w) <= T.tolD && Math.abs(c.h - p.h) <= T.tolD) || (Math.abs(c.w - p.h) <= T.tolD && Math.abs(c.h - p.w) <= T.tolD))) continue;
          out.push({ k, s: 1 });
        }
      }
    } else {
      if (!(p.q > 0)) return out;
      const kq = Math.round(Math.log(p.q) / 0.03), ka = Math.round(p.aniso * 10);
      for (let d = -1; d <= 1; d++) for (let e = -1; e <= 1; e++) {
        const list = g.byQ.get((kq + d) * 16 + ka + e); if (!list) continue;
        for (const k of list) {
          const c = g.pieces[k], s = c.L / p.L;
          if (s < SCALE_MIN || s > SCALE_MAX || Math.abs(c.q - p.q) > 0.04 * p.q + 0.05 || Math.abs(c.aniso - p.aniso) > 0.12) continue;
          if (!!c.ch !== !!p.ch || (p.ch && c.ch !== p.ch)) continue;
          if (o.sameColour && !p.ch && c.col !== p.col) continue;
          out.push({ k, s });
        }
      }
    }
    return out;
  }
  /** Ways the symbol could sit with its anchor on page piece c: [{theta, mirror}] */
  function turnsFor(g, T, P, c, s, o) {
    const A = P.A, out = [];
    const mirrors = o.mirror ? [false, true] : [false];
    const allowed = th => o.angles === 'any' || (o.angles === 'quarter' ? angleOff(th, Math.PI / 2) < 0.06 : angleOff(th, TAU) < 0.06);
    const snap = th => o.angles === 'any' ? th : (o.angles === 'quarter' ? Math.round(th / (Math.PI / 2)) * (Math.PI / 2) : 0);
    for (const mirror of mirrors) {
      if (A.aniso >= 0.15) {
        // the anchor has a direction: the turn is the difference of directions (or half a turn more)
        const tA = mirror ? Math.PI - A.theta : A.theta;
        for (const extra of [0, Math.PI]) { const th = c.theta - tA + extra; if (allowed(th)) out.push({ theta: snap(th), mirror }); }
      } else if (o.angles !== 'any') {
        // a round anchor and only set turns asked for: try each
        for (const th of o.angles === 'quarter' ? [0, Math.PI / 2, Math.PI, Math.PI * 1.5] : [0]) out.push({ theta: th, mirror });
      } else if (P.Bs.length) {
        // a round anchor, any angle: find a second piece where it should be, and take the turn from the two
        const tol = T.tolD * Math.max(1, s), seen = new Set();
        for (const { B, v } of P.Bs) {
          const r = Math.hypot(v[0], v[1]) * s;
          const want = new Set(pieceMatches(g, B, T, Object.assign({}, o, { angles: 'any' })).filter(m => Math.abs(m.s - s) < 0.06 * s + 0.02).map(m => m.k));
          const r0 = Math.max(0, Math.floor((c.cy - r - tol) / CELL) - g.gy), r1 = Math.min(g.rows - 1, Math.floor((c.cy + r + tol) / CELL) - g.gy);
          const c0 = Math.max(0, Math.floor((c.cx - r - tol) / CELL) - g.gx), c1 = Math.min(g.cols - 1, Math.floor((c.cx + r + tol) / CELL) - g.gx);
          const vB = mirror ? [-v[0], v[1]] : v, a0 = Math.atan2(vB[1], vB[0]);
          const visited = new Set();
          for (let rr = r0; rr <= r1; rr++) for (let cc = c0; cc <= c1; cc++) {
            const list = g.cells[rr * g.cols + cc]; if (!list) continue;
            for (const sg of list) {
              const k = g.pc[sg]; if (visited.has(k) || !want.has(k)) continue; visited.add(k);
              const q = g.pieces[k], d = Math.hypot(q.cx - c.cx, q.cy - c.cy);
              if (Math.abs(d - r) > tol) continue;
              const th = Math.atan2(q.cy - c.cy, q.cx - c.cx) - a0, key = Math.round(normAngle(th) * 50) + (mirror ? 1000 : 0);
              if (!seen.has(key)) { seen.add(key); out.push({ theta: th, mirror }); }
            }
          }
        }
      } else {
        // one round piece and nothing else to go by: it looks the same every way round
        out.push({ theta: 0, mirror: false });
        break;
      }
    }
    return out;
  }
  /** Score the symbol at placement P. 0..1. */
  function verify(g, T, Pr, P, thr) {
    const tol = T.tolP * Math.max(0.6, P.s), pts = Pr.pts, N = pts.length;
    // 1. every part of the symbol is on the drawing
    let miss = 0;
    const allow = Math.floor((1 - thr) * N);
    for (let k = 0; k < N; k++) {
      const [x, y] = apply(P, pts[k][0], pts[k][1]);
      if (!near(g, x, y, tol, Pr.cols) && ++miss > allow) return 0;
    }
    const cov1 = 1 - miss / N;
    // 2. nothing extra inside it: line work whose piece lies within the symbol's box (lines that run
    //    on past it, such as the wall it sits against, are not the symbol's business)
    const B = Pr.box, corners = [apply(P, B[0], B[1]), apply(P, B[2], B[1]), apply(P, B[2], B[3]), apply(P, B[0], B[3])];
    const X0 = Math.min(...corners.map(q => q[0])) - tol, X1 = Math.max(...corners.map(q => q[0])) + tol;
    const Y0 = Math.min(...corners.map(q => q[1])) - tol, Y1 = Math.max(...corners.map(q => q[1])) + tol;
    // a piece reaching well past the symbol (more than a third of its size) is a wall, a leader or hatching
    // passing by; anything closer to the symbol is judged by the part of it inside the symbol's box
    const m = 0.35 * T.size * P.s;
    const S = Pr.segs.map(sg => { const a = apply(P, sg[0], sg[1]), b = apply(P, sg[2], sg[3]); return [a[0], a[1], b[0], b[1]]; });
    g.tick++;
    let tot = 0, good = 0;
    const seenPiece = new Set(), text = [];
    for (let r0 = Math.max(0, Math.floor(Y0 / CELL) - g.gy); r0 <= Math.min(g.rows - 1, Math.floor(Y1 / CELL) - g.gy); r0++) {
      for (let c0 = Math.max(0, Math.floor(X0 / CELL) - g.gx); c0 <= Math.min(g.cols - 1, Math.floor(X1 / CELL) - g.gx); c0++) {
        const list = g.cells[r0 * g.cols + c0]; if (!list) continue;
        for (const s of list) {
          if (g.stamp[s] === g.tick) continue;
          g.stamp[s] = g.tick;
          const pc = g.pieces[g.pc[s]];
          if (pc.x0 < X0 - m || pc.x1 > X1 + m || pc.y0 < Y0 - m || pc.y1 > Y1 + m) continue;
          if (pc.ch) { if (Pr.text === null) continue; if (!seenPiece.has(pc)) { seenPiece.add(pc); text.push(pc.ch); } }
          const L = Math.hypot(g.x1[s] - g.x0[s], g.y1[s] - g.y0[s]), n = Math.max(1, Math.round(L / (T.sp * P.s)));
          for (let k = 0; k < n; k++) {
            const t = (k + 0.5) / n, x = g.x0[s] + (g.x1[s] - g.x0[s]) * t, y = g.y0[s] + (g.y1[s] - g.y0[s]) * t;
            if (x < X0 || x > X1 || y < Y0 || y > Y1) continue;
            tot++;
            for (let j = 0; j < S.length; j++) if (segDist(x, y, S[j][0], S[j][1], S[j][2], S[j][3]) <= tol) { good++; break; }
          }
        }
      }
    }
    const cov2 = tot ? good / tot : 1;
    let score = Math.min(cov1, cov2);
    if (Pr.text !== null && text.sort().join('') !== Pr.text) score *= 0.8;     // different lettering: a different tag
    // the whole symbol is there but something is drawn over it or beside it: show it as a near miss
    // rather than leave it out, so a person can decide
    if (cov1 >= 0.97) score = Math.max(score, V.LIST);
    P.box = [X0 + tol, Y0 + tol, X1 - tol, Y1 - tol];
    return score;
  }
  /** Options: angles 'upright' | 'quarter' | 'any', mirror, scale (any size), ignoreText. The old
   *  rotate: true means quarter turns. */
  function opts(o) {
    return Object.assign({}, o, { angles: o.angles || (o.rotate ? 'quarter' : 'upright') });
  }
  function findVector(doc, i, T, o0) {
    const o = opts(o0), g = geometry(doc, i);
    const thr = o.threshold == null ? V.LIST : o.threshold;
    const Pr = prepare(T, o);
    const found = [];
    for (const { k, s } of pieceMatches(g, Pr.A, T, o)) {
      const c = g.pieces[k];
      for (const { theta, mirror } of turnsFor(g, T, Pr, c, s, o)) {
        let best = null, bestS = -1;
        // a turn read off a short piece can be a degree or so out: try either side when any angle is allowed
        for (const dt of o.angles === 'any' ? [0, -0.02, 0.02] : [0]) {
          const P = place(c.cx, c.cy, s, theta + dt, mirror);
          const sc = verify(g, T, Pr, P, thr);
          if (sc > bestS) { bestS = sc; best = P; }
          if (sc >= 0.995) break;
        }
        if (bestS >= thr) found.push({ page: i, score: bestS, turn: Math.round(normAngle(best.theta) * 180 / Math.PI) % 360, mirror, scale: Math.round(s * 100) / 100, rect: best.box });
      }
    }
    return nms(found, T.size);
  }
  function nms(found, size) {
    // best first; on a tie the plainest reading wins: not mirrored, least turned, nearest full size
    const plain = f => (f.mirror ? 1 : 0) + Math.min(f.turn || 0, 360 - (f.turn || 0)) / 360 + Math.abs(Math.log(f.scale || 1));
    found.sort((a, b) => b.score - a.score || plain(a) - plain(b));
    const keep = [];
    for (const f of found) {
      const fx = (f.rect[0] + f.rect[2]) / 2, fy = (f.rect[1] + f.rect[3]) / 2, r = size * 0.5 * (f.scale || 1);
      if (keep.some(k => Math.hypot((k.rect[0] + k.rect[2]) / 2 - fx, (k.rect[1] + k.rect[3]) / 2 - fy) < Math.max(r, size * 0.5 * (k.scale || 1)))) continue;
      keep.push(f);
    }
    return keep.map(f => Object.assign(f, { score: Math.round(f.score * 100) }));
  }
  function tag(list, kind) { for (const h of list) h.kind = kind; return list;
  }

  // ================================================================ pictures (scans)
  const CFG = V._cfg = { target: 32, maxPix: 16e6, ink: 168, give: 1, speck: true, clean: true, bySymbol: false };

  function inkMap(doc, i, scale) {
    const mp = GP.engine, b = doc.bounds(i);
    const pix = doc.page(i).toPixmap(mp.Matrix.scale(scale, scale), mp.ColorSpace.DeviceGray, false, true);
    const W = pix.getWidth(), H = pix.getHeight(), px = pix.getPixels(), n = px.length / (W * H);
    const out = new Uint8Array(W * H);
    for (let k = 0, j = 0; k < W * H; k++, j += n) out[k] = px[j] < CFG.ink ? 1 : 0;
    return { W, H, bits: CFG.speck ? despeck(out, W, H) : out, ox: pix.getX ? pix.getX() : 0, oy: pix.getY ? pix.getY() : 0, b };
  }
  function dilate(src, W, H, times) {
    let d = dilate1(src, W, H);
    for (let k = 1; k < (times == null ? CFG.give : times); k++) d = dilate1(d, W, H);
    return d;
  }
  /** Drop ink pixels with no ink next to them: scanner specks. */
  function despeck(src, W, H) {
    const out = new Uint8Array(W * H);
    for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
      const k = y * W + x; if (!src[k]) continue;
      if (src[k - 1] | src[k + 1] | src[k - W] | src[k + W] | src[k - W - 1] | src[k - W + 1] | src[k + W - 1] | src[k + W + 1]) out[k] = 1;
    }
    return out;
  }
  function dilate1(src, W, H) {
    const tmp = new Uint8Array(W * H), out = new Uint8Array(W * H);
    for (let y = 0; y < H; y++) { const r = y * W; for (let x = 0; x < W; x++) tmp[r + x] = src[r + x] | (x > 0 ? src[r + x - 1] : 0) | (x < W - 1 ? src[r + x + 1] : 0); }
    for (let y = 0; y < H; y++) { const r = y * W; for (let x = 0; x < W; x++) out[r + x] = tmp[r + x] | (y > 0 ? tmp[r - W + x] : 0) | (y < H - 1 ? tmp[r + W + x] : 0); }
    return out;
  }
  function integral(bits, W, H) {
    const I = new Uint32Array((W + 1) * (H + 1));
    for (let y = 0; y < H; y++) { let row = 0; for (let x = 0; x < W; x++) { row += bits[y * W + x]; I[(y + 1) * (W + 1) + x + 1] = I[y * (W + 1) + x + 1] + row; } }
    return I;
  }
  const boxSum = (I, W, x, y, w, h) => I[(y + h) * (W + 1) + x + w] - I[y * (W + 1) + x + w] - I[(y + h) * (W + 1) + x] + I[y * (W + 1) + x];
  function rotBits(bits, w, h) { const out = new Uint8Array(w * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) out[x * h + (h - 1 - y)] = bits[y * w + x]; return out; }
  /** A picture template, turned r degrees: raw ink, ink thickened a pixel, its count and 3x3 layout. */
  function shape(raw, w, h, turn) {
    const dil = dilate(raw, w, h);
    let ink = 0; for (let k = 0; k < raw.length; k++) ink += raw[k];
    const grid = new Float64Array(9);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (raw[y * w + x]) grid[Math.min(2, Math.floor(y * 3 / h)) * 3 + Math.min(2, Math.floor(x * 3 / w))]++;
    for (let k = 0; k < 9; k++) grid[k] /= ink || 1;
    return { raw, dil, w, h, ink, grid, turn };
  }
  /** The ink inside a box, without what only passes through it: anything touching the edge of the box
   *  (the wall the symbol sits against, a leader, a grid line) is left out, as long as enough is left
   *  to be a symbol. {bits, w, h} */
  function crop(pg, rect, scale) {
    const x0 = Math.max(0, Math.round((rect[0] - pg.b[0]) * scale) - pg.ox), y0 = Math.max(0, Math.round((rect[1] - pg.b[1]) * scale) - pg.oy);
    const w = Math.max(1, Math.min(pg.W - x0, Math.round((rect[2] - rect[0]) * scale))), h = Math.max(1, Math.min(pg.H - y0, Math.round((rect[3] - rect[1]) * scale)));
    const bits = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) bits[y * w + x] = pg.bits[(y + y0) * pg.W + x + x0];
    // a line running right across the box - the wall the symbol sits against, a grid line - goes on
    // past it, so it is not part of the symbol: rows and columns inked from edge to edge are cleared
    if (CFG.clean) {
      const fullRows = [], fullCols = [];
      for (let y = 0; y < h; y++) { let n = 0; for (let x = 0; x < w; x++) n += bits[y * w + x]; if (n >= w * 0.9 && bits[y * w] && bits[y * w + w - 1]) fullRows.push(y); }
      for (let x = 0; x < w; x++) { let n = 0; for (let y = 0; y < h; y++) n += bits[y * w + x]; if (n >= h * 0.9 && bits[x] && bits[(h - 1) * w + x]) fullCols.push(x); }
      for (const y of fullRows) for (let x = 0; x < w; x++) bits[y * w + x] = 0;
      for (const x of fullCols) for (let y = 0; y < h; y++) bits[y * w + x] = 0;
    }
    return { bits, w, h, x0, y0 };
  }
  /** Where the drawing is in a crop: rows and columns with real ink (two pixels or more), so a scanner
   *  speck near the edge does not stretch the symbol. [x0, y0, x1, y1], x1 < 0 when there is none. */
  function extent(c) {
    const rows = new Uint16Array(c.h), cols = new Uint16Array(c.w);
    for (let y = 0; y < c.h; y++) for (let x = 0; x < c.w; x++) if (c.bits[y * c.w + x]) { rows[y]++; cols[x]++; }
    const first = a => { for (let k = 0; k < a.length; k++) if (a[k] >= 2) return k; return -1; };
    const last = a => { for (let k = a.length - 1; k >= 0; k--) if (a[k] >= 2) return k; return -1; };
    const x0 = first(cols), x1 = last(cols), y0 = first(rows), y1 = last(rows);
    return x0 < 0 || y0 < 0 ? [0, 0, -1, -1] : [x0, y0, x1, y1];
  }
  function rasterTemplate(doc, i, rect) {
    const wPt = rect[2] - rect[0], hPt = rect[3] - rect[1];
    if (wPt < 3 || hPt < 3) throw new Error(tr('Draw the box round the symbol, not a point'));
    // the symbol, not the box, is drawn CFG.target pixels across: look once to see how big it is
    let scale = GP.clamp(CFG.target / Math.max(wPt, hPt), 0.5, 10);
    let pg = inkMap(doc, i, scale);
    let c = crop(pg, rect, scale), e = extent(c);
    if (CFG.bySymbol && e[2] >= 0) {
      const s2 = GP.clamp(CFG.target / (Math.max(e[2] - e[0] + 1, e[3] - e[1] + 1) / scale), 0.5, 10);
      if (Math.abs(s2 - scale) / scale > 0.05) { scale = s2; pg = inkMap(doc, i, scale); c = crop(pg, rect, scale); e = extent(c); }
    }
    const [tx0, ty0, tx1, ty1] = e;
    if (tx1 < 0) throw new Error(tr('There is almost no drawing inside that box'));
    const tw = tx1 - tx0 + 1, th = ty1 - ty0 + 1, raw = new Uint8Array(tw * th);
    for (let y = 0; y < th; y++) for (let x = 0; x < tw; x++) raw[y * tw + x] = c.bits[(y + ty0) * c.w + x + tx0];
    const s0 = shape(raw, tw, th, 0);
    if (s0.ink < 12) throw new Error(tr('There is almost no drawing inside that box'));
    if (s0.ink > tw * th * 0.85) throw new Error(tr('That box is nearly solid ink; box just the symbol'));
    const size = Math.max(tw, th) / scale;
    const ox = pg.b[0] + (c.x0 + pg.ox) / scale, oy = pg.b[1] + (c.y0 + pg.oy) / scale;
    return { kind: 'picture', doc, page: i, scale, shape: s0, size, rect: [ox + tx0 / scale, oy + ty0 / scale, ox + (tx0 + tw) / scale, oy + (ty0 + th) / scale] };
  }
  function shrinkShape(s, f) {
    const w = Math.max(1, Math.round(s.w * f)), h = Math.max(1, Math.round(s.h * f)), raw = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) raw[y * w + x] = s.raw[Math.min(s.h - 1, Math.floor(y / f)) * s.w + Math.min(s.w - 1, Math.floor(x / f))];
    return shape(raw, w, h, 0);
  }
  async function findPicture(doc, i, T, o) {
    const thr = o.threshold == null ? V.LIST_PICTURE : o.threshold;
    const b = doc.bounds(i);
    let scale = T.scale, base = T.shape;
    const pagePx = (b[2] - b[0]) * (b[3] - b[1]) * scale * scale;
    if (pagePx > CFG.maxPix) { const f = Math.sqrt(CFG.maxPix / pagePx); scale *= f; base = shrinkShape(base, f); if (base.w < 8 || base.h < 8) return []; }
    const pg = inkMap(doc, i, scale), W = pg.W, H = pg.H, R = pg.bits, Dp = dilate(R, W, H), I = integral(R, W, H);
    const shapes = [base];
    // a picture can be turned a quarter at a time and mirrored; any angle and any size need line work
    const turn = o.rotate || o.angles === 'quarter' || o.angles === 'any';
    const flip = (raw, w, h) => { const out = new Uint8Array(w * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) out[y * w + (w - 1 - x)] = raw[y * w + x]; return out; };
    for (const mirror of o.mirror ? [false, true] : [false]) {
      let raw = mirror ? flip(base.raw, base.w, base.h) : base.raw, w = base.w, h = base.h;
      if (mirror) { const sh = shape(raw, w, h, 0); sh.mirror = true; shapes.push(sh); }
      if (turn) for (let t = 90; t < 360; t += 90) { raw = rotBits(raw, w, h); [w, h] = [h, w]; const sh = shape(raw, w, h, t); sh.mirror = mirror; shapes.push(sh); }
    }
    const found = [];
    let work = 0;
    for (const t of shapes) {
      const lo = t.ink * 0.7, hi = t.ink * 1.45, cw = [0, Math.floor(t.w / 3), Math.floor(2 * t.w / 3), t.w], ch = [0, Math.floor(t.h / 3), Math.floor(2 * t.h / 3), t.h];
      const layout = (x, y, s) => {                        // how far the 3x3 ink layout is from the symbol's
        let d = 0;
        for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) d += Math.abs(boxSum(I, W, x + cw[c], y + ch[r], cw[c + 1] - cw[c], ch[r + 1] - ch[r]) / s - t.grid[r * 3 + c]);
        return d;
      };
      for (let y = 0; y + t.h <= H; y += 2) {
        if ((++work & 31) === 0) await new Promise(r => setTimeout(r, 0));
        for (let x = 0; x + t.w <= W; x += 2) {
          const s = boxSum(I, W, x, y, t.w, t.h);
          if (s < lo || s > hi || layout(x, y, s) > 0.45) continue;
          // the two-way check, a pixel or two either side
          let best = 0, bx = x, by = y;
          for (let yy = Math.max(0, y - 2); yy <= Math.min(H - t.h, y + 2); yy++) for (let xx = Math.max(0, x - 2); xx <= Math.min(W - t.w, x + 2); xx++) {
            const sc = twoWay(R, Dp, W, xx, yy, t);
            if (sc > best) { best = sc; bx = xx; by = yy; }
          }
          if (best >= thr) best = Math.min(best, context(R, W, H, bx, by, t, best));
          if (best >= thr) found.push({ page: i, score: best, turn: t.turn, mirror: !!t.mirror, rect: [b[0] + (bx + pg.ox) / scale, b[1] + (by + pg.oy) / scale, b[0] + (bx + pg.ox + t.w) / scale, b[1] + (by + pg.oy + t.h) / scale] });
          x += 2;                                         // the neighbour was just covered
        }
      }
    }
    return nms(found, T.size);
  }
  /** min(symbol ink found on the page, page ink inside explained by the symbol), a pixel of give. */
  /** Ink just round the symbol that it does not explain - a "GFI" written beside it, a second circle -
   *  makes it a different symbol. Lines that run right across (a wall, a grid line) do not count.
   *  Returns the score with that ink taken into account. */
  function context(R, W, H, x, y, t, score) {
    const m = Math.max(2, Math.round(0.25 * Math.max(t.w, t.h)));
    const X0 = Math.max(0, x - m), Y0 = Math.max(0, y - m), X1 = Math.min(W, x + t.w + m), Y1 = Math.min(H, y + t.h + m);
    const ew = X1 - X0, eh = Y1 - Y0;
    const rowFull = new Uint8Array(eh), colN = new Uint16Array(ew);
    for (let yy = Y0; yy < Y1; yy++) {
      let n = 0;
      for (let xx = X0; xx < X1; xx++) if (R[yy * W + xx]) { n++; colN[xx - X0]++; }
      if (n >= ew * 0.9) rowFull[yy - Y0] = 1;
    }
    let ring = 0;
    for (let yy = Y0; yy < Y1; yy++) {
      if (rowFull[yy - Y0]) continue;
      for (let xx = X0; xx < X1; xx++) {
        if (xx >= x && xx < x + t.w && yy >= y && yy < y + t.h) continue;          // inside: already scored
        if (colN[xx - X0] >= eh * 0.9) continue;
        if (R[yy * W + xx]) ring++;
      }
    }
    return score * t.ink / (t.ink + ring);
  }
  function twoWay(R, Dp, W, x, y, t) {
    let a = 0, pageInk = 0, b = 0;
    for (let yy = 0; yy < t.h; yy++) {
      const row = (y + yy) * W + x, tr_ = yy * t.w;
      for (let xx = 0; xx < t.w; xx++) {
        if (t.raw[tr_ + xx] && Dp[row + xx]) a++;
        if (R[row + xx]) { pageInk++; if (t.dil[tr_ + xx]) b++; }
      }
    }
    return Math.min(a / (t.ink || 1), pageInk ? b / pageInk : 0);
  }

  // ================================================================ the public interface
  /** Make a template from a box on a page: the line work in it, or the picture when there is none. */
  V.template = function (doc, i, rect) {
    const v = vectorTemplate(doc, i, rect);
    return v || rasterTemplate(doc, i, rect);
  };
  /** Find the template on one page: [{page, rect, score (0-100), turn}]. */
  V.findOnPage = async function (doc, i, T, o = {}) {
    if (T.kind === 'vector') return tag(findVector(doc, i, T, o), 'vector');
    return tag(await findPicture(doc, i, T, o), 'picture');
  };
  /** Search a list of [doc, pages]. Calls tick(done, total, found) as it goes. */
  V.search = async function (targets, T, o = {}, tick = () => { }) {
    const out = [];
    const total = targets.reduce((s, [, p]) => s + p.length, 0);
    let done = 0;
    for (const [doc, pages] of targets) {
      for (const i of pages) {
        const hits = await V.findOnPage(doc, i, T, o);
        for (const h of hits) out.push(Object.assign({ doc }, h, o.need ? { need: o.need } : {}));
        tick(++done, total, out.filter(V.ticked).length);
        await new Promise(r => setTimeout(r, 0));
        if (o.cancel && o.cancel()) return out;
      }
    }
    return out;
  };

  /** Put a count mark on every hit, in one group, so the takeoff totals them. */
  /** Put a count mark on every hit, in one group, so the takeoff totals them.
   *  opts (or a colour, as before): {stroke, shape, size, showName, number: {prefix, start, digits},
   *  comment, layer, custom: {column: value}}. Numbered marks are numbered sheet by sheet in reading
   *  order - top to bottom, left to right - so OUT-1 is the top left one on the first sheet. */
  V.mark = function (hits, group, opts) {
    if (typeof opts === 'string') opts = { stroke: opts };
    opts = opts || {};
    const byDoc = new Map();
    for (const h of hits) { if (!byDoc.has(h.doc)) byDoc.set(h.doc, []); byDoc.get(h.doc).push(h); }
    const N = opts.number, pad = (n, d) => String(n).padStart(d || 1, '0');
    let n = 0, num = N ? (parseInt(N.start, 10) || 1) : 0;
    const cen = h => [(h.rect[0] + h.rect[2]) / 2, (h.rect[1] + h.rect[3]) / 2];
    for (const [doc, list] of byDoc) {
      doc.pushUndo(tr('VisualSearch'));
      if (opts.layer && doc.cad && !doc.cad.layers.some(l => l.name === opts.layer)) { doc.cad.layers.push({ name: opts.layer, color: null, width: null, on: true, lock: false }); GP.emit('layers-changed', doc); }
      // reading order: rows a symbol and a half tall, then left to right
      const row = Math.max(4, ...list.map(h => h.rect[3] - h.rect[1])) * 1.5;
      list.sort((a, b) => a.page - b.page || Math.floor(cen(a)[1] / row) - Math.floor(cen(b)[1] / row) || cen(a)[0] - cen(b)[0]);
      for (const h of list) {
        const m = GP.annotations.create('m_count', h.page, { pts: [cen(h)] });
        const extra = { group, visual: h.score };
        for (const k of ['stroke', 'shape', 'size', 'showName']) if (opts[k] != null && opts[k] !== '') extra[k] = opts[k];
        if (opts.char != null) extra.char = opts.char;
        if (opts.symd != null) extra.symd = opts.symd;
        if (N) extra.label = (N.prefix || '') + pad(num++, N.digits);
        if (opts.custom && Object.keys(opts.custom).length) extra.custom = Object.assign({}, opts.custom);
        m.props = Object.assign({}, m.props, extra);
        // the name and the comment show in the Markups list, its exports and the takeoff report
        const text = [extra.label, opts.comment].filter(Boolean).join(' - ');
        if (text) m.text = text;
        if (opts.layer) m.layer = opts.layer;
        doc.markups[h.page].push(m);
        n++;
      }
      doc.changed('markups');
    }
    return n;
  };
  // how each group was last counted, so counting the same thing again looks the same
  V.presets = () => GP.settings.get('vs_presets', {});
  V.savePreset = (name, o) => { const all = V.presets(); all[name] = o; GP.settings.set('vs_presets', all); };
  /** Every marker a count can wear: the basic ones, a letter of your own, then the symbol library. */
  const SHAPES = () => {
    const T = GP.takeoff;
    if (!T) return [['check', tr('Circle with a tick')], ['dot', tr('Dot')], ['circle', tr('Ring')], ['square', tr('Square')], ['diamond', tr('Diamond')], ['triangle', tr('Triangle')], ['cross', tr('Cross')]];
    const out = T.BASIC().slice().concat([['char', tr('Letter only')]]);
    for (const [cat, title] of T.CATS().concat([['custom', tr('Your own symbols')]]))
      for (const sy of T.all().filter(x => x.cat === cat)) out.push(['sym:' + sy.id, title + ': ' + T.nameOf(sy)]);
    return out;
  };

  /** A small picture of an area of a page, as a canvas: what the person sees for each hit. */
  function snapshot(doc, i, rect, px) {
    const mp = GP.engine;
    const w0 = rect[2] - rect[0], h0 = rect[3] - rect[1];
    const s = GP.clamp(px / Math.max(w0, h0), 0.2, 12);
    const box = [Math.floor(rect[0] * s), Math.floor(rect[1] * s), Math.ceil(rect[2] * s), Math.ceil(rect[3] * s)];
    const pix = new mp.Pixmap(mp.ColorSpace.DeviceRGB, box, false);
    pix.clear(255);
    const dev = new mp.DrawDevice(mp.Matrix.identity, pix);
    doc.page(i).runPageContents(dev, mp.Matrix.scale(s, s));
    dev.close();
    const W = pix.getWidth(), H = pix.getHeight(), src = pix.getPixels();
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const g = c.getContext('2d'), im = g.createImageData(W, H);
    for (let k = 0, j = 0; k < W * H; k++, j += 3) { im.data[k * 4] = src[j]; im.data[k * 4 + 1] = src[j + 1]; im.data[k * 4 + 2] = src[j + 2]; im.data[k * 4 + 3] = 255; }
    g.putImageData(im, 0, 0);
    try { pix.destroy && pix.destroy(); } catch (e) { }
    return c;
  }
  V._snapshot = snapshot;
  const around = (r, k) => { const w = r[2] - r[0], h = r[3] - r[1], m = Math.max(w, h) * k; return [r[0] - m, r[1] - m, r[2] + m, r[3] + m]; };

  // ---------------------------------------------------------------- the command
  /** Called with the box the person drew using the VisualSearch tool. */
  V.start = async function (app, view, i, rect) {
    const doc = view.doc;
    let T;
    try { T = V.template(doc, i, rect); } catch (e) { return D().alert(e.message, tr('VisualSearch')); }
    const setOn = !!(GP.sets && GP.sets.current());
    const pic = document.createElement('div');
    pic.className = 'vs-tpl';
    let thumb = '';
    try { thumb = snapshot(doc, i, around(T.rect, 0.15), 96).toDataURL(); } catch (e) { }
    const how = T.kind === 'vector'
      ? tr('Matched on the drawing\'s own lines: exact, and quick.')
      : tr('There is no line work in that box (a scan?), so it is matched as a picture: slower, and a little less certain.');
    const o = await D().form(tr('VisualSearch'), [
      { type: 'html', html: `<div class="vs-tpl">${thumb ? `<img class="vs-img" src="${thumb}" alt="">` : ''}<div><p><b>${tr('Find every symbol like this one')}</b></p><p class="hint">${GP.esc(how)}</p></div></div>` },
      {
        key: 'where', label: tr('Look on'), type: 'select', value: GP.settings.get('vs_where', 'page'),
        options: [['page', tr('this sheet')], ['doc', tr('every sheet of this document')], ['open', tr('every document open')], ...(setOn ? [['set', tr('every current sheet of the drawing set')]] : []),
          ['files', GP.host && GP.host.projPick ? tr('a folder of PDFs (opened if anything is found)') : tr('PDF files I pick (opened if anything is found)')]],
      },
      { key: 'pages', label: tr('Pages (empty = all)'), value: '', hint: tr('For a document, the open ones or a folder: 1-5, 8, 12-') },
      {
        key: 'angles', label: tr('Turned'), type: 'select', value: (() => { const v = GP.settings.get('vs_angles', 'quarter'); return T.kind === 'vector' || v !== 'any' ? v : 'quarter'; })(),
        options: [['upright', tr('only as drawn')], ['quarter', tr('also turned 90, 180 and 270 degrees')], ...(T.kind === 'vector' ? [['any', tr('any angle (walls at 45 degrees, curved walls)')]] : [])],
      },
      { key: 'mirror', label: tr('Mirrored copies too (a door swung the other way, a left-hand cabinet)'), type: 'checkbox', value: GP.settings.get('vs_mirror', false) },
      ...(T.kind === 'vector' ? [{ key: 'scale', label: tr('Bigger or smaller copies too (the same symbol drawn at another size)'), type: 'checkbox', value: GP.settings.get('vs_scale', false) }] : []),
      ...(T.kind === 'vector' && T.hasText ? [{ key: 'ignoreText', label: tr('Whatever text is in it (every tag of this shape: W1, W2, W14...)'), type: 'checkbox', value: GP.settings.get('vs_ignore_text', false) }] : []),
      ...(T.kind === 'vector' ? [{ key: 'sameColour', label: tr('Only in the same colour as this one (a red existing outlet is not a black new one)'), type: 'checkbox', value: GP.settings.get('vs_same_colour', false) }] : []),
      { key: 'need', label: tr('Tick matches of at least'), type: 'range', unit: '%', min: 60, max: 100, step: 1, value: GP.settings.get(T.kind === 'vector' ? 'vs_need' : 'vs_need_pic', T.kind === 'vector' ? V.NEAR : V.NEAR_PICTURE), hint: tr('Lower finds copies that differ a little - check the ones it ticks; higher ticks only exact copies. Everything close is listed either way.') },
      { key: 'group', label: tr('Count group'), value: GP.settings.get('vs_last_group', tr('Symbol')) + ' ' + (1 + (doc.allMarkups().filter(m => m.kind === 'm_count').length ? 1 : 0)) },
    ], { ok: tr('Find'), wide: true });
    if (!o) return;
    GP.settings.set('vs_where', o.where); GP.settings.set('vs_angles', o.angles); GP.settings.set('vs_mirror', !!o.mirror);
    if (T.kind === 'vector') GP.settings.set('vs_same_colour', !!o.sameColour);
    if (o.need) GP.settings.set(T.kind === 'vector' ? 'vs_need' : 'vs_need_pic', o.need);
    const range = d => { const all = [...Array(d.pageCount).keys()]; const r = String(o.pages || '').trim(); return r ? D().parseRange(r, d.pageCount) : all; };
    if (T.kind === 'vector') GP.settings.set('vs_scale', !!o.scale);
    if (T.hasText) GP.settings.set('vs_ignore_text', !!o.ignoreText);
    GP.settings.set('vs_last_group', String(o.group).replace(/\s*\d+$/, ''));
    let targets = [];
    if (o.where === 'page') targets = [[doc, [i]]];
    else if (o.where === 'doc') targets = [[doc, range(doc)]];
    else if (o.where === 'open') targets = app.docs.map(d => [d.doc, range(d.doc)]);
    else if (o.where === 'files') {
      // drawings that are not open: read here, and opened afterwards only if something is found in them
      let files = [];
      if (GP.host && GP.host.projPick) {
        const folder = await GP.host.projPick(); if (!folder) return;
        const l = await GP.host.projList(folder);
        files = (l.files || []).filter(f => /\.pdf$/i.test(f.name)).map(f => ({ name: f.name, path: folder.replace(/[\\/]$/, '') + '/' + f.rel, read: async () => new Uint8Array(await GP.host.projRead(folder, f.rel)) }));
      } else {
        const fl = await GP.pickFiles('application/pdf', true);
        files = fl.map(f => ({ name: f.name, path: null, read: async () => GP.readFile(f) }));
      }
      if (!files.length) return D().alert(tr('No PDFs there.'), tr('VisualSearch'));
      await D().busy(tr('Reading the drawings...'), async set_ => {
        for (const [k, f] of files.entries()) {
          set_(tr('Reading {f} ({n} of {m})...').replace('{f}', f.name).replace('{n}', k + 1).replace('{m}', files.length));
          if (app.docs.some(d => d.doc.name === f.name)) { const d = app.docs.find(x => x.doc.name === f.name).doc; targets.push([d, range(d)]); continue; }
          try { const bytes = await f.read(), d = GP.GPDocument.create(bytes, f.name, null); d._vsSource = { bytes, name: f.name, path: f.path }; targets.push([d, range(d)]); }
          catch (e) { console.warn('VisualSearch: ' + f.name, e); }
        }
      });
    }
    else if (o.where === 'set') {
      // the set's current sheets, opened as documents so the marks go where people will see them
      const set = GP.sets.current();
      const perFile = new Map();
      for (const s of set.sheets.filter(x => x.current)) { if (!perFile.has(s.file)) perFile.set(s.file, []); perFile.get(s.file).push(s.page); }
      for (const [key, pages] of perFile) {
        const s = set.sheets.find(x => x.file === key);
        await GP.sets.go(app, s.id);
        const d = app.doc();
        if (d) targets.push([d, pages]);
      }
      app.activate(app.docs.findIndex(d => d.doc === doc));
    }
    let stop = false;
    const t0 = performance.now();
    const hits = await D().busy(tr('Looking...'), async set_ => V.search(targets, T, { angles: o.angles, mirror: !!o.mirror, scale: !!o.scale, ignoreText: !!o.ignoreText, sameColour: !!o.sameColour, need: o.need, cancel: () => stop },
      (d, t, n) => set_(tr('Sheet {n} of {m}: {f} found so far').replace('{n}', d).replace('{m}', t).replace('{f}', n))), { stop: () => { stop = true; } });
    const secs = (performance.now() - t0) / 1000;
    if (!hits.length) return D().alert(tr('Not even the one you boxed was found. Draw the box a little bigger than the symbol.'), tr('VisualSearch'));
    V.review(app, hits, o.group, { secs, stopped: stop, kind: T.kind });
  };

  /** The "Count them as" fields: name, look, numbering, comment, layer and your own columns. */
  function countAsForm(app, group) {
    const pr = V.presets()[group] || {}, doc = app.doc(), cols = GP.panels && GP.panels.columns ? GP.panels.columns() : (GP.settings.get('custom_columns', []));
    const layers = doc && doc.cad ? doc.cad.layers.map(l => l.name) : [];
    const N = pr.number || {};
    const opt = (v, l, cur) => `<option value="${GP.esc(v)}" ${String(cur) === String(v) ? 'selected' : ''}>${GP.esc(l)}</option>`;
    return `<div class="vs-as-g">
      <label>${tr('Name')}<input data-as="group" value="${GP.esc(group)}" list="vs-groups"></label>
      <datalist id="vs-groups">${Object.keys(V.presets()).map(g => `<option value="${GP.esc(g)}">`).join('')}</datalist>
      <label>${tr('Color')}<input type="color" data-as="stroke" value="${GP.esc(pr.stroke || '#0050ff')}"></label>
      <label>${tr('Marker')}<select data-as="shape">${SHAPES().map(([v, l]) => opt(v, l, pr.shape || 'check')).join('')}</select></label>
      <label>${tr('Letter inside')}<input data-as="char" maxlength="4" size="4" value="${GP.esc(pr.char || '')}"></label>
      <label>${tr('Size')}<input type="number" data-as="size" min="2" max="24" step="1" value="${pr.size || 5}"></label>
      <label class="vs-as-c"><input type="checkbox" data-as="showName" ${pr.showName === false ? '' : 'checked'}> ${tr('Show the name beside each mark')}</label>
    </div>
    <div class="vs-as-g">
      <label class="vs-as-c"><input type="checkbox" data-as="numbered" ${pr.number ? 'checked' : ''}> ${tr('Give each one its own number')}</label>
      <label>${tr('Before the number')}<input data-as="prefix" value="${GP.esc(N.prefix != null ? N.prefix : (group.replace(/\s*\d+$/, '').slice(0, 3).toUpperCase() + '-'))}" size="6"></label>
      <label>${tr('First number')}<input type="number" data-as="start" min="0" value="${N.start != null ? N.start : 1}" style="width:70px"></label>
      <label>${tr('Digits')}<select data-as="digits">${[1, 2, 3, 4].map(d => opt(d, d === 1 ? '1' : '0'.repeat(d - 1) + '1', N.digits || 1)).join('')}</select></label>
      <span class="hint vs-as-eg"></span>
    </div>
    <div class="vs-as-g">
      <label class="vs-as-w">${tr('Comment')}<input data-as="comment" value="${GP.esc(pr.comment || '')}" placeholder="${GP.esc(tr('e.g. Duplex receptacle, 20A, by others'))}"></label>
      <label>${tr('Layer')}<input data-as="layer" value="${GP.esc(pr.layer || '')}" list="vs-layers" placeholder="${GP.esc(tr('as now'))}"></label>
      <datalist id="vs-layers">${layers.map(l => `<option value="${GP.esc(l)}">`).join('')}</datalist>
    </div>
    <div class="vs-as-g vs-as-cols">${cols.map(c => {
      const v = (pr.custom || {})[c.name] != null ? pr.custom[c.name] : '';
      return c.type === 'choice' ? `<label>${GP.esc(c.name)}<select data-col="${GP.esc(c.name)}">${[''].concat(c.options || []).map(o => opt(o, o || '—', v)).join('')}</select></label>`
        : `<label>${GP.esc(c.name)}<input data-col="${GP.esc(c.name)}" ${c.type === 'number' ? 'type="number"' : c.type === 'date' ? 'type="date"' : ''} value="${GP.esc(String(v))}"></label>`;
    }).join('')}<a href="#" class="vs-as-cc">${cols.length ? tr('Edit columns...') : tr('Add columns of your own (unit cost, type, supplier...)')}</a></div>`;
  }
  function readCountAs(body) {
    const q = k => body.querySelector(`[data-as="${k}"]`);
    const o = { group: q('group').value.trim(), stroke: q('stroke').value, shape: q('shape').value, char: (q('char') ? q('char').value : ''), size: GP.clamp(parseFloat(q('size').value) || 5, 2, 24), showName: q('showName').checked, comment: q('comment').value.trim(), layer: q('layer').value.trim() };
    // a symbol's own drawing travels with every mark, so it keeps its look anywhere
    o.symd = GP.takeoff ? GP.takeoff.symdFor(o.shape) : '';
    if (q('numbered').checked) o.number = { prefix: q('prefix').value, start: parseInt(q('start').value, 10) || 0, digits: +q('digits').value || 1 };
    const custom = {};
    for (const i of body.querySelectorAll('[data-col]')) if (i.value !== '') custom[i.dataset.col] = i.type === 'number' ? parseFloat(i.value) : i.value;
    if (Object.keys(custom).length) o.custom = custom;
    return o;
  }
  function wireCountAs(app, body) {
    const eg = () => {
      const o = readCountAs(body), n = body.querySelectorAll('input[data-k]:checked').length, el = body.querySelector('.vs-as-eg');
      body.querySelectorAll('[data-as="prefix"],[data-as="start"],[data-as="digits"]').forEach(x => { x.disabled = !o.number; });
      if (el) el.textContent = o.number ? tr('{a} to {b}').replace('{a}', (o.number.prefix || '') + String(o.number.start).padStart(o.number.digits, '0')).replace('{b}', (o.number.prefix || '') + String(o.number.start + Math.max(0, n - 1)).padStart(o.number.digits, '0')) : '';
    };
    body.addEventListener('input', eg); body.addEventListener('change', eg);
    // a name counted before brings back how it was counted
    body.querySelector('[data-as="group"]').addEventListener('change', e => {
      const pr = V.presets()[e.target.value.trim()]; if (!pr) return;
      const set = (k, v) => { const x = body.querySelector(`[data-as="${k}"]`); if (x && v != null) { if (x.type === 'checkbox') x.checked = !!v; else x.value = v; } };
      set('stroke', pr.stroke); set('shape', pr.shape); set('char', pr.char || ''); set('size', pr.size); set('showName', pr.showName !== false); set('comment', pr.comment); set('layer', pr.layer);
      set('numbered', !!pr.number); if (pr.number) { set('prefix', pr.number.prefix); set('start', pr.number.start); set('digits', pr.number.digits); }
      for (const i of body.querySelectorAll('[data-col]')) i.value = (pr.custom || {})[i.dataset.col] != null ? pr.custom[i.dataset.col] : '';
      eg();
    });
    body.querySelector('.vs-as-cc').addEventListener('click', async e => {
      e.preventDefault();
      if (GP.panels && GP.panels.editColumns && await GP.panels.editColumns(app)) {
        const keep = readCountAs(body);
        body.querySelector('.vs-as').innerHTML = countAsForm(app, keep.group || '');
        wireCountAs(app, body);
      }
    });
    setTimeout(eg, 0);
  }

  /** Show what was found as pictures, the near misses apart and unticked; then mark them. */
  V.review = async function (app, hits, group, info = {}) {
    const ok = V.ticked;
    hits.sort((a, b) => ok(b) - ok(a) || (a.doc.name || '').localeCompare(b.doc.name || '') || a.page - b.page || a.rect[1] - b.rect[1] || a.rect[0] - b.rect[0]);
    const close = hits.filter(ok), near = hits.filter(h => !ok(h));
    const sheets = new Set(close.map(h => (h.doc.name || '') + '#' + h.page)).size;
    const docs = new Set(hits.map(h => h.doc)).size;
    const card = (h, k) => `<label class="vs-c ${ok(h) ? '' : 'near'}" data-k="${k}" title="${tr('Click the picture to see it on the drawing')}">
        <span class="vs-pic" data-go="${k}"></span>
        <span class="vs-m"><input type="checkbox" ${ok(h) ? 'checked' : ''} data-k="${k}">${docs > 1 ? `<i>${GP.esc(h.doc.name || '')}</i>` : ''}<span>${tr('p. {n}').replace('{n}', h.page + 1)}</span><b class="vs-s">${h.score}%</b>${h.turn ? `<span class="vs-t">${h.turn}°</span>` : ''}${h.mirror ? `<span class="vs-t" title="${tr('mirrored')}">⇋</span>` : ''}${h.scale && Math.abs(h.scale - 1) > 0.04 ? `<span class="vs-t" title="${tr('drawn at another size')}">×${h.scale}</span>` : ''}</span></label>`;
    const body = document.createElement('div');
    body.className = 'vs-review';
    body.innerHTML = `<p class="msg"><b>${tr('{n} found on {s} sheets.').replace('{n}', close.length).replace('{s}', sheets)}</b>
        ${info.secs != null ? `<span class="hint">${tr('{t} s').replace('{t}', info.secs < 10 ? info.secs.toFixed(1) : Math.round(info.secs))}${info.kind === 'picture' ? ' · ' + tr('matched as a picture') : ''}${info.stopped ? ' · ' + tr('stopped early') : ''}</span>` : ''}</p>
      <div class="vs-bar"><button type="button" data-all="1">${tr('Tick all')}</button><button type="button" data-all="0">${tr('Untick all')}</button><span class="hint">${tr('Click a picture to see it on the drawing.')}</span></div>
      <div class="vs-grid">${close.map((h, k) => card(h, k)).join('')}</div>
      ${near.length ? `<h4>${tr('Look similar, but not the same ({n}) - not counted unless you tick them').replace('{n}', near.length)}</h4>
        <div class="vs-grid">${near.map((h, k) => card(h, close.length + k)).join('')}</div>` : ''}
      <h4 class="vs-as-h">${tr('Count them as')}</h4>
      <div class="vs-as">${countAsForm(app, group)}</div>`;
    let btn = null;
    const count = () => { const n = body.querySelectorAll('input[data-k]:checked').length; if (btn) btn.textContent = tr('Count {n}').replace('{n}', n); return n; };
    body.addEventListener('change', count);
    body.onclick = e => {
      const all = e.target.closest('button[data-all]');
      if (all) { body.querySelectorAll('input[data-k]').forEach(c => { c.checked = all.dataset.all === '1'; }); count(); return; }
      const pic = e.target.closest('[data-go]'); if (!pic) return;
      e.preventDefault();
      const h = hits[+pic.dataset.go];
      const k = app.docs.findIndex(d => d.doc === h.doc);
      if (k >= 0 && app.active !== k) app.activate(k);
      const v = k >= 0 ? app.view() : null;                       // a drawing from a folder is not open yet: its picture is all there is
      if (v) { if (v.showRect) v.showRect(h.page, around(h.rect, 0.4)); else v.gotoPage(h.page); }
      body.querySelectorAll('.vs-c.on').forEach(x => x.classList.remove('on'));
      pic.closest('.vs-c').classList.add('on');
    };
    wireCountAs(app, body);
    // the pictures are drawn after the window opens, a few at a time, so it opens at once
    let alive = true;
    (async () => {
      await new Promise(r => setTimeout(r, 50));
      const slots = body.querySelectorAll('.vs-pic');
      for (let k = 0; k < slots.length && alive; k++) {
        const h = hits[+slots[k].dataset.go];
        try { const c = snapshot(h.doc, h.page, around(h.rect, 0.25), 72); slots[k].appendChild(c); } catch (e) { }
        if (k % 6 === 5) await new Promise(r => setTimeout(r, 0));
      }
    })();
    const p = D().modal(tr('VisualSearch: {n} found').replace('{n}', close.length), body, [
      { label: tr('Cancel'), value: null },
      { label: tr('Count {n}').replace('{n}', close.length), value: true, primary: true },
    ], { wide: true });
    setTimeout(() => { const m = body.closest('.modal'); btn = m && [...m.querySelectorAll('.modal-buttons button')].pop(); count(); }, 0);
    const go = await p;
    alive = false;
    if (!go) return;
    const keep = [...body.querySelectorAll('input[data-k]:checked')].map(c => hits[+c.dataset.k]);
    const as = readCountAs(body);
    const name = as.group || group;
    V.savePreset(name, Object.assign({}, as, { group: undefined }));
    GP.settings.set('vs_last_group', String(name).replace(/\s*\d+$/, ''));
    // drawings found in a folder are opened now, those with something to count, and marked there
    const opened = new Map();
    for (const h of keep) {
      if (!h.doc._vsSource) continue;
      if (!opened.has(h.doc)) {
        const src = h.doc._vsSource;
        await app.openBytes(src.bytes, src.name, src.path);
        opened.set(h.doc, app.doc());
      }
      h.doc = opened.get(h.doc);
    }
    const n = V.mark(keep, name, as);
    app.allViews().forEach(v => v.rerender && v.rerender());
    D().toast(tr('{n} counted as "{g}"').replace('{n}', n).replace('{g}', name) + (as.number ? ' · ' + (as.number.prefix || '') + (as.number.start || 1) + '…' : ''), 4000);
  };

  GP.visualSearch = V;
})();
