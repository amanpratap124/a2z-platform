/* One-click room area: click inside a room and its outline is found from the drawing's own lines
 * (walls, and any markup lines you draw across door openings); its area, perimeter and linear
 * feet are measured with one Area markup.
 *
 * How: the sheet's line work (not its text) is drawn into a bitmap; small gaps are closed; the
 * area around the click is filled until it meets lines; the filled shape's outline is traced,
 * simplified, and each edge is then laid exactly onto the drawing line it runs along, so corners
 * land on the real wall corners. */
(function () {
  'use strict';
  const GP = window.GP, tr = GP.tr;
  const R = GP.room = {};
  const cache = new Map();              // doc page version -> {segs}

  /** The page's line work as segments [x0,y0,x1,y1] (curves flattened), in page points. */
  function lineWork(doc, i) {
    const key = (doc._rid || (doc._rid2 = doc._rid2 || Math.random())) + ':' + i + ':' + (doc._cver || 0) + ':' + (doc.mdoc && doc.mdoc.pointer);
    if (cache.has(key)) return cache.get(key);
    const mp = GP.engine, segs = [], arcs = [], thin = GP.settings.get('room_ignore_thin', 0), skipDashed = GP.settings.get('room_ignore_dashed', true);
    let pid = 0;                                         // which path a segment came from
    const grab = (path, ctm, width, dashed) => {
      if (thin > 0 && width > 0 && width < thin) return;
      if (dashed && skipDashed) return;
      const T = (x, y) => [x * ctm[0] + y * ctm[2] + ctm[4], x * ctm[1] + y * ctm[3] + ctm[5]];
      let cur = null, start = null, run = null;          // run: the points of consecutive curves (an arc, perhaps)
      pid++;
      // each segment: [x0, y0, x1, y1, line width (0 = a fill), path number]
      const flush = () => { if (run && run.length > 2) arcs.push(run); else if (run) for (let k = 1; k < run.length; k++) segs.push([run[k - 1][0], run[k - 1][1], run[k][0], run[k][1], width, pid]); run = null; };
      const push = q => { flush(); if (cur) { segs.push([cur[0], cur[1], q[0], q[1], width, pid]); } cur = q; };
      path.walk({
        moveTo: (x, y) => { flush(); cur = T(x, y); start = cur; },
        lineTo: (x, y) => push(T(x, y)),
        curveTo: (x1, y1, x2, y2, x3, y3) => {
          if (!cur) { cur = T(x3, y3); return; }
          const p0 = cur, p1 = T(x1, y1), p2 = T(x2, y2), p3 = T(x3, y3);
          const len = GP.dist(p0, p1) + GP.dist(p1, p2) + GP.dist(p2, p3), n = Math.max(2, Math.min(24, Math.ceil(len / 3)));
          if (!run) run = [p0];
          for (let k = 1; k <= n; k++) {
            const t = k / n, u = 1 - t;
            run.push([u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0], u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1]]);
          }
          cur = p3;
        },
        closePath: () => { if (cur && start) push(start); flush(); },
      });
      flush();
    };
    try {
      const dev = new mp.Device({
        fillPath: (path, eo, ctm) => grab(path, ctm, 0, false),
        strokePath: (path, st, ctm) => {
          let w = 0, dashed = false;
          try { w = st.getLineWidth() * Math.sqrt(Math.abs(ctm[0] * ctm[3] - ctm[1] * ctm[2])); } catch (e) { }
          try { const d = st.getDashes(); dashed = !!(d && d.length && d.some(x => x > 0)); } catch (e) { }
          grab(path, ctm, w, dashed);
        },
      });
      doc.page(i).runPageContents(dev, mp.Matrix.identity);
      dev.close();
    } catch (e) { console.warn('room lines', e); }
    const out = { segs: segs.length > 600000 ? segs.slice(0, 600000) : segs, arcs: arcs.slice(0, 20000).map(arcInfo) };
    if (cache.size > 6) cache.delete(cache.keys().next().value);
    cache.set(key, out);
    return out;
  }
  R.lineWork = lineWork;
  R._px = { fill: (...a) => fill(...a), dilate: (...a) => dilate(...a), trace: (...a) => trace(...a), simplify: (...a) => simplify(...a), refine: (...a) => refine(...a) };
  /** A run of curve points: is it a circular arc (center, radius, sweep in degrees)? */
  function arcInfo(pts) {
    const a = pts[0], b = pts[Math.floor(pts.length / 2)], e = pts[pts.length - 1], info = { pts };
    const c = GP.geom.circle3(a, b, e);
    if (!c) return info;
    const r = GP.dist(c, a);
    if (!(r > 0) || pts.some(q => Math.abs(GP.dist(q, c) - r) > r * 0.04 + 0.2)) return info;
    let sw = 0;
    for (let k = 1; k < pts.length; k++) { let d = Math.atan2(pts[k][1] - c[1], pts[k][0] - c[0]) - Math.atan2(pts[k - 1][1] - c[1], pts[k - 1][0] - c[0]); while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; sw += d; }
    return Object.assign(info, { c, r, sweep: Math.abs(sw) * 180 / Math.PI });
  }
  /** A door swing: a quarter circle (roughly) of a door's size. */
  function isDoor(a, sc) {
    if (!a.r || a.sweep < 60 || a.sweep > 120) return false;
    if (sc && sc.ok) { const m = a.r * sc.f; return m > 0.38 && m < 1.45; }        // about 1'-3" to 4'-9"
    return a.r > 12 && a.r < 100;
  }
  R.isDoor = isDoor;

  // ---------------------------------------------------------------- lines that are not walls
  // A dimension line drawn across a room, the extension lines and ticks at its ends, a ceiling grid, a
  // floor tile pattern, hatching: none of these bound a room, but every one of them is a line, and a
  // flood fill stops at lines. They are found and left out before the room is filled:
  //  - dimension lines: a straight line with a dimension (12'-6", 3'-0 1/2", 1500) written along it, or
  //    with ticks or arrowheads at both ends; and the extension lines and ticks at its ends;
  //  - patterns: six or more parallel lines at an even spacing of under about 4'-6" (a ceiling grid, tile,
  //    hatching), where walls come in pairs.
  const DIM = /^(?:\d+'\s*-?\s*\d+(?:\s*\d+\/\d+)?"|\d+'(?:\s*-\s*0")?|\d+(?:\s+\d+\/\d+)?"|\d+\/\d+"|\d{3,5}(?:\s*mm)?|EQ\.?)(?:\s*(?:TYP\.?|EQ\.?|CLR\.?|MIN\.?|MAX\.?|\(TYP\.?\)|V\.?I\.?F\.?))?$/i;
  R.isDimText = t => { const s = String(t).trim().replace(/[’′]/g, "'").replace(/[”″]/g, '"'); return s.length <= 24 && (DIM.test(s) || s.split(/\s{2,}/).every(x => DIM.test(x.trim()))); };
  function nonWalls(doc, i, lw, sc) {
    const segs = lw.segs, n = segs.length, out = new Uint8Array(n), b = doc.bounds(i), W = b[2] - b[0], H = b[3] - b[1];
    const stats = { dims: 0, ext: 0, pattern: 0 };
    if (!n) return { skip: out, stats };
    const len = new Float32Array(n), ang = new Float32Array(n);
    for (let k = 0; k < n; k++) { const s = segs[k]; len[k] = Math.hypot(s[2] - s[0], s[3] - s[1]); let a = Math.atan2(s[3] - s[1], s[2] - s[0]); if (a < 0) a += Math.PI; if (a >= Math.PI) a -= Math.PI; ang[k] = a; }
    const adiff = (a, c) => { const d = Math.abs(a - c) % Math.PI; return Math.min(d, Math.PI - d); };
    // an index of the segments by place
    const C = 24, grid = new Map();
    const cellsOf = (x0, y0, x1, y1, f) => { for (let cy = Math.floor(Math.min(y0, y1) / C); cy <= Math.floor(Math.max(y0, y1) / C); cy++) for (let cx = Math.floor(Math.min(x0, x1) / C); cx <= Math.floor(Math.max(x0, x1) / C); cx++) f(cx + ',' + cy); };
    for (let k = 0; k < n; k++) { const s = segs[k]; if (len[k] > Math.max(W, H) * 0.6) continue; cellsOf(s[0], s[1], s[2], s[3], key => { let l = grid.get(key); if (!l) grid.set(key, l = []); l.push(k); }); }
    const near = (x0, y0, x1, y1) => { const seen = new Set(); cellsOf(x0, y0, x1, y1, key => { const l = grid.get(key); if (l) for (const k of l) seen.add(k); }); return seen; };
    const dPt = (px, py, s) => GP.segDist([px, py], [s[0], s[1]], [s[2], s[3]]);
    const realFt = pt => sc && sc.ok ? pt * sc.f / 0.3048 : null;
    // ends of a line: short lines crossing them (ticks, extension lines); small filled shapes (arrowheads)
    const smallFill = new Map();
    for (let k = 0; k < n; k++) { const s = segs[k]; if (s[4] !== 0) continue; let r = smallFill.get(s[5]); if (!r) smallFill.set(s[5], r = [Infinity, Infinity, -Infinity, -Infinity]); r[0] = Math.min(r[0], s[0], s[2]); r[1] = Math.min(r[1], s[1], s[3]); r[2] = Math.max(r[2], s[0], s[2]); r[3] = Math.max(r[3], s[1], s[3]); }
    const arrows = [...smallFill.values()].filter(r => Math.hypot(r[2] - r[0], r[3] - r[1]) < 12);
    const endMarks = (k, e, tol, maxLen) => {
      const s = segs[k], ex = e ? s[2] : s[0], ey = e ? s[3] : s[1], got = [];
      for (const j of near(ex - tol, ey - tol, ex + tol, ey + tol)) {
        if (j === k || len[j] > maxLen) continue;
        const d = adiff(ang[j], ang[k]);
        if (d < 0.35) continue;                                       // runs the same way: the line itself, carried on
        if (dPt(ex, ey, segs[j]) <= tol) got.push(j);
      }
      const arrow = arrows.some(r => ex >= r[0] - tol && ex <= r[2] + tol && ey >= r[1] - tol && ey <= r[3] + tol);
      return { got, arrow };
    };
    // how many segments each path has: an extension line or a tick is a path of its own, a wall rarely is
    const perPath = new Map(); for (let k = 0; k < n; k++) perPath.set(segs[k][5], (perPath.get(segs[k][5]) || 0) + 1);
    const markDim = (k, th) => {
      if (out[k]) return;
      out[k] = 1; stats.dims++;
      // its extension lines and ticks: thin like the dimension line, short, and lines of their own - a
      // wall the dimension runs to is none of these
      const tol = Math.max(1.2, th * 0.6), maxExt = Math.min(W, H) * 0.12, wd = segs[k][4];
      for (const e of [0, 1]) for (const j of endMarks(k, e, tol, maxExt).got) {
        if (out[j] || segs[j][4] > wd * 1.5 + 0.1 || (perPath.get(segs[j][5]) || 1) > 2) continue;
        out[j] = 1; stats.ext++;
      }
    };
    // 1. dimension lines with their figure written along them
    let lines = [];
    try { const js = JSON.parse(doc.stext(i).asJSON()); for (const bl of js.blocks || []) for (const l of bl.lines || []) if (l.text && R.isDimText(l.text)) lines.push({ text: l.text.trim(), r: [l.bbox.x, l.bbox.y, l.bbox.x + l.bbox.w, l.bbox.y + l.bbox.h] }); } catch (e) { }
    for (const t of lines) {
      const w = t.r[2] - t.r[0], h = t.r[3] - t.r[1], horiz = w >= h, th = Math.min(w, h), tl = Math.max(w, h);
      const cx = (t.r[0] + t.r[2]) / 2, cy = (t.r[1] + t.r[3]) / 2, want = horiz ? 0 : Math.PI / 2;
      const pureNumber = /^\d{3,5}/.test(t.text) && !/['"]/.test(t.text);
      const R0 = th * 2.2 + tl, cand = [];
      for (const k of near(cx - R0, cy - R0, cx + R0, cy + R0)) {
        if (out[k] || adiff(ang[k], want) > 0.07) continue;
        const s = segs[k];
        // how far the text is from the line, across it, and whether the line runs past the text (or stops at it)
        const ux = Math.cos(ang[k]), uy = Math.sin(ang[k]);
        const across = -(cx - s[0]) * uy + (cy - s[1]) * ux;
        if (Math.abs(across) > th * 1.9) continue;
        const t0 = (s[0] - cx) * ux + (s[1] - cy) * uy, t1 = (s[2] - cx) * ux + (s[3] - cy) * uy;
        const lo = Math.min(t0, t1), hi = Math.max(t0, t1), half = tl / 2;
        const spans = lo <= half * 0.2 && hi >= -half * 0.2;                  // under the text
        const beside = (hi >= -half - th * 2 && hi <= -half * 0.6) || (lo <= half + th * 2 && lo >= half * 0.6);   // a line broken for the text
        if (!spans && !beside) continue;
        if (pureNumber) {                                                       // 1500 could be a room number: ask for ticks or arrows too
          const tol = Math.max(1.2, th * 0.6), a = endMarks(k, 0, tol, th * 3), c = endMarks(k, 1, tol, th * 3);
          if (!((a.got.length || a.arrow) && (c.got.length || c.arrow))) continue;
        }
        // ticks or arrowheads at its ends make it a dimension line for sure
        const tol = Math.max(1.2, th * 0.6), tk = list => list.some(j => { const d = adiff(ang[j], ang[k]); return d > 0.45 && d < 1.12; });
        const ea = endMarks(k, 0, tol, th * 3), eb = endMarks(k, 1, tol, th * 3);
        const marked = (tk(ea.got) || ea.arrow) && (tk(eb.got) || eb.arrow);
        // the figure is written above a dimension line (or to its left, turned): the line is below it
        const pos = horiz ? (s[1] + s[3]) / 2 - cy : (s[0] + s[2]) / 2 - cx;
        cand.push({ k, across, cost: Math.abs(across) + (pos < 0 ? th : 0) - (marked ? th * 2 : 0) });
      }
      // the text belongs to its own line (and the other pieces of it, in line with it): a tile grid or a
      // wall running alongside is not its dimension line
      if (!cand.length) continue;
      const best = cand.reduce((a, c) => c.cost < a.cost ? c : a);
      for (const c of cand) if (Math.abs(c.across - best.across) < 0.6) markDim(c.k, th);
    }
    // 2. dimension lines drawn without text the PDF can read (text as strokes): ticks or arrows at both ends
    const widths = []; for (let k = 0; k < n; k += Math.max(1, Math.floor(n / 4000))) if (segs[k][4] > 0) widths.push(segs[k][4]);
    widths.sort((a, c) => a - c);
    const thinMax = widths.length ? widths[Math.floor(widths.length * 0.5)] + 1e-6 : Infinity;
    for (let k = 0; k < n; k++) {
      if (out[k] || segs[k][4] > thinMax || len[k] < 10 || len[k] > Math.min(W, H) * 0.5) continue;
      const a = endMarks(k, 0, 1.5, 14), c = endMarks(k, 1, 1.5, 14);
      const tick = list => list.some(j => { const d = adiff(ang[j], ang[k]); return d > 0.45 && d < 1.12; });   // 25 to 65 degrees: a tick
      if ((tick(a.got) || a.arrow) && (tick(c.got) || c.arrow)) markDim(k, 4);
    }
    // 3. patterns: many parallel lines at an even, close spacing
    const maxGap = sc && sc.ok ? 4.5 * 0.3048 / sc.f : Math.min(W, H) * 0.03;
    const fam = new Map();
    for (let k = 0; k < n; k++) {
      if (out[k] || len[k] < 3) continue;
      const key = Math.round(ang[k] * 180 / Math.PI) % 180 + '|' + Math.round(segs[k][4] * 20);
      let f = fam.get(key); if (!f) fam.set(key, f = []); f.push(k);
    }
    for (const [key, list] of fam) {
      if (list.length < 6) continue;
      const a = list.length ? ang[list[0]] : 0, ux = Math.cos(a), uy = Math.sin(a);
      const rows = list.map(k => { const s = segs[k], o = -s[0] * uy + s[1] * ux, t0 = s[0] * ux + s[1] * uy, t1 = s[2] * ux + s[3] * uy; return { k, o, lo: Math.min(t0, t1), hi: Math.max(t0, t1) }; }).sort((p, q) => p.o - q.o);
      // lines at the same offset (one line in pieces) count once; then look for evenly spaced runs
      const offs = [];
      for (const r of rows) { const last = offs[offs.length - 1]; if (last && r.o - last.o < 0.3) { last.ks.push(r.k); last.lo = Math.min(last.lo, r.lo); last.hi = Math.max(last.hi, r.hi); } else offs.push({ o: r.o, ks: [r.k], lo: r.lo, hi: r.hi }); }
      let start = 0;
      const flush = (s0, e0) => {
        if (e0 - s0 + 1 < 6) return;
        for (let q = s0; q <= e0; q++) for (const k of offs[q].ks) if (!out[k]) { out[k] = 1; stats.pattern++; }
      };
      for (let q = 1; q <= offs.length; q++) {
        const ok = q < offs.length && (() => {
          const g = offs[q].o - offs[q - 1].o;
          if (g < 0.5 || g > maxGap) return false;
          if (q - start >= 2) { const g0 = offs[start + 1].o - offs[start].o; if (Math.abs(g - g0) > g0 * 0.12 + 0.2) return false; }
          const ov = Math.min(offs[q].hi, offs[q - 1].hi) - Math.max(offs[q].lo, offs[q - 1].lo);
          return ov > 0.3 * Math.min(offs[q].hi - offs[q].lo, offs[q - 1].hi - offs[q - 1].lo);
        })();
        if (!ok) { flush(start, q - 1); start = q; }
      }
    }
    return { skip: out, stats };
  }
  R.nonWalls = nonWalls;
  function bresenham(buf, W, H, x0, y0, x1, y1) {
    x0 = Math.round(x0); y0 = Math.round(y0); x1 = Math.round(x1); y1 = Math.round(y1);
    const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
    let err = dx + dy, n = 0;
    for (;;) {
      if (x0 >= 0 && y0 >= 0 && x0 < W && y0 < H) buf[y0 * W + x0] = 1;
      if ((x0 === x1 && y0 === y1) || ++n > 40000) break;
      const e2 = 2 * err;
      if (e2 >= dy) { err += dy; x0 += sx; }
      if (e2 <= dx) { err += dx; y0 += sy; }
    }
  }
  /** Grow the set pixels by r (a square), in place via a copy. */
  function dilate(src, W, H, r) {
    if (r <= 0) return src;
    const tmp = new Uint8Array(W * H), out = new Uint8Array(W * H);
    for (let y = 0; y < H; y++) {           // rows
      const o = y * W; let run = -1e9;
      for (let x = 0; x < W; x++) { if (src[o + x]) run = x; if (x - run <= r) tmp[o + x] = 1; }
      run = 1e9;
      for (let x = W - 1; x >= 0; x--) { if (src[o + x]) run = x; if (run - x <= r) tmp[o + x] = 1; }
    }
    for (let x = 0; x < W; x++) {           // columns
      let run = -1e9;
      for (let y = 0; y < H; y++) { if (tmp[y * W + x]) run = y; if (y - run <= r) out[y * W + x] = 1; }
      run = 1e9;
      for (let y = H - 1; y >= 0; y--) { if (tmp[y * W + x]) run = y; if (run - y <= r) out[y * W + x] = 1; }
    }
    return out;
  }
  /** Fill from (sx,sy) where block is 0: returns {mask, count, edge (touched the border)}. */
  function fill(block, W, H, sx, sy) {
    const mask = new Uint8Array(W * H), stack = [sx, sy];
    let count = 0, edge = false, x0b = sx, x1b = sx, y0b = sy, y1b = sy;
    while (stack.length) {
      const y = stack.pop(), x0 = stack.pop();
      let x = x0;
      if (mask[y * W + x] || block[y * W + x]) continue;
      while (x > 0 && !block[y * W + x - 1] && !mask[y * W + x - 1]) x--;
      let up = false, down = false;
      for (; x < W && !block[y * W + x] && !mask[y * W + x]; x++) {
        mask[y * W + x] = 1; count++;
        if (x < x0b) x0b = x; if (x > x1b) x1b = x; if (y < y0b) y0b = y; if (y > y1b) y1b = y;
        if (x === 0 || x === W - 1 || y === 0 || y === H - 1) edge = true;
        if (y > 0) { const f = !block[(y - 1) * W + x] && !mask[(y - 1) * W + x]; if (f && !up) { stack.push(x, y - 1); up = true; } else if (!f) up = false; }
        if (y < H - 1) { const f = !block[(y + 1) * W + x] && !mask[(y + 1) * W + x]; if (f && !down) { stack.push(x, y + 1); down = true; } else if (!f) down = false; }
      }
    }
    return { mask, count, edge, x0: x0b, x1: x1b, y0: y0b, y1: y1b };
  }
  /** Outer boundary of a mask (no holes) as corner points, by walking the cracks between pixels
   *  with the region on the right-hand side. */
  function trace(mask, W, H) {
    let s = -1;
    for (let k = 0; k < W * H; k++) if (mask[k]) { s = k; break; }
    if (s < 0) return [];
    const get = (x, y) => x >= 0 && y >= 0 && x < W && y < H && mask[y * W + x] === 1;
    const D = [[1, 0], [0, 1], [-1, 0], [0, -1]];
    const sx = s % W, sy = (s / W) | 0;
    let x = sx, y = sy, dir = 0, guard = 0;
    const out = [[x, y]];
    for (;;) {
      // the pixels ahead, left and right of the crack being followed
      const la = dir === 0 ? get(x, y - 1) : dir === 1 ? get(x, y) : dir === 2 ? get(x - 1, y) : get(x - 1, y - 1);
      const ra = dir === 0 ? get(x, y) : dir === 1 ? get(x - 1, y) : dir === 2 ? get(x - 1, y - 1) : get(x, y - 1);
      if (la && ra) dir = (dir + 3) % 4;
      else if (!ra) dir = (dir + 1) % 4;
      else { x += D[dir][0]; y += D[dir][1]; if (x === sx && y === sy) break; out.push([x, y]); }
      if (++guard > 4 * W * H + 16) break;
    }
    // keep only the corners
    return out.filter((p, k) => { const a = out[(k - 1 + out.length) % out.length], b = out[(k + 1) % out.length]; return (b[0] - p[0]) * (p[1] - a[1]) !== (b[1] - p[1]) * (p[0] - a[0]); });
  }
  /** Douglas-Peucker on a closed outline. */
  function simplify(P, tol) {
    if (P.length < 4) return P;
    // split at the two points farthest apart
    let a = 0, b = 0, bd = -1;
    for (let k = 0; k < P.length; k++) { const d = GP.dist(P[0], P[k]); if (d > bd) { bd = d; b = k; } }
    const dp = (pts) => {
      if (pts.length < 3) return pts;
      const s = pts[0], e = pts[pts.length - 1];
      let idx = 0, md = 0;
      for (let k = 1; k < pts.length - 1; k++) { const d = GP.segDist(pts[k], s, e); if (d > md) { md = d; idx = k; } }
      if (md <= tol) return [s, e];
      const l = dp(pts.slice(0, idx + 1)), r = dp(pts.slice(idx));
      return l.slice(0, -1).concat(r);
    };
    const one = dp(P.slice(a, b + 1)), two = dp(P.slice(b).concat([P[0]]));
    return one.slice(0, -1).concat(two.slice(0, -1));
  }

  /** Find the enclosed area around page point p on page i: {ok, pts, message}. */
  R.detect = async function (view, i, p) {
    const w = R.walls(view, i, p);
    const { block, extra, W, H, k, b, gap, sc0, view0, X, Y } = w;
    let sx = Math.round(X(p[0])), sy = Math.round(Y(p[1]));
    if (sx < 0 || sy < 0 || sx >= W || sy >= H) return { ok: false, message: tr('Click inside the sheet') };
    if (block[sy * W + sx]) {                                   // on a line: the nearest free pixel
      let found = false;
      for (let r = 1; r < 10 && !found; r++) for (let dy = -r; dy <= r && !found; dy++) for (let dx = -r; dx <= r && !found; dx++) { const x = sx + dx, y = sy + dy; if (x >= 0 && y >= 0 && x < W && y < H && !block[y * W + x]) { sx = x; sy = y; found = true; } }
      if (!found) return { ok: false, message: tr('Click inside the room, away from its walls') };
    }
    const f = fill(block, W, H, sx, sy);
    if (f.edge || f.count > W * H * 0.85) return { ok: false, message: tr('That area is not closed: draw a line across any opening (door, cased opening) and click again') };
    if (f.count < 30) return { ok: false, message: tr('That area is too small: zoom in or click inside the room') };
    // work on the area around it only (with a margin)
    const m0 = gap + 3, bx0 = Math.max(0, f.x0 - m0), by0 = Math.max(0, f.y0 - m0), bx1 = Math.min(W - 1, f.x1 + m0), by1 = Math.min(H - 1, f.y1 + m0);
    const w2 = bx1 - bx0 + 1, h2 = by1 - by0 + 1, mask = new Uint8Array(w2 * h2);
    for (let y = by0; y <= by1; y++) mask.set(f.mask.subarray(y * W + bx0, y * W + bx1 + 1), (y - by0) * w2);
    // grow back by the gap that was closed, fill the holes (furniture, text, columns inside the room)
    const grown = dilate(mask, w2, h2, gap);
    const outside = fill(grown, w2, h2, 0, 0).mask;          // everything outside it (the corner is outside: there's a margin)
    const region = new Uint8Array(w2 * h2); for (let q = 0; q < w2 * h2; q++) region[q] = outside[q] ? 0 : 1;
    // its outline, simplified
    let poly = trace(region, w2, h2);
    if (poly.length < 3) return { ok: false, message: tr('No area found there') };
    poly = simplify(poly, 0.9);
    let pts = poly.map(q => [b[0] + (q[0] + bx0 - 1) / k, b[1] + (q[1] + by0 - 1) / k]);
    pts = refine(view, i, pts, (gap + 2.5) / k, extra);
    if (pts.length < 3 || GP.measure.area(pts) < 1) return { ok: false, message: tr('No area found there') };
    return { ok: true, pts, view: view0, scale: sc0, ignored: R._lastStats };
  };
  /** The page's walls as a bitmap (lines drawn, gaps closed), kept for the next click on the same page. */
  R.walls = function (view, i, p) {
    const doc = view.doc, b = doc.bounds(i), Wpt = b[2] - b[0], Hpt = b[3] - b[1];
    const k = Math.max(0.5, Math.min(4, 4096 / Math.max(Wpt, Hpt)));      // pixels per point
    const W = Math.ceil(Wpt * k) + 2, H = Math.ceil(Hpt * k) + 2;
    const X = x => (x - b[0]) * k + 1, Y = y => (y - b[1]) * k + 1;
    // the walls bitmap is kept for the next click on the same page (until the drawing or a markup changes)
    const gap = Math.max(0, Math.round(GP.settings.get('room_gap', 1.5) * k / 2));
    // the scale of the drawing clicked in: a viewport kept on the sheet, or a drawing found with its own
    // scale written under its title, else the sheet's
    const smart = GP.settings.get('room_smart', true), view0 = GP.views ? GP.views.at(doc, i, p, { auto: true }) : null;
    const sc0 = view0 ? GP.views.scaleOf(view0) : doc.scale(i);
    const sig = [doc._rid || doc.name, doc.mdoc && doc.mdoc.pointer, i, doc._cver || 0, gap, GP.settings.get('room_doors', true), GP.settings.get('room_ignore_thin', 0), GP.settings.get('room_ignore_dashed', true), smart, sc0.f, (doc.markups[i] || []).filter(m => !(m.props && (m.props.room || m.props.dfill))).map(m => m.id + m.modified).join()].join('|');
    let built = R._walls && R._walls.sig === sig ? R._walls : null;
    if (!built) {
      const lw = lineWork(doc, i);
      const wall = new Uint8Array(W * H);
      // dimension lines, their extension lines and ticks, and patterns (ceiling grids, tile, hatching)
      // are not walls: left out, unless that is turned off
      const nw = smart ? nonWalls(doc, i, lw, sc0) : { skip: null, stats: null };
      lw.segs.forEach((g, k) => { if (!nw.skip || !nw.skip[k]) bresenham(wall, W, H, X(g[0]), Y(g[1]), X(g[2]), Y(g[3])); });
      R._lastStats = nw.stats;
      // door swings: the room ends at the door (its two radii: the leaf and the line across the
      // opening), not along the swing - unless that's turned off
      const sc = sc0, doors = GP.settings.get('room_doors', true), extra = [];
      for (const a of lw.arcs) {
        if (doors && isDoor(a, sc)) { const s0 = a.pts[0], s1 = a.pts[a.pts.length - 1]; extra.push([a.c[0], a.c[1], s0[0], s0[1]], [a.c[0], a.c[1], s1[0], s1[1]]); bresenham(wall, W, H, X(a.c[0]), Y(a.c[1]), X(s0[0]), Y(s0[1])); bresenham(wall, W, H, X(a.c[0]), Y(a.c[1]), X(s1[0]), Y(s1[1])); continue; }
        for (let q = 1; q < a.pts.length; q++) bresenham(wall, W, H, X(a.pts[q - 1][0]), Y(a.pts[q - 1][1]), X(a.pts[q][0]), Y(a.pts[q][1]));
      }
      // markups count as walls too (draw a line across a door opening to close it)
      for (const m of doc.markups[i] || []) {
        if (m.props && (m.props.room || m.props.dfill)) continue;    // (not earlier room or Dynamic Fill outlines)
        const P = GP.Cad && GP.Cad.pathOf(m);
        if (!P || P.pts.length < 2) continue;
        const pts = P.closed ? P.pts.concat([P.pts[0]]) : P.pts;
        for (let q = 1; q < pts.length; q++) extra.push([pts[q - 1][0], pts[q - 1][1], pts[q][0], pts[q][1]]);
        for (let q = 1; q < pts.length; q++) bresenham(wall, W, H, X(pts[q - 1][0]), Y(pts[q - 1][1]), X(pts[q][0]), Y(pts[q][1]));
      }
      // close small gaps (the setting is in points of paper; 0 = none)
      const block = dilate(wall, W, H, gap);
      built = R._walls = { sig, block, extra };
    }
    return { block: built.block, extra: built.extra, W, H, k, b, gap, sc0, view0, X, Y };
  };

  /** Lay each edge onto the drawing line it runs along; corners become the lines' crossings. */
  function refine(view, i, pts, tol, extra) {
    const n = pts.length, lines = new Array(n).fill(null), tools = view.tools;
    for (let e = 0; e < n; e++) {
      const a = pts[e], b = pts[(e + 1) % n], L = GP.dist(a, b);
      if (L < tol * 1.2) continue;
      const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
      let best = null, bd = tol;
      const near = tools.segsNear(i, mid, tol).concat((extra || []).filter(g => GP.geom.distSeg(mid, g) < tol * 1.5));
      for (const g of near) {
        const ga = Math.atan2(g[3] - g[1], g[2] - g[0]);
        let dA = Math.abs(((ga - ang) % Math.PI + Math.PI) % Math.PI); dA = Math.min(dA, Math.PI - dA);
        if (dA > 0.06) continue;
        const gl = Math.hypot(g[2] - g[0], g[3] - g[1]); if (gl < L * 0.2) continue;
        const f = GP.geom.foot(mid, [g[0], g[1]], [g[2], g[3]]), d = GP.dist(mid, f), t = GP.geom.segParam(mid, [g[0], g[1]], [g[2], g[3]]);
        if (t < -0.2 || t > 1.2) continue;
        if (d < bd) { bd = d; best = g; }
      }
      if (best) lines[e] = [[best[0], best[1]], [best[2], best[3]]];
    }
    const out = [];
    for (let v = 0; v < n; v++) {
      const prev = lines[(v - 1 + n) % n], next = lines[v], p = pts[v];
      let q = p;
      if (prev && next) {
        const a1 = Math.atan2(prev[1][1] - prev[0][1], prev[1][0] - prev[0][0]), a2 = Math.atan2(next[1][1] - next[0][1], next[1][0] - next[0][0]);
        let dA = Math.abs(((a1 - a2) % Math.PI + Math.PI) % Math.PI); dA = Math.min(dA, Math.PI - dA);
        const x = dA > 0.17 ? GP.geom.lineX(prev[0], prev[1], next[0], next[1]) : null;
        if (x && GP.dist(x, p) < tol * 3) q = x;
        else q = GP.geom.foot(p, next[0], next[1]);
      } else if (prev) q = GP.geom.foot(p, prev[0], prev[1]);
      else if (next) q = GP.geom.foot(p, next[0], next[1]);
      if (GP.dist(q, p) > tol * 3) q = p;
      out.push(q);
    }
    // drop repeated and in-line points
    const clean = [];
    for (const q of out) if (!clean.length || GP.dist(q, clean[clean.length - 1]) > 0.05) clean.push(q);
    if (clean.length > 2 && GP.dist(clean[0], clean[clean.length - 1]) <= 0.05) clean.pop();
    return despike(clean);
  }
  /** Remove spikes (the outline running out along a single line, like a door leaf, and back) and
   *  points in line with their neighbours. */
  function despike(P) {
    let changed = true, guard = 0;
    while (changed && P.length > 3 && guard++ < 1000) {
      changed = false;
      for (let k = 0; k < P.length && P.length > 3; k++) {
        const n = P.length, a = P[(k - 1 + n) % n], b = P[k], c = P[(k + 1) % n];
        const u = [b[0] - a[0], b[1] - a[1]], w = [c[0] - b[0], c[1] - b[1]], lu = Math.hypot(u[0], u[1]), lw = Math.hypot(w[0], w[1]);
        const back = lu > 1e-6 && lw > 1e-6 && (u[0] * w[0] + u[1] * w[1]) / (lu * lw) < -0.995;
        if (lu < 0.05 || back || GP.segDist(b, a, c) < 0.02) { P.splice(k, 1); changed = true; k--; }
      }
    }
    return P;
  }

  /** The words inside a room: its name (and number), not dimensions, areas or notes. */
  R.nameInside = function (doc, i, pts) {
    let js; try { js = JSON.parse(doc.stext(i).asJSON()); } catch (e) { return ''; }
    const inside = (x, y) => { let c = false; for (let a = 0, b = pts.length - 1; a < pts.length; b = a++) { const [xi, yi] = pts[a], [xj, yj] = pts[b]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c; } return c; };
    const found = [];
    for (const bl of js.blocks || []) for (const l of bl.lines || []) {
      const t = (l.text || '').trim(), cx = l.bbox.x + l.bbox.w / 2, cy = l.bbox.y + l.bbox.h / 2;
      if (!t || !inside(cx, cy)) continue;
      if (R.isDimText(t) || /\b(SF|SQ\.?\s*FT|M2|m²)\b/i.test(t) || /\b(SEE|TYP|NOTE|VERIFY|PROVIDE|ALIGN|EQ|CLR)\b/i.test(t) || t.length > 32 || !/[A-Z]{2,}/i.test(t)) continue;
      found.push({ t, size: l.bbox.h, y: l.bbox.y, x: l.bbox.x, upper: t === t.toUpperCase() });
    }
    if (!found.length) return '';
    // the biggest lettering (upper case first); a room number just under it goes with it
    found.sort((a, b) => (b.upper - a.upper) || b.size - a.size || a.y - b.y);
    const top = found[0];
    let name = top.t;
    for (const l of js.blocks.flatMap(bl => bl.lines || [])) {
      const t = (l.text || '').trim();
      if (/^[A-Z]?\d{2,4}[A-Z]?$/.test(t) && l.bbox.y > top.y && l.bbox.y - top.y < top.size * 2.6 && Math.abs((l.bbox.x + l.bbox.w / 2) - (top.x)) < top.size * 12 && inside(l.bbox.x + l.bbox.w / 2, l.bbox.y + l.bbox.h / 2)) { name += ' ' + t; break; }
    }
    return name;
  };
  /** Ask the AI about a room just measured: what it is called, and whether the outline is one room. */
  R.aiCheck = async function (app, doc, m) {
    const cfg = GP.ai.config();
    const bb = GP.bboxOf(m.pts), pad = Math.max(bb[2] - bb[0], bb[3] - bb[1]) * 0.25;
    const r = [bb[0] - pad, bb[1] - pad, bb[2] + pad, bb[3] + pad];
    // the drawing round the room, with the outline found drawn on it in green
    const c = GP.visualSearch._snapshot(doc, m.page, r, 900), g = c.getContext('2d'), k = c.width / (r[2] - r[0]);
    g.strokeStyle = '#18a018'; g.lineWidth = 3; g.fillStyle = 'rgba(24,160,24,0.15)';
    g.beginPath(); m.pts.forEach((q, n) => { const x = (q[0] - r[0]) * k, y = (q[1] - r[1]) * k; if (n) g.lineTo(x, y); else g.moveTo(x, y); }); g.closePath(); g.fill(); g.stroke();
    const data = c.toDataURL('image/png').split(',')[1];
    const sc = doc.scaleFor(m), txt = GP.measure.measureText('m_area', m.pts, sc, '', m.props).replace(/\n/g, '; ');
    const system = 'You check room outlines on architectural floor plans. Answer with JSON only: {"room_name": string (the room\'s name and number as written in it, or a plain description such as "Office" if nothing is written; "" if it is not a room), "is_one_room": boolean (false if the green outline spills into a corridor or another room, or covers only part of a room, or follows dimension lines, furniture or hatching instead of walls), "problem": string (one short sentence when is_one_room is false, else "")}.';
    const hist = [
      { role: 'user', text: `I clicked inside a room and this green outline was found (${txt}). Is it one whole room bounded by its walls? What is the room?` },
      { role: 'assistant', text: '', calls: [{ id: 'img1', name: 'get_page_image', args: {} }] },
      { role: 'tool', id: 'img1', name: 'get_page_image', text: 'The drawing round the room, with the outline found in green.', image: { mime: 'image/png', data } },
    ];
    const res = await GP.ai.ask(cfg, system, hist, null, { tools: false, max_tokens: 300 });
    const j = JSON.parse(((res.text || '').match(/\{[\s\S]*\}/) || ['{}'])[0]);
    const live = doc.find(m.id);
    if (!live) return;
    if (j.room_name && !live.text) { live.text = String(j.room_name).slice(0, 60); live.props = Object.assign({}, live.props, { aiName: true }); doc.updateMarkups([live]); }
    if (j.is_one_room === false) {
      live.props = Object.assign({}, live.props, { aiProblem: String(j.problem || '') });
      doc.updateMarkups([live]);
      GP.dialogs.toast(tr('The AI thinks this outline is not one room: {p}').replace('{p}', j.problem || tr('check it')), 7000);
    }
    return j;
  };

  /** Measure the room around a point: an Area markup with its area, perimeter and linear feet. */
  R.measureAt = async function (app, view, i, p) {
    const res = await R.detect(view, i, p);
    if (!res.ok) { app.status(res.message); GP.dialogs.toast(res.message); return null; }
    const doc = view.doc;
    const m = GP.annotations.create('m_area', i, { pts: res.pts });
    m.props.room = true;
    m.props.fill = GP.settings.get('room_fill', '#7f9330');
    // measured at the scale of the drawing it is in: kept with it, so it stays right whatever the sheet says
    if (res.view && res.view.auto) m.props.scale = GP.measure.encodeScale(res.scale.f, res.scale.unit, res.scale.label);
    m.subject = tr('Room');
    // the room's name, from the words written inside it
    const name = R.nameInside(doc, i, res.pts);
    if (name) m.text = name;
    doc.addMarkup(m, tr('Room area'));
    const sc = doc.scaleFor(m);
    const txt = GP.measure.measureText('m_area', m.pts, sc, '', m.props).replace(/\n/g, '  ·  ');
    const why = [];
    if (res.view) why.push(tr('at {s}, the scale of {v}').replace('{s}', sc.label).replace('{v}', res.view.title || tr('this drawing')));
    else if (!sc.ok) why.push(tr('the sheet has no scale: set it for real sizes'));
    const ig = res.ignored;
    if (ig && (ig.dims || ig.pattern)) why.push(tr('{d} dimension lines and {p} pattern lines were not taken as walls').replace('{d}', ig.dims).replace('{p}', ig.pattern));
    app.status((name ? name + ': ' : tr('Room: ')) + txt + (why.length ? '  (' + why.join('; ') + ')' : ''));
    // the AI, when one is set up, looks at the room as well: names it if the drawing does not, and says
    // when the outline does not look like one room
    if (GP.settings.get('room_ai', true) && GP.ai && GP.ai.config && GP.ai.config().key) R.aiCheck(app, doc, m).catch(e => console.warn('room AI', e));
    return m;
  };

  /** Settings for one-click areas. */
  R.settings = async function () {
    const r = await GP.dialogs.form(tr('Room area settings'), [
      { key: 'gap', label: tr('Close gaps up to (points of paper; 72 = 1 inch)'), type: 'number', value: GP.settings.get('room_gap', 1.5), min: 0, step: 0.5 },
      { key: 'thin', label: tr('Ignore lines thinner than (points; 0 = use every line)'), type: 'number', value: GP.settings.get('room_ignore_thin', 0), min: 0, step: 0.05 },
      { key: 'dashed', label: tr('Ignore dashed lines (hidden and overhead lines)'), type: 'checkbox', value: GP.settings.get('room_ignore_dashed', true) },
      { key: 'doors', label: tr('Close rooms at their doors (measure across the opening, not around the swing)'), type: 'checkbox', value: GP.settings.get('room_doors', true) },
      { key: 'smart', label: tr('Do not take dimension lines, extension lines, ceiling grids, tile patterns or hatching as walls'), type: 'checkbox', value: GP.settings.get('room_smart', true) },
      { key: 'ai', label: tr('Ask the AI to name each room and check its outline (when an AI service is set up)'), type: 'checkbox', value: GP.settings.get('room_ai', true) },
      { key: 'fill', label: tr('Fill color'), type: 'color', value: GP.settings.get('room_fill', '#7f9330') },
      { type: 'html', html: `<p class="hint">${tr('An opening without a door (a cased opening) leaves the room open: draw a Line markup across it first; markup lines count as walls.')}</p>` },
    ]);
    if (!r) return;
    GP.settings.set('room_gap', +r.gap || 0); GP.settings.set('room_ignore_thin', +r.thin || 0); GP.settings.set('room_ignore_dashed', !!r.dashed); GP.settings.set('room_doors', !!r.doors); GP.settings.set('room_smart', !!r.smart); GP.settings.set('room_ai', !!r.ai); GP.settings.set('room_fill', r.fill || '#7f9330');
    cache.clear();
  };
})();
