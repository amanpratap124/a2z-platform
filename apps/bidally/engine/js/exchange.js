/* Guava Exchange - getting work into and out of Guava PDF as data.
 *
 * A markup drawn on a drawing is worth more than ink. The length of a run of base cabinet, the
 * sheet it is on, who measured it and when: that is an estimate waiting to happen, and it should
 * not have to be read off a picture by a person with a calculator. So everything Guava PDF knows
 * about a job can leave as data and come back as data, in one documented shape, and that shape is
 * a plain file. It needs no server, no account and no other program: write it to a folder, email
 * it, put it on a stick. When Bidally or Submittal Hub or the field app is ready, there is nothing
 * to build on this side - they read the file.
 *
 * Every file is the same envelope with one of several payloads inside:
 *
 *   { "gpx": 1,                      the format's version: a reader checks this first
 *     "kind": "takeoff",             which payload follows
 *     "made": "2026-11-17T09:12:00Z",
 *     "by":      { app, version, user, org },
 *     "project": { name, number, client },
 *     "source":  { file, pages, sheets },
 *     ...the payload named by `kind` }
 *
 * The seven kinds, and what each is for:
 *
 *   sheets      a drawing set: every sheet with its number, title, revision and discipline.
 *   markups     markups as data - geometry, text, author, status, and a measurement where there is
 *               one - so another program can read, total or draw them.
 *   takeoff     measurements as takeoff lines, with totals by type and group. What an estimate is
 *               built from.
 *   revision    what changed between two revisions of a set, sheet by sheet, with the quantities
 *               that moved and by how much.
 *   compliance  a check of shop drawings against a standard and the project specification: what
 *               was looked at, what passed, and what did not.
 *   submittal   an approved package: the sheets, the transmittal, and a manifest naming it all.
 *   field       a set for working away from the office, with its markups, to be carried offline.
 *
 * Writing is always allowed. Reading is careful: a file is somebody else's data, so every field is
 * checked, anything unknown is ignored rather than trusted, and a file that cannot be read says
 * what is wrong with it rather than half-importing itself.
 *
 * The full written reference is in docs/EXCHANGE.md, so a program can be built against this
 * without reading any of Guava PDF's code.
 */
(function () {
  'use strict';
  const GP = window.GP, tr = GP.tr;
  const X = GP.exchange = {};
  const A = () => GP.annotations;

  X.VERSION = 1;
  X.KINDS = ['sheets', 'markups', 'takeoff', 'revision', 'compliance', 'submittal', 'field'];
  X.EXT = '.gpx.json';

  // ---- the envelope ----
  /** Everything a reader needs to know where a file came from, before the payload. */
  X.envelope = function (kind, doc, extra) {
    const lic = (GP.license && GP.license.current) || {};
    const acct = (GP.account && GP.account.info && GP.account.info()) || {};
    return Object.assign({
      gpx: X.VERSION,
      kind,
      made: new Date().toISOString(),
      by: {
        app: 'Guava PDF',
        version: GP.VERSION,
        user: acct.name || lic.name || GP.author() || '',
        email: acct.email || lic.email || '',
        org: acct.org || lic.org || '',
      },
      project: X.project(doc),
      source: doc ? {
        file: doc.name || '',
        pages: doc.pageCount || 0,
        opened: doc.path || '',
      } : null,
    }, extra || {});
  };

  /** What the job is called. Kept with the document so it travels with it, and asked for once. */
  X.project = function (doc) {
    const p = (doc && doc.meta && doc.meta().project) || GP.settings.get('project', null) || {};
    return { name: p.name || '', number: p.number || '', client: p.client || '' };
  };
  X.setProject = function (doc, p) {
    const clean = { name: String(p.name || '').slice(0, 200), number: String(p.number || '').slice(0, 80), client: String(p.client || '').slice(0, 200) };
    if (doc) doc.setMeta('project', clean);      // in the file, so it comes back with it
    GP.settings.set('project', clean);           // and the next set from the same job starts filled in
    return clean;
  };

  /** Read an envelope without trusting it. Returns {ok, kind, env} or {error}. */
  X.read = function (text) {
    let j;
    try { j = typeof text === 'string' ? JSON.parse(text) : text; }
    catch (e) { return { error: tr('That file is not readable as Guava Exchange data.') }; }
    if (!j || typeof j !== 'object') return { error: tr('That file is not readable as Guava Exchange data.') };
    if (j.gpx == null) return { error: tr('That is not a Guava Exchange file (it has no gpx version).') };
    if (!(j.gpx <= X.VERSION)) return { error: tr('That file was written by a newer Guava PDF ({v}). Update Guava PDF to read it.').replace('{v}', j.gpx) };
    if (!X.KINDS.includes(j.kind)) return { error: tr('Guava PDF does not know what kind of data "{k}" is.').replace('{k}', String(j.kind).slice(0, 40)) };
    return { ok: true, kind: j.kind, env: j };
  };

  // ---- small helpers, shared by every kind ----
  const num = (v, d = 0) => (typeof v === 'number' && isFinite(v) ? v : d);
  const str = (v, max = 400) => String(v == null ? '' : v).slice(0, max);
  const pt = p => (Array.isArray(p) && p.length >= 2 ? [num(p[0]), num(p[1])] : null);
  const pts = a => (Array.isArray(a) ? a.map(pt).filter(Boolean) : null);
  const rect = r => (Array.isArray(r) && r.length === 4 ? r.map(v => num(v)) : null);
  X._num = num; X._str = str;

  // the sheet number as the rest of the app reads it, so an exported line names the sheet the same
  // way the markups list and the reports do
  const sheetOf = (doc, i) => { try { const s = GP.sheetLinks.sheetNumber(doc, i); return s ? s.name : ''; } catch (e) { return ''; } };
  X.sheetOf = sheetOf;

  // ---------------------------------------------------------------- sheets
  /** A drawing set as data: every sheet with its number, title, revision and discipline. */
  X.sheets = function (doc, set) {
    const list = [];
    if (set && Array.isArray(set.sheets)) {
      for (const s of set.sheets) list.push({
        id: str(s.id, 120), file: str(s.file, 200), page: num(s.page), number: str(s.number, 60),
        title: str(s.title, 300), rev: str(s.rev, 40), discipline: str(s.discipline, 40), current: s.current !== false,
      });
    } else if (doc) {
      for (let i = 0; i < doc.pageCount; i++) {
        const t = (GP.sets && GP.sets.readTags) ? GP.sets.readTags(doc, i, null, doc.name) : {};
        list.push({
          id: (doc.name || 'doc') + '#' + i, file: str(doc.name, 200), page: i,
          number: str(t.number, 60), title: str(t.title, 300), rev: str(t.rev, 40),
          discipline: (GP.sets && GP.sets.discipline) ? str(GP.sets.discipline(t.number), 40) : '', current: true,
        });
      }
    }
    return Object.assign(X.envelope('sheets', doc), { sheets: list });
  };

  /** Read a sheet list back. Used to name the pages of a set somebody else split. */
  X.readSheets = function (env) {
    const out = [];
    for (const s of (env.sheets || [])) {
      if (!s || typeof s !== 'object') continue;
      out.push({
        id: str(s.id, 120), file: str(s.file, 200), page: num(s.page), number: str(s.number, 60),
        title: str(s.title, 300), rev: str(s.rev, 40), discipline: str(s.discipline, 40), current: s.current !== false,
      });
    }
    return out;
  };

  // ---------------------------------------------------------------- markups
  /** One markup, as data. Everything needed to total it, list it, or draw it again. */
  X.markupOut = function (doc, m) {
    const isM = A().isMeasure(m.kind);
    const o = {
      id: str(m.id, 80), page: num(m.page), sheet: sheetOf(doc, m.page),
      kind: str(m.kind, 40), label: str((A().LABELS || {})[m.kind] || m.kind, 80),
      text: str(m.text, 4000),
      author: str(m.author, 120), created: str(m.created, 40), modified: str(m.modified, 40),
      status: str(m.status, 60), locked: !!m.locked,
      layer: str(m.layer || (m.props || {}).layer, 80), space: '',
      geometry: {
        rect: rect(m.rect), points: pts(m.pts),
        strokes: Array.isArray(m.strokes) ? m.strokes.map(pts).filter(Boolean) : null,
        quads: Array.isArray(m.quads) ? m.quads.map(q => (Array.isArray(q) ? q.map(v => num(v)) : null)).filter(Boolean) : null,
      },
      style: Object.assign({}, m.props || {}),
    };
    try { if (GP.spaces) o.space = str(GP.spaces.nameAt(doc, m), 120); } catch (e) { }
    if (isM) {
      try {
        const sc = doc.scaleFor(m);
        const [val, unit] = GP.measure.rawValues(m.kind, m.pts, sc, m.props);
        o.measure = {
          value: +(+val).toFixed(6), unit: str(unit, 20),
          text: str(GP.measure.measureText(m.kind, m.pts, sc, (m.props || {}).group, m.props), 200).replace(/\n/g, '; '),
          scale: str(sc.label, 60), group: str((m.props || {}).group, 120),
        };
      } catch (e) { }
    }
    return o;
  };

  X.markups = function (doc, pages) {
    const list = [];
    for (const m of doc.allMarkups()) {
      if (pages && !pages.includes(m.page)) continue;
      list.push(X.markupOut(doc, m));
    }
    list.sort((a, b) => a.page - b.page || String(a.created).localeCompare(String(b.created)));
    return Object.assign(X.envelope('markups', doc), { markups: list });
  };

  /** Turn read data back into a markup this copy of Guava PDF can draw and measure.
   *  Nothing from the file is trusted: the kind must be one Guava PDF knows, the geometry is read
   *  number by number, and the style starts from this copy's own defaults so a file cannot carry
   *  in anything strange. */
  X.markupIn = function (o, pageShift) {
    if (!o || typeof o !== 'object') return null;
    const kind = str(o.kind, 40);
    if (!A().DEFAULTS[kind] && !A().isMeasure(kind)) return null;
    const page = Math.max(0, num(o.page) + num(pageShift));
    const g = o.geometry || {};
    const geom = {};
    if (rect(g.rect)) geom.rect = rect(g.rect);
    if (pts(g.points) && pts(g.points).length) geom.pts = pts(g.points);
    if (Array.isArray(g.strokes)) { const s = g.strokes.map(pts).filter(x => x && x.length); if (s.length) geom.strokes = s; }
    if (Array.isArray(g.quads)) { const q = g.quads.map(x => (Array.isArray(x) ? x.map(v => num(v)) : null)).filter(Boolean); if (q.length) geom.quads = q; }
    if (!geom.rect && !geom.pts && !geom.strokes && !geom.quads) return null;     // nothing to draw
    const m = A().create(kind, page, geom);
    m.text = str(o.text, 4000);
    if (o.author) m.author = str(o.author, 120);
    if (o.created) m.created = str(o.created, 40);
    if (o.modified) m.modified = str(o.modified, 40);
    if (o.status) m.status = str(o.status, 60);
    // only the style keys this copy knows, and numbers where numbers belong
    const want = m.props, got = o.style || {};
    for (const k of Object.keys(want)) {
      if (!(k in got)) continue;
      const a = want[k], b = got[k];
      if (typeof a === 'number') want[k] = num(b, a);
      else if (typeof a === 'boolean') want[k] = !!b;
      else if (typeof a === 'string') want[k] = str(b, 200);
    }
    if (got.group) want.group = str(got.group, 120);
    if (o.layer) m.layer = str(o.layer, 80);
    return m;
  };

  /** Bring markups in. {added, skipped, pages} - and it is one undo step, so it can be taken back. */
  X.importMarkups = function (doc, env, opts = {}) {
    const list = Array.isArray(env.markups) ? env.markups : [];
    const shift = num(opts.pageShift);
    const made = [];
    let skipped = 0;
    for (const o of list) {
      const m = X.markupIn(o, shift);
      if (!m || m.page >= doc.pageCount) { skipped++; continue; }
      made.push(m);
    }
    if (made.length) {
      doc.pushUndo(tr('Import markups'));
      for (const m of made) doc.markups[m.page].push(m);
      doc.changed('markups');
    }
    return { added: made.length, skipped, pages: [...new Set(made.map(m => m.page))].sort((a, b) => a - b) };
  };

  // ---------------------------------------------------------------- takeoff
  /** Measurements as takeoff lines: one line per measurement, plus totals by type and group.
   *  This is the shape an estimate is built from, so the numbers are raw - a length in feet, an
   *  area in square feet - with the formatted text alongside for a person reading it. */
  X.takeoff = function (doc, pages) {
    const lines = [];
    for (const m of doc.allMarkups()) {
      if (!A().isMeasure(m.kind)) continue;
      if (pages && !pages.includes(m.page)) continue;
      if (m.kind === 'm_count' && !(m.pts || []).length) continue;
      let sc, val, unit;
      try { sc = doc.scaleFor(m); [val, unit] = GP.measure.rawValues(m.kind, m.pts, sc, m.props); }
      catch (e) { continue; }
      const p = m.props || {};
      lines.push({
        id: str(m.id, 80), page: num(m.page), sheet: sheetOf(doc, m.page),
        type: str(m.kind, 40), label: str((A().LABELS || {})[m.kind] || m.kind, 80),
        group: str(p.group, 120), space: (() => { try { return GP.spaces ? str(GP.spaces.nameAt(doc, m), 120) : ''; } catch (e) { return ''; } })(),
        value: +(+val).toFixed(6), unit: str(unit, 20),
        text: str(GP.measure.measureText(m.kind, m.pts, sc, p.group, p), 200).replace(/\n/g, '; '),
        scale: str(sc.label, 60), note: str(m.text, 1000),
        layer: str(m.layer || p.layer, 80), author: str(m.author, 120), created: str(m.created, 40),
        points: pts(m.pts),
      });
    }
    lines.sort((a, b) => a.page - b.page || a.type.localeCompare(b.type) || a.group.localeCompare(b.group));
    const env = Object.assign(X.envelope('takeoff', doc), { lines, totals: X.totals(lines) });
    // The firm's own columns, if it has set any up: what each one is and what it came out at, per
    // group. Whatever reads this gets the numbers the firm works to, not just the raw quantity.
    try {
      const C = GP.columns;
      const t = C.table(doc, pages && pages.length === 1 ? pages[0] : null);
      if (t.cols.length > 1) {
        env.columns = t.cols.map(c => ({
          id: c.id, name: c.name, kind: c.kind,
          formula: c.kind === 'formula' ? String(c.formula || '') : '',
          value: c.kind === 'number' ? GP.formCalc.number(c.value) : null,
          decimals: c.decimals == null ? 2 : c.decimals, totalled: c.total === 'sum',
        }));
        env.costed = t.rows.map(r => ({
          group: r.group, unit: r.unit, items: r.n,
          values: Object.fromEntries(t.cols.map(c => [c.id, r.values[c.id] == null ? null : +(+r.values[c.id]).toFixed(6)])),
        }));
        env.columnTotals = Object.fromEntries(t.cols.filter(c => c.total === 'sum').map(c => [c.id, t.totals[c.id] == null ? null : +(+t.totals[c.id]).toFixed(6)]));
        // keyed by column, so a reader knows which figure is void and why - never as a zero
        if (Object.keys(t.errors || {}).length) env.columnProblems = Object.assign({}, t.errors);
      }
    } catch (e) { /* no columns set up, or none that work: the raw takeoff still stands on its own */ }
    return env;
  };

  /** Totals by type, group and unit - the same arithmetic the takeoff panel shows. */
  X.totals = function (lines) {
    const by = new Map();
    for (const l of lines) {
      const k = l.type + '\u0000' + (l.group || '') + '\u0000' + l.unit;
      const t = by.get(k) || { type: l.type, label: l.label, group: l.group || '', unit: l.unit, items: 0, total: 0 };
      t.items++; t.total += l.value;
      by.set(k, t);
    }
    return [...by.values()].map(t => Object.assign(t, { total: +t.total.toFixed(6) }))
      .sort((a, b) => a.type.localeCompare(b.type) || a.group.localeCompare(b.group));
  };

  /** Read takeoff lines back - from Bidally, or from a file somebody edited in Excel. The lines
   *  that carry their points come back as measurements you can see on the sheet; the rest are
   *  numbers, and are reported as such rather than invented on the drawing. */
  X.importTakeoff = function (doc, env, opts = {}) {
    const list = Array.isArray(env.lines) ? env.lines : [];
    const shift = num(opts.pageShift);
    const made = [];
    let flat = 0;
    for (const l of list) {
      if (!l || typeof l !== 'object') continue;
      const kind = str(l.type, 40);
      const p = pts(l.points);
      if (!A().isMeasure(kind) || !p || p.length < 1) { flat++; continue; }
      const page = Math.max(0, num(l.page) + shift);
      if (page >= doc.pageCount) { flat++; continue; }
      const m = A().create(kind, page, { pts: p });
      if (l.group) m.props.group = str(l.group, 120);
      if (l.note) m.text = str(l.note, 1000);
      if (l.author) m.author = str(l.author, 120);
      made.push(m);
    }
    if (made.length) {
      doc.pushUndo(tr('Import takeoff'));
      for (const m of made) doc.markups[m.page].push(m);
      doc.changed('markups');
    }
    return { added: made.length, numbersOnly: flat, lines: list.length };
  };

  // ---- the rows a spreadsheet wants, alongside the data a program wants ----
  X.takeoffRows = function (env) {
    const head = ['Sheet', 'Page', 'Type', 'Group', 'Space', 'Value', 'Unit', 'Measurement', 'Scale', 'Note', 'Author', 'Created'];
    const rows = (env.lines || []).map(l => [l.sheet, l.page + 1, l.label || l.type, l.group, l.space, l.value, l.unit, l.text, l.scale, l.note, l.author, l.created]);
    return [head].concat(rows);
  };
  X.totalRows = function (env) {
    const head = ['Type', 'Group', 'Items', 'Total', 'Unit'];
    return [head].concat((env.totals || []).map(t => [t.label || t.type, t.group, t.items, t.total, t.unit]));
  };
  X.markupRows = function (env) {
    const head = ['Sheet', 'Page', 'Type', 'Comment', 'Measurement', 'Author', 'Date', 'Status', 'Layer', 'Space'];
    return [head].concat((env.markups || []).map(m => [m.sheet, m.page + 1, m.label || m.kind, m.text, (m.measure || {}).text || '', m.author, m.created, m.status, m.layer, m.space]));
  };
  X.sheetRows = function (env) {
    const head = ['Sheet', 'Title', 'Revision', 'Discipline', 'File', 'Page', 'Current'];
    return [head].concat((env.sheets || []).map(s => [s.number, s.title, s.rev, s.discipline, s.file, s.page + 1, s.current ? 'yes' : '']));
  };

  // ---------------------------------------------------------------- revision
  /** What moved between two revisions, and what it does to the estimate.
   *
   *  Two questions get asked of a revised set, in this order: what changed on the sheets, and what
   *  it costs. The first is a picture problem and the comparison already answers it. The second is
   *  arithmetic: take the quantities off both revisions and subtract. A line that grew by eleven
   *  feet of base cabinet is the thing an estimator needs to see, and it needs no AI to work out -
   *  so this runs whether or not there is an AI key anywhere near it.
   *
   *  `was` and `now` are takeoff payloads (the `takeoff` kind), from the old and new revisions. */
  X.revision = function (wasEnv, nowEnv, opts = {}) {
    const key = t => t.type + '\u0000' + (t.group || '') + '\u0000' + t.unit;
    const was = new Map((wasEnv.totals || []).map(t => [key(t), t]));
    const now = new Map((nowEnv.totals || []).map(t => [key(t), t]));
    const estimate = [];
    for (const k of new Set([...was.keys(), ...now.keys()])) {
      const a = was.get(k), b = now.get(k), t = b || a;
      const from = a ? a.total : 0, to = b ? b.total : 0;
      if (Math.abs(to - from) < 1e-6) continue;
      estimate.push({
        type: t.type, label: t.label || t.type, group: t.group || '', unit: t.unit,
        was: +from.toFixed(6), now: +to.toFixed(6), delta: +(to - from).toFixed(6),
        items: { was: a ? a.items : 0, now: b ? b.items : 0 },
        what: !a ? 'added' : (!b ? 'removed' : (to > from ? 'grew' : 'shrank')),
      });
    }
    estimate.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));
    // sheet by sheet: what the comparison found, and the quantities that sit on each sheet
    const bySheet = new Map();
    const note = (env, which) => {
      for (const l of (env.lines || [])) {
        const k = l.sheet || ('p' + (l.page + 1));
        const r = bySheet.get(k) || { sheet: k, was: 0, now: 0, changed: null };
        r[which] += l.value;
        bySheet.set(k, r);
      }
    };
    note(wasEnv, 'was'); note(nowEnv, 'now');
    for (const [k, v] of bySheet) { v.was = +v.was.toFixed(6); v.now = +v.now.toFixed(6); if (opts.changedSheets) v.changed = opts.changedSheets.includes(k); }
    return Object.assign(X.envelope('revision', null, {
      from: { file: str((wasEnv.source || {}).file, 200), made: str(wasEnv.made, 40), rev: str(opts.fromRev, 40) },
      to: { file: str((nowEnv.source || {}).file, 200), made: str(nowEnv.made, 40), rev: str(opts.toRev, 40) },
      project: nowEnv.project || wasEnv.project || X.project(null),
    }), {
      pagesChanged: num(opts.pagesChanged, -1),
      pagesCompared: num(opts.pagesCompared, -1),
      estimate,
      sheets: [...bySheet.values()].sort((a, b) => String(a.sheet).localeCompare(String(b.sheet))),
    });
  };
  X.revisionRows = function (env) {
    const head = ['Type', 'Group', 'Unit', 'Was', 'Now', 'Change', 'What'];
    return [head].concat((env.estimate || []).map(e => [e.label || e.type, e.group, e.unit, e.was, e.now, e.delta, e.what]));
  };

  // ---------------------------------------------------------------- submittal
  /** An approved package: which sheets, at which revision, approved by whom, with a transmittal.
   *  The manifest is the part another program reads; the PDFs travel beside it in the same zip, so
   *  the package is useful on its own even with nowhere to send it. */
  X.submittal = function (doc, sheets, opts = {}) {
    const items = (sheets || []).map(s => ({
      number: str(s.number, 60), title: str(s.title, 300), rev: str(s.rev, 40),
      file: str(s.file, 200), page: num(s.page), pdf: str(s.pdf, 200),
      approved: !!s.approved, approvedBy: str(s.approvedBy, 120), approvedOn: str(s.approvedOn, 40),
    }));
    return Object.assign(X.envelope('submittal', doc), {
      transmittal: {
        number: str(opts.number, 60), subject: str(opts.subject, 300),
        to: str(opts.to, 200), from: str(opts.from, 200),
        sentOn: str(opts.sentOn || new Date().toISOString(), 40),
        purpose: str(opts.purpose || 'For approval', 80),
        note: str(opts.note, 4000),
        spec: str(opts.spec, 120),
      },
      sheets: items,
      counts: { sheets: items.length, approved: items.filter(s => s.approved).length },
    });
  };
  X.submittalRows = function (env) {
    const head = ['Sheet', 'Title', 'Revision', 'Approved', 'By', 'On', 'File'];
    return [head].concat((env.sheets || []).map(s => [s.number, s.title, s.rev, s.approved ? 'yes' : '', s.approvedBy, s.approvedOn, s.pdf || s.file]));
  };

  // ---------------------------------------------------------------- field
  /** A set to carry onto site, with the markups already on it, to be worked on with no connection
   *  and brought back afterwards. Everything is in the one file: the sheets, the markups, the
   *  scales, and who took it out. */
  X.field = function (doc, opts = {}) {
    const scales = [];
    for (let i = 0; i < doc.pageCount; i++) {
      try { const sc = doc.scale(i); scales.push({ page: i, factor: sc.f, unit: sc.unit, label: str(sc.label, 60), set: !!sc.ok }); }
      catch (e) { scales.push({ page: i, factor: 0, unit: '', label: '', set: false }); }
    }
    const mk = X.markups(doc);
    return Object.assign(X.envelope('field', doc), {
      takenOut: str(opts.takenOut || new Date().toISOString(), 40),
      takenBy: str(opts.takenBy || GP.author(), 120),
      forWhat: str(opts.forWhat || tr('Site measure'), 200),
      sheets: X.sheets(doc).sheets,
      scales,
      markups: mk.markups,
      pdf: str(opts.pdf, 200),
    });
  };
  /** Bring a set back from site: the markups made out there land on the sheets they belong to. */
  X.importField = function (doc, env, opts = {}) {
    const r = X.importMarkups(doc, env, opts);
    return Object.assign(r, { takenBy: str(env.takenBy, 120), takenOut: str(env.takenOut, 40), forWhat: str(env.forWhat, 200) });
  };

  // ---------------------------------------------------------------- email intake
  /* Sets arrive by email as often as any other way: an architect attaches six PDFs to a message and
   * that is the issue. So a saved message is something Guava PDF opens, the same as a PDF: the
   * attachments come out, the message's own details come along as the record of where the set came
   * from, and nothing else about the message is kept.
   *
   * This reads a saved message (.eml, which is what every mail program exports and what a mail
   * server stores). Outlook's own .msg is a different, far messier format; a person can save as
   * .eml from Outlook, and that is said plainly rather than half-supported. */
  const dec = (bytes, charset) => {
    try { return new TextDecoder(charset || 'utf-8', { fatal: false }).decode(bytes); }
    catch (e) { return new TextDecoder('utf-8', { fatal: false }).decode(bytes); }
  };
  const unb64 = t => { const c = atob(String(t).replace(/[^A-Za-z0-9+/=]/g, '')); const o = new Uint8Array(c.length); for (let i = 0; i < c.length; i++) o[i] = c.charCodeAt(i); return o; };
  const unqp = t => {
    const out = [];
    const txt = String(t).replace(/=\r?\n/g, '');
    for (let i = 0; i < txt.length; i++) {
      if (txt[i] === '=' && /[0-9A-Fa-f]{2}/.test(txt.substr(i + 1, 2))) { out.push(parseInt(txt.substr(i + 1, 2), 16)); i += 2; }
      else out.push(txt.charCodeAt(i) & 0xff);
    }
    return new Uint8Array(out);
  };
  /** A header value, unfolded, with any encoded words turned back into text. */
  function header(head, name) {
    const re = new RegExp('^' + name + ':[ \t]*((?:.*(?:\r?\n[ \t].*)*))', 'im');
    const m = head.match(re);
    if (!m) return '';
    let v = m[1].replace(/\r?\n[ \t]+/g, ' ').trim();
    // =?utf-8?B?...?= and =?utf-8?Q?...?=, as mail writes anything that is not plain ASCII
    v = v.replace(/=\?([^?]+)\?([BbQq])\?([^?]*)\?=/g, (all, cs, how, data) => {
      try { return dec(how.toUpperCase() === 'B' ? unb64(data) : unqp(data.replace(/_/g, ' ')), cs); }
      catch (e) { return all; }
    });
    return v;
  }
  const param = (line, key) => {
    const m = line.match(new RegExp(key + '\\s*=\\s*"([^"]*)"|' + key + '\\s*=\\s*([^;\\s]+)', 'i'));
    return m ? (m[1] || m[2] || '') : '';
  };

  /** A quick look, for deciding whether to read something as mail at all. */
  X.looksLikeEmail = function (bytes) {
    const head = dec((bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)).slice(0, 2048), 'utf-8');
    return /^(received|from|subject|date|to|message-id|mime-version|return-path):/im.test(head) && /\n/.test(head);
  };

  /** Pull a saved message apart: what it says, and what is attached. */
  X.readEmail = function (bytes) {
    const text = dec(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes), 'utf-8');
    const split = text.indexOf('\r\n\r\n') >= 0 ? '\r\n\r\n' : '\n\n';
    const cut = text.indexOf(split);
    if (cut < 0) return { error: tr('That does not look like a saved email message.') };
    const head = text.slice(0, cut);
    if (!/^(from|subject|date|to|message-id|mime-version):/im.test(head)) return { error: tr('That does not look like a saved email message.') };
    const message = {
      subject: header(head, 'Subject'), from: header(head, 'From'), to: header(head, 'To'),
      date: header(head, 'Date'), id: header(head, 'Message-ID'),
    };
    const files = [];
    // walk every part, at any depth: real mail from a design office is nested
    const walk = (body, headers, depth) => {
      if (depth > 8) return;
      const ct = header(headers, 'Content-Type') || 'text/plain';
      const bound = param(ct, 'boundary');
      if (/^multipart\//i.test(ct) && bound) {
        const marker = '--' + bound;
        const chunks = body.split(marker);
        for (const ch of chunks.slice(1)) {
          if (/^--/.test(ch)) break;                       // the closing marker
          const inner = ch.replace(/^\r?\n/, '');
          const c2 = inner.indexOf('\r\n\r\n') >= 0 ? inner.indexOf('\r\n\r\n') : inner.indexOf('\n\n');
          if (c2 < 0) continue;
          const hLen = inner.startsWith('\r\n') || inner.indexOf('\r\n\r\n') >= 0 ? 4 : 2;
          walk(inner.slice(c2 + hLen), inner.slice(0, c2), depth + 1);
        }
        return;
      }
      const disp = header(headers, 'Content-Disposition');
      let name = param(disp, 'filename') || param(ct, 'name');
      if (!name) return;                                    // the message's own words, not a file
      name = name.replace(/[\\/]/g, '_').slice(0, 200);
      const enc2 = (header(headers, 'Content-Transfer-Encoding') || '7bit').toLowerCase();
      let data;
      try {
        if (enc2 === 'base64') data = unb64(body);
        else if (enc2 === 'quoted-printable') data = unqp(body);
        else { const e = new TextEncoder(); data = e.encode(body); }
      } catch (e) { return; }
      if (!data || !data.length) return;
      const isPdf = /\.pdf$/i.test(name) || (data[0] === 0x25 && data[1] === 0x50 && data[2] === 0x44 && data[3] === 0x46);
      files.push({ name, data, pdf: isPdf, bytes: data.length });
    };
    walk(text.slice(cut + split.length), head, 0);
    return { ok: true, message, files, pdfs: files.filter(f => f.pdf) };
  };

  // ---------------------------------------------------------------- packages
  /** An approved package, as one zip: the manifest a program reads, the sheets as PDFs, and the
   *  transmittal and sheet list as a spreadsheet for whoever opens it by hand. */
  X.submittalZip = async function (doc, env, pdfs) {
    const files = [
      { name: 'submittal' + X.EXT, data: X.text(env) },
      { name: 'sheets.csv', data: GP.reports.csv(X.submittalRows(env)) },
      { name: 'README.txt', data: X.readme(env) },
    ];
    for (const f of (pdfs || [])) files.push({ name: 'sheets/' + f.name, data: f.data });
    return GP.exporter.zip(files);
  };

  /** A set to carry onto site: the drawing itself, its markups as data, and how to bring it back. */
  X.fieldZip = async function (doc, env, pdfBytes) {
    const files = [
      { name: 'field' + X.EXT, data: X.text(env) },
      { name: 'markups.csv', data: GP.reports.csv(X.markupRows(env)) },
      { name: 'README.txt', data: X.readme(env) },
    ];
    if (pdfBytes) files.push({ name: GP.basename(doc.name || 'set') + '.pdf', data: pdfBytes });
    return GP.exporter.zip(files);
  };

  /** A note in the package for whoever opens it, which may be somebody with none of our software. */
  X.readme = function (env) {
    const p = env.project || {};
    const lines = [
      'Guava PDF - ' + env.kind,
      '',
      'Project:  ' + [p.number, p.name, p.client].filter(Boolean).join('  ·  '),
      'Made:     ' + env.made + '  by ' + ((env.by || {}).user || '') + ' (' + ((env.by || {}).org || '') + ')',
      'Format:   Guava Exchange version ' + env.gpx,
      '',
      'The .gpx.json file is the data: plain JSON, one documented shape, readable by any program.',
      'The .csv files are the same information for a spreadsheet.',
      'Any PDFs are in this package beside them.',
      '',
      'The format is written up in docs/EXCHANGE.md in the Guava PDF source package, so software',
      'can be built against it without Guava PDF being installed anywhere.',
    ];
    return lines.join('\n') + '\n';
  };

  // ---- writing a file ----
  X.text = env => JSON.stringify(env, null, 2);
  X.nameFor = function (env, doc) {
    const base = GP.basename((doc && doc.name) || (env.source && env.source.file) || 'guava');
    const job = (env.project && env.project.number) ? env.project.number + ' - ' : '';
    return job + base + '.' + env.kind + X.EXT;
  };
  /** Write one kind out as a file. Returns what was written, so a caller can say so. */
  X.save = async function (env, doc, name) {
    const text = X.text(env), file = name || X.nameFor(env, doc);
    GP.download(text, file, 'application/json');
    return { name: file, bytes: text.length };
  };
})();
