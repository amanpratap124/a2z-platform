/* Properties, version 2: a panel shaped by what is selected.
 *
 * - A header names the object with its icon, page and layer.
 * - Measurements lead with their value; shapes with how they look; text with its type; stamps,
 *   hatches, block inserts and signatures get their own sections.
 * - Sections fold, and stay folded the way you left them.
 * - With nothing selected it shows the defaults of the tool in hand; while a CAD command runs, a
 *   command card shows what it is asking for, its options as buttons, and a box to type into.
 * Inputs keep the class names the rest of the app (and the tests) look for: .form.props,
 * .form-row, input.geo, .swatches. */
(function () {
  'use strict';
  const GP = window.GP, tr = GP.tr, P = GP.panels;
  const A = () => GP.annotations;
  const T_BASIC = () => (GP.takeoff ? GP.takeoff.BASIC() : [['check', tr('Circle with a tick')]]);
  const SWATCHES = ['#d00000', '#ff7f00', '#ffdc00', '#00a000', '#0050ff', '#7f00ff', '#000000', '#808080', '#ffffff'];

  // what kind of object it is, for the layout
  const FAMILY = k =>
    /^m_/.test(k) ? 'measure'
      : ['highlight', 'underline', 'strikeout', 'squiggly'].includes(k) ? 'textmark'
        : ['note', 'comment'].includes(k) ? 'note'
          : ['textbox', 'callout', 'date'].includes(k) ? 'text'
            : ['rect', 'ellipse', 'cloud', 'circle', 'polygon', 'mask'].includes(k) ? 'shape'
              : ['line', 'arrow', 'polyline', 'arc', 'curve', 'ink'].includes(k) ? 'line'
                : ['stamp'].includes(k) ? 'stamp'
                  : ['image', 'attach'].includes(k) ? 'object'
                    : ['redact', 'placeholder'].includes(k) ? 'protect' : k === 'legend' ? 'legend' : k === 'table' ? 'table' : 'other';
  const KIND_ICON = { note: 'note', comment: 'comment', textbox: 'textbox', callout: 'callout', date: 'date', mask: 'mask', ink: 'ink', redact: 'redact', placeholder: 'placeholder', attach: 'attach', image: 'image', stamp: 'stamp', m_poly: 'm_poly', m_room: 'm_room' };
  const iconOf = (m, kind) => {
    if (m && m.props && m.props.blk) return 'cm_block';
    if (m && m.props && m.props.hatch) return 'c_hatch';
    if (m && m.props && m.props.sig) return 'signature';
    return KIND_ICON[kind] || (GP.ICONS[kind] ? kind : 'props');
  };
  const closed = () => new Set(GP.settings.get('pv_closed', []));
  const setClosed = (k, c) => { const s = closed(); if (c) s.add(k); else s.delete(k); GP.settings.set('pv_closed', [...s]); };
  // sections that start folded (Details) remember being opened instead
  const opened = () => new Set(GP.settings.get('pv_opened', []));
  const setOpened = (k, o) => { const s = opened(); if (o) s.add(k); else s.delete(k); GP.settings.set('pv_opened', [...s]); };

  P.properties = function (app, el) {
    // re-entered while the old panel is being taken down (a field's change fires on blur): once is enough
    if (el._pvBusy) return;
    el._pvBusy = true;
    try { return render(app, el); } finally { el._pvBusy = false; }
  };
  function render(app, el) {
    const v = app.view();
    const f = el.contains(document.activeElement) ? document.activeElement : null;
    if (f && f.blur) { el._pvBusy = true; f.blur(); }
    el.innerHTML = '';
    const wrap = document.createElement('div'); wrap.className = 'pv';
    el.appendChild(wrap);
    const cad = app.cad;
    if (cad && cad.busy()) wrap.appendChild(P.commandCard(app));
    const sel = v ? v.selected() : [];
    const kind = sel.length ? sel[0].kind : app.tool;
    const forTool = !sel.length;
    const props = sel.length ? sel[0].props : A().style(kind);
    const keys = Object.keys(A().DEFAULTS[kind] || {});
    const label = k => A().LABELS[k] || app.toolLabel(k) || k;

    // ---- nothing to show: a short guide
    if (!keys.length && !sel.length) {
      if (cad && cad.busy()) return;
      wrap.insertAdjacentHTML('beforeend', `<div class="pv-empty"><b>${GP.esc(tr('Nothing selected'))}</b>${GP.esc(tr('Select a markup, or pick a tool, to see and change its properties here.'))}
        <div class="pv-tips"><div><kbd>Ctrl+A</kbd><span>${GP.esc(tr('Select everything on the page'))}</span></div><div><kbd>L</kbd><span>${GP.esc(tr('Type a command, like L for a line, with the mouse anywhere'))}</span></div><div><kbd>Ctrl+K</kbd><span>${GP.esc(tr('Find any command by name'))}</span></div></div></div>`);
      return;
    }

    // ---- header
    const m0 = sel[0], fam = FAMILY(kind), doc = v && v.doc;
    const head = document.createElement('div'); head.className = 'pv-head props-head';
    const kinds = [...new Set(sel.map(m => m.kind))];
    let title, sub, chip = '';
    if (forTool) { title = label(kind); sub = tr('Default style for new markups'); chip = tr('Tool'); }
    else if (sel.length > 1) { title = `${sel.length} ${tr('markups')}`; sub = kinds.map(label).slice(0, 4).join(', ') + (kinds.length > 4 ? '…' : ''); }
    else {
      title = m0.props.blk ? tr('Block: {name}').replace('{name}', m0.props.blk.name) : m0.props.hatch ? tr('Hatch') : label(kind);
      sub = tr('Page {n}').replace('{n}', m0.page + 1) + (m0.author ? ' · ' + m0.author : '');
      chip = m0.locked ? tr('Locked') : (doc && doc.cad && doc.cad.layers && doc.cad.layers.length > 1) ? tr('Layer {name}').replace('{name}', m0.layer || '0') : '';
    }
    head.innerHTML = `<span class="pv-ic">${GP.icon(sel.length > 1 && kinds.length > 1 ? 'select' : iconOf(m0, kind), 20)}</span><span><b>${GP.esc(title)}</b><small>${GP.esc(sub)}</small></span>${chip ? `<span class="pv-chip">${GP.esc(chip)}</span>` : ''}`;
    wrap.appendChild(head);

    // a markup whose point is its words: the way to change them is in front of you, not a
    // double-click you have to know about
    if (sel.length === 1 && !m0.locked && ['textbox', 'callout', 'note', 'comment', 'date'].includes(kind)) {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'props-edit-text';
      b.innerHTML = GP.icon('edittext', 14) + ' ' + GP.esc(String(m0.text || '').trim() ? tr('Edit the text') : tr('Add text'));
      b.title = tr('Change the words in this markup (Enter, or double-click it)');
      b.onclick = () => { const vv = app.view(); if (vv) vv.tools.editText(m0); };
      wrap.appendChild(b);
    }

    const form = document.createElement('div'); form.className = 'form props pv-form';
    wrap.appendChild(form);

    // ---- the value of a measurement, large
    if (sel.length === 1 && A().isMeasure(kind) && kind !== 'm_count') {
      const sc = doc.scaleFor(m0), txt = GP.measure.measureText(kind, m0.pts, sc, m0.props.group, m0.props).split('\n');
      const hero = document.createElement('div'); hero.className = 'pv-hero measure-val';
      hero.innerHTML = `<div class="pv-k">${GP.esc(label(kind))}</div><div class="pv-v">${GP.esc(txt[0])}</div><div class="pv-sub">${txt.slice(1).map(t => `<span>${GP.esc(t)}</span>`).join('')}<span>${GP.esc(GP.measure.describe(sc))}</span></div>`;
      form.appendChild(hero);
    } else if (sel.length === 1 && kind === 'm_count') {
      const n = doc.allMarkups().filter(x => x.kind === 'm_count' && x.props.group === m0.props.group).reduce((s, x) => s + (x.pts ? x.pts.length : 1), 0);
      const hero = document.createElement('div'); hero.className = 'pv-hero';
      hero.innerHTML = `<div class="pv-k">${GP.esc(m0.props.group || tr('Count'))}</div><div class="pv-v">${n}</div><div class="pv-sub"><span>${GP.esc(tr('in this document'))}</span></div>`;
      form.appendChild(hero);
    }

    // ---- section builder
    const section = (key, title, open = true) => {
      const d = document.createElement('details'); d.className = 'pv-sec'; d.dataset.sec = key;
      d.open = open ? !closed().has(key) : opened().has(key);
      d.innerHTML = `<summary>${GP.esc(title)}</summary>`;
      d.addEventListener('toggle', () => { if (open) setClosed(key, !d.open); else setOpened(key, d.open); });
      const body = document.createElement('div'); body.className = 'pv-body';
      d.appendChild(body); form.appendChild(d);
      return body;
    };
    const apply = (key, val) => {
      if (forTool) { const st = A().style(kind); st[key] = val; A().saveStyle(kind, st); return; }
      v.doc.pushUndo(tr('Change properties'));
      for (const m of sel) {
        if (m.locked) continue;
        m.props[key] = val;
        if (key === 'label' && m.kind === 'stamp') app.restamp(m);
        // a larger size or a different face needs more room: the box grows rather than hiding words
        if (['fontsize', 'font'].includes(key) && m.text) A().fitBox(m);
        m.modified = new Date().toISOString();
      }
      v.doc.updateMarkups(sel);
    };
    let body = null;
    const row = (lbl, input, full) => {
      const r = document.createElement('div'); r.className = 'form-row pv-f';
      const l = document.createElement('label'); l.textContent = lbl;
      r.append(l, input); body.appendChild(r);
      if (full) r.classList.add('full');
      return input;
    };
    const color = (key, lbl, allowNone) => {
      const box = document.createElement('div'); box.className = 'pv-row color-pick';
      const inp = document.createElement('input'); inp.type = 'color'; inp.value = props[key] || '#ffffff'; inp.dataset.k = key; inp.title = tr('More colors');
      const pal = document.createElement('div'); pal.className = 'pv-swatches swatches';
      const mark = c => { pal.querySelectorAll('span').forEach(s => s.classList.toggle('on', s.dataset.c === (c || '').toLowerCase())); if (nn) nn.classList.toggle('on', !c); inp.classList.toggle('on', !!c && !SWATCHES.includes((c || '').toLowerCase())); };
      let nn = null;
      SWATCHES.forEach(c => { const s = document.createElement('span'); s.dataset.c = c; s.style.background = c; s.title = c; s.onclick = () => { inp.value = c; mark(c); apply(key, c); }; pal.appendChild(s); });
      inp.oninput = GP.debounce(() => { mark(inp.value); apply(key, inp.value); }, 120);
      box.append(pal, inp);
      if (allowNone) {
        // "no color" is the first swatch: a white disc struck through
        nn = document.createElement('button'); nn.type = 'button'; nn.className = 'pv-nocolor'; nn.title = tr('None'); nn.setAttribute('aria-label', tr('None'));
        nn.onclick = () => { mark(null); apply(key, null); };
        pal.insertBefore(nn, pal.firstChild);
      }
      mark(props[key]);
      row(lbl, box); box.parentNode.classList.add('stack');
    };
    const num = (key, lbl, min, max, step, unit) => {
      const i = document.createElement('input'); i.type = 'number'; i.min = min; i.max = max; i.step = step; i.value = props[key]; i.dataset.k = key;
      i.onchange = () => apply(key, parseFloat(i.value));
      if (!unit) return row(lbl, i);
      const b = document.createElement('div'); b.className = 'pv-row'; b.append(i, Object.assign(document.createElement('span'), { className: 'pv-note', textContent: unit, style: 'grid-column:auto;white-space:nowrap' }));
      row(lbl, b); return i;
    };
    const seg = (key, lbl, opts) => {
      const s = document.createElement('div'); s.className = 'pv-seg'; s.dataset.k = key;
      opts.forEach(([val, l]) => { const b = document.createElement('button'); b.textContent = l; b.classList.toggle('on', String(props[key]) === String(val)); b.onclick = () => { s.querySelectorAll('button').forEach(x => x.classList.remove('on')); b.classList.add('on'); apply(key, val); }; s.appendChild(b); });
      row(lbl, s);
    };
    const pick = (key, lbl, opts) => { const s = document.createElement('select'); s.dataset.k = key; opts.forEach(([val, l]) => { const o = document.createElement('option'); o.value = val; o.textContent = l; if (String(props[key]) === String(val)) o.selected = true; s.appendChild(o); }); s.onchange = () => apply(key, s.value === 'true' ? true : s.value === 'false' ? false : s.value); row(lbl, s); };
    const chk = (key, lbl) => { const i = document.createElement('input'); i.type = 'checkbox'; i.checked = !!props[key]; i.dataset.k = key; i.onchange = () => apply(key, i.checked); row(lbl, i); };
    const txt = (key, lbl) => { const i = document.createElement('input'); i.type = 'text'; i.value = props[key] || ''; i.dataset.k = key; i.onchange = () => apply(key, i.value); row(lbl, i); };
    const opacity = () => {
      if (!keys.includes('opacity')) return;
      const box = document.createElement('div'); box.className = 'pv-row';
      const i = document.createElement('input'); i.type = 'range'; i.min = 0.1; i.max = 1; i.step = 0.05; i.value = props.opacity; i.dataset.k = 'opacity'; i.style.flex = '1';
      const o = Object.assign(document.createElement('span'), { className: 'pv-mono', textContent: Math.round(props.opacity * 100) + '%' });
      i.oninput = () => { o.textContent = Math.round(i.value * 100) + '%'; };
      i.onchange = () => apply('opacity', parseFloat(i.value));
      box.append(i, o); row(tr('Opacity'), box);
    };
    const strokeLabel = ['highlight', 'underline', 'strikeout', 'note', 'm_count', 'comment', 'stamp'].includes(kind) ? tr('Color') : tr('Line color');
    const strokeNone = ['textbox', 'rect', 'ellipse', 'circle', 'polygon', 'cloud', 'mask', 'callout', 'date'].includes(kind);
    const lineStyle = () => {
      if (keys.includes('width')) num('width', tr('Line width (pt)'), 0, 50, 0.25);
      if (['rect', 'ellipse', 'polygon', 'line', 'arrow', 'polyline', 'circle', 'arc', 'curve'].includes(kind) && !props.cloud) {
        // the line style: Bluebeam's solid, dashed, dotted ...; the old "dashed" tick becomes Dashed
        if (props.lstyle == null) props.lstyle = props.dash ? 'dash' : 'solid';
        pick('lstyle', tr('Line style'), [['solid', tr('Solid')], ['dash', tr('Dashed')], ['dot', tr('Dotted')], ['dashdot', tr('Dash dot')], ['dashdotdot', tr('Dash dot dot')], ['long', tr('Long dash')]]);
      }
      if (['line', 'arrow', 'polyline', 'arc', 'curve'].includes(kind)) {
        const E = [['none', tr('None')], ['open', tr('Open arrow')], ['closed', tr('Closed arrow')], ['ropen', tr('Reverse open arrow')], ['rclosed', tr('Reverse closed arrow')], ['circle', tr('Circle')], ['square', tr('Square')], ['diamond', tr('Diamond')], ['slash', tr('Slash (tick)')], ['butt', tr('Bar')]];
        const ends = A().endsOf({ kind, props });
        if (props.start == null) props.start = ends[0];
        if (props.end == null) props.end = ends[1];
        pick('start', tr('Start'), E);
        pick('end', tr('End'), E);
      }
    };

    // ---- the sections, by family
    if (fam === 'text') {
      body = section('text', tr('Text'));
      if (keys.includes('font')) seg('font', tr('Font'), [['Helvetica', 'Sans'], ['Times', 'Serif'], ['Courier', 'Mono']]);
      if (keys.includes('fontsize')) num('fontsize', tr('Font size'), 4, 144, 1, 'pt');
      if (keys.includes('text_color')) color('text_color', tr('Text color'));
      body = section('box', kind === 'callout' ? tr('Box and leader') : tr('Box'));
      if (keys.includes('stroke')) color('stroke', tr('Border'), strokeNone);
      if (keys.includes('fill')) color('fill', tr('Fill'), true);
      if (keys.includes('width')) num('width', tr('Line width (pt)'), 0, 50, 0.25);
      if (keys.includes('head')) seg('head', tr('Arrow head'), [['open', tr('Open')], ['closed', tr('Closed')]]);
      opacity();
    } else if (fam === 'legend') {
      body = section('legend', tr('Legend'));
      txt('title', tr('Title'));
      pick('scope', tr('Lists'), [['page', tr('Markups on this page')], ['document', tr('Markups in the whole document')]]);
      chk('totals', tr('Show measured totals'));
      chk('texts', tr('Include comments, text and stamps'));
      txt('only', tr('Only these subjects (comma-separated, empty = all)'));
      num('fontsize', tr('Font size'), 4, 48, 1, 'pt');
      body = section('look', tr('Appearance'));
      color('stroke', tr('Border'), true); color('fill', tr('Fill'), true); color('text_color', tr('Text color'));
      opacity();
    } else if (fam === 'table') {
      body = section('table', tr('Table'));
      txt('title', tr('Title'));
      pick('source', tr('What it shows'), GP.tables.SOURCES());
      if (props.source && props.source !== 'custom') {
        pick('scope', tr('From'), [['page', tr('this sheet')], ['document', tr('the whole document')]]);
        txt('filter_type', tr('Only these types (comma-separated, empty = all)'));
      }
      num('fontsize', tr('Text size'), 4, 24, 0.5, 'pt');
      chk('wrap', tr('Wrap long text onto more lines'));
      if (props.wrap !== false) num('max_lines', tr('At most this many lines in a cell'), 1, 12, 1);
      chk('grid', tr('Lines between the cells'));
      chk('zebra', tr('Shade every other row'));
      body = section('look', tr('Appearance'));
      color('stroke', tr('Border'), true); color('fill', tr('Fill'), true); color('head_fill', tr('Heading row'), true); color('text_color', tr('Text color'));
      opacity();
    } else if (fam === 'stamp') {
      body = section('stamp', tr('Stamp'));
      const s = document.createElement('select'); s.dataset.k = 'label';
      const opts = GP.stamps.PRESETS.concat(GP.stamps.FORM_PRESETS).concat(GP.stamps.library().map(l => GP.stamps.IMAGE_PREFIX + l.name));
      if (!opts.includes(props.label)) opts.unshift(props.label);
      opts.forEach(o => { const op = document.createElement('option'); op.value = o; op.textContent = o.replace(GP.stamps.FORM_PREFIX, tr('Fill-in: ')).replace(GP.stamps.IMAGE_PREFIX, tr('Image: ')); if (o === props.label) op.selected = true; s.appendChild(op); });
      s.onchange = () => apply('label', s.value);
      row(tr('Stamp'), s);
      chk('name', tr('Show my name')); chk('date', tr('Show the date'));
      body = section('look', tr('Appearance'));
      if (keys.includes('stroke')) color('stroke', tr('Color'));
      opacity();
    } else if (fam === 'measure') {
      body = section('measure', tr('Measurement'));
      if (sel.length === 1) { const sc = doc.scale(m0.page); const a = document.createElement('button'); a.textContent = sc.label || tr('Set scale'); a.title = tr('Change the scale of this page'); a.onclick = () => app.run('set_scale'); row(tr('Scale'), a); }
      if (keys.includes('group')) txt('group', kind === 'm_count' ? tr('Count group') : tr('Group'));
      if (kind === 'm_count') {
        if (sel.length === 1) txt('label', tr('Name of this one'));
        // the marker: a button showing it, which opens the symbol library
        const mb = document.createElement('button');
        mb.className = 'pv-marker'; mb.dataset.k = 'shape';
        const paintMk = () => {
          const nm = props.shape === 'char' ? tr('Letter only')
            : String(props.shape || '').startsWith('sym:') ? (GP.takeoff && GP.takeoff.find(props.shape.slice(4)) ? GP.takeoff.nameOf(GP.takeoff.find(props.shape.slice(4))) : tr('Symbol'))
              : (T_BASIC().find(x => x[0] === (props.shape || 'check')) || [, tr('Marker')])[1];
          mb.innerHTML = (GP.takeoff ? GP.takeoff.preview(props.shape || 'check', 26, props.stroke || '#0050ff', props.char || '') : '') + `<span>${GP.esc(nm)}</span>`;
        };
        paintMk();
        mb.title = tr('Choose a symbol from the construction and millwork library, a basic marker, or a letter of your own');
        mb.onclick = async () => {
          if (!GP.takeoff) return;
          const r = await GP.takeoff.pick({ shape: props.shape || 'check', char: props.char || '', color: props.stroke || '#0050ff', size: props.size || 5 });
          if (!r) return;
          const set = { shape: r.shape, char: r.char, symd: GP.takeoff.symdFor(r.shape), size: r.size };
          if (forTool) A().saveStyle(kind, Object.assign(A().style(kind), set));
          else {
            v.doc.pushUndo(tr('Count marker'));
            for (const m of sel) { if (m.locked) continue; Object.assign(m.props, set); m.modified = new Date().toISOString(); }
            v.doc.updateMarkups(sel);
          }
          Object.assign(props, set);
          const szi = form.querySelector('input[data-k=size]');
          if (szi) szi.value = r.size;
          paintMk();
        };
        row(tr('Marker'), mb);
        const lb = document.createElement('button'); lb.className = 'full'; lb.textContent = tr('Your own symbols...');
        lb.onclick = () => app.run('count_symbols');
        row('', lb, true);
        num('size', tr('Marker size'), 2, 24, 1, 'pt');
        chk('showName', tr('Show the name beside it'));
      }
      if (keys.includes('depth')) num('depth', tr('Depth (page unit)'), 0, 1e6, 0.1);
      if (kind === 'm_length' || kind === 'm_poly') {
        const u = doc.scale(m0 ? m0.page : (v.currentPage ? v.currentPage() : 0)).unit, ul = u === 'ft-in' ? tr("ft (or 2'-6\")") : u;
        txt('rise', tr('Rise (+) or drop (-), {u}').replace('{u}', ul));
        if (props.rise) pick('slope', tr('Slope as'), [['percent', tr('Percent (8.3%)')], ['ratio', tr('Ratio (1:12)')], ['pitch', tr('Pitch (1/12)')], ['angle', tr('Angle (4.8°)')], ['none', tr('Not shown')]]);
        txt('height', tr('Wall height for wall area, {u}').replace('{u}', ul));
      }
      if (kind === 'm_radius') { chk('dia', tr('Show the diameter first')); chk('circArea', tr('Show the area of the circle')); }
      if (sel.length === 1 && ['m_area', 'm_perimeter', 'm_volume'].includes(kind)) {
        const n = (m0.props.holes || []).length, box = document.createElement('div'); box.className = 'pv-cut';
        const add = document.createElement('button'); add.className = 'pv-cut-add'; add.textContent = tr('Add cutout'); add.title = tr('Draw a part to take out of this area'); add.onclick = () => app.run('measure_cutout');
        box.appendChild(add);
        if (n) { const rm = document.createElement('button'); rm.className = 'pv-cut-rm'; rm.textContent = tr('Remove cutouts'); rm.onclick = () => app.run('measure_cutout_clear'); box.appendChild(rm); }
        row(n ? tr('Cutouts: {n}').replace('{n}', n) : tr('Cutouts'), box);
        if (n && kind === 'm_perimeter') chk('holePerim', tr('Add the cutouts to the perimeter'));
      }
      if (keys.includes('segs')) {
        chk('segs', tr('Label every segment with its length'));
        if (sel.length === 1 && props.segs) {
          const legs = GP.measure.segments(kind, m0.pts || [], doc.scaleFor ? doc.scaleFor(m0) : doc.scale(m0.page), m0.props);
          if (legs.length) {
            const kv = document.createElement('div'); kv.className = 'pv-kv pv-legs';
            kv.innerHTML = legs.map(sg => `<span>${GP.esc(tr('Leg {i}').replace('{i}', sg.i))}</span><span>${GP.esc(sg.text)}</span>`).join('');
            body.appendChild(kv);
          }
        }
      }
      if (keys.includes('fontsize')) num('fontsize', tr('Label size'), 4, 72, 1, 'pt');
      body = section('look', tr('Appearance'));
      if (keys.includes('stroke')) color('stroke', strokeLabel);
      if (keys.includes('fill')) color('fill', tr('Fill'), true);
      lineStyle(); opacity();
    } else if (fam === 'textmark' || fam === 'note') {
      body = section('look', tr('Appearance'));
      if (keys.includes('stroke')) color('stroke', tr('Color'));
      opacity();
    } else if (keys.length) {
      body = section('look', tr('Appearance'));
      if (keys.includes('stroke')) color('stroke', strokeLabel, strokeNone);
      if (keys.includes('fill')) color('fill', tr('Fill'), true);
      if (keys.includes('text_color')) color('text_color', tr('Text color'));
      lineStyle();
      if (keys.includes('cloud') && kind !== 'cloud') chk('cloud', tr('Cloudy border'));
      if (keys.includes('head') && kind !== 'arrow') seg('head', tr('Arrow head'), [['open', tr('Open')], ['closed', tr('Closed')]]);
      if (keys.includes('font')) pick('font', tr('Font'), [['Helvetica', 'Helvetica'], ['Times', 'Times'], ['Courier', 'Courier']]);
      if (keys.includes('fontsize')) num('fontsize', tr('Font size'), 4, 144, 1);
      if (keys.includes('for')) seg('for', tr('Placeholder for'), [['signature', tr('Signature')], ['initials', tr('Initials')]]);
      opacity();
    }

    // ---- hatch pattern
    if (sel.length === 1 && m0.props.hatch && GP.hatch) {
      body = section('hatch', tr('Hatch pattern'));
      const h = m0.props.hatch;
      const set = (k, val) => { v.doc.pushUndo(tr('Edit hatch')); m0.props.hatch = Object.assign({}, m0.props.hatch, { [k]: val }); m0.modified = new Date().toISOString(); v.doc.updateMarkups([m0]); };
      const s = document.createElement('select'); s.dataset.k = 'pat'; GP.hatch.NAMES.forEach(n => { const o = document.createElement('option'); o.value = n; o.textContent = n; if (n === h.pat) o.selected = true; s.appendChild(o); }); s.onchange = () => set('pat', s.value); row(tr('Pattern'), s);
      const sc = document.createElement('input'); sc.type = 'number'; sc.step = 0.1; sc.min = 0.05; sc.value = h.scale || 1; sc.dataset.k = 'hscale'; sc.onchange = () => set('scale', GP.clamp(parseFloat(sc.value) || 1, 0.05, 100)); row(tr('Scale'), sc);
      const an = document.createElement('input'); an.type = 'number'; an.step = 15; an.value = h.angle || 0; an.dataset.k = 'hangle'; an.onchange = () => set('angle', parseFloat(an.value) || 0); row(tr('Angle (°)'), an);
    }
    // ---- block insert
    if (sel.length === 1 && m0.props.blk) {
      body = section('block', tr('Block'));
      const b = m0.props.blk;
      const kv = document.createElement('div'); kv.className = 'pv-kv';
      kv.innerHTML = [[tr('Name'), b.name], [tr('Scale'), (+(b.s || 1).toFixed(3)) + ''], [tr('Rotation'), (+(b.r || 0).toFixed(1)) + '°'], [tr('Objects'), String(doc.allMarkups().filter(x => x.props.blk && x.props.blk.ref === b.ref).length)]].map(([k, x]) => `<span>${GP.esc(k)}</span><span>${GP.esc(x)}</span>`).join('');
      body.appendChild(kv);
      const btn = document.createElement('button'); btn.className = 'full'; btn.textContent = tr('Edit attributes...'); btn.onclick = () => app.cad.start('attedit');
      body.appendChild(btn);
    }
    // ---- exact geometry
    if (sel.length === 1) {
      body = section('geo', tr('Geometry'));
      const dummy = document.createElement('div');
      const drafting = app.workspace === 'drafting' || (m0.props && (m0.props.blk || m0.props.cad));
      P.geometry(app, v, m0, dummy, (l, i) => { if (!drafting && / X, Y$/.test(l) && !A().isMeasure(m0.kind)) return i; return row(l, i); });
      if (!body.children.length) body.parentNode.remove();
    }
    // ---- layer, comment and review
    if (sel.length === 1) {
      const m = m0;
      body = section('review', tr('Comment and status'));
      if (m.text != null && ['textbox', 'callout', 'note', 'comment', 'date', 'highlight', 'rect', 'cloud', 'ellipse', 'polygon', 'line', 'arrow', 'm_length', 'm_area'].includes(m.kind)) {
        const t = document.createElement('textarea'); t.rows = 3; t.value = m.text || ''; t.dataset.k = 'text';
        t.onchange = () => { v.doc.pushUndo(tr('Edit text')); m.text = t.value; v.doc.updateMarkups([m]); };
        row(['textbox', 'callout', 'date'].includes(m.kind) ? tr('Text') : tr('Comment'), t);
      }
      const st = document.createElement('select'); st.dataset.k = 'status';
      [''].concat(P.STATUSES).forEach(s => { const o = document.createElement('option'); o.value = s; o.textContent = s || '—'; if (s === m.status) o.selected = true; st.appendChild(o); });
      st.onchange = () => GP.review.setStatus(v.doc, [m], st.value);
      row(tr('Status'), st);
      const ck = document.createElement('input'); ck.type = 'checkbox'; ck.checked = !!m.checked; ck.dataset.k = 'checked';
      ck.onchange = () => GP.review.setChecked(v.doc, [m], ck.checked);
      row(tr('Checked'), ck);
      // the replies under it, and its status history
      if (GP.review) body.appendChild(GP.review.thread(app, v.doc, m));
      // its site photos show here when it has some (else Details offers Add)
      const hasPhotos = GP.photos && GP.photos.of && GP.photos.of(m).length > 0;
      if (hasPhotos) body.appendChild(GP.photos.strip(app, v.doc, m));
      // less used: who made it, its layer, the lock, photos ... (folded until opened)
      body = section('more', tr('Details'), false);
      if (doc.cad && doc.cad.layers && (doc.cad.layers.length > 1 || (m.layer && m.layer !== '0'))) {
        const s = document.createElement('select'); s.dataset.k = 'layer';
        doc.cad.layers.forEach(l => { const o = document.createElement('option'); o.value = l.name; o.textContent = l.name; if (l.name === (m.layer || '0')) o.selected = true; s.appendChild(o); });
        s.onchange = () => { v.doc.pushUndo(tr('Layer')); m.layer = s.value; m.modified = new Date().toISOString(); v.doc.updateMarkups([m]); GP.emit('layers-changed'); };
        row(tr('Layer'), s);
      }
      const au = document.createElement('input'); au.type = 'text'; au.value = m.author || ''; au.dataset.k = 'author';
      au.onchange = () => { v.doc.pushUndo(tr('Author')); m.author = au.value; v.doc.updateMarkups([m]); };
      row(tr('Author'), au);
      const lk = document.createElement('input'); lk.type = 'checkbox'; lk.checked = !!m.locked; lk.dataset.k = 'locked';
      lk.onchange = () => { v.doc.pushUndo(tr('Lock')); m.locked = lk.checked; v.doc.updateMarkups([m]); };
      row(tr('Locked'), lk);
      // site photos that travel inside this markup
      if (GP.photos && !hasPhotos) body.appendChild(GP.photos.strip(app, v.doc, m));
      // a space: its name, and what it is inside
      if (GP.spaces && GP.spaces.is(m)) {
        const sn = document.createElement('input'); sn.type = 'text'; sn.value = m.props.space; sn.dataset.k = 'space';
        sn.onchange = () => { v.doc.pushUndo(tr('Rename space')); m.props = Object.assign({}, m.props, { space: sn.value.trim() || m.props.space }); v.doc.updateMarkups([m]); };
        row(tr('Space'), sn);
        const sp = document.createElement('input'); sp.type = 'text'; sp.value = m.props.spaceParent || ''; sp.dataset.k = 'spaceParent';
        sp.onchange = () => { v.doc.pushUndo(tr('Rename space')); m.props = Object.assign({}, m.props, { spaceParent: sp.value.trim() }); v.doc.updateMarkups([m]); };
        row(tr('Inside'), sp);
      }
      // a measurement's caption: Bluebeam's custom captions, a template filled from the markup
      if (A().isMeasure(m.kind)) {
        const cp = document.createElement('input'); cp.type = 'text'; cp.value = m.props.caption || ''; cp.dataset.k = 'caption';
        cp.placeholder = '{space} {value}';
        cp.title = tr('Leave empty for the usual label. {value} is the figure; {group}, {space} and your own column names, in braces, are filled in.');
        cp.onchange = () => { v.doc.pushUndo(tr('Caption')); m.props = Object.assign({}, m.props, { caption: cp.value }); v.doc.updateMarkups([m]); };
        row(tr('Caption'), cp);
      }
    }
    // ---- your own columns
    if (sel.length && P.columns().length) {
      const cols = P.columns();
      body = section('custom', tr('Custom columns'), true);
      const tmp = document.createElement('div');
      P.customFields(app, v, sel, tmp);
      tmp.querySelectorAll('.form-row').forEach(r => { r.classList.add('pv-f'); body.appendChild(r); });
      const hint = tmp.querySelector('.hint'); if (hint) { hint.className = 'pv-note'; body.appendChild(hint); }
      const ed = document.createElement('button'); ed.className = 'full cc-edit'; ed.textContent = cols.length ? tr('Edit columns...') : tr('Add columns...'); ed.onclick = () => P.editColumns(app);
      body.appendChild(ed);
    }

    // ---- actions
    const btns = document.createElement('div'); btns.className = 'pv-actions panel-bar';
    if (!forTool) {
      btns.innerHTML = `<button data-a="def">${tr('Set as default style')}</button><button data-a="chest">${tr('Add to tool chest')}</button>`;
      btns.onclick = e => {
        if (e.target.dataset.a === 'def') { A().saveStyle(kind, sel[0].props); GP.dialogs.toast(tr('Saved as the default for this tool')); }
        if (e.target.dataset.a === 'chest') app.addToChest(sel[0]);
      };
    } else {
      btns.innerHTML = `<button data-a="reset">${tr('Reset to defaults')}</button>`;
      btns.onclick = () => { GP.settings.remove('style.' + kind); P.properties(app, el); };
    }
    wrap.appendChild(btns);
  };

  // ---------------------------------------------------------------- the command card
  P.commandCard = function (app) {
    const cad = app.cad, card = document.createElement('div'); card.className = 'cmdcard';
    const paint = () => {
      const c = cad.cmd;
      if (!c) { card.remove(); return; }
      const def = GP.Cad.COMMANDS.find(x => x[0] === c.id) || [];
      const alias = (def[2] || '').split(' ')[0];
      card.innerHTML = `<div class="cc-name">${GP.icon(GP.Cad.ICONS[c.id] || 'cm_cmd', 18)}<span>${GP.esc(c.label || def[1] || c.id)}</span>${alias ? `<span class="pv-chip">${GP.esc(alias)}</span>` : ''}</div>
        <div class="cc-prompt">${GP.esc((cad.promptEl.textContent || '').replace(/\s*\[.*\]/, '').replace(/:$/, ''))}</div>
        <div class="cc-opts"></div>
        <div class="cc-input"><input type="text" spellcheck="false" placeholder="${GP.esc(tr('Type a value or option'))}"><button>${GP.esc(tr('Enter'))}</button></div>
        <div class="cc-foot"><span>${GP.esc(tr('Enter or Space to finish'))}</span><span>${GP.esc(tr('Esc to cancel'))}</span></div>`;
      const o = card.querySelector('.cc-opts');
      for (const [k, l] of cad.optionList(true)) o.appendChild(cad.chip(k, l));
      if (!o.children.length) o.remove();
      const inp = card.querySelector('input');
      const go = () => { const val = inp.value; inp.value = ''; cad.submit(val); };
      inp.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); go(); } if (e.key === 'Escape') { e.preventDefault(); cad.cancel(); } });
      card.querySelector('.cc-input button').onclick = go;
    };
    paint();
    card._paint = paint;
    return card;
  };
  // keep the card in step with the command, without rebuilding the whole panel
  GP.on('cad-prompt', cad => {
    const app = cad.app;
    if (!app || app.right.hidden || app.rightTab !== 'props') return;
    const body = app.right.querySelector('.side-body'), card = body.querySelector('.cmdcard');
    if (cad.cmd && card) { const had = card.contains(document.activeElement); card._paint(); if (had) card.querySelector('input').focus(); }
    else if (!!cad.cmd !== !!card) P.properties(app, body);
  });
})();
