/* Cost library: items (unit costs: material, labor hours, equipment, subcontract, waste) and assemblies
 * (several items per unit of a takeoff condition, with formulas using the condition's height and
 * depth). Import and export as CSV, price escalation by division, back to the starter library. */
(function () {
  'use strict';
  const BD = window.BD, UI = BD.ui, esc = BD.esc, ic = (n, s) => UI.icon(n, s);
  const V = BD.views = BD.views || {};
  const rate = () => BD.settings.get('labor_rate', BD.ref.LABOR_RATE);
  const unitCost = x => x.kind === 'assembly' ? null : BD.num(x.mat) + BD.num(x.labHrs) * rate() + BD.num(x.equip) + BD.num(x.sub);

  BD.route('library', (main) => {
    const f = { q: '', div: '', kind: '' };
    main.innerHTML = `<div class="page"><div class="page-head"><div><h1>Cost library</h1><p class="muted">Unit costs used to price estimates. Starter rates are indicative US averages - replace them with your own costs and quotes.</p></div><span class="sp"></span>
      <input class="filter-in" placeholder="Search code or name..."><select class="f-div"><option value="">All divisions</option>${BD.ref.DIVISIONS.map(d => `<option value="${d[0]}">${d[0]} ${esc(d[1])}</option>`).join('')}</select><select class="f-kind"><option value="">Items & assemblies</option><option value="item">Items</option><option value="assembly">Assemblies</option></select>
      <button class="btn" data-act="more">${ic('more', 16)} More</button><button class="btn" data-act="asm">${ic('plus', 16)} Assembly</button><button class="btn primary" data-act="new">${ic('plus', 16)} Item</button></div><div class="lib-list"></div></div>`;
    const paint = () => {
      const rows = BD.db.all('library').filter(x => (!f.div || x.division === f.div) && (!f.kind || x.kind === f.kind) && (!f.q || (x.code + ' ' + x.name).toLowerCase().includes(f.q)));
      const box = main.querySelector('.lib-list'); box.innerHTML = '';
      box.appendChild(UI.table([
        { key: 'code', label: 'Code', fmt: x => `<code>${esc(x.code)}</code>` },
        { key: 'name', label: 'Name', fmt: x => `${x.kind === 'assembly' ? '<span class="pill blue">Assembly</span> ' : ''}${esc(x.name)}${x.kind === 'assembly' ? `<div class="muted small">${(x.parts || []).map(p => esc(p[0]) + ' × ' + esc(p[1])).join(' · ')}</div>` : ''}` },
        { key: 'division', label: 'Div', fmt: x => esc(x.division || '') },
        { key: 'unit', label: 'Unit' },
        { key: 'mat', label: 'Material', num: true, fmt: x => x.kind === 'assembly' ? '' : BD.fmt.money(x.mat) },
        { key: 'labHrs', label: 'Labor hrs', num: true, fmt: x => x.kind === 'assembly' ? '' : BD.fmt.num(x.labHrs, 3) },
        { key: 'equip', label: 'Equip', num: true, fmt: x => x.kind === 'assembly' ? '' : BD.fmt.money(x.equip) },
        { key: 'sub', label: 'Sub', num: true, fmt: x => x.kind === 'assembly' ? '' : BD.fmt.money(x.sub) },
        { key: 'waste', label: 'Waste', num: true, fmt: x => x.kind === 'assembly' ? '' : (BD.num(x.waste) ? x.waste + '%' : '') },
        { key: 'uc', label: 'Unit cost', num: true, fmt: x => unitCost(x) == null ? '' : `<b>${BD.fmt.money(unitCost(x))}</b>`, sort: x => unitCost(x) || 0 },
      ], rows, { onRow: x => (x.kind === 'assembly' ? V.editAssembly(x) : V.editItem(x)).then(r => r && paint()), sortKey: 'code', empty: 'Nothing matches.' }));
    };
    main.querySelector('.filter-in').addEventListener('input', BD.debounce(e => { f.q = e.target.value.toLowerCase(); paint(); }, 120));
    main.querySelector('.f-div').onchange = e => { f.div = e.target.value; paint(); };
    main.querySelector('.f-kind').onchange = e => { f.kind = e.target.value; paint(); };
    UI.acts(main, {
      new: async () => { if (await V.editItem(null)) paint(); },
      asm: async () => { if (await V.editAssembly(null)) paint(); },
      more: (b) => UI.menu(b, [
        { label: 'Import prices (CSV)...', icon: 'upload', fn: () => V.importLibrary().then(paint) },
        { label: 'Export (CSV)', icon: 'download', fn: () => BD.download(BD.csv([['code', 'name', 'unit', 'division', 'material', 'labor_hours', 'equipment', 'subcontract', 'waste_pct', 'kind', 'parts']].concat(BD.db.all('library').sort((a, b) => BD.cmp(a.code, b.code)).map(x => [x.code, x.name, x.unit, x.division, x.mat || '', x.labHrs || '', x.equip || '', x.sub || '', x.waste || '', x.kind, (x.parts || []).map(p => p[0] + '*' + p[1]).join('; ')]))), 'cost library.csv', 'text/csv') },
        { label: 'Escalate prices by %...', icon: 'chart', fn: async () => { const r = await UI.form('Escalate prices', [{ key: 'pct', label: 'Percent (negative to lower)', type: 'number', required: true, value: 3 }, { key: 'div', label: 'Division', type: 'select', options: [['', 'All divisions']].concat(BD.ref.DIVISIONS.map(d => [d[0], d[0] + ' ' + d[1]])) }, { key: 'what', label: 'Apply to', type: 'checks', options: [['mat', 'Material'], ['sub', 'Subcontract'], ['equip', 'Equipment']], value: ['mat', 'sub', 'equip'] }]); if (!r) return; const k = 1 + BD.num(r.pct) / 100; const list = BD.db.all('library', x => x.kind === 'item' && (!r.div || x.division === r.div)); for (const x of list) for (const w of r.what) x[w] = BD.round(BD.num(x[w]) * k, 4); await BD.db.putMany('library', list); UI.toast(list.length + ' items updated', 'good'); paint(); } },
        { label: 'Add missing starter items', icon: 'library', fn: async () => { const have = new Set(BD.db.all('library').map(x => x.id)); const add = BD.clone(BD.ref.SEED_ITEMS.concat(BD.ref.SEED_ASSEMBLIES)).filter(x => !have.has(x.id)); if (add.length) await BD.db.putMany('library', add); UI.toast(add.length + ' added', 'good'); paint(); } },
      ]),
    });
    paint();
  });

  V.editItem = async function (x) {
    const r = await UI.form(x ? 'Edit item' : 'New cost item', [
      { key: 'code', label: 'Code', value: x ? x.code : '', required: true, placeholder: '09-2900-01' }, { key: 'unit', label: 'Unit', value: x ? x.unit : 'EA', list: ['EA', 'LF', 'SF', 'SY', 'CY', 'LB', 'TON', 'HR', 'LS', 'MO', 'WK'] },
      { key: 'name', label: 'Name', value: x ? x.name : '', required: true, full: true },
      { key: 'division', label: 'Division', type: 'select', options: BD.ref.DIVISIONS.map(d => [d[0], d[0] + ' ' + d[1]]), value: x ? x.division : '09' },
      { key: 'waste', label: 'Waste %', type: 'number', step: 'any', value: x ? x.waste : 0 },
      { key: 'mat', label: 'Material $ / unit', type: 'number', step: 'any', value: x ? x.mat : 0 }, { key: 'labHrs', label: 'Labor hours / unit', type: 'number', step: 'any', value: x ? x.labHrs : 0 },
      { key: 'equip', label: 'Equipment $ / unit', type: 'number', step: 'any', value: x ? x.equip : 0 }, { key: 'sub', label: 'Subcontract $ / unit', type: 'number', step: 'any', value: x ? x.sub : 0 },
      { key: 'source', label: 'Source / note', value: x ? x.source : '', full: true, placeholder: 'e.g. ABC Supply quote 11/2026' },
    ], { wide: true });
    if (!r) return null;
    const it = x || { kind: 'item' };
    Object.assign(it, r, { mat: BD.num(r.mat), labHrs: BD.num(r.labHrs), equip: BD.num(r.equip), sub: BD.num(r.sub), waste: BD.num(r.waste) });
    if (!it.id) it.id = 'it-' + r.code;
    return BD.db.put('library', it);
  };
  V.editAssembly = async function (x) {
    const items = BD.db.all('library', i => i.kind === 'item').sort((a, b) => BD.cmp(a.code, b.code));
    const parts = x ? BD.clone(x.parts || []) : [];
    const body = UI.h(`<div class="form"><div class="grid2"><div class="fld"><label>Code</label><input name="code" value="${esc(x ? x.code : 'ASM-')}"></div><div class="fld"><label>Per unit of condition</label><input name="unit" value="${esc(x ? x.unit : 'LF')}"></div>
      <div class="fld full"><label>Name</label><input name="name" value="${esc(x ? x.name : '')}"></div><div class="fld"><label>Division</label><select name="division">${BD.ref.DIVISIONS.map(d => `<option value="${d[0]}" ${x && x.division === d[0] ? 'selected' : ''}>${d[0]} ${esc(d[1])}</option>`).join('')}</select></div></div>
      <h4>Items per unit</h4><p class="muted small">Quantity of each item for one unit of the condition: a number, or a formula with H (height, ft) and D (depth, ft). E.g. a wall measured in LF with gypsum board both sides: <code>H*2</code> SF per LF.</p><div class="parts"></div>
      <div class="row"><select class="np-item">${items.map(i => `<option value="${esc(i.code)}">${esc(i.code)} ${esc(i.name)} (${esc(i.unit)})</option>`).join('')}</select><input class="np-f" value="1" style="width:90px"><button type="button" class="btn sm" data-add>Add</button></div></div>`);
    const paint = () => { body.querySelector('.parts').innerHTML = parts.map((p, i) => { const it = items.find(z => z.code === p[0]); return `<div class="asm-part"><code>${esc(p[0])}</code><span>${esc(it ? it.name : '?')} <small>${esc(it ? it.unit : '')}</small></span><input value="${esc(p[1])}" data-i="${i}"><button type="button" class="icon-btn" data-x="${i}">${ic('close', 14)}</button></div>`; }).join('') || '<p class="muted small">No items yet.</p>'; body.querySelectorAll('.parts input').forEach(inp => inp.onchange = () => { parts[+inp.dataset.i][1] = inp.value; }); body.querySelectorAll('[data-x]').forEach(b => b.onclick = () => { parts.splice(+b.dataset.x, 1); paint(); }); };
    body.querySelector('[data-add]').onclick = () => { parts.push([body.querySelector('.np-item').value, body.querySelector('.np-f').value || '1']); paint(); };
    paint();
    return new Promise(res => UI.modal({ title: x ? 'Edit assembly' : 'New assembly', wide: true, body, onClose: () => res(null), actions: [{ label: 'Cancel' }, { label: 'Save', primary: true, fn: async (b) => {
      const a = x || { kind: 'assembly' };
      Object.assign(a, { code: b.querySelector('[name=code]').value.trim(), unit: b.querySelector('[name=unit]').value.trim(), name: b.querySelector('[name=name]').value.trim(), division: b.querySelector('[name=division]').value, parts });
      if (!a.name || !a.code) { UI.toast('Code and name are needed', 'warn'); return false; }
      if (!a.id) a.id = 'as-' + a.code;
      res(await BD.db.put('library', a));
    } }] }));
  };
  V.importLibrary = async function () {
    const fl = await BD.pickFiles('.csv,text/csv', false); if (!fl[0]) return;
    const rows = BD.parseCsv(await fl[0].text()); if (rows.length < 2) return UI.toast('No rows found.', 'warn');
    const h = rows[0].map(x => x.toLowerCase().replace(/[^a-z]/g, '')), col = (...n) => h.findIndex(x => n.includes(x));
    const c = { code: col('code', 'itemcode', 'id'), name: col('name', 'description', 'item'), unit: col('unit', 'uom'), div: col('division', 'div', 'csi'), mat: col('material', 'mat', 'materialcost'), lab: col('laborhours', 'labhrs', 'hours', 'laborhrs'), eq: col('equipment', 'equip'), sub: col('subcontract', 'sub'), w: col('wastepct', 'waste') };
    if (c.code < 0 || c.name < 0) return UI.toast('The CSV needs at least "code" and "name" columns.', 'warn');
    const list = [];
    for (const r of rows.slice(1)) {
      const code = (r[c.code] || '').trim(); if (!code) continue;
      const ex = BD.db.all('library').find(x => x.code === code);
      list.push(Object.assign(ex || { id: 'it-' + code, kind: 'item' }, { code, name: r[c.name] || code, unit: c.unit >= 0 ? r[c.unit] : (ex && ex.unit) || 'EA', division: c.div >= 0 ? String(r[c.div]).slice(0, 2).padStart(2, '0') : (ex && ex.division) || code.slice(0, 2), mat: c.mat >= 0 ? BD.num(r[c.mat]) : 0, labHrs: c.lab >= 0 ? BD.num(r[c.lab]) : 0, equip: c.eq >= 0 ? BD.num(r[c.eq]) : 0, sub: c.sub >= 0 ? BD.num(r[c.sub]) : 0, waste: c.w >= 0 ? BD.num(r[c.w]) : 0, source: 'Imported ' + BD.todayIso() + ' from ' + fl[0].name }));
    }
    await BD.db.putMany('library', list);
    UI.toast(list.length + ' items imported or updated', 'good');
  };
})();
