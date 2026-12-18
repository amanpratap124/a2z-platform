/* The Tool Chest: tool sets of ready-made markup tools.
 *
 * - Tool sets, each a folding section with a gear menu: My Tools (numbered - Alt+1...9 picks one),
 *   Recents (what you drew last), Architect / Contractor / Engineer Review, General Measurements,
 *   Design Symbols and Construction Symbols to start with; make your own, import and export them.
 * - A tool is one of three things:
 *     a style   - a markup tool with its look, subject, comment, label and layer (draw as usual);
 *     a symbol  - an exact drawing (one or more markups) placed with a click, at its own size;
 *     a punch   - a Punchkey: a numbered bubble (circle, square, diamond, triangle, hexagon) with
 *                 its subject, comment, colour and layer, placed with a click.
 * - Edit Tool Set: the title, the icon, and the tools as a table - Subject, Comment, Label, Layer -
 *   with a preview; delete, move, add from the selected markups, add a Punchkey.
 * - A search box over every set, and a slider for the size of the buttons.
 * - Tool sets from Bluebeam Revu (.btx) can be imported (their markups' looks, subjects and comments).
 *
 * Kept in the settings 'chest_sets', 'chest_recent' and 'chest_ui' (so they travel in a profile). */
(function () {
  'use strict';
  const GP = window.GP, tr = GP.tr, S = GP.settings;
  const D = () => GP.dialogs;
  const esc = s => GP.esc(s);
  const T = GP.chest = {};
  const uid = () => GP.uid();

  // ---------------------------------------------------------------- the standard sets
  const A = () => GP.annotations;
  const style = (kind, props, name, extra) => Object.assign({ id: uid(), type: 'style', kind, name: name || (A().LABELS[kind] || kind), comment: '', label: '', layer: '', props: Object.assign({}, A().DEFAULTS[kind] || {}, props || {}) }, extra || {});
  const punch = (key, shape, color, name) => ({ id: uid(), type: 'punch', kind: 'punch', name: name || tr('Punch'), comment: '', label: key, layer: '', punch: { key, shape, color } });
  /** A symbol from markups drawn around (0, 0), each { kind, rect | pts, props, text }. */
  const symbol = (name, parts) => ({ id: uid(), type: 'symbol', kind: 'symbol', name, comment: '', label: '', layer: '', markups: parts.map(p => Object.assign({ kind: p.kind, rect: p.rect || null, pts: p.pts || null, text: p.text || '', props: Object.assign({}, A().DEFAULTS[p.kind] || {}, p.props || {}) })) });
  const txt = (x0, y0, x1, y1, t, size, col) => ({ kind: 'textbox', rect: [x0, y0, x1, y1], text: t, props: { stroke: null, fill: null, width: 0, fontsize: size || 9, text_color: col || '#000000' } });
  function standard() {
    const red = '#e00000', yel = '#ffd400', blu = '#0060d0', org = '#ff8a00';
    const review = (c, fill, hl) => [
      style('cloud', { stroke: c, fill: fill || null }, tr('Cloud+')),
      style('textbox', { stroke: c, fill: fill || null, text_color: c === yel ? '#000000' : c }, tr('Text box')),
      style('highlight', { stroke: hl || c }, tr('Highlight')),
      style('arrow', { stroke: c }, tr('Arrow')),
      punch('1', 'circle', c, tr('Punch')),
      style('callout', { stroke: c, fill: fill || '#ffffff' }, tr('Callout')),
      style('m_length', { stroke: c }, tr('Dimension')),
    ];
    const sym = '#d00000';
    return [
      { id: 'my', title: tr('My Tools'), icon: 'chest', numbered: true, items: [
        style('highlight', {}, tr('Highlight')), style('textbox', {}, tr('Text box'), { comment: tr('Sample') }), style('ink', {}, tr('Pen')), style('arrow', {}, tr('Arrow')),
        style('callout', {}, tr('Callout')), style('cloud', {}, tr('Cloud')), style('ellipse', { stroke: '#0050ff' }, tr('Ellipse')), style('rect', { stroke: '#0050ff' }, tr('Rectangle'))] },
      { id: 'recent', title: tr('Recents'), icon: 'clock', recent: true, items: [] },
      { id: 'arch', title: tr('Architect Review'), icon: 'cloud', items: review(red, null, red) },
      { id: 'cont', title: tr('Contractor Review'), icon: 'cloud', items: review(org, '#fff3b0', yel).concat([style('m_area', { stroke: org, fill: '#ffd400' }, tr('Area'))]) },
      { id: 'eng', title: tr('Engineer Review'), icon: 'cloud', items: review(blu, '#d6f3ff', '#00c8ff').concat([style('m_poly', { stroke: blu }, tr('Polylength'))]) },
      { id: 'meas', title: tr('General Measurements'), icon: 'm_length', items: [
        style('m_length', { stroke: '#9b1fa6' }, tr('Length')), style('m_poly', { stroke: '#9b1fa6' }, tr('Polylength')), style('m_area', { stroke: '#9b1fa6', fill: '#9b1fa6' }, tr('Area')),
        style('m_volume', { stroke: '#9b1fa6' }, tr('Volume')), style('m_perimeter', { stroke: '#9b1fa6' }, tr('Perimeter')), style('m_count', { stroke: '#9b1fa6' }, tr('Count')),
        style('m_angle', { stroke: '#9b1fa6' }, tr('Angle')), style('m_radius', { stroke: '#9b1fa6' }, tr('Radius'))] },
      { id: 'design', title: tr('Design Symbols'), icon: 'shapes', items: [
        symbol(tr('Section cut'), [{ kind: 'line', pts: [[-40, 0], [-8, 0]], props: { stroke: sym, width: 1.5 } }, { kind: 'ellipse', rect: [-8, -8, 8, 8], props: { stroke: sym, width: 1.5 } }, { kind: 'polygon', pts: [[8, -8], [16, 0], [8, 8]], props: { stroke: sym, fill: sym, width: 1 } }, { kind: 'line', pts: [[-8, 0], [8, 0]], props: { stroke: sym, width: 1 } }, txt(-5, -8, 5, 0, '1', 6, sym), txt(-7, 0, 7, 8, 'A-', 5, sym)]),
        symbol(tr('Detail bubble'), [{ kind: 'ellipse', rect: [-14, -14, 14, 14], props: { stroke: sym, width: 1.5 } }, { kind: 'line', pts: [[-14, 0], [14, 0]], props: { stroke: sym, width: 1 } }, txt(-6, -12, 8, -1, '1', 8, sym), txt(-11, 1, 13, 12, 'A-501', 6, sym)]),
        symbol(tr('Elevation marker'), [{ kind: 'polygon', pts: [[0, -18], [18, 0], [0, 18], [-18, 0]], props: { stroke: sym, width: 1.2 } }, { kind: 'ellipse', rect: [-10, -10, 10, 10], props: { stroke: sym, width: 1.2 } }, txt(-5, -6, 7, 6, '1', 8, sym)]),
        symbol(tr('Revision triangle'), [{ kind: 'polygon', pts: [[0, -12], [12, 9], [-12, 9]], props: { stroke: sym, width: 1.5 } }, txt(-4, -3, 8, 8, '1', 8, sym)]),
        symbol(tr('North arrow'), [{ kind: 'ellipse', rect: [-16, -16, 16, 16], props: { stroke: '#000000', width: 1 } }, { kind: 'polygon', pts: [[0, -16], [7, 10], [0, 5], [-7, 10]], props: { stroke: '#000000', fill: '#000000', width: 1 } }, txt(-4, -30, 8, -17, 'N', 10)]),
        symbol(tr('Door swing'), [{ kind: 'line', pts: [[0, 0], [0, -36]], props: { stroke: sym, width: 1.5 } }, { kind: 'arc', pts: [[0, 0], [0, -36], [36, 0]], props: { stroke: sym, width: 0.8 } }, { kind: 'line', pts: [[0, 0], [36, 0]], props: { stroke: sym, width: 0.8 } }]),
        symbol(tr('Center line'), [{ kind: 'line', pts: [[-40, 0], [40, 0]], props: { stroke: sym, width: 0.8 } }, txt(41, -6, 58, 5, 'CL', 8, sym)]),
      ] },
      { id: 'cons', title: tr('Construction Symbols'), icon: 'shapes', items: [
        symbol(tr('Sprinkler / special'), [{ kind: 'rect', rect: [-12, -12, 12, 12], props: { stroke: sym, width: 1.5 } }, txt(-5, -8, 9, 8, 'S', 12, sym)]),
        symbol(tr('Not in contract'), [{ kind: 'rect', rect: [-12, -16, 12, 16], props: { stroke: sym, width: 1 } }, { kind: 'line', pts: [[-12, -16], [12, 16]], props: { stroke: sym, width: 1 } }, { kind: 'line', pts: [[12, -16], [-12, 16]], props: { stroke: sym, width: 1 } }]),
        symbol(tr('Opening'), [{ kind: 'rect', rect: [-14, -14, 14, 14], props: { stroke: sym, width: 1.2 } }, { kind: 'line', pts: [[-14, 14], [14, -14]], props: { stroke: sym, width: 1.2 } }]),
        symbol(tr('Damper / bow tie'), [{ kind: 'polygon', pts: [[-16, -10], [0, 0], [-16, 10]], props: { stroke: sym, width: 1.2 } }, { kind: 'polygon', pts: [[16, -10], [0, 0], [16, 10]], props: { stroke: sym, width: 1.2 } }]),
        symbol(tr('Blocking'), [{ kind: 'rect', rect: [-20, -5, 20, 5], props: { stroke: '#8a5a00', fill: '#e8c98f', width: 1 } }, { kind: 'line', pts: [[-20, -5], [20, 5]], props: { stroke: '#8a5a00', width: 0.6 } }]),
        symbol(tr('Outlet'), [{ kind: 'ellipse', rect: [-8, -8, 8, 8], props: { stroke: '#000000', width: 1 } }, { kind: 'line', pts: [[-3, -4], [-3, 4]], props: { stroke: '#000000', width: 1 } }, { kind: 'line', pts: [[3, -4], [3, 4]], props: { stroke: '#000000', width: 1 } }]),
      ] },
    ];
  }

  // ---------------------------------------------------------------- the data
  T.sets = function () {
    let sets = S.get('chest_sets', null);
    if (!Array.isArray(sets)) {
      sets = standard();
      // the old flat tool chest becomes part of My Tools
      const old = S.get('tool_chest', []) || [];
      for (const it of old) sets[0].items.push(style(it.kind, it.props, it.name));
      S.set('chest_sets', sets);
    }
    return sets;
  };
  const save = sets => { S.set('chest_sets', sets); T.refresh(); };
  T.save = save;
  const recents = () => S.get('chest_recent', []) || [];
  const ui = () => Object.assign({ size: 34, closed: {}, q: '' }, S.get('chest_ui', {}) || {});
  const setUi = o => S.set('chest_ui', Object.assign(ui(), o));
  T.find = id => { for (const s of T.sets()) { const it = s.items.find(x => x.id === id); if (it) return { set: s, item: it }; } const r = recents().find(x => x.id === id); return r ? { set: { id: 'recent', items: recents() }, item: r } : null; };
  T.reset = function () { S.remove('chest_sets'); S.remove('chest_recent'); T.refresh(); };

  // ---------------------------------------------------------------- pictures of the tools
  const PCTX = { scale: { f: 1 / 72, unit: 'in', label: '', ok: true }, scaleFor() { return this.scale; } };
  // the pictures are drawn three times the size of their box, so cloud scallops and arrowheads look
  // as they do on a sheet; line widths and text grow with them
  const K = 3;
  function sample(it) {
    const out = sample1(it);
    for (const m of out) {
      if (m.rect) m.rect = m.rect.map(v => v * K);
      if (m.pts) m.pts = m.pts.map(q => q.map(v => v * K));
      if (m.quads) m.quads = m.quads.map(q => q.map(v => v * K));
      if (m.strokes) m.strokes = m.strokes.map(st => st.map(q => q.map(v => v * K)));
      const p = m.props;
      if (p.width) p.width = Math.min(p.width, 3) * K;
      if (p.fontsize) p.fontsize = A().isMeasure(m.kind) ? 0.01 : p.fontsize * K;       // no measurement numbers on the buttons
      if (p.size) p.size = p.size * K;
    }
    return out;
  }
  function sample1(it) {
    const p = Object.assign({}, it.props || {});
    const k = it.kind, mk = g => Object.assign(A().create(k, 0, g), { props: p });
    if (k === 'highlight' || k === 'underline' || k === 'strikeout' || k === 'squiggly' || k === 'comment') return [mk({ quads: [[3, 12, 25, 22]] }), Object.assign(A().create('textbox', 0, { rect: [4, 2, 26, 14] }), { text: 'A', props: Object.assign({}, A().DEFAULTS.textbox, { stroke: null, fill: null, fontsize: 10 }) })];
    if (k === 'textbox' || k === 'date') return [Object.assign(mk({ rect: [3, 5, 25, 23] }), { text: 'A', props: Object.assign({}, p, { fontsize: 12 }) })];
    if (k === 'callout') return [Object.assign(mk({ rect: [10, 3, 27, 15], pts: [[3, 26], [10, 9]] }), { text: 'a', props: Object.assign({}, p, { fontsize: 9 }) })];
    if (A().RECT_KINDS.has(k)) return [mk({ rect: [3, 5, 25, 23] })];
    if (k === 'm_count') return [mk({ pts: [[14, 14]] })];
    if (k === 'ink') return [mk({ strokes: [[[3, 20], [8, 9], [13, 18], [18, 7], [25, 16]]] })];
    if (k === 'm_angle') return [mk({ pts: [[24, 22], [5, 22], [16, 5]] })];
    if (k === 'm_radius' || k === 'circle') return [mk({ pts: [[14, 14], [24, 14]] })];
    if (k === 'polygon' || k === 'm_area' || k === 'm_perimeter' || k === 'm_volume') return [mk({ pts: [[4, 23], [14, 4], [25, 23]] })];
    if (k === 'polyline' || k === 'm_poly') return [mk({ pts: [[3, 22], [10, 8], [18, 20], [25, 5]] })];
    if (k === 'arc' || k === 'curve') return [mk({ pts: [[4, 22], [14, 4], [25, 22]] })];
    return [mk({ pts: [[4, 24], [24, 4]] })];
  }
  function bboxOf(list) {
    let b = null;
    for (const m of list) { const r = A().bbox(m); b = b ? [Math.min(b[0], r[0]), Math.min(b[1], r[1]), Math.max(b[2], r[2]), Math.max(b[3], r[3])] : r.slice(); }
    return b || [0, 0, 28, 28];
  }
  T.markupsOf = function (it, at) {
    // the markups a symbol or a punch puts down, centred on `at`
    let list;
    if (it.type === 'punch') {
      const c = it.punch.color || '#e00000', R = 9, key = String(it.punch.key || '');
      const shape = it.punch.shape || 'circle';
      const outline = shape === 'square' ? { kind: 'rect', rect: [-R, -R, R, R] } : shape === 'circle' ? { kind: 'ellipse', rect: [-R, -R, R, R] }
        : { kind: 'polygon', pts: shape === 'diamond' ? [[0, -R - 2], [R + 2, 0], [0, R + 2], [-R - 2, 0]] : shape === 'triangle' ? [[0, -R - 2], [R + 2, R], [-R - 2, R]] : [...Array(6).keys()].map(k => [Math.cos(k * Math.PI / 3) * (R + 1), Math.sin(k * Math.PI / 3) * (R + 1)]) };
      const w = Math.max(8, key.length * 5.2);
      list = [Object.assign(outline, { props: Object.assign({}, A().DEFAULTS[outline.kind], { stroke: c, fill: '#ffffff', width: 1.5 }) }),
        { kind: 'textbox', rect: [-w / 2, -6, w / 2 + 2, 6], text: key, props: Object.assign({}, A().DEFAULTS.textbox, { stroke: null, fill: null, width: 0, fontsize: 9, text_color: c }) }];
    } else list = it.markups || [];
    const src = list.map(p => Object.assign(A().create(p.kind, 0, { rect: p.rect ? p.rect.slice() : null, pts: p.pts ? p.pts.map(q => q.slice()) : null, strokes: p.strokes || null }), { text: p.text || '', props: Object.assign({}, p.props) }));
    if (!at) return src;
    const b = bboxOf(src), dx = at[0] - (b[0] + b[2]) / 2, dy = at[1] - (b[1] + b[3]) / 2;
    src.forEach(m => A().move(m, dx, dy));
    return src;
  };
  T.icon = function (it, px) {
    if (it.type === 'skill') return `<span class="tc-skill">${GP.icon(it.icon || 'ai', Math.round(px * 0.72))}</span>`;
    let list;
    try { list = it.type === 'style' ? sample(it) : T.markupsOf(it); } catch (e) { list = []; }
    const b = it.type === 'style' ? [0, 0, 28 * K, 28 * K] : (() => { const r = bboxOf(list); const pad = Math.max(r[2] - r[0], r[3] - r[1]) * 0.08 + 1; return [r[0] - pad, r[1] - pad, r[2] + pad, r[3] + pad]; })();
    let s = '';
    for (const m of list) { try { s += A().svg(m, PCTX); } catch (e) { } }
    return `<svg width="${px}" height="${px}" viewBox="${b[0]} ${b[1]} ${b[2] - b[0]} ${b[3] - b[1]}" preserveAspectRatio="xMidYMid meet">${s}</svg>`;
  };

  // ---------------------------------------------------------------- using a tool
  T.active = null;               // the style tool in hand: { item }
  let placing = null;            // a symbol or punch waiting to be clicked down
  T.use = function (app, id) {
    const f = T.find(id);
    if (!f) return;
    const it = f.item;
    if (it.type === 'skill') return GP.skills ? GP.skills.run(app, it.skill) : null;
    // a tool in Properties mode gives its look to the selected markups instead of drawing
    if (it.mode === 'props') return T.applyTo(app, it);
    T.stopPlacing(app);
    if (it.type === 'style') {
      const tool = it.kind === 'date' ? 'date' : it.kind;
      T._setting = true;
      try { app.setTool(tool); } finally { T._setting = false; }
      T.active = { item: it };
    } else {
      T._setting = true;
      try { app.setTool('select'); } finally { T._setting = false; }
      T.active = null;
      startPlacing(app, it);
    }
    T.refresh();
    if (GP.toolHint) GP.toolHint.update(app);
  };
  /** Give a tool's look, subject, label, layer and comment to the selected markups (Properties mode).
   *  Only the properties a markup has are changed, so one tool can restyle markups of other kinds. */
  T.applyTo = function (app, it) {
    const v = app.view();
    const sel = v ? v.selected().filter(m => !m.locked) : [];
    if (!sel.length) {
      app.status(tr('{t} is in Properties mode: select markups first, then click it to give them its look.').replace('{t}', it.name));
      if (GP.dialogs && GP.dialogs.toast) GP.dialogs.toast(tr('{t} gives its look to markups you have selected - nothing is selected').replace('{t}', it.name));
      return 0;
    }
    const doc = v.doc;
    doc.pushUndo(tr('Apply tool properties'));
    for (const m of sel) {
      const allowed = A().DEFAULTS[m.kind] || {};
      if (it.type === 'style') { for (const [k, val] of Object.entries(it.props || {})) if (k in allowed) m.props[k] = val; }
      else if (it.type === 'punch') { if ('stroke' in allowed) m.props.stroke = it.punch.color; }
      else if (it.type === 'symbol' && it.markups[0]) { const c = it.markups[0].props.stroke; if (c && 'stroke' in allowed) m.props.stroke = c; }
      if (it.name) m.subject = it.name;
      if (it.label) m.label = it.label;
      if (it.layer) { m.layer = it.layer; ensureLayer(doc, it.layer); }
      if (it.comment && !m.text) m.text = it.comment;
    }
    doc.updateMarkups(sel);
    app.status(tr('{t}: look given to {n} markups').replace('{t}', it.name).replace('{n}', sel.length));
    return sel.length;
  };
  /** A style tool's look and fields go on what is drawn with it. */
  T.onAdding = function (app, doc, m) {
    const a = T.active;
    if (a && app.tool !== 'select' && (a.item.kind === m.kind || (a.item.kind === 'date' && m.kind === 'date'))) {
      const it = a.item;
      Object.assign(m.props, it.props || {});
      if (it.name) m.subject = it.name;
      if (it.comment && !m.text && !['textbox', 'callout', 'date'].includes(m.kind)) m.text = it.comment;
      if (it.comment && !m.text && m.kind === 'textbox') m.text = it.comment;
      if (it.label) m.label = it.label;
      if (it.layer) { m.layer = it.layer; ensureLayer(doc, it.layer); }
    }
    // remember what was drawn with a tool
    if (app.tool && app.tool !== 'select' && app.tool !== 'hand' && A().DEFAULTS[m.kind] && !T._placing) {
      const list = recents(), sig = JSON.stringify([m.kind, m.props]);
      const keep = list.filter(x => JSON.stringify([x.kind, x.props]) !== sig);
      keep.unshift(style(m.kind, A().clone(m).props, (A().LABELS[m.kind] || m.kind)));
      S.set('chest_recent', keep.slice(0, 12));
      clearTimeout(T._rt); T._rt = setTimeout(() => T.refresh(), 300);
    }
  };
  function ensureLayer(doc, name) {
    if (doc.cad && doc.cad.layers && !doc.cad.layers.some(l => l.name === name)) doc.cad.layers.push({ name, color: null, width: null, on: true, lock: false });
  }
  /** Place an item's markups centred on point p of page i of a document (one undo step). */
  T.place = function (doc, i, p, it) {
    const list = T.markupsOf(it, p);
    const gid = list.length > 1 ? uid() : null;
    doc.pushUndo(tr('Add {n}').replace('{n}', it.name));
    for (const m of list) {
      m.page = i; m.id = uid(); m.author = GP.author();
      if (gid) m.groupId = gid;
      if (it.name) m.subject = it.name;
      if (it.layer) { m.layer = it.layer; ensureLayer(doc, it.layer); }
      if (it.label) m.label = it.label;
      (doc.markups[i] = doc.markups[i] || []).push(m);
    }
    if (it.comment && list[0]) list[0].text = list[0].text || it.comment;
    doc.updateMarkups(list);
    return list;
  };
  function startPlacing(app, it) {
    placing = { it };
    const hint = document.createElement('div');
    hint.className = 'bx-pickbar tc-placing';
    hint.innerHTML = `<span>${esc(tr('Click on the drawing to place: {n}. Esc when done.').replace('{n}', it.name))}</span><button type="button">${esc(tr('Done'))}</button>`;
    hint.querySelector('button').onclick = () => T.stopPlacing(app);
    document.body.appendChild(hint);
    placing.hint = hint;
    placing.down = e => {
      if (e.button !== 0) return;
      const v = app.allViews().find(x => x.el.contains(e.target));
      if (!v) return;
      const pg = e.target.closest('.page');
      if (!pg) return;
      const r = v.el.getBoundingClientRect();
      const at = v.pageAtClient(e.clientX - r.left, e.clientY - r.top);
      if (!at) return;
      e.preventDefault(); e.stopPropagation();
      T._placing = true;
      try { T.place(v.doc, at.page, at.pt, it); } finally { T._placing = false; }
    };
    placing.key = e => { if (e.key === 'Escape') { e.preventDefault(); T.stopPlacing(app); } };
    document.addEventListener('pointerdown', placing.down, true);
    document.addEventListener('keydown', placing.key, true);
    document.body.classList.add('tc-placing-on');
  }
  T.placing = () => !!placing;
  T.stopPlacing = function (app) {
    if (!placing) return;
    document.removeEventListener('pointerdown', placing.down, true);
    document.removeEventListener('keydown', placing.key, true);
    placing.hint.remove();
    document.body.classList.remove('tc-placing-on');
    placing = null;
    if (GP.toolHint) GP.toolHint.update(app);
    T.refresh();
  };
  T.placingNow = () => placing && placing.it;

  // ---------------------------------------------------------------- adding tools
  /** The selected markups as tools: each its own style tool, or all together as one symbol. */
  T.addSelected = async function (app, setId, asSymbol) {
    const v = app.view(), sel = v ? v.selected() : [];
    if (!sel.length) return D().alert(tr('Select one or more markups first.'));
    const sets = T.sets(), set = sets.find(s => s.id === setId) || sets[0];
    if (asSymbol || sel.length > 1 && asSymbol !== false) {
      const b = bboxOf(sel), cx = (b[0] + b[2]) / 2, cy = (b[1] + b[3]) / 2;
      const parts = sel.map(m => { const c = A().clone(m); A().move(c, -cx, -cy); return { kind: c.kind, rect: c.rect, pts: c.pts, strokes: c.strokes, text: c.text, props: c.props }; });
      const r = await D().form(tr('Add as a symbol'), [{ key: 'name', label: tr('Subject'), value: sel[0].subject || tr('Symbol') }], { noCustom: true });
      if (!r) return;
      set.items.push(Object.assign(symbol(r.name || tr('Symbol'), []), { markups: parts }));
    } else {
      for (const m of sel) set.items.push(style(m.kind, A().clone(m).props, m.subject || (A().LABELS[m.kind] || m.kind), { comment: m.kind === 'textbox' ? '' : (m.text || ''), label: m.label || '', layer: m.layer || '' }));
    }
    save(sets);
    D().toast(tr('Added to {s}').replace('{s}', set.title));
  };

  /** The Punchkey window: add numbered bubbles to a set, one after another. */
  T.punchkey = function (setId) {
    return new Promise(resolve => {
      const body = document.createElement('div');
      body.className = 'form tc-punch';
      body.innerHTML = `
        <div class="form-row"><label>${esc(tr('Subject'))}</label><input data-k="subject" value="${esc(tr('Punch'))}"></div>
        <div class="form-row"><label>${esc(tr('Punchkey'))}</label><input data-k="key" placeholder="1, A-01, P1..."></div>
        <div class="form-row"><label>${esc(tr('Comment'))}</label><input data-k="comment"></div>
        <div class="form-row"><label>${esc(tr('Shape'))}</label><select data-k="shape">${[['circle', tr('Circle')], ['square', tr('Square')], ['diamond', tr('Diamond')], ['triangle', tr('Triangle')], ['hexagon', tr('Hexagon')]].map(([v, l]) => `<option value="${v}">${esc(l)}</option>`).join('')}</select></div>
        <div class="form-row"><label>${esc(tr('Color'))}</label><input type="color" data-k="color" value="#e00000"></div>
        <div class="form-row"><label>${esc(tr('Layer'))}</label><input data-k="layer"></div>
        <div class="tc-punch-added hint"></div>`;
      let added = 0;
      const val = k => body.querySelector(`[data-k=${k}]`).value.trim();
      D().modal(tr('Punchkey'), body, [
        { label: tr('Add'), value: () => {
          if (!val('key')) { body.querySelector('[data-k=key]').focus(); return undefined; }
          const sets = T.sets(), set = sets.find(s => s.id === setId) || sets[0];
          const it = punch(val('key'), val('shape'), body.querySelector('[data-k=color]').value, val('subject') || tr('Punch'));
          it.comment = val('comment'); it.layer = val('layer');
          set.items.push(it); save(sets); added++;
          // ready for the next one: the key goes up by one when it ends in a number
          const k = body.querySelector('[data-k=key]');
          k.value = k.value.replace(/(\d+)(?!.*\d)/, d => String(+d + 1).padStart(d.length, '0'));
          body.querySelector('.tc-punch-added').textContent = tr('{n} added').replace('{n}', added);
          k.focus(); k.select();
          return undefined;
        }, keepOpen: true, primary: true },
        { label: tr('Done'), value: true },
      ], { cls: 'tc-punch-modal' }).then(() => resolve(added));
    });
  };

  // ---------------------------------------------------------------- editing a tool set
  const ICONS = ['chest', 'cloud', 'm_length', 'shapes', 'textbox', 'rect', 'clock', 'stamp', 'highlight', 'pen'];
  T.editSet = async function (app, setId) {
    const sets = T.sets(), set = sets.find(s => s.id === setId);
    if (!set) return;
    const work = JSON.parse(JSON.stringify(set));
    let cur = work.items.length ? 0 : -1;
    const body = document.createElement('div');
    body.className = 'tc-edit';
    const paint = () => {
      body.innerHTML = `
        <div class="form-row"><label>${esc(tr('Title'))}</label><input class="tc-title" value="${esc(work.title)}" ${work.recent ? 'disabled' : ''}></div>
        <div class="form-row"><label>${esc(tr('Icon'))}</label><div class="tc-icons">${work.iconImg ? `<span class="tc-ic on tc-icimg"><img src="${esc(work.iconImg)}" alt=""></span>` : ''}${ICONS.map(n => `<button type="button" class="tc-ic ${!work.iconImg && work.icon === n ? 'on' : ''}" data-icon="${n}" title="${esc(n)}">${GP.icon(n, 18)}</button>`).join('')}
          <button type="button" class="tc-icimport" title="${esc(tr('Use a picture of your own (PNG, JPG or SVG)'))}">${esc(tr('Import'))}</button><button type="button" class="tc-icdefault" title="${esc(tr('Back to the standard icon'))}">${esc(tr('Default'))}</button></div></div>
        <div class="form-row check"><input type="checkbox" class="tc-num" id="tc-num" ${work.numbered ? 'checked' : ''}><label for="tc-num">${esc(tr('Number the tools (Alt+1 ... Alt+9 picks them)'))}</label></div>
        <div class="tc-tools-h">${esc(tr('Tools'))}</div>
        <div class="tc-grid">
          <div class="mk-table tc-table"><table><thead><tr><th>${esc(tr('Subject'))}</th><th>${esc(tr('Comment'))}</th><th>${esc(tr('Label'))}</th><th>${esc(tr('Layer'))}</th></tr></thead><tbody>
            ${work.items.map((it, k) => `<tr data-k="${k}" class="${k === cur ? 'sel' : ''}"><td><input data-f="name" value="${esc(it.name || '')}"></td><td><input data-f="comment" value="${esc(it.comment || '')}"></td><td><input data-f="label" value="${esc(it.label || '')}"></td><td><input data-f="layer" value="${esc(it.layer || '')}"></td></tr>`).join('')}
          </tbody></table>${work.items.length ? '' : `<p class="hint">${esc(tr('No tools yet: add a Punchkey, or select markups on the drawing and add them.'))}</p>`}</div>
          <div class="tc-prev">${cur >= 0 && work.items[cur] ? T.icon(work.items[cur], 96) + `<div class="hint">${esc(({ style: tr('Style tool: draw as usual'), symbol: tr('Symbol: click to place'), punch: tr('Punchkey: click to place') })[work.items[cur].type] || '')}</div>` : ''}</div>
        </div>
        <div class="tc-edit-btns">
          <button type="button" class="tc-del" title="${esc(tr('Delete the chosen tool'))}">🗑</button>
          <button type="button" class="tc-up" title="${esc(tr('Move up'))}">▲</button><button type="button" class="tc-down" title="${esc(tr('Move down'))}">▼</button>
          <select class="tc-add"><option value="">${esc(tr('Add...'))}</option><option value="punch">${esc(tr('Punchkey...'))}</option><option value="sel">${esc(tr('The selected markups, each as a tool'))}</option><option value="sym">${esc(tr('The selected markups as one symbol'))}</option></select>
          <button type="button" class="tc-props">${esc(tr('Look...'))}</button>
        </div>`;
    };
    const readRows = () => {
      body.querySelectorAll('.tc-table tbody tr').forEach(r => { const it = work.items[+r.dataset.k]; r.querySelectorAll('[data-f]').forEach(i => { it[i.dataset.f] = i.value; }); });
      const t = body.querySelector('.tc-title'); if (t && !work.recent) work.title = t.value.trim() || work.title;
      work.numbered = body.querySelector('.tc-num').checked;
    };
    paint();
    body.addEventListener('click', async e => {
      const row = e.target.closest('.tc-table tbody tr');
      if (row) { readRows(); cur = +row.dataset.k; body.querySelectorAll('.tc-table tbody tr').forEach(r => r.classList.toggle('sel', r === row)); body.querySelector('.tc-prev').innerHTML = T.icon(work.items[cur], 96); return; }
      const ic = e.target.closest('[data-icon]');
      if (ic) { readRows(); work.icon = ic.dataset.icon; delete work.iconImg; return paint(); }
      if (e.target.closest('.tc-icdefault')) { readRows(); work.icon = 'chest'; delete work.iconImg; return paint(); }
      if (e.target.closest('.tc-icimport')) {
        readRows();
        const files = await GP.pickFiles('image/png,image/jpeg,image/svg+xml,image/gif,image/webp');
        if (!files || !files.length) return;
        // kept small: drawn into a 48 px square
        const url = await new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.onerror = rej; fr.readAsDataURL(files[0]); });
        const img = await new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => rej(new Error(tr('That picture could not be read.'))); im.src = url; }).catch(err => { D().alert(err.message); return null; });
        if (!img) return;
        const c = document.createElement('canvas'); c.width = c.height = 48;
        const k = Math.min(48 / img.width, 48 / img.height), w = img.width * k, h = img.height * k;
        c.getContext('2d').drawImage(img, (48 - w) / 2, (48 - h) / 2, w, h);
        work.iconImg = c.toDataURL('image/png');
        return paint();
      }
      if (e.target.closest('.tc-del') && cur >= 0) { readRows(); work.items.splice(cur, 1); cur = Math.min(cur, work.items.length - 1); return paint(); }
      if (e.target.closest('.tc-up') && cur > 0) { readRows(); [work.items[cur - 1], work.items[cur]] = [work.items[cur], work.items[cur - 1]]; cur--; return paint(); }
      if (e.target.closest('.tc-down') && cur >= 0 && cur < work.items.length - 1) { readRows(); [work.items[cur + 1], work.items[cur]] = [work.items[cur], work.items[cur + 1]]; cur++; return paint(); }
      if (e.target.closest('.tc-props') && cur >= 0) { readRows(); await editLook(work.items[cur]); return paint(); }
    });
    body.addEventListener('change', async e => {
      if (!e.target.classList.contains('tc-add') || !e.target.value) return;
      const what = e.target.value; e.target.value = '';
      readRows();
      // these add to the stored set: keep what was typed, then read it back
      const all2 = T.sets(); const i2 = all2.findIndex(s => s.id === setId); all2[i2] = JSON.parse(JSON.stringify(work)); S.set('chest_sets', all2);
      if (what === 'punch') await T.punchkey(setId);
      else await T.addSelected(app, setId, what === 'sym');
      const fresh = T.sets().find(s => s.id === setId);
      work.items = JSON.parse(JSON.stringify(fresh.items));
      cur = work.items.length - 1;
      paint();
    });
    const ok = await D().modal(tr('Edit Tool Set'), body, [{ label: tr('Cancel'), value: null }, { label: tr('OK'), value: true, primary: true }], { wide: true, cls: 'tc-edit-modal' });
    if (!ok) return T.refresh();
    readRows();
    const all3 = T.sets(); const i3 = all3.findIndex(s => s.id === setId);
    if (i3 >= 0) { all3[i3] = work; save(all3); }
  };
  /** The look of one tool (its markup properties), or a symbol's / punch's colour. */
  async function editLook(it) {
    if (it.type === 'punch') {
      const r = await D().form(tr('Punchkey'), [
        { key: 'key', label: tr('Punchkey'), value: it.punch.key },
        { key: 'shape', label: tr('Shape'), type: 'select', value: it.punch.shape, options: [['circle', tr('Circle')], ['square', tr('Square')], ['diamond', tr('Diamond')], ['triangle', tr('Triangle')], ['hexagon', tr('Hexagon')]] },
        { key: 'color', label: tr('Color'), type: 'color', value: it.punch.color }], { noCustom: true });
      if (r) { Object.assign(it.punch, r); it.label = r.key; }
      return;
    }
    if (it.type === 'symbol') {
      const r = await D().form(tr('Symbol colour'), [{ key: 'c', label: tr('Recolour every part'), type: 'color', value: (it.markups[0] && it.markups[0].props.stroke) || '#d00000' }], { noCustom: true });
      if (r) it.markups.forEach(m => { if (m.props.stroke) m.props.stroke = r.c; if (m.props.text_color) m.props.text_color = r.c; if (m.props.fill && m.props.fill !== '#ffffff') m.props.fill = r.c; });
      return;
    }
    const d = A().DEFAULTS[it.kind] || {}, p = Object.assign({}, d, it.props || {});
    const fields = [];
    for (const k of Object.keys(d)) {
      const v = p[k];
      if (/stroke|fill|color/.test(k) && (v === null || typeof v === 'string' && /^#/.test(v) || d[k] === null)) {
        fields.push({ key: 'c_' + k, label: tr(k === 'stroke' ? 'Line colour' : k === 'fill' ? 'Fill colour' : 'Text colour'), type: 'color', value: v || '#ffffff' }, { key: 'n_' + k, label: tr('None'), type: 'checkbox', value: v == null });
      } else if (typeof d[k] === 'number') fields.push({ key: 'v_' + k, label: tr(({ width: 'Line width', opacity: 'Opacity', fontsize: 'Font size', size: 'Size', depth: 'Depth' })[k] || k), type: 'number', step: k === 'opacity' ? 0.05 : 0.5, value: v });
      else if (typeof d[k] === 'boolean') fields.push({ key: 'b_' + k, label: tr(({ cloud: 'Cloudy border' })[k] || k), type: 'checkbox', value: !!v });
    }
    const r = await D().form(tr('Look: {n}').replace('{n}', it.name), fields, { noCustom: true });
    if (!r) return;
    for (const k of Object.keys(d)) {
      if ('c_' + k in r) p[k] = r['n_' + k] ? null : r['c_' + k];
      else if ('v_' + k in r && r['v_' + k] != null) p[k] = r['v_' + k];
      else if ('b_' + k in r) p[k] = r['b_' + k];
    }
    it.props = p;
  }

  // ---------------------------------------------------------------- import and export
  T.exportSet = function (setId) {
    const set = T.sets().find(s => s.id === setId);
    if (!set) return;
    GP.download(JSON.stringify({ guavaToolSet: 1, set }, null, 1), set.title.replace(/[\\/:*?"<>|]+/g, '-') + '.guavatools.json', 'application/json');
  };
  /** Read a tool set file: Guava's own, or a Bluebeam Revu .btx (best effort: each markup's kind,
   *  colours, line width, opacity, subject and comment). */
  T.parseSet = async function (name, bytes) {
    const text = new TextDecoder().decode(bytes);
    if (/^\s*\{/.test(text)) {
      const j = JSON.parse(text);
      if (!j.guavaToolSet || !j.set) throw new Error(tr('That is not a tool set file.'));
      const set = j.set; set.id = uid(); set.items.forEach(it => { it.id = uid(); });
      return set;
    }
    if (!/<BluebeamRevuToolSet|<ToolChestItem/i.test(text)) throw new Error(tr('That is not a tool set file.'));
    const xml = new DOMParser().parseFromString(text, 'application/xml');
    const title = (xml.querySelector('Title') || {}).textContent || GP.basename(name);
    const items = [];
    for (const node of xml.querySelectorAll('ToolChestItem')) {
      const raw = (node.querySelector('Raw') || {}).textContent || '';
      let dict = '';
      try { dict = await inflate(raw.trim()); } catch (e) { dict = ''; }
      const it = fromAnnot(dict, (node.querySelector('Name') || {}).textContent || '');
      if (it) items.push(it);
    }
    if (!items.length) throw new Error(tr('No markups could be read from that tool set.'));
    return { id: uid(), title, icon: 'chest', items };
  };
  async function inflate(s) {
    let bytes;
    if (/^[0-9a-f\s]+$/i.test(s)) { const h = s.replace(/\s+/g, ''); bytes = new Uint8Array(h.length / 2); for (let k = 0; k < bytes.length; k++) bytes[k] = parseInt(h.substr(k * 2, 2), 16); }
    else bytes = Uint8Array.from(atob(s), c => c.charCodeAt(0));
    if (bytes[0] === 0x3c) return new TextDecoder('latin1').decode(bytes);         // not compressed
    const ds = new DecompressionStream('deflate');
    const out = await new Response(new Blob([bytes]).stream().pipeThrough(ds)).arrayBuffer();
    return new TextDecoder('latin1').decode(out);
  }
  const pdfStr = s => {
    if (!s) return '';
    if (s[0] === '<') { const h = s.slice(1, -1).replace(/\s+/g, ''); let o = ''; const b = []; for (let k = 0; k < h.length; k += 2) b.push(parseInt(h.substr(k, 2), 16)); if (b[0] === 0xfe && b[1] === 0xff) { for (let k = 2; k + 1 < b.length; k += 2) o += String.fromCharCode(b[k] << 8 | b[k + 1]); return o; } return String.fromCharCode(...b); }
    return s.slice(1, -1).replace(/\\([nrt()\\])/g, (m, c) => ({ n: '\n', r: '\r', t: '\t' })[c] || c);
  };
  const hexCol = a => a && a.length >= 3 ? '#' + a.slice(0, 3).map(x => Math.round(Math.max(0, Math.min(1, x)) * 255).toString(16).padStart(2, '0')).join('') : null;
  function fromAnnot(d, name) {
    if (!d) return null;
    const get = re => { const m = d.match(re); return m ? m[1] : null; };
    const sub = get(/\/Subtype\s*\/(\w+)/), it = get(/\/IT\s*\/(\w+)/) || '';
    const nums = s => s ? s.trim().split(/\s+/).map(Number) : null;
    const C = hexCol(nums(get(/\/C\s*\[([^\]]*)\]/))), IC = hexCol(nums(get(/\/IC\s*\[([^\]]*)\]/)));
    const W = +(get(/\/BS\s*<<[^>]*\/W\s+([\d.]+)/) || get(/\/Border\s*\[\s*[\d.]+\s+[\d.]+\s+([\d.]+)/) || 1);
    const CA = +(get(/\/CA\s+([\d.]+)/) || 1);
    const subj = pdfStr(get(/\/Subj\s*(\((?:\\.|[^\\)])*\)|<[0-9A-Fa-f\s]*>)/));
    const contents = pdfStr(get(/\/Contents\s*(\((?:\\.|[^\\)])*\)|<[0-9A-Fa-f\s]*>)/));
    const fs = +(get(/\/DA\s*\([^)]*?([\d.]+)\s+Tf/) || 11);
    const cloud = /\/BE\s*<<[^>]*\/S\s*\/C/.test(d) || /Cloud/i.test(it);
    let kind = ({ Square: 'rect', Circle: 'ellipse', Line: 'line', PolyLine: 'polyline', Polygon: 'polygon', FreeText: 'textbox', Ink: 'ink', Highlight: 'highlight', Underline: 'underline', StrikeOut: 'strikeout', Squiggly: 'squiggly', Text: 'note', Stamp: 'stamp' })[sub];
    if (!kind) return null;
    if (kind === 'line' && /Arrow/i.test(it)) kind = 'arrow';
    if (kind === 'line' && /Dimension/i.test(it)) kind = 'm_length';
    if (kind === 'polyline' && /Dimension/i.test(it)) kind = 'm_poly';
    if (kind === 'polygon' && /Dimension/i.test(it)) kind = 'm_area';
    if (kind === 'polygon' && /Cloud/i.test(it)) kind = 'cloud';
    if (kind === 'rect' && cloud) kind = 'cloud';
    if (kind === 'textbox' && /Callout/i.test(it)) kind = 'callout';
    const p = Object.assign({}, A().DEFAULTS[kind] || {});
    if ('stroke' in p && C) p.stroke = C;
    if ('fill' in p) p.fill = IC || null;
    if ('width' in p) p.width = W;
    if ('opacity' in p) p.opacity = CA;
    if ('fontsize' in p) p.fontsize = fs;
    if ('cloud' in p) p.cloud = cloud || p.cloud;
    if (kind === 'textbox' || kind === 'callout') { const tc = hexCol(nums(get(/\/DA\s*\(([\d.\s]+)rg/))); if (tc) p.text_color = tc; }
    return style(kind, p, subj || name || (A().LABELS[kind] || kind), { comment: contents });
  }
  T.importSet = async function () {
    const files = await GP.pickFiles('.btx,.json,.guavatools,application/json,text/xml');
    if (!files || !files.length) return;
    const sets = T.sets();
    for (const f of files) {
      try { sets.push(await T.parseSet(f.name, await GP.readFile(f))); }
      catch (e) { D().alert(f.name + ': ' + (e.message || e), tr('Import tool set')); }
    }
    save(sets);
  };

  // ---------------------------------------------------------------- the panel
  let panel = null, theApp = null;
  // (the side panel is shared: only draw the chest while its tab is the one showing)
  T.refresh = function () { if (panel && panel.isConnected && theApp && (!theApp.rightTab || (theApp.rightTab === 'chest' && !theApp.right.hidden) || !theApp.right.contains(panel))) T.render(theApp, panel); };
  T.render = function (app, el) {
    panel = el; theApp = app;
    const u = ui(), sets = T.sets(), q = (u.q || '').trim().toLowerCase(), px = u.size;
    const match = it => !q || [it.name, it.comment, it.label, it.layer, A().LABELS[it.kind] || it.kind].some(x => String(x || '').toLowerCase().includes(q));
    const active = T.active && T.active.item.id, place = placing && placing.it.id;
    const rows = sets.map(s => {
      const items = (s.recent ? recents() : s.items).filter(match);
      if (q && !items.length) return '';
      const open = q || !u.closed[s.id];
      return `<div class="tc-set" data-set="${esc(s.id)}">
        <div class="tc-head"><button type="button" class="tc-fold" title="${esc(open ? tr('Fold') : tr('Unfold'))}">${open ? '▾' : '▸'}</button><span class="tc-sicon">${s.iconImg ? `<img src="${esc(s.iconImg)}" alt="">` : GP.icon(s.icon || 'chest', 14)}</span><span class="tc-title2">${esc(s.title)}</span><button type="button" class="tc-gear" title="${esc(tr('Tool set settings'))}">⚙</button></div>
        ${open ? `<div class="tc-items" style="--tc:${px}px">${items.map((it, k) => `<button type="button" class="tc-it ${it.id === active || it.id === place ? 'on' : ''}" data-it="${esc(it.id)}" title="${esc([it.name, it.comment, it.label && tr('Label: {l}').replace('{l}', it.label), it.layer && tr('Layer: {l}').replace('{l}', it.layer), it.mode === 'props' ? tr('Properties mode: select markups first, then click this to give them its look') : (it.type === 'style' && GP.toolHint ? GP.toolHint.how(it.kind) : (it.type === 'symbol' || it.type === 'punch' ? tr('Click where it should go') : '')), s.numbered && k < 9 ? 'Alt+' + (k + 1) : ''].filter(Boolean).join('\n'))}">${T.icon(it, px - 6)}${s.numbered && k < 9 ? `<span class="tc-n">${k + 1}</span>` : ''}${it.mode === 'props' ? `<span class="tc-pm" title="${esc(tr('Properties mode'))}">P</span>` : ''}</button>`).join('') || `<span class="hint tc-empty">${esc(s.recent ? tr('Markups you draw show up here.') : tr('Empty'))}</span>`}</div>` : ''}
      </div>`;
    }).join('');
    el.innerHTML = `<div class="tc">
      <div class="tc-top"><button type="button" class="tc-menu" title="${esc(tr('Tool Chest'))}">${esc(tr('Tool Chest'))} ▾</button><input type="search" class="tc-q" placeholder="${esc(tr('Search'))}" value="${esc(u.q || '')}"></div>
      <div class="tc-sets">${rows || `<p class="hint">${esc(tr('Nothing matches.'))}</p>`}</div>
      <div class="tc-foot"><span>△</span><input type="range" class="tc-size" min="24" max="64" step="2" value="${px}" title="${esc(tr('Button size'))}"><span class="tc-big">△</span></div></div>`;
    const qi = el.querySelector('.tc-q');
    qi.oninput = () => { setUi({ q: qi.value }); const pos = qi.selectionStart; T.render(app, el); const n = el.querySelector('.tc-q'); n.focus(); try { n.setSelectionRange(pos, pos); } catch (e) { } };
    el.querySelector('.tc-size').oninput = e => { setUi({ size: +e.target.value }); el.querySelectorAll('.tc-items').forEach(x => x.style.setProperty('--tc', e.target.value + 'px')); };
    el.querySelector('.tc-size').onchange = () => T.render(app, el);
    el.onclick = async e => {
      const it = e.target.closest('[data-it]');
      if (it) return T.use(app, it.dataset.it);
      const setEl = e.target.closest('[data-set]');
      if (e.target.closest('.tc-fold') || (e.target.closest('.tc-title2'))) { const c = ui().closed; c[setEl.dataset.set] = !c[setEl.dataset.set]; setUi({ closed: c }); return T.render(app, el); }
      if (e.target.closest('.tc-gear')) { const r = e.target.getBoundingClientRect(); return setMenu(app, setEl.dataset.set, r.left, r.bottom); }
      if (e.target.closest('.tc-menu')) { const r = e.target.getBoundingClientRect(); return chestMenu(app, r.left, r.bottom); }
    };
    el.oncontextmenu = e => {
      const it = e.target.closest('[data-it]');
      if (!it) return;
      e.preventDefault();
      itemMenu(app, it.dataset.it, e.clientX, e.clientY);
    };
  };
  function setMenu(app, setId, x, y) {
    const sets = T.sets(), k = sets.findIndex(s => s.id === setId), set = sets[k];
    const items = [];
    if (set.skills) items.push({ label: tr('All skills...'), fn: () => GP.skills.manage(app) }, { label: tr('New skill...'), fn: () => GP.skills.editor(app) });
    else if (set.recent) items.push({ label: tr('Clear recents'), fn: () => { S.set('chest_recent', []); T.refresh(); } });
    else {
      items.push({ label: tr('Edit tool set...'), fn: () => T.editSet(app, setId) },
        { label: tr('Add a Punchkey...'), fn: () => T.punchkey(setId) },
        { label: tr('Add the selected markups'), fn: () => T.addSelected(app, setId, false) },
        { label: tr('Add the selected markups as one symbol'), fn: () => T.addSelected(app, setId, true) },
        '-', { label: tr('Export tool set...'), fn: () => T.exportSet(setId) });
    }
    items.push('-', { label: tr('Move up'), disabled: k <= 0, fn: () => { [sets[k - 1], sets[k]] = [sets[k], sets[k - 1]]; save(sets); } },
      { label: tr('Move down'), disabled: k >= sets.length - 1, fn: () => { [sets[k + 1], sets[k]] = [sets[k], sets[k + 1]]; save(sets); } });
    if (!set.recent) items.push({ label: tr('Delete tool set'), fn: async () => { if (await D().confirm(tr('Delete the tool set "{t}" and its tools?').replace('{t}', set.title))) { sets.splice(k, 1); save(sets); } } });
    D().menu(x, y, items);
  }
  function chestMenu(app, x, y) {
    D().menu(x, y, [
      { label: tr('New tool set...'), fn: async () => { const r = await D().form(tr('New tool set'), [{ key: 't', label: tr('Title'), value: tr('My set') }], { noCustom: true }); if (!r || !r.t) return; const sets = T.sets(); sets.push({ id: uid(), title: r.t, icon: 'chest', items: [] }); save(sets); } },
      { label: tr('Import tool set (Guava or Bluebeam .btx)...'), fn: () => T.importSet() },
      { label: tr('Fold all'), fn: () => { const c = {}; T.sets().forEach(s => { c[s.id] = true; }); setUi({ closed: c }); T.refresh(); } },
      { label: tr('Unfold all'), fn: () => { setUi({ closed: {} }); T.refresh(); } },
      '-', { label: tr('Put back the standard tool sets'), fn: async () => { if (await D().confirm(tr('Replace all tool sets with the standard ones? Your own sets and tools are removed.'))) T.reset(); } },
    ]);
  }
  function itemMenu(app, id, x, y) {
    const f = T.find(id);
    if (!f) return;
    const sets = T.sets(), set = sets.find(s => s.id === f.set.id), it = set ? set.items.find(i => i.id === id) : f.item;
    if (it.type === 'skill') {
      return D().menu(x, y, [
        { label: tr('Run it now'), fn: () => T.use(app, id) },
        { label: tr('Change it...'), fn: async () => { const sk = GP.skills.find(it.skill); if (sk) await GP.skills.editor(app, sk); } },
        '-',
        { label: tr('All skills...'), fn: () => GP.skills.manage(app) },
        { label: tr('Take it out of the Tool Chest'), fn: () => { const sk = GP.skills.find(it.skill); if (sk) { sk.chest = false; GP.skills.save(sk); } } },
      ]);
    }
    const items = [{ label: tr('Use'), fn: () => T.use(app, id) }];
    if (set) {
      items.push({ label: tr('Properties...'), fn: async () => {
        const r = await D().form(tr('Tool: {n}').replace('{n}', it.name), [{ key: 'name', label: tr('Subject'), value: it.name }, { key: 'comment', label: tr('Comment'), value: it.comment || '' }, { key: 'label', label: tr('Label'), value: it.label || '' }, { key: 'layer', label: tr('Layer'), value: it.layer || '' }], { noCustom: true });
        if (r) { Object.assign(it, r); save(sets); }
      } }, { label: tr('Look...'), fn: async () => { await editLook(it); save(sets); } },
      { label: tr('Apply to the selected markups'), fn: () => T.applyTo(app, it) },
      { label: (it.mode === 'props' ? '✓ ' : '') + tr('Properties mode (a click gives its look to the selection)'), fn: () => { it.mode = it.mode === 'props' ? '' : 'props'; save(sets); } },
      { label: (it.mode !== 'props' ? '✓ ' : '') + tr('Drawing mode (a click picks the tool to draw)'), fn: () => { it.mode = ''; save(sets); } },
      { label: tr('Duplicate'), fn: () => { const c = JSON.parse(JSON.stringify(it)); c.id = uid(); set.items.splice(set.items.indexOf(it) + 1, 0, c); save(sets); } },
      { label: tr('Delete'), fn: () => { set.items.splice(set.items.indexOf(it), 1); save(sets); } });
    }
    const others = sets.filter(s => !s.recent && (!set || s.id !== set.id));
    if (others.length) items.push('-', ...others.slice(0, 12).map(s => ({ label: tr('Copy to {s}').replace('{s}', s.title), fn: () => { const c = JSON.parse(JSON.stringify(it)); c.id = uid(); s.items.push(c); save(sets); } })));
    D().menu(x, y, items);
  }

  /** Alt+1 ... Alt+9: the tools of the numbered set (My Tools). */
  T.numberKey = function (app, n) {
    const set = T.sets().find(s => s.numbered);
    const it = set && set.items[n - 1];
    if (it) { T.use(app, it.id); return true; }
    return false;
  };
})();
