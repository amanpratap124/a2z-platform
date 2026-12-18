/* Settings: company and proposal branding, estimating defaults, vendor compliance requirements, the AI
 * service, data (backup and restore) and the licence. */
(function () {
  'use strict';
  const BD = window.BD, UI = BD.ui, esc = BD.esc, ic = (n, s) => UI.icon(n, s);
  const V = BD.views = BD.views || {};
  const TABS = [['company', 'Company'], ['estimating', 'Estimating'], ['compliance', 'Compliance'], ['ai', 'AI'], ['data', 'Data & backup'], ['about', 'About']];

  V.backup = async function () {
    const busy = UI.busy('Packing every bid, file and estimate...');
    try { const bytes = await BD.db.backup(); BD.download(bytes, `Bidally backup ${BD.todayIso()}.bidally`, 'application/gzip'); UI.toast('Backup saved (' + BD.fmt.bytes(bytes.length) + ')', 'good'); BD.settings.set('last_backup', BD.nowIso()); }
    catch (e) { UI.toast('Backup failed: ' + e.message, 'bad'); } finally { busy.done(); }
  };

  BD.route('settings', (main, parts) => {
    const tab = parts[0] || 'company';
    main.innerHTML = `<div class="page settings"><div class="page-head"><h1>Settings</h1></div><div class="tabs">${TABS.map(([k, l]) => `<a href="#/settings/${k}" class="${tab === k ? 'on' : ''}">${l}</a>`).join('')}</div><div class="set-body card"></div></div>`;
    const el = main.querySelector('.set-body');
    (TAB[tab] || TAB.company)(el);
  });
  const TAB = {};
  TAB.company = function (el) {
    const co = BD.settings.get('company', {});
    el.innerHTML = `<form class="form grid2">
      <div class="fld"><label>Company name</label><input name="name" value="${esc(co.name || '')}"></div>
      <div class="fld"><label>We usually bid as</label><select name="role">${BD.ref.ROLES.map(r => `<option value="${r[0]}" ${co.role === r[0] ? 'selected' : ''}>${r[1]}</option>`).join('')}</select></div>
      <div class="fld full"><label>Address</label><input name="address" value="${esc(co.address || '')}"></div>
      <div class="fld"><label>Phone</label><input name="phone" value="${esc(co.phone || '')}"></div><div class="fld"><label>Email</label><input name="email" value="${esc(co.email || '')}"></div>
      <div class="fld"><label>Website</label><input name="website" value="${esc(co.website || '')}"></div><div class="fld"><label>Contractor license no.</label><input name="license" value="${esc(co.license || '')}"></div>
      <div class="fld full"><label>Our trades</label><div class="checks">${BD.ref.TRADES.map(t => `<label><input type="checkbox" name="trades" value="${esc(t)}" ${(co.trades || []).includes(t) ? 'checked' : ''}> ${esc(t)}</label>`).join('')}</div></div>
      <div class="fld full"><label>Logo (on proposals)</label><div class="row">${co.logo ? `<img src="${esc(co.logo)}" class="logo-prev">` : '<span class="muted small">No logo</span>'}<button type="button" class="btn sm" data-logo>Choose image...</button>${co.logo ? '<button type="button" class="btn sm ghost" data-nologo>Remove</button>' : ''}</div></div>
      <div class="fld full"><label>Standard proposal terms</label><textarea name="terms" rows="4">${esc(co.terms || '')}</textarea></div>
      <div class="full row"><span class="sp"></span><button class="btn primary">Save</button></div></form>`;
    const f = el.querySelector('form');
    f.querySelector('[data-logo]').onclick = async () => { const fl = await BD.pickFiles('image/*', false); if (!fl[0]) return; const url = await new Promise(r => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(fl[0]); }); co.logo = url; BD.settings.set('company', co); TAB.company(el); };
    const nl = f.querySelector('[data-nologo]'); if (nl) nl.onclick = () => { co.logo = ''; BD.settings.set('company', co); TAB.company(el); };
    f.onsubmit = e => { e.preventDefault(); const fd = new FormData(f); Object.assign(co, { name: fd.get('name'), role: fd.get('role'), address: fd.get('address'), phone: fd.get('phone'), email: fd.get('email'), website: fd.get('website'), license: fd.get('license'), terms: fd.get('terms'), trades: fd.getAll('trades') }); BD.settings.set('company', co); UI.toast('Saved', 'good'); };
  };
  TAB.estimating = function (el) {
    const m = BD.settings.get('default_markups', { taxPct: 0, overheadPct: 10, profitPct: 10, contingencyPct: 0, bondPct: 0, insurancePct: 0, escalationPct: 0 });
    const fields = [['taxPct', 'Sales tax on material'], ['escalationPct', 'Escalation'], ['contingencyPct', 'Contingency'], ['overheadPct', 'Overhead'], ['profitPct', 'Profit'], ['insurancePct', 'Insurance'], ['bondPct', 'Bond']];
    el.innerHTML = `<form class="form grid2"><p class="full muted">New estimates start with these. Each estimate can change them.</p>
      <div class="fld"><label>Labor rate ($/hr, burdened)</label><input type="number" step="0.01" name="labor_rate" value="${BD.settings.get('labor_rate', BD.ref.LABOR_RATE)}"></div>
      <div class="fld"><label>Currency</label><select name="currency">${['USD', 'CAD', 'INR', 'GBP', 'EUR', 'AUD'].map(c => `<option ${BD.settings.get('currency', 'USD') === c ? 'selected' : ''}>${c}</option>`).join('')}</select></div>
      ${fields.map(([k, l]) => `<div class="fld"><label>${l} %</label><input type="number" step="0.1" name="${k}" value="${BD.num(m[k])}"></div>`).join('')}
      <div class="full row"><span class="sp"></span><button class="btn primary">Save</button></div></form>`;
    el.querySelector('form').onsubmit = e => { e.preventDefault(); const fd = new FormData(e.target); BD.settings.set('labor_rate', BD.num(fd.get('labor_rate'))); BD.settings.set('currency', fd.get('currency')); const o = {}; fields.forEach(([k]) => o[k] = BD.num(fd.get(k))); BD.settings.set('default_markups', o); UI.toast('Saved', 'good'); };
  };
  TAB.compliance = function (el) {
    const reqs = BD.clone(BD.settings.get('requirements', BD.ref.DEFAULT_REQUIREMENTS));
    const paint = () => {
      el.innerHTML = `<p class="muted">What every subcontractor and supplier must have on file. Vendors are scored against this list, and you are warned before inviting or selecting one who falls short.</p>
        <table class="tbl"><thead><tr><th>Document</th><th>Description</th><th class="num">Minimum limit ($)</th><th class="num">Max EMR</th><th></th></tr></thead><tbody>${reqs.map((r, i) => `<tr><td><select data-i="${i}" data-k="type">${BD.ref.COMPLIANCE_TYPES.map(t => `<option value="${t.id}" ${r.type === t.id ? 'selected' : ''}>${t.label}</option>`).join('')}</select></td><td><input data-i="${i}" data-k="label" value="${esc(r.label)}"></td><td class="num"><input data-i="${i}" data-k="min" type="number" value="${r.min || ''}"></td><td class="num"><input data-i="${i}" data-k="emrMax" type="number" step="0.01" value="${r.emrMax || ''}"></td><td><button class="icon-btn" data-x="${i}">${ic('trash', 16)}</button></td></tr>`).join('')}</tbody></table>
        <div class="row"><button class="btn sm" data-add>${ic('plus', 14)} Requirement</button><button class="btn sm ghost" data-reset>Reset to defaults</button><span class="sp"></span><button class="btn primary" data-save>Save</button></div>`;
      el.querySelectorAll('[data-k]').forEach(inp => inp.onchange = () => { const r = reqs[+inp.dataset.i]; r[inp.dataset.k] = inp.type === 'number' ? BD.num(inp.value) : inp.value; });
      el.querySelectorAll('[data-x]').forEach(b => b.onclick = () => { reqs.splice(+b.dataset.x, 1); paint(); });
      el.querySelector('[data-add]').onclick = () => { reqs.push({ type: 'license', label: 'Contractor license', min: 0 }); paint(); };
      el.querySelector('[data-reset]').onclick = () => { reqs.splice(0, reqs.length, ...BD.clone(BD.ref.DEFAULT_REQUIREMENTS)); paint(); };
      el.querySelector('[data-save]').onclick = () => { BD.settings.set('requirements', reqs); UI.toast('Saved', 'good'); };
    };
    paint();
  };
  TAB.ai = async function (el) {
    el.innerHTML = '<div class="spinner"></div>';
    const GP = await BD.engine.ready;
    const c = GP.ai.config(), P = GP.ai.PROVIDERS;
    el.innerHTML = `<p class="muted">Without an AI service, Bidally still reads every file with its built-in rules (dates, spec sections, sheet register, contract risks, quotes, insurance certificates, revisions). Connect one to add summaries, proposal scope writing and questions about a bid. The same setting is used by Guava PDF's assistant. Your key stays on this computer.</p>
      <form class="form grid2">
        <div class="fld"><label>AI service</label><select name="provider">${Object.entries(P).map(([k, p]) => `<option value="${k}" ${c.provider === k ? 'selected' : ''}>${esc(p.label)}</option>`).join('')}</select></div>
        <div class="fld"><label>API key</label><input type="password" name="key" value="${esc(c.key)}" placeholder="${esc((P[c.provider] || {}).keyHint || '')}"></div>
        <div class="fld"><label>Model</label><input name="model" value="${esc(c.model)}"></div>
        <div class="fld"><label>Address</label><input name="url" value="${esc(c.url)}"></div>
        <label class="chk full"><input type="checkbox" name="on" ${BD.settings.get('ai_on', true) ? 'checked' : ''}> Use the AI service for background work (summaries) as files arrive</label>
        <div class="full row"><span class="test muted small"></span><span class="sp"></span><button type="button" class="btn" data-test>Test</button><button class="btn primary">Save</button></div></form>`;
    const f = el.querySelector('form');
    f.provider.onchange = () => { const p = P[f.provider.value]; f.key.value = GP.settings.get('ai_key_' + f.provider.value, ''); f.model.value = GP.settings.get('ai_model_' + f.provider.value, '') || p.model; f.url.value = GP.settings.get('ai_url_' + f.provider.value, '') || p.url; f.key.placeholder = p.keyHint || ''; };
    const store = () => { const k = f.provider.value; GP.settings.set('ai_provider', k); GP.settings.set('ai_key_' + k, f.key.value.trim()); GP.settings.set('ai_model_' + k, f.model.value.trim()); GP.settings.set('ai_url_' + k, f.url.value.trim()); BD.settings.set('ai_on', f.on.checked); BD.app.paintAI(); };
    f.onsubmit = e => { e.preventDefault(); store(); UI.toast('Saved', 'good'); };
    f.querySelector('[data-test]').onclick = async () => { store(); const t = el.querySelector('.test'); t.textContent = 'Asking...'; try { const a = await BD.ai.llm('Reply with one short sentence.', 'Say hello to a construction estimator.', { max: 60 }); t.textContent = 'Works: ' + a.slice(0, 120); t.className = 'test good small'; } catch (e) { t.textContent = 'Did not work: ' + e.message; t.className = 'test bad small'; } };
  };
  TAB.data = async function (el) {
    let est = null; try { est = navigator.storage && await navigator.storage.estimate(); } catch (e) { }
    const counts = BD.db.RECORDS.map(s => [s, BD.db.all(s).length]);
    el.innerHTML = `<p class="muted">Everything is stored on this computer. Back up regularly: the backup file holds every bid, file, takeoff, estimate, vendor and proposal, and restores on any computer.</p>
      <dl class="dl two">${counts.filter(c => ['bids', 'docs', 'conditions', 'estimates', 'packages', 'vendors', 'proposals', 'library'].includes(c[0])).map(([s, n]) => `<dt>${esc(s)}</dt><dd>${n}</dd>`).join('')}<dt>Storage used</dt><dd>${est ? BD.fmt.bytes(est.usage) + ' of ' + BD.fmt.bytes(est.quota) : '—'}</dd><dt>Last backup</dt><dd>${BD.settings.get('last_backup', '') ? esc(BD.fmt.dateTime(BD.settings.get('last_backup'))) : 'never'}</dd></dl>
      <div class="row"><button class="btn primary" data-b>${ic('download', 16)} Back up now</button><button class="btn" data-r>${ic('upload', 16)} Restore from backup...</button><span class="sp"></span><button class="btn danger" data-w>Erase all data...</button></div>`;
    el.querySelector('[data-b]').onclick = () => V.backup();
    el.querySelector('[data-r]').onclick = async () => {
      const fl = await BD.pickFiles('.bidally', false); if (!fl[0]) return;
      const merge = !await UI.confirm('Restore', 'Replace everything here with the backup? Choose Cancel to add the backup to what is here instead.', { ok: 'Replace' });
      const busy = UI.busy('Restoring...');
      try { await BD.db.restore(await BD.readFile(fl[0]), { merge }); UI.toast('Restored', 'good'); BD.go('#/home'); } catch (e) { UI.toast(e.message, 'bad'); } finally { busy.done(); }
    };
    el.querySelector('[data-w]').onclick = async () => { if (!await UI.confirm('Erase all data', 'Erase every bid, file, estimate, vendor and the cost library on this computer? Make a backup first. This cannot be undone.', { ok: 'Erase everything', danger: true })) return; await BD.db.wipe(); await BD.app.seed(); BD.go('#/home'); };
  };
  TAB.about = function (el) {
    const L = BD.license || {};
    el.innerHTML = `<dl class="dl two"><dt>Bidally</dt><dd>${BD.VERSION}</dd><dt>PDF engine</dt><dd>Guava PDF ${esc((BD.engine.GP && BD.engine.GP.VERSION) || '')} (A2Z Millwork engine on PDFium)</dd><dt>Licensed to</dt><dd>${esc(L.name || '')} ${L.email ? '· ' + esc(L.email) : ''}</dd><dt>Organisation</dt><dd>${esc(L.org || '')}</dd><dt>Licence expires</dt><dd>${esc(L.expires || '—')}</dd></dl>
      <p class="muted small">Copyright © 2020-2026 A2Z Millwork Design LLC. Third-party notices: engine/THIRD-PARTY-NOTICES.txt.</p>`;
  };
})();
