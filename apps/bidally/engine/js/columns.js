/* Guava PDF - columns of your own on a takeoff.
 *
 * A measured quantity is rarely the number anybody wants. What an estimator wants is the quantity
 * plus waste, times a rate, with a line for labour and a line for material - and every firm works
 * those out slightly differently. So rather than guess at a set of columns, Guava PDF lets a firm
 * write its own and keep them.
 *
 * A column is one of four sorts:
 *
 *   measured   the quantity off the drawing. Always there, never edited: it is what was measured.
 *   number     a figure you type once for the whole column - a waste allowance, a markup.
 *   rate       a figure you type per group. This is the rate table: base cabinet at 185 a foot,
 *              countertop at 62 a square foot. It lives with the job, because rates do.
 *   formula    worked out from the other columns, by name.
 *
 * A formula is read by the same engine that works out PDF form fields (js/form_calc.js), so there
 * is one expression language in Guava PDF rather than two that drift apart. It is a real parser,
 * not the browser's own eval, so a formula in a file somebody sent cannot run code.
 *
 *     Qty * (1 + Waste / 100) * Rate
 *     ROUND(Qty * Rate, 2)
 *     IF(Qty > 100, Qty * Rate * 0.9, Qty * Rate)
 *
 * Column names are used as they are written, spaces and all, so a formula reads like a sentence
 * somebody would say out loud. Columns are worked out in the order their formulas need, not the
 * order they appear, so a column may refer to one further down the table. A formula that refers to
 * itself, or to something that refers back to it, is refused when you write it rather than left to
 * loop - and a name that is not a column says so instead of quietly counting as zero.
 *
 * The columns travel: they are on the takeoff panel, in the Word, Excel and CSV reports, in the
 * Quantity Link workbook, and in the Exchange takeoff payload - so whatever reads the data gets the
 * firm's own numbers, not just the raw quantity.
 */
(function () {
  'use strict';
  const GP = window.GP, tr = GP.tr;
  const C = GP.columns = {};
  const S = () => GP.settings;
  const SETS = 'takeoff_column_sets';
  const USE = 'takeoff_column_set';

  C.KINDS = () => [
    ['measured', tr('what was measured')],
    ['number', tr('a figure for the whole column')],
    ['rate', tr('a figure for each group')],
    ['formula', tr('worked out from the other columns')],
  ];

  /* What a column may be called.
   *
   * A formula refers to a column by its name, so the name has to be something the formula engine
   * can read as a name. Most of it is free - spaces, hyphens and dots are all fine, so "Unit cost"
   * and "Labour-hours" read as they should - but a character that means something in arithmetic
   * cannot also be part of a name: a column called "Waste %" inside "Qty * (1 + Waste % / 100)"
   * leaves the engine reading a modulo, and the formula quietly comes out wrong. Those names are
   * refused as they are typed, with the reason, rather than becoming a nonsense estimate later. */
  const BAD_CHARS = /[%*\/+^(),;<>=?!&|"'`\[\]{}#$@~\\]/;
  C.nameProblem = function (name, cols, me) {
    const n = String(name || '').trim();
    if (!n) return tr('A column needs a name.');
    if (n.length > 40) return tr('That name is too long for a formula to read comfortably.');
    if (!/^[A-Za-z_]/.test(n)) return tr('A column name has to start with a letter.');
    const bad = n.match(BAD_CHARS);
    if (bad) return tr('A column name cannot contain {c} - a formula would read it as arithmetic. Spaces, hyphens, dots and digits are all fine.').replace('{c}', bad[0]);
    if (['qty', 'count', 'page'].includes(n.toLowerCase())) return tr('{n} is already the name of a figure every formula can use.').replace('{n}', n);
    if (FN_NAMES.has(n.toLowerCase())) return tr('{n} is the name of a function, so it cannot also be a column.').replace('{n}', n);
    if ((cols || []).some(c => c !== me && String(c.name).trim().toLowerCase() === n.toLowerCase())) return tr('There is already a column called {n}.').replace('{n}', n);
    return '';
  };

  /** The columns a millwork estimate usually wants, as a starting point to change. */
  C.starter = () => ({
    id: 'estimate',
    name: tr('Estimate'),
    columns: [
      { id: 'c_waste', name: tr('Waste percent'), kind: 'number', value: 10, decimals: 0, total: 'none' },
      { id: 'c_net', name: tr('Net'), kind: 'formula', formula: 'Qty * (1 + ' + tr('Waste percent') + ' / 100)', decimals: 2, total: 'sum' },
      { id: 'c_rate', name: tr('Rate'), kind: 'rate', value: 0, decimals: 2, total: 'none' },
      { id: 'c_cost', name: tr('Cost'), kind: 'formula', formula: 'ROUND(' + tr('Net') + ' * ' + tr('Rate') + ', 2)', decimals: 2, total: 'sum' },
    ],
  });

  // ---- the sets a firm keeps ----
  C.sets = function () {
    let all = S().get(SETS, null);
    if (!Array.isArray(all)) { all = [C.starter()]; S().set(SETS, all); }
    return all.filter(s => s && s.id);
  };
  C.set = function (id) {
    const all = C.sets();
    return all.find(s => s.id === (id || S().get(USE, ''))) || all[0] || C.starter();
  };
  C.useSet = id => S().set(USE, id);
  C.saveSet = function (set) {
    const all = C.sets().filter(s => s.id !== set.id);
    all.push(set);
    S().set(SETS, all);
    return set;
  };
  C.removeSet = id => S().set(SETS, C.sets().filter(s => s.id !== id));
  C.newId = () => 'c_' + Math.random().toString(36).slice(2, 8);

  /** Which columns are in play, with the measured quantity always first and never editable. */
  C.of = function (setOrId) {
    const set = typeof setOrId === 'string' || setOrId == null ? C.set(setOrId) : setOrId;
    const cols = (set.columns || []).filter(c => c && c.name && c.kind !== 'measured');
    return [{ id: 'qty', name: 'Qty', kind: 'measured', decimals: 2, total: 'sum', fixed: true }].concat(cols);
  };

  // ---- the rates, which belong to the job ----
  /** Rates are per group and per column, and live with the document: a rate is a price for this
   *  job, not a setting on this computer. They are kept in the PDF, so they come back with it. */
  C.rates = function (doc) {
    const r = (doc && doc.meta && doc.meta().rates) || {};
    return r && typeof r === 'object' ? r : {};
  };
  C.rate = function (doc, group, colId) {
    const r = C.rates(doc)[String(group || '')];
    const v = r ? r[colId] : undefined;
    return v === undefined ? null : GP.formCalc.number(v);
  };
  C.setRate = function (doc, group, colId, value) {
    if (!doc) return;
    const all = Object.assign({}, C.rates(doc));
    const g = Object.assign({}, all[String(group || '')] || {});
    if (value === null || value === '' || value === undefined) delete g[colId];
    else g[colId] = GP.formCalc.number(value);
    all[String(group || '')] = g;
    doc.setMeta('rates', all);
    return all;
  };

  // ---- working them out ----
  /** The order to work the columns out in, so a formula may refer to a column further down.
   *  Returns { order, cycle } - `cycle` naming the columns that refer round in a circle. */
  C.order = function (cols) {
    const byName = new Map(cols.map(c => [c.name.trim().toLowerCase(), c]));
    const needs = c => {
      if (c.kind !== 'formula') return [];
      const out = [];
      for (const m of String(c.formula || '').matchAll(/[A-Za-z_][A-Za-z0-9_.\-% ]*/g)) {
        const n = m[0].trim().toLowerCase();
        if (FN_NAMES.has(n)) continue;
        const other = byName.get(n);
        if (other && other !== c) out.push(other);
      }
      return out;
    };
    const order = [], state = new Map();
    let cycle = null;
    const walk = (c, trail) => {
      const st = state.get(c);
      if (st === 'done') return;
      if (st === 'going') { cycle = trail.concat(c).map(x => x.name); return; }
      state.set(c, 'going');
      for (const d of needs(c)) { if (cycle) break; walk(d, trail.concat(c)); }
      state.set(c, 'done');
      order.push(c);
    };
    for (const c of cols) { if (!cycle) walk(c, []); }
    return { order: cycle ? cols.slice() : order, cycle };
  };
  const FN_NAMES = new Set(['sum', 'avg', 'min', 'max', 'round', 'abs', 'count', 'if']);

  /**
   * Work out every column for one takeoff row.
   * @param {object} row   { group, qty, unit, n, page, sheet }
   * @param {Array}  cols  from C.of()
   * @param {object} doc   for the per-group rates
   * @returns {object} { values: {id: number}, errors: {id: string} }
   */
  C.forRow = function (row, cols, doc) {
    const values = {}, errors = {};
    // the same number the rest of Guava PDF reports, without the floating-point tail
    const q = +GP.formCalc.number(row.qty).toFixed(6);
    const vals = { Qty: q, Count: GP.formCalc.number(row.n), Page: GP.formCalc.number(row.page) + 1 };
    const { order, cycle } = C.order(cols);
    const byName = new Map(cols.map(c => [c.name.trim().toLowerCase(), c]));
    const broken = new Set();
    const put = (c, v) => { values[c.id] = v; vals[c.name] = v; vals[c.name.trim()] = v; };
    for (const c of order) {
      // a circle spoils the formulas that are in it; the quantity off the drawing, a figure typed
      // in and a rate are all still perfectly good, so they are left alone
      if (cycle && c.kind === 'formula') {
        errors[c.id] = tr('These columns refer round in a circle: {names}').replace('{names}', cycle.join(' \u2192 '));
        values[c.id] = null; broken.add(c.id); continue;
      }
      if (c.kind === 'measured') { put(c, q); continue; }
      if (c.kind === 'number') { put(c, GP.formCalc.number(c.value)); continue; }
      if (c.kind === 'rate') {
        const r = C.rate(doc, row.group, c.id);
        put(c, r === null ? GP.formCalc.number(c.value) : r);
        continue;
      }
      // A formula built on a column that could not be worked out is not worked out either. An
      // estimate showing a confident 0.00 where the sum actually failed is the worst thing this
      // could do, because somebody would quote it.
      const on = [];
      for (const m of String(c.formula || '').matchAll(/[A-Za-z_][A-Za-z0-9_.\- ]*/g)) {
        const other = byName.get(m[0].trim().toLowerCase());
        if (other && other !== c && broken.has(other.id)) on.push(other.name);
      }
      if (on.length) {
        errors[c.id] = tr('This needs {names}, which could not be worked out.').replace('{names}', [...new Set(on)].join(', '));
        values[c.id] = null; broken.add(c.id);
        continue;
      }
      try {
        const v = GP.formCalc.evaluate(c.formula || '0', vals, { strict: true });
        if (!isFinite(v)) throw new Error(tr('that does not come out as a number'));
        put(c, v);
      } catch (e) {
        errors[c.id] = String(e.message || e);
        values[c.id] = null; broken.add(c.id);
      }
    }
    return { values, errors, broken: [...broken] };
  };

  /** Every row with its columns worked out, and the totals under them.
   *  @returns { cols, rows, totals, errors, cycle } */
  C.table = function (doc, page, setId) {
    const cols = C.of(setId);
    const t = GP.takeoff.totals(doc, page);
    const rows = [];
    const errors = {};
    let cycle = null;
    for (const g of t.values) {
      const row = { group: g.label, qty: g.total, unit: g.unit, n: g.n, page: page == null ? -1 : page, kind: g.kind || '', marks: g.marks || [] };
      const r = C.forRow(row, cols, doc);
      Object.assign(errors, r.errors);
      if (!cycle) { const o = C.order(cols); cycle = o.cycle; }
      rows.push(Object.assign(row, { values: r.values }));
    }
    // counts are quantities too: a count group is a row with its number as the quantity
    for (const g of t.counts) {
      const row = { group: g.group, qty: g.n, unit: 'count', n: g.n, page: page == null ? -1 : page, kind: 'm_count', marks: g.marks || [] };
      const r = C.forRow(row, cols, doc);
      Object.assign(errors, r.errors);
      rows.push(Object.assign(row, { values: r.values }));
    }
    const totals = {};
    for (const c of cols) {
      if (c.total !== 'sum') continue;
      // a sum across mixed units means nothing, and neither does a sum with a hole in it
      const units = new Set(rows.map(r => (c.kind === 'measured' ? r.unit : '')));
      const holed = rows.some(r => r.values[c.id] == null);
      totals[c.id] = ((units.size > 1 && c.kind === 'measured') || holed)
        ? null
        : +rows.reduce((s, r) => s + (r.values[c.id] || 0), 0).toFixed(6);
    }
    return { cols, rows, totals, errors, cycle };
  };

  // a figure that could not be worked out shows as a dash, never as 0.00: a nought in a Cost
  // column is a quote somebody might send
  C.NONE = '\u2014';
  const dp = (v, c) => (v == null ? C.NONE : new Intl.NumberFormat('en-US', { maximumFractionDigits: c == null ? 2 : c, minimumFractionDigits: c == null ? 2 : c }).format(v));
  C.show = dp;

  /** The table as rows for a report, a spreadsheet or the clipboard. */
  C.rows = function (doc, page, setId) {
    const t = C.table(doc, page, setId);
    const head = [tr('Group'), tr('Unit'), tr('Items')].concat(t.cols.map(c => c.name));
    const body = t.rows.map(r => [r.group, r.unit, r.n].concat(t.cols.map(c => dp(r.values[c.id], c.decimals))));
    const foot = [tr('Total'), '', ''].concat(t.cols.map(c => (c.total !== 'sum' ? '' : dp(t.totals[c.id], c.decimals))));
    return { head, body, foot, all: [head].concat(body).concat([foot]), table: t };
  };

  /** Check a formula before it is kept: an unknown name or a circle is told to the person who
   *  wrote it, there and then, rather than turning into a zero in an estimate. */
  C.checkFormula = function (formula, cols, me) {
    const others = cols.filter(c => c !== me);
    const vals = { Qty: 1, Count: 1, Page: 1 };
    for (const c of others) { vals[c.name] = 1; vals[c.name.trim()] = 1; }
    try { GP.formCalc.evaluate(formula || '0', vals, { strict: true }); }
    catch (e) { return String(e.message || e); }
    const probe = others.concat([Object.assign({}, me, { kind: 'formula', formula })]);
    const { cycle } = C.order(probe);
    if (cycle) return tr('These columns refer round in a circle: {names}').replace('{names}', cycle.join(' → '));
    return '';
  };

  /** The names a formula may use, for showing somebody writing one. */
  C.names = cols => ['Qty', 'Count', 'Page'].concat(cols.filter(c => c.kind !== 'measured').map(c => c.name));
})();
