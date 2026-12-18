/* Bidally - the arithmetic: takeoff quantities, estimate lines, markups, totals, versions and leveling.
 * Kept apart from the screens so every number shown, exported or written into a proposal comes from
 * one place. */
(function () {
  'use strict';
  const BD = window.BD;
  const C = BD.calc = {};
  const num = BD.num;

  /** A small, safe formula language for quantities.
   *  Numbers, + - * / ( ), variables (Q, A, L, P, H, D, W, N, F - see C.VARS), inch and foot marks
   *  (4" = 4/12 ft, 2' = 2 ft) and the functions round(x, decimals), ceil(x), floor(x), min(a, b...),
   *  max(a, b...), abs(x). C.formula returns the value (0 when it cannot be worked out);
   *  C.formulaCheck returns {value, error} so the editor can say what is wrong. */
  const FUNCS = { round: (x, d = 0) => { const f = Math.pow(10, d); return Math.round(x * f) / f; }, ceil: x => Math.ceil(x - 1e-9), floor: x => Math.floor(x + 1e-9), min: (...a) => Math.min(...a), max: (...a) => Math.max(...a), abs: x => Math.abs(x) };
  C.formulaCheck = function (expr, vars = {}) {
    const s = String(expr == null ? '' : expr).trim();
    if (s === '') return { value: 0, error: '' };
    if (/^-?\d+(\.\d+)?$/.test(s)) return { value: +s, error: '' };
    const toks = []; const re = /\s*(\d+\.?\d*|\.\d+)\s*(["'])?|\s*([A-Za-z_]+)|\s*([-+*/(),])|\s*(\S)/g; let m;
    while ((m = re.exec(s))) {
      if (m[1] != null) toks.push({ t: 'n', v: parseFloat(m[1]) / (m[2] === '"' ? 12 : 1) });
      else if (m[3] != null) toks.push({ t: 'w', v: m[3] });
      else if (m[4] != null) toks.push({ t: m[4] });
      else if (m[5] != null) return { value: 0, error: `"${m[5]}" is not allowed` };
    }
    let i = 0;
    const peek = () => toks[i] && toks[i].t, next = () => toks[i++];
    const fail = msg => { throw new Error(msg); };
    const prim = () => {
      const t = next(); if (!t) fail('The formula ends too early');
      if (t.t === '(') { const v = add(); if (peek() !== ')') fail('A ")" is missing'); next(); return v; }
      if (t.t === '-') return -prim();
      if (t.t === '+') return prim();
      if (t.t === 'n') return t.v;
      if (t.t === 'w') {
        const name = t.v.toLowerCase();
        if (FUNCS[name]) {
          if (peek() !== '(') fail(`${name} needs brackets: ${name}(...)`);
          next(); const args = [];
          if (peek() !== ')') { args.push(add()); while (peek() === ',') { next(); args.push(add()); } }
          if (peek() !== ')') fail('A ")" is missing'); next();
          return FUNCS[name](...args);
        }
        const key = t.v.toUpperCase();
        if (!(key in vars)) fail(`"${t.v}" is not a known value (use ${Object.keys(vars).join(', ')})`);
        return num(vars[key]);
      }
      fail(`Unexpected "${t.t}"`);
    };
    const mul = () => { let v = prim(); while (peek() === '*' || peek() === '/') { const o = next().t, r = prim(); if (o === '/' && !r) fail('Division by zero'); v = o === '*' ? v * r : v / r; } return v; };
    const add = () => { let v = mul(); while (peek() === '+' || peek() === '-') { const o = next().t, r = mul(); v = o === '+' ? v + r : v - r; } return v; };
    try { const v = add(); if (i < toks.length) fail(`Unexpected "${toks[i].v != null ? toks[i].v : toks[i].t}"`); if (!isFinite(v)) fail('The result is not a number'); return { value: v, error: '' }; }
    catch (e) { return { value: 0, error: e.message }; }
  };
  C.formula = function (expr, vars = {}) {
    // older formulas (assembly parts) only know H, D, W: every unknown name counts as 0 there
    const v = Object.assign({ Q: 0, A: 0, L: 0, P: 0, H: 0, D: 0, W: 0, N: 0, F: 1 }, vars);
    return C.formulaCheck(expr, v).value;
  };
  /** What a quantity formula can use, with a line's values. */
  C.VARS = [
    ['Q', 'Quantity from the takeoff (or the typed quantity)'], ['A', 'Area (SF): measured area, or wall area for linear with a height'],
    ['L', 'Length (LF): measured length; for an area, area / depth (a countertop run)'], ['P', 'Perimeter (LF) of measured areas'],
    ['H', 'Height (ft) of the condition'], ['D', 'Depth (ft) of the condition'], ['W', 'Width (ft) of the condition'],
    ['N', 'Number of pieces measured (runs, areas or counts)'], ['F', 'The assembly factor of this line'],
  ];
  /** The values a line's formula sees. */
  C.lineVars = function (line, cache) {
    const out = { Q: num(line.qty), A: 0, L: 0, P: 0, H: 0, D: 0, W: 0, N: 0, F: 1 };
    const cond = line.link && line.link.condId && BD.db.get('conditions', line.link.condId);
    if (!cond) return out;
    const q = cache ? (cache[cond.id] || (cache[cond.id] = C.condQty(cond))) : C.condQty(cond);
    const H = num(cond.height), D = num(cond.depth), W = num(cond.width);
    out.H = H; out.D = D; out.W = W; out.N = q.items || 0;
    out.F = C.formula(line.link.factor == null ? 1 : line.link.factor, { H, D, W });
    out.Q = line.link.field === 'wall' ? (q.wall || 0) : line.link.field === 'perim' ? (q.perim || 0) : q.qty;
    if (cond.type === 'linear') { out.L = q.qty; out.A = q.wall || 0; }
    else if (cond.type === 'area') { out.A = q.qty; out.P = q.perim || 0; out.L = D ? q.qty / D : 0; }
    else if (cond.type === 'count' || cond.type === 'each') out.N = q.qty;
    else if (cond.type === 'volume') { out.A = D ? q.qty * 27 / D : 0; }
    return out;
  };
  /** Ready-made formulas (the Formulation tab offers these). */
  C.PRESETS = [
    { label: 'Takeoff quantity as measured', f: 'Q', unit: '' },
    { label: 'Add 10% overage', f: 'Q * 1.10', unit: '' },
    { label: 'Both faces (x2)', f: 'Q * 2', unit: '' },
    { label: 'Countertop run length', f: 'L', unit: 'LF' },
    { label: 'Front edge + 2 exposed ends per top', f: 'L + 2 * D * N', unit: 'LF' },
    { label: 'All edges (perimeter)', f: 'P', unit: 'LF' },
    { label: 'Backsplash 4" high', f: 'L * 4"', unit: 'SF' },
    { label: 'Backsplash 4" + 2 side splashes per top', f: '(L + 2 * D * N) * 4"', unit: 'SF' },
    { label: 'Full-height backsplash 18"', f: 'L * 18"', unit: 'SF' },
    { label: 'Countertop with backsplash (SF)', f: 'A + L * 4"', unit: 'SF' },
    { label: 'Cutouts / pieces (each)', f: 'N', unit: 'EA' },
    { label: '4x8 sheets', f: 'ceil(Q / 32)', unit: 'EA' },
    { label: 'Wall area, both sides', f: 'L * H * 2', unit: 'SF' },
  ];

  // ---------------------------------------------------------------- takeoff quantities
  /** Quantities of one condition: {qty, unit, wall, count, sheets:{sheet: qty}, items} */
  C.condQty = function (cond) {
    const ms = BD.db.by('measures', 'condId', cond.id).filter(m => !m.superseded);
    const t = BD.ref.condType(cond.type);
    let qty = 0; const sheets = {};
    for (const m of ms) {
      const v = C.toUnit(m.value, m.unit, t.unit, cond);
      qty += v;
      const k = m.sheet || ('p' + (m.page + 1));
      sheets[k] = (sheets[k] || 0) + v;
    }
    if (cond.type === 'each' || cond.manual) qty += num(cond.manualQty);
    const out = { qty: BD.round(qty, 3), unit: t.unit, items: ms.length, sheets };
    if (cond.type === 'linear' && num(cond.height)) out.wall = BD.round(qty * num(cond.height), 2);
    if (cond.type === 'area') out.perim = BD.round(BD.sum(ms, m => m.perim || 0), 2);
    return out;
  };
  /** Engine units to the condition's unit. Engine values: ft, sq ft, cu ft, count, in, m... */
  C.toUnit = function (v, unit, want) {
    v = num(v); const u = String(unit || '').toLowerCase().replace(/\s+/g, ' ').trim();
    if (want === 'EA') return u === 'count' || !u ? (v || 1) : v;
    const lin = { 'ft': 1, "'": 1, 'in': 1 / 12, '"': 1 / 12, 'm': 3.28084, 'mm': 0.00328084, 'cm': 0.0328084, 'yd': 3, 'pt': 1 / 864 };
    const area = { 'sq ft': 1, 'ft²': 1, 'sf': 1, 'sq in': 1 / 144, 'in²': 1 / 144, 'sq m': 10.7639, 'm²': 10.7639, 'sq yd': 9 };
    const vol = { 'cu ft': 1, 'ft³': 1, 'cu yd': 27, 'cy': 27, 'cu m': 35.3147, 'm³': 35.3147, 'cu in': 1 / 1728 };
    if (want === 'LF') return v * (lin[u] != null ? lin[u] : 1);
    if (want === 'SF') return v * (area[u] != null ? area[u] : 1);
    if (want === 'CY') return v * (vol[u] != null ? vol[u] : 1) / 27;
    return v;
  };

  // ---------------------------------------------------------------- estimate lines
  /** The quantity of a line: linked to a condition (live) or typed. */
  C.lineQty = function (line, cache) {
    // a formula (Formulation tab) replaces the plain quantity: Q is what the takeoff gives
    if (line.formula && String(line.formula).trim()) return C.formulaCheck(line.formula, C.lineVars(line, cache)).value;
    if (line.link && line.link.condId) {
      const cond = BD.db.get('conditions', line.link.condId);
      if (!cond) return num(line.qty);
      const v = C.lineVars(line, cache);
      return v.Q * v.F;
    }
    return num(line.qty);
  };
  /** One line priced: {qty, q (with waste), mat, labHrs, lab, equip, sub, other, total} */
  C.line = function (line, est, cache) {
    const qty = C.lineQty(line, cache);
    const q = qty * (1 + num(line.waste) / 100);
    const rate = num(line.labRate) || num(est && est.laborRate) || BD.settings.get('labor_rate', BD.ref.LABOR_RATE);
    const mat = q * num(line.mat), labHrs = q * num(line.labHrs), lab = labHrs * rate, equip = q * num(line.equip), sub = q * num(line.sub), other = q * num(line.other);
    return { qty, q, mat, labHrs, lab, equip, sub, other, total: mat + lab + equip + sub + other, rate };
  };
  /** The whole estimate: lines priced, grouped and marked up. */
  C.estimate = function (est) {
    const cache = {};
    const lines = (est.lines || []).map(l => Object.assign({ l }, C.line(l, est, cache)));
    const base = lines.filter(x => !x.l.alt && !x.l.excluded);
    const sumOf = (list, k) => BD.sum(list, x => x[k]);
    const direct = { mat: sumOf(base, 'mat'), lab: sumOf(base, 'lab'), labHrs: sumOf(base, 'labHrs'), equip: sumOf(base, 'equip'), sub: sumOf(base, 'sub'), other: sumOf(base, 'other') };
    direct.total = direct.mat + direct.lab + direct.equip + direct.sub + direct.other;
    const m = Object.assign({ taxPct: 0, overheadPct: 10, profitPct: 10, contingencyPct: 0, bondPct: 0, insurancePct: 0, escalationPct: 0 }, est.markups || {});
    const tax = direct.mat * num(m.taxPct) / 100;
    const escalation = (direct.total) * num(m.escalationPct) / 100;
    const contingency = (direct.total + tax + escalation) * num(m.contingencyPct) / 100;
    const cost = direct.total + tax + escalation + contingency;
    const overhead = cost * num(m.overheadPct) / 100;
    const profit = (cost + overhead) * num(m.profitPct) / 100;
    const sub1 = cost + overhead + profit;
    const insurance = sub1 * num(m.insurancePct) / 100;
    const bond = (sub1 + insurance) * num(m.bondPct) / 100;
    const total = sub1 + insurance + bond;
    const factor = direct.total ? total / direct.total : 1;          // how much the markups add to every direct dollar
    // groups (CSI division by default)
    const groups = {};
    for (const x of base) { const g = x.l.group || '00'; (groups[g] = groups[g] || { code: g, total: 0, lines: 0 }); groups[g].total += x.total; groups[g].lines++; }
    for (const g of Object.values(groups)) g.sell = g.total * factor;
    // alternates priced with the same markups
    const alts = (est.alternates || []).map(a => {
      const ls = lines.filter(x => x.l.alt === a.id);
      const d = sumOf(ls, 'total');
      const sell = d * factor * (a.type === 'deduct' ? -1 : 1);
      return Object.assign({}, a, { direct: d, sell });
    });
    const allowances = sumOf(base.filter(x => x.l.allowance), 'total');
    return { lines, direct, tax, escalation, contingency, cost, overhead, profit, insurance, bond, total, factor, groups, alts, allowances, markups: m, margin: total ? (total - direct.total - tax) / total * 100 : 0 };
  };

  /** Difference between two estimate versions, line by line (matched by line id, then code + description). */
  C.diff = function (a, b) {
    const ra = C.estimate(a), rb = C.estimate(b);
    const key = x => x.l.srcId || x.l.id;
    const ma = new Map(ra.lines.map(x => [key(x), x])), mb = new Map(rb.lines.map(x => [key(x), x]));
    const rows = [];
    for (const [k, xb] of mb) {
      const xa = ma.get(k);
      if (!xa) rows.push({ kind: 'added', desc: xb.l.desc, group: xb.l.group, qa: 0, qb: xb.qty, ta: 0, tb: xb.total, unit: xb.l.unit });
      else if (Math.abs(xa.total - xb.total) > 0.005 || Math.abs(xa.qty - xb.qty) > 0.0005) rows.push({ kind: 'changed', desc: xb.l.desc, group: xb.l.group, qa: xa.qty, qb: xb.qty, ta: xa.total, tb: xb.total, unit: xb.l.unit });
    }
    for (const [k, xa] of ma) if (!mb.has(k)) rows.push({ kind: 'removed', desc: xa.l.desc, group: xa.l.group, qa: xa.qty, qb: 0, ta: xa.total, tb: 0, unit: xa.l.unit });
    rows.sort((x, y) => BD.cmp(x.group, y.group) || BD.cmp(x.desc, y.desc));
    return { rows, totalA: ra.total, totalB: rb.total, delta: rb.total - ra.total };
  };

  // ---------------------------------------------------------------- bid leveling
  /** A quote leveled against the package's scope: base + plugs for scope it leaves out + adjustments. */
  C.level = function (pkg, quote) {
    const scope = pkg.scope || [];
    let plugs = 0; const missing = [];
    scope.forEach((s, i) => {
      const st = (quote.scope || {})[i];
      if (st === 'excluded' || st === 'missing' || st == null || st === '') { plugs += num(s.plug); missing.push(s.text); }
    });
    const adj = BD.sum(quote.adjustments || [], a => a.amount);
    return { base: num(quote.amount), plugs, adj, leveled: num(quote.amount) + plugs + adj, missing };
  };
  /** The leveled quotes of a package, lowest first. */
  C.leveling = function (pkg) {
    return (pkg.quotes || []).filter(q => num(q.amount) > 0).map(q => Object.assign({ q }, C.level(pkg, q))).sort((a, b) => a.leveled - b.leveled);
  };

  // ---------------------------------------------------------------- go / no-go
  C.gonogo = function (scores = {}) {
    let total = 0, any = false;
    for (const c of BD.ref.GONOGO) { const s = num(scores[c.id]); if (s) any = true; total += (Math.max(0, Math.min(5, s)) / 5) * c.w; }
    const t = Math.round(total);
    return { total: any ? t : null, decision: !any ? '' : t >= 65 ? 'Go' : t >= 45 ? 'Review' : 'No go' };
  };

  // ---------------------------------------------------------------- vendor compliance
  C.docStatus = function (d) {
    if (!d.expires) return d.type && BD.ref.compType(d.type).insurance ? 'review' : 'valid';
    const n = BD.daysUntil(d.expires);
    return n < 0 ? 'expired' : n <= 30 ? 'expiring' : 'valid';
  };
  /** A vendor against the company's requirements: {score 0-100, status, items:[{req, ok, why, doc}]} */
  C.compliance = function (vendor) {
    if (vendor.blocked) return { score: 0, status: 'blocked', items: [] };
    const reqs = BD.settings.get('requirements', BD.ref.DEFAULT_REQUIREMENTS);
    const docs = BD.db.by('compliance', 'vendorId', vendor.id);
    const items = reqs.map(r => {
      const cands = docs.filter(d => d.type === r.type).sort((a, b) => BD.cmp(b.expires || '', a.expires || ''));
      const d = cands[0];
      if (!d) return { req: r, ok: false, why: 'Missing' };
      const st = C.docStatus(d);
      if (st === 'expired') return { req: r, ok: false, why: 'Expired ' + BD.fmt.date(d.expires), doc: d };
      if (r.min && num(d.limit) && num(d.limit) < r.min) return { req: r, ok: false, why: 'Limit ' + BD.fmt.k(d.limit) + ' below ' + BD.fmt.k(r.min), doc: d };
      if (r.emrMax && num(d.emr) > r.emrMax) return { req: r, ok: false, why: 'EMR ' + d.emr + ' above ' + r.emrMax, doc: d };
      return { req: r, ok: true, why: st === 'expiring' ? 'Expires ' + BD.fmt.date(d.expires) : 'OK', warn: st === 'expiring', doc: d };
    });
    const ok = items.filter(i => i.ok).length;
    const score = reqs.length ? Math.round(ok / reqs.length * 100) : 100;
    const status = score === 100 ? (items.some(i => i.warn) ? 'expiring' : 'compliant') : ok === 0 && !docs.length ? 'pending' : 'non-compliant';
    return { score, status, items };
  };
})();
