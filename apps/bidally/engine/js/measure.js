/* Page scales, unit formatting and measurement values.
 * A page's scale is stored in the page dictionary as /GPScale "meters-per-point|unit|label",
 * so the scale travels with the file. */
(function () {
  'use strict';
  const GP = window.GP, tr = GP.tr;
  const M = GP.measure = {};

  M.PT_M = 0.0254 / 72;
  M.UNITS = { 'ft-in': 0.3048, ft: 0.3048, in: 0.0254, yd: 0.9144, mi: 1609.344, m: 1.0, cm: 0.01, mm: 0.001, km: 1000.0 };
  M.UNIT_LABELS = {
    'ft-in': tr('Feet and inches (12\'-6")'), ft: tr('Feet (decimal)'), in: tr('Inches'), yd: tr('Yards'),
    mi: tr('Miles'), m: tr('Meters'), cm: tr('Centimeters'), mm: tr('Millimeters'), km: tr('Kilometers'),
  };
  M.PRESETS = [
    [tr('1:1 (actual paper size)'), 1, 'in'],
    ['1/16" = 1\'-0"', 192, 'ft-in'], ['3/32" = 1\'-0"', 128, 'ft-in'],
    ['1/8" = 1\'-0"', 96, 'ft-in'], ['3/16" = 1\'-0"', 64, 'ft-in'],
    ['1/4" = 1\'-0"', 48, 'ft-in'], ['3/8" = 1\'-0"', 32, 'ft-in'],
    ['1/2" = 1\'-0"', 24, 'ft-in'], ['3/4" = 1\'-0"', 16, 'ft-in'],
    ['1" = 1\'-0"', 12, 'ft-in'], ['1-1/2" = 1\'-0"', 8, 'ft-in'], ['3" = 1\'-0"', 4, 'ft-in'],
    ['1" = 10\'', 120, 'ft'], ['1" = 20\'', 240, 'ft'], ['1" = 30\'', 360, 'ft'],
    ['1" = 40\'', 480, 'ft'], ['1" = 50\'', 600, 'ft'], ['1" = 60\'', 720, 'ft'],
    ['1" = 100\'', 1200, 'ft'], ['1" = 200\'', 2400, 'ft'],
    ['1:5', 5, 'mm'], ['1:10', 10, 'mm'], ['1:20', 20, 'mm'], ['1:50', 50, 'mm'],
    ['1:100', 100, 'm'], ['1:200', 200, 'm'], ['1:500', 500, 'm'], ['1:1000', 1000, 'm'],
    ['1:2500', 2500, 'm'],
  ];
  M.KEY = 'GPScale';
  M.FRACTIONS = [1, 2, 4, 8, 16, 32, 64, 128];          // feet and inches: to the nearest 1/N inch (1 = whole inches)
  M.DECIMAL_CHOICES = [0, 1, 2, 3, 4, 5, 6];

  M.configure = function () {
    const f = GP.settings.get('measure_fraction', 16);
    M.FRACTION = M.FRACTIONS.includes(f) ? f : 16;
    const d = GP.settings.get('measure_decimals', -1);
    M.DECIMALS = d < 0 || d > 6 ? null : d;
    const u = GP.settings.get('measure_unit', 'ft-in');
    M.DEFAULT_UNIT = M.UNITS[u] ? u : 'ft-in';
  };
  M.configure();
  /** Parse a length in inches as typed: 6, 6.5, 6 1/2, 6-1/2, 1/2, 6 1/2" */
  M.parseInches = function (v) {
    const t = String(v == null ? '' : v).trim().replace(/["”]/g, '').replace(/\s*-\s*(?=\d+\/)/, ' ');
    if (!t) return 0;
    let m = t.match(/^(\d+(?:\.\d+)?)\s+(\d+)\s*\/\s*(\d+)$/);
    if (m) return +m[1] + (+m[3] ? +m[2] / +m[3] : 0);
    m = t.match(/^(\d+)\s*\/\s*(\d+)$/);
    if (m) return +m[2] ? +m[1] / +m[2] : NaN;
    return /^\d*\.?\d+$/.test(t) ? parseFloat(t) : NaN;
  };
  // ---- page scale: {f: meters per point, unit, label, ok} ----
  M.parseScale = function (val) {
    if (!val) return { f: M.PT_M, unit: 'in', label: tr('not set (paper size)'), ok: false };
    const parts = (val.split('|').concat(['', ''])).slice(0, 3);
    const f = parseFloat(parts[0]);
    if (!isFinite(f) || f <= 0) return { f: M.PT_M, unit: 'in', label: tr('not set (paper size)'), ok: false };
    // the label may itself contain '|': everything after the 2nd bar
    const label = val.split('|').slice(2).join('|');
    return { f, unit: M.UNITS[parts[1]] ? parts[1] : 'in', label, ok: true };
  };
  M.encodeScale = (f, unit, label) => `${f}|${unit}|${label}`;
  M.scaleFromPreset = ratio => M.PT_M * ratio;
  M.describe = s => tr('Scale: {label}').replace('{label}', s.label) + (s.ok ? `  (${s.unit})` : '');

  // ---- geometry ----
  M.length = pts => { let s = 0; for (let i = 1; i < pts.length; i++) s += GP.dist(pts[i - 1], pts[i]); return s; };
  M.area = pts => {
    let s = 0;
    for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; s += a[0] * b[1] - b[0] * a[1]; }
    return Math.abs(s) / 2;
  };
  /** Holes cut out of an area (Revu's cutouts): props.holes = [[pts], ...]. */
  M.holes = props => (props && Array.isArray(props.holes) ? props.holes.filter(h => h && h.length >= 3) : []);
  M.netArea = (pts, props) => Math.max(0, M.area(pts) - M.holes(props).reduce((s, h) => s + M.area(h), 0));
  M.perim = (pts, props) => M.length(pts.concat(pts.slice(0, 1))) + (props && props.holePerim ? M.holes(props).reduce((s, h) => s + M.length(h.concat(h.slice(0, 1))), 0) : 0);
  M.angle = pts => {
    const [a, v, b] = pts;
    const u = [a[0] - v[0], a[1] - v[1]], w = [b[0] - v[0], b[1] - v[1]];
    const nu = Math.hypot(...u), nw = Math.hypot(...w);
    if (!nu || !nw) return 0;
    const c = (u[0] * w[0] + u[1] * w[1]) / (nu * nw);
    return Math.acos(GP.clamp(c, -1, 1)) * 180 / Math.PI;
  };

  // ---- formatting ----
  function gcd(a, b) { return b ? gcd(b, a % b) : a; }
  const FMT = new Map();          // one formatter per number of decimals (making one each time is slow)
  function group(n, digits) {
    let f = FMT.get(digits);
    if (!f) FMT.set(digits, f = new Intl.NumberFormat('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits }));
    return f.format(n);
  }
  const fmtNum = group;           // (measureText has a parameter called group)
  M.fmtLength = function (meters, unit) {
    if (unit === 'ft-in') {
      let totalIn = meters / 0.0254;
      const sign = totalIn < 0 ? '-' : '';
      totalIn = Math.abs(totalIn);
      let ft = Math.floor(totalIn / 12);
      const inch = totalIn - ft * 12;
      const F = M.FRACTION;
      const num = Math.round(inch * F);               // nearest 1/FRACTION inch
      let whole = Math.floor(num / F);
      let rest = num - whole * F;
      if (whole === 12) { ft += 1; whole = 0; }
      let s = String(whole);
      if (rest) { const g = gcd(rest, F); s += ` ${rest / g}/${F / g}`; }
      return `${sign}${ft}'-${s}"`;
    }
    const value = meters / M.UNITS[unit];
    const digits = M.DECIMALS !== null ? M.DECIMALS : (unit === 'mm' ? 0 : 2);
    return `${group(value, digits)} ${unit}`;
  };
  M.fmtArea = function (sqm, unit) {
    const base = unit === 'ft-in' ? 'ft' : unit;
    const v = sqm / Math.pow(M.UNITS[base], 2);
    return `${group(v, M.DECIMALS !== null ? M.DECIMALS : 2)} sq ${base}`;
  };
  M.fmtVolume = function (cum, unit) {
    const base = unit === 'ft-in' ? 'ft' : unit;
    const v = cum / Math.pow(M.UNITS[base], 3);
    return `${group(v, M.DECIMALS !== null ? M.DECIMALS : 2)} cu ${base}`;
  };
  /** A length typed in the page unit: 2.5, or feet and inches (2'-6", 2' 6, 30") when the unit is ft-in. */
  M.parseLen = function (v, unit) {
    if (v == null || v === '') return NaN;
    if (typeof v === 'number') return v;
    const t = String(v).trim().replace(/[’′]/g, "'").replace(/[”″]/g, '"');
    if ((unit === 'ft-in' || unit === 'ft') && /['"]/.test(t)) {
      const neg = /^-/.test(t), u = t.replace(/^-/, '');
      const ft = /^(\d+(?:\.\d+)?)\s*'/.exec(u), rest = ft ? u.slice(ft[0].length).replace(/^\s*-?\s*/, '') : u;
      const inch = rest ? M.parseInches(rest) : 0;
      const r = (ft ? +ft[1] : 0) + (isFinite(inch) ? inch : 0) / 12;
      return neg ? -r : r;
    }
    return parseFloat(t);
  };
  /** Rise (+) or drop (-) along a length, and a wall height, in meters (props in the page unit). */
  M.riseM = (props, unit) => { const v = M.parseLen((props || {}).rise, unit); return isFinite(v) ? v * M.UNITS[unit === 'ft-in' ? 'ft' : unit] : 0; };
  M.heightM = (props, unit) => { const v = M.parseLen((props || {}).height, unit); return isFinite(v) && v > 0 ? v * M.UNITS[unit === 'ft-in' ? 'ft' : unit] : 0; };
  /** A slope written the way asked: percent, angle, ratio (1:12) or pitch (2/12). */
  M.fmtSlope = function (rise, run, how) {
    if (!run) return '';
    const g = Math.abs(rise) / run;
    if (how === 'angle') return (Math.atan(g) * 180 / Math.PI).toFixed(1) + '°';
    if (how === 'ratio') return g ? '1:' + (1 / g).toFixed(1) : '0';
    if (how === 'pitch') return (g * 12).toFixed(g * 12 < 10 ? 2 : 1).replace(/\.?0+$/, '') + '/12';
    return (g * 100).toFixed(1) + '%';
  };
  /** A length with its rise and wall height: {plan, rise, run3d, height, wall} in meters. */
  M.lengthInfo = function (pts, scale, props) {
    const plan = M.length(pts) * scale.f, rise = M.riseM(props, scale.unit), h = M.heightM(props, scale.unit);
    const len = rise ? Math.hypot(plan, rise) : plan;
    return { plan, rise, len, height: h, wall: h ? len * h : 0 };
  };
  M.depthM = function (props, unit) {
    const base = unit === 'ft-in' ? 'ft' : unit;
    const d = parseFloat((props || {}).depth);
    return (isFinite(d) ? Math.max(0, d) : 1) * M.UNITS[base];
  };

  /** The label on a measurement. A space shows its name above the figures; a custom caption
   *  (Bluebeam's "custom captions") is a template filled from the markup: {value} is the usual
   *  figure, {group}, {space}, and any of your own markup columns by name, e.g. "{Room} {value}". */
  M.measureText = function (kind, pts, scale, group, props) {
    const plain = M.measureTextPlain(kind, pts, scale, group, props);
    if (!props) return plain;
    if (props.caption) {
      const vals = Object.assign({}, props.custom || {}, { value: plain.split('\n')[0], all: plain, group: group || props.group || '', space: props.space || '' });
      const out = String(props.caption).replace(/\{([^{}]+)\}/g, (m0, k) => vals[k] != null ? String(vals[k]) : (vals[k.trim()] != null ? String(vals[k.trim()]) : ''));
      return out.replace(/\\n/g, '\n').trim();
    }
    if (props.space) return props.space + '\n' + plain;
    return plain;
  };
  M.measureTextPlain = function (kind, pts, scale, group, props) {
    const f = scale.f, unit = scale.unit;
    const closed = pts.concat(pts.slice(0, 1));
    if (kind === 'm_length' || kind === 'm_poly') {
      const L = M.lengthInfo(pts, scale, props);
      let out = M.fmtLength(L.len, unit);
      if (L.rise) out += '\n' + (L.rise > 0 ? tr('Rise {r}') : tr('Drop {r}')).replace('{r}', M.fmtLength(Math.abs(L.rise), unit)) + (props.slope === 'none' ? '' : '  ' + tr('Slope {s}').replace('{s}', M.fmtSlope(L.rise, L.plan, props.slope))) + '\n' + tr('Plan {l}').replace('{l}', M.fmtLength(L.plan, unit));
      if (L.height) out += '\n' + tr('Wall area {a}').replace('{a}', M.fmtArea(L.wall, unit)) + ' (' + tr('height {h}').replace('{h}', M.fmtLength(L.height, unit)) + ')';
      return out;
    }
    if (kind === 'm_area') {
      const a = M.fmtArea(M.netArea(pts, props) * f * f, unit);
      const per = M.fmtLength(M.perim(pts, props) * f, unit);
      let out = a + '\n' + tr('Perimeter {length}').replace('{length}', per);
      const H = M.holes(props);
      if (H.length) out += '\n' + tr('Cutouts ({n}): -{a}').replace('{n}', H.length).replace('{a}', M.fmtArea(H.reduce((s, h) => s + M.area(h), 0) * f * f, unit));
      // one-click rooms also show the perimeter as linear feet (or meters)
      if (props && props.room) { const base = unit === 'ft-in' ? 'ft' : unit; out += '\n' + fmtNum(M.length(closed) * f / M.UNITS[base], M.DECIMALS !== null ? M.DECIMALS : 2) + ' ' + (base === 'ft' ? 'LF' : 'L' + base); }
      return out;
    }
    if (kind === 'm_perimeter') return M.fmtLength(M.perim(pts, props) * f, unit);
    if (kind === 'm_volume') {
      if (pts.length < 3) return '';
      const d = M.depthM(props, unit);
      return M.fmtVolume(M.netArea(pts, props) * f * f * d, unit) + '\n' + M.fmtArea(M.netArea(pts, props) * f * f, unit) + ' × ' + M.fmtLength(d, unit);
    }
    if (kind === 'm_angle') return pts.length >= 3 ? `${M.angle(pts).toFixed(1)}°` : '';
    if (kind === 'm_radius') {
      if (pts.length < 2) return '';
      const r = GP.dist(pts[0], pts[1]) * f;
      if (props && props.dia) return `Ø ${M.fmtLength(2 * r, unit)}\nR ${M.fmtLength(r, unit)}` + (props.circArea ? '\n' + M.fmtArea(Math.PI * r * r, unit) : '');
      return `R ${M.fmtLength(r, unit)}\nØ ${M.fmtLength(2 * r, unit)}` + (props && props.circArea ? '\n' + M.fmtArea(Math.PI * r * r, unit) : '');
    }
    if (kind === 'm_count') return group || '';
    return '';
  };

  /** Numbers for totals: [value, unit] in display units. */
  M.rawValues = function (kind, pts, scale, props) {
    const f = scale.f, unit = scale.unit, base = unit === 'ft-in' ? 'ft' : unit, U = M.UNITS[base];
    const closed = pts.concat(pts.slice(0, 1));
    if (kind === 'm_length' || kind === 'm_poly') return [M.lengthInfo(pts, scale, props).len / U, base];
    if (kind === 'm_area') return [M.netArea(pts, props) * f * f / (U * U), 'sq ' + base];
    if (kind === 'm_perimeter') return [M.perim(pts, props) * f / U, base];
    if (kind === 'm_volume') return [M.netArea(pts, props) * f * f * M.depthM(props, unit) / (U * U * U), 'cu ' + base];
    if (kind === 'm_angle') return [M.angle(pts), 'degrees'];
    if (kind === 'm_radius') return props && props.dia ? [2 * GP.dist(pts[0], pts[1]) * f / U, base + ' (diameter)'] : [GP.dist(pts[0], pts[1]) * f / U, base + ' (radius)'];
    return [1, 'count'];
  };

  /** Every leg of a measurement, with its own length: [{i, a, b, mid, m (meters), text}].
   *  Areas, perimeters and volumes close back to the first point; a length or polylength does not. */
  M.segments = function (kind, pts, scale, props) {
    if (!pts || pts.length < 2) return [];
    const closed = kind === 'm_area' || kind === 'm_perimeter' || kind === 'm_volume' || kind === 'polygon';
    const ring = closed ? pts.concat(pts.slice(0, 1)) : pts;
    const out = [];
    for (let i = 1; i < ring.length; i++) {
      const a = ring[i - 1], b = ring[i], d = GP.dist(a, b);
      if (d < 1e-6) continue;
      const m = d * scale.f;
      out.push({ i: out.length + 1, a, b, mid: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], m, text: M.fmtLength(m, scale.unit) });
    }
    return out;
  };
  /** The legs of a measurement as lines of text, for Properties and the reports. */
  M.segmentLines = function (kind, pts, scale, props) {
    return M.segments(kind, pts, scale, props).map(s => tr('Leg {i}: {len}').replace('{i}', s.i).replace('{len}', s.text));
  };

  /** Label anchor and angle (degrees, counter-clockwise, PDF space y up). */
  M.labelAnchor = function (kind, pts) {
    if ((kind === 'm_length' || kind === 'm_radius') && pts.length >= 2) {
      const [a, b] = pts;
      let ang = Math.atan2(b[1] - a[1], b[0] - a[0]) * 180 / Math.PI;
      if (ang > 90) ang -= 180; else if (ang < -90) ang += 180;
      const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      let n = [-(b[1] - a[1]), b[0] - a[0]];
      const L = Math.hypot(...n) || 1;
      n = [n[0] / L, n[1] / L];
      if (n[1] < 0) n = [-n[0], -n[1]];          // towards the top of the page
      return { anchor: [mid[0] + n[0] * 8, mid[1] + n[1] * 8], angle: ang };
    }
    if (kind === 'm_poly' && pts.length >= 2) {
      const a = pts[pts.length - 2], b = pts[pts.length - 1];
      return { anchor: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2 + 10], angle: 0 };
    }
    if (kind === 'm_angle' && pts.length >= 3) {
      const [a, v, b] = pts;
      const ua = [a[0] - v[0], a[1] - v[1]], ub = [b[0] - v[0], b[1] - v[1]];
      const la = Math.hypot(...ua) || 1, lb = Math.hypot(...ub) || 1;
      let u = [ua[0] / la + ub[0] / lb, ua[1] / la + ub[1] / lb];
      const lu = Math.hypot(...u) || 1;
      u = [u[0] / lu, u[1] / lu];
      return { anchor: [v[0] - u[0] * 16, v[1] - u[1] * 16], angle: 0 };
    }
    if (kind === 'm_area' || kind === 'm_perimeter' || kind === 'm_volume') {
      const n = pts.length;
      return { anchor: [pts.reduce((s, p) => s + p[0], 0) / n, pts.reduce((s, p) => s + p[1], 0) / n], angle: 0 };
    }
    if (kind === 'm_count') return { anchor: [pts[0][0] + 10, pts[0][1] + 8], angle: 0 };
    return { anchor: pts[0] || [0, 0], angle: 0 };
  };
})();
