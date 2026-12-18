/* Batch processing: run a saved sequence of steps over many drawings at once.
 *
 * A recipe is a list of steps with their settings - stamp a revision, add Bates numbers, flatten the
 * markups, compress, export the takeoff. Recipes are saved, so the same job runs the same way next
 * month. Inputs are the open documents, files you pick, or (in the desktop app) a folder; the result
 * is saved beside the originals or downloaded, and a report says what happened to each file.
 *
 * Unlike a general PDF editor's batch tool, the steps include this app's own work: recount a set,
 * re-export the measurement summary, link the sheet tags, apply a layer standard. */
(function () {
  'use strict';
  const GP = window.GP, tr = GP.tr;
  const D = () => GP.dialogs;
  const S = () => GP.settings;
  const all = doc => [...Array(doc.pageCount).keys()];

  /** Make doc the drawing being looked at while fn runs: commands work on the open tab. A file picked
   *  for the batch is shown in a tab of its own only while its commands run. */
  async function withDocOpen(app, doc, fn) {
    app = app || GP.app;
    if (!app || !app.addDoc) throw new Error(tr('This step needs the Guava window open'));
    const was = app.active;
    let k = app.docs.findIndex(d => d.doc === doc), added = false;
    if (k < 0) { app.addDoc(doc); added = true; }
    else if (app.active !== k) app.activate(k);
    try { return await fn(app); }
    finally {
      if (added) app.detachDoc(doc);
      if (was >= 0 && was < app.docs.length && app.active !== was) app.activate(was);
    }
  }
  const pagesFor = (doc, o, cur) => {
    const n = doc.pageCount;
    if (o.pages === 'all') return [...Array(n).keys()];
    if (o.pages === 'first') return [0];
    if (o.pages === 'last') return [n - 1];
    if (o.pages === 'range') return D().parseRange(o.range, n);
    return cur != null ? [Math.min(cur, n - 1)] : [0];
  };
  /** How far to move something drawn on a sheet with bounds sb so it keeps its place on a sheet with
   *  bounds pb: the same distance from a corner, from the middle, or the same place. */
  const anchorShift = (pb, sb, a) => D().anchorShift(pb, sb, a);
  const ANCHORS = () => [['br', tr('From the bottom right corner (title block)')], ['bl', tr('From the bottom left corner')], ['tr', tr('From the top right corner')], ['tl', tr('From the top left corner')], ['c', tr('From the middle of the sheet')], ['same', tr('Same place, whatever the sheet size')]];
  /** The tools that work on a box dragged on the page, for the region step. */
  const NOT_REGION = new Set(['capture', 'vsearch', 'textbox']);
  const QUIET_REGION = new Set(['erasecontent', 'eraser', 'mask', 'rect', 'ellipse', 'cloud', 'redactbox']);
  const regionTools = () => {
    const all = [...((GP.TOOL_SETS && GP.TOOL_SETS.RECT_DRAG) || [])].filter(t => !NOT_REGION.has(t));
    const first = ['erasecontent', 'eraser', 'redactbox', 'mask', 'crop', 'link'];
    const label = t => t === 'eraser' ? tr('Erase markups only') : t === 'erasecontent' ? tr('Erase content (text, pictures, lines and markups)') : t === 'mask' ? tr('White-out box') : t === 'redactbox' ? tr('Redact') : t === 'crop' ? tr('Crop the pages to it') : (GP.app && GP.app.toolLabel ? GP.app.toolLabel(t) : t);
    return first.filter(t => t === 'eraser' || all.includes(t)).concat(all.filter(t => !first.includes(t))).map(t => [t, label(t)]);
  };
  const regionLabel = t => (regionTools().find(x => x[0] === t) || [t, t])[1];
  const answerSummary = o => {
    const parts = [];
    for (const a of o.answers || []) {
      if (a.fn === 'form' && a.value && typeof a.value === 'object') for (const f of a.fields || []) {
        const v = a.value[f.key]; if (v === '' || v == null || v === false) continue;
        const opt = Array.isArray(f.options) ? f.options.find(x => Array.isArray(x) ? String(x[0]) === String(v) : String(x) === String(v)) : null;
        parts.push((f.label || f.key) + ': ' + (v === true ? tr('yes') : opt && Array.isArray(opt) ? opt[1] : v));
      }
      else if (a.fn === 'confirm') parts.push((a.title || tr('Question')) + ': ' + (a.value ? tr('yes') : tr('no')));
      else if (a.fn === 'prompt' && a.value != null) parts.push((a.title || tr('Answer')) + ': ' + a.value);
    }
    return parts;
  };

  // ---------------------------------------------------------------- the steps
  /* Each step: id, label, group, fields (what to ask), run(doc, o, ctx) -> a line for the report.
     run may be async. `ctx` carries { app, name, set, out } - out collects extra files to deliver. */
  const STEPS = [
    // ---- anything the app can do
    {
      id: 'command', label: () => tr('Any command'), group: () => tr('Any command or tool'),
      title: o => {
        const a = o.cmd && GP.app && GP.app.actions[o.cmd];
        return a ? tr('Command: {c}').replace('{c}', String(a.label).replace(/\.\.\.$/, '')) : tr('Any command');
      },
      summary: o => answerSummary(o).concat(o.pages && o.pages !== 'current' ? [tr('Pages') + ': ' + ({ all: tr('every page'), first: tr('first page'), last: tr('last page'), range: o.range }[o.pages] || '')] : []),
      fields: () => [
        { key: 'cmd', label: tr('Command'), value: '' },
        { key: 'pages', label: tr('Run it on'), type: 'select', value: 'current', options: [['current', tr('Once per file')], ['all', tr('Each page in turn')], ['first', tr('The first page')], ['last', tr('The last page')], ['range', tr('These pages')]] },
        { key: 'range', label: tr('Pages'), value: '' },
      ],
      configure: (st, app) => configureCommand(st, app),
      async run(doc, o, ctx) {
        const app = ctx.app || GP.app;
        if (!o.cmd) throw new Error(tr('No command chosen for this step'));
        if (!app || !app.actions[o.cmd]) throw new Error(tr('No such command in this version: {c}').replace('{c}', o.cmd));
        if (app.actions[o.cmd].tool) throw new Error(tr('A drawing tool needs a place on the page: use the step "Add markups drawn with any tool"'));
        return withDocOpen(app, doc, async () => {
          const v = app.view(), pages = pagesFor(doc, o);
          const each = o.pages && o.pages !== 'current';
          let done = 0; const skipped = [];
          // page commands act on the pages ticked in the thumbnails: tick just the one being done
          const th = app.thumbs, keepSel = th && th.selected;
          try {
            for (const i of each ? pages : [null]) {
              if (th) th.selected = new Set(i != null ? [i] : []);
              if (i != null && v) { v.gotoPage(i); await new Promise(r => setTimeout(r)); }
              const r = await GP.macros.play({ steps: [{ id: o.cmd, answers: JSON.parse(JSON.stringify(o.answers || [])) }] }, { app, doc, quiet: true });
              done += r.done; skipped.push(...r.skipped);
            }
          } finally { if (th) th.selected = keepSel || new Set(); }
          if (!done && skipped.length) throw new Error(skipped[0]);
          if (skipped.length) ctx.warn.push(ctx.name + ': ' + skipped.join('; '));
          return each ? tr('{n} pages').replace('{n}', pages.length) : tr('done');
        });
      },
    },
    {
      id: 'markups', label: () => tr('Add markups drawn with any tool'), group: () => tr('Any command or tool'),
      title: o => tr('Add {n} markups').replace('{n}', (o.items || []).length),
      summary: o => [{ same: tr('the page they were drawn on'), all: tr('every page'), first: tr('first page'), last: tr('last page'), range: tr('pages {r}').replace('{r}', o.range || '') }[o.pages || 'same'],
        { tl: tr('from the top left corner'), tr: tr('from the top right corner'), bl: tr('from the bottom left corner'), br: tr('from the bottom right corner'), c: tr('from the middle'), same: tr('at the same place') }[o.anchor || 'br']],
      fields: () => [
        { key: 'pages', label: tr('Put them on'), type: 'select', value: 'same', options: [['same', tr('The same page number they were drawn on')], ['all', tr('Every page')], ['first', tr('The first page')], ['last', tr('The last page')], ['range', tr('These pages')]] },
        { key: 'range', label: tr('Pages'), value: '' },
        { key: 'anchor', label: tr('Keep them the same distance'), type: 'select', value: 'br', options: ANCHORS() },
        { key: 'skip', label: tr('Leave out a markup that is already there'), type: 'checkbox', value: true },
      ],
      configure: (st, app) => configureMarkups(st, app),
      run(doc, o, ctx) {
        const A = GP.annotations, items = o.items || [];
        if (!items.length) throw new Error(tr('No markups kept in this step. Open its settings and take the ones you drew.'));
        const n = doc.pageCount, added = [];
        let skipped = 0;
        const targets = o.pages === 'same' || !o.pages ? null : pagesFor(doc, o);
        doc.pushUndo(tr('Add markups'));
        for (const m0 of items) {
          const pages = targets || (m0.page < n ? [m0.page] : []);
          for (const i of pages) {
            const pb = doc.bounds(i), sb = m0._pb || pb;
            const [dx, dy] = anchorShift(pb, sb, o.anchor || 'br');
            const c = A.clone(m0);
            delete c._pb;
            A.move(c, dx, dy);
            c.page = i; c.id = GP.uid();
            if (o.skip !== false) {
              const sig = JSON.stringify([c.kind, c.text || '', A.allPoints(c).map(p => p.map(x => Math.round(x)))]);
              if ((doc.markups[i] || []).some(m => JSON.stringify([m.kind, m.text || '', A.allPoints(m).map(p => p.map(x => Math.round(x)))]) === sig)) { skipped++; continue; }
            }
            (doc.markups[i] = doc.markups[i] || []).push(c);
            added.push(c);
          }
        }
        if (added.length) doc.updateMarkups(added);
        return tr('{n} markups added').replace('{n}', added.length) + (skipped ? ' · ' + tr('{n} already there').replace('{n}', skipped) : '');
      },
    },
    {
      id: 'region', label: () => tr('Do something in a region (erase, crop, redact...)'), group: () => tr('Any command or tool'),
      title: o => tr('{t} in {n} regions').replace('{t}', regionLabel(o.tool || 'erasecontent')).replace('{n}', (o.regions || []).length),
      summary: o => [{ same: tr('the page they were drawn on'), all: tr('every page'), first: tr('first page'), last: tr('last page'), range: tr('pages {r}').replace('{r}', o.range || '') }[o.pages || 'same'],
        (ANCHORS().find(a => a[0] === (o.anchor || 'br')) || ['', ''])[1], o.tool === 'redactbox' && o.apply ? tr('redactions applied') : ''].concat(answerSummary(o)),
      fields: () => [
        { key: 'tool', label: tr('What to do in it'), type: 'select', value: 'erasecontent', options: regionTools() },
        { key: 'pages', label: tr('On'), type: 'select', value: 'same', options: [['same', tr('The same page number it was drawn on')], ['all', tr('Every page')], ['first', tr('The first page')], ['last', tr('The last page')], ['range', tr('These pages')]] },
        { key: 'range', label: tr('Pages'), value: '' },
        { key: 'anchor', label: tr('Keep the region the same distance'), type: 'select', value: 'br', options: ANCHORS() },
        { key: 'apply', label: tr('Apply the redactions (remove what is under them for good)'), type: 'checkbox', value: true },
      ],
      configure: (st, app, opts) => configureRegion(st, app, opts),
      async run(doc, o, ctx) {
        const regions = o.regions || [], tool = o.tool || 'erasecontent';
        if (!regions.length) throw new Error(tr('No region drawn for this step. Open its settings and draw one.'));
        const app = ctx.app || GP.app;
        return withDocOpen(app, doc, async () => {
          const v = app.view(), before = new Set(doc.allMarkups().map(m => m.id));
          let n = 0, gone = 0;
          for (const reg of regions) {
            const pages = !o.pages || o.pages === 'same' ? (reg.page < doc.pageCount ? [reg.page] : []) : pagesFor(doc, o);
            for (const i of pages) {
              const [dx, dy] = anchorShift(doc.bounds(i), reg.pb || doc.bounds(i), o.anchor || 'br');
              const r = [reg.r[0] + dx, reg.r[1] + dy, reg.r[2] + dx, reg.r[3] + dy];
              if (tool === 'eraser') {
                const ids = GP.commands.markupsInArea(doc, i, r).map(m => m.id);
                if (ids.length) { doc.removeMarkups(ids, tr('Erase')); gone += ids.length; }
              } else await GP.macros.withAnswers(o.answers, () => app.finishBox(v, tool, i, r, false, [r[0], r[1]]));
              n++;
            }
          }
          let applied = 0;
          if (tool === 'redactbox' && o.apply) {
            const red = doc.allMarkups().filter(m => m.kind === 'redact' && !before.has(m.id));
            if (red.length) { GP.commands.applyRedactionsTo(doc, red); applied = red.length; }
          }
          return tr('{t} in {n} places').replace('{t}', regionLabel(tool)).replace('{n}', n) + (gone ? ' · ' + tr('{n} markups erased').replace('{n}', gone) : '') + (applied ? ' · ' + tr('{n} redactions applied').replace('{n}', applied) : '');
        });
      },
    },
    // ---- marking the sheets
    {
      id: 'header', label: () => tr('Header, footer, page numbers, Bates'), group: () => tr('Mark the sheets'),
      fields: () => [
        { type: 'html', html: `<div class="hint">${tr('Codes')}: &lt;&lt;page&gt;&gt; &lt;&lt;pages&gt;&gt; &lt;&lt;date&gt;&gt; &lt;&lt;file&gt;&gt; &lt;&lt;bates&gt;&gt;</div>` },
        { key: 'tl', label: tr('Header left'), value: '' }, { key: 'tc', label: tr('Header center'), value: '' }, { key: 'tr', label: tr('Header right'), value: '' },
        { key: 'bl', label: tr('Footer left'), value: '' }, { key: 'bc', label: tr('Footer center'), value: '' }, { key: 'br', label: tr('Footer right'), value: '<<bates>>' },
        { key: 'size', label: tr('Font size'), type: 'number', value: 10 }, { key: 'margin', label: tr('Margin (pt)'), type: 'number', value: 24 }, { key: 'color', label: tr('Color'), type: 'color', value: '#000000' },
        { key: 'batesPrefix', label: tr('Bates prefix'), value: '' }, { key: 'batesStart', label: tr('Bates start'), type: 'number', value: 1 }, { key: 'batesDigits', label: tr('Bates digits'), type: 'number', value: 6 }, { key: 'batesSuffix', label: tr('Bates suffix'), value: '' },
        { key: 'continue', label: tr('Carry the Bates numbers on from one file to the next'), type: 'checkbox', value: true },
      ],
      run(doc, o, ctx) {
        const start = o.continue && ctx.bates ? ctx.bates : (+o.batesStart || 1);
        GP.background.headerFooter(doc, all(doc), Object.assign({}, o, { batesStart: start }));
        ctx.bates = start + doc.pageCount;
        return tr('{n} pages').replace('{n}', doc.pageCount) + (/<<bates>>/.test([o.tl, o.tc, o.tr, o.bl, o.bc, o.br].join(' ')) ? ' · ' + tr('Bates from {n}').replace('{n}', start) : '');
      },
    },
    {
      id: 'sign', label: () => tr('Sign or seal: your signature, initials or a seal image'), group: () => tr('Mark the sheets'),
      fields: () => [
        { key: 'what', label: tr('Put on'), type: 'select', value: 'signature', options: [['signature', tr('My signature')], ['initials', tr('My initials')]].concat(GP.stamps.library().map(l => ['lib:' + l.name, tr('Seal / stamp image: {n}').replace('{n}', l.name)])) },
        { key: 'pages', label: tr('Pages'), type: 'select', value: 'all', options: [['all', tr('Every page')], ['first', tr('The first page')], ['last', tr('The last page')], ['list', tr('These pages:')]] },
        { key: 'list', label: tr('Pages (e.g. 1, 3-5)'), value: '' },
        { key: 'corner', label: tr('Where'), type: 'select', value: 'br', options: [['br', tr('Bottom right')], ['bl', tr('Bottom left')], ['tr', tr('Top right')], ['tl', tr('Top left')], ['bc', tr('Bottom center')]] },
        { key: 'width', label: tr('Width (in)'), type: 'number', value: 2, min: 0.2, step: 0.25 },
        { key: 'dx', label: tr('In from the side (in)'), type: 'number', value: 0.75, step: 0.125 },
        { key: 'dy', label: tr('In from the top or bottom (in)'), type: 'number', value: 0.75, step: 0.125 },
        { key: 'date', label: tr('Date under it'), type: 'checkbox', value: true },
        { key: 'lock', label: tr('Lock it (cannot be moved by mistake)'), type: 'checkbox', value: true },
        { type: 'html', html: `<p class="hint">${tr('Set up your signature and initials with Sign (G) first; add a seal image to the stamp library (Stamp > Image...) to offer it here. This puts a visible signature, not a certificate signature.')}</p>` },
      ],
      async run(doc, o) {
        const img = o.what && o.what.startsWith('lib:') ? (GP.stamps.library().find(l => 'lib:' + l.name === o.what) || {}).img : GP.signatures.get(o.what || 'signature');
        if (!img) throw new Error(o.what && o.what.startsWith('lib:') ? tr('That seal image is not in the stamp library') : tr('Set up your signature first (Sign, G)'));
        const [iw, ih] = await GP.stamps.imageSize(img);
        const n = doc.pageCount, A = GP.annotations;
        const pages = o.pages === 'first' ? [0] : o.pages === 'last' ? [n - 1] : o.pages === 'list' ? GP.dialogs.parseRange(o.list || '', n) : all(doc);
        doc.pushUndo(tr('Sign'));
        for (const i of pages) {
          const b = doc.bounds(i), w = Math.max(14, (+o.width || 2) * 72), h = w * ih / iw, dx = (+o.dx || 0) * 72, dy = (+o.dy || 0) * 72, dateH = o.date ? 14 : 0;
          const left = o.corner === 'bl' || o.corner === 'tl' ? b[0] + dx : o.corner === 'bc' ? (b[0] + b[2]) / 2 - w / 2 : b[2] - dx - w;
          const top = o.corner === 'tl' || o.corner === 'tr' ? b[1] + dy : b[3] - dy - h - dateH;
          const m = A.create('image', i, { rect: [left, top, left + w, top + h] });
          m.props.img = img; m.props.sig = o.what && o.what.startsWith('lib:') ? 'seal' : o.what; m.locked = !!o.lock;
          m.subject = o.what && o.what.startsWith('lib:') ? tr('Seal') : tr('Signature');
          doc.markups[i].push(m);
          if (o.date) { const t = A.create('date', i, { rect: [left, top + h + 1, left + w, top + h + dateH] }); t.text = GP.today(); t.props.fontsize = 9; t.locked = !!o.lock; doc.markups[i].push(t); }
          doc.changed('markups', i);
        }
        return tr('{n} pages signed').replace('{n}', pages.length);
      },
    },
    {
      id: 'watermark', label: () => tr('Watermark'), group: () => tr('Mark the sheets'),
      fields: () => [
        { key: 'text', label: tr('Text'), value: tr('DRAFT') }, { key: 'size', label: tr('Font size'), type: 'number', value: 72 },
        { key: 'angle', label: tr('Angle (degrees)'), type: 'number', value: 45 }, { key: 'color', label: tr('Color'), type: 'color', value: '#c00000' },
        { key: 'opacity', label: tr('Opacity'), type: 'range', min: 0.1, max: 1, step: 0.05, value: 0.3 }, { key: 'behind', label: tr('Behind the page content'), type: 'checkbox', value: false },
      ],
      run(doc, o) { GP.background.watermark(doc, all(doc), o); return o.text; },
    },
    {
      id: 'background', label: () => tr('Background color'), group: () => tr('Mark the sheets'),
      fields: () => [{ key: 'color', label: tr('Color'), type: 'color', value: '#fffbe6' }],
      run(doc, o) { GP.background.background(doc, all(doc), o.color); return o.color; },
    },
    {
      id: 'remove_marks', label: () => tr('Remove watermarks, headers and backgrounds'), group: () => tr('Mark the sheets'),
      fields: () => [
        { key: 'wm', label: tr('Watermarks'), type: 'checkbox', value: true },
        { key: 'hf', label: tr('Headers and footers'), type: 'checkbox', value: true },
        { key: 'bg', label: tr('Backgrounds'), type: 'checkbox', value: false },
      ],
      run(doc, o) {
        let n = 0;
        if (o.wm) n += GP.background.removeWatermarks(doc, all(doc));
        if (o.hf) n += GP.background.removeHeaderFooter(doc, all(doc));
        if (o.bg) n += GP.background.removeBackground(doc, all(doc));
        return tr('Removed {n}').replace('{n}', n);
      },
    },
    // ---- the pages
    {
      id: 'rotate', label: () => tr('Rotate pages'), group: () => tr('Pages'),
      fields: () => [{ key: 'by', label: tr('Turn by'), type: 'select', options: [['90', '90° ' + tr('right')], ['-90', '90° ' + tr('left')], ['180', '180°']], value: '90' },
      { key: 'only', label: tr('Only pages'), type: 'select', options: [['all', tr('All')], ['land', tr('Landscape only')], ['port', tr('Portrait only')]], value: 'all' }],
      run(doc, o) {
        let n = 0;
        doc.docOp(tr('Rotate pages'), () => {
          for (const i of all(doc)) {
            const b = doc.bounds(i), land = (b[2] - b[0]) > (b[3] - b[1]);
            if (o.only === 'land' && !land) continue;
            if (o.only === 'port' && land) continue;
            const pg = doc.mdoc.loadPage(i).getObject();
            pg.put('Rotate', (((+(pg.get('Rotate') || 0)) + (+o.by)) % 360 + 360) % 360);
            n++;
          }
        });
        return tr('{n} pages').replace('{n}', n);
      },
    },
    {
      id: 'labels', label: () => tr('Page labels from the sheet numbers'), group: () => tr('Pages'),
      fields: () => [{ type: 'html', html: `<p class="hint">${tr('Reads the sheet number out of each title block and uses it as the page label, so the page box shows A-101 rather than 7.')}</p>` }],
      run(doc, o, ctx) {
        let n = 0; const labels = [];
        for (const i of all(doc)) { const s = GP.sheetLinks.sheetNumber(doc, i); labels.push(s ? s.name : ''); if (s) n++; }
        if (n) doc.docOp(tr('Page labels'), () => labels.forEach((l, i) => { if (l) doc.mdoc.setPageLabels(i, undefined, l, 1); }));
        return tr('{n} sheet numbers read').replace('{n}', n);
      },
    },
    {
      id: 'sheet_links', label: () => tr('Link detail, section and elevation tags to their sheets'), group: () => tr('Pages'),
      fields: () => [
        { key: 'details', label: tr('Go straight to the drawing on the sheet when it can be found'), type: 'checkbox', value: true },
        { key: 'replace', label: tr('Replace the links made before'), type: 'checkbox', value: true },
      ].concat(GP.sheetLinks.KINDS().map(([k, l]) => ({ key: 'k_' + k, label: tr('Link: {k}').replace('{k}', l), type: 'checkbox', value: true })),
        [{ key: 'look', label: tr('Look for (sheet numbers, names or tag text; empty = all)'), value: '' }]),
      async run(doc, o) {
        const SL = GP.sheetLinks;
        await SL.readAll(doc, all(doc));
        const lines = all(doc).map(i => SL.lines(doc, i));
        const nums = all(doc).map(i => SL.sheetNumber(doc, i, lines[i]));
        const names = nums.map(s => s ? s.name : '');
        if (!names.some(Boolean)) return tr('no sheet numbers found');
        const sheetNames = all(doc).map(i => SL.sheetName(doc, i, lines[i], nums[i]));
        const kinds = SL.KINDS().map(k => k[0]).filter(k => o['k_' + k] !== false);
        const r = await SL.apply(doc, names, Object.assign({}, o, { kinds }), () => { }, null, sheetNames);
        return r ? tr('{n} tags to {s} sheets').replace('{n}', r.made).replace('{s}', r.sheets) : tr('nothing to link');
      },
    },
    {
      id: 'ocr', label: () => tr('Recognize text (OCR)'), group: () => tr('Pages'),
      fields: () => [
        { key: 'lang', label: tr('Language'), type: 'select', options: [['eng', 'English'], ['spa', 'Español'], ['eng+spa', 'English + Español'], ['fra', 'Français'], ['deu', 'Deutsch'], ['hin', 'Hindi']], value: GP.language() === 'es' ? 'spa' : 'eng' },
        { key: 'skip', label: tr('Skip pages that already have text'), type: 'checkbox', value: true },
        { type: 'html', html: `<p class="hint">${tr('Slow: allow a few seconds a page. English works offline.')}</p>` },
      ],
      async run(doc, o, ctx) {
        const pages = all(doc).filter(i => !o.skip || doc.pageText(i).trim().length < 20);
        if (!pages.length) return tr('every page already has text');
        const n = await GP.ocr.pages(doc, pages, o.lang, m => ctx.set(ctx.name + ' — ' + m));
        return tr('{n} words on {p} pages').replace('{n}', n).replace('{p}', pages.length);
      },
    },
    // ---- markups and takeoff
    {
      id: 'flatten', label: () => tr('Flatten the markups into the page'), group: () => tr('Markups and takeoff'),
      fields: () => [{ key: 'forms', label: tr('Also flatten form fields'), type: 'checkbox', value: false }, { key: 'keep', label: tr('Keep them so Unflatten can give them back'), type: 'checkbox', value: true }],
      run(doc, o) {
        const n = GP.flat.flatten(doc, { forms: !!o.forms, keep: o.keep !== false });
        return tr('{n} markups').replace('{n}', n);
      },
    },
    {
      id: 'unflatten', label: () => tr('Unflatten: give back markups flattened by Guava PDF'), group: () => tr('Markups and takeoff'),
      fields: () => [],
      run(doc) { return tr('{n} markups').replace('{n}', GP.flat.unflatten(doc)); },
    },
    {
      id: 'delete_markups', label: () => tr('Delete markups'), group: () => tr('Markups and takeoff'),
      fields: () => [
        { key: 'who', label: tr('By author (empty = anyone)'), value: '' },
        { key: 'status', label: tr('With status'), type: 'select', options: [['', tr('Any status')], ['Accepted', tr('Accepted')], ['Rejected', tr('Rejected')], ['Completed', tr('Completed')]], value: '' },
        { key: 'measures', label: tr('Keep measurements'), type: 'checkbox', value: true },
      ],
      run(doc, o) {
        const ids = doc.allMarkups().filter(m =>
          (!o.who || (m.author || '') === o.who) && (!o.status || m.status === o.status) && !(o.measures && GP.annotations.isMeasure(m.kind))).map(m => m.id);
        if (ids.length) doc.removeMarkups(ids, tr('Delete markups'));
        return tr('{n} deleted').replace('{n}', ids.length);
      },
    },
    {
      id: 'takeoff', label: () => tr('Export the measurement summary'), group: () => tr('Markups and takeoff'),
      fields: () => [
        { key: 'fmt', label: tr('As'), type: 'select', options: [['xlsx', tr('Excel workbook (.xlsx)')], ['csv', 'CSV']], value: 'xlsx' },
        { key: 'one', label: tr('One workbook for every file together'), type: 'checkbox', value: true },
      ],
      run(doc, o, ctx) {
        const rows = GP.reports.measureRows(doc);
        if (!rows.length) return tr('no measurements');
        if (o.one) { ctx.takeoff = (ctx.takeoff || []).concat(rows.map(r => [ctx.name].concat(r))); return tr('{n} measurements').replace('{n}', rows.length); }
        const nm = GP.basename(ctx.name) + '-measurements';
        ctx.out.push(o.fmt === 'csv'
          ? { name: nm + '.csv', data: GP.reports.csv([GP.reports.MEASURE_HEAD].concat(rows)), type: 'text/csv' }
          : { name: nm + '.xlsx', data: GP.exporter.xlsxFromRows([{ name: tr('Measurements'), rows: [GP.reports.MEASURE_HEAD].concat(rows) }]), type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
        return tr('{n} measurements').replace('{n}', rows.length);
      },
    },
    {
      id: 'review_log', label: () => tr('Export the markup review log'), group: () => tr('Markups and takeoff'),
      fields: () => [
        { key: 'fmt', label: tr('As'), type: 'select', options: [['docx', tr('Word document (.docx)')], ['xlsx', tr('Excel workbook (.xlsx)')]], value: 'docx' },
        { key: 'one', label: tr('One document for every file together'), type: 'checkbox', value: true },
      ],
      run(doc, o, ctx) {
        const rows = GP.reports.commentRows(doc);
        if (!rows.length) return tr('no markups');
        if (o.one) { ctx.log = (ctx.log || []).concat(rows.map(r => [ctx.name].concat(r))); return tr('{n} markups').replace('{n}', rows.length); }
        ctx.out.push(GP.reports.logFile(GP.basename(ctx.name), [GP.reports.COMMENT_HEAD].concat(rows), o.fmt, ctx.name));
        return tr('{n} markups').replace('{n}', rows.length);
      },
    },
    {
      id: 'layer_std', label: () => tr('Apply a layer standard'), group: () => tr('Markups and takeoff'),
      fields: () => [
        { key: 'layers', label: tr('Layers to make sure exist (one per line, name = color)'), type: 'textarea', value: 'DIMS = #ff0000\nNOTES = #0070c0\nTAKEOFF = #8b9e35' },
        { key: 'move', label: tr('Put markups that are on no layer onto'), value: 'NOTES' },
      ],
      run(doc, o) {
        const want = (o.layers || '').split('\n').map(l => l.trim()).filter(Boolean).map(l => { const [n, c] = l.split('='); return { name: (n || '').trim(), color: (c || '').trim() || null }; }).filter(l => l.name);
        let made = 0, moved = 0;
        doc.pushUndo(tr('Apply a layer standard'), true);
        for (const w of want) if (!doc.cad.layers.some(l => l.name === w.name)) { doc.cad.layers.push({ name: w.name, color: w.color, width: null, on: true, lock: false }); made++; }
        if (o.move) for (const m of doc.allMarkups()) if (!m.layer || m.layer === '0') { m.layer = o.move; moved++; }
        doc.changed('doc');
        return tr('{a} layers added, {b} markups moved').replace('{a}', made).replace('{b}', moved);
      },
    },
    // ---- finishing
    {
      id: 'redact', label: () => tr('Apply the redaction marks'), group: () => tr('Finish'),
      fields: () => [{ type: 'html', html: `<p class="hint">${tr('Blacks out whatever is under each redaction mark, for good. Marks are made with the Redact tool or by Search & redact.')}</p>` }],
      run(doc) {
        const n = doc.allMarkups().filter(m => m.kind === 'redact').length;
        if (!n) return tr('no redaction marks');
        GP.commands.applyRedactionsTo(doc);
        return tr('{n} applied').replace('{n}', n);
      },
    },
    {
      id: 'pii', label: () => tr('Find personal information and redact it'), group: () => tr('Finish'),
      fields: () => GP.pii.fields(),
      run(doc, o) {
        const hits = GP.pii.scan(doc, o);
        if (!hits.length) return tr('nothing found');
        GP.pii.mark(doc, hits);
        if (o.apply) GP.commands.applyRedactionsTo(doc);
        return tr('{n} found{a}').replace('{n}', hits.length).replace('{a}', o.apply ? ', ' + tr('redacted') : ', ' + tr('marked for review'));
      },
    },
    {
      id: 'sanitize', label: () => tr('Sanitize (remove hidden data)'), group: () => tr('Finish'),
      fields: () => [
        { key: 'meta', label: tr('Metadata (title, author, XMP)'), type: 'checkbox', value: true }, { key: 'files', label: tr('Attached files'), type: 'checkbox', value: true },
        { key: 'js', label: tr('Scripts and automatic actions'), type: 'checkbox', value: true },
      ],
      run(doc, o) { doc.pushUndo(tr('Sanitize document'), true); GP.commands.scrub(doc, o); doc.changed('doc'); return tr('done'); },
    },
    {
      id: 'props', label: () => tr('Set the document properties'), group: () => tr('Finish'),
      fields: () => [
        { key: 'Title', label: tr('Title') + ' (<<file>>)', value: '<<file>>' }, { key: 'Author', label: tr('Author'), value: 'A2Z Millwork Design LLC' },
        { key: 'Subject', label: tr('Subject'), value: '' }, { key: 'Keywords', label: tr('Keywords'), value: '' },
      ],
      run(doc, o, ctx) {
        doc.pushUndo(tr('Document properties'), true);
        for (const k of ['Title', 'Author', 'Subject', 'Keywords']) {
          const v = String(o[k] || '').replace(/<<file>>/g, GP.basename(ctx.name)).replace(/<<date>>/g, GP.today());
          if (v) doc.mdoc.setMetaData('info:' + k, v);
        }
        doc.dirty = true;
        return o.Title ? String(o.Title).replace(/<<file>>/g, GP.basename(ctx.name)) : tr('done');
      },
    },
    {
      id: 'macro', label: () => tr('Run a recorded macro'), group: () => tr('Finish'),
      fields: () => [{ key: 'name', label: tr('Which macro'), type: 'select', options: (GP.macros ? GP.macros.list() : []).map(m => [m.name, m.name]), value: '' }],
      async run(doc, o, ctx) {
        const m = GP.macros && GP.macros.find(o.name);
        if (!m) throw new Error(tr('No macro called "{n}"').replace('{n}', o.name));
        const r = await withDocOpen(ctx.app, doc, app => GP.macros.play(m, { app, doc, quiet: true }));
        if (r.skipped.length) ctx.warn.push(tr('{f}: {n} macro steps were skipped').replace('{f}', ctx.name).replace('{n}', r.skipped.length));
        return tr('{n} steps').replace('{n}', r.done);
      },
    },
    {
      id: 'pdfa', label: () => tr('Make it PDF/A for archiving'), group: () => tr('Finish'),
      fields: () => GP.pdfa.fields(),
      async run(doc, o, ctx) {
        const r = await GP.pdfa.convert(doc, o);
        if (r.problems.length) ctx.warn.push(ctx.name + ': ' + r.problems.slice(0, 3).map(p => p.text).join('; ') + (r.problems.length > 3 ? ` (+${r.problems.length - 3})` : ''));
        return r.problems.length ? tr('{n} things PDF/A does not allow, left as they are').replace('{n}', r.problems.length) : tr('PDF/A-{v}').replace('{v}', o.level || '2b');
      },
    },
    {
      id: 'security', label: () => tr('Password and permissions'), group: () => tr('Finish'),
      fields: () => [
        { key: 'user', label: tr('Password to open (empty = anyone can open it)'), type: 'password', value: '' },
        { key: 'owner', label: tr('Permissions password'), type: 'password', value: '' },
        { key: 'method', label: tr('Encryption'), type: 'select', options: [['aes-256', 'AES 256-bit'], ['aes-128', 'AES 128-bit']], value: 'aes-256' },
        { key: 'print', label: tr('Allow printing'), type: 'checkbox', value: true }, { key: 'copy', label: tr('Allow copying text and pictures'), type: 'checkbox', value: false },
        { key: 'modify', label: tr('Allow changing the document'), type: 'checkbox', value: false }, { key: 'annot', label: tr('Allow comments and filling in forms'), type: 'checkbox', value: true },
      ],
      run(doc, o) {
        if (!o.user && !o.owner) return tr('no password given, skipped');
        let P = -3904;
        if (o.print) P |= 4 | 2048; if (o.modify) P |= 8; if (o.copy) P |= 16 | 512; if (o.annot) P |= 32 | 256;
        doc.security = { user: o.user, owner: o.owner || o.user, method: o.method, perms: P, allow: { print: o.print, copy: o.copy, modify: o.modify, annot: o.annot, assemble: false } };
        doc.dirty = true;
        return o.user ? tr('password to open') : tr('permissions only');
      },
    },
    {
      id: 'remove_security', label: () => tr('Remove the password and restrictions'), group: () => tr('Finish'),
      fields: () => [{ type: 'html', html: `<p class="hint">${tr('Only works on files Guava PDF could open: it does not break a password you do not have.')}</p>` }],
      run(doc) { doc.security = { remove: true }; doc.dirty = true; return tr('done'); },
    },
    {
      id: 'compress', label: () => tr('Compress'), group: () => tr('Finish'),
      fields: () => [{ key: 'images', label: tr('Recompress the pictures too'), type: 'checkbox', value: true }, { key: 'meta', label: tr('Also remove metadata'), type: 'checkbox', value: false }],
      run(doc, o, ctx) {
        ctx.compress = o;
        return tr('on saving');
      },
    },
    {
      id: 'export', label: () => tr('Export a copy as'), group: () => tr('Finish'),
      fields: () => [{
        key: 'fmt', label: tr('Format'), type: 'select', value: 'png',
        options: [['docx', tr('Word document (.docx)')], ['xlsx', tr('Excel workbook (.xlsx)')], ['pptx', tr('PowerPoint (.pptx)')], ['dxf', tr('AutoCAD DXF')], ['png', 'PNG'], ['jpg', 'JPEG'], ['txt', tr('Plain text')], ['html', 'HTML'], ['svg', 'SVG']],
      }, { key: 'dpi', label: tr('Resolution for pictures (dpi)'), type: 'number', value: 150 }],
      async run(doc, o, ctx) {
        const f = await GP.exporter.toFile(doc, o.fmt, all(doc), { dpi: +o.dpi || 150, stopped: ctx.stopped,
          progress: (k, n) => ctx.set(tr('{name}: exporting page {n} of {m}').replace('{name}', ctx.name).replace('{n}', k + 1).replace('{m}', n)) });
        ctx.out.push(f);
        return f.name;
      },
    },
  ];

  // ---------------------------------------------------------------- recipes
  const recipes = () => S().get('batch_recipes', []);
  const BUILT_IN = () => [
    { id: 'issue', name: tr('Issue a set for review'), builtin: true, steps: [
      { id: 'header', o: fieldDefaults('header', { br: '<<bates>>', bc: tr('Page') + ' <<page>> ' + tr('of') + ' <<pages>>' }) },
      { id: 'watermark', o: fieldDefaults('watermark', { text: tr('FOR REVIEW') }) },
      { id: 'flatten', o: fieldDefaults('flatten') },
      { id: 'compress', o: fieldDefaults('compress') },
    ] },
    { id: 'takeoff', name: tr('Takeoff report for a set'), builtin: true, steps: [
      { id: 'takeoff', o: fieldDefaults('takeoff') },
      { id: 'review_log', o: fieldDefaults('review_log') },
    ] },
    { id: 'archive', name: tr('Archive a record set'), builtin: true, steps: [
      { id: 'flatten', o: fieldDefaults('flatten', { forms: true }) },
      { id: 'props', o: fieldDefaults('props') },
      { id: 'sanitize', o: fieldDefaults('sanitize') },
      { id: 'pdfa', o: fieldDefaults('pdfa') },
    ] },
  ];
  const stepDef = id => STEPS.find(s => s.id === id);
  function fieldDefaults(id, over) {
    const d = stepDef(id); const o = {};
    if (d) for (const f of d.fields()) if (f.key) o[f.key] = f.value;
    return Object.assign(o, over || {});
  }
  const allRecipes = () => BUILT_IN().concat(recipes());

  // ---------------------------------------------------------------- running
  /** Run a recipe's steps over the inputs. Each input: { name, bytes } or { doc }. */
  async function run(app, recipe, inputs, outOpts, set) {
    const report = [], ctx = { app, set, out: [], warn: [], bates: null };
    const stopped = () => !!(outOpts.stopped && outOpts.stopped());
    ctx.stopped = stopped;
    for (const [k, input] of inputs.entries()) {
      if (stopped()) { report.push({ name: input.name, ok: false, steps: [{ step: tr('Stopped'), result: tr('not done: stopped'), bad: true }] }); continue; }
      ctx.name = input.name;
      ctx.out = [];
      ctx.compress = null;
      const row = { name: input.name, steps: [], ok: true };
      set(tr('{name} ({n} of {m})...').replace('{name}', input.name).replace('{n}', k + 1).replace('{m}', inputs.length));
      let doc = input.doc || null, own = false;
      try {
        if (!doc) { doc = GP.GPDocument.create(input.bytes, input.name, input.password || null); own = true; }
      } catch (e) {
        row.ok = false; row.steps.push({ step: tr('Open'), result: e.needsPassword ? tr('needs a password') : String(e.message || e), bad: true });
        report.push(row); continue;
      }
      for (const st of recipe.steps) {
        const def = stepDef(st.id);
        if (!def) continue;
        if (stopped()) { row.ok = false; row.steps.push({ step: tr('Stopped'), result: tr('the rest was not done'), bad: true }); break; }
        const sname = def.title ? def.title(st.o || {}) : def.label();
        set(tr('{name}: {step}').replace('{name}', input.name).replace('{step}', sname));
        await new Promise(r => setTimeout(r));
        try {
          const res = await def.run(doc, st.o || {}, ctx);
          row.steps.push({ step: sname, result: res || tr('done') });
        } catch (e) {
          row.ok = false;
          row.steps.push({ step: sname, result: String(e && e.message || e), bad: true });
        }
      }
      // save the PDF itself when any step changed it
      try {
        const touched = recipe.steps.some(s => !['takeoff', 'review_log', 'export'].includes(s.id));
        if (touched && outOpts.savePdf) {
          const base = GP.basename(input.name) + (outOpts.suffix || '');
          const opts = ctx.compress
            ? doc.saveOptions(null, ['garbage=deduplicate', 'compress', 'compress-fonts', 'clean'].concat(ctx.compress.images ? ['compress-images'] : []))
            : doc.saveOptions();
          let bytes = doc.toBytes({ options: opts });
          if (ctx.compress && ctx.compress.meta) bytes = stripMeta(bytes, doc.password, opts);
          ctx.out.unshift({ name: base + '.pdf', data: bytes, type: 'application/pdf', size: bytes.length, was: (input.bytes || []).length });
          const c = ctx.out[0];
          if (c.was) row.steps.push({ step: tr('Saved'), result: fmtSize(c.was) + ' → ' + fmtSize(c.size) });
        }
      } catch (e) { row.ok = false; row.steps.push({ step: tr('Save'), result: String(e && e.message || e), bad: true }); }
      // deliver this file's outputs
      for (const f of ctx.out) {
        try { await deliver(app, f, outOpts, input); row.files = (row.files || []).concat([f.name]); }
        catch (e) { row.ok = false; row.steps.push({ step: tr('Write {f}').replace('{f}', f.name), result: String(e && e.message || e), bad: true }); }
      }
      if (own && doc.close) try { doc.close(); } catch (e) { }
      report.push(row);
    }
    // the combined takeoff and review log, when asked for
    if (ctx.takeoff && ctx.takeoff.length) {
      const st = recipe.steps.find(s => s.id === 'takeoff') || { o: {} };
      const head = [tr('File')].concat(GP.reports.MEASURE_HEAD);
      const f = (st.o.fmt === 'csv')
        ? { name: tr('Measurements') + '.csv', data: GP.reports.csv([head].concat(ctx.takeoff)), type: 'text/csv' }
        : { name: tr('Measurements') + '.xlsx', data: GP.exporter.xlsxFromRows([{ name: tr('Measurements'), rows: [head].concat(ctx.takeoff) }]), type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' };
      await deliver(app, f, outOpts, null); report.combined = (report.combined || []).concat([f.name]);
    }
    if (ctx.log && ctx.log.length) {
      const st = recipe.steps.find(s => s.id === 'review_log') || { o: {} };
      const f = GP.reports.logFile(tr('Review log'), [[tr('File')].concat(GP.reports.COMMENT_HEAD)].concat(ctx.log), st.o.fmt || 'docx', tr('{n} drawings').replace('{n}', inputs.length));
      await deliver(app, f, outOpts, null); report.combined = (report.combined || []).concat([f.name]);
    }
    report.warn = ctx.warn;
    return report;
  }
  const fmtSize = n => n > 1e6 ? (n / 1e6).toFixed(2) + ' MB' : (n / 1e3).toFixed(0) + ' KB';
  function stripMeta(bytes, pw, opts) {
    const d = GP.engine.Document.openDocument(bytes, 'application/pdf');
    if (d.needsPassword()) d.authenticatePassword(pw || '');
    const p = d.asPDF();
    try { p.getTrailer().delete('Info'); p.getTrailer().get('Root').delete('Metadata'); } catch (e) { }
    return p.saveToBuffer(opts).asUint8Array().slice();
  }
  /** Put one output file where the settings say: beside the original, in a folder, or downloaded. */
  async function deliver(app, f, outOpts, input) {
    const data = await GP.exporter.bytes(f.data);
    // the command line and the local API take the bytes themselves: a page cannot write to disk
    if (outOpts.where === 'collect' && outOpts.collect) return outOpts.collect(f.name, data, f.type);
    if (outOpts.where === 'folder' && GP.host && GP.host.saveFile) {
      const dir = outOpts.folder || (input && input.path ? input.path.replace(/[\\/][^\\/]*$/, '') : '');
      const sep = /\\/.test(dir) ? '\\' : '/';
      const res = await GP.host.saveFile(data, dir ? dir + sep + f.name : null, f.name);
      if (res && res.error) throw new Error(res.error);
      return;
    }
    GP.download(data, f.name, f.type || 'application/octet-stream');
  }

  // ---------------------------------------------------------------- setting up "any command"
  /** The answers a command was given, as inputs that can be changed. */
  function answersHtml(answers) {
    if (!answers || !answers.length) return `<p class="hint">${GP.esc(tr('No answers kept yet. Press "Try it" to run the command once on a copy of this drawing and answer its questions; the batch then gives the same answers on every file.'))}</p>`;
    const esc = GP.esc;
    return answers.map((a, ai) => {
      const head = `<div class="bx-ah">${esc(a.title || ({ form: tr('Settings'), confirm: tr('Question'), prompt: tr('Answer'), modal: tr('Choice') }[a.fn] || a.fn))}</div>`;
      if (a.value == null) return `<div class="bx-ans" data-a="${ai}">${head}<p class="hint bad">${esc(tr('Cancelled here, so the command stops at this point on every file. Press "Try it" again to answer it.'))}</p></div>`;
      if (a.fn === 'form' && a.fields && typeof a.value === 'object') {
        const rows = a.fields.filter(f => f.type !== 'html' && f.type !== 'password').map(f => {
          const v = a.value[f.key], id = 'bxa' + ai + '_' + f.key;
          let input;
          if (f.type === 'select') input = `<select id="${id}" data-k="${esc(f.key)}">${(f.options || []).map(o => { const [ov, ol] = Array.isArray(o) ? o : [o, o]; return `<option value="${esc(String(ov))}" ${String(ov) === String(v) ? 'selected' : ''}>${esc(String(ol))}</option>`; }).join('')}</select>`;
          else if (f.type === 'checkbox') input = `<input type="checkbox" id="${id}" data-k="${esc(f.key)}" ${v ? 'checked' : ''}>`;
          else if (f.type === 'textarea') input = `<textarea id="${id}" data-k="${esc(f.key)}" rows="${f.rows || 3}">${esc(v == null ? '' : String(v))}</textarea>`;
          else input = `<input type="${f.type === 'range' ? 'number' : esc(f.type || 'text')}" id="${id}" data-k="${esc(f.key)}" value="${esc(v == null ? '' : String(v))}" ${f.min != null ? `min="${f.min}"` : ''} ${f.max != null ? `max="${f.max}"` : ''} ${f.step != null ? `step="${f.step}"` : ''}>`;
          return f.type === 'checkbox' ? `<div class="form-row check">${input}<label for="${id}">${esc(f.label || f.key)}</label></div>` : `<div class="form-row"><label for="${id}">${esc(f.label || f.key)}${f.unit ? ' (' + esc(f.unit) + ')' : ''}</label>${input}</div>`;
        }).join('');
        return `<div class="bx-ans" data-a="${ai}">${head}${rows}</div>`;
      }
      if (a.fn === 'confirm') return `<div class="bx-ans" data-a="${ai}">${head}<div class="form-row check"><input type="checkbox" id="bxa${ai}" data-k="__yes" ${a.value ? 'checked' : ''}><label for="bxa${ai}">${esc(tr('Answer yes'))}</label></div></div>`;
      if (a.fn === 'prompt') return `<div class="bx-ans" data-a="${ai}">${head}<div class="form-row"><input type="text" data-k="__text" value="${esc(String(a.value))}"></div></div>`;
      return `<div class="bx-ans" data-a="${ai}">${head}<p class="hint">${esc(tr('Kept as answered: {v}').replace('{v}', typeof a.value === 'object' ? JSON.stringify(a.value).slice(0, 80) : String(a.value)))}</p></div>`;
    }).join('');
  }
  function readAnswers(el, answers) {
    const out = JSON.parse(JSON.stringify(answers || []));
    el.querySelectorAll('.bx-ans').forEach(box => {
      const a = out[+box.dataset.a]; if (!a || a.value == null) return;
      box.querySelectorAll('[data-k]').forEach(inp => {
        const k = inp.dataset.k;
        if (k === '__yes') { a.value = inp.checked; return; }
        if (k === '__text') { a.value = inp.value; return; }
        const f = (a.fields || []).find(x => x.key === k);
        let v = inp.type === 'checkbox' ? inp.checked : inp.value;
        if (f && (f.type === 'number' || f.type === 'range')) v = v === '' ? null : parseFloat(v);
        else if (f && f.type === 'select' && typeof a.value[k] === 'number') v = parseFloat(v);
        a.value[k] = v;
      });
    });
    return out;
  }
  async function configureCommand(st, app) {
    const o = Object.assign({ cmd: '', pages: 'current', range: '', answers: [] }, st.o || {});
    let answers = JSON.parse(JSON.stringify(o.answers || [])), tried = answers.length > 0;
    const cmds = GP.macros.commands(app);
    const body = document.createElement('div');
    body.className = 'bx-cmd';
    const groups = [...new Set(cmds.map(c => c.group))];
    body.innerHTML = `
      <div class="bx-cmd-cols">
        <div class="bx-cmd-pick">
          <input type="search" class="bx-cmd-q" placeholder="${GP.esc(tr('Find a command...'))}">
          <select class="bx-cmd-list" size="14"></select>
        </div>
        <div class="bx-cmd-set">
          <div class="bx-cmd-name"></div>
          <div class="form-row"><label>${GP.esc(tr('Run it on'))}</label><select class="bx-cmd-pages">
            ${[['current', tr('Once per file')], ['all', tr('Each page in turn')], ['first', tr('The first page')], ['last', tr('The last page')], ['range', tr('These pages')]].map(([v, l]) => `<option value="${v}" ${o.pages === v ? 'selected' : ''}>${GP.esc(l)}</option>`).join('')}</select></div>
          <div class="form-row bx-cmd-range"><label>${GP.esc(tr('Pages'))}</label><input type="text" class="bx-cmd-rangev" value="${GP.esc(o.range || '')}" placeholder="1-3, 7"></div>
          <div class="bx-cmd-try"><button type="button" class="bx-try">${GP.esc(tr('Try it and keep the answers'))}</button></div>
          <div class="bx-answers"></div>
        </div>
      </div>`;
    const list = body.querySelector('.bx-cmd-list'), q = body.querySelector('.bx-cmd-q'), ansEl = body.querySelector('.bx-answers');
    const pagesSel = body.querySelector('.bx-cmd-pages'), rangeRow = body.querySelector('.bx-cmd-range');
    const paintList = () => {
      const t = q.value.trim().toLowerCase();
      list.innerHTML = groups.map(g => {
        const its = cmds.filter(c => c.group === g && (!t || c.label.toLowerCase().includes(t) || c.id.includes(t) || g.toLowerCase().includes(t)));
        return its.length ? `<optgroup label="${GP.esc(g)}">` + its.map(c => `<option value="${GP.esc(c.id)}" ${c.id === o.cmd ? 'selected' : ''}>${GP.esc(c.label)}</option>`).join('') + '</optgroup>' : '';
      }).join('');
    };
    const paintSet = () => {
      const c = cmds.find(x => x.id === o.cmd);
      body.querySelector('.bx-cmd-name').innerHTML = c ? `<b>${GP.esc(c.label)}</b> <span class="hint">${GP.esc(c.group)}</span>` : `<span class="hint">${GP.esc(tr('Pick a command on the left.'))}</span>`;
      rangeRow.hidden = pagesSel.value !== 'range';
      const isTool = c && c.tool;
      body.querySelector('.bx-try').disabled = !c || isTool;
      const box = isTool && (c.toolName === 'eraser' || ((GP.TOOL_SETS && GP.TOOL_SETS.RECT_DRAG) || new Set()).has(c.toolName)) && !NOT_REGION.has(c.toolName);
      ansEl.innerHTML = isTool ? (box
        ? `<p class="msg">${GP.esc(tr('This tool works on a box you drag on the page. Draw the box once on a drawing, and the batch does the same in that place on every file.'))}</p><button type="button" class="bx-toregion primary">${GP.esc(tr('Draw the region...'))}</button>`
        : `<p class="msg">${GP.esc(tr('A drawing tool needs a place on the page. Use the step "Add markups drawn with any tool": draw with this tool once, and the batch puts the same markups on every file.'))}</p><button type="button" class="bx-tomarkups">${GP.esc(tr('Use the markup step instead'))}</button>`)
        : (c ? answersHtml(answers) : '');
    };
    paintList(); paintSet();
    q.oninput = paintList;
    list.onchange = () => { if (list.value !== o.cmd) { o.cmd = list.value; answers = []; tried = false; paintSet(); } };
    pagesSel.onchange = () => paintSet();
    let toMarkups = false, closeIt = null;
    body.onclick = async e => {
      if (e.target.closest('.bx-tomarkups')) { toMarkups = 'markups'; closeIt && closeIt(true); return; }
      if (e.target.closest('.bx-toregion')) { toMarkups = 'region'; closeIt && closeIt(true); return; }
      if (!e.target.closest('.bx-try')) return;
      answers = readAnswers(ansEl, answers);
      try { answers = await GP.macros.capture(app, o.cmd); tried = true; }
      catch (err) { D().alert(String(err && err.message || err)); }
      paintSet();
    };
    const ok = await D().modal(tr('Any command in a batch'), body, [
      { label: tr('Cancel'), value: null },
      { label: tr('OK'), value: true, primary: true },
    ], { wide: true, cls: 'bx-cmd-modal', onOpen: (el, close) => { closeIt = close; } });
    if (!ok) return null;
    if (toMarkups === 'region') return { switchTo: 'region', preset: { tool: (cmds.find(x => x.id === o.cmd) || {}).toolName }, draw: true };
    if (toMarkups) return { switchTo: 'markups' };
    if (!o.cmd) return null;
    answers = tried ? readAnswers(ansEl, answers) : answers;
    // a command that was never tried: try it now, so its questions are answered once
    if (!tried && !(cmds.find(x => x.id === o.cmd) || {}).tool) {
      try { answers = await GP.macros.capture(app, o.cmd); } catch (err) { D().alert(String(err && err.message || err)); }
    }
    return { cmd: o.cmd, pages: pagesSel.value, range: body.querySelector('.bx-cmd-rangev').value.trim(), answers };
  }

  /** Let the person draw or select markups on the drawing with the batch window out of the way. */
  function pickOnDrawing(app) {
    return new Promise(resolve => {
      const backs = [...document.querySelectorAll('.modal-back')];
      backs.forEach(b => { b.style.display = 'none'; });
      const bar = document.createElement('div');
      bar.className = 'bx-pickbar';
      bar.innerHTML = `<span>${GP.esc(tr('Draw markups with any tool, or select ones already there. Then press Done.'))}</span>
        <button type="button" class="primary" data-v="1">${GP.esc(tr('Done'))}</button><button type="button" data-v="0">${GP.esc(tr('Cancel'))}</button>`;
      document.body.appendChild(bar);
      bar.onclick = e => {
        const b = e.target.closest('button'); if (!b) return;
        bar.remove(); backs.forEach(x => { x.style.display = ''; });
        resolve(b.dataset.v === '1');
      };
    });
  }
  async function configureMarkups(st, app) {
    const o = Object.assign(fieldDefaults('markups'), st.o || {});
    let items = (o.items || []).slice();
    const body = document.createElement('div');
    body.className = 'bx-mk';
    const def = stepDef('markups');
    const kindName = k => (GP.app && GP.app.toolLabel ? GP.app.toolLabel(k) : k);
    const paint = () => {
      const counts = {};
      for (const m of items) counts[kindName(m.kind)] = (counts[kindName(m.kind)] || 0) + 1;
      body.querySelector('.bx-mk-have').innerHTML = items.length
        ? GP.esc(tr('{n} markups kept').replace('{n}', items.length)) + ': ' + Object.entries(counts).map(([k, n]) => GP.esc(n + ' × ' + k)).join(', ')
        : `<span class="hint">${GP.esc(tr('None yet. Draw them with any tool - text, cloud, stamp, signature, dimension, count, image - or select markups already on a drawing.'))}</span>`;
    };
    body.innerHTML = `<div class="bx-mk-have"></div>
      <div class="bx-mk-btns"><button type="button" class="bx-mk-sel">${GP.esc(tr('Take the markups selected now'))}</button>
      <button type="button" class="bx-mk-pick">${GP.esc(tr('Draw or select them on the drawing...'))}</button></div>
      <div class="bx-mk-form form"></div>`;
    const formEl = body.querySelector('.bx-mk-form');
    formEl.innerHTML = def.fields().map(f => {
      const v = o[f.key];
      if (f.type === 'select') return `<div class="form-row"><label>${GP.esc(f.label)}</label><select data-k="${f.key}">${f.options.map(([ov, ol]) => `<option value="${ov}" ${String(ov) === String(v) ? 'selected' : ''}>${GP.esc(ol)}</option>`).join('')}</select></div>`;
      if (f.type === 'checkbox') return `<div class="form-row check"><input type="checkbox" id="bxmk_${f.key}" data-k="${f.key}" ${v ? 'checked' : ''}><label for="bxmk_${f.key}">${GP.esc(f.label)}</label></div>`;
      return `<div class="form-row"><label>${GP.esc(f.label)}</label><input type="text" data-k="${f.key}" value="${GP.esc(v || '')}"></div>`;
    }).join('');
    const take = async () => {
      const v = app.view();
      if (!v) return D().alert(tr('Open a drawing first.'));
      let sel = v.selected();
      if (!sel.length) {
        const i = v.currentPage(), onPage = (v.doc.markups[i] || []);
        if (!onPage.length) return D().alert(tr('Nothing is selected, and this page has no markups.'));
        if (!(await D().confirm(tr('Nothing is selected. Take all {n} markups on this page?').replace('{n}', onPage.length)))) return;
        sel = onPage;
      }
      items = sel.map(m => Object.assign(GP.annotations.clone(m), { _pb: v.doc.bounds(m.page) }));
      paint();
    };
    body.querySelector('.bx-mk-sel').onclick = take;
    body.querySelector('.bx-mk-pick').onclick = async () => { if (await pickOnDrawing(app)) await take(); };
    const ok = await D().modal(tr('Add markups drawn with any tool'), body, [
      { label: tr('Cancel'), value: null },
      { label: tr('OK'), value: true, primary: true },
    ], { wide: true, onOpen: () => paint() });
    if (!ok) return null;
    const r = { items };
    formEl.querySelectorAll('[data-k]').forEach(el => { r[el.dataset.k] = el.type === 'checkbox' ? el.checked : el.value; });
    return r;
  }

  /** Drag a box on the drawing (with the batch window out of the way); resolves {page, r, pb} or null. */
  const pickRegion = (app, tool) => D().pickRegion(app, tr('Drag a box on the drawing where to: {t}. Nothing is changed on this drawing.').replace('{t}', regionLabel(tool)), tool);
  async function configureRegion(st, app, opts = {}) {
    const o = Object.assign(fieldDefaults('region'), st.o || {});
    let regions = (o.regions || []).slice(), answers = JSON.parse(JSON.stringify(o.answers || [])), tried = answers.length > 0;
    const body = document.createElement('div');
    body.className = 'bx-rg';
    const def = stepDef('region');
    body.innerHTML = `<div class="bx-rg-form"></div>
      <div class="bx-rg-list"></div>
      <div class="bx-mk-btns"><button type="button" class="bx-rg-draw primary">${GP.esc(tr('Draw a region on the drawing...'))}</button>
        <button type="button" class="bx-rg-try">${GP.esc(tr('Try it and keep the answers'))}</button></div>
      <div class="bx-answers"></div>`;
    const formEl = body.querySelector('.bx-rg-form'), listEl = body.querySelector('.bx-rg-list'), ansEl = body.querySelector('.bx-answers');
    formEl.innerHTML = def.fields().map(f => {
      const v = o[f.key];
      if (f.type === 'select') return `<div class="form-row" data-row="${f.key}"><label>${GP.esc(f.label)}</label><select data-k="${f.key}">${f.options.map(([ov, ol]) => `<option value="${ov}" ${String(ov) === String(v) ? 'selected' : ''}>${GP.esc(ol)}</option>`).join('')}</select></div>`;
      if (f.type === 'checkbox') return `<div class="form-row check" data-row="${f.key}"><input type="checkbox" id="bxrg_${f.key}" data-k="${f.key}" ${v ? 'checked' : ''}><label for="bxrg_${f.key}">${GP.esc(f.label)}</label></div>`;
      return `<div class="form-row" data-row="${f.key}"><label>${GP.esc(f.label)}</label><input type="text" data-k="${f.key}" value="${GP.esc(v || '')}"></div>`;
    }).join('');
    const val = k => { const el = formEl.querySelector(`[data-k="${k}"]`); return el.type === 'checkbox' ? el.checked : el.value; };
    const paint = () => {
      const tool = val('tool');
      formEl.querySelector('[data-row=range]').hidden = val('pages') !== 'range';
      formEl.querySelector('[data-row=apply]').hidden = tool !== 'redactbox';
      listEl.innerHTML = regions.length
        ? regions.map((g, k) => `<div class="bx-rg-item"><span>${GP.esc(tr('Region {k}: page {p}, {w} × {h} pt').replace('{k}', k + 1).replace('{p}', g.page + 1).replace('{w}', Math.round(g.r[2] - g.r[0])).replace('{h}', Math.round(g.r[3] - g.r[1])))}</span><button type="button" data-rm="${k}" title="${GP.esc(tr('Remove'))}">×</button></div>`).join('')
        : `<p class="hint">${GP.esc(tr('No region yet. Press "Draw a region" and drag a box on a drawing, around what to erase, crop to or cover.'))}</p>`;
      const quiet = QUIET_REGION.has(tool);
      body.querySelector('.bx-rg-try').hidden = quiet;
      ansEl.innerHTML = quiet ? '' : answersHtml(answers);
      body.querySelector('.bx-rg-try').disabled = !regions.length;
    };
    formEl.addEventListener('change', e => { if (e.target.dataset.k === 'tool') { answers = []; tried = false; } paint(); });
    const tryIt = async () => {
      const g = regions[0], tool = val('tool');
      answers = await GP.macros.captureWith(app, regionLabel(tool), (a, view) => a.finishBox(view, tool, Math.min(g.page, view.doc.pageCount - 1), g.r, false, [g.r[0], g.r[1]]));
      tried = true;
    };
    body.onclick = async e => {
      const rm = e.target.closest('[data-rm]');
      if (rm) { regions.splice(+rm.dataset.rm, 1); return paint(); }
      if (e.target.closest('.bx-rg-draw')) {
        if (!app.view()) return D().alert(tr('Open a drawing first.'));
        const g = await pickRegion(app, val('tool'));
        if (g) regions.push(g);
        return paint();
      }
      if (e.target.closest('.bx-rg-try')) {
        answers = readAnswers(ansEl, answers);
        try { await tryIt(); } catch (err) { D().alert(String(err && err.message || err)); }
        paint();
      }
    };
    let opened = false;
    const ok = await D().modal(tr('Do something in a region'), body, [
      { label: tr('Cancel'), value: null },
      { label: tr('OK'), value: true, primary: true },
    ], { wide: true, onOpen: () => { paint(); if (opts.draw && !opened && !regions.length) { opened = true; setTimeout(() => body.querySelector('.bx-rg-draw').click(), 0); } } });
    if (!ok) return null;
    const r = { regions };
    formEl.querySelectorAll('[data-k]').forEach(el => { r[el.dataset.k] = el.type === 'checkbox' ? el.checked : el.value; });
    answers = QUIET_REGION.has(r.tool) ? [] : readAnswers(ansEl, answers);
    if (!QUIET_REGION.has(r.tool) && !tried && regions.length) { try { await tryIt(); } catch (err) { D().alert(String(err && err.message || err)); } }
    r.answers = answers;
    return r;
  }

  // ---------------------------------------------------------------- the dialog
  async function open(app, preset) {
    let recipe = null;
    const list = allRecipes();
    const chosen = S().get('batch_last', '');
    recipe = JSON.parse(JSON.stringify(list.find(r => r.id === chosen) || list[0]));
    // "run this macro over a folder" comes in from the macro window
    if (preset && preset.macro) recipe = { id: 'macro-' + preset.macro.id, name: tr('Macro: {n}').replace('{n}', preset.macro.name), steps: [{ id: 'macro', o: { name: preset.macro.name } }] };

    const body = document.createElement('div');
    body.className = 'bx';
    body.innerHTML = `
      <div class="bx-top">
        <label class="bx-pick"><span>${GP.esc(tr('Recipe'))}</span><select class="bx-recipe"></select></label>
        <div class="bx-rbtns">
          <button type="button" data-r="save">${GP.esc(tr('Save'))}</button>
          <button type="button" data-r="saveas">${GP.esc(tr('Save as...'))}</button>
          <button type="button" data-r="del">${GP.esc(tr('Delete'))}</button>
        </div>
      </div>
      <div class="bx-cols">
        <div class="bx-left">
          <h4>${GP.esc(tr('Steps, in order'))}</h4>
          <div class="bx-steps"></div>
          <div class="bx-add"><select class="bx-addsel"></select><button type="button" class="bx-addbtn">${GP.esc(tr('Add step'))}</button></div>
        </div>
        <div class="bx-right">
          <h4>${GP.esc(tr('Run it on'))}</h4>
          <div class="bx-inputs"></div>
          <h4>${GP.esc(tr('Put the results'))}</h4>
          <div class="bx-out"></div>
        </div>
      </div>`;
    const stepsEl = body.querySelector('.bx-steps'), recSel = body.querySelector('.bx-recipe');
    const addSel = body.querySelector('.bx-addsel');
    const groups = [...new Set(STEPS.map(s => s.group()))];
    addSel.innerHTML = groups.map(g => `<optgroup label="${GP.esc(g)}">` + STEPS.filter(s => s.group() === g).map(s => `<option value="${s.id}">${GP.esc(s.label())}</option>`).join('') + '</optgroup>').join('');
    const paintRecipes = () => {
      const l = allRecipes();
      recSel.innerHTML = `<optgroup label="${GP.esc(tr('Ready made'))}">` + l.filter(r => r.builtin).map(r => `<option value="${r.id}">${GP.esc(r.name)}</option>`).join('') + '</optgroup>'
        + (l.some(r => !r.builtin) ? `<optgroup label="${GP.esc(tr('Yours'))}">` + l.filter(r => !r.builtin).map(r => `<option value="${r.id}">${GP.esc(r.name)}</option>`).join('') + '</optgroup>' : '');
      recSel.value = recipe.id;
    };
    const paintSteps = () => {
      stepsEl.innerHTML = '';
      if (!recipe.steps.length) stepsEl.innerHTML = `<p class="hint">${GP.esc(tr('No steps yet. Add one below.'))}</p>`;
      recipe.steps.forEach((st, k) => {
        const def = stepDef(st.id); if (!def) return;
        const row = document.createElement('div'); row.className = 'bx-step'; row.dataset.step = st.id;
        row.innerHTML = `<div class="bx-sh"><span class="bx-n">${k + 1}</span><b>${GP.esc(def.title ? def.title(st.o || {}) : def.label())}</b>
          <button type="button" class="up" title="${GP.esc(tr('Move up'))}">${GP.icon('collapse', 14)}</button>
          <button type="button" class="dn" title="${GP.esc(tr('Move down'))}">${GP.icon('expand', 14)}</button>
          <button type="button" class="cfg" title="${GP.esc(tr('Settings'))}">${GP.icon('settings', 14)}</button>
          <button type="button" class="rm" title="${GP.esc(tr('Remove'))}">${GP.icon('close', 14)}</button></div>
          <div class="bx-sf" hidden></div>`;
        row.querySelector('.up').onclick = () => { if (k) { [recipe.steps[k - 1], recipe.steps[k]] = [recipe.steps[k], recipe.steps[k - 1]]; paintSteps(); } };
        row.querySelector('.dn').onclick = () => { if (k < recipe.steps.length - 1) { [recipe.steps[k + 1], recipe.steps[k]] = [recipe.steps[k], recipe.steps[k + 1]]; paintSteps(); } };
        row.querySelector('.rm').onclick = () => { recipe.steps.splice(k, 1); paintSteps(); };
        const sf = row.querySelector('.bx-sf');
        row.querySelector('.cfg').onclick = async () => {
          if (def.configure) {
            const r = await def.configure(st, app);
            if (r && r.switchTo) {
              recipe.steps[k] = { id: r.switchTo, o: Object.assign(fieldDefaults(r.switchTo), r.preset || {}) };
              paintSteps();
              const nd = stepDef(r.switchTo), nst = recipe.steps[k];
              const r2 = await nd.configure(nst, app, { draw: r.draw });
              if (r2) { nst.o = Object.assign(nst.o || {}, r2); paintSteps(); }
              return;
            }
            if (r) { st.o = Object.assign(st.o || {}, r); paintSteps(); }
            return;
          }
          const r = await D().form(def.label(), def.fields().map(f => f.key && st.o && st.o[f.key] !== undefined ? Object.assign({}, f, { value: st.o[f.key] }) : f), { wide: true });
          if (r) { st.o = Object.assign(st.o || {}, r); paintSteps(); }
        };
        const summary = def.summary ? def.summary(st.o || {}).filter(Boolean).slice(0, 5).join(' · ') : Object.entries(st.o || {}).filter(([, v]) => v !== '' && v !== false && v != null).slice(0, 4).map(([kk, v]) => `${kk}: ${v === true ? tr('yes') : v}`).join(' · ');
        if (summary) sf.textContent = summary, sf.hidden = false;
        stepsEl.appendChild(row);
      });
    };
    body.querySelector('.bx-addbtn').onclick = () => {
      recipe.steps.push({ id: addSel.value, o: fieldDefaults(addSel.value) });
      paintSteps();
      // a command or a set of markups is nothing until it is set up: open its settings straight away
      if (stepDef(addSel.value).configure) { const rows = stepsEl.querySelectorAll('.bx-step'); rows[rows.length - 1].querySelector('.cfg').click(); }
    };
    recSel.onchange = () => { recipe = JSON.parse(JSON.stringify(allRecipes().find(r => r.id === recSel.value))); S().set('batch_last', recipe.id); paintSteps(); };
    body.querySelector('.bx-rbtns').onclick = async e => {
      const w = e.target.dataset.r; if (!w) return;
      let own = recipes();
      if (w === 'del') {
        if (recipe.builtin) return D().alert(tr('A ready-made recipe cannot be deleted. Save it under your own name to change it.'));
        if (!(await D().confirm(tr('Delete the recipe "{n}"?').replace('{n}', recipe.name)))) return;
        S().set('batch_recipes', own.filter(r => r.id !== recipe.id));
        recipe = JSON.parse(JSON.stringify(allRecipes()[0])); paintRecipes(); paintSteps();
        return D().toast(tr('Recipe deleted'));
      }
      let name = recipe.name, id = recipe.id;
      if (w === 'saveas' || recipe.builtin) {
        name = await D().prompt(tr('Name for this recipe'), recipe.builtin ? recipe.name + ' ' + tr('(mine)') : recipe.name, tr('Save recipe'));
        if (!name) return;
        id = 'r' + Date.now().toString(36);
      }
      const rec = { id, name, steps: recipe.steps };
      own = own.filter(r => r.id !== id).concat([rec]);
      S().set('batch_recipes', own); S().set('batch_last', id);
      recipe = JSON.parse(JSON.stringify(rec));
      paintRecipes(); paintSteps();
      D().toast(tr('Recipe saved'));
    };

    // inputs
    const inEl = body.querySelector('.bx-inputs');
    let picked = [];
    const openDocs = app.docs.map((d, i) => ({ i, name: d.doc.name }));
    const paintInputs = () => {
      inEl.innerHTML = `
        <label class="bx-r"><input type="radio" name="bxin" value="open" ${picked.length ? '' : 'checked'}><span>${GP.esc(tr('The documents open now'))} <i>(${openDocs.length})</i></span></label>
        <label class="bx-r"><input type="radio" name="bxin" value="files" ${picked.length ? 'checked' : ''}><span>${GP.esc(tr('Files I pick'))}</span></label>
        <div class="bx-files"><button type="button" class="bx-pickbtn">${GP.esc(tr('Choose PDFs...'))}</button><span class="bx-picked">${picked.length ? GP.esc(tr('{n} files chosen').replace('{n}', picked.length)) : ''}</span></div>`;
      inEl.querySelector('.bx-pickbtn').onclick = async () => {
        if (GP.host && GP.host.openFiles) { const fl = await GP.host.openFiles(); picked = fl.map(f => ({ name: f.name, bytes: f.bytes, path: f.path })); }
        else { const fl = await GP.pickFiles('application/pdf,.pdf', true); picked = []; for (const f of fl) picked.push({ name: f.name, bytes: await GP.readFile(f) }); }
        paintInputs();
        if (picked.length) inEl.querySelector('[value=files]').checked = true;
      };
    };
    paintInputs();

    // output
    const outEl = body.querySelector('.bx-out');
    const desktop = !!(GP.host && GP.host.saveFile);
    outEl.innerHTML = `
      <label class="bx-r"><input type="radio" name="bxout" value="download" ${desktop ? '' : 'checked'}><span>${GP.esc(tr('Download each result'))}</span></label>
      ${desktop ? `<label class="bx-r"><input type="radio" name="bxout" value="folder" checked><span>${GP.esc(tr('Save beside the original, asking once per file'))}</span></label>` : ''}
      <label class="bx-f"><span>${GP.esc(tr('Add to the file name'))}</span><input type="text" class="bx-suffix" value=" (processed)"></label>
      <label class="bx-r"><input type="checkbox" class="bx-savepdf" checked><span>${GP.esc(tr('Save the changed PDF itself'))}</span></label>
      <p class="hint">${GP.esc(tr('Nothing is written over: the originals are left as they are.'))}</p>`;

    paintRecipes(); paintSteps();
    const go = await D().modal(tr('Batch processing'), body, [
      { label: tr('Cancel'), value: null },
      { label: tr('Run'), value: () => ({
        recipe,
        inputs: (inEl.querySelector('[name=bxin]:checked') || {}).value || 'open',
        where: (outEl.querySelector('[name=bxout]:checked') || {}).value || 'download',
        suffix: outEl.querySelector('.bx-suffix').value,
        savePdf: outEl.querySelector('.bx-savepdf').checked,
      }), primary: true, keepOpen: true },
    ], { wide: true, cls: 'bx-modal' });
    if (!go) return;
    if (!go.recipe.steps.length) return D().alert(tr('Add at least one step.'));
    const inputs = go.inputs === 'files' ? picked : app.docs.map(d => ({ doc: d.doc, name: d.doc.name, path: d.doc.path }));
    if (!inputs.length) return D().alert(go.inputs === 'files' ? tr('No files were chosen.') : tr('No documents are open.'));
    let stop = false;
    go.stopped = () => stop;
    const report = await D().busy(tr('Batch processing...'), set => run(app, go.recipe, inputs, go, set), { stop: () => { stop = true; } });
    app.allViews().forEach(v => v._schedule && v._schedule());
    await showReport(app, go.recipe, report);
  }

  /** What happened, file by file. */
  async function showReport(app, recipe, report) {
    const bad = report.filter(r => !r.ok).length;
    const rows = [];
    for (const r of report) for (const s of r.steps) rows.push([r.name, s.step, s.result, s.bad ? tr('Problem') : tr('OK')]);
    const html = `
      <p class="bx-sum">${GP.esc(tr('{n} files, {s} steps each.').replace('{n}', report.length).replace('{s}', recipe.steps.length))}
        ${bad ? `<b class="bad">${GP.esc(tr('{n} had a problem.').replace('{n}', bad))}</b>` : `<b class="good">${GP.esc(tr('All finished.'))}</b>`}</p>
      ${report.combined ? `<p class="hint">${GP.esc(tr('Also written: {list}').replace('{list}', report.combined.join(', ')))}</p>` : ''}
      ${report.warn && report.warn.length ? `<div class="bx-warn">${report.warn.map(w => `<div>${GP.esc(w)}</div>`).join('')}</div>` : ''}
      <div class="mk-table bx-rep"><table><tr><th>${tr('File')}</th><th>${tr('Step')}</th><th>${tr('Result')}</th></tr>
        ${report.map(r => r.steps.map((s, k) => `<tr class="${s.bad ? 'bad' : ''}">${k ? '<td></td>' : `<td rowspan="${r.steps.length}">${GP.esc(r.name)}</td>`}<td>${GP.esc(s.step)}</td><td>${GP.esc(String(s.result))}</td></tr>`).join('')).join('')}
      </table></div>`;
    const r = await D().modal(tr('Batch report'), html, [
      { label: tr('Export the report'), value: 'xlsx' },
      { label: tr('Close'), value: null, primary: true },
    ], { wide: true });
    if (r === 'xlsx') GP.download(GP.exporter.xlsxFromRows([{ name: tr('Batch report'), rows: [[tr('File'), tr('Step'), tr('Result'), tr('Status')]].concat(rows) }]),
      GP.basename(recipe.name) + ' - ' + tr('batch report') + '.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  }

  /** Sign or seal the open documents (the Sign step, over the tabs chosen). */
  async function signOpen(app) {
    const docs = app.docs.map(e => e.doc);
    if (!docs.length) return D().alert(tr('Open the documents to sign first.'));
    const def = stepDef('sign');
    const fields = [{ type: 'html', html: `<h4 class="cs-h">${GP.esc(tr('Documents'))}</h4>` }].concat(docs.map((d, k) => ({ key: 'd' + k, label: d.name, type: 'checkbox', value: true }))).concat(def.fields());
    const r = await D().form(tr('Batch sign and seal'), fields, { wide: true });
    if (!r) return;
    const out = [];
    for (let k = 0; k < docs.length; k++) {
      if (!r['d' + k]) continue;
      try { out.push([docs[k].name, await def.run(docs[k], r)]); } catch (e) { out.push([docs[k].name, String(e.message || e)]); }
    }
    app.status(out.map(x => x[0] + ': ' + x[1]).join(' · '));
    return out;
  }
  GP.batch = { signOpen, STEPS, stepDef, allRecipes, fieldDefaults, run, open, showReport, withDocOpen, configureCommand, configureMarkups, configureRegion, anchorShift };
})();
