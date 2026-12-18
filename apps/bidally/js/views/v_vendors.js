/* Vendors: the subcontractor and supplier directory, prequalification and compliance (insurance
 * certificates read automatically, expiry tracking, requirements scored), and each vendor's bid history. */
(function () {
  'use strict';
  const BD = window.BD, UI = BD.ui, esc = BD.esc, ic = (n, s) => UI.icon(n, s);
  const V = BD.views = BD.views || {};

  const history = v => {
    const out = { invited: 0, quoted: 0, selected: 0, amount: 0 };
    for (const p of BD.db.all('packages')) {
      if ((p.invites || []).some(i => i.vendorId === v.id)) out.invited++;
      const q = (p.quotes || []).filter(x => x.vendorId === v.id); if (q.length) out.quoted++;
      if (q.some(x => x.id === p.selectedQuoteId)) { out.selected++; out.amount += BD.num(q.find(x => x.id === p.selectedQuoteId).amount); }
    }
    return out;
  };

  BD.route('vendors', (main) => {
    const f = { q: '', trade: '', comp: '' };
    main.innerHTML = `<div class="page"><div class="page-head"><div><h1>Vendors</h1><p class="muted">Subcontractors and suppliers: contacts, trades, prequalification, insurance and compliance.</p></div><span class="sp"></span>
      <input class="filter-in" placeholder="Search company, trade, contact..."><select class="f-trade"><option value="">All trades</option>${BD.ref.TRADES.map(t => `<option>${esc(t)}</option>`).join('')}</select>
      <select class="f-comp"><option value="">Any compliance</option><option value="compliant">Compliant</option><option value="expiring">Expiring</option><option value="non-compliant">Not compliant</option><option value="pending">No documents</option></select>
      <button class="btn" data-act="imp">${ic('upload', 16)} Import CSV</button><button class="btn" data-act="exp">${ic('download', 16)} Export</button><button class="btn primary" data-act="new">${ic('plus', 16)} New vendor</button></div><div class="v-list"></div></div>`;
    const paint = () => {
      const vs = BD.db.all('vendors').map(v => Object.assign({ v }, { c: BD.calc.compliance(v), h: history(v) })).filter(({ v, c }) =>
        (!f.q || [v.company, (v.trades || []).join(' '), v.region, (v.contacts || []).map(x => x.name + ' ' + x.email).join(' ')].join(' ').toLowerCase().includes(f.q)) &&
        (!f.trade || (v.trades || []).includes(f.trade)) && (!f.comp || c.status === f.comp));
      const box = main.querySelector('.v-list'); box.innerHTML = '';
      if (!BD.db.all('vendors').length) { box.innerHTML = UI.empty('vendors', 'No vendors yet', 'Add the subcontractors and suppliers you invite to bid, or import them from a spreadsheet (CSV: company, trade, contact, email, phone, region).'); return; }
      box.appendChild(UI.table([
        { key: 'company', label: 'Company', fmt: x => `<b>${esc(x.v.company)}</b>${(x.v.diversity || []).map(d => ` <span class="tag">${esc(d)}</span>`).join('')}<div class="muted small">${esc(((x.v.contacts || [])[0] || {}).name || '')}</div>`, sort: x => x.v.company },
        { key: 'trades', label: 'Trades', fmt: x => esc((x.v.trades || []).join(', ')), sort: x => (x.v.trades || [])[0] || '' },
        { key: 'region', label: 'Region', fmt: x => esc(x.v.region || ''), sort: x => x.v.region || '' },
        { key: 'comp', label: 'Compliance', fmt: x => `${V.compPill(x.v)} <small class="muted">${x.c.score}%</small>`, sort: x => x.c.score },
        { key: 'rating', label: 'Rating', fmt: x => x.v.rating ? '★'.repeat(x.v.rating) + '<span class="muted">' + '★'.repeat(5 - x.v.rating) + '</span>' : '', sort: x => x.v.rating || 0 },
        { key: 'hist', label: 'Invited / quoted / selected', fmt: x => `${x.h.invited} / ${x.h.quoted} / ${x.h.selected}`, sort: x => x.h.selected },
      ], vs, { onRow: x => BD.go('#/vendor/' + x.v.id), sortKey: 'company', empty: 'No vendors match.' }));
    };
    main.querySelector('.filter-in').addEventListener('input', BD.debounce(e => { f.q = e.target.value.toLowerCase(); paint(); }, 120));
    main.querySelector('.f-trade').onchange = e => { f.trade = e.target.value; paint(); };
    main.querySelector('.f-comp').onchange = e => { f.comp = e.target.value; paint(); };
    UI.acts(main, {
      new: async () => { const v = await V.editVendor(null); if (v) BD.go('#/vendor/' + v.id); },
      imp: async () => {
        const fl = await BD.pickFiles('.csv,text/csv', false); if (!fl[0]) return;
        const rows = BD.parseCsv(await fl[0].text()); if (rows.length < 2) return UI.toast('No rows found.', 'warn');
        const h = rows[0].map(x => x.toLowerCase().trim()), col = (...n) => h.findIndex(x => n.some(k => x.includes(k)));
        const ci = col('company', 'name', 'vendor'), ti = col('trade'), ni = col('contact'), ei = col('email'), pi = col('phone'), ri = col('region', 'city', 'state');
        let n = 0;
        for (const r of rows.slice(1)) {
          const company = (r[ci] || '').trim(); if (!company) continue;
          if (BD.db.all('vendors').some(v => v.company.toLowerCase() === company.toLowerCase())) continue;
          await BD.db.put('vendors', { company, trades: ti >= 0 ? String(r[ti] || '').split(/[;|]/).map(s => s.trim()).filter(Boolean) : [], region: ri >= 0 ? r[ri] : '', contacts: [{ name: ni >= 0 ? r[ni] : '', email: ei >= 0 ? r[ei] : '', phone: pi >= 0 ? r[pi] : '', primary: true }], status: 'active' }); n++;
        }
        UI.toast(n + ' vendors imported', 'good'); paint();
      },
      exp: () => BD.download(BD.csv([['Company', 'Trades', 'Region', 'Contact', 'Email', 'Phone', 'Compliance %', 'Diversity', 'Rating']].concat(BD.db.all('vendors').map(v => { const c = (v.contacts || [])[0] || {}; return [v.company, (v.trades || []).join('; '), v.region || '', c.name || '', c.email || '', c.phone || '', BD.calc.compliance(v).score, (v.diversity || []).join('; '), v.rating || '']; }))), 'vendors.csv', 'text/csv'),
    });
    paint();
  });

  V.editVendor = async function (v) {
    const c = v && (v.contacts || [])[0] || {};
    const r = await UI.form(v ? 'Edit vendor' : 'New vendor', [
      { key: 'company', label: 'Company', value: v ? v.company : '', required: true }, { key: 'region', label: 'Region / city', value: v ? v.region : '' },
      { key: 'name', label: 'Main contact', value: c.name }, { key: 'email', label: 'Email', type: 'email', value: c.email },
      { key: 'phone', label: 'Phone', value: c.phone }, { key: 'website', label: 'Website', value: v ? v.website : '' },
      { key: 'address', label: 'Address', value: v ? v.address : '', full: true },
      { key: 'kind', label: 'Type', type: 'select', options: ['Subcontractor', 'Supplier', 'Manufacturer', 'Consultant'], value: v ? v.kind : 'Subcontractor' },
      { key: 'union', label: 'Labor', type: 'select', options: ['', 'Union', 'Open shop', 'Both'], value: v ? v.union : '' },
      { key: 'trades', label: 'Trades', type: 'checks', options: BD.ref.TRADES, value: v ? v.trades : [] },
      { key: 'diversity', label: 'Certifications', type: 'checks', options: BD.ref.DIVERSITY, value: v ? v.diversity : [] },
      { key: 'notes', label: 'Notes', type: 'textarea', value: v ? v.notes : '' },
    ], { wide: true });
    if (!r) return null;
    v = v || { contacts: [], status: 'active' };
    Object.assign(v, { company: r.company, region: r.region, website: r.website, address: r.address, kind: r.kind, union: r.union, trades: r.trades, diversity: r.diversity, notes: r.notes });
    v.contacts = v.contacts || [];
    if (v.contacts[0]) Object.assign(v.contacts[0], { name: r.name, email: r.email, phone: r.phone }); else v.contacts.push({ name: r.name, email: r.email, phone: r.phone, primary: true });
    return BD.db.put('vendors', v);
  };

  BD.route('vendor', (main, parts) => {
    const v = BD.db.get('vendors', parts[0]);
    if (!v) { main.innerHTML = UI.empty('vendors', 'Vendor not found', ''); return; }
    const c = BD.calc.compliance(v), h = history(v), pq = v.prequal || {};
    const docs = BD.db.by('compliance', 'vendorId', v.id).sort((a, b) => BD.cmp(b.expires || '', a.expires || ''));
    main.innerHTML = `<div class="page">
      <div class="dd-head"><a href="#/vendors" class="back">${ic('back', 18)}</a><h2>${esc(v.company)}</h2>${V.compPill(v)}<span class="stars-ro" title="Rating">${[1, 2, 3, 4, 5].map(n => `<button class="${(v.rating || 0) >= n ? 'on' : ''}" data-r="${n}">★</button>`).join('')}</span><span class="sp"></span>
        <button class="btn" data-act="req">${ic('mail', 16)} Request documents</button><button class="btn" data-act="edit">${ic('edit', 16)} Edit</button><button class="btn ${v.blocked ? 'primary' : 'danger'}" data-act="block">${v.blocked ? 'Unblock' : 'Block'}</button></div>
      <div class="cols"><div class="col-main">
        <section class="card"><div class="card-head"><h3>${ic('shield', 18)} Compliance <small class="muted">${c.score}% of your requirements</small></h3><span class="sp"></span><a href="#/settings/compliance" class="small">Requirements ›</a></div>
          <div class="reqs">${c.items.map(i => `<div class="req ${i.ok ? (i.warn ? 'warn' : 'ok') : 'bad'}">${ic(i.ok ? 'check' : 'warn', 16)}<span>${esc(i.req.label)}</span><small>${esc(i.why)}</small></div>`).join('') || '<p class="muted small">No requirements set.</p>'}</div></section>
        <section class="card"><div class="card-head"><h3>${ic('file', 18)} Documents</h3><span class="sp"></span><button class="btn sm primary" data-act="adddoc">${ic('upload', 14)} Add document</button></div><div class="cdocs"></div>
          <p class="muted small">Drop an insurance certificate (ACORD 25) PDF: its expiry date and limits are read for you.</p></section>
        <section class="card"><div class="card-head"><h3>${ic('star', 18)} Prequalification</h3><span class="sp"></span><button class="btn sm" data-act="pq">${ic('edit', 14)} ${v.prequal ? 'Update' : 'Fill in'}</button></div>
          <dl class="dl two">${[['years', 'Years in business'], ['revenue', 'Annual revenue'], ['bondSingle', 'Bonding - single'], ['bondAgg', 'Bonding - aggregate'], ['emr', 'EMR'], ['largest', 'Largest project'], ['employees', 'Employees'], ['approvedLimit', 'Approved up to'], ['approvedBy', 'Approved by'], ['expires', 'Prequal expires']].map(([k, l]) => `<dt>${l}</dt><dd>${pq[k] ? esc(/revenue|bond|largest|approvedLimit/.test(k) ? BD.fmt.k(pq[k]) : /expires/.test(k) ? BD.fmt.date(pq[k]) : pq[k]) : '<span class="muted">—</span>'}</dd>`).join('')}</dl></section>
      </div><div class="col-side">
        <section class="card"><div class="card-head"><h3>${ic('vendors', 18)} Details</h3></div><dl class="dl">
          <dt>Type</dt><dd>${esc(v.kind || '—')}</dd><dt>Trades</dt><dd>${(v.trades || []).map(t => `<span class="tag">${esc(t)}</span>`).join(' ') || '—'}</dd><dt>Region</dt><dd>${esc(v.region || '—')}</dd>
          ${(v.contacts || []).map(x => `<dt>Contact</dt><dd>${esc(x.name || '')}<br>${x.email ? `<a href="mailto:${esc(x.email)}">${esc(x.email)}</a>` : ''}<br>${esc(x.phone || '')}</dd>`).join('')}
          <dt>Website</dt><dd>${v.website ? `<a href="${esc(/^https?:/.test(v.website) ? v.website : 'https://' + v.website)}" target="_blank" rel="noopener">${esc(v.website)}</a>` : '—'}</dd><dt>Labor</dt><dd>${esc(v.union || '—')}</dd><dt>Certifications</dt><dd>${(v.diversity || []).join(', ') || '—'}</dd><dt>Notes</dt><dd>${esc(v.notes || '—')}</dd></dl></section>
        <section class="card"><div class="card-head"><h3>${ic('chart', 18)} Bid history</h3></div><dl class="dl"><dt>Invited</dt><dd>${h.invited} packages</dd><dt>Quoted</dt><dd>${h.quoted}</dd><dt>Selected</dt><dd>${h.selected} · ${BD.fmt.k(h.amount)}</dd><dt>Hit rate</dt><dd>${h.quoted ? BD.fmt.pct(h.selected / h.quoted * 100, 0) : '—'}</dd></dl></section>
      </div></div></div>`;
    const box = main.querySelector('.cdocs');
    box.appendChild(UI.table([
      { key: 'type', label: 'Document', fmt: d => `<b>${esc(BD.ref.compType(d.type).label)}</b><div class="muted small">${esc(d.name || '')}</div>` },
      { key: 'issued', label: 'Issued', fmt: d => esc(BD.fmt.date(d.issued)) },
      { key: 'expires', label: 'Expires', fmt: d => esc(BD.fmt.date(d.expires)) },
      { key: 'limit', label: 'Limit', num: true, fmt: d => d.limit ? BD.fmt.k(d.limit) : d.emr ? 'EMR ' + d.emr : '' },
      { key: 'st', label: 'Status', fmt: d => { const s = BD.calc.docStatus(d); return UI.pill({ valid: 'Valid', expiring: 'Expiring', expired: 'Expired', review: 'Check dates' }[s], { valid: 'green', expiring: 'amber', expired: 'red', review: 'grey' }[s]); } },
      { key: 'x', label: '', fmt: d => `${d.blobId ? `<button class="icon-btn" data-open="${d.id}" title="Download">${ic('download', 16)}</button>` : ''}<button class="icon-btn" data-edit="${d.id}" title="Edit">${ic('edit', 16)}</button><button class="icon-btn" data-del="${d.id}" title="Delete">${ic('trash', 16)}</button>` },
    ], docs, { empty: 'No documents yet.' }));
    box.querySelectorAll('[data-open]').forEach(b => b.onclick = async () => { const d = BD.db.get('compliance', b.dataset.open); BD.download(await BD.db.getBlob(d.blobId), d.name || 'document.pdf'); });
    box.querySelectorAll('[data-edit]').forEach(b => b.onclick = async () => { if (await V.editCompDoc(v, BD.db.get('compliance', b.dataset.edit))) BD.app.render(); });
    box.querySelectorAll('[data-del]').forEach(b => b.onclick = async () => { const d = BD.db.get('compliance', b.dataset.del); if (await UI.confirm('Delete document', 'Delete ' + BD.ref.compType(d.type).label + '?', { ok: 'Delete', danger: true })) { await BD.db.delBlob(d.blobId); await BD.db.del('compliance', d.id); BD.app.render(); } });
    UI.dropZone(main.querySelector('.cdocs').closest('.card'), async fl => { for (const f of fl) await V.compDocFromFile(v, f); BD.app.render(); });
    main.querySelectorAll('.stars-ro button').forEach(b => b.onclick = async () => { v.rating = +b.dataset.r; await BD.db.put('vendors', v); BD.app.render(); });
    UI.acts(main, {
      edit: async () => { if (await V.editVendor(v)) BD.app.render(); },
      block: async () => { if (!v.blocked) { const r = await UI.form('Block vendor', [{ key: 'why', label: 'Reason', required: true }]); if (!r) return; v.blockReason = r.why; } v.blocked = !v.blocked; await BD.db.put('vendors', v); BD.app.render(); },
      adddoc: async () => { const fl = await BD.pickFiles('', true); if (fl.length) { for (const f of fl) await V.compDocFromFile(v, f); } else await V.editCompDoc(v, null); BD.app.render(); },
      pq: async () => {
        const r = await UI.form('Prequalification', [
          { key: 'years', label: 'Years in business', type: 'number', value: pq.years }, { key: 'employees', label: 'Employees', type: 'number', value: pq.employees },
          { key: 'revenue', label: 'Annual revenue ($)', type: 'number', value: pq.revenue }, { key: 'largest', label: 'Largest project ($)', type: 'number', value: pq.largest },
          { key: 'bondSingle', label: 'Bonding capacity - single ($)', type: 'number', value: pq.bondSingle }, { key: 'bondAgg', label: 'Bonding capacity - aggregate ($)', type: 'number', value: pq.bondAgg },
          { key: 'emr', label: 'EMR', type: 'number', step: '0.01', value: pq.emr }, { key: 'osha', label: 'OSHA recordables (3 yrs)', type: 'number', value: pq.osha },
          { key: 'refs', label: 'References', type: 'textarea', value: pq.refs },
          { key: 'approvedLimit', label: 'Approved up to ($ per project)', type: 'number', value: pq.approvedLimit }, { key: 'approvedBy', label: 'Approved by', value: pq.approvedBy || BD.user() },
          { key: 'expires', label: 'Prequalification expires', type: 'date', value: pq.expires },
        ], { wide: true });
        if (!r) return;
        v.prequal = Object.assign({}, pq, r, { updatedAt: BD.nowIso() });
        if (r.emr && !BD.db.by('compliance', 'vendorId', v.id).some(d => d.type === 'safety')) await BD.db.put('compliance', { vendorId: v.id, type: 'safety', emr: BD.num(r.emr), issued: BD.todayIso(), expires: r.expires || '', name: 'EMR from prequalification' });
        await BD.db.put('vendors', v); BD.app.render();
      },
      req: () => {
        const miss = c.items.filter(i => !i.ok || i.warn);
        const co = BD.settings.get('company', {}), to = ((v.contacts || [])[0] || {}).email || '';
        const body = `Hello,\n\nTo keep ${v.company} active on our bidders list, please send:\n\n${miss.map(i => '- ' + i.req.label + ' (' + i.why + ')').join('\n') || '- updated insurance certificates'}\n\nCertificates should name ${co.name || 'us'} as certificate holder.\n\nThank you,\n${BD.user()}\n${co.name || ''}`;
        if (V.useOutlook()) { V.compose({ title: 'Request documents', to: to ? [to] : [], subject: 'Documents needed - ' + v.company, text: body }); return; }
        location.href = `mailto:${encodeURIComponent(to)}?subject=${encodeURIComponent('Documents needed - ' + v.company)}&body=${encodeURIComponent(body)}`;
      },
    });
  });
  /** A compliance document from a file: an insurance certificate is read (expiry, limits). */
  V.compDocFromFile = async function (v, file) {
    const bytes = await BD.readFile(file);
    const blobId = await BD.db.putBlob(bytes);
    let guess = { type: 'other', name: file.name };
    if (bytes[0] === 0x25) {
      try {
        const a = await BD.engine.analyze(bytes, file.name);
        const text = a.texts.join('\n');
        if (BD.ai.classify(file.name, a) === 'coi' || /INSURANCE/i.test(text)) {
          const c = BD.ai.parseCOI(text);
          guess = { type: c.glEach ? 'coi_gl' : c.auto ? 'coi_auto' : c.wc ? 'coi_wc' : 'coi_gl', expires: c.expires, issued: c.issued, limit: c.glEach || c.auto || '', name: file.name, insurer: c.insured, read: c };
          // one certificate usually covers several policies: file the others too
          const extra = [];
          if (c.glEach && c.auto) extra.push({ type: 'coi_auto', limit: c.auto });
          if (c.umbrella) extra.push({ type: 'coi_umb', limit: c.umbrella });
          if (c.wc && (c.glEach || c.auto)) extra.push({ type: 'coi_wc', limit: 0 });
          for (const x of extra) await BD.db.put('compliance', Object.assign({ vendorId: v.id, blobId, name: file.name, issued: c.issued, expires: c.expires, auto: true }, x));
        } else if (/W-?9|Request for Taxpayer/i.test(text)) guess = { type: 'w9', name: file.name, issued: BD.todayIso() };
        else if (/license/i.test(text)) guess = { type: 'license', name: file.name };
      } catch (e) { console.warn(e); }
    }
    guess.blobId = blobId;
    return V.editCompDoc(v, null, guess);
  };
  V.editCompDoc = async function (v, d, guess) {
    const g = d || guess || {};
    const r = await UI.form(d ? 'Edit document' : 'Compliance document', [
      { key: 'type', label: 'Type', type: 'select', options: BD.ref.COMPLIANCE_TYPES.map(t => [t.id, t.label]), value: g.type || 'coi_gl' },
      { key: 'name', label: 'Name / description', value: g.name || '' },
      { key: 'issued', label: 'Issued / effective', type: 'date', value: g.issued || '' }, { key: 'expires', label: 'Expires', type: 'date', value: g.expires || '' },
      { key: 'limit', label: 'Limit (insurance, $)', type: 'number', value: g.limit || '' }, { key: 'emr', label: 'EMR (safety)', type: 'number', step: '0.01', value: g.emr || '' },
      { key: 'notes', label: 'Notes', type: 'textarea', rows: 2, value: g.notes || (guess && guess.read ? `Read from certificate: GL ${BD.fmt.k(guess.read.glEach)} / ${BD.fmt.k(guess.read.glAgg)}, auto ${BD.fmt.k(guess.read.auto)}, umbrella ${BD.fmt.k(guess.read.umbrella)}${guess.read.wc ? ', WC' : ''}` : '') },
    ], { intro: guess && guess.read ? 'Read from the certificate - check the dates and limits before saving.' : '' });
    if (!r) { if (!d && guess && guess.blobId && !BD.db.all('compliance', x => x.blobId === guess.blobId).length) await BD.db.delBlob(guess.blobId); return null; }
    const rec = d || { vendorId: v.id, blobId: g.blobId || null };
    Object.assign(rec, { type: r.type, name: r.name, issued: r.issued, expires: r.expires, limit: BD.num(r.limit) || '', emr: BD.num(r.emr) || '', notes: r.notes });
    return BD.db.put('compliance', rec);
  };
})();
