/* Guava PDF without a window: one job in, one JSON answer out.
 *
 * This is what the command line and the local API talk to. Everything here reuses the same code the
 * commands use - GP.batch, GP.reports, GP.pdfa, GP.optimize, GP.exporter - so a drawing processed
 * from a script comes out exactly as it does from the menu. Files are handed back as base64 for the
 * shell to write, because a web page cannot write to disk itself. */
(function () {
  'use strict';
  const GP = window.GP;
  const J = {};

  const b64 = u8 => { let s = ''; const CH = 0x8000; for (let i = 0; i < u8.length; i += CH) s += String.fromCharCode.apply(null, u8.subarray(i, i + CH)); return btoa(s); };
  const unb64 = s => { const bin = atob(s); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; };
  const file = async (name, data, type) => ({ name, type: type || 'application/octet-stream', base64: b64(await GP.exporter.bytes(data)) });
  J.toBase64 = b64;

  const openDoc = async inp => {
    if (!inp) throw new Error('no input given');
    const bytes = inp.base64 ? unb64(inp.base64) : inp.bytes;
    if (!bytes) throw new Error('no file contents for ' + (inp.name || '?'));
    return GP.GPDocument.create(bytes, inp.name || 'document.pdf', inp.password || null);
  };
  const allPages = doc => [...Array(doc.pageCount).keys()];
  const pageList = (doc, spec) => {
    if (!spec || spec === 'all') return allPages(doc);
    const out = new Set();
    for (const part of String(spec).split(',')) {
      const m = /^\s*(\d+)\s*-\s*(\d+)\s*$/.exec(part);
      if (m) { for (let i = +m[1]; i <= +m[2]; i++) out.add(i - 1); }
      else if (/^\s*\d+\s*$/.test(part)) out.add(+part - 1);
    }
    return [...out].filter(i => i >= 0 && i < doc.pageCount).sort((a, b) => a - b);
  };

  /** The jobs the command line and the API can ask for. */
  J.ACTIONS = {
    /** What is in this drawing: pages, size, fonts, markups, where the megabytes are. */
    async info(job) {
      const doc = await openDoc(job.input);
      const a = GP.optimize.audit(doc);
      const marks = doc.allMarkups();
      const fonts = new Set();
      for (const p of GP.pdfa.check(doc, '2b')) if (/not embedded/.test(p.text)) fonts.add(p.text);
      return {
        name: doc.name, pages: doc.pageCount, bytes: a.total,
        pageSizes: allPages(doc).map(i => { const b = doc.bounds(i); return { page: i + 1, width: +(b[2] - b[0]).toFixed(1), height: +(b[3] - b[1]).toFixed(1) }; }),
        size: a.cats.map(c => ({ what: c.label, bytes: c.bytes, items: c.count })),
        pictures: a.imageCount,
        markups: marks.length,
        markupsByKind: marks.reduce((o, m) => (o[m.kind] = (o[m.kind] || 0) + 1, o), {}),
        measurements: GP.reports.measureRows(doc).length,
        sheets: GP.sheetIndex.read(doc).filter(s => s.number).map(s => ({ page: s.page + 1, number: s.number, title: s.title })),
        encrypted: (() => { try { return (doc.mdoc.getMetaData('encryption') || 'none').toLowerCase() !== 'none'; } catch (e) { return null; } })(),
        fontsNotEmbedded: [...fonts],
      };
    },

    /** Run a batch recipe over one or more drawings. */
    async batch(job) {
      const recipe = job.recipe && job.recipe.steps ? job.recipe
        : GP.batch.allRecipes().find(r => r.id === job.recipe || r.name === job.recipe || (typeof r.name === 'function' && r.name() === job.recipe));
      if (!recipe) throw new Error('no recipe called "' + job.recipe + '". Available: ' + GP.batch.allRecipes().map(r => typeof r.name === 'function' ? r.name() : r.name).join(', '));
      const steps = (recipe.steps || []).map(s => ({ id: s.id, o: GP.batch.fieldDefaults(s.id, s.o || {}) }));
      const inputs = new Map();
      for (const inp of job.inputs || [job.input]) inputs.set(inp.name, { name: inp.name, bytes: inp.base64 ? unb64(inp.base64) : inp.bytes });
      const out = [];
      const report = await GP.batch.run(null, { id: 'cli', name: 'cli', steps }, inputs, {
        where: 'collect', suffix: job.suffix == null ? ' (processed)' : job.suffix, savePdf: job.savePdf !== false,
        collect: async (name, data, type) => out.push(await file(name, data, type)),
      }, () => { });
      return {
        files: out,
        drawings: report.map(r => ({ name: r.name, ok: r.ok, error: r.error || null, steps: r.steps })),
        warnings: report.warn || [],
      };
    },

    /** The review log and takeoff report. */
    async report(job) {
      const doc = await openDoc(job.input);
      const pages = pageList(doc, job.pages);
      const what = job.what || 'both';
      const fmt = job.format || 'xlsx';
      const base = (doc.name || 'document').replace(/\.pdf$/i, '');
      const out = [];
      const sheets = [];
      if (what !== 'measures') {
        const rows = GP.reports.commentRows(doc, pages);
        sheets.push({ name: 'Markups', head: GP.reports.COMMENT_HEAD, rows });
      }
      if (what !== 'comments') {
        const rows = GP.reports.measureRows(doc, pages);
        sheets.push({ name: 'Measurements', head: GP.reports.MEASURE_HEAD, rows });
        if (job.totals !== false) {
          const t = GP.reports.measureTotals(rows);
          if (t.length) sheets.push({ name: 'Totals', head: GP.reports.TOTAL_HEAD(), rows: t });
          const sp = GP.reports.spaceTotals ? GP.reports.spaceTotals(rows) : [];
          if (sp.length) sheets.push({ name: 'By space', head: GP.reports.SPACE_HEAD(), rows: sp });
        }
      }
      if (fmt === 'csv') for (const s of sheets) out.push(await file(base + ' - ' + s.name + '.csv', new TextEncoder().encode(GP.reports.csv([s.head].concat(s.rows))), 'text/csv'));
      else if (fmt === 'xlsx') out.push(await file(base + ' - report.xlsx', GP.exporter.xlsxFromRows(sheets.map(s => ({ name: s.name, rows: [s.head].concat(s.rows) }))), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'));
      else out.push(await file(base + ' - report.docx', GP.reports.docx(base, sheets.map(s => ({ h: s.name, head: s.head, rows: s.rows }))), 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'));
      return { files: out, counts: sheets.map(s => ({ what: s.name, rows: s.rows.length })) };
    },

    /** Check a drawing against PDF/A or a plotting standard, and optionally convert it. */
    async preflight(job) {
      const doc = await openDoc(job.input);
      const profile = job.profile || 'pdfa-2b';
      if (job.convert && /^pdfa/.test(profile)) {
        const r = await GP.pdfa.convert(doc, { level: profile.replace('pdfa-', ''), title: job.title || '', author: job.author || '', flatten: job.flatten !== false, strip: job.strip !== false, intent: true });
        return {
          profile, converted: true, fixed: r.fixed,
          problems: r.problems.map(p => ({ page: p.page == null ? null : p.page + 1, text: p.text })),
          files: [await file((doc.name || 'document').replace(/\.pdf$/i, '') + (job.suffix == null ? ' (PDF-A)' : job.suffix) + '.pdf', doc.toBytes({ options: doc.saveOptions() }), 'application/pdf')],
        };
      }
      const problems = GP.preflight.check(doc, profile, job.options || {});
      return { profile, converted: false, problems: problems.map(p => ({ page: p.page == null ? null : p.page + 1, severity: p.severity || 'problem', text: p.text })) };
    },

    /** Export to another format. */
    async export(job) {
      const doc = await openDoc(job.input);
      const f = await GP.exporter.toFile(doc, job.format || 'txt', pageList(doc, job.pages), job.options || { dpi: +job.dpi || 150 });
      return { files: [await file(f.name, f.data, f.type)] };
    },

    /** The file-size breakdown, and shrinking. */
    async optimize(job) {
      const doc = await openDoc(job.input);
      const before = GP.optimize.audit(doc);
      if (!job.shrink) return { total: before.total, size: before.cats, pictures: before.images.map(i => ({ page: i.page + 1, px: i.w + 'x' + i.h, bytes: i.bytes })) };
      const r = GP.optimize.run(doc, Object.assign({ clean: true, dedupe: true, fonts: true, shrink: '2400', quality: 80 }, job.options || {}));
      return {
        before: r.before, after: r.after, saved: r.before - r.after, notes: r.notes,
        files: [await file((doc.name || 'document').replace(/\.pdf$/i, '') + (job.suffix == null ? ' (smaller)' : job.suffix) + '.pdf', doc.toBytes({ options: doc.saveOptions() }), 'application/pdf')],
      };
    },

    /** Read text with OCR and save the drawing with the text behind it. */
    async ocr(job) {
      const doc = await openDoc(job.input);
      const pages = pageList(doc, job.pages);
      const words = await GP.ocr.pages(doc, pages, job.language || 'eng', () => { });
      const suspect = GP.ocr.suspect();
      return {
        pages: pages.length, words,
        suspect: suspect.map(w => ({ page: w.page + 1, text: w.text, confidence: w.confidence })),
        files: [await file((doc.name || 'document').replace(/\.pdf$/i, '') + (job.suffix == null ? ' (text)' : job.suffix) + '.pdf', doc.toBytes({ options: doc.saveOptions() }), 'application/pdf')],
      };
    },

    /** Find personal information; optionally redact it without asking. */
    async pii(job) {
      const doc = await openDoc(job.input);
      const o = Object.assign({ email: true, phone: true, ssn: true, card: true }, job.options || {});
      const hits = GP.pii.scan(doc, o);
      const out = { found: hits.map(h => ({ page: h.page + 1, kind: h.kind, text: job.showText ? h.text : undefined })) };
      if (job.redact) {
        GP.pii.mark(doc, hits);
        GP.commands.applyRedactionsTo(doc, doc.allMarkups().filter(m => m.kind === 'redact'));
        out.redacted = hits.length;
        out.files = [await file((doc.name || 'document').replace(/\.pdf$/i, '') + (job.suffix == null ? ' (redacted)' : job.suffix) + '.pdf', doc.toBytes({ options: doc.saveOptions() }), 'application/pdf')];
      }
      return out;
    },

    /** Play back a recorded sequence of commands. */
    async macro(job) {
      if (!GP.macros) throw new Error('macros are not available in this build');
      const m = GP.macros.find(job.name);
      if (!m) throw new Error('no macro called "' + job.name + '". Saved: ' + GP.macros.list().map(x => x.name).join(', '));
      const doc = await openDoc(job.input);
      const r = await GP.macros.play(m, { doc, headless: true });
      return {
        macro: m.name, steps: r.done, skipped: r.skipped,
        files: [await file((doc.name || 'document').replace(/\.pdf$/i, '') + (job.suffix == null ? ' (macro)' : job.suffix) + '.pdf', doc.toBytes({ options: doc.saveOptions() }), 'application/pdf')],
      };
    },

    /** What this build can do, for a script to discover. */
    async capabilities() {
      return {
        version: GP.VERSION,
        actions: Object.keys(J.ACTIONS),
        recipes: GP.batch.allRecipes().map(r => ({ id: r.id, name: typeof r.name === 'function' ? r.name() : r.name, builtIn: !!r.builtIn, steps: (r.steps || []).map(s => s.id) })),
        batchSteps: GP.batch.STEPS.map(s => ({ id: s.id, label: s.label(), group: s.group() })),
        exportFormats: (GP.exporter.FORMATS || []).map(f => f[0] || f),
        preflightProfiles: GP.preflight ? GP.preflight.PROFILES.map(p => ({ id: p.id, name: p.name() })) : [],
        macros: GP.macros ? GP.macros.list().map(m => m.name) : [],
        commands: Object.keys(GP.app ? GP.app.actions : {}).length,
      };
    },
  };

  /** Run one job. Always answers {ok, ...} or {ok: false, error}. */
  J.run = async function (job) {
    try {
      job = typeof job === 'string' ? JSON.parse(job) : job;
      const fn = J.ACTIONS[String(job && job.action || '').toLowerCase()];
      if (!fn) return { ok: false, error: 'unknown action "' + (job && job.action) + '". Try: ' + Object.keys(J.ACTIONS).join(', ') };
      const started = Date.now();
      const r = await fn(job);
      return Object.assign({ ok: true, action: job.action, ms: Date.now() - started }, r);
    } catch (e) {
      return { ok: false, error: String((e && e.message) || e), stack: (e && e.stack || '').split('\n').slice(1, 3).join(' ') };
    }
  };

  GP.jobs = J;
})();
