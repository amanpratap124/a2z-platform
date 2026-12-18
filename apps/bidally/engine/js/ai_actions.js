/* Everything else an AI can do in Guava PDF: run any command of the app, drive the window, work on
 * markups in bulk, put tables on the sheet, export reports, work on pages, fill in forms.
 *
 * The important one is run_command. Guava has hundreds of commands and only a handful could ever
 * have a tool of their own, so run_command takes any command of the app by name and answers the
 * dialog it opens, which means anything a person can do from a menu an AI can ask for in words. */
(function () {
  'use strict';
  const GP = window.GP, tr = GP.tr;
  const T = GP.aiTools;
  const A = () => GP.annotations;
  const { docOf, pageOf, describe, color, r2 } = T.h;
  const app = () => GP.app;

  // A short list stays with the person: things that cannot be undone, that sign or lock a file in
  // their name, or that change the licence, the settings or who may connect. Everything else - all
  // 440-odd commands - the assistant may run. Turn "Keep some commands for me" off in AI settings
  // and nothing is held back.
  const KEPT = {
    close: tr('it closes a document and could lose unsaved work'),
    apply_redact: tr('redaction cannot be undone once applied'),
    apply_sel_redact: tr('redaction cannot be undone once applied'),
    digisign: tr('it signs the file in your name'),
    multi_sign: tr('it signs the file in your name'),
    sign_batch: tr('it signs files in your name'),
    security: tr('it sets the password on the file'),
    remove_security: tr('it takes the password off the file'),
    license: tr('it is about your licence'),
    settings_restore: tr('it replaces all your settings'),
    settings_import: tr('it replaces all your settings'),
    setup_init: tr('it sets up your saved initials'),
    setup_sig: tr('it sets up your saved signature'),
    ai_settings: tr('it holds your API key'),
    ai_connect: tr('it decides which other apps may connect'),
    studio_invite: tr('it invites other people into the session'),
    studio_leave: tr('it ends the shared session'),
    studio_add_doc: tr('it sends a document to everyone in the session'),
  };
  const guard = () => GP.settings.get('ai_guard', true);
  const blockedWhy = id => (guard() && KEPT[id])
    ? tr('"{id}" is kept for you to choose yourself, because {why}. Ask the person to run it from the menu - or turn off "Keep some commands for me" in AI settings.').replace('{id}', id).replace('{why}', KEPT[id])
    : null;

  const actionList = () => Object.values(app().actions).filter(a => a.id !== 'esc');
  const brief = a => ({ command: a.id, name: a.label, about: a.tip || '', shortcut: a.shortcut || '', needs_document: a.noDoc ? false : a.needsDoc !== false, on_off: typeof a.check === 'function' ? !!a.check() : undefined });

  // ---------------------------------------------------------------- picking markups out
  /** Markups matching a filter: {page, pages, type, types, color, author, status, subject, group,
   *  layer, text, selected, ids}. Everything given must match. */
  function pick(e, f = {}) {
    const d = e.doc;
    let list = f.ids && f.ids.length ? f.ids.map(id => d.find(id)).filter(Boolean) : d.allMarkups();
    const low = v => String(v == null ? '' : v).toLowerCase();
    const many = v => (Array.isArray(v) ? v : String(v).split(',')).map(x => low(x).trim()).filter(Boolean);
    if (f.selected) { const sel = new Set((e.view.selected() || []).map(m => m.id)); list = list.filter(m => sel.has(m.id)); }
    if (f.page != null) list = list.filter(m => m.page === Math.round(f.page) - 1);
    if (f.pages && f.pages.length) { const set = new Set(f.pages.map(n => Math.round(n) - 1)); list = list.filter(m => set.has(m.page)); }
    if (f.type || f.types) { const want = many(f.types || f.type); list = list.filter(m => want.includes(low(m.kind)) || want.includes(low(A().LABELS[m.kind]))); }
    if (f.color) { const c = color(f.color) || String(f.color).toLowerCase(); list = list.filter(m => low(m.props.stroke) === low(c) || low(m.props.fill) === low(c)); }
    if (f.author) list = list.filter(m => low(m.author).includes(low(f.author)));
    if (f.status) list = list.filter(m => low(m.status) === low(f.status));
    if (f.subject) list = list.filter(m => low(m.subject).includes(low(f.subject)));
    if (f.group) list = list.filter(m => low(m.props.group).includes(low(f.group)));
    if (f.layer) list = list.filter(m => low(m.layer) === low(f.layer));
    if (f.text) list = list.filter(m => (low(m.text) + ' ' + low(m.subject) + ' ' + low(m.props.label)).includes(low(f.text)));
    return list;
  }
  const FILTER = {
    type: 'object', description: 'Which markups: any of page, pages, type (cloud, m_area, textbox...), color, author, status, subject, group, layer, text (words in it), selected (true), ids. Everything given must match.',
    properties: {
      page: { type: 'integer' }, pages: { type: 'array', items: { type: 'integer' } }, type: { type: 'string' }, color: { type: 'string' },
      author: { type: 'string' }, status: { type: 'string' }, subject: { type: 'string' }, group: { type: 'string' }, layer: { type: 'string' },
      text: { type: 'string' }, selected: { type: 'boolean' }, ids: { type: 'array', items: { type: 'string' } },
    },
  };

  // ---------------------------------------------------------------- the tools
  T.list.push(
    {
      name: 'list_commands',
      description: 'Every command of Guava PDF, searchable - the same list as the command palette. Use this to find the command for something that has no tool of its own, then run it with run_command. Examples of what is there: flatten, compare, batch, print, watermark, header and footer, OCR, redact, split, stitch, sheet index, bookmarks, forms, stamps, layers, Studio sessions, workspaces, takeoff and measurement reports, every drawing and CAD tool.',
      input_schema: { type: 'object', properties: { query: { type: 'string', description: 'Words to look for in the name or description (leave out for all)' }, max: { type: 'integer', description: 'At most this many (default 60)' } } },
      run(a) {
        const q = String(a.query || '').toLowerCase().trim(), words = q ? q.split(/\s+/) : [];
        let list = actionList();
        if (words.length) list = list.filter(x => { const hay = (x.id + ' ' + x.label + ' ' + (x.tip || '')).toLowerCase(); return words.every(w => hay.includes(w)); });
        const max = GP.clamp(a.max || 60, 1, 400);
        return { matches: list.length, commands: list.slice(0, max).map(brief) };
      },
    },
    {
      name: 'run_command',
      description: 'Run any command of Guava PDF by its id (from list_commands), answering the dialog it opens. This is how anything without a tool of its own gets done. answers is a list, one entry per dialog the command opens, in order: an object of field values to fill in and accept ({format:"xlsx"}), {} for the dialog\'s own defaults, null to cancel it, or {_button:"Delete"} to press another button. Run list_commands first if you are not sure of the id or what a dialog will ask; the answer tells you what each dialog asked for, so you can run it again with better values.',
      input_schema: {
        type: 'object', required: ['command'],
        properties: {
          command: { type: 'string', description: 'The command id, e.g. flatten, review_log, watermark, sheet_index, print, ocr' },
          answers: { type: 'array', description: 'One entry per dialog, in order', items: { type: 'object' } },
          region: { type: 'array', items: { type: 'number' }, description: 'For a command that asks for an area to be dragged on the sheet: [x0,y0,x1,y1] in points' },
          inspect: { type: 'boolean', description: 'Open the command\'s dialog, write down what it asks for and cancel it, changing nothing. Use this first when you do not know the field names.' },
        },
      },
      async run(a) {
        const id = String(a.command || '').trim(), app0 = app(), act = app0.actions[id];
        if (!act) {
          const flat = x => x.toLowerCase().replace(/[^a-z0-9]/g, ''), want = flat(id);
          const near = actionList().filter(x => flat(x.id).includes(want) || want.includes(flat(x.id)) || flat(x.label).includes(want)).slice(0, 8);
          throw new Error(`There is no command "${id}".` + (near.length ? ' Did you mean: ' + near.map(n => n.id).join(', ') + '? Use list_commands.' : ' Use list_commands to find it.'));
        }
        const why = blockedWhy(id); if (why) throw new Error(why);
        const e = app0.docs.length ? docOf({}) : null;
        const before = { markups: e ? e.doc.allMarkups().length : 0, pages: e ? e.doc.pageCount : 0, status: (app0.statusMsg && app0.statusMsg.textContent) || '' };
        const files = [];
        const dl = GP.download;
        GP.download = (data, name, type) => { files.push(name); return dl(data, name, type); };
        let answers = (a.answers || []).slice();
        if (a.inspect) answers = new Array(8).fill(null);                // open, write down, cancel
        if (a.region && a.region.length === 4) answers.unshift({ _region: a.region.map(Number) });
        let out;
        try {
          out = await Promise.race([
            GP.dialogs.autoRun(answers, () => app0.runP(id)),
            new Promise((_, bad) => setTimeout(() => bad(new Error(tr('"{id}" is still working after 90 seconds. It may be waiting for something only a person can do; look at the window.').replace('{id}', id))), 90000)),
          ]);
        } finally { GP.download = dl; }
        await new Promise(r => setTimeout(r, 60));
        const e2 = app0.docs.length ? docOf({}) : null;
        const res = { command: id, name: act.label, ran: true };
        if (out.log && out.log.length) res.dialogs = out.log;
        if (files.length) res.files_saved = files;
        if (e2) {
          const dm = e2.doc.allMarkups().length - before.markups, dp = e2.doc.pageCount - before.pages;
          if (dm) res.markups_changed = dm;
          if (dp) res.pages_changed = dp;
        }
        if (a.inspect) { res.ran = false; res.note = tr('Nothing was changed: this was only a look at what the command asks for.'); }
        const st = app0.statusMsg && app0.statusMsg.textContent;
        if (st && st !== before.status) res.status = st;
        if (typeof act.check === 'function') res.now_on = !!act.check();
        if (document.querySelector('.modal-back')) res.note = tr('A dialog is open in the window and is waiting for the person.');
        return res;
      },
    },
    {
      name: 'get_state',
      description: 'What Guava PDF is showing right now: the open documents, the page and zoom, the tool in hand, what is selected, which panels are open, the workspace, the scale of the page and its layers.',
      input_schema: { type: 'object', properties: {} },
      run() {
        const a0 = app(), e = a0.docs.length ? docOf({}) : null, v = e && e.view;
        const o = {
          documents: a0.docs.map((d, k) => ({ document: k + 1, name: d.doc.name, pages: d.doc.pageCount, active: k === a0.active, unsaved_changes: !!d.doc.dirty })),
          tool: a0.tool, tool_name: a0.toolLabel ? a0.toolLabel(a0.tool) : a0.tool,
          workspace: a0.workspace, ribbon_tab: a0.ribTab || null, side_panel: a0.right && !a0.right.hidden ? a0.rightTab : null,
        };
        if (!e) return Object.assign(o, { note: 'No document is open.' });
        const i = v.currentPage(), sc = e.doc.scale(i), sel = v.selected() || [];
        Object.assign(o, {
          page: i + 1, pages: e.doc.pageCount, zoom: Math.round(v.zoom * 100) + '%',
          scale: sc.ok ? sc.label : 'not set (paper size)', unit: sc.unit,
          selection: sel.map(m => ({ id: m.id, type: m.kind, page: m.page + 1, text: m.text || '' })),
          markups_on_page: (e.doc.markups[i] || []).length, markups_in_document: e.doc.allMarkups().length,
        });
        if (e.doc.cad && e.doc.cad.layers) o.layers = e.doc.cad.layers.map(l => ({ name: l.name, on: l.on !== false, locked: !!l.locked }));
        return o;
      },
    },
    {
      name: 'set_tool',
      description: 'Put a tool in the person\'s hand, ready to draw - cloud, rect, textbox, callout, m_area, m_count, select, pan... Use list_commands with "tool" to see them all (the command ids start with tool_).',
      input_schema: { type: 'object', required: ['tool'], properties: { tool: { type: 'string' }, properties: { type: 'object', description: 'What the tool should draw with: color (stroke), fill, width, fontsize, opacity, subject, layer, group, shape, char, size' } } },
      run(a) {
        const a0 = app(), t = String(a.tool || '').replace(/^tool_/, '');
        if (!(GP.ALL_TOOLS || []).some(x => x[0] === t)) throw new Error(`There is no tool "${t}". Use list_commands with query "tool" to see them.`);
        if (a.properties && typeof a.properties === 'object') {
          const st = A().style(t), p = Object.assign({}, a.properties);
          if (p.color) { p.stroke = color(p.color) || p.stroke; delete p.color; }
          if (p.fill) p.fill = color(p.fill) || p.fill;
          A().saveStyle(t, Object.assign(st, p));
        }
        a0.setTool(t);
        return { tool: a0.tool, name: a0.toolLabel ? a0.toolLabel(t) : t, style: A().style(t) };
      },
    },
    {
      name: 'select_markups',
      description: 'Select markups in the window, so the person sees them and the next command works on them. Give ids or a filter.',
      input_schema: { type: 'object', properties: { ids: { type: 'array', items: { type: 'string' } }, filter: FILTER, document: { type: ['integer', 'string'] }, show: { type: 'boolean', description: 'Also go to them and zoom to fit (default true)' } } },
      run(a) {
        const e = docOf(a), list = pick(e, Object.assign({}, a.filter, a.ids ? { ids: a.ids } : {}));
        if (!list.length) { e.view.select([]); return { selected: 0, note: 'Nothing matched.' }; }
        const page = list[0].page, same = list.filter(m => m.page === page);
        if (e.view.currentPage() !== page) e.view.gotoPage(page);
        e.view.select(same.map(m => m.id));
        if (a.show !== false) { const b = same.map(m => A().bbox(m)); e.view.showRect(page, [Math.min(...b.map(q => q[0])) - 20, Math.min(...b.map(q => q[1])) - 20, Math.max(...b.map(q => q[2])) + 20, Math.max(...b.map(q => q[3])) + 20]); }
        return { selected: same.length, page: page + 1, of_matching: list.length, ids: same.map(m => m.id) };
      },
    },
    {
      name: 'update_markups',
      description: 'Change many markups at once: their color, fill, line width, text, subject, status, layer, opacity or custom columns. Pick them with ids or a filter.',
      input_schema: {
        type: 'object', required: ['set'],
        properties: {
          ids: { type: 'array', items: { type: 'string' } }, filter: FILTER, document: { type: ['integer', 'string'] },
          set: { type: 'object', description: 'What to change: color, fill, width, opacity, text, subject, status, layer, fontsize, group, fields ({column: value})' },
        },
      },
      run(a) {
        const e = docOf(a), list = pick(e, Object.assign({}, a.filter, a.ids ? { ids: a.ids } : {})).filter(m => !m.locked);
        if (!list.length) return { changed: 0, note: 'Nothing matched (or everything matching is locked).' };
        const s = a.set || {};
        e.doc.pushUndo(tr('AI: change {n} markups').replace('{n}', list.length));
        for (const m of list) {
          if (s.text != null) m.text = String(s.text);
          if (s.subject != null) m.subject = String(s.subject);
          if (s.status != null) m.status = String(s.status);
          if (s.layer != null) m.layer = String(s.layer);
          const c = color(s.color); if (c) m.props.stroke = c;
          if (s.fill != null) m.props.fill = s.fill === '' || s.fill === 'none' ? null : (color(s.fill) || s.fill);
          if (s.width != null) m.props.width = +s.width;
          if (s.opacity != null) m.props.opacity = GP.clamp(+s.opacity, 0.05, 1);
          if (s.fontsize != null) m.props.fontsize = +s.fontsize;
          if (s.group != null) m.props.group = String(s.group);
          if (s.fields && typeof s.fields === 'object') m.props.custom = Object.assign({}, m.props.custom || {}, s.fields);
          m.modified = new Date().toISOString();
        }
        e.doc.updateMarkups(list);
        return { changed: list.length, ids: list.slice(0, 50).map(m => m.id) };
      },
    },
    {
      name: 'add_table',
      description: 'Put a real table on the sheet - drawn on the drawing, in the saved PDF and on paper. It can hold rows you give it, or it can fill itself in from the drawing and keep itself up to date: source "markups" (a table of every markup), "measurements", "totals", "counts" (count groups and quantities), "segments" (leg lengths), "spaces" or "sheets". This is what to use when someone asks for a table, a schedule or a list on the drawing.',
      input_schema: {
        type: 'object',
        properties: {
          document: { type: ['integer', 'string'] }, page: { type: 'integer' },
          source: { type: 'string', enum: ['custom', 'markups', 'measurements', 'totals', 'counts', 'segments', 'spaces', 'sheets'], description: 'Where the rows come from (default custom)' },
          title: { type: 'string' }, scope: { type: 'string', enum: ['page', 'document'], description: 'For a table that fills itself in: this sheet or the whole document' },
          head: { type: 'array', items: { type: 'string' }, description: 'Column headings, for source "custom"' },
          rows: { type: 'array', items: { type: 'array', items: { type: 'string' } }, description: 'The rows, for source "custom"' },
          rect: { type: 'array', items: { type: 'number' }, description: 'Where to put it [x0,y0,x1,y1] in points; it grows downwards to fit' },
          width: { type: 'number', description: 'Width in points when no rect is given (default 360)' },
          fontsize: { type: 'number' }, filter_type: { type: 'string', description: 'Only rows whose type contains one of these, comma separated' },
          align: { type: 'array', items: { type: 'string' }, description: 'left, right or center for each column' },
        },
      },
      run(a) {
        const e = docOf(a), i = pageOf(e, a), d = e.doc;
        if (!GP.tables) throw new Error('Tables are not available in this build.');
        const src = a.source || (a.rows ? 'custom' : 'markups');
        if (src === 'custom' && !(a.rows && a.rows.length)) throw new Error('A table with source "custom" needs rows. For a table of the markups use source "markups".');
        const m = GP.tables.make(d, {
          page: i, rect: a.rect, width: a.width, source: src, scope: a.scope || 'page',
          title: a.title != null ? String(a.title) : '', head: a.head, rows: a.rows,
          fontsize: a.fontsize, align: a.align, filter_type: a.filter_type,
        });
        m.author = GP.author() ? GP.author() + ' (AI)' : 'AI assistant';
        d.addMarkup(m, tr('AI: table'));
        e.view.gotoPage(i); e.view.showRect(i, m.rect);
        return Object.assign(describe(m, d), { columns: (m.props.head || []).length, rows: (m.props.rows || []).length, source: src, live: src !== 'custom' });
      },
    },
    {
      name: 'export_report',
      description: 'Save a report of the drawing as a file: the markups, the measurements, the totals, or the takeoff - as Excel, CSV, Word or PDF. Use this when someone wants a table to send or open in Excel rather than drawn on the sheet.',
      input_schema: {
        type: 'object',
        properties: {
          document: { type: ['integer', 'string'] },
          what: { type: 'string', enum: ['markups', 'measurements', 'totals'], description: 'Default markups' },
          format: { type: 'string', enum: ['xlsx', 'csv', 'docx'], description: 'Default xlsx' },
          pages: { type: 'array', items: { type: 'integer' }, description: 'Only these pages (default all)' },
          name: { type: 'string', description: 'File name without the extension' },
        },
      },
      run(a) {
        const e = docOf(a), d = e.doc, R = GP.reports;
        const pages = a.pages && a.pages.length ? a.pages.map(n => Math.round(n) - 1) : null;
        const what = a.what || 'markups', fmt = a.format || 'xlsx';
        let head, rows, title;
        if (what === 'markups') { head = R.COMMENT_HEAD; rows = R.commentRows(d, pages); title = tr('Markups'); }
        else if (what === 'measurements') { head = R.MEASURE_HEAD; rows = R.measureRows(d, pages); title = tr('Measurements'); }
        else { head = R.TOTAL_HEAD(); rows = R.measureTotals(R.measureRows(d, pages)); title = tr('Totals'); }
        if (!rows.length) throw new Error('There is nothing to report: the document has no ' + what + '.');
        const base = (a.name && String(a.name)) || ((GP.basename ? GP.basename(d.name) : 'document') + ' - ' + title);
        if (fmt === 'csv') GP.download(R.csv([head].concat(rows)), base + '.csv', 'text/csv');
        else if (fmt === 'docx') GP.download(R.docx(title, [{ p: d.name || '' }, { head, rows: rows.map(r => r.map(String)) }]), base + '.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
        else GP.download(GP.exporter.xlsxFromRows([{ name: title, rows: [head].concat(rows) }]), base + '.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        return { saved: base + '.' + fmt, what, rows: rows.length, columns: head.length };
      },
    },
    {
      name: 'get_takeoff',
      description: 'The takeoff as it stands: every count group with its symbol and quantity, and every measured total by type and group.',
      input_schema: { type: 'object', properties: { document: { type: ['integer', 'string'] }, page: { type: 'integer', description: 'Only this page (default the whole document)' } } },
      run(a) {
        const e = docOf(a);
        if (!GP.takeoff) throw new Error('Takeoff is not available in this build.');
        const page = a.page != null ? pageOf(e, a) : null;
        const t = GP.takeoff.totals(e.doc, page);
        return {
          scope: page == null ? 'whole document' : 'page ' + (page + 1),
          counts: t.counts.map(g => ({ group: g.group, quantity: g.n, marker: g.shape, letter: g.char || undefined, color: g.color })),
          totals: t.values.map(g => ({ what: g.label, items: g.n, total: +g.total.toFixed(3), unit: g.unit })),
        };
      },
    },
    {
      name: 'list_count_symbols',
      description: 'The count symbols Guava can draw: the construction and millwork library (doors, cabinets, receptacles, fixtures...), the basic markers and any symbols the person has made. Use the id with add_markup type m_count, symbol "<id>".',
      input_schema: { type: 'object', properties: { query: { type: 'string', description: 'Words to look for in the name' } } },
      run(a) {
        if (!GP.takeoff) throw new Error('Takeoff is not available in this build.');
        const q = String(a.query || '').toLowerCase();
        const all = GP.takeoff.all().map(s => ({ symbol: s.id, name: GP.takeoff.nameOf(s), group: s.cat }));
        const basic = GP.takeoff.BASIC().map(([id, nm]) => ({ symbol: id, name: nm, group: 'basic' }));
        const list = basic.concat(all).filter(s => !q || (s.name + ' ' + s.symbol).toLowerCase().includes(q));
        return { count: list.length, symbols: list };
      },
    },
    {
      name: 'page_operation',
      description: 'Work on the pages themselves: rotate, delete, move, duplicate, insert a blank page, or extract pages to a new file.',
      input_schema: {
        type: 'object', required: ['operation'],
        properties: {
          document: { type: ['integer', 'string'] },
          operation: { type: 'string', enum: ['rotate', 'delete', 'move', 'duplicate', 'insert_blank', 'extract'] },
          pages: { type: 'array', items: { type: 'integer' }, description: 'Which pages (default the current one)' },
          degrees: { type: 'integer', description: 'For rotate: 90, 180 or 270' },
          to: { type: 'integer', description: 'For move: the page number to put them before' },
        },
      },
      async run(a) {
        const e = docOf(a), d = e.doc, C = GP.commands, a0 = app();
        const list = (a.pages && a.pages.length ? a.pages : [e.view.currentPage() + 1]).map(n => Math.round(n) - 1).filter(i => i >= 0 && i < d.pageCount);
        if (!list.length) throw new Error('No such pages.');
        const op = a.operation, n0 = d.pageCount;
        if (a0.docs.indexOf(e) !== a0.active) a0.activate(a0.docs.indexOf(e));
        // the page commands work on the pages picked in the thumbnails, so they are picked here first
        const was = new Set(a0.thumbs.selected);
        a0.thumbs.selected = new Set(list);
        try {
          if (op === 'rotate') { const g = Math.round(a.degrees || 90); C.pageOp(a0, 'rot', ((g % 360) + 360) % 360); return { rotated: list.map(i => i + 1), degrees: g }; }
          if (op === 'delete') {
            if (list.length >= d.pageCount) throw new Error('A document must keep at least one page.');
            C.pageOp(a0, 'del'); return { deleted: list.map(i => i + 1), pages_left: d.pageCount };
          }
          if (op === 'duplicate') { C.pageOp(a0, 'dup'); return { duplicated: list.map(i => i + 1), pages: d.pageCount }; }
          if (op === 'move') {
            const to = GP.clamp(Math.round(a.to || 1) - 1, 0, d.pageCount - 1);
            C.movePages(a0, list, to); return { moved: list.map(i => i + 1), before_page: to + 1 };
          }
          if (op === 'insert_blank') { e.view.gotoPage(list[0]); C.pageOp(a0, 'blank'); return { inserted_after: list[0] + 1, pages: d.pageCount }; }
          if (op === 'extract') {
            const r = await GP.dialogs.autoRun([{ range: list.map(i => i + 1).join(','), each: false }], () => a0.runP('extract'));
            return { extracted: list.map(i => i + 1), dialogs: r.log };
          }
          throw new Error('Unknown operation ' + op);
        } finally { a0.thumbs.selected = was; a0.thumbs.refresh && a0.thumbs.refresh(); if (d.pageCount !== n0) a0.updateStatus(); }
      },
    },
    {
      name: 'find_replace_text',
      description: 'Find words in the text of the pages themselves (not the markups) and replace them, keeping the look of the page.',
      input_schema: {
        type: 'object', required: ['find'],
        properties: { document: { type: ['integer', 'string'] }, find: { type: 'string' }, replace: { type: 'string' }, pages: { type: 'array', items: { type: 'integer' } }, match_case: { type: 'boolean' }, preview: { type: 'boolean', description: 'Only count the matches, change nothing' } },
      },
      run(a) {
        const e = docOf(a), d = e.doc, FR = GP.findReplace;
        if (!FR) throw new Error('Find and replace is not available in this build.');
        const pages = a.pages && a.pages.length ? a.pages.map(n => Math.round(n) - 1).filter(i => i >= 0 && i < d.pageCount) : [...Array(d.pageCount).keys()];
        const hits = FR.scan(d, pages, String(a.find), { matchCase: !!a.match_case });
        const where = hits.slice(0, 40).map(h => ({ page: h.page + 1, text: h.text, rect: h.r.map(r2) }));
        if (a.preview || a.replace == null) return { found: hits.length, matches: where, note: a.replace == null ? 'Nothing was changed: give "replace" to change them.' : 'Nothing was changed.' };
        const n = FR.replace(d, hits, String(a.replace), tr('AI: replace text'));
        return { found: hits.length, replaced: n, matches: where };
      },
    },
    {
      name: 'form_fields',
      description: 'The form fields of the document: list them, or fill one in.',
      input_schema: { type: 'object', properties: { document: { type: ['integer', 'string'] }, action: { type: 'string', enum: ['list', 'set'], description: 'Default list' }, name: { type: 'string' }, value: { type: 'string' } } },
      run(a) {
        const e = docOf(a), d = e.doc, all = [];
        for (let i = 0; i < d.pageCount; i++) {
          try { d.page(i).getWidgets().forEach(w => all.push({ page: i, w, name: w.getName ? w.getName() : (w.getLabel ? w.getLabel() : ''), type: w.getFieldType() })); } catch (err) { }
        }
        const read = x => { try { return x.w.getValue(); } catch (err) { return ''; } };
        if ((a.action || 'list') === 'list') {
          if (!all.length) return { fields: [], note: 'This document has no form fields.' };
          return { fields: all.map(x => ({ name: x.name, type: x.type, value: read(x), page: x.page + 1 })) };
        }
        const want = String(a.name || '').toLowerCase();
        const f = all.find(x => String(x.name) === a.name) || all.find(x => String(x.name).toLowerCase() === want);
        if (!f) throw new Error(`No form field "${a.name}". There are: ` + (all.map(x => x.name).join(', ') || '(none)'));
        const val = a.value == null ? '' : String(a.value);
        d.pushUndo(tr('AI: fill in a form field'), true);
        try { if (f.type === 'combobox' || f.type === 'listbox') f.w.setChoiceValue(val); else if (f.type === 'checkbox' || f.type === 'radiobutton') { if (/^(1|true|yes|on|x)$/i.test(val)) f.w.toggle(); } else f.w.setTextValue(val); }
        catch (err) { throw new Error('That field would not take "' + val + '": ' + err.message); }
        f.w.update && f.w.update();
        d.dirty = true; d.changed('page', f.page);
        return { name: f.name, type: f.type, value: read(f), page: f.page + 1 };
      },
    },
    {
      name: 'list_skills',
      description: 'The skills this person has taught you: saved jobs with their own instructions. Each has an id, a name, when to use it and what it asks for first.',
      input_schema: { type: 'object', properties: {} },
      run() {
        if (!GP.skills) return { skills: [] };
        return { skills: GP.skills.list().map(s => ({ skill: s.id, name: s.name, about: s.about || undefined, use_when: s.when || undefined, works_on: s.scope, asks_for: (s.inputs || []).map(i => i.key) })) };
      },
    },
    {
      name: 'run_skill',
      description: 'Get a saved skill\'s instructions, filled in for the sheet in hand, and follow them. Use this as soon as what the person asked for matches a skill from list_skills - the skill is how this person wants that job done, so follow it rather than working it out yourself.',
      input_schema: { type: 'object', required: ['skill'], properties: { skill: { type: 'string', description: 'The skill id or its name' }, inputs: { type: 'object', description: 'Answers to what the skill asks for; anything left out uses its usual answer' } } },
      run(a) {
        if (!GP.skills) throw new Error('Skills are not available in this build.');
        const sk = GP.skills.find(String(a.skill || ''));
        if (!sk) throw new Error(`There is no skill "${a.skill}". Use list_skills.`);
        const vals = {};
        for (const i of sk.inputs || []) vals[i.key] = (a.inputs && a.inputs[i.key] != null) ? a.inputs[i.key] : i.value;
        if (app().assistant) app().assistant.lastSkill = sk.id;
        return { skill: sk.id, name: sk.name, instructions: GP.skills.prompt(sk, vals, app()) };
      },
    },
    {
      name: 'save_skill',
      description: 'Write down a job as a skill, so the person can ask for it again by name from the AI panel, the Tool Chest or a command. Use this when they ask you to remember how something was done, or to make a skill. Pass the id of an existing skill to change it instead.',
      input_schema: {
        type: 'object', required: ['name', 'steps'],
        properties: {
          name: { type: 'string' }, steps: { type: 'string', description: 'The instructions, in the person\'s own terms. Put {{page}} where the sheet number goes, and {{something}} for anything the skill should ask for first.' },
          about: { type: 'string', description: 'One line: what it does' }, when: { type: 'string', description: 'When you should pick this skill by yourself' },
          icon: { type: 'string' }, scope: { type: 'string', enum: ['page', 'document', 'selection'] },
          look: { type: 'boolean', description: 'Start by looking at a picture of the sheet' }, text: { type: 'boolean', description: 'Start by reading the text of the sheet' }, marks: { type: 'boolean', description: 'Start by listing the markups' },
          inputs: { type: 'array', description: 'What to ask first', items: { type: 'object', properties: { key: { type: 'string' }, label: { type: 'string' }, type: { type: 'string', enum: ['text', 'textarea', 'number', 'select', 'checkbox'] }, options: { type: 'string' }, value: { type: 'string' } } } },
          id: { type: 'string', description: 'Only to change a skill that is already there' },
        },
      },
      run(a) {
        if (!GP.skills) throw new Error('Skills are not available in this build.');
        const was = a.id ? GP.skills.find(a.id) : null;
        if (a.id && !was) throw new Error(`There is no skill "${a.id}".`);
        const sk = Object.assign(GP.skills.blank(), was || {}, {
          id: was ? was.id : '', name: String(a.name), steps: String(a.steps),
          about: a.about != null ? String(a.about) : (was ? was.about : ''),
          when: a.when != null ? String(a.when) : (was ? was.when : ''),
          icon: a.icon || (was ? was.icon : 'ai'), scope: a.scope || (was ? was.scope : 'page'),
          look: a.look != null ? !!a.look : (was ? was.look : true),
          text: a.text != null ? !!a.text : (was ? was.text : true),
          marks: a.marks != null ? !!a.marks : (was ? was.marks : false),
          builtin: false,
        });
        if (Array.isArray(a.inputs)) sk.inputs = a.inputs.filter(i => i && i.key).map(i => ({ key: String(i.key).replace(/[^a-zA-Z0-9_]/g, '_'), label: String(i.label || i.key), type: i.type || 'text', options: i.options || '', value: i.value == null ? '' : i.value }));
        GP.skills.save(sk);
        GP.dialogs.toast(tr('Skill saved: {n}').replace('{n}', sk.name));
        return { skill: sk.id, name: sk.name, saved: true, note: tr('It is now a button in the AI panel, a tool in the Tool Chest and the command skill_{id}.').replace('{id}', sk.id) };
      },
    },
    {
      name: 'ask_user',
      description: 'Ask the person a question in the window and wait for the answer, when a choice is theirs to make and the drawing cannot tell you.',
      input_schema: { type: 'object', required: ['question'], properties: { question: { type: 'string' }, options: { type: 'array', items: { type: 'string' }, description: 'Offer these answers to pick from' } } },
      async run(a) {
        const was = GP.dialogs.auto; GP.dialogs.auto = null;            // this one is for the person
        try {
          if (a.options && a.options.length) {
            const r = await GP.dialogs.form(tr('The assistant asks'), [{ key: 'v', label: String(a.question), type: 'select', options: a.options.map(String), value: String(a.options[0]) }], { noCustom: true });
            return { answer: r ? r.v : null, cancelled: !r };
          }
          const r = await GP.dialogs.prompt(String(a.question), '', tr('The assistant asks'));
          return { answer: r, cancelled: r == null };
        } finally { GP.dialogs.auto = was; }
      },
    },
  );
})();
