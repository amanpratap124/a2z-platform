/* Estimate: a worksheet-style estimate grouped by CSI division. Lines are priced from the cost library
 * (items and assemblies) and linked live to takeoff conditions, so a re-measured drawing re-prices the
 * estimate. Markups (tax, escalation, contingency, overhead, profit, insurance, bond), alternates and
 * allowances; versions that keep the price history and compare line by line; Excel export. */
(function () {
  'use strict';
  const BD = window.BD, UI = BD.ui, esc = BD.esc, ic = (n, s) => UI.icon(n, s);
  const V = BD.views = BD.views || {};
  const C = () => BD.calc;
  const money = v => BD.fmt.money(v);

  // ---------------------------------------------------------------- estimate helpers (used by other steps too)
  V.ensureEstimate = async function (bid) {
    let est = BD.ai.currentEstimate(bid.id);
    if (est) return est;
    const m = BD.settings.get('default_markups', { taxPct: 0, overheadPct: 10, profitPct: 10, contingencyPct: 0, bondPct: 0, insurancePct: 0, escalationPct: 0 });
    est = await BD.db.put('estimates', { bidId: bid.id, version: 1, name: 'Bid estimate', status: 'working', lines: [], alternates: [], markups: BD.clone(m), laborRate: BD.settings.get('labor_rate', BD.ref.LABOR_RATE) });
    BD.log(bid.id, 'estimate', 'Estimate v1 started');
    return est;
  };
  V.lineFromItem = (it, extra = {}) => Object.assign({ id: BD.uid('ln'), group: it.division || '01', code: it.code, desc: it.name, unit: it.unit, qty: 0, waste: BD.num(it.waste), mat: BD.num(it.mat), labHrs: BD.num(it.labHrs), equip: BD.num(it.equip), sub: BD.num(it.sub), other: 0, srcItem: it.id }, extra);
  /** Lines for an item or an assembly; `link` ties them to a takeoff condition. */
  V.linesFor = function (libId, cond, qty) {
    const it = BD.db.get('library', libId); if (!it) return [];
    const fieldFor = (unit) => cond && cond.type === 'linear' && unit === 'SF' && BD.num(cond.height) ? 'wall' : 'qty';
    if (it.kind === 'assembly') {
      return (it.parts || []).map(([code, f]) => {
        const p = BD.db.get('library', 'it-' + code) || BD.db.all('library', x => x.code === code)[0]; if (!p) return null;
        // a formula with H already turns LF into SF: keep the base quantity then
        const link = cond ? { condId: cond.id, field: /H/i.test(String(f)) ? 'qty' : fieldFor(p.unit), factor: f } : null;
        return V.lineFromItem(p, { link, qty: cond ? 0 : BD.num(qty) * C().formula(f, { H: 10 }), asm: it.code, desc: p.name });
      }).filter(Boolean);
    }
    return [V.lineFromItem(it, { link: cond ? { condId: cond.id, field: fieldFor(it.unit), factor: 1 } : null, qty: cond ? 0 : BD.num(qty) })];
  };
  V.addCondToEstimate = async function (bid, cond) {
    const est = await V.ensureEstimate(bid);
    if (est.status === 'submitted') { UI.toast(`Estimate v${est.version} is locked. Make a new version to change it.`, 'warn'); return 0; }
    if ((est.lines || []).some(l => l.link && l.link.condId === cond.id)) return 0;
    let lines = cond.priceWith ? V.linesFor(cond.priceWith, cond) : [];
    if (!lines.length) lines = [{ id: BD.uid('ln'), group: cond.division || BD.ref.TRADE_DIV[cond.trade] || '01', desc: cond.name, unit: BD.ref.condType(cond.type).unit, qty: 0, waste: 0, mat: 0, labHrs: 0, equip: 0, sub: 0, other: 0, link: { condId: cond.id, field: 'qty', factor: 1 } }];
    lines.forEach(l => { if (!l.desc.includes(cond.name)) l.note = cond.name; });
    est.lines = (est.lines || []).concat(lines);
    await BD.db.put('estimates', est);
    return lines.length;
  };
  V.newEstimateVersion = async function (bid, name) {
    const cur = BD.ai.currentEstimate(bid.id);
    if (!cur) { UI.toast('There is no estimate yet.', 'warn'); return null; }
    const r = await UI.form('New estimate version', [{ key: 'name', label: 'Name', value: name || `Revision ${cur.version}`, required: true, help: 'e.g. Addendum 1, Value engineering, Final' }, { key: 'lock', label: `Lock v${cur.version} so its numbers stay as submitted`, type: 'checkbox', value: true }]);
    if (!r) return null;
    const nv = BD.clone(cur);
    delete nv.id; delete nv.createdAt;
    nv.version = cur.version + 1; nv.name = r.name; nv.status = 'working'; nv.basedOn = cur.id;
    nv.lines = nv.lines.map(l => Object.assign(l, { srcId: l.srcId || l.id, id: BD.uid('ln') }));
    if (r.lock) { cur.status = 'submitted'; cur.snapshot = { at: BD.nowIso(), total: C().estimate(cur).total, qty: cur.lines.map(l => ({ id: l.id, q: C().lineQty(l) })) }; await BD.db.put('estimates', cur); }
    const saved = await BD.db.put('estimates', nv);
    BD.log(bid.id, 'estimate', `Estimate v${nv.version} (${nv.name}) started from v${cur.version}`);
    return saved;
  };
  /** A locked estimate keeps the quantities it was submitted with. */
  const frozen = est => est.status === 'submitted' && est.snapshot;
  const lineQtyOf = (est, l, cache) => { if (frozen(est)) { const s = est.snapshot.qty.find(x => x.id === l.id); if (s) return s.q; } return C().lineQty(l, cache); };

  // ---------------------------------------------------------------- the Estimate step
  V.tab_estimate = async function (el, bid, sub) {
    const all = BD.db.by('estimates', 'bidId', bid.id).sort((a, b) => b.version - a.version);
    let est = (sub[0] && BD.db.get('estimates', sub[0])) || all[0];
    if (!est) {
      const conds = BD.db.by('conditions', 'bidId', bid.id);
      el.innerHTML = `<div class="page">${UI.empty('estimate', 'No estimate yet', conds.length ? `Start the estimate: your ${conds.length} takeoff condition${conds.length === 1 ? ' is' : 's are'} added as lines, priced from the cost library and linked to the takeoff.` : 'Start an estimate, then add lines from the cost library or from your takeoff.', `<button class="btn primary" data-act="start">${ic('estimate', 16)} Start the estimate</button>`)}</div>`;
      UI.acts(el, { start: async () => { await V.ensureEstimate(bid); for (const c of conds) await V.addCondToEstimate(bid, c); BD.app.render(); } });
      return;
    }
    const locked = est.status === 'submitted';
    const r0 = C().estimate(est);
    el.innerHTML = `<div class="est">
      <div class="est-bar">
        <select class="ver-sel">${all.map(e => `<option value="${e.id}" ${e.id === est.id ? 'selected' : ''}>v${e.version} · ${esc(e.name || '')}${e.status === 'submitted' ? ' (locked)' : ''}</option>`).join('')}</select>
        ${locked ? `<span class="pill violet">${ic('lock', 13)} Locked - as submitted</span>` : ''}
        <span class="sp"></span>
        ${locked ? '' : `<button class="btn sm primary" data-act="addlib">${ic('library', 14)} Add from library</button><button class="btn sm" data-act="addcond">${ic('takeoff', 14)} From takeoff</button><button class="btn sm" data-act="addblank">${ic('plus', 14)} Line</button><button class="btn sm" data-act="addalt">${ic('plus', 14)} Alternate</button>`}
        <button class="btn sm" data-act="newver">${ic('revision', 14)} New version</button>${all.length > 1 ? `<button class="btn sm" data-act="cmp">${ic('compare', 14)} Compare</button>` : ''}
        <button class="btn sm" data-act="xlsx">${ic('download', 14)} Excel</button>
      </div>
      <div class="est-body"><div class="est-grid"></div><aside class="est-sum"><div class="side-tabs"><button data-tab="sum">Summary</button><button data-tab="fx">${ic('estimate', 14)} Formulation</button></div><div class="side-body"></div></aside></div></div>`;
    let sideTab = 'sum', selLine = null;
    el.querySelector('.ver-sel').onchange = e => BD.go(`#/bid/${bid.id}/estimate/${e.target.value}`);
    const save = BD.debounce(() => BD.db.put('estimates', est), 400);

    const paintGrid = () => {
      const r = C().estimate(est), cache = {};
      const lines = est.lines || [];
      const groups = BD.groupBy(lines.filter(l => !l.alt), l => l.group || '00');
      const row = (l) => {
        const x = r.lines.find(y => y.l === l) || C().line(l, est, cache);
        const cond = l.link && BD.db.get('conditions', l.link.condId);
        const q = lineQtyOf(est, l, cache);
        const ro = locked ? 'readonly' : '';
        const n = (k, v, w) => `<input class="n" data-k="${k}" value="${v === 0 || v === '' || v == null ? '' : esc(v)}" ${ro} style="width:${w || 64}px" inputmode="decimal">`;
        return `<tr data-id="${l.id}" class="${l.excluded ? 'excl' : ''} ${l.allowance ? 'allow' : ''} ${selLine === l.id ? 'sel' : ''}">
          <td class="d"><input class="t" data-k="desc" value="${esc(l.desc)}" ${ro}>${cond ? `<span class="link" title="Quantity from takeoff: ${esc(cond.name)}${l.link.factor && l.link.factor != 1 ? ' × ' + esc(l.link.factor) : ''}${l.link.field === 'wall' ? ' (wall area)' : ''}"><span class="sw" style="background:${esc(cond.color)}"></span>${esc(cond.name)}${l.link.factor && l.link.factor != 1 ? ' × ' + esc(l.link.factor) : ''}</span>` : ''}${l.allowance ? '<span class="chip">allowance</span>' : ''}${l.excluded ? '<span class="chip">excluded</span>' : ''}</td>
          <td class="num">${cond || l.formula ? `<span class="qlink qv" title="${l.formula ? 'Formula: ' + esc(l.formula) : 'From the takeoff'}">${BD.fmt.num(q, 2)}</span>` : n('qty', l.qty, 70)}</td>
          <td class="fxc"><button class="fx ${l.formula ? 'set' : ''}" data-fx="${l.id}" title="${l.formula ? 'Formula: ' + esc(l.formula) : 'Add a quantity formula (edges, backsplash, overage...)'}">fx</button></td>
          <td><input class="u" data-k="unit" value="${esc(l.unit || '')}" ${ro}></td>
          <td class="num">${n('waste', l.waste, 40)}</td>
          <td class="num">${n('mat', l.mat)}</td><td class="num">${n('labHrs', l.labHrs, 56)}</td><td class="num">${n('equip', l.equip, 56)}</td><td class="num">${n('sub', l.sub)}</td>
          <td class="num tot">${money(x.total)}</td>
          <td>${locked ? '' : `<button class="icon-btn" data-lm="${l.id}">${ic('more', 16)}</button>`}</td></tr>`;
      };
      const head = `<thead><tr><th>Description</th><th class="num">Qty</th><th class="fxh" title="Quantity formula">fx</th><th>Unit</th><th class="num">Waste %</th><th class="num">Material /u</th><th class="num">Labor hrs /u</th><th class="num">Equip /u</th><th class="num">Sub /u</th><th class="num">Total</th><th></th></tr></thead>`;
      let body = '';
      for (const g of Object.keys(groups).sort()) {
        const gt = r.groups[g] ? r.groups[g].total : BD.sum(groups[g], l => C().line(l, est, cache).total);
        body += `<tbody class="grp"><tr class="gh"><td colspan="9"><b>${esc(g)}</b> ${esc(BD.ref.divName(g))} <small class="muted">${groups[g].length} line${groups[g].length === 1 ? '' : 's'}</small></td><td class="num"><b>${money(gt)}</b></td><td></td></tr>${groups[g].map(row).join('')}</tbody>`;
      }
      for (const a of est.alternates || []) {
        const ls = lines.filter(l => l.alt === a.id), ar = r.alts.find(x => x.id === a.id);
        body += `<tbody class="grp alt"><tr class="gh"><td colspan="9"><b>Alternate: ${esc(a.name)}</b> <small>${a.type === 'deduct' ? 'deduct' : 'add'}</small>${locked ? '' : ` <button class="btn xs ghost" data-altx="${a.id}">remove</button>`}</td><td class="num"><b>${money(ar ? ar.sell : 0)}</b></td><td></td></tr>${ls.map(row).join('') || '<tr><td colspan="11" class="none">Use a line\'s menu > Move to alternate.</td></tr>'}</tbody>`;
      }
      el.querySelector('.est-grid').innerHTML = lines.length || (est.alternates || []).length ? `<table class="egrid">${head}${body}</table>` : UI.empty('estimate', 'No lines yet', 'Add lines from the cost library, or bring in your takeoff conditions.');
      wireGrid();
    };
    const wireGrid = () => {
      const g = el.querySelector('.est-grid');
      g.querySelectorAll('input[data-k]').forEach(inp => inp.addEventListener('change', () => {
        const id = inp.closest('tr').dataset.id, l = est.lines.find(x => x.id === id); if (!l) return;
        const k = inp.dataset.k;
        l[k] = (k === 'desc' || k === 'unit') ? inp.value : BD.num(inp.value);
        save(); paintTotals();
      }));
      g.querySelectorAll('input.n').forEach(inp => inp.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); const all = [...g.querySelectorAll('input.n')]; const i = all.indexOf(inp); const col = [...inp.closest('tr').querySelectorAll('input.n')].indexOf(inp); const nextRow = inp.closest('tr').nextElementSibling; const t = nextRow && nextRow.querySelectorAll('input.n')[col]; (t || all[i + 1] || inp).focus(); } }));
      g.querySelectorAll('[data-lm]').forEach(b => b.onclick = () => lineMenu(b, est.lines.find(x => x.id === b.dataset.lm)));
      g.querySelectorAll('[data-fx]').forEach(b => b.onclick = () => openFx(b.dataset.fx));
      g.querySelectorAll('.qv').forEach(b => b.onclick = () => openFx(b.closest('tr').dataset.id));
      g.querySelectorAll('[data-altx]').forEach(b => b.onclick = async () => { const id = b.dataset.altx; est.alternates = est.alternates.filter(a => a.id !== id); est.lines.forEach(l => { if (l.alt === id) delete l.alt; }); await BD.db.put('estimates', est); paintAll(); });
    };
    const paintTotals = () => {
      const r = C().estimate(est), cache = {};
      el.querySelectorAll('.egrid tr[data-id]').forEach(tr => { const l = est.lines.find(x => x.id === tr.dataset.id); if (!l) return; tr.querySelector('.tot').textContent = money(C().line(l, est, cache).total); const qv = tr.querySelector('.qv'); if (qv) qv.textContent = BD.fmt.num(lineQtyOf(est, l, cache), 2); const fb = tr.querySelector('.fx'); if (fb) { fb.classList.toggle('set', !!l.formula); fb.title = l.formula ? 'Formula: ' + l.formula : 'Add a quantity formula (edges, backsplash, overage...)'; } });
      el.querySelectorAll('.egrid tbody.grp:not(.alt)').forEach(tb => { const first = tb.querySelector('tr[data-id]'); const l = first && est.lines.find(x => x.id === first.dataset.id); if (l && r.groups[l.group || '00']) tb.querySelector('.gh .num b').textContent = money(r.groups[l.group || '00'].total); });
      paintSum(r);
    };
    const paintSide = () => {
      el.querySelectorAll('.side-tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === sideTab));
      if (sideTab === 'fx') paintFx(); else paintSum();
    };
    const paintSum = (r = C().estimate(est)) => {
      BD.app.paintBidBar();
      if (sideTab !== 'sum') { if (sideTab === 'fx') paintFxResult(); return; }
      const m = r.markups, s = el.querySelector('.side-body');
      const pctIn = (k, l) => `<label class="mk"><span>${l}</span><input type="number" step="0.1" data-m="${k}" value="${BD.num(m[k])}" ${locked ? 'readonly' : ''}><em>%</em><b>${money({ taxPct: r.tax, escalationPct: r.escalation, contingencyPct: r.contingency, overheadPct: r.overhead, profitPct: r.profit, insurancePct: r.insurance, bondPct: r.bond }[k])}</b></label>`;
      s.innerHTML = `<div class="sum-total"><small>Bid total</small><b>${money(r.total)}</b><span>${bid.sqft ? money(r.total / bid.sqft) + ' / SF · ' : ''}margin ${BD.fmt.pct(r.margin)}</span></div>
        <h5>Direct cost</h5><dl class="sum">
          <dt>Material</dt><dd>${money(r.direct.mat)}</dd>
          <dt>Labor <small>${BD.fmt.num(r.direct.labHrs, 1)} hrs × <input type="number" class="rate" value="${BD.num(est.laborRate) || BD.settings.get('labor_rate', BD.ref.LABOR_RATE)}" ${locked ? 'readonly' : ''}>/hr</small></dt><dd>${money(r.direct.lab)}</dd>
          <dt>Equipment</dt><dd>${money(r.direct.equip)}</dd><dt>Subcontract</dt><dd>${money(r.direct.sub)}</dd>${r.direct.other ? `<dt>Other</dt><dd>${money(r.direct.other)}</dd>` : ''}
          <dt class="strong">Direct total</dt><dd class="strong">${money(r.direct.total)}</dd></dl>
        <h5>Markups</h5>${pctIn('taxPct', 'Sales tax (material)')}${pctIn('escalationPct', 'Escalation')}${pctIn('contingencyPct', 'Contingency')}${pctIn('overheadPct', 'Overhead')}${pctIn('profitPct', 'Profit')}${pctIn('insurancePct', 'Insurance')}${pctIn('bondPct', 'Bond')}
        ${r.allowances ? `<p class="small muted">Includes allowances of ${money(r.allowances)}.</p>` : ''}
        ${r.alts.length ? `<h5>Alternates</h5><dl class="sum">${r.alts.map(a => `<dt>${esc(a.name)}</dt><dd>${a.sell < 0 ? '(' + money(-a.sell) + ')' : money(a.sell)}</dd>`).join('')}</dl>` : ''}
        <h5>By division</h5><dl class="sum">${Object.values(r.groups).sort((a, b) => BD.cmp(a.code, b.code)).map(g => `<dt>${esc(g.code)} ${esc(BD.ref.divName(g.code))}</dt><dd>${money(g.sell)}</dd>`).join('')}</dl>
        ${locked ? '' : `<button class="btn sm" data-act="lock">${ic('lock', 14)} Lock as submitted</button>`}`;
      s.querySelectorAll('[data-m]').forEach(inp => inp.onchange = () => { est.markups = est.markups || {}; est.markups[inp.dataset.m] = BD.num(inp.value); save(); paintSum(); });
      const rate = s.querySelector('.rate'); if (rate) rate.onchange = () => { est.laborRate = BD.num(rate.value); save(); paintTotals(); };
      BD.app.paintBidBar();
    };
    const paintAll = () => { paintGrid(); paintSide(); };
    el.querySelectorAll('.side-tabs button').forEach(b => b.onclick = () => { sideTab = b.dataset.tab; paintSide(); });
    const openFx = (id) => { selLine = id; sideTab = 'fx'; el.querySelectorAll('.egrid tr[data-id]').forEach(tr => tr.classList.toggle('sel', tr.dataset.id === id)); paintSide(); const i = el.querySelector('.fx-in'); if (i && !locked) i.focus(); };

    // ---- the Formulation tab: how the takeoff quantity becomes the priced quantity
    const unitCost = l => BD.num(l.mat) + BD.num(l.labHrs) * (BD.num(l.labRate) || BD.num(est.laborRate) || BD.settings.get('labor_rate', BD.ref.LABOR_RATE)) + BD.num(l.equip) + BD.num(l.sub) + BD.num(l.other);
    const UNITS = { Q: '', A: 'SF', L: 'LF', P: 'LF', H: 'ft', D: 'ft', W: 'ft', N: 'pcs', F: '' };
    const paintFx = () => {
      const s = el.querySelector('.side-body');
      const l = selLine && est.lines.find(x => x.id === selLine);
      if (!l) { s.innerHTML = `<div class="fx-help"><p><b>Formulation</b> turns the takeoff quantity into the quantity you price. Click <span class="fx set">fx</span> on any line.</p><p class="muted small">A countertop measured as its top surface (SF) can price its front edge, exposed ends and backsplash from the same takeoff: e.g. <code>L + 2 * D * N</code> LF of edge (front plus both ends of each top), <code>L * 4"</code> SF of backsplash, <code>Q * 1.10</code> for overage.</p><p class="muted small">Values: ${C().VARS.map(v => `<b>${v[0]}</b> ${esc(v[1].toLowerCase())}`).join('; ')}. Use + - * / ( ), inches (4") and feet (2'), round(), ceil(), floor(), min(), max().</p></div>`; return; }
      const cond = l.link && BD.db.get('conditions', l.link.condId);
      const v = C().lineVars(l, {});
      const ro = locked ? 'readonly disabled' : '';
      s.innerHTML = `<div class="fx-pane">
        <div class="fx-line"><input class="t" data-fl="desc" value="${esc(l.desc)}" ${ro}><span class="muted small">${cond ? `Takeoff: <span class="sw" style="background:${esc(cond.color)}"></span> ${esc(cond.name)} (${esc(BD.ref.condType(cond.type).label.toLowerCase())})` : 'Typed quantity (not linked to the takeoff)'}</span></div>
        ${cond ? '' : `<label class="pf"><span>Typed quantity (Q)</span><input type="number" step="any" data-fl="qty" value="${esc(l.qty || '')}" ${ro}></label>`}
        <h5>From the takeoff <small class="muted">click to use</small></h5>
        <div class="fx-vars">${C().VARS.filter(([k]) => cond || k === 'Q').map(([k, d]) => `<button class="fx-var" data-ins="${k}" title="${esc(d)}" ${ro}><b>${k}</b><span>${BD.fmt.num(v[k], 3)}${UNITS[k] ? ' ' + UNITS[k] : (k === 'Q' && cond ? ' ' + BD.ref.condType(cond.type).unit : '')}</span></button>`).join('')}</div>
        ${cond && !BD.num(cond.depth) && cond.type === 'area' ? `<p class="fx-warn small">${ic('info', 13)} Set this condition's depth (D) in Takeoff > Properties, e.g. 2'-1" (25") for a countertop, so L (run length) can be worked out from the area. <button class="btn xs" data-fd="25">Use 25"</button></p>` : ''}
        <h5>Quantity formula</h5>
        <textarea class="fx-in" rows="2" spellcheck="false" placeholder="e.g. L + 2 * D * N   or   Q * 1.10   (empty = takeoff quantity)" ${ro}>${esc(l.formula || '')}</textarea>
        <div class="fx-ops">${['+', '-', '*', '/', '(', ')', '"', 'round(', 'ceil('].map(o => `<button class="btn xs" data-ins="${esc(o)}" ${ro}>${o === '*' ? '×' : o === '/' ? '÷' : o === '-' ? '−' : esc(o)}</button>`).join('')}${l.formula && !locked ? `<span class="sp"></span><button class="btn xs ghost" data-fxclear>Clear</button>` : ''}</div>
        <div class="fx-result"></div>
        <label class="pf"><span>Priced in (unit)</span><input class="u2" data-fl="unit" value="${esc(l.unit || '')}" ${ro}></label>
        <h5>Common formulas</h5><div class="fx-presets">${C().PRESETS.map((p, i) => `<button class="chip add" data-pre="${i}" title="${esc(p.f)}" ${ro}>${esc(p.label)} <code>${esc(p.f)}</code></button>`).join('')}</div>
        ${locked ? '' : `<h5>Price another part of the same takeoff</h5><div class="fx-comp">
          <label class="pf"><span>What</span><select data-cp="pre">${C().PRESETS.slice(3).map((p, i) => `<option value="${i + 3}">${esc(p.label)} (${esc(p.f)}${p.unit ? ', ' + p.unit : ''})</option>`).join('')}<option value="custom">Custom formula below</option></select></label>
          <label class="pf"><span>Formula</span><input data-cp="f" value="${esc(C().PRESETS[4].f)}"></label>
          <label class="pf"><span>Price with (cost library, optional)</span><select data-cp="item"><option value="">- set prices on the line -</option>${BD.db.all('library', x => x.kind === 'item').sort((a, b) => BD.cmp(a.code, b.code)).map(x => `<option value="${x.id}">${esc(x.code)} ${esc(x.name)} (${esc(x.unit)})</option>`).join('')}</select></label>
          <button class="btn sm primary" data-cp="add">${ic('plus', 14)} Add as a new line</button></div>`}
      </div>`;
      const ta = s.querySelector('.fx-in');
      const apply = BD.debounce(() => { const r = C().formulaCheck(ta.value, C().lineVars(l, {})); if (r.error && ta.value.trim()) { paintFxResult(); return; } const had = !!l.formula; l.formula = ta.value.trim(); save(); if (had !== !!l.formula) paintGrid(); paintTotals(); }, 250);
      ta.addEventListener('input', () => { paintFxResult(); apply(); });
      s.querySelectorAll('[data-ins]').forEach(b => b.onclick = () => { const ins = b.dataset.ins, k = /^[A-Z]$/.test(ins) || ins.endsWith('(') ? ins : ` ${ins} `; const a = ta.selectionStart ?? ta.value.length, e = ta.selectionEnd ?? ta.value.length; ta.value = ta.value.slice(0, a) + (ins === '"' ? '"' : k) + ta.value.slice(e); ta.focus(); const pos = a + (ins === '"' ? 1 : k.length); ta.setSelectionRange(pos, pos); paintFxResult(); apply(); });
      s.querySelectorAll('[data-pre]').forEach(b => b.onclick = () => { const p = C().PRESETS[+b.dataset.pre]; ta.value = p.f === 'Q' ? '' : p.f; if (p.unit) { l.unit = p.unit; s.querySelector('[data-fl="unit"]').value = p.unit; const ui = el.querySelector(`.egrid tr[data-id="${l.id}"] input[data-k="unit"]`); if (ui) ui.value = p.unit; } paintFxResult(); apply(); });
      const clr = s.querySelector('[data-fxclear]'); if (clr) clr.onclick = () => { ta.value = ''; l.formula = ''; save(); paintGrid(); paintFx(); };
      const fd = s.querySelector('[data-fd]'); if (fd) fd.onclick = async () => { cond.depth = BD.round(25 / 12, 4); await BD.db.put('conditions', cond); paintTotals(); paintFx(); };
      s.querySelectorAll('[data-fl]').forEach(inp => inp.addEventListener('change', () => {
        const k = inp.dataset.fl; l[k] = k === 'qty' ? BD.num(inp.value) : inp.value; save();
        if (k === 'desc' || k === 'unit') { const gi = el.querySelector(`.egrid tr[data-id="${l.id}"] input[data-k="${k}"]`); if (gi) gi.value = inp.value; }
        paintTotals();
      }));
      const cp = s.querySelector('.fx-comp');
      if (cp) {
        const pre = cp.querySelector('[data-cp="pre"]'), fi = cp.querySelector('[data-cp="f"]');
        pre.onchange = () => { if (pre.value !== 'custom') fi.value = C().PRESETS[+pre.value].f; };
        cp.querySelector('[data-cp="add"]').onclick = async () => {
          const chk = C().formulaCheck(fi.value, C().lineVars(l, {}));
          if (chk.error) return UI.toast(chk.error, 'warn');
          const p = pre.value === 'custom' ? { label: 'Custom', unit: l.unit } : C().PRESETS[+pre.value];
          const it = BD.db.get('library', cp.querySelector('[data-cp="item"]').value);
          const base = it ? V.lineFromItem(it) : { id: BD.uid('ln'), group: l.group, desc: '', unit: p.unit || l.unit, qty: 0, waste: 0, mat: 0, labHrs: 0, equip: 0, sub: 0, other: 0 };
          const nl = Object.assign(base, { id: BD.uid('ln'), group: l.group, link: l.link ? { condId: l.link.condId, field: 'qty', factor: 1 } : null, qty: l.link ? 0 : l.qty, formula: fi.value.trim(), desc: it ? it.name : `${l.desc} - ${p.label.toLowerCase()}`, unit: it ? it.unit : (p.unit || l.unit), note: cond ? cond.name : '' });
          est.lines.splice(est.lines.indexOf(l) + 1, 0, nl);
          await BD.db.put('estimates', est);
          selLine = nl.id; paintGrid(); paintFx(); paintSum();
          UI.toast(`Added "${nl.desc}": ${BD.fmt.num(C().lineQty(nl), 2)} ${nl.unit}`, 'good');
        };
      }
      paintFxResult();
    };
    const paintFxResult = () => {
      const box = el.querySelector('.fx-result'); if (!box) return;
      const l = selLine && est.lines.find(x => x.id === selLine); if (!l) return;
      const ta = el.querySelector('.fx-in'), f = ta ? ta.value : (l.formula || '');
      const vars = C().lineVars(l, {});
      const r = f.trim() ? C().formulaCheck(f, vars) : { value: l.link ? vars.Q * vars.F : BD.num(l.qty), error: '' };
      if (r.error) { box.innerHTML = `<div class="fx-err">${ic('warn', 14)} ${esc(r.error)}</div>`; return; }
      const q = r.value * (1 + BD.num(l.waste) / 100), uc = unitCost(l);
      box.innerHTML = `<div class="fx-eq"><span>= <b>${BD.fmt.num(r.value, 3)}</b> ${esc(l.unit || '')}</span>${BD.num(l.waste) ? `<small>+ ${BD.num(l.waste)}% waste = ${BD.fmt.num(q, 3)}</small>` : ''}</div>
        <div class="fx-price">${BD.fmt.num(q, 2)} ${esc(l.unit || '')} × ${money(uc)} = <b>${money(q * uc)}</b></div>`;
    };
    const lineMenu = (b, l) => UI.menu(b, [
      { label: 'Change division...', icon: 'list', fn: async () => { const r = await UI.form('Division', [{ key: 'g', label: 'CSI division', type: 'select', options: BD.ref.DIVISIONS.map(d => [d[0], d[0] + ' ' + d[1]]), value: l.group }]); if (r) { l.group = r.g; save(); paintAll(); } } },
      l.link ? { label: 'Quantity factor / field...', icon: 'edit', fn: async () => { const r = await UI.form('Link to takeoff', [{ key: 'f', label: 'Factor (number or formula with H = height, D = depth)', value: l.link.factor == null ? 1 : l.link.factor }, { key: 'field', label: 'Quantity used', type: 'select', options: [['qty', 'Condition quantity'], ['wall', 'Wall area (length × height)'], ['perim', 'Perimeter (areas)']], value: l.link.field || 'qty' }]); if (r) { l.link.factor = r.f; l.link.field = r.field; save(); paintAll(); } } }
        : { label: 'Link quantity to a condition...', icon: 'link', fn: async () => { const cs = BD.db.by('conditions', 'bidId', bid.id); if (!cs.length) return UI.toast('No takeoff conditions yet.', 'warn'); const r = await UI.form('Link to takeoff', [{ key: 'c', label: 'Condition', type: 'select', options: cs.map(c => [c.id, c.name]) }, { key: 'f', label: 'Factor', value: 1 }]); if (r) { l.link = { condId: r.c, field: 'qty', factor: r.f }; save(); paintAll(); } } },
      { label: l.formula ? `Quantity formula: ${l.formula}` : 'Quantity formula...', icon: 'estimate', fn: () => openFx(l.id) },
      l.link ? { label: 'Unlink (keep quantity as typed)', icon: 'unlock', fn: () => { l.qty = BD.round(C().lineQty(l), 3); delete l.link; l.formula = ''; save(); paintAll(); } } : null,
      { label: l.allowance ? 'Not an allowance' : 'Mark as allowance', icon: 'star', fn: () => { l.allowance = !l.allowance; save(); paintAll(); } },
      { label: l.excluded ? 'Include in total' : 'Exclude from total', icon: 'eye', fn: () => { l.excluded = !l.excluded; save(); paintAll(); } },
      (est.alternates || []).length ? { label: l.alt ? 'Move back to base bid' : 'Move to alternate...', icon: 'compare', fn: async () => { if (l.alt) { delete l.alt; } else { const r = await UI.form('Move to alternate', [{ key: 'a', label: 'Alternate', type: 'select', options: est.alternates.map(a => [a.id, a.name]) }]); if (!r) return; l.alt = r.a; } save(); paintAll(); } } : null,
      { label: 'Duplicate', icon: 'copy', fn: () => { const i = est.lines.indexOf(l); est.lines.splice(i + 1, 0, Object.assign(BD.clone(l), { id: BD.uid('ln'), srcId: null })); save(); paintAll(); } },
      '-', { label: 'Delete line', icon: 'trash', danger: true, fn: () => { est.lines = est.lines.filter(x => x !== l); save(); paintAll(); } },
    ].filter(Boolean));

    UI.acts(el, {
      addlib: () => V.libraryPicker(bid, est, paintAll),
      addcond: async () => { let n = 0; for (const c of BD.db.by('conditions', 'bidId', bid.id)) n += await V.addCondToEstimate(bid, c); est = BD.db.get('estimates', est.id); UI.toast(n ? `${n} lines added from the takeoff` : 'Every condition is already priced', n ? 'good' : ''); paintAll(); },
      addblank: async () => { est.lines.push({ id: BD.uid('ln'), group: (bid.trades && BD.ref.TRADE_DIV[bid.trades[0]]) || '01', desc: 'New item', unit: 'EA', qty: 1, waste: 0, mat: 0, labHrs: 0, equip: 0, sub: 0, other: 0 }); await BD.db.put('estimates', est); paintAll(); const ins = el.querySelectorAll('input[data-k="desc"]'); const last = [...ins].find(i => i.value === 'New item'); if (last) { last.focus(); last.select(); } },
      addalt: async () => { const r = await UI.form('Alternate', [{ key: 'name', label: 'Name', required: true, placeholder: 'e.g. Alt 1 - Quartz in lieu of PLAM tops' }, { key: 'type', label: 'Type', type: 'select', options: [['add', 'Add'], ['deduct', 'Deduct']] }, { key: 'desc', label: 'Description', type: 'textarea', rows: 2 }]); if (r) { est.alternates = (est.alternates || []).concat([{ id: BD.uid('al'), name: r.name, type: r.type, desc: r.desc }]); await BD.db.put('estimates', est); paintAll(); } },
      newver: async () => { const e = await V.newEstimateVersion(bid); if (e) BD.go(`#/bid/${bid.id}/estimate/${e.id}`); },
      cmp: () => V.compareEstimates(bid),
      xlsx: () => V.exportEstimate(bid, est),
      lock: async () => { if (!await UI.confirm('Lock estimate', `Lock v${est.version}? Its quantities and prices stay as they are now (the bid record). Make a new version for any later change.`, { ok: 'Lock' })) return; est.status = 'submitted'; est.snapshot = { at: BD.nowIso(), total: C().estimate(est).total, qty: est.lines.map(l => ({ id: l.id, q: C().lineQty(l) })) }; await BD.db.put('estimates', est); BD.log(bid.id, 'estimate', `Estimate v${est.version} locked at ${money(est.snapshot.total)}`); BD.app.render(); },
    });
    paintAll();
    const off = BD.on('takeoff-changed', BD.debounce(() => { if (document.body.contains(el) && !locked) paintTotals(); }, 300));
    return () => off();
  };

  // ---------------------------------------------------------------- picking from the library
  V.libraryPicker = function (bid, est, after) {
    const conds = BD.db.by('conditions', 'bidId', bid.id);
    const body = UI.h(`<div class="lib-pick"><div class="row"><input class="lp-q" placeholder="Search items and assemblies (code, name, division)..."><select class="lp-div"><option value="">All divisions</option>${BD.ref.DIVISIONS.map(d => `<option value="${d[0]}">${d[0]} ${esc(d[1])}</option>`).join('')}</select></div>
      <div class="lp-list"></div><div class="row lp-opts"><label>Quantity <input type="number" step="any" class="lp-qty" value="1"></label><label>or link to condition <select class="lp-cond"><option value="">- none (typed quantity) -</option>${conds.map(c => `<option value="${c.id}">${esc(c.name)}</option>`).join('')}</select></label></div></div>`);
    const list = body.querySelector('.lp-list'), sel = new Set();
    const paint = () => {
      const q = body.querySelector('.lp-q').value.toLowerCase(), dv = body.querySelector('.lp-div').value;
      const items = BD.db.all('library').filter(x => (!dv || x.division === dv) && (!q || (x.code + ' ' + x.name).toLowerCase().includes(q))).sort((a, b) => BD.cmp(a.code, b.code)).slice(0, 300);
      list.innerHTML = items.map(x => `<label class="lp-row ${x.kind}"><input type="checkbox" value="${x.id}" ${sel.has(x.id) ? 'checked' : ''}><code>${esc(x.code)}</code><span>${x.kind === 'assembly' ? '<b>Assembly</b> · ' : ''}${esc(x.name)}</span><small>${esc(x.unit)}</small><small class="num">${x.kind === 'assembly' ? (x.parts || []).length + ' items' : money(BD.num(x.mat) + BD.num(x.labHrs) * BD.settings.get('labor_rate', BD.ref.LABOR_RATE) + BD.num(x.equip) + BD.num(x.sub))}</small></label>`).join('') || '<p class="muted">Nothing found.</p>';
      list.querySelectorAll('input').forEach(i => i.onchange = () => { if (i.checked) sel.add(i.value); else sel.delete(i.value); });
    };
    body.querySelector('.lp-q').addEventListener('input', BD.debounce(paint, 120));
    body.querySelector('.lp-div').onchange = paint;
    paint();
    UI.modal({ title: 'Add from the cost library', wide: true, body, actions: [{ label: 'Cancel' }, { label: 'Add selected', primary: true, fn: async (b) => {
      if (!sel.size) { UI.toast('Tick one or more items.', 'warn'); return false; }
      const cond = BD.db.get('conditions', b.querySelector('.lp-cond').value), qty = BD.num(b.querySelector('.lp-qty').value);
      let n = 0; for (const id of sel) { const ls = V.linesFor(id, cond, qty); est.lines.push(...ls); n += ls.length; }
      await BD.db.put('estimates', est); UI.toast(n + ' lines added', 'good'); after && after();
    } }] });
  };

  // ---------------------------------------------------------------- comparing versions
  V.compareEstimates = function (bid) {
    const all = BD.db.by('estimates', 'bidId', bid.id).sort((a, b) => a.version - b.version);
    if (all.length < 2) return UI.toast('Only one version so far.', 'warn');
    const body = UI.h(`<div><div class="row"><label>From <select class="ca">${all.map((e, i) => `<option value="${e.id}" ${i === all.length - 2 ? 'selected' : ''}>v${e.version} ${esc(e.name || '')}</option>`).join('')}</select></label><label>to <select class="cb">${all.map((e, i) => `<option value="${e.id}" ${i === all.length - 1 ? 'selected' : ''}>v${e.version} ${esc(e.name || '')}</option>`).join('')}</select></label></div><div class="cmp-out"></div></div>`);
    let last = null;
    const run = () => {
      const a = BD.db.get('estimates', body.querySelector('.ca').value), b = BD.db.get('estimates', body.querySelector('.cb').value);
      const d = last = C().diff(a, b);
      body.querySelector('.cmp-out').innerHTML = `<div class="cmp-head"><span>v${a.version}: <b>${money(d.totalA)}</b></span><span>v${b.version}: <b>${money(d.totalB)}</b></span><span class="${d.delta > 0 ? 'up' : d.delta < 0 ? 'down' : ''}">Change: <b>${d.delta >= 0 ? '+' : ''}${money(d.delta)}</b></span></div>
        <div class="tbl-wrap"><table class="tbl"><thead><tr><th></th><th>Div</th><th>Line</th><th class="num">Qty before</th><th class="num">Qty after</th><th class="num">Direct before</th><th class="num">Direct after</th><th class="num">Change</th></tr></thead><tbody>${d.rows.map(x => `<tr><td>${UI.pill(x.kind, x.kind === 'added' ? 'green' : x.kind === 'removed' ? 'red' : 'amber')}</td><td>${esc(x.group)}</td><td>${esc(x.desc)}</td><td class="num">${BD.fmt.num(x.qa, 2)}</td><td class="num">${BD.fmt.num(x.qb, 2)}</td><td class="num">${money(x.ta)}</td><td class="num">${money(x.tb)}</td><td class="num">${(x.tb - x.ta) >= 0 ? '+' : ''}${money(x.tb - x.ta)}</td></tr>`).join('') || '<tr><td colspan="8" class="none">No differences.</td></tr>'}</tbody></table></div>`;
    };
    body.querySelector('.ca').onchange = run; body.querySelector('.cb').onchange = run; run();
    UI.modal({ title: 'Compare estimate versions', wide: true, body, actions: [{ label: 'Export CSV', fn: () => { BD.download(BD.csv([['Change', 'Division', 'Line', 'Qty before', 'Qty after', 'Direct before', 'Direct after', 'Difference']].concat(last.rows.map(x => [x.kind, x.group, x.desc, BD.round(x.qa, 3), BD.round(x.qb, 3), BD.round(x.ta, 2), BD.round(x.tb, 2), BD.round(x.tb - x.ta, 2)]))), bid.name + ' - estimate changes.csv', 'text/csv'); return false; } }, { label: 'Close', primary: true }] });
  };

  // ---------------------------------------------------------------- Excel
  V.estimateFileName = (bid, est) => `${bid.name} - estimate v${est.version}.xlsx`;
  V.exportEstimate = function (bid, est, opts = {}) {
    const r = C().estimate(est), cache = {};
    const head = ['Division', 'Code', 'Description', 'Condition', 'Qty formula', 'Qty', 'Unit', 'Waste %', 'Qty with waste', 'Material /u', 'Material', 'Labor hrs /u', 'Labor hrs', 'Labor', 'Equipment /u', 'Equipment', 'Sub /u', 'Subcontract', 'Total', 'Alternate', 'Allowance'];
    const rows = r.lines.map(x => { const l = x.l, c = l.link && BD.db.get('conditions', l.link.condId), alt = l.alt && (est.alternates || []).find(a => a.id === l.alt); return [l.group, l.code || '', l.desc, c ? c.name : '', l.formula || '', BD.round(lineQtyOf(est, l, cache), 3), l.unit, BD.num(l.waste), BD.round(x.q, 3), BD.num(l.mat), BD.round(x.mat, 2), BD.num(l.labHrs), BD.round(x.labHrs, 2), BD.round(x.lab, 2), BD.num(l.equip), BD.round(x.equip, 2), BD.num(l.sub), BD.round(x.sub, 2), BD.round(x.total, 2), alt ? alt.name : '', l.allowance ? 'yes' : '']; });
    const sum = [['Item', 'Amount'], ['Material', BD.round(r.direct.mat, 2)], ['Labor (' + BD.round(r.direct.labHrs, 1) + ' hrs)', BD.round(r.direct.lab, 2)], ['Equipment', BD.round(r.direct.equip, 2)], ['Subcontract', BD.round(r.direct.sub, 2)], ['Direct total', BD.round(r.direct.total, 2)],
      ['Sales tax ' + r.markups.taxPct + '%', BD.round(r.tax, 2)], ['Escalation ' + r.markups.escalationPct + '%', BD.round(r.escalation, 2)], ['Contingency ' + r.markups.contingencyPct + '%', BD.round(r.contingency, 2)], ['Overhead ' + r.markups.overheadPct + '%', BD.round(r.overhead, 2)], ['Profit ' + r.markups.profitPct + '%', BD.round(r.profit, 2)], ['Insurance ' + r.markups.insurancePct + '%', BD.round(r.insurance, 2)], ['Bond ' + r.markups.bondPct + '%', BD.round(r.bond, 2)], ['BID TOTAL', BD.round(r.total, 2)]]
      .concat(r.alts.map(a => ['Alternate: ' + a.name, BD.round(a.sell, 2)]));
    const div = [['Division', 'Name', 'Direct', 'With markups']].concat(Object.values(r.groups).sort((a, b) => BD.cmp(a.code, b.code)).map(g => [g.code, BD.ref.divName(g.code), BD.round(g.total, 2), BD.round(g.sell, 2)]));
    return BD.xlsx([{ name: 'Estimate', rows: [head].concat(rows) }, { name: 'Summary', rows: sum }, { name: 'By division', rows: div }], V.estimateFileName(bid, est), opts);
  };
})();
