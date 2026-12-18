/* Group pages: sort a drawing set's sheets into kinds (plans, reflected ceiling plans, exterior and
 * interior elevations, sections, details, schedules...) and into the specialty trades each one
 * concerns (millwork, tile and stone, masonry, painting, mechanical, electrical, plumbing), so an
 * estimator can go straight to "every sheet the tile sub needs".
 *
 * How a sheet's kind is decided: the title in its title block counts most ("REFLECTED CEILING PLAN"),
 * then the drawing titles on the sheet ("3  KITCHEN ELEVATION  SCALE 1/4" = 1'-0""), then the sheet
 * number's discipline letter. The more particular kind wins over the general one: a reflected ceiling
 * plan is not filed as a plan, an interior elevation not as just an elevation.
 *
 * How the trades are decided: keywords, counted in all the text on the sheet - notes, tags, schedules,
 * callouts. Each trade has its own list (CMU, brick, mortar for masonry; casework, plastic laminate,
 * countertop for millwork...), which can be added to or changed, and new trades added. A sheet can
 * belong to several trades. M-, E- and P- sheets count towards their trade. Every grouping says
 * which words put it there.
 *
 * Sheets with no text (scans) are read with OCR first, if you say so.
 *
 * The groups are written into the PDF as bookmarks - "Sheet types" and "Trades", a folder for each
 * group, a bookmark for each sheet - so they travel with the file and any PDF reader shows them. Each
 * group can also be saved as its own PDF, and the list as an Excel workbook. */
(function () {
  'use strict';
  const GP = window.GP, tr = GP.tr;
  const D = () => GP.dialogs;
  const G = {};

  // ---------------------------------------------------------------- what to look for
  // Kinds of sheet, most particular first: the first that matches the title wins.
  G.TYPES = [
    { id: 'cover', name: 'Cover and index', re: /\b(cover sheet|title sheet|cover|sheet index|drawing index|index of drawings|drawing list|list of drawings)\b/ },
    { id: 'general', name: 'General notes and legends', re: /\b(general notes|general information|abbreviations|symbols? (legend|list)|legends?|code (analysis|review|plan)|life safety( plan)?|egress plan|accessibility (notes|details)|ada)\b/ },
    { id: 'site', name: 'Site and civil', re: /\b(site plan|site details|civil|grading|utility plan|landscape|paving|erosion)\b/ },
    { id: 'demo', name: 'Demolition', re: /\b(demolition|demo)\b/ },
    { id: 'rcp', name: 'Reflected ceiling plans', re: /\b(reflected ceiling|r\.?\s?c\.?\s?p\.?|ceiling plans?)\b/ },
    { id: 'roof', name: 'Roof plans', re: /\broof (plan|framing)s?\b/ },
    { id: 'finish', name: 'Finish plans', re: /\b(finish|flooring|floor finish|floor pattern|tile layout|tile pattern) plans?\b/ },
    { id: 'furniture', name: 'Furniture plans', re: /\b(furniture|ff&e|equipment) plans?\b/ },
    { id: 'enlarged', name: 'Enlarged plans', re: /\b(enlarged|partial) (floor )?plans?\b/ },
    { id: 'plan', name: 'Floor plans', re: /\b(floor|level|ground|first|second|third|fourth|lower|upper|basement|mezzanine|partition|dimension|key|overall|composite|construction|lighting|power|hvac|mechanical|electrical|plumbing|fire protection|sprinkler|framing|foundation)\s+plans?\b|\bplans?\b/ },
    { id: 'ext_elev', name: 'Exterior elevations', re: /\b(exterior|building|north|south|east|west|front|rear|side|street) elevations?\b/ },
    { id: 'int_elev', name: 'Interior elevations', re: /\b(interior|kitchen|pantry|bath(room)?|toilet|restroom|lobby|reception|wall|millwork|casework|cabinet|break ?room|nurse station|corridor|conference|office|room) elevations?\b/ },
    { id: 'elev', name: 'Elevations (other)', re: /\belevations?\b/ },
    { id: 'section', name: 'Sections', re: /\b(building|wall|cross|longitudinal|transverse|stair) sections?\b|\bsections?\b/ },
    { id: 'detail', name: 'Details', re: /\bdetails?\b/ },
    { id: 'schedule', name: 'Schedules', re: /\bschedules?\b/ },
    { id: 'diagram', name: 'Diagrams and risers', re: /\b(riser|one[- ]line|single[- ]line|diagram|flow diagram)s?\b/ },
    { id: 'view3d', name: '3D views', re: /\b(3d|3-d|axonometric|isometric|perspective|rendering)s?\b/ },
  ];
  // The trades, with the words that mean a sheet concerns them. Short codes (CMU, VAV) are matched as
  // whole words; a trailing * matches any ending (cabinet* = cabinet, cabinets, cabinetry).
  G.TRADES = [
    { id: 'millwork', name: 'Millwork', prefix: ['MW', 'AW', 'SD'], words: ['millwork', 'casework', 'cabinet*', 'countertop*', 'counter top*', 'plastic laminate', 'p-lam', 'plam', 'hpl', 'laminate', 'veneer', 'solid surface', 'awi', 'base cab*', 'upper cab*', 'wall cab*', 'tall cab*', 'shelving', 'shelf', 'shelves', 'reception desk', 'nurse station', 'banquette', 'wood panel*', 'wainscot*', 'crown mo*lding', 'toe kick', 'edgeband*', 'edge band*', 'mdf', 'particleboard', 'hardwood', 'scribe', 'filler', 'drawer*', 'pulls', 'hinge*', 'adjustable shel*', 'locker*', 'built-in', 'vanity', 'vanities'] },
    { id: 'tile', name: 'Tile and stone', prefix: [], words: ['tile*', 'porcelain', 'ceramic', 'mosaic', 'grout', 'thinset', 'thin-set', 'marble', 'granite', 'quartz', 'quartzite', 'travertine', 'limestone', 'slate', 'terrazzo', 'natural stone', 'stone countertop', 'stone top', 'backsplash', 'schluter', 'tile pattern', 'tile layout', 'waterproof membrane', 'crack isolation', 'cove base tile', 'stone threshold', 'saddle'] },
    { id: 'masonry', name: 'Masonry', prefix: [], words: ['masonry', 'cmu', 'concrete masonry', 'concrete block', 'block wall', 'brick*', 'mortar', 'cast stone', 'stone veneer', 'manufactured stone', 'lintel*', 'bond beam', 'wall tie*', 'weep*', 'parging', 'grouted cell*', 'running bond', 'stack bond', 'soldier course', 'rowlock'] },
    { id: 'painting', name: 'Painting', prefix: [], words: ['paint*', 'primer', 'prime coat', 'finish coat', 'eggshell', 'semi-gloss', 'semi gloss', 'satin', 'flat finish', 'epoxy coating', 'epoxy paint', 'sherwin', 'benjamin moore', 'ppg', 'wallcovering*', 'wall covering*', 'accent wall', 'stain', 'sealer', 'clear coat', 'pt-#'] },
    { id: 'mech', name: 'Mechanical (HVAC)', prefix: ['M'], words: ['hvac', 'mechanical', 'duct*', 'diffuser*', 'grille*', 'register*', 'return air', 'supply air', 'exhaust', 'ahu', 'rtu', 'vav', 'fcu', 'cfm', 'thermostat*', 'damper*', 'chiller', 'boiler', 'condensing unit', 'split system', 'refrigerant', 'air handler', 'make-up air', 'unit heater', 'ventilation'] },
    { id: 'elec', name: 'Electrical', prefix: ['E'], words: ['electrical', 'panel*', 'panelboard*', 'circuit*', 'receptacle*', 'outlet*', 'duplex', 'switch*', 'lighting', 'light fixture*', 'luminaire*', 'conduit', 'junction box*', 'j-box', 'transformer', 'breaker*', 'amp*', 'volt*', '120v', '208v', '277v', '480v', 'gfci', 'gfi', 'low voltage', 'data outlet', 'power plan', 'lighting plan', 'emergency light*', 'exit sign*'] },
    { id: 'plumb', name: 'Plumbing', prefix: ['P'], words: ['plumbing', 'water closet*', 'wc', 'lavator*', 'lav', 'urinal*', 'sink*', 'faucet*', 'floor drain*', 'drain*', 'sanitary', 'waste', 'vent', 'vtr', 'cold water', 'hot water', 'cw', 'hw', 'water heater', 'cleanout*', 'p-trap', 'backflow', 'gas pip*', 'shower*', 'mop sink', 'drinking fountain', 'hose bib*', 'grease interceptor'] },
  ];

  // a person's own changes: extra or replaced words, and trades of their own
  G.config = () => GP.settings.get('page_groups', { trades: {}, extra: [] });
  G.trades = function () {
    const cfg = G.config();
    const list = G.TRADES.map(t => Object.assign({}, t, { words: (cfg.trades[t.id] || t.words).slice() }));
    for (const x of cfg.extra || []) if (x && x.id && x.name) list.push({ id: x.id, name: x.name, prefix: x.prefix || [], words: x.words || [] });
    return list;
  };
  const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  /** A keyword as a pattern: whole words, * for any ending, # for a number. */
  function wordRe(w) {
    const p = esc(w.toLowerCase()).replace(/\\\*/g, '[a-z]*').replace(/#/g, '\\d+').replace(/\s+/g, '[\\s-]+');
    return new RegExp('(?:^|[^a-z0-9])(' + p + ')(?=$|[^a-z0-9])', 'g');
  }
  const compiled = new Map();
  const reOf = w => { if (!compiled.has(w)) compiled.set(w, wordRe(w)); return compiled.get(w); };

  // ---------------------------------------------------------------- reading the sheets
  const norm = s => String(s || '').toLowerCase().replace(/[‘’]/g, "'").replace(/\s+/g, ' ');
  /** Pages with almost no text: scans, to be read with OCR first. */
  G.textless = doc => [...Array(doc.pageCount).keys()].filter(i => { try { return doc.pageText(i).replace(/\s+/g, '').length < 25; } catch (e) { return true; } });

  /** The kind of one sheet. {id, name, why} */
  G.typeOf = function (title, body, number) {
    const t = norm(title), b = norm(body);
    if (t) for (const ty of G.TYPES) if (ty.re.test(t)) return { id: ty.id, name: ty.name, why: tr('the sheet title says "{t}"').replace('{t}', title) };
    // no title, or a title that names no kind: count the drawing titles on the sheet, giving the more
    // particular kinds a head start over plain "plan", "elevation" and "section"
    let best = null, bestN = 0;
    const GENERAL = { plan: 0.6, elev: 0.6, section: 0.5, detail: 0.5 };
    for (const ty of G.TYPES) {
      const re = new RegExp(ty.re.source, 'g');
      const n = Math.min(6, (b.match(re) || []).length) * (GENERAL[ty.id] || 1);
      if (n > bestN) { best = ty; bestN = n; }
    }
    if (best && bestN >= 1) return { id: best.id, name: best.name, why: tr('the drawings on it are titled that way') };
    // the discipline letter of the sheet number, as a last resort
    const d = number && GP.sets ? GP.sets.discipline(number) : '';
    if (d) return { id: 'disc:' + d, name: d, why: tr('the sheet number {n}').replace('{n}', number) };
    return { id: 'other', name: 'Other', why: tr('nothing on it says') };
  };
  /** The trades one sheet concerns. [{id, name, score, words: [word...]}] */
  G.tradesOf = function (body, number, trades) {
    const b = ' ' + norm(body) + ' ';
    const out = [];
    const prefix = String(number || '').toUpperCase().match(/^([A-Z]{1,2})[-\s.]?\d/);
    for (const t of trades) {
      let score = 0;
      const words = [];
      for (const w of t.words) {
        const re = reOf(w); re.lastIndex = 0;
        let n = 0; while (re.exec(b) && n < 4) n++;
        if (n) { score += Math.min(3, n) * (w.length <= 3 ? 0.7 : 1); words.push(w.replace(/\*$/, '')); }
      }
      if (prefix && (t.prefix || []).includes(prefix[1])) { score += 6; words.unshift(tr('sheet {n}').replace('{n}', number)); }
      if (score) out.push({ id: t.id, name: t.name, score, words });
    }
    // a sheet belongs to a trade with real weight on it; a passing mention in general notes does not
    const top = Math.max(0, ...out.map(x => x.score));
    return out.filter(x => x.score >= 3 && x.score >= top * 0.15).sort((a, b2) => b2.score - a.score);
  };
  /** Every sheet of a document: [{page, number, title, type, trades}] */
  /** o: {types: sort by kind of sheet (default yes), trades: the trade ids to look for (default all)} */
  G.classify = function (doc, o = {}) {
    let sheets = [];
    try { sheets = GP.sheetIndex.read(doc); } catch (e) { }
    const trades = G.trades().filter(t => !o.trades || o.trades.includes(t.id));
    const types = o.types !== false;
    const out = [];
    for (let i = 0; i < doc.pageCount; i++) {
      const s = sheets.find(x => x.page === i) || {};
      let body = ''; try { body = doc.pageText(i); } catch (e) { }
      out.push({ page: i, number: s.number || '', title: s.title || '', type: types ? G.typeOf(s.title, body, s.number) : null, trades: trades.length ? G.tradesOf(body, s.number, trades) : [] });
    }
    out.opts = { types, trades: trades.map(t => t.id) };
    return out;
  };
  /** Groups from a classification: {types: [{name, pages}], trades: [{name, pages}]} */
  G.groups = function (rows) {
    const types = new Map(), trades = new Map();
    for (const r of rows) {
      if (r.type) { if (!types.has(r.type.name)) types.set(r.type.name, []); types.get(r.type.name).push(r.page); }
      for (const t of r.trades) { if (!trades.has(t.name)) trades.set(t.name, []); trades.get(t.name).push(r.page); }
    }
    const order = new Map(G.TYPES.map((t, k) => [t.name, k]));
    const tOrder = new Map(G.trades().map((t, k) => [t.name, k]));
    return {
      types: [...types].map(([name, pages]) => ({ name, pages })).sort((a, b) => (order.has(a.name) ? order.get(a.name) : 99) - (order.has(b.name) ? order.get(b.name) : 99)),
      trades: [...trades].map(([name, pages]) => ({ name, pages })).sort((a, b) => (tOrder.get(a.name) || 0) - (tOrder.get(b.name) || 0)),
    };
  };

  // ---------------------------------------------------------------- writing them out
  const label = r => (r.number ? r.number + (r.title ? ' — ' + r.title : '') : r.title) || tr('Page {n}').replace('{n}', r.page + 1);
  const FOLDERS = () => [tr('Sheet types'), tr('Trades')];
  /** Bookmarks: a "Sheet types" and a "Trades" folder, a folder per group, a bookmark per sheet.
   *  Earlier group bookmarks are replaced; the document's other bookmarks are kept. */
  G.bookmark = function (doc, rows) {
    const md = doc.mdoc, g = G.groups(rows), names = FOLDERS();
    doc.pushUndo(tr('Group pages'), true);
    // take out the folders made last time
    let it = md.outlineIterator();
    for (let guard = 0; it.item() && guard < 10000; guard++) {
      if (names.includes(it.item().title)) { if (it.delete() !== 0) break; } else if (it.next() !== 0) break;
    }
    it = md.outlineIterator();
    while (it.item()) { if (it.next() !== 0) break; }
    const byPage = new Map(rows.map(r => [r.page, r]));
    const folder = (title, groups) => {
      it.insert({ title, uri: md.formatLinkURI({ type: 'Fit', page: (groups[0] && groups[0].pages[0]) || 0 }), open: true });
      it.prev(); it.down();
      for (const gr of groups) {
        it.insert({ title: tr(gr.name) + ' (' + gr.pages.length + ')', uri: md.formatLinkURI({ type: 'Fit', page: gr.pages[0] }), open: false });
        it.prev(); it.down();
        for (const p of gr.pages) it.insert({ title: label(byPage.get(p)), uri: md.formatLinkURI({ type: 'Fit', page: p }) });
        it.up(); it.next();
      }
      it.up(); it.next();
    };
    if (g.types.length) folder(names[0], g.types);
    if (g.trades.length) folder(names[1], g.trades);
    doc.dirty = true;
    doc.changed('doc');
    return g;
  };
  /** One PDF of the given pages, keeping the markups. */
  G.extract = function (doc, pages) {
    const M = GP.engine, out = new M.PDFDocument();
    const src = doc.renderCopy(true); src.bake(true, true);
    for (const p of pages) out.graftPage(-1, src, p);
    return out.saveToBuffer('garbage=compact,compress').asUint8Array().slice();
  };
  G.workbook = function (doc, rows) {
    const trades = G.trades().filter(t => !rows.opts || rows.opts.trades.includes(t.id));
    const head = [tr('Page'), tr('Sheet'), tr('Title'), tr('Sheet type'), tr('Why')].concat(trades.map(t => t.name)).concat([tr('Trade keywords found')]);
    const list = [head].concat(rows.map(r => [String(r.page + 1), r.number, r.title, r.type ? r.type.name : '', r.type ? r.type.why : ''].concat(trades.map(t => r.trades.some(x => x.id === t.id) ? '✓' : '')).concat([r.trades.map(t => t.name + ': ' + t.words.slice(0, 6).join(', ')).join(' | ')])));
    const g = G.groups(rows);
    const groups = [[tr('Group'), tr('Sheets'), tr('Pages')]].concat(g.types.map(x => [x.name, String(x.pages.length), x.pages.map(p => p + 1).join(', ')])).concat([['', '', '']]).concat(g.trades.map(x => [x.name, String(x.pages.length), x.pages.map(p => p + 1).join(', ')]));
    return GP.exporter.xlsxFromRows([{ name: tr('Sheets'), rows: list }, { name: tr('Groups'), rows: groups }]);
  };

  // ---------------------------------------------------------------- the command
  G.open = async function (app) {
    const doc = app.doc();
    if (!doc) return;
    // scans first: a sheet with no text cannot be sorted
    const blank = G.textless(doc);
    if (blank.length && GP.ocr && GP.ocr.pages) {
      const go = await D().confirm(tr('{n} of {m} pages have no text to read (scans). Read them with OCR first, so they can be grouped too? It takes a few seconds a page.').replace('{n}', blank.length).replace('{m}', doc.pageCount), tr('Group pages'), tr('Read them first'), tr('Skip them'));
      if (go) {
        try { await D().busy(tr('Reading the scans...'), set => GP.ocr.pages(doc, blank, 'eng', set)); }
        catch (e) { await D().alert(e.message, tr('Group pages')); }
      }
    }
    const o = await G.choose();
    if (!o) return;
    const rows = await D().busy(tr('Sorting the sheets...'), async () => { await new Promise(r => setTimeout(r, 0)); return G.classify(doc, o); });
    return G.review(app, doc, rows);
  };

  /** What to sort the sheets by: the kind of sheet, and which trades (remembered). */
  G.choose = async function () {
    const all = G.trades(), last = GP.settings.get('pg_choice', { types: true, trades: all.map(t => t.id) });
    const o = await D().form(tr('Group pages'), [
      { type: 'html', html: `<p class="hint">${tr('Choose what to sort the sheets by. Only the trades ticked are looked for, and only they get a group.')}</p>` },
      { key: 'types', label: tr('Kind of sheet (plans, ceiling plans, elevations, sections, details...)'), type: 'checkbox', value: last.types !== false },
      { type: 'html', html: `<h4 class="pg-ch">${tr('Trades to look for')}</h4>` },
      ...all.map(t => ({ key: 't_' + t.id, label: tr(t.name), type: 'checkbox', value: (last.trades || []).includes(t.id) })),
    ], { ok: tr('Sort the sheets') });
    if (!o) return null;
    const choice = { types: !!o.types, trades: all.filter(t => o['t_' + t.id]).map(t => t.id) };
    if (!choice.types && !choice.trades.length) { await D().alert(tr('Tick the kind of sheet or at least one trade.'), tr('Group pages')); return G.choose(); }
    GP.settings.set('pg_choice', choice);
    return choice;
  };

  /** The sheets with their groups, to check and correct; then write the groups out. */
  G.review = async function (app, doc, rows) {
    const opts = rows.opts || { types: true, trades: G.trades().map(t => t.id) };
    const trades = G.trades().filter(t => opts.trades.includes(t.id));
    const typeNames = [...new Set(G.TYPES.map(t => t.name).concat(rows.filter(r => r.type).map(r => r.type.name)).concat(['Other']))];
    const body = document.createElement('div');
    body.className = 'pg-review';
    const summary = () => {
      const g = G.groups(rows);
      return (opts.types ? `<div><b>${tr('Sheet types')}</b>${g.types.map(x => `<span class="pg-chip">${GP.esc(tr(x.name))} <i>${x.pages.length}</i></span>`).join('')}</div>` : '') +
        (trades.length ? `<div><b>${tr('Trades')}</b>${g.trades.map(x => `<span class="pg-chip t">${GP.esc(tr(x.name))} <i>${x.pages.length}</i></span>`).join('') || `<i class="hint">${tr('none found')}</i>`}</div>` : '');
    };
    const draw = () => {
      body.innerHTML = `<p class="hint">${tr('Each sheet is put in a group by the title in its title block and the drawing titles on it, and in the trades whose words it uses. Point at a sheet type or a tick to see why. Change anything that is wrong, then make the groups.')}</p>
        <div class="pg-sum">${summary()}</div>
        <div class="pg-tblw"><table class="tbl pg-tbl"><thead><tr><th>${tr('Page')}</th><th>${tr('Sheet')}</th><th>${tr('Title')}</th>${opts.types ? `<th>${tr('Sheet type')}</th>` : ''}${trades.map(t => `<th class="pg-t" title="${GP.esc(t.name)}">${GP.esc(tr(t.name))}</th>`).join('')}</tr></thead><tbody>
        ${rows.map((r, k) => `<tr data-k="${k}"><td><button type="button" class="pg-go" data-go="${r.page}">${r.page + 1}</button></td><td>${GP.esc(r.number)}</td><td class="pg-title">${GP.esc(r.title)}</td>
          ${opts.types ? `<td><select data-type="${k}" title="${GP.esc(r.type.why)}">${typeNames.map(n => `<option ${n === r.type.name ? 'selected' : ''} value="${GP.esc(n)}">${GP.esc(tr(n))}</option>`).join('')}</select></td>` : ''}
          ${trades.map(t => { const x = r.trades.find(y => y.id === t.id); return `<td class="pg-t"><input type="checkbox" data-tr="${k}:${t.id}" ${x ? 'checked' : ''} title="${GP.esc(x ? tr('Found: {w}').replace('{w}', x.words.slice(0, 10).join(', ')) : '')}"></td>`; }).join('')}</tr>`).join('')}
        </tbody></table></div>
        <div class="pg-out"><label><input type="checkbox" data-o="marks" checked> ${tr('Bookmarks for every group (kept in the PDF)')}</label>
          <label><input type="checkbox" data-o="files"> ${tr('Each group as its own PDF')}</label>
          <label><input type="checkbox" data-o="xlsx"> ${tr('The list as an Excel workbook')}</label>
          ${trades.length ? `<button type="button" data-a="words">${tr('Trade keywords...')}</button>` : ''}</div>`;
    };
    draw();
    // a change updates that sheet and the counts only: the table stays where it was scrolled to
    body.addEventListener('change', e => {
      const t = e.target;
      if (t.dataset.type != null) { const r = rows[+t.dataset.type], ty = G.TYPES.find(x => x.name === t.value); r.type = { id: ty ? ty.id : 'other', name: t.value, why: tr('set by hand') }; t.title = r.type.why; }
      else if (t.dataset.tr) {
        const [k, id] = t.dataset.tr.split(':'), r = rows[+k], tt = trades.find(x => x.id === id);
        r.trades = r.trades.filter(x => x.id !== id);
        if (t.checked) r.trades.push({ id, name: tt.name, score: 99, words: [tr('set by hand')] });
        t.title = t.checked ? tr('Found: {w}').replace('{w}', tr('set by hand')) : '';
      } else return;
      body.querySelector('.pg-sum').innerHTML = summary();
    });
    body.addEventListener('click', async e => {
      const go = e.target.closest('[data-go]');
      if (go) { const v = app.view(); if (v) v.gotoPage(+go.dataset.go); return; }
      if (e.target.closest('[data-a="words"]')) {
        if (await G.editWords()) {
          const tw = body.querySelector('.pg-tblw'), top = tw ? tw.scrollTop : 0;
          const fresh = G.classify(doc, opts); rows.splice(0, rows.length, ...fresh); draw();
          const tw2 = body.querySelector('.pg-tblw'); if (tw2) tw2.scrollTop = top;
        }
      }
    });
    const ok = await D().modal(tr('Group pages: {n} sheets').replace('{n}', rows.length), body, [
      { label: tr('Cancel'), value: null },
      { label: tr('Make the groups'), value: true, primary: true },
    ], { wide: true, cls: 'pg-modal' });
    if (!ok) return null;
    const want = Object.fromEntries([...body.querySelectorAll('[data-o]')].map(c => [c.dataset.o, c.checked]));
    let g = G.groups(rows);
    if (want.marks) { g = G.bookmark(doc, rows); app.showLeft && app.showLeft('bookmarks'); }
    const base = (doc.name || 'drawings').replace(/\.pdf$/i, '');
    if (want.files) {
      const files = await D().busy(tr('Making a PDF of each group...'), async () => {
        const out = [];
        for (const [kind, list] of [[tr('Sheet types'), g.types], [tr('Trades'), g.trades]]) for (const x of list) if (x.pages.length) out.push({ name: kind + '/' + base + ' - ' + x.name.replace(/[\\/:*?"<>|]/g, '-') + '.pdf', data: G.extract(doc, x.pages) });
        return out;
      });
      GP.download(await GP.exporter.bytes(GP.exporter.zip(files)), base + ' - groups.zip', 'application/zip');
    }
    if (want.xlsx) GP.download(await GP.exporter.bytes(G.workbook(doc, rows)), base + ' - sheet groups.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    D().toast(tr('{a} sheet types and {b} trades').replace('{a}', g.types.length).replace('{b}', g.trades.length), 4000);
    return g;
  };

  /** Change the words for each trade, or add a trade of your own. */
  G.editWords = async function () {
    const cfg = G.config(), list = G.trades();
    const fields = list.map(t => ({ key: 'w_' + t.id, label: tr(t.name), type: 'textarea', value: t.words.join(', ') }));
    fields.push({ key: 'newName', label: tr('A trade of your own (name)'), value: '' });
    fields.push({ key: 'newWords', label: tr('Its words'), type: 'textarea', value: '', hint: tr('Separate words with commas. A * matches any ending (cabinet* finds cabinets and cabinetry); # stands for a number (PT-# finds PT-1, PT-12).') });
    const o = await D().form(tr('Trade keywords'), fields, { ok: tr('Save'), wide: true });
    if (!o) return false;
    const split = s => String(s || '').split(/[,\n]/).map(x => x.trim()).filter(Boolean);
    const trades = {};
    for (const t of G.TRADES) { const w = split(o['w_' + t.id]); if (w.join() !== t.words.join()) trades[t.id] = w; }
    const extra = (cfg.extra || []).map(x => Object.assign({}, x, { words: split(o['w_' + x.id]) })).filter(x => x.words.length);
    if (String(o.newName || '').trim() && split(o.newWords).length) extra.push({ id: 'x' + Date.now().toString(36), name: String(o.newName).trim(), words: split(o.newWords) });
    GP.settings.set('page_groups', { trades, extra });
    return true;
  };

  GP.pageGroups = G;
})();
