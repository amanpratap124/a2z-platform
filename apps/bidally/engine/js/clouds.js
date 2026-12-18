/* Revision-cloud geometry (A2Z Millwork).
 *
 * A cloud is a row of half-circle scallops standing on the outline: each side is cut into equal
 * chords about two scallop radii long, and each chord gets a half circle bulging outwards. The
 * PDF engine draws the same scallops into the saved file (vendor/engine/engine.js, cloud()), so
 * what is seen while editing is what every other viewer shows. Coordinates: page space (y down). */
(function () {
  'use strict';
  const GP = window.GP;
  const C = GP.clouds = {};

  /** the scallop radius for a cloud intensity and line width (the engine uses the same) */
  C.radius = (intensity, width) => 3.5 * (intensity || 2) + 0.75 * (width || 0);
  C.sizes = (intensity, width) => { const r = C.radius(intensity, width); return [2 * r, r]; };

  /** The outline closed, with the outward normal of each side. */
  function sides(verts) {
    const v = verts.slice();
    if (GP.dist(v[0], v[v.length - 1]) > 1e-9) v.push(v[0]);
    let area = 0;
    for (let k = 0; k < v.length - 1; k++) area += v[k][0] * v[k + 1][1] - v[k + 1][0] * v[k][1];
    const out = [];
    for (let k = 0; k < v.length - 1; k++) {
      const a = v[k], b = v[k + 1], dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy);
      if (L < 1e-9) continue;
      // for a clockwise outline (on screen, y down: area > 0) the outside is to the left of travel
      const n = area > 0 ? [dy / L, -dx / L] : [-dy / L, dx / L];
      out.push({ a, b, L, n });
    }
    return out;
  }

  /** The chords the scallops stand on: [{p, q, n}] */
  C.chords = function (verts, r) {
    const out = [];
    for (const s of sides(verts)) {
      const cnt = Math.max(1, Math.round(s.L / (2 * r)));
      for (let i = 0; i < cnt; i++) {
        const t0 = i / cnt, t1 = (i + 1) / cnt;
        out.push({ p: [s.a[0] + (s.b[0] - s.a[0]) * t0, s.a[1] + (s.b[1] - s.a[1]) * t0], q: [s.a[0] + (s.b[0] - s.a[0]) * t1, s.a[1] + (s.b[1] - s.a[1]) * t1], n: s.n });
      }
    }
    return out;
  };

  /** SVG path data for a closed cloud round the vertex list: on each chord one cubic bulge, the
   *  very curve the engine writes into the saved file (so the screen and the file agree exactly). */
  C.svgPath = function (verts, width, intensity = 2) {
    if (!verts || verts.length < 3) return '';
    const ch = C.chords(verts, C.radius(intensity, width));
    if (!ch.length) return '';
    const f = x => x.toFixed(2);
    let d = `M${f(ch[0].p[0])} ${f(ch[0].p[1])}`;
    for (const c of ch) {
      const h = Math.hypot(c.q[0] - c.p[0], c.q[1] - c.p[1]) / 2 * 4 / 3, nx = c.n[0] * h, ny = c.n[1] * h;
      d += `C${f(c.p[0] + nx)} ${f(c.p[1] + ny)} ${f(c.q[0] + nx)} ${f(c.q[1] + ny)} ${f(c.q[0])} ${f(c.q[1])}`;
    }
    return d + 'Z';
  };

  C.rectVerts = r => [[r[0], r[1]], [r[2], r[1]], [r[2], r[3]], [r[0], r[3]]];
  C.ellipseVerts = (r, n = 72) => {
    const cx = (r[0] + r[2]) / 2, cy = (r[1] + r[3]) / 2, rx = Math.abs(r[2] - r[0]) / 2, ry = Math.abs(r[3] - r[1]) / 2;
    const out = [];
    for (let i = 0; i < n; i++) { const t = i / n * 2 * Math.PI; out.push([cx + rx * Math.cos(t), cy + ry * Math.sin(t)]); }
    return out;
  };
  /** An ellipse for a cloud: points evenly spaced along the outline, one scallop apart (the engine
   *  places them the same way). */
  C.ellipseCloudVerts = (r, width, intensity = 2) => {
    const cx = (r[0] + r[2]) / 2, cy = (r[1] + r[3]) / 2, rx = Math.abs(r[2] - r[0]) / 2, ry = Math.abs(r[3] - r[1]) / 2;
    const N = 720, pts = [], cum = [0];
    for (let i = 0; i <= N; i++) { const t = i / N * 2 * Math.PI; pts.push([cx + rx * Math.cos(t), cy + ry * Math.sin(t)]); if (i) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1])); }
    const P = cum[N], n = Math.max(6, Math.round(P / (2 * C.radius(intensity, width)))), out = [];
    for (let k = 0, j = 0; k < n; k++) {
      const s = P * k / n; while (j < N - 1 && cum[j + 1] < s) j++;
      const u = (s - cum[j]) / ((cum[j + 1] - cum[j]) || 1);
      out.push([pts[j][0] + (pts[j + 1][0] - pts[j][0]) * u, pts[j][1] + (pts[j + 1][1] - pts[j][1]) * u]);
    }
    return out;
  };
})();
