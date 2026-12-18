/* Takeoff: the drawings in the Guava PDF engine, with the bid's takeoff conditions beside them.
 * Pick a condition and measure: linear (polylength / length), area (area, one-click room, dynamic
 * fill), count (count, VisualSearch auto-count of a boxed symbol), volume, or a typed quantity. Every
 * measurement is tagged, coloured and totalled live; quantities flow into the estimate through the
 * condition's link, and the takeoff is saved inside the drawing as standard PDF markups. */
(function () {
  'use strict';
  const BD = window.BD, UI = BD.ui, esc = BD.esc, ic = (n, s) => UI.icon(n, s);
  const V = BD.views = BD.views || {};
  const E = () => BD.engine;

  const TOOLS = {
    linear: [['m_poly', 'Polylength', 'Click along the run, double-click or Enter to finish'], ['m_length', 'Length', 'Two clicks: a single straight length']],
    area: [['m_area', 'Area', 'Click the corners; click the first point to close'], ['m_room', 'Room (1 click)', 'Click inside a room: its outline is found from the walls'], ['dfill', 'Fill', 'Click enclosed areas to fill them; Shift+click to cut out']],
    count: [['m_count', 'Count', 'Click each item'], ['vsearch', 'Auto-count', 'Drag a box around ONE symbol: every match on the sheet is counted']],
    volume: [['m_volume', 'Volume', 'Click the outline; depth comes from the condition']],
    each: [],
  };

  V.tab_takeoff = async function (el, bid, sub) {
    const drawDocs = () => BD.db.by('docs', 'bidId', bid.id).filter(d => d.versions.some(v => v.type === 'drawings' || (v.sheets || []).length));
    const docs = drawDocs();
    el.innerHTML = `<div class="takeoff"><aside class="to-left">
        <div class="to-block to-sheets"><div class="to-h"><select class="to-doc"></select></div><div class="sheet-nav"></div></div>
        <div class="to-block to-conds"><div class="to-h"><b>Conditions</b><span class="sp"></span><button class="btn sm" data-act="tpl" title="Ready-made conditions by trade">${ic('library', 14)} Templates</button><button class="btn sm primary" data-act="newc">${ic('plus', 14)} New</button></div>
          <div class="cond-list"></div><div class="cond-tools"></div><div class="cond-sugg"></div></div>
        <div class="to-foot"><button class="btn sm" data-act="summary">${ic('chart', 14)} Quantities</button><button class="btn sm" data-act="toest">${ic('estimate', 14)} Send all to estimate</button></div>
      </aside><div class="to-center"><div class="to-banner"></div><div class="engine-slot"><div class="engine-wait"><div class="spinner"></div><span>Starting the Guava PDF engine...</span></div></div></div>
      <aside class="to-props"><div class="to-h"><b>Properties</b><span class="sp"></span><button class="icon-btn" data-act="propsx" title="Hide properties">${ic('chevron', 16)}</button></div><div class="pp-body"></div></aside>
      <button class="props-open" data-act="propso" title="Show properties">${ic('back', 14)}<span>Properties</span></button></div>`;
    el.querySelector('.takeoff').classList.toggle('noprops', !BD.settings.get('to_props', true));
    if (!docs.length) {
      el.querySelector('.to-center').innerHTML = UI.empty('takeoff', 'No drawings yet', 'Add the drawing set in Documents. Once it is read, its sheets show up here, named from the title blocks, with scales already set where the sheets state them.', `<a class="btn primary" href="#/bid/${bid.id}/docs">${ic('docs', 16)} Go to Documents</a>`);
    }
    let docId = sub[0] && BD.db.get('docs', sub[0]) ? sub[0] : BD.settings.get('to_doc_' + bid.id, docs[0] && docs[0].id);
    if (!BD.db.get('docs', docId)) docId = docs[0] && docs[0].id;
    let verNo = +sub[1] || null;
    let page = sub[2] != null ? +sub[2] : null;
    let active = null;           // the condition in hand

    // ---- the drawing picker and sheet list
    const docSel = el.querySelector('.to-doc');
    const paintDocs = () => {
      const ds = drawDocs();
      docSel.innerHTML = ds.map(d => d.versions.slice().reverse().map(v => `<option value="${d.id}|${v.v}" ${d.id === docId && (verNo ? v.v === verNo : v.v === d.current) ? 'selected' : ''}>${esc(d.name)} · v${v.v}${v.v !== d.current ? ' (older)' : ''}</option>`).join('')).join('') || '<option>No drawings</option>';
    };
    docSel.onchange = () => { const [d, v] = docSel.value.split('|'); BD.go(`#/bid/${bid.id}/takeoff/${d}/${v}`); };
    const paintSheets = () => {
      const d = BD.db.get('docs', docId); const nav = el.querySelector('.sheet-nav');
      if (!d) { nav.innerHTML = ''; return; }
      const v = d.versions.find(x => x.v === verNo) || V.latest(d);
      const cur = E().session && E().session.docId === d.id ? E().currentPage() : page || 0;
      const sheets = (v.sheets && v.sheets.length ? v.sheets : Array.from({ length: v.pages || 0 }, (_, i) => ({ page: i, number: 'Page ' + (i + 1), title: '' })));
      const ms = BD.db.all('measures', m => m.docId === d.id && m.ver === v.v);
      nav.innerHTML = !v.analyzed ? '<p class="muted small pad"><span class="spin-s"></span> Reading sheets...</p>' : sheets.map(s => { const n = ms.filter(m => m.page === s.page).length; return `<a data-pg="${s.page}" class="${s.page === cur ? 'on' : ''} ${s.superseded ? 'old' : ''}"><b>${esc(s.number)}</b><span>${esc(s.title || '')}</span>${n ? `<small>${n}</small>` : ''}${s.superseded ? '<em>superseded</em>' : ''}</a>`; }).join('');
      nav.querySelectorAll('[data-pg]').forEach(a => a.onclick = () => { E().goto(+a.dataset.pg); nav.querySelectorAll('a').forEach(x => x.classList.toggle('on', x === a)); setTimeout(paintBanner, 200); });
    };

    // ---- conditions
    const conds = () => BD.db.by('conditions', 'bidId', bid.id).sort((a, b) => (a.order || 0) - (b.order || 0) || BD.cmp(a.name, b.name));
    const paintConds = () => {
      const list = el.querySelector('.cond-list');
      const cs = conds();
      list.innerHTML = cs.length ? cs.map((c, i) => {
        const q = BD.calc.condQty(c), t = BD.ref.condType(c.type);
        return `<div class="cond ${active && active.id === c.id ? 'on' : ''}" data-id="${c.id}"><span class="sw" style="background:${esc(c.color)}"></span>${ic(t.icon, 16)}<span class="cn"><b>${esc(c.name)}</b><small>${i < 9 ? `<kbd>${i + 1}</kbd> ` : ''}${esc(c.trade || t.label)}${c.height ? ' · H ' + c.height + "'" : ''}</small></span><span class="cq"><b>${BD.fmt.num(q.qty, 1)}</b><small>${t.unit}${q.wall ? ' · ' + BD.fmt.num(q.wall, 0) + ' SF' : ''}</small></span><button class="icon-btn" data-cm="${c.id}">${ic('more', 16)}</button></div>`;
      }).join('') : `<p class="muted small pad">A condition is one thing you measure: a wall type, a floor finish, a fixture. Make one with <b>New</b>, or pick ready-made ones from <b>Templates</b>.</p>`;
      list.querySelectorAll('.cond').forEach(r => r.onclick = e => { if (e.target.closest('[data-cm]')) return; pick(BD.db.get('conditions', r.dataset.id)); });
      list.querySelectorAll('[data-cm]').forEach(b => b.onclick = e => { e.stopPropagation(); condMenu(b, BD.db.get('conditions', b.dataset.cm)); });
      paintTools();
      // suggestions from the specs
      const sg = BD.ai.suggestConditions(bid).slice(0, 8);
      el.querySelector('.cond-sugg').innerHTML = sg.length ? `<div class="muted small">${ic('ai', 13)} From the specs and trades:</div>` + sg.map((s, i) => `<button class="chip add" data-sg="${i}" title="${esc(s.trade)}">+ ${esc(s.tpl[0])}</button>`).join('') : '';
      el.querySelectorAll('[data-sg]').forEach(b => b.onclick = () => V.condFromTemplate(bid, sg[+b.dataset.sg].trade, sg[+b.dataset.sg].tpl));
    };
    const paintTools = () => {
      const box = el.querySelector('.cond-tools');
      if (!active) { box.innerHTML = ''; return; }
      const tools = TOOLS[active.type] || [];
      const cur = E().GP && E().GP.app.tool;
      box.innerHTML = `<div class="ct-h"><span class="sw" style="background:${esc(active.color)}"></span><b>${esc(active.name)}</b><span class="sp"></span><button class="btn sm ghost" data-act="drop">Put down (Esc)</button></div>`
        + (tools.length ? `<div class="ct-btns">${tools.map(([t, l, tip]) => `<button class="btn sm ${cur === t ? 'on' : ''}" data-tool="${t}" title="${esc(tip)}">${esc(l)}</button>`).join('')}</div><p class="muted small">${esc((tools.find(x => x[0] === cur) || tools[0])[2])}</p>`
          : `<div class="ct-btns"><label class="small">Quantity <input type="number" step="any" class="manual-q" value="${esc(active.manualQty || '')}"> ${BD.ref.condType(active.type).unit}</label></div>`);
      box.querySelectorAll('[data-tool]').forEach(b => b.onclick = () => { E().useCondition(active, b.dataset.tool); paintTools(); });
      const mq = box.querySelector('.manual-q');
      if (mq) mq.onchange = async () => { active.manualQty = BD.num(mq.value); await BD.db.put('conditions', active); paintConds(); };
    };
    const pick = (c) => {
      if (!c) return;
      active = active && active.id === c.id ? null : c;
      if (E().session) E().useCondition(active);
      paintConds(); paintProps(true);
    };
    const condMenu = (b, c) => UI.menu(b, [
      { label: 'Edit...', icon: 'edit', fn: async () => { const old = c.name; if (await V.editCondition(bid, c)) { E().restyle(c, old); paintConds(); } } },
      { label: 'Select on this sheet', icon: 'eye', fn: () => E().selectCondition(c) },
      { label: 'Add to estimate', icon: 'estimate', fn: async () => { const n = await V.addCondToEstimate(bid, c); UI.toast(n ? `${n} estimate line${n === 1 ? '' : 's'} added, linked to the takeoff` : 'Already in the estimate', n ? 'good' : ''); } },
      { label: 'Duplicate', icon: 'copy', fn: async () => { const d = BD.clone(c); delete d.id; delete d.createdAt; d.name += ' (copy)'; d.color = BD.ref.COLORS[conds().length % BD.ref.COLORS.length]; await BD.db.put('conditions', d); paintConds(); } },
      '-', { label: 'Delete', icon: 'trash', danger: true, fn: async () => { if (!await UI.confirm('Delete condition', `Delete "${c.name}" and its measurements on the open drawing?`, { ok: 'Delete', danger: true })) return; E().removeCondition(c); await BD.db.delWhere('measures', m => m.condId === c.id); await BD.db.del('conditions', c.id); if (active && active.id === c.id) { active = null; E().useCondition(null); } paintConds(); } },
    ]);

    // ---- banner: scale and revision warnings for the sheet on screen
    const paintBanner = () => {
      const bn = el.querySelector('.to-banner'); if (!bn) return;
      const s = E().session; if (!s || !E().GP) { bn.innerHTML = ''; return; }
      const pg = E().currentPage(); let sc = null;
      try { sc = s.doc.scale(pg); } catch (e) { }
      const msgs = [];
      if (sc && !sc.ok) msgs.push(`<span>${ic('warn', 15)} This sheet has no scale.</span><button class="btn sm" data-b="scale">Set scale</button><button class="btn sm" data-b="cal">Calibrate</button>`);
      const flagged = BD.db.all('measures', m => m.docId === s.docId && m.ver === s.v && /Check/.test(m.status || '')).length;
      if (flagged) msgs.push(`<span>${ic('revision', 15)} ${flagged} measurement${flagged === 1 ? '' : 's'} carried from an older issue sit on changed areas (status "Check").</span>`);
      const d = BD.db.get('docs', s.docId), v = d && d.versions.find(x => x.v === s.v), sh = v && (v.sheets || []).find(x => x.page === pg);
      if (sh && sh.superseded) msgs.push(`<span>${ic('info', 15)} Sheet ${esc(sh.number)} has been superseded by a later issue.</span><a class="btn sm" href="#/bid/${bid.id}/takeoff/${sh.supersededBy.docId}/${sh.supersededBy.v}/${sh.supersededBy.page}">Open the new sheet</a>`);
      bn.innerHTML = msgs.map(m => `<div class="bn">${m}</div>`).join('');
      const GP = E().GP;
      bn.querySelectorAll('[data-b]').forEach(b => b.onclick = () => { if (b.dataset.b === 'scale') GP.commands.setScale(GP.app); else GP.app.setTool('m_calibrate'); });
    };


    // ---- the Properties panel: the sheet's scale, the condition in hand, the markups selected on the drawing
    const STYLES = [['solid', 'Solid'], ['dash', 'Dashed'], ['dot', 'Dotted'], ['dashdot', 'Dash-dot'], ['long', 'Long dash']];
    const SHAPES = ['check', 'dot', 'circle', 'square', 'diamond', 'triangle', 'cross'];
    let selKey = '';
    const selected = () => { const GP = E().GP, v = GP && E().session && GP.app.view(); return v && v.selected ? v.selected() : []; };
    const lineSvg = (L) => { const da = { dash: '8 5', dot: '1 5', dashdot: '12 4 1 4', long: '18 7' }[L.lstyle] || ''; return `<svg class="pv-line" viewBox="0 0 220 28"><line x1="8" y1="14" x2="212" y2="14" stroke="${esc(L.stroke)}" stroke-width="${Math.max(0.4, L.width * 1.4)}" stroke-dasharray="${da}" stroke-linecap="round" opacity="${L.opacity}"/></svg>`; };
    const mixed = (list, k) => { const vs = [...new Set(list.map(m => m.props[k]))]; return vs.length === 1 ? vs[0] : null; };
    const lookFields = (L, kind, prefix) => `
      <label class="pf"><span>Colour</span><span class="sw-row">${BD.ref.COLORS.slice(0, 8).map(c => `<button class="swb ${String(L.stroke).toLowerCase() === c ? 'on' : ''}" data-${prefix}="stroke" data-v="${c}" style="background:${c}" title="${c}"></button>`).join('')}<input type="color" data-${prefix}="stroke" value="${esc(L.stroke || '#d00000')}"></span></label>
      ${kind !== 'count' ? `<label class="pf"><span>Line thickness <b class="tv">${L.width == null ? 'mixed' : BD.fmt.num(L.width, 2) + ' pt'}</b></span><span class="rng"><input type="range" min="0.25" max="12" step="0.25" data-${prefix}="width" value="${L.width == null ? 2 : L.width}"><input type="number" min="0.1" max="48" step="0.25" class="mini" data-${prefix}="width" value="${L.width == null ? '' : L.width}"></span>
        <span class="presets">${[0.5, 1, 2, 3, 5, 8].map(w => `<button class="btn xs ${L.width === w ? 'on' : ''}" data-${prefix}="width" data-v="${w}">${w}</button>`).join('')}</span></label>
      <label class="pf"><span>Line style</span><select data-${prefix}="lstyle">${STYLES.map(([k, l]) => `<option value="${k}" ${L.lstyle === k ? 'selected' : ''}>${l}</option>`).join('')}${L.lstyle == null ? '<option selected value="">mixed</option>' : ''}</select></label>` : ''}
      ${kind === 'count' ? `<label class="pf"><span>Symbol size <b class="tv">${L.size == null ? 'mixed' : L.size}</b></span><span class="rng"><input type="range" min="2" max="24" step="1" data-${prefix}="size" value="${L.size || 6}"><input type="number" min="1" max="60" class="mini" data-${prefix}="size" value="${L.size == null ? '' : L.size}"></span></label>` : ''}
      <label class="pf"><span>Opacity <b class="tv">${L.opacity == null ? 'mixed' : Math.round(L.opacity * 100) + '%'}</b></span><span class="rng"><input type="range" min="5" max="100" step="5" data-${prefix}="opacity" value="${L.opacity == null ? 100 : Math.round(L.opacity * 100)}"></span></label>
      ${kind !== 'count' ? lineSvg({ stroke: L.stroke || '#888', width: L.width == null ? 2 : L.width, lstyle: L.lstyle, opacity: L.opacity == null ? 1 : L.opacity }) : ''}`;
    /** Wire sliders, boxes, swatches and selects: live(k, v) while moving, commit() when let go. */
    const wireLook = (box, prefix, live, commit) => {
      const val = (k, raw) => k === 'opacity' ? BD.num(raw) / 100 : (k === 'width' || k === 'size') ? Math.max(0.1, BD.num(raw)) : raw;
      box.querySelectorAll(`[data-${prefix}]`).forEach(c => {
        const k = c.dataset[prefix];
        if (c.tagName === 'BUTTON') { c.onclick = e => { e.preventDefault(); live(k, val(k, c.dataset.v), true); commit(); }; return; }
        let first = true;
        c.addEventListener('pointerdown', () => { first = true; }); c.addEventListener('focus', () => { first = true; });
        c.addEventListener('input', () => {
          if (c.type === 'number' && c.value === '') return;
          live(k, val(k, c.value), first); first = false;
          const row = c.closest('.pf'); const tv = row && row.querySelector('.tv');
          if (tv) tv.textContent = k === 'opacity' ? Math.round(val(k, c.value) * 100) + '%' : k === 'width' ? BD.fmt.num(val(k, c.value), 2) + ' pt' : String(val(k, c.value));
          if (row) row.querySelectorAll(`[data-${prefix}="${k}"]`).forEach(o => { if (o !== c && o.tagName === 'INPUT' && o.type !== 'color') o.value = k === 'opacity' ? Math.round(val(k, c.value) * 100) : c.value; });
          const pv = box.querySelector('.pv-line line');
          if (pv) { if (k === 'width') pv.setAttribute('stroke-width', Math.max(0.4, val(k, c.value) * 1.4)); if (k === 'opacity') pv.setAttribute('opacity', val(k, c.value)); if (k === 'stroke') pv.setAttribute('stroke', c.value); }
        });
        c.addEventListener('change', () => { if (c.tagName === 'SELECT') live(k, c.value, true); commit(); });
      });
    };
    const paintProps = (force) => {
      const box = el.querySelector('.pp-body'); if (!box || el.querySelector('.takeoff').classList.contains('noprops')) return;
      const sel = selected();
      const key = sel.map(m => m.id).join() + '|' + (active ? active.id : '') + '|' + (E().session ? E().currentPage() : '');
      if (!force && key === selKey) return;
      if (box.contains(document.activeElement) && !force && key.split('|')[0] === selKey.split('|')[0] && key.split('|')[1] === selKey.split('|')[1]) { selKey = key; paintSheet(); return; }
      selKey = key;
      const parts = [];
      // markups selected on the drawing
      if (sel.length) {
        const kinds = [...new Set(sel.map(m => m.kind))], A = E().GP.annotations;
        const allCount = kinds.every(k => k === 'm_count');
        const L = { stroke: mixed(sel, 'stroke'), width: mixed(sel, 'width'), opacity: mixed(sel, 'opacity'), lstyle: mixed(sel, 'lstyle') || (sel.every(m => !m.props.lstyle) ? 'solid' : null), size: mixed(sel, 'size') };
        if (L.opacity === undefined) L.opacity = 1;
        const cids = [...new Set(sel.map(m => (m.props.custom || {}).bd_cond || ''))];
        const s = E().session, ms = BD.db.all('measures', r => r.docId === s.docId && r.ver === s.v && sel.some(m => m.id === r.markupId));
        const byUnit = {}; ms.forEach(r => { const c = BD.db.get('conditions', r.condId); const u = c ? BD.ref.condType(c.type).unit : r.unit; byUnit[u] = (byUnit[u] || 0) + BD.calc.toUnit(r.value, r.unit, u); });
        const checks = sel.filter(m => /Check/.test(m.status || ''));
        parts.push(`<section class="pp-sec" data-sec="sel"><h5>${ic('eye', 14)} ${sel.length === 1 ? esc((A.LABELS && A.LABELS[sel[0].kind]) || sel[0].kind.replace('m_', '') ) : sel.length + ' markups selected'}</h5>
          ${A.isMeasure(sel[0].kind) || sel.some(m => A.isMeasure(m.kind)) ? `<label class="pf"><span>Condition</span><select data-x="cond">${cids.length > 1 ? '<option value="__mixed" selected>(mixed)</option>' : ''}<option value="" ${cids.length === 1 && !cids[0] ? 'selected' : ''}>- none -</option>${conds().map(c => `<option value="${c.id}" ${cids.length === 1 && cids[0] === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label>` : ''}
          ${Object.keys(byUnit).length ? `<div class="pf"><span>Measured</span><b>${Object.entries(byUnit).map(([u, v]) => BD.fmt.num(v, 2) + ' ' + u).join(' · ')}</b></div>` : ''}
          ${lookFields(L, allCount ? 'count' : 'line', 'm')}
          ${checks.length ? `<div class="pf warnbox">${ic('revision', 14)} ${checks.length} on a revised area <button class="btn xs" data-x="checked">Mark checked</button></div>` : ''}
          <div class="row"><span class="sp"></span><button class="btn xs danger" data-x="del">${ic('trash', 12)} Delete</button></div></section>`);
      }
      // the condition in hand
      if (active) {
        const c = BD.db.get('conditions', active.id) || active, L = E().look(c), t = BD.ref.condType(c.type), q = BD.calc.condQty(c);
        parts.push(`<section class="pp-sec" data-sec="cond"><h5><span class="sw" style="background:${esc(c.color)}"></span> Condition</h5>
          <label class="pf"><span>Name</span><input data-c="name" value="${esc(c.name)}"></label>
          <div class="pf"><span>Quantity</span><b>${BD.fmt.num(q.qty, 2)} ${t.unit}${q.wall ? ' · ' + BD.fmt.num(q.wall, 0) + ' SF wall' : ''}</b><small class="muted">${q.items} measurement${q.items === 1 ? '' : 's'} · ${esc(t.label)}</small></div>
          ${lookFields(Object.assign({}, L, { width: L.width, size: L.size }), c.type === 'count' ? 'count' : 'line', 'c')}
          ${c.type === 'count' ? `<label class="pf"><span>Symbol</span><select data-c="shape">${SHAPES.map(x => `<option ${c.shape === x ? 'selected' : ''}>${x}</option>`).join('')}</select></label>` : ''}
          ${c.type === 'linear' ? `<label class="pf"><span>Height (ft) - wall area</span><input type="number" step="any" data-c="height" value="${esc(c.height || '')}"></label>` : ''}
          ${c.type === 'volume' || c.type === 'area' ? `<label class="pf" title="${c.type === 'area' ? 'For countertops: the depth front-to-back. Pricing formulas use it as D (L = area / D)' : ''}"><span>Depth (ft)${c.type === 'area' ? ' <small class="muted">for formulas</small>' : ''}</span><input type="number" step="any" data-c="depth" value="${esc(c.depth || '')}"></label>` : ''}
          <p class="muted small">Changes apply to every measurement of this condition and to what you draw next.</p></section>`);
      }
      if (!sel.length && !active) parts.push(`<p class="muted small pad">Pick a condition on the left, or select markups on the drawing, to change their colour, line thickness, style and opacity.</p>`);
      parts.push(`<section class="pp-sec sheet-sec" data-sec="sheet"></section>`);
      box.innerHTML = parts.join('');
      paintSheet();
      // ---- wire the selection
      const ss = box.querySelector('[data-sec="sel"]');
      if (ss) {
        wireLook(ss, 'm', (k, v, first) => { const cur = selected(); if (!cur.length) return; E().setProps(cur, { [k]: v }, { undo: first }); }, () => setTimeout(() => paintProps(true), 30));
        const cs = ss.querySelector('[data-x="cond"]');
        if (cs) cs.onchange = () => { if (cs.value === '__mixed') return; E().assign(selected(), cs.value ? BD.db.get('conditions', cs.value) : null); paintProps(true); };
        const ck = ss.querySelector('[data-x="checked"]');
        if (ck) ck.onclick = () => { const cur = selected(); const d = E().session.doc; d.pushUndo('Checked'); cur.forEach(m => { if (/Check/.test(m.status || '')) m.status = 'Checked'; }); d.updateMarkups(cur); paintProps(true); };
        ss.querySelector('[data-x="del"]').onclick = () => { const v = E().GP.app.view(); v.deleteSelected(); paintProps(true); };
      }
      const cs2 = box.querySelector('[data-sec="cond"]');
      if (cs2) {
        const c = BD.db.get('conditions', active.id) || active;
        const save = BD.debounce(() => BD.db.put('conditions', c), 250);
        wireLook(cs2, 'c', (k, v, first) => {
          if (k === 'stroke') c.color = v; else c[k] = v;
          active = c; E().restyle(c, null, { undo: first });
          const tool = E().GP.app.tool; if (E().session && E().session.cond && E().session.cond.id === c.id && /^m_/.test(tool)) E().useCondition(c, tool);
          el.querySelectorAll(`.cond[data-id="${c.id}"] .sw, [data-sec="cond"] h5 .sw`).forEach(sw => sw.style.background = c.color);
          save();
        }, () => { BD.db.put('conditions', c); paintConds(); setTimeout(() => paintProps(true), 30); });
        cs2.querySelectorAll('[data-c="name"],[data-c="height"],[data-c="depth"],[data-c="shape"]').forEach(inp => inp.addEventListener('change', async () => {
          const k = inp.dataset.c, old = c.name;
          c[k] = k === 'height' || k === 'depth' ? (BD.num(inp.value) || '') : inp.value;
          if (k === 'name' && !c.name.trim()) { c.name = old; inp.value = old; return; }
          await BD.db.put('conditions', c); active = c;
          E().restyle(c, k === 'name' ? old : null);
          paintConds(); paintProps(true);
        }));
      }
    };
    const paintSheet = () => {
      const sec = el.querySelector('.sheet-sec'); if (!sec) return;
      const s = E().session, GP = E().GP;
      if (!s || !GP) { sec.innerHTML = ''; return; }
      const pg = E().currentPage(); let sc = null; try { sc = s.doc.scale(pg); } catch (e) { }
      const d = BD.db.get('docs', s.docId), v = d && d.versions.find(x => x.v === s.v), sh = v && (v.sheets || []).find(x => x.page === pg);
      sec.innerHTML = `<h5>${ic('layers', 14)} Sheet ${sh ? esc(sh.number) : 'page ' + (pg + 1)}</h5>${sh && sh.title ? `<p class="small muted">${esc(sh.title)}</p>` : ''}
        <div class="pf"><span>Scale</span><b class="${sc && sc.ok ? '' : 'hot'}">${sc && sc.ok ? esc(sc.label) : 'Not set'}</b></div>
        <label class="pf"><span>Change scale</span><select data-s="preset"><option value="">Choose a scale...</option>${GP.measure.PRESETS.slice(1).map(p => `<option ${sc && sc.ok && sc.label === p[0] ? 'selected' : ''}>${esc(p[0])}</option>`).join('')}</select></label>
        <label class="chk small"><input type="checkbox" data-s="all"> Every sheet of this drawing</label>
        <div class="row"><button class="btn xs" data-s="cal">${ic('linear', 12)} Calibrate</button><button class="btn xs" data-s="dlg">More scale options...</button></div>`;
      sec.querySelector('[data-s="preset"]').onchange = e => {
        if (!e.target.value) return;
        const pages = sec.querySelector('[data-s="all"]').checked ? Array.from({ length: s.doc.pageCount }, (_, i) => i) : [pg];
        E().setScale(pages, e.target.value);
        UI.toast(`Scale ${e.target.value} set on ${pages.length === 1 ? 'this sheet' : pages.length + ' sheets'}; quantities re-measured.`, 'good');
        setTimeout(() => { paintSheet(); paintBanner(); }, 150);
      };
      sec.querySelector('[data-s="cal"]').onclick = () => GP.app.setTool('m_calibrate');
      sec.querySelector('[data-s="dlg"]').onclick = () => GP.commands.setScale(GP.app);
    };

    // ---- actions
    UI.acts(el, {
      newc: async () => { const c = await V.editCondition(bid, null); if (c) { paintConds(); pick(c); } },
      tpl: () => V.templatePicker(bid, () => paintConds()),
      drop: () => { active = null; E().useCondition(null); paintConds(); paintProps(true); },
      propsx: () => { BD.settings.set('to_props', false); el.querySelector('.takeoff').classList.add('noprops'); requestAnimationFrame(BD.app.placeEngine); },
      propso: () => { BD.settings.set('to_props', true); el.querySelector('.takeoff').classList.remove('noprops'); paintProps(true); requestAnimationFrame(BD.app.placeEngine); },
      summary: () => V.takeoffSummary(bid),
      toest: async () => { let n = 0; for (const c of conds()) n += await V.addCondToEstimate(bid, c); UI.toast(n ? `${n} lines added to the estimate` : 'Every condition is already in the estimate', n ? 'good' : ''); },
    });
    const keys = e => {
      if (!document.body.contains(el)) return;
      if (e.target.closest && e.target.closest('input,textarea,select')) return;
      if (e.altKey && /^[1-9]$/.test(e.key)) { const c = conds()[+e.key - 1]; if (c) { e.preventDefault(); pick(c); } }
    };
    document.addEventListener('keydown', keys);

    paintDocs(); paintSheets(); paintConds();
    const offs = [
      BD.on('takeoff-changed', BD.debounce(() => { if (document.body.contains(el)) { paintConds(); paintSheets(); paintBanner(); } }, 200)),
      BD.on('data', s => { if ((s === 'docs' || s === 'jobs') && document.body.contains(el)) { paintDocs(); paintSheets(); } if (s === 'conditions' && document.body.contains(el)) paintConds(); }),
    ];

    // ---- the engine
    if (docs.length) {
      BD.app.showEngine(el.querySelector('.engine-slot'));
      const GP = await E().ready;
      const d = BD.db.get('docs', docId);
      if (d) {
        BD.settings.set('to_doc_' + bid.id, d.id);
        try {
          await E().openTakeoff(d, verNo || d.current, page);
          verNo = E().session.v;
          paintSheets();
          paintBanner();
          paintProps(true);
        } catch (e) { UI.toast(e.message, 'bad'); }
      }
      el.querySelector('.engine-wait') && el.querySelector('.engine-wait').remove();
      // the engine tells us when the page or the tool changes
      // the drawing changed (undo, a measurement, the scale): refresh the panel unless it is being used
      const onPage = BD.debounce(() => { if (document.body.contains(el)) { paintSheets(); paintBanner(); const pnl = el.querySelector('.to-props'); paintProps(!(pnl && pnl.contains(document.activeElement))); } }, 250);
      const onSel = BD.debounce(() => { if (document.body.contains(el)) paintProps(); }, 60);
      GP.on('selection-changed', onSel);
      offs.push(() => GP.off('selection-changed', onSel));
      const view = GP.app.view();
      const scroller = view && (view.el || view.root || view.scroller);
      if (scroller && scroller.addEventListener) scroller.addEventListener('scroll', onPage, { passive: true });
      let lastTool = null;
      const toolWatch = setInterval(() => { if (!document.body.contains(el)) return clearInterval(toolWatch); const t = GP.app.tool; if (t !== lastTool) { lastTool = t; if (t === 'select' && active && E().session && !E().session.cond) { active = null; paintConds(); } else paintTools(); } }, 400);
      GP.on('doc-changed', onPage);
      offs.push(() => GP.off('doc-changed', onPage), () => clearInterval(toolWatch));
    }
    return async () => {
      offs.forEach(f => f()); document.removeEventListener('keydown', keys);
      if (E().session) { E().useCondition(null); await E().sync(); if (E().session.doc.dirty) await E().persist(); }
    };
  };

  // ---------------------------------------------------------------- condition editing
  V.editCondition = async function (bid, c) {
    const lib = BD.db.all('library').sort((a, b) => BD.cmp(a.code, b.code));
    const isNew = !c;
    const n = BD.db.by('conditions', 'bidId', bid.id).length;
    c = c || { bidId: bid.id, name: '', type: 'linear', color: BD.ref.COLORS[n % BD.ref.COLORS.length], order: n };
    const r = await UI.form(isNew ? 'New condition' : 'Edit condition', [
      { key: 'name', label: 'Name', value: c.name, required: true, placeholder: 'e.g. Partition type A, Carpet tile, Duplex receptacle' },
      { key: 'type', label: 'Measure as', type: 'select', options: BD.ref.COND_TYPES.map(t => [t.id, `${t.label} (${t.unit})`]), value: c.type },
      { key: 'color', label: 'Colour', type: 'color', value: c.color },
      { key: 'trade', label: 'Trade', type: 'select', options: [''].concat(BD.ref.TRADES), value: c.trade || '' },
      { key: 'height', label: 'Height (ft) - linear: gives wall area', type: 'number', step: 'any', value: c.height || '' },
      { key: 'depth', label: 'Depth (ft) - volume, or countertop depth for pricing formulas', type: 'number', step: 'any', value: c.depth || '' },
      { key: 'shape', label: 'Count symbol', type: 'select', options: ['check', 'dot', 'circle', 'square', 'diamond', 'triangle', 'cross'], value: c.shape || 'circle' },
      { key: 'price', label: 'Price with (cost library)', type: 'select', options: [['', '- not yet -']].concat(lib.map(x => [x.id, `${x.kind === 'assembly' ? '[Assembly] ' : ''}${x.code} ${x.name} (${x.unit})`])), value: c.priceWith || '', full: true },
      { key: 'notes', label: 'Notes', type: 'textarea', rows: 2, value: c.notes || '' },
    ], { ok: isNew ? 'Create' : 'Save', wide: true });
    if (!r) return null;
    Object.assign(c, { name: r.name, type: r.type, color: r.color, trade: r.trade, height: BD.num(r.height) || '', depth: BD.num(r.depth) || '', shape: r.shape, priceWith: r.price, notes: r.notes });
    if (r.trade) c.division = BD.ref.TRADE_DIV[r.trade];
    const saved = await BD.db.put('conditions', c);
    if (isNew) BD.log(bid.id, 'takeoff', 'Condition ' + c.name + ' created');
    return saved;
  };
  V.condFromTemplate = async function (bid, trade, tpl) {
    const [name, type, x] = tpl, n = BD.db.by('conditions', 'bidId', bid.id).length;
    const priceWith = x.assembly ? 'as-' + x.assembly : x.item ? 'it-' + x.item : '';
    return BD.db.put('conditions', { bidId: bid.id, name, type, trade, division: BD.ref.TRADE_DIV[trade], color: BD.ref.COLORS[n % BD.ref.COLORS.length], height: x.height || '', depth: x.depth || '', shape: x.shape || 'circle', priceWith: BD.db.get('library', priceWith) ? priceWith : '', order: n });
  };
  V.templatePicker = function (bid, after) {
    const body = UI.h(`<div class="tpl-pick">${Object.entries(BD.ref.COND_TEMPLATES).map(([t, list]) => `<div class="tpl-grp"><h5>${esc(t)}</h5>${list.map((x, i) => `<label><input type="checkbox" data-t="${esc(t)}" data-i="${i}"> ${esc(x[0])} <small>${esc(BD.ref.condType(x[1]).unit)}</small></label>`).join('')}</div>`).join('')}</div>`);
    UI.modal({ title: 'Ready-made conditions', wide: true, body, actions: [{ label: 'Cancel' }, { label: 'Add selected', primary: true, fn: async (b) => { const sel = UI.qsa(b, 'input:checked'); for (const s of sel) await V.condFromTemplate(bid, s.dataset.t, BD.ref.COND_TEMPLATES[s.dataset.t][+s.dataset.i]); UI.toast(sel.length + ' conditions added, each priced from the cost library', 'good'); after && after(); } }] });
  };

  // ---------------------------------------------------------------- quantities summary
  V.takeoffSummary = function (bid) {
    const cs = BD.db.by('conditions', 'bidId', bid.id);
    const qs = cs.map(c => ({ c, q: BD.calc.condQty(c) }));
    const sheets = [...new Set(qs.flatMap(x => Object.keys(x.q.sheets)))].sort(BD.cmp);
    const head = ['Condition', 'Type', 'Total', 'Unit', 'Wall SF'].concat(sheets);
    const rows = qs.map(({ c, q }) => [c.name, BD.ref.condType(c.type).label, BD.round(q.qty, 2), q.unit, q.wall || ''].concat(sheets.map(s => q.sheets[s] ? BD.round(q.sheets[s], 2) : '')));
    const body = UI.h(`<div><div class="tbl-wrap"><table class="tbl"><thead><tr>${head.map(h => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${r.map((v, i) => `<td class="${i >= 2 && i !== 3 ? 'num' : ''}">${esc(typeof v === 'number' ? BD.fmt.num(v, 2) : v)}</td>`).join('')}</tr>`).join('') || `<tr><td colspan="${head.length}" class="none">No conditions yet.</td></tr>`}</tbody></table></div></div>`);
    UI.modal({ title: 'Takeoff quantities by sheet', wide: true, body, actions: [{ label: 'CSV', fn: () => { BD.download(BD.csv([head].concat(rows)), bid.name + ' - takeoff.csv', 'text/csv'); return false; } }, { label: 'Excel', fn: () => { BD.xlsx([{ name: 'Takeoff', rows: [head].concat(rows) }], bid.name + ' - takeoff.xlsx'); return false; } }, { label: 'Close', primary: true }] });
  };
})();
