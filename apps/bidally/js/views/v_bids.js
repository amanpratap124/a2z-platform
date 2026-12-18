/* Bids: the pipeline board and list, starting a bid, and the bid's Overview step (dates, client,
 * go/no-go, checklist, health check, suggestions, activity). */
(function () {
  'use strict';
  const BD = window.BD, UI = BD.ui, esc = BD.esc, ic = (n, s) => UI.icon(n, s);
  const V = BD.views = BD.views || {};

  V.stepsDone = function (bid) {
    const st = BD.app.stepState(bid); const keys = ['docs', 'takeoff', 'estimate', 'proposal'];
    return { done: keys.filter(k => st[k].st === 'done').length + (bid.dates && bid.dates.bidDue ? 1 : 0), total: keys.length + 1 };
  };
  const bidValue = b => { const e = BD.ai.currentEstimate(b.id); return e ? BD.calc.estimate(e).total : BD.num(b.valueEst); };

  // ---------------------------------------------------------------- the bids page
  BD.route('bids', (main) => {
    const mode = BD.settings.get('bids_view', 'board');
    const f = { q: '', mine: false, show: BD.settings.get('bids_show', 'active') };
    main.innerHTML = `<div class="page bids">
      <div class="page-head"><h1>Bids</h1><span class="sp"></span>
        <input class="filter-in" placeholder="Filter by name, client, location...">
        <select class="show-sel"><option value="active">Active</option><option value="all">All bids</option><option value="won">Won</option><option value="lost">Lost / no bid</option><option value="archived">Archived</option></select>
        <div class="seg"><button data-m="board" class="${mode === 'board' ? 'on' : ''}">${ic('board', 16)} Board</button><button data-m="list" class="${mode === 'list' ? 'on' : ''}">${ic('list', 16)} List</button></div>
        <button class="btn" data-act="outlook" title="Turn a bid-invitation email and its attachments into a bid">${ic('mail', 16)} Import from Outlook</button>
        <button class="btn primary" data-act="new">${ic('plus', 16)} New bid</button></div>
      <div class="bids-body"></div></div>`;
    main.querySelector('.show-sel').value = f.show;
    UI.acts(main, { new: () => V.newBid(), outlook: () => V.importFromOutlook() });
    main.querySelectorAll('.seg button').forEach(b => b.onclick = () => { BD.settings.set('bids_view', b.dataset.m); BD.app.render(); });
    main.querySelector('.filter-in').addEventListener('input', BD.debounce(e => { f.q = e.target.value.toLowerCase(); paint(); }, 120));
    main.querySelector('.show-sel').onchange = e => { f.show = e.target.value; BD.settings.set('bids_show', f.show); paint(); };
    const body = main.querySelector('.bids-body');
    const list = () => BD.db.all('bids').filter(b => {
      if (f.show === 'archived') { if (!b.archived) return false; } else if (b.archived) return false;
      if (f.show === 'active' && !BD.ref.OPEN.concat(['submitted']).includes(b.status)) return false;
      if (f.show === 'won' && b.status !== 'won') return false;
      if (f.show === 'lost' && !['lost', 'nobid'].includes(b.status)) return false;
      return !f.q || [b.name, b.number, b.client && b.client.company, b.location, (b.trades || []).join(' ')].join(' ').toLowerCase().includes(f.q);
    });
    const paint = () => {
      const bids = list();
      if (!BD.db.all('bids').length) { body.innerHTML = UI.empty('bids', 'No bids yet', 'A bid holds everything for one project you are pricing: its documents, takeoff, estimate, quotes and proposal.', `<button class="btn primary" data-go="new">${ic('plus', 16)} Start your first bid</button>`); body.querySelector('[data-go]').onclick = () => V.newBid(); return; }
      if (mode === 'board') {
        const cols = f.show === 'active' ? BD.ref.STATUSES.filter(s => BD.ref.OPEN.concat(['submitted']).includes(s.id)) : BD.ref.STATUSES;
        body.innerHTML = `<div class="board">${cols.map(s => { const l = bids.filter(b => b.status === s.id).sort((a, b) => BD.cmp(a.dates && a.dates.bidDue || '9', b.dates && b.dates.bidDue || '9')); return `<div class="lane" data-st="${s.id}"><div class="lane-h">${UI.pill(s.label, s.tone)}<small>${l.length} · ${BD.fmt.k(BD.sum(l, bidValue))}</small></div><div class="lane-b">${l.map(card).join('')}</div></div>`; }).join('')}</div>`;
        body.querySelectorAll('.bcard').forEach(c => { c.draggable = true; c.ondragstart = e => { e.dataTransfer.setData('text/bid', c.dataset.id); c.classList.add('drag'); }; c.ondragend = () => c.classList.remove('drag'); });
        body.querySelectorAll('.lane').forEach(l => {
          l.ondragover = e => { e.preventDefault(); l.classList.add('over'); };
          l.ondragleave = () => l.classList.remove('over');
          l.ondrop = async e => { e.preventDefault(); l.classList.remove('over'); const id = e.dataTransfer.getData('text/bid'); const b = BD.db.get('bids', id); if (b && b.status !== l.dataset.st) await BD.app.setStatus(b, l.dataset.st); };
        });
      } else {
        body.innerHTML = '';
        body.appendChild(UI.table([
          { key: 'name', label: 'Bid', fmt: b => `<b>${esc(b.name)}</b><div class="muted small">${esc(b.number || '')}</div>` },
          { key: 'client', label: 'Client', fmt: b => esc(b.client && b.client.company || ''), sort: b => b.client && b.client.company || '' },
          { key: 'due', label: 'Due', fmt: b => b.dates && b.dates.bidDue ? `${esc(BD.fmt.dateTime(b.dates.bidDue))}<div class="small ${BD.daysUntil(b.dates.bidDue) <= 2 && BD.ref.OPEN.includes(b.status) ? 'hot' : 'muted'}">${esc(BD.ref.OPEN.includes(b.status) ? BD.dueLabel(b.dates.bidDue) : '')}</div>` : '<span class="muted">—</span>', sort: b => b.dates && b.dates.bidDue || '9' },
          { key: 'trades', label: 'Trades', fmt: b => esc((b.trades || []).slice(0, 3).join(', ')) },
          { key: 'estimator', label: 'Estimator' },
          { key: 'value', label: 'Value', num: true, fmt: b => bidValue(b) ? BD.fmt.money(bidValue(b), { cents: false }) : '—', sort: bidValue },
          { key: 'status', label: 'Status', fmt: b => UI.pill(BD.ref.status(b.status).label, BD.ref.status(b.status).tone), sort: b => BD.ref.STATUSES.findIndex(s => s.id === b.status) },
        ], bids, { onRow: b => BD.go(`#/bid/${b.id}/overview`), sortKey: 'due', empty: 'No bids match.' }));
      }
    };
    const card = b => {
      const n = BD.daysUntil(b.dates && b.dates.bidDue), st = V.stepsDone(b), v = bidValue(b);
      return `<a class="bcard" data-id="${b.id}" href="#/bid/${b.id}/overview"><b>${esc(b.name)}</b><small>${esc((b.client && b.client.company) || '—')}</small>
        <div class="bc-row">${b.dates && b.dates.bidDue ? `<span class="${n != null && n <= 2 && BD.ref.OPEN.includes(b.status) ? 'hot' : ''}">${ic('clock', 14)} ${esc(BD.fmt.date(b.dates.bidDue))}</span>` : '<span class="muted">no due date</span>'}<span class="sp"></span>${v ? `<b>${BD.fmt.k(v)}</b>` : ''}</div>
        <div class="prog"><i style="width:${Math.round(st.done / st.total * 100)}%"></i></div>${(b.trades || []).length ? `<div class="tags">${b.trades.slice(0, 2).map(t => `<span>${esc(t)}</span>`).join('')}</div>` : ''}</a>`;
    };
    paint();
  });

  // ---------------------------------------------------------------- start a bid
  V.nextNumber = () => { const y = new Date().getFullYear(); const n = BD.db.all('bids', b => String(b.number || '').startsWith('B-' + y)).length + 1; return `B-${y}-${String(n).padStart(3, '0')}`; };
  V.newBid = async function (opts = {}) {
    const co = BD.settings.get('company', {});
    const pf = opts.prefill || {};
    const r = await UI.form(opts.files ? 'New bid from files' : opts.attach ? 'New bid from email' : 'New bid', [
      { key: 'name', label: 'Project name', required: true, placeholder: 'e.g. Riverside Medical Office - Tenant Improvement', value: pf.name },
      { key: 'company', label: 'Client (GC / owner)', value: pf.company, list: [...new Set(BD.db.all('bids').map(b => b.client && b.client.company).filter(Boolean))] },
      { key: 'contact', label: 'Client contact', value: pf.contact }, { key: 'email', label: 'Contact email', type: 'email', value: pf.email },
      { key: 'location', label: 'Location', placeholder: 'City, State' },
      { key: 'role', label: 'We are bidding as', type: 'select', options: BD.ref.ROLES, value: co.role || 'sub' },
      { key: 'bidDue', label: 'Bid due (date & time)', type: 'datetime-local', value: pf.bidDue, help: opts.files || opts.attach ? 'Leave empty: dates in the invitation are found for you.' : '' },
      { key: 'sector', label: 'Sector', type: 'select', options: [''].concat(BD.ref.SECTORS) },
      { key: 'source', label: 'Where the invitation came from', type: 'select', options: [''].concat(BD.ref.SOURCES), value: pf.source },
      { key: 'estimator', label: 'Estimator', value: BD.user() },
      { key: 'trades', label: 'Trades we are pricing', type: 'checks', options: BD.ref.TRADES, value: co.trades || [] },
    ], { ok: opts.files || (opts.attach && opts.attach.length) ? 'Create and add files' : 'Create bid', wide: true, intro: opts.intro || '' });
    if (!r) return null;
    const bid = await BD.db.put('bids', {
      number: V.nextNumber(), name: r.name, client: { company: r.company, contact: r.contact, email: r.email }, location: r.location, role: r.role,
      sector: r.sector, source: r.source, estimator: r.estimator, trades: r.trades, status: 'reviewing', probability: 30,
      dates: { received: BD.todayIso(), bidDue: r.bidDue || '' }, checklist: BD.ref.CHECKLIST.map(t => ({ t, done: false })), gonogo: {}, notes: '',
    });
    BD.log(bid.id, 'created', 'Bid created');
    if (opts.attach) {
      BD.go(`#/bid/${bid.id}/docs`);
      if (opts.attach.length) await V.addFiles(bid, opts.attach, null, { note: 'From email' });
    } else if (opts.files) {
      BD.go(`#/bid/${bid.id}/docs`);
      setTimeout(async () => { const fl = await BD.pickFiles('', true); if (fl.length) await V.addFiles(bid, fl, null); }, 300);
    } else BD.go(`#/bid/${bid.id}/overview`);
    return bid;
  };

  // ---------------------------------------------------------------- the bid workspace router
  BD.route('bid', async (main, parts) => {
    const bid = BD.db.get('bids', parts[0]);
    if (!bid) { main.innerHTML = UI.empty('bids', 'Bid not found', 'It may have been deleted.', '<a class="btn" href="#/bids">All bids</a>'); return; }
    const tab = parts[1] || 'overview';
    const body = BD.app.bidFrame(main, bid, tab);
    const fn = V['tab_' + tab] || V.tab_overview;
    return fn(body, bid, parts.slice(2));
  });

  // ---------------------------------------------------------------- Overview
  V.tab_overview = function (el, bid) {
    bid.dates = bid.dates || {}; bid.client = bid.client || {};
    const gn = BD.calc.gonogo(bid.gonogo);
    el.innerHTML = `<div class="page cols">
      <div class="col-main">
        <section class="card health"><div class="card-head"><h3>${ic('shield', 18)} Bid health check</h3><small class="muted">updates as you work</small></div><div class="hc"></div></section>
        <section class="card"><div class="card-head"><h3>${ic('ai', 18)} Found in your documents</h3></div><div class="sugg-list"></div></section>
        <section class="card"><div class="card-head"><h3>${ic('check', 18)} Bid checklist</h3><small class="muted ck-count"></small><span class="sp"></span><button class="btn sm ghost" data-act="addck">${ic('plus', 14)} Item</button></div><div class="checklist"></div></section>
        <section class="card"><div class="card-head"><h3>${ic('list', 18)} Activity</h3></div><div class="act-list"></div>
          <form class="note-in"><input placeholder="Add a note (call with GC, RFI sent, scope question...)"><button class="btn sm">Add</button></form></section>
      </div>
      <div class="col-side">
        <section class="card"><div class="card-head"><h3>${ic('calendar', 18)} Key dates</h3><button class="btn sm ghost" data-act="dates">${ic('edit', 14)} Edit</button></div>
          <dl class="dl">${[['bidDue', 'Bid due'], ['jobWalk', 'Job walk / pre-bid'], ['rfiDue', 'RFIs due'], ['start', 'Construction start'], ['received', 'Invitation received'], ['submitted', 'Submitted']].map(([k, l]) => `<dt>${l}</dt><dd>${bid.dates[k] ? esc(String(bid.dates[k]).length > 10 ? BD.fmt.dateTime(bid.dates[k]) : BD.fmt.date(bid.dates[k])) + (k !== 'received' && k !== 'submitted' && BD.ref.OPEN.includes(bid.status) ? ` <small class="${BD.daysUntil(bid.dates[k]) <= 2 ? 'hot' : 'muted'}">${esc(BD.dueLabel(bid.dates[k]))}</small>` : '') : '<span class="muted">—</span>'}</dd>`).join('')}</dl>
          <button class="btn sm" data-act="ics">${ic('download', 14)} Add to my calendar (.ics)</button></section>
        <section class="card"><div class="card-head"><h3>${ic('vendors', 18)} Client & project</h3><button class="btn sm ghost" data-act="info">${ic('edit', 14)} Edit</button></div>
          <dl class="dl"><dt>Client</dt><dd>${esc(bid.client.company || '—')}</dd><dt>Contact</dt><dd>${esc(bid.client.contact || '—')}${bid.client.email ? `<br><a href="mailto:${esc(bid.client.email)}">${esc(bid.client.email)}</a>` : ''}</dd>
          <dt>Location</dt><dd>${esc(bid.location || '—')}</dd><dt>We bid as</dt><dd>${esc((BD.ref.ROLES.find(r => r[0] === bid.role) || [, '—'])[1])}</dd><dt>Sector</dt><dd>${esc(bid.sector || '—')}</dd><dt>Size</dt><dd>${bid.sqft ? BD.fmt.num(bid.sqft, 0) + ' SF' : '—'}</dd>
          <dt>Source</dt><dd>${esc(bid.source || '—')}</dd><dt>Estimator</dt><dd>${esc(bid.estimator || '—')}</dd><dt>Win chance</dt><dd>${BD.num(bid.probability)}%</dd><dt>Trades</dt><dd>${(bid.trades || []).map(t => `<span class="tag">${esc(t)}</span>`).join(' ') || '—'}</dd></dl></section>
        <section class="card"><div class="card-head"><h3>${ic('star', 18)} Go / no-go</h3>${gn.total != null ? `<b class="gn ${gn.decision.replace(' ', '').toLowerCase()}">${gn.total} · ${gn.decision}</b>` : ''}</div><div class="gonogo"></div></section>
        <section class="card"><div class="card-head"><h3>${ic('more', 18)} More</h3></div><div class="row wrap"><button class="btn sm" data-act="dup">${ic('copy', 14)} Duplicate as new bid</button><button class="btn sm" data-act="archive">${ic('folder', 14)} ${bid.archived ? 'Unarchive' : 'Archive'}</button><button class="btn sm danger" data-act="del">${ic('trash', 14)} Delete</button></div></section>
      </div></div>`;
    // health
    const hc = el.querySelector('.hc'), h = BD.ai.health(bid);
    hc.innerHTML = h.length ? h.map(x => `<a class="hc-row ${x.level}" ${x.hash ? `href="${x.hash}"` : ''}>${ic(x.level === 'bad' ? 'warn' : x.level === 'warn' ? 'warn' : 'info', 16)}<span>${esc(x.text)}</span>${x.hash ? ic('chevron', 14) : ''}</a>`).join('') : `<div class="hc-row good">${ic('check', 16)}<span>Nothing to fix right now.</span></div>`;
    // suggestions
    const paintSugg = () => {
      const s = BD.db.all('jobs', j => j.kind === 'suggestion' && j.bidId === bid.id && j.status === 'open');
      const box = el.querySelector('.sugg-list'); if (!box) return;
      box.innerHTML = s.length ? s.map(BD.app.suggestionCard).join('') : `<p class="muted small">Add the invitation, drawings and specs in <a href="#/bid/${bid.id}/docs">Documents</a>: dates, spec sections, contract risks and revised sheets are found automatically.</p>`;
      BD.app.wireSuggestions(box, paintSugg);
    };
    paintSugg();
    // checklist
    const paintCk = () => {
      const ck = bid.checklist || [];
      el.querySelector('.ck-count').textContent = `${ck.filter(c => c.done).length} of ${ck.length}`;
      el.querySelector('.checklist').innerHTML = ck.map((c, i) => `<label class="ck ${c.done ? 'done' : ''}"><input type="checkbox" data-i="${i}" ${c.done ? 'checked' : ''}><span>${esc(c.t)}</span>${c.doneBy ? `<small class="muted">${esc(c.doneBy)} · ${esc(BD.fmt.date(c.doneAt))}</small>` : ''}</label>`).join('');
      el.querySelectorAll('.checklist input').forEach(inp => inp.onchange = async () => { const c = bid.checklist[+inp.dataset.i]; c.done = inp.checked; c.doneBy = c.done ? BD.user() : ''; c.doneAt = c.done ? BD.nowIso() : ''; await BD.db.put('bids', bid); paintCk(); });
    };
    paintCk();
    // go / no-go
    const g = el.querySelector('.gonogo');
    g.innerHTML = BD.ref.GONOGO.map(c => `<div class="gn-row"><span>${esc(c.label)} <small class="muted">(${c.w})</small></span><span class="stars" data-id="${c.id}">${[1, 2, 3, 4, 5].map(n => `<button class="${BD.num(bid.gonogo && bid.gonogo[c.id]) >= n ? 'on' : ''}" data-n="${n}" title="${n}">${n}</button>`).join('')}</span></div>`).join('') + '<p class="muted small">1 = poor, 5 = excellent. 65+ = Go, 45-64 = Review.</p>';
    g.querySelectorAll('.stars button').forEach(b => b.onclick = async () => { bid.gonogo = bid.gonogo || {}; bid.gonogo[b.parentElement.dataset.id] = +b.dataset.n; const r = BD.calc.gonogo(bid.gonogo); bid.gonogoResult = r; await BD.db.put('bids', bid); V.tab_overview(el, bid); });
    // activity
    const paintAct = () => {
      const acts = BD.db.by('activity', 'bidId', bid.id).sort((a, b) => BD.cmp(b.at, a.at)).slice(0, 30);
      el.querySelector('.act-list').innerHTML = acts.map(a => `<div class="mini-row"><span class="act-k ${esc(a.kind)}"></span><span><b>${esc(a.text)}</b><small>${esc(a.who || '')} · ${esc(BD.fmt.dateTime(a.at))}</small></span></div>`).join('') || '<p class="muted small">Nothing yet.</p>';
    };
    paintAct();
    el.querySelector('.note-in').onsubmit = async e => { e.preventDefault(); const i = e.target.querySelector('input'); if (!i.value.trim()) return; await BD.log(bid.id, 'note', i.value.trim()); i.value = ''; paintAct(); };
    UI.acts(el, {
      addck: async () => { const r = await UI.form('Checklist item', [{ key: 't', label: 'Item', required: true }]); if (r) { bid.checklist.push({ t: r.t, done: false }); await BD.db.put('bids', bid); paintCk(); } },
      dates: async () => {
        const r = await UI.form('Key dates', [
          { key: 'bidDue', label: 'Bid due', type: 'datetime-local', value: (bid.dates.bidDue || '').slice(0, 16) }, { key: 'jobWalk', label: 'Job walk / pre-bid', type: 'datetime-local', value: (bid.dates.jobWalk || '').slice(0, 16) },
          { key: 'rfiDue', label: 'RFIs due', type: 'datetime-local', value: (bid.dates.rfiDue || '').slice(0, 16) }, { key: 'start', label: 'Construction start', type: 'date', value: (bid.dates.start || '').slice(0, 10) },
          { key: 'received', label: 'Invitation received', type: 'date', value: (bid.dates.received || '').slice(0, 10) },
        ]);
        if (r) { Object.assign(bid.dates, r); await BD.db.put('bids', bid); BD.log(bid.id, 'dates', 'Dates updated'); BD.app.render(); }
      },
      info: async () => {
        const r = await UI.form('Client & project', [
          { key: 'name', label: 'Project name', value: bid.name, required: true }, { key: 'number', label: 'Bid number', value: bid.number },
          { key: 'company', label: 'Client (GC / owner)', value: bid.client.company }, { key: 'contact', label: 'Contact', value: bid.client.contact },
          { key: 'email', label: 'Email', value: bid.client.email }, { key: 'phone', label: 'Phone', value: bid.client.phone },
          { key: 'location', label: 'Location', value: bid.location }, { key: 'address', label: 'Site address', value: bid.address },
          { key: 'role', label: 'We bid as', type: 'select', options: BD.ref.ROLES, value: bid.role }, { key: 'sector', label: 'Sector', type: 'select', options: [''].concat(BD.ref.SECTORS), value: bid.sector },
          { key: 'sqft', label: 'Building area (SF)', type: 'number', value: bid.sqft }, { key: 'probability', label: 'Win chance %', type: 'number', value: bid.probability },
          { key: 'source', label: 'Source', type: 'select', options: [''].concat(BD.ref.SOURCES), value: bid.source }, { key: 'estimator', label: 'Estimator', value: bid.estimator },
          { key: 'trades', label: 'Trades', type: 'checks', options: BD.ref.TRADES, value: bid.trades || [] },
        ], { wide: true });
        if (!r) return;
        Object.assign(bid, { name: r.name, number: r.number, location: r.location, address: r.address, role: r.role, sector: r.sector, sqft: r.sqft, probability: r.probability, source: r.source, estimator: r.estimator, trades: r.trades });
        Object.assign(bid.client, { company: r.company, contact: r.contact, email: r.email, phone: r.phone });
        await BD.db.put('bids', bid); BD.app.render();
      },
      ics: () => V.ics(bid),
      dup: async () => { const c = BD.clone(bid); delete c.id; delete c.createdAt; c.name += ' (copy)'; c.number = V.nextNumber(); c.status = 'reviewing'; c.checklist = BD.ref.CHECKLIST.map(t => ({ t, done: false })); c.result = null; const nb = await BD.db.put('bids', c); BD.log(nb.id, 'created', 'Duplicated from ' + bid.name); BD.go(`#/bid/${nb.id}/overview`); },
      archive: async () => { bid.archived = !bid.archived; await BD.db.put('bids', bid); BD.go('#/bids'); },
      del: async () => { if (!await UI.confirm('Delete bid', `Delete "${bid.name}" with its documents, takeoff, estimates, packages and proposals? This cannot be undone.`, { ok: 'Delete', danger: true })) return; await V.deleteBid(bid); BD.go('#/bids'); },
    });
    const off = BD.on('data', s => { if (s === 'jobs') paintSugg(); });
    return () => off();
  };
  V.deleteBid = async function (bid) {
    for (const d of BD.db.by('docs', 'bidId', bid.id)) for (const v of d.versions) { await BD.db.delBlob(v.blobId); await BD.db.delBlob(v.takeoffBlob); }
    for (const s of ['docs', 'conditions', 'measures', 'estimates', 'packages', 'proposals', 'revisions', 'activity', 'jobs']) await BD.db.delWhere(s, r => r.bidId === bid.id);
    await BD.db.del('bids', bid.id);
  };
  /** The bid's dates as a calendar file (Outlook, Google, Apple). */
  V.ics = function (bid) {
    const d = bid.dates || {}, ev = [];
    const fmt = s => { const iso = s.length <= 10 ? s + 'T09:00' : s; return iso.replace(/[-:]/g, '').slice(0, 13) + '00'; };
    const add = (when, what) => { if (when) ev.push(`BEGIN:VEVENT\r\nUID:${bid.id}-${what.replace(/\W/g, '')}@bidally\r\nDTSTAMP:${fmt(BD.nowIso().slice(0, 16))}\r\nDTSTART:${fmt(when)}\r\nSUMMARY:${what}: ${bid.name.replace(/[,;]/g, ' ')}\r\nDESCRIPTION:${(bid.client.company || '').replace(/[,;]/g, ' ')} ${bid.number || ''}\r\nBEGIN:VALARM\r\nTRIGGER:-P1D\r\nACTION:DISPLAY\r\nDESCRIPTION:${what}\r\nEND:VALARM\r\nEND:VEVENT`); };
    add(d.bidDue, 'Bid due'); add(d.jobWalk, 'Job walk'); add(d.rfiDue, 'RFIs due');
    if (!ev.length) { UI.toast('Set some dates first.', 'warn'); return; }
    BD.download(`BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//A2Z Millwork//Bidally//EN\r\n${ev.join('\r\n')}\r\nEND:VCALENDAR\r\n`, `${bid.name} - dates.ics`, 'text/calendar');
  };
})();
