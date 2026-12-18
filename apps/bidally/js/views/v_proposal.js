/* Proposal: the bid document that goes to the client, built from the estimate. Three themes with the
 * company logo, scope written from the estimate (rules, or the AI service when connected), inclusions,
 * exclusions (including what the chosen subs exclude), clarifications, alternates, price shown as a
 * lump sum, by division or by line; versions kept; PDF, print and Word. */
(function () {
  'use strict';
  const BD = window.BD, UI = BD.ui, esc = BD.esc, ic = (n, s) => UI.icon(n, s);
  const V = BD.views = BD.views || {};
  const money = v => BD.fmt.money(v);

  const snapshot = (est) => {
    const r = BD.calc.estimate(est);
    return { at: BD.nowIso(), estimateId: est.id, estVersion: est.version, total: r.total, groups: Object.values(r.groups).map(g => ({ code: g.code, name: BD.ref.divName(g.code), sell: g.sell })), alts: r.alts.map(a => ({ name: a.name, desc: a.desc, sell: a.sell, type: a.type })), lines: r.lines.filter(x => !x.l.alt && !x.l.excluded).map(x => ({ group: x.l.group, desc: x.l.desc, qty: x.qty, unit: x.l.unit, sell: x.total * r.factor })) };
  };
  const docsBasis = bid => BD.db.by('docs', 'bidId', bid.id).filter(d => { const v = V.latest(d); return ['drawings', 'specs', 'addendum', 'itb'].includes(v.type); }).map(d => { const v = V.latest(d); return `${d.name}${d.versions.length > 1 ? ' (v' + v.v + ')' : ''}${v.sheets && v.sheets.length ? ', sheets ' + v.sheets[0].number + (v.sheets.length > 1 ? ' to ' + v.sheets[v.sheets.length - 1].number : '') : ''}, dated ${BD.fmt.date(v.uploadedAt)}`; });

  V.createProposal = async function (bid, from) {
    const est = BD.ai.currentEstimate(bid.id);
    if (!est) { UI.toast('Make the estimate first.', 'warn'); return null; }
    const co = BD.settings.get('company', {});
    const prev = from || BD.db.by('proposals', 'bidId', bid.id).sort((a, b) => b.version - a.version)[0];
    const busy = UI.busy(BD.ai.enabled() ? `Writing the scope with ${BD.ai.label()}...` : 'Writing the scope...');
    let scope;
    try { scope = prev ? { inclusions: prev.inclusions, exclusions: prev.exclusions, clarifications: prev.clarifications, source: prev.scopeSource } : await BD.ai.draftScope(bid, est); } finally { busy.done(); }
    const p = {
      bidId: bid.id, version: prev ? prev.version + 1 : 1, status: 'draft', theme: prev ? prev.theme : BD.settings.get('proposal_theme', 'modern'),
      title: prev ? prev.title : 'Proposal', number: `${bid.number || 'P'}-P${prev ? prev.version + 1 : 1}`, date: BD.todayIso(),
      to: prev ? prev.to : { company: bid.client && bid.client.company || '', contact: bid.client && bid.client.contact || '', email: bid.client && bid.client.email || '', address: '' },
      intro: prev ? prev.intro : `${co.name || 'We'} ${co.name ? 'is' : 'are'} pleased to submit this proposal for ${bid.name}${bid.location ? ', ' + bid.location : ''}. Our price covers the scope below, based on the documents listed.`,
      priceMode: prev ? prev.priceMode : 'lump', showAlternates: true, inclusions: scope.inclusions, exclusions: scope.exclusions, clarifications: scope.clarifications, scopeSource: scope.source,
      schedule: prev ? prev.schedule : '', validDays: prev ? prev.validDays : 30, terms: prev ? prev.terms : (co.terms || ''), basis: docsBasis(bid), signature: true,
      snapshot: snapshot(est),
    };
    const saved = await BD.db.put('proposals', p);
    BD.log(bid.id, 'proposal', `Proposal v${p.version} drafted (${money(p.snapshot.total)})`);
    return saved;
  };

  V.tab_proposal = async function (el, bid, sub) {
    const all = BD.db.by('proposals', 'bidId', bid.id).sort((a, b) => b.version - a.version);
    let p = (sub[0] && BD.db.get('proposals', sub[0])) || all[0];
    if (!p) {
      const est = BD.ai.currentEstimate(bid.id);
      el.innerHTML = `<div class="page">${UI.empty('proposal', 'No proposal yet', est ? `Build the proposal from estimate v${est.version} (${money(BD.calc.estimate(est).total)}). The scope is written from your estimate lines${BD.ai.enabled() ? ' by ' + BD.ai.label() : ''}; you edit it before it goes out.` : 'Finish the estimate first; the proposal is built from it.', est ? `<button class="btn primary" data-act="make">${ic('proposal', 16)} Build the proposal</button>` : `<a class="btn" href="#/bid/${bid.id}/estimate">Go to Estimate</a>`)}</div>`;
      UI.acts(el, { make: async () => { const np = await V.createProposal(bid); if (np) BD.go(`#/bid/${bid.id}/proposal/${np.id}`); } });
      return;
    }
    const locked = p.status !== 'draft';
    const est = BD.ai.currentEstimate(bid.id), nowTotal = est ? BD.calc.estimate(est).total : 0;
    const stale = est && (est.id !== p.snapshot.estimateId || Math.abs(nowTotal - p.snapshot.total) > 0.5);
    el.innerHTML = `<div class="prop">
      <div class="est-bar"><select class="ver-sel">${all.map(x => `<option value="${x.id}" ${x.id === p.id ? 'selected' : ''}>v${x.version} · ${esc(x.status)} · ${money(x.snapshot.total)}</option>`).join('')}</select>
        ${UI.pill({ draft: 'Draft', sent: 'Sent', accepted: 'Accepted', declined: 'Declined' }[p.status], { draft: 'grey', sent: 'violet', accepted: 'green', declined: 'red' }[p.status])}
        <span class="sp"></span>
        ${locked ? '' : `<button class="btn sm" data-act="redraft">${ic('ai', 14)} Rewrite scope</button>`}<button class="btn sm" data-act="newver">${ic('revision', 14)} New version</button>
        <button class="btn sm" data-act="email" title="Send from Outlook with the proposal attached">${ic('mail', 14)} Email</button><button class="btn sm" data-act="docx">${ic('download', 14)} Word</button><button class="btn sm" data-act="pdf">${ic('download', 14)} PDF / print</button>
        ${p.status === 'draft' ? `<button class="btn sm primary" data-act="sent">${ic('send', 14)} Mark as sent</button>` : p.status === 'sent' ? `<button class="btn sm primary" data-act="accepted">${ic('check', 14)} Accepted</button>` : ''}</div>
      ${stale && !locked ? `<div class="bn">${ic('warn', 15)} The estimate changed since this proposal was priced (${money(p.snapshot.total)} → ${money(nowTotal)}). <button class="btn sm" data-act="refresh">Use current price</button></div>` : ''}
      <div class="prop-body"><form class="prop-form form"></form><div class="prop-prev"><div class="paper"></div></div></div></div>`;
    el.querySelector('.ver-sel').onchange = e => BD.go(`#/bid/${bid.id}/proposal/${e.target.value}`);
    const form = el.querySelector('.prop-form');
    const ta = (k, rows = 6) => `<textarea data-k="${k}" rows="${rows}" ${locked ? 'readonly' : ''}>${esc((p[k] || []).join('\n'))}</textarea>`;
    form.innerHTML = `<h4>Look</h4><div class="themes">${BD.ref.THEMES.map(t => `<label class="theme ${p.theme === t.id ? 'on' : ''}"><input type="radio" name="theme" value="${t.id}" ${p.theme === t.id ? 'checked' : ''} ${locked ? 'disabled' : ''}><span class="sw" style="background:${t.accent}"></span><b>${t.label}</b><small>${t.desc}</small></label>`).join('')}</div>
      <h4>Heading</h4><div class="grid2"><div class="fld"><label>Title</label><input data-f="title" value="${esc(p.title)}"></div><div class="fld"><label>Number</label><input data-f="number" value="${esc(p.number)}"></div>
      <div class="fld"><label>Date</label><input type="date" data-f="date" value="${esc(p.date)}"></div><div class="fld"><label>Valid for (days)</label><input type="number" data-f="validDays" value="${esc(p.validDays)}"></div>
      <div class="fld"><label>To (company)</label><input data-t="company" value="${esc(p.to.company)}"></div><div class="fld"><label>Attention</label><input data-t="contact" value="${esc(p.to.contact)}"></div><div class="fld"><label>Email</label><input data-t="email" type="email" value="${esc(p.to.email || (bid.client && bid.client.email) || '')}"></div>
      <div class="fld full"><label>Address</label><input data-t="address" value="${esc(p.to.address || '')}"></div></div>
      <div class="fld"><label>Introduction</label><textarea data-f="intro" rows="3">${esc(p.intro)}</textarea></div>
      <h4>Price</h4><div class="seg wide">${[['lump', 'Lump sum'], ['division', 'By division'], ['lines', 'By line']].map(([k, l]) => `<label><input type="radio" name="pm" value="${k}" ${p.priceMode === k ? 'checked' : ''} ${locked ? 'disabled' : ''}> ${l}</label>`).join('')}</div>
      <label class="chk"><input type="checkbox" data-b="showAlternates" ${p.showAlternates ? 'checked' : ''} ${locked ? 'disabled' : ''}> Show alternates</label><label class="chk"><input type="checkbox" data-b="signature" ${p.signature ? 'checked' : ''} ${locked ? 'disabled' : ''}> Acceptance signature block</label>
      <h4>Scope <small class="muted">one item per line${p.scopeSource ? ' · written by ' + esc(p.scopeSource) : ''}</small></h4>
      <div class="fld"><label>Inclusions</label>${ta('inclusions', 9)}</div><div class="fld"><label>Exclusions</label>${ta('exclusions', 8)}</div><div class="fld"><label>Clarifications</label>${ta('clarifications', 5)}</div>
      <div class="fld"><label>Based on these documents</label>${ta('basis', 4)}</div>
      <div class="fld"><label>Schedule</label><textarea data-f="schedule" rows="2" placeholder="e.g. 6 weeks after approved shop drawings">${esc(p.schedule || '')}</textarea></div>
      <div class="fld"><label>Terms</label><textarea data-f="terms" rows="3">${esc(p.terms || '')}</textarea></div>`;
    if (locked) form.querySelectorAll('input,textarea').forEach(i => i.setAttribute('readonly', ''));
    const save = BD.debounce(() => BD.db.put('proposals', p), 400);
    const prev = () => { el.querySelector('.paper').innerHTML = V.proposalHtml(bid, p); el.querySelector('.paper').className = 'paper theme-' + p.theme; };
    form.addEventListener('input', e => {
      if (locked) return;
      const t = e.target;
      if (t.dataset.f) p[t.dataset.f] = t.dataset.f === 'validDays' ? BD.num(t.value) : t.value;
      else if (t.dataset.t) p.to[t.dataset.t] = t.value;
      else if (t.dataset.k) p[t.dataset.k] = t.value.split('\n').map(s => s.trim()).filter(Boolean);
      else if (t.dataset.b) p[t.dataset.b] = t.checked;
      else if (t.name === 'theme') { p.theme = t.value; BD.settings.set('proposal_theme', t.value); form.querySelectorAll('.theme').forEach(x => x.classList.toggle('on', x.querySelector('input').checked)); }
      else if (t.name === 'pm') p.priceMode = t.value;
      save(); prev();
    });
    prev();
    const acts = {
      redraft: async () => { const busy = UI.busy('Writing the scope...'); try { const s = await BD.ai.draftScope(bid, BD.db.get('estimates', p.snapshot.estimateId) || est); Object.assign(p, { inclusions: s.inclusions, exclusions: s.exclusions, clarifications: s.clarifications, scopeSource: s.source }); if (s.aiError) UI.toast('AI service: ' + s.aiError + ' (rules used)', 'warn'); } finally { busy.done(); } await BD.db.put('proposals', p); V.tab_proposal(el, bid, [p.id]); },
      refresh: async () => { p.snapshot = snapshot(est); p.basis = docsBasis(bid); await BD.db.put('proposals', p); V.tab_proposal(el, bid, [p.id]); BD.app.paintBidBar(); },
      newver: async () => { const np = await V.createProposal(bid, p); if (np) BD.go(`#/bid/${bid.id}/proposal/${np.id}`); },
      pdf: () => V.printProposal(bid, p),
      docx: () => V.proposalDocx(bid, p),
      sent: async () => {
        if (!await UI.confirm('Mark as sent', `Lock proposal v${p.version} at ${money(p.snapshot.total)} as sent to ${p.to.company || 'the client'}? The estimate version it was priced from is locked too.`, { ok: 'Mark as sent' })) return;
        p.status = 'sent'; p.sentAt = BD.nowIso(); await BD.db.put('proposals', p);
        const e = BD.db.get('estimates', p.snapshot.estimateId); if (e && e.status !== 'submitted') { e.status = 'submitted'; e.snapshot = { at: BD.nowIso(), total: BD.calc.estimate(e).total, qty: e.lines.map(l => ({ id: l.id, q: BD.calc.lineQty(l) })) }; await BD.db.put('estimates', e); }
        BD.log(bid.id, 'proposal', `Proposal v${p.version} sent: ${money(p.snapshot.total)}`);
        if (BD.ref.OPEN.includes(bid.status)) await BD.app.setStatus(bid, 'submitted'); else BD.app.render();
      },
      accepted: async () => { p.status = 'accepted'; await BD.db.put('proposals', p); BD.log(bid.id, 'proposal', `Proposal v${p.version} accepted`); await BD.app.setStatus(bid, 'won'); },
      email: async () => {
        if (!BD.apps.m365.connected()) { if (await UI.confirm('Connect Outlook', 'Connect Microsoft 365 in Apps to email proposals from your mailbox with the file attached.', { ok: 'Open Apps' })) BD.go('#/apps/outlook'); return; }
        const busy = UI.busy('Making the proposal file...');
        let att = [];
        try {
          const pdf = await V.proposalPdfBytes(bid, p);
          att = pdf ? [{ name: V.proposalFileName(bid, p, 'pdf'), bytes: pdf }] : [{ name: V.proposalFileName(bid, p, 'docx'), bytes: await V.proposalDocx(bid, p, { bytes: true }) }];
        } finally { busy.done(); }
        const co = BD.settings.get('company', {}), who = (p.to.contact || (bid.client && bid.client.contact) || '').split(' ')[0];
        const ok = await V.compose({ title: 'Email the proposal', bidId: bid.id, to: [p.to.email || (bid.client && bid.client.email) || ''].filter(Boolean), subject: `${p.title} ${p.number} - ${bid.name}`,
          text: `Hello${who ? ' ' + who : ''},\n\nPlease find attached our ${p.title.toLowerCase()} for ${bid.name}: ${money(p.snapshot.total)}.\n\nThe proposal lists what is included, excluded and our clarifications. Let me know if you have any questions.\n\nThank you,\n${BD.user()}\n${co.name || ''}${co.phone ? '\n' + co.phone : ''}`,
          attachments: att, note: att[0].name.endsWith('.docx') ? 'Attached as a Word file. The desktop app attaches a PDF.' : '' });
        if (ok && p.status === 'draft' && await UI.confirm('Proposal emailed', `Mark proposal v${p.version} as sent? It and its estimate version are locked as the bid record.`, { ok: 'Mark as sent' })) {
          p.status = 'sent'; p.sentAt = BD.nowIso(); await BD.db.put('proposals', p);
          const e = BD.db.get('estimates', p.snapshot.estimateId); if (e && e.status !== 'submitted') { e.status = 'submitted'; e.snapshot = { at: BD.nowIso(), total: BD.calc.estimate(e).total, qty: e.lines.map(l => ({ id: l.id, q: BD.calc.lineQty(l) })) }; await BD.db.put('estimates', e); }
          BD.log(bid.id, 'proposal', `Proposal v${p.version} emailed and sent: ${money(p.snapshot.total)}`);
          if (BD.ref.OPEN.includes(bid.status)) await BD.app.setStatus(bid, 'submitted'); else BD.app.render();
        }
      },
    };
    UI.acts(el, acts);
  };

  /** The proposal as HTML (preview, print and PDF all use this). */
  V.proposalHtml = function (bid, p) {
    const co = BD.settings.get('company', {}), s = p.snapshot || { total: 0, groups: [], alts: [], lines: [] };
    const valid = p.date && p.validDays ? BD.fmt.date(new Date(new Date(p.date + 'T00:00:00').getTime() + p.validDays * 86400000).toISOString().slice(0, 10)) : '';
    const list = (arr, cls = '') => arr && arr.length ? `<ul class="${cls}">${arr.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : '<p class="muted">None.</p>';
    let price = '';
    if (p.priceMode === 'division') price = `<table class="pt"><tbody>${s.groups.slice().sort((a, b) => BD.cmp(a.code, b.code)).map(g => `<tr><td>${esc(g.code)} ${esc(g.name)}</td><td class="num">${money(g.sell)}</td></tr>`).join('')}</tbody><tfoot><tr><td>Total</td><td class="num">${money(s.total)}</td></tr></tfoot></table>`;
    else if (p.priceMode === 'lines') price = `<table class="pt"><thead><tr><th>Item</th><th class="num">Qty</th><th>Unit</th><th class="num">Amount</th></tr></thead><tbody>${s.lines.map(l => `<tr><td>${esc(l.desc)}</td><td class="num">${BD.fmt.num(l.qty, 1)}</td><td>${esc(l.unit || '')}</td><td class="num">${money(l.sell)}</td></tr>`).join('')}</tbody><tfoot><tr><td colspan="3">Total</td><td class="num">${money(s.total)}</td></tr></tfoot></table>`;
    const alts = p.showAlternates && s.alts.length ? `<h3>Alternates</h3><table class="pt"><tbody>${s.alts.map(a => `<tr><td><b>${esc(a.name)}</b>${a.desc ? '<br><small>' + esc(a.desc) + '</small>' : ''}</td><td class="num">${a.sell < 0 ? 'Deduct ' + money(-a.sell) : 'Add ' + money(a.sell)}</td></tr>`).join('')}</tbody></table>` : '';
    return `<div class="pp">
      <header class="pp-head">${co.logo ? `<img class="pp-logo" src="${esc(co.logo)}" alt="">` : `<div class="pp-name">${esc(co.name || '')}</div>`}<div class="pp-co">${esc(co.name || '')}<br>${esc(co.address || '')}<br>${esc([co.phone, co.email].filter(Boolean).join(' · '))}${co.license ? '<br>License ' + esc(co.license) : ''}</div></header>
      <div class="pp-title"><h1>${esc(p.title)}</h1><div class="pp-meta"><span>No. <b>${esc(p.number)}</b></span><span>Date <b>${esc(BD.fmt.date(p.date))}</b></span>${valid ? `<span>Valid until <b>${esc(valid)}</b></span>` : ''}</div></div>
      <div class="pp-to"><div><small>Prepared for</small><b>${esc(p.to.company)}</b>${p.to.contact ? '<br>Attn: ' + esc(p.to.contact) : ''}${p.to.address ? '<br>' + esc(p.to.address) : ''}</div><div><small>Project</small><b>${esc(bid.name)}</b>${bid.location ? '<br>' + esc(bid.location) : ''}</div></div>
      <p>${esc(p.intro)}</p>
      <div class="pp-total"><small>${p.priceMode === 'lump' ? 'Lump sum price' : 'Total price'}</small><b>${money(s.total)}</b></div>
      ${price}${alts}
      <h3>Inclusions</h3>${list(p.inclusions)}
      <h3>Exclusions</h3>${list(p.exclusions)}
      <h3>Clarifications</h3>${list(p.clarifications)}
      ${p.basis && p.basis.length ? `<h3>Based on</h3>${list(p.basis, 'small')}` : ''}
      ${p.schedule ? `<h3>Schedule</h3><p>${esc(p.schedule)}</p>` : ''}
      ${p.terms ? `<h3>Terms</h3><p class="small">${esc(p.terms).replace(/\n/g, '<br>')}</p>` : ''}
      ${p.signature ? `<div class="pp-sign"><div><span></span><small>${esc(co.name || '')} - ${esc(BD.user())}</small></div><div><span></span><small>Accepted by ${esc(p.to.company)} - name, title, date</small></div></div>` : ''}
      <footer class="pp-foot">${esc(co.name || '')} · Proposal ${esc(p.number)} v${p.version}</footer></div>`;
  };
  V.proposalDoc = function (bid, p) {
    const css = document.querySelector('link[href*="proposal.css"]');
    return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(p.title)} ${esc(p.number)}</title><link rel="stylesheet" href="${css ? css.href : 'css/proposal.css'}"></head><body class="print"><div class="paper theme-${esc(p.theme)}">${V.proposalHtml(bid, p)}</div></body></html>`;
  };
  V.printProposal = async function (bid, p) {
    const html = V.proposalDoc(bid, p);
    const name = `${bid.name} - ${p.title} ${p.number} v${p.version}.pdf`;
    if (BD.host && BD.host.printToPdf) {
      try { const bytes = await BD.host.printToPdf(html); BD.download(bytes, name, 'application/pdf'); return; } catch (e) { console.warn(e); }
    }
    const f = document.createElement('iframe'); f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
    document.body.appendChild(f);
    f.contentDocument.open(); f.contentDocument.write(html); f.contentDocument.close();
    setTimeout(() => { try { f.contentWindow.focus(); f.contentWindow.print(); } catch (e) { } setTimeout(() => f.remove(), 60000); }, 500);
  };
  V.proposalFileName = (bid, p, ext) => `${bid.name} - ${p.title} ${p.number} v${p.version}.${ext}`;
  /** The proposal as PDF bytes (desktop app) or null when only the print dialog is available. */
  V.proposalPdfBytes = async function (bid, p) {
    if (!(BD.host && BD.host.printToPdf)) return null;
    try { return await BD.host.printToPdf(V.proposalDoc(bid, p)); } catch (e) { console.warn(e); return null; }
  };
  V.proposalDocx = async function (bid, p, opts = {}) {
    const GP = await BD.engine.ready, co = BD.settings.get('company', {}), s = p.snapshot;
    const blocks = [{ p: `${co.name || ''} · ${co.address || ''} · ${co.phone || ''}` }, { p: `No. ${p.number} · ${BD.fmt.date(p.date)} · Valid ${p.validDays} days` }, { p: `Prepared for: ${p.to.company}${p.to.contact ? ', Attn: ' + p.to.contact : ''}` }, { p: `Project: ${bid.name}${bid.location ? ', ' + bid.location : ''}` }, { p: p.intro }, { h: 'Price' }];
    if (p.priceMode === 'division') blocks.push({ head: ['Division', 'Amount'], rows: s.groups.map(g => [g.code + ' ' + g.name, money(g.sell)]).concat([['Total', money(s.total)]]) });
    else if (p.priceMode === 'lines') blocks.push({ head: ['Item', 'Qty', 'Unit', 'Amount'], rows: s.lines.map(l => [l.desc, BD.fmt.num(l.qty, 1), l.unit || '', money(l.sell)]).concat([['Total', '', '', money(s.total)]]) });
    else blocks.push({ p: 'Lump sum: ' + money(s.total) });
    if (p.showAlternates && s.alts.length) { blocks.push({ h: 'Alternates' }); blocks.push({ head: ['Alternate', 'Amount'], rows: s.alts.map(a => [a.name, (a.sell < 0 ? 'Deduct ' : 'Add ') + money(Math.abs(a.sell))]) }); }
    for (const [h, k] of [['Inclusions', 'inclusions'], ['Exclusions', 'exclusions'], ['Clarifications', 'clarifications'], ['Based on', 'basis']]) if ((p[k] || []).length) { blocks.push({ h }); p[k].forEach(x => blocks.push({ p: '• ' + x })); }
    if (p.schedule) blocks.push({ h: 'Schedule' }, { p: p.schedule });
    if (p.terms) blocks.push({ h: 'Terms' }, { p: p.terms });
    if (p.signature) blocks.push({ h: 'Acceptance' }, { p: 'Accepted by: ______________________   Name / title: ______________________   Date: __________' });
    const bytes = new Uint8Array(await GP.exporter.bytes(GP.reports.docx(`${p.title} - ${bid.name}`, blocks)));
    if (opts.bytes) return bytes;
    BD.download(bytes, V.proposalFileName(bid, p, 'docx'), 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
    return bytes;
  };
})();
