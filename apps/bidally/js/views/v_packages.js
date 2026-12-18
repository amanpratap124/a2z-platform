/* Subs & quotes: bid packages by trade, inviting subcontractors and suppliers (with their compliance
 * shown), tracking coverage, collecting quotes, leveling them against a scope checklist with plugs,
 * and carrying the chosen number into the estimate. */
(function () {
  'use strict';
  const BD = window.BD, UI = BD.ui, esc = BD.esc, ic = (n, s) => UI.icon(n, s);
  const V = BD.views = BD.views || {};
  const money = v => BD.fmt.money(v, { cents: false });
  const INV = [['invited', 'Invited', 'grey'], ['viewed', 'Viewed', 'blue'], ['bidding', 'Will bid', 'amber'], ['declined', 'Declined', 'red'], ['submitted', 'Quote in', 'green'], ['none', 'No response', 'muted']];
  const invPill = s => { const x = INV.find(i => i[0] === s) || INV[0]; return UI.pill(x[1], x[2]); };
  V.compPill = v => { const c = BD.calc.compliance(v); const t = { compliant: ['Compliant', 'green'], expiring: ['Expiring', 'amber'], 'non-compliant': ['Not compliant', 'red'], pending: ['No documents', 'grey'], blocked: ['Blocked', 'red'] }[c.status]; return `<span class="pill ${t[1]}" title="${c.score}% of requirements met">${t[0]}</span>`; };

  V.tab_packages = function (el, bid, sub) {
    if (sub[0]) return V.packageDetail(el, bid, BD.db.get('packages', sub[0]));
    const pks = BD.db.by('packages', 'bidId', bid.id).sort((a, b) => BD.cmp(a.division || a.name, b.division || b.name));
    el.innerHTML = `<div class="page"><div class="page-head"><div><h2>Subs & quotes</h2><p class="muted">One package per trade you buy out. Invite bidders, track who is bidding, level their quotes and carry the number into the estimate.</p></div><span class="sp"></span>
      <button class="btn" data-act="fromtrades">${ic('ai', 16)} Packages from trades</button><button class="btn primary" data-act="new">${ic('plus', 16)} New package</button></div><div class="pk-grid"></div></div>`;
    const grid = el.querySelector('.pk-grid');
    grid.innerHTML = pks.length ? pks.map(p => {
      const inv = p.invites || [], lv = BD.calc.leveling(p), sel = (p.quotes || []).find(q => q.id === p.selectedQuoteId), sv = sel && BD.db.get('vendors', sel.vendorId);
      return `<a class="pk-card" href="#/bid/${bid.id}/packages/${p.id}"><div class="pk-h"><b>${esc(p.name)}</b>${p.division ? `<small>Div ${esc(p.division)}</small>` : ''}</div>
        <div class="cov">${INV.map(([k, l, t]) => { const n = inv.filter(i => i.status === k).length; return n ? `<span class="pill ${t}">${n} ${l.toLowerCase()}</span>` : ''; }).join('') || '<span class="muted small">No bidders invited</span>'}</div>
        <dl class="dl small"><dt>Quotes</dt><dd>${(p.quotes || []).length}</dd><dt>Low leveled</dt><dd>${lv[0] ? money(lv[0].leveled) : '—'}</dd><dt>Spread</dt><dd>${lv.length > 1 ? BD.fmt.pct((lv[lv.length - 1].leveled - lv[0].leveled) / lv[0].leveled * 100, 0) : '—'}</dd><dt>Selected</dt><dd>${sv ? esc(sv.company) : '—'}</dd><dt>Due</dt><dd>${p.due ? esc(BD.fmt.date(p.due)) : '—'}</dd></dl></a>`;
    }).join('') : UI.empty('vendors', 'No bid packages yet', 'Make one per trade you will buy from subcontractors or suppliers, or create them from the bid\'s trades.');
    UI.acts(el, {
      new: async () => { const p = await V.editPackage(bid, null); if (p) BD.go(`#/bid/${bid.id}/packages/${p.id}`); },
      fromtrades: async () => {
        const trades = (bid.trades || []).filter(t => !pks.some(p => p.trade === t));
        if (!trades.length) return UI.toast('Every trade on this bid has a package. Add trades in Overview.', 'warn');
        for (const t of trades) await BD.db.put('packages', V.pkgDefaults(bid, t));
        UI.toast(trades.length + ' packages created', 'good'); BD.app.render();
      },
    });
  };
  V.pkgDefaults = (bid, trade) => ({ bidId: bid.id, name: trade, trade, division: BD.ref.TRADE_DIV[trade] || '', due: bid.dates && bid.dates.bidDue ? new Date(new Date(bid.dates.bidDue).getTime() - 2 * 86400000).toISOString().slice(0, 10) : '', scopeText: '', scope: [{ text: 'Furnish and install per plans and specifications', plug: 0 }, { text: 'Taxes included', plug: 0 }, { text: 'Freight / delivery to site', plug: 0 }, { text: 'Shop drawings and submittals', plug: 0 }], invites: [], quotes: [], docs: [] });
  V.editPackage = async function (bid, p) {
    const r = await UI.form(p ? 'Edit package' : 'New bid package', [
      { key: 'trade', label: 'Trade', type: 'select', options: BD.ref.TRADES, value: p ? p.trade : (bid.trades || [])[0] },
      { key: 'name', label: 'Package name', value: p ? p.name : '', placeholder: 'Leave empty to use the trade name' },
      { key: 'due', label: 'Quotes due', type: 'date', value: p ? p.due : '' },
      { key: 'scopeText', label: 'Scope of work (sent with the invitation)', type: 'textarea', value: p ? p.scopeText : '' },
    ], { wide: true });
    if (!r) return null;
    p = p || V.pkgDefaults(bid, r.trade);
    Object.assign(p, { trade: r.trade, name: r.name || r.trade, division: BD.ref.TRADE_DIV[r.trade] || p.division, due: r.due, scopeText: r.scopeText });
    return BD.db.put('packages', p);
  };

  V.packageDetail = function (el, bid, p) {
    if (!p) { el.innerHTML = UI.empty('vendors', 'Package not found', ''); return; }
    p.invites = p.invites || []; p.quotes = p.quotes || []; p.scope = p.scope || [];
    const save = () => BD.db.put('packages', p);
    el.innerHTML = `<div class="page pkg">
      <div class="dd-head"><a href="#/bid/${bid.id}/packages" class="back">${ic('back', 18)}</a><h2>${esc(p.name)}</h2>${p.division ? UI.pill('Div ' + p.division, 'grey') : ''}<span class="muted">${p.due ? 'Quotes due ' + esc(BD.fmt.date(p.due)) : ''}</span><span class="sp"></span>
        <button class="btn" data-act="edit">${ic('edit', 16)} Edit</button><button class="btn danger" data-act="del">${ic('trash', 16)}</button></div>
      ${p.scopeText ? `<p class="scope-text">${esc(p.scopeText)}</p>` : ''}
      <section class="card"><div class="card-head"><h3>${ic('vendors', 18)} Bidders</h3><span class="sp"></span><button class="btn sm" data-act="email">${ic('mail', 14)} Email invitation</button><button class="btn sm primary" data-act="invite">${ic('plus', 14)} Invite</button></div><div class="inv"></div></section>
      <section class="card"><div class="card-head"><h3>${ic('compare', 18)} Quotes & leveling</h3><span class="sp"></span><button class="btn sm" data-act="addscope">${ic('plus', 14)} Scope item</button><button class="btn sm primary" data-act="addquote">${ic('plus', 14)} Add quote</button></div><div class="lvl"></div>
        <p class="muted small">Tick what each quote includes. Anything a quote leaves out is priced at the scope item's plug, so every number is compared on the same scope. The lowest leveled quote is highlighted.</p></section></div>`;
    const paintInv = () => {
      const box = el.querySelector('.inv');
      if (!p.invites.length) { box.innerHTML = `<p class="muted small">Invite subcontractors or suppliers from your vendor list. Their compliance status is shown before you invite them.</p>`; return; }
      box.innerHTML = `<table class="tbl"><thead><tr><th>Company</th><th>Compliance</th><th>Contact</th><th>Status</th><th>Invited</th><th>Last touch</th><th></th></tr></thead><tbody>${p.invites.map((i, k) => { const v = BD.db.get('vendors', i.vendorId); if (!v) return ''; const c = (v.contacts || [])[0] || {}; return `<tr><td><a href="#/vendor/${v.id}"><b>${esc(v.company)}</b></a>${v.diversity && v.diversity.length ? ' ' + v.diversity.map(d => `<span class="tag">${esc(d)}</span>`).join('') : ''}</td><td>${V.compPill(v)}</td><td>${esc(c.name || '')}<br><small class="muted">${esc(c.email || '')}</small></td><td><select data-st="${k}">${INV.map(([s, l]) => `<option value="${s}" ${i.status === s ? 'selected' : ''}>${l}</option>`).join('')}</select></td><td><small>${esc(BD.fmt.date(i.invitedAt))}</small></td><td><small>${esc(i.lastTouch ? BD.fmt.ago(i.lastTouch) : '')}</small>${i.note ? `<br><small class="muted">${esc(i.note)}</small>` : ''}</td><td><button class="icon-btn" data-im="${k}">${ic('more', 16)}</button></td></tr>`; }).join('')}</tbody></table>`;
      box.querySelectorAll('[data-st]').forEach(s => s.onchange = async () => { const i = p.invites[+s.dataset.st]; i.status = s.value; i.lastTouch = BD.nowIso(); await save(); paintInv(); });
      box.querySelectorAll('[data-im]').forEach(b => b.onclick = () => { const i = p.invites[+b.dataset.im], v = BD.db.get('vendors', i.vendorId); UI.menu(b, [
        { label: 'Log a follow-up...', icon: 'edit', fn: async () => { const r = await UI.form('Follow-up', [{ key: 'n', label: 'Note', value: i.note || '', placeholder: 'Called, will send quote Friday' }]); if (r) { i.note = r.n; i.lastTouch = BD.nowIso(); await save(); paintInv(); } } },
        { label: 'Email this bidder', icon: 'mail', fn: () => V.mailInvite(bid, p, [v]) },
        { label: 'Add their quote...', icon: 'plus', fn: () => V.addQuote(bid, p, v, null, () => { paintInv(); paintLvl(); }) },
        '-', { label: 'Remove from package', icon: 'trash', danger: true, fn: async () => { p.invites.splice(+b.dataset.im, 1); await save(); paintInv(); } }]); });
    };
    const paintLvl = () => {
      const box = el.querySelector('.lvl');
      if (!p.quotes.length) { box.innerHTML = `<p class="muted small">No quotes yet. Add one by hand, or open a quote PDF in Documents: its total and exclusions are read for you.</p>`; return; }
      const lv = BD.calc.leveling(p), low = lv[0] && lv[0].q.id;
      const qs = p.quotes;
      const cols = qs.map(q => ({ q, v: BD.db.get('vendors', q.vendorId), L: BD.calc.level(p, q) }));
      box.innerHTML = `<div class="tbl-wrap"><table class="lvl-tbl"><thead><tr><th>Scope</th><th class="num">Plug</th>${cols.map(c => `<th class="${c.q.id === low ? 'low' : ''} ${c.q.id === p.selectedQuoteId ? 'sel' : ''}"><b>${esc(c.v ? c.v.company : '?')}</b><br><small>${c.v ? V.compPill(c.v) : ''}</small></th>`).join('')}</tr></thead><tbody>
        <tr class="base"><td><b>Base quote</b></td><td></td>${cols.map(c => `<td class="num"><input class="n" data-amt="${c.q.id}" value="${BD.num(c.q.amount) || ''}"></td>`).join('')}</tr>
        ${p.scope.map((s, i) => `<tr><td><input class="t" data-sc="${i}" value="${esc(s.text)}"></td><td class="num"><input class="n" data-plug="${i}" value="${BD.num(s.plug) || ''}"></td>${cols.map(c => { const st = (c.q.scope || {})[i] || ''; return `<td class="cell ${st}"><select data-cell="${c.q.id}|${i}"><option value="">?</option><option value="included" ${st === 'included' ? 'selected' : ''}>✓ Included</option><option value="excluded" ${st === 'excluded' ? 'selected' : ''}>✗ Excluded</option></select></td>`; }).join('')}</tr>`).join('')}
        <tr><td>Adjustments</td><td></td>${cols.map(c => `<td class="num"><button class="btn xs ghost" data-adj="${c.q.id}">${BD.sum(c.q.adjustments || [], a => a.amount) ? money(BD.sum(c.q.adjustments, a => a.amount)) : '+ add'}</button></td>`).join('')}</tr>
        <tr><td>Their exclusions</td><td></td>${cols.map(c => `<td class="small">${(c.q.exclusions || []).slice(0, 6).map(x => `<div>• ${esc(x)}</div>`).join('') || '<span class="muted">none listed</span>'}</td>`).join('')}</tr>
        <tr class="tot"><td><b>Leveled total</b></td><td></td>${cols.map(c => `<td class="num ${c.q.id === low ? 'low' : ''}"><b>${money(c.L.leveled)}</b>${c.L.plugs ? `<br><small class="muted">incl. ${money(c.L.plugs)} plugs</small>` : ''}</td>`).join('')}</tr>
        <tr><td></td><td></td>${cols.map(c => `<td><button class="btn xs ${c.q.id === p.selectedQuoteId ? 'primary' : ''}" data-pick="${c.q.id}">${c.q.id === p.selectedQuoteId ? '✓ Selected' : 'Select'}</button> <button class="icon-btn" data-qm="${c.q.id}">${ic('more', 14)}</button></td>`).join('')}</tr>
      </tbody></table></div>`;
      box.querySelectorAll('[data-amt]').forEach(i => i.onchange = async () => { p.quotes.find(q => q.id === i.dataset.amt).amount = BD.num(i.value); await save(); paintLvl(); });
      box.querySelectorAll('[data-sc]').forEach(i => i.onchange = async () => { p.scope[+i.dataset.sc].text = i.value; await save(); });
      box.querySelectorAll('[data-plug]').forEach(i => i.onchange = async () => { p.scope[+i.dataset.plug].plug = BD.num(i.value); await save(); paintLvl(); });
      box.querySelectorAll('[data-cell]').forEach(s => s.onchange = async () => { const [qid, i] = s.dataset.cell.split('|'); const q = p.quotes.find(x => x.id === qid); q.scope = q.scope || {}; q.scope[i] = s.value; await save(); paintLvl(); });
      box.querySelectorAll('[data-adj]').forEach(b => b.onclick = async () => { const q = p.quotes.find(x => x.id === b.dataset.adj); const r = await UI.form('Adjustment', [{ key: 'd', label: 'What for', required: true, placeholder: 'e.g. Add 2nd shift, deduct bond' }, { key: 'a', label: 'Amount (negative to deduct)', type: 'number', required: true }]); if (r) { q.adjustments = (q.adjustments || []).concat([{ desc: r.d, amount: BD.num(r.a) }]); await save(); paintLvl(); } });
      box.querySelectorAll('[data-pick]').forEach(b => b.onclick = async () => { p.selectedQuoteId = b.dataset.pick; await save(); await V.carryToEstimate(bid, p); paintLvl(); });
      box.querySelectorAll('[data-qm]').forEach(b => b.onclick = () => { const q = p.quotes.find(x => x.id === b.dataset.qm); UI.menu(b, [
        q.docId ? { label: 'Open quote file', icon: 'file', fn: () => BD.go(`#/bid/${bid.id}/docs/${q.docId}`) } : null,
        { label: 'Edit exclusions...', icon: 'edit', fn: async () => { const r = await UI.form('Exclusions', [{ key: 'x', label: 'One per line', type: 'textarea', rows: 8, value: (q.exclusions || []).join('\n') }]); if (r) { q.exclusions = r.x.split('\n').map(s => s.trim()).filter(Boolean); await save(); paintLvl(); } } },
        '-', { label: 'Remove quote', icon: 'trash', danger: true, fn: async () => { p.quotes = p.quotes.filter(x => x !== q); if (p.selectedQuoteId === q.id) p.selectedQuoteId = null; await save(); paintLvl(); } }].filter(Boolean)); });
    };
    paintInv(); paintLvl();
    UI.acts(el, {
      edit: async () => { await V.editPackage(bid, p); V.packageDetail(el, bid, p); },
      del: async () => { if (await UI.confirm('Delete package', `Delete "${p.name}" with its invitations and quotes?`, { ok: 'Delete', danger: true })) { await BD.db.del('packages', p.id); BD.go(`#/bid/${bid.id}/packages`); } },
      invite: () => V.inviteVendors(bid, p, () => paintInv()),
      email: () => V.mailInvite(bid, p, p.invites.map(i => BD.db.get('vendors', i.vendorId)).filter(Boolean)),
      addscope: async () => { const r = await UI.form('Scope item', [{ key: 't', label: 'Scope item', required: true, placeholder: 'e.g. Blocking in walls, Hardware installation, Final clean' }, { key: 'p', label: 'Plug amount when a quote leaves it out', type: 'number' }]); if (r) { p.scope.push({ text: r.t, plug: BD.num(r.p) }); await save(); paintLvl(); } },
      addquote: () => V.addQuote(bid, p, null, null, () => { paintInv(); paintLvl(); }),
    });
  };
  V.inviteVendors = function (bid, p, after) {
    const vs = BD.db.all('vendors').filter(v => !p.invites.some(i => i.vendorId === v.id)).sort((a, b) => ((b.trades || []).includes(p.trade) - (a.trades || []).includes(p.trade)) || BD.cmp(a.company, b.company));
    if (!vs.length) { UI.toast('Add vendors first (Vendors in the left bar).', 'warn'); return; }
    const body = UI.h(`<div><p class="muted small">Vendors who do <b>${esc(p.trade)}</b> are listed first.</p><div class="inv-pick">${vs.map(v => `<label class="lp-row"><input type="checkbox" value="${v.id}" ${(v.trades || []).includes(p.trade) && BD.calc.compliance(v).status !== 'blocked' ? 'checked' : ''}><span><b>${esc(v.company)}</b><br><small class="muted">${esc((v.trades || []).join(', '))}${v.region ? ' · ' + esc(v.region) : ''}</small></span>${V.compPill(v)}</label>`).join('')}</div></div>`);
    UI.modal({ title: 'Invite to ' + p.name, body, wide: true, actions: [{ label: 'Cancel' }, { label: 'Invite', primary: true, fn: async (b) => {
      const ids = UI.qsa(b, 'input:checked').map(i => i.value);
      const bad = ids.map(id => BD.db.get('vendors', id)).filter(v => !['compliant', 'expiring'].includes(BD.calc.compliance(v).status));
      if (bad.length && !await UI.confirm('Not compliant', `${bad.map(v => v.company).join(', ')} ${bad.length === 1 ? 'does' : 'do'} not meet your insurance and document requirements. Invite anyway?`, { ok: 'Invite anyway' })) return false;
      for (const id of ids) p.invites.push({ vendorId: id, status: 'invited', invitedAt: BD.nowIso(), lastTouch: BD.nowIso() });
      await BD.db.put('packages', p); BD.log(bid.id, 'package', `${ids.length} invited to ${p.name}`); after && after();
    } }] });
  };
  /** The invitation as an email (opens the mail app; the text can also be copied). */
  V.mailInvite = function (bid, p, vendors) {
    const co = BD.settings.get('company', {});
    const emails = vendors.map(v => ((v.contacts || [])[0] || {}).email).filter(Boolean);
    const docs = (BD.db.by('docs', 'bidId', bid.id)).map(d => '- ' + d.name).join('\n');
    const subject = `Invitation to bid: ${bid.name} - ${p.name}`;
    const text = `Hello,\n\n${co.name || 'We'} invite${co.name ? 's' : ''} you to bid the ${p.name} scope for ${bid.name}${bid.location ? ' in ' + bid.location : ''}.\n\nQuotes due: ${p.due ? BD.fmt.date(p.due) : 'TBD'}\nOur bid to ${(bid.client && bid.client.company) || 'the client'} is due ${bid.dates && bid.dates.bidDue ? BD.fmt.dateTime(bid.dates.bidDue) : 'TBD'}.\n\nScope:\n${p.scopeText || 'Per plans and specifications for this trade.'}\n\nPlease include in your quote:\n${p.scope.map(s => '- ' + s.text).join('\n')}\n\nDocuments:\n${docs || '(to follow)'}\n\nPlease reply to confirm whether you will bid.\n\nThank you,\n${BD.user()}\n${co.name || ''}\n${co.phone || ''}`;
    const body = UI.h(`<div><div class="fld"><label>To (BCC)</label><input value="${esc(emails.join(', '))}" readonly></div><div class="fld"><label>Subject</label><input value="${esc(subject)}" readonly></div><div class="fld"><label>Message</label><textarea rows="14">${esc(text)}</textarea></div><p class="muted small">Opens your email app with this message. Attach the documents from the Documents step, or share a link from your file storage.</p></div>`);
    if (V.useOutlook()) {
      return V.compose({ title: 'Invitation to bid', bidId: bid.id, to: [], bcc: emails, subject, text, note: 'Each sub only sees their own address (Bcc).' }).then(ok => {
        if (!ok) return;
        p.invites.forEach(i => { if (vendors.some(v => v.id === i.vendorId)) { i.lastTouch = BD.nowIso(); i.sent = true; } }); BD.db.put('packages', p);
        BD.log(bid.id, 'package', `Invitations for ${p.name} sent from Outlook to ${emails.length} sub${emails.length === 1 ? '' : 's'}`);
      });
    }
    UI.modal({ title: 'Invitation email', wide: true, body, actions: [{ label: 'Copy text', fn: async (b) => { try { await navigator.clipboard.writeText(b.querySelector('textarea').value); UI.toast('Copied', 'good'); } catch (e) { } return false; } }, { label: 'Open in email app', primary: true, fn: (b) => { location.href = `mailto:?bcc=${encodeURIComponent(emails.join(','))}&subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(b.querySelector('textarea').value)}`; p.invites.forEach(i => { if (vendors.some(v => v.id === i.vendorId)) i.lastTouch = BD.nowIso(); }); BD.db.put('packages', p); } }] });
  };
  /** Add a quote by hand or from a file (the file is read: total, exclusions). */
  V.addQuote = async function (bid, p, vendor, parsed, after) {
    const vs = BD.db.all('vendors').sort((a, b) => BD.cmp(a.company, b.company));
    const r = await UI.form('Add quote - ' + p.name, [
      { key: 'vendor', label: 'Company', type: 'select', options: [['__new', '+ New company...']].concat(vs.map(v => [v.id, v.company])), value: vendor ? vendor.id : (parsed && parsed.vendorId) || (vs[0] && vs[0].id) || '__new' },
      { key: 'newName', label: 'New company name (if new)', value: parsed && parsed.vendor || '' },
      { key: 'amount', label: 'Quote amount', type: 'number', value: parsed && parsed.amount || '', required: true },
      { key: 'validity', label: 'Valid until / for', value: parsed && parsed.validity || '' },
      { key: 'exclusions', label: 'Exclusions (one per line)', type: 'textarea', value: parsed && (parsed.exclusions || []).join('\n') || '' },
      { key: 'file', label: 'Attach the quote file? (choose after Save)', type: 'checkbox', value: false },
    ], { wide: true });
    if (!r) return;
    let vid = r.vendor;
    if (vid === '__new') { const v = await BD.db.put('vendors', { company: r.newName || 'New company', trades: [p.trade], contacts: [], status: 'active' }); vid = v.id; }
    const q = { id: BD.uid('q'), vendorId: vid, amount: BD.num(r.amount), validity: r.validity, exclusions: r.exclusions.split('\n').map(s => s.trim()).filter(Boolean), receivedAt: BD.nowIso(), scope: {}, adjustments: [], docId: parsed && parsed.docId || null };
    if (r.file) { const fl = await BD.pickFiles('', false); if (fl[0]) { const [d] = await V.addFiles(bid, fl, 'Quotes'); q.docId = d.id; } }
    p.quotes.push(q);
    const inv = p.invites.find(i => i.vendorId === vid); if (inv) { inv.status = 'submitted'; inv.lastTouch = BD.nowIso(); } else p.invites.push({ vendorId: vid, status: 'submitted', invitedAt: BD.nowIso(), lastTouch: BD.nowIso() });
    await BD.db.put('packages', p);
    BD.log(bid.id, 'package', `Quote ${money(q.amount)} from ${BD.db.get('vendors', vid).company} for ${p.name}`);
    after && after();
  };
  V.quoteFromDoc = async function (bid, d, ver) {
    const f = (ver.facts && ver.facts.quote) || {};
    let pks = BD.db.by('packages', 'bidId', bid.id);
    if (!pks.length) { const p = await V.editPackage(bid, null); if (!p) return; pks = [p]; }
    const r = await UI.form('Which package?', [{ key: 'p', label: 'Package', type: 'select', options: pks.map(p => [p.id, p.name]) }]);
    if (!r) return;
    const p = BD.db.get('packages', r.p);
    const guess = BD.db.all('vendors').find(v => f.vendor && v.company.toLowerCase().split(/\s+/)[0] === f.vendor.toLowerCase().split(/\s+/)[0]);
    await V.addQuote(bid, p, guess || null, Object.assign({}, f, { docId: d.id, vendorId: guess && guess.id }), () => BD.go(`#/bid/${bid.id}/packages/${p.id}`));
  };
  /** The selected quote, leveled, becomes (or updates) a subcontract line in the estimate. */
  V.carryToEstimate = async function (bid, p) {
    const q = p.quotes.find(x => x.id === p.selectedQuoteId); if (!q) return;
    const est = await V.ensureEstimate(bid);
    if (est.status === 'submitted') { UI.toast(`Estimate v${est.version} is locked; the selection is saved but not carried. Make a new version.`, 'warn'); return; }
    const v = BD.db.get('vendors', q.vendorId), L = BD.calc.level(p, q);
    let line = est.lines.find(l => l.pkgId === p.id);
    if (!line) { line = { id: BD.uid('ln'), pkgId: p.id, group: p.division || '01', unit: 'LS', qty: 1, waste: 0, mat: 0, labHrs: 0, equip: 0, other: 0 }; est.lines.push(line); }
    Object.assign(line, { desc: `${p.name} - ${v ? v.company : 'subcontract'} (leveled)`, sub: BD.round(L.leveled, 2) });
    await BD.db.put('estimates', est);
    BD.log(bid.id, 'package', `${v ? v.company : '?'} selected for ${p.name} at ${money(L.leveled)} leveled`);
    UI.toast(`Carried into estimate v${est.version}: ${money(L.leveled)}`, 'good');
  };
})();
