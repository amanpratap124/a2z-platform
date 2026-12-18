/* Bidally - the app shell: sign-in, layout, navigation, the bid workspace frame, search and the
 * assistant drawer. Each screen lives in js/views/ and registers itself with BD.route(). */
(function () {
  'use strict';
  const BD = window.BD, UI = BD.ui, esc = BD.esc, ic = (n, s) => UI.icon(n, s);
  const App = BD.app = {};

  // ---------------------------------------------------------------- sign-in (the Guava licence)
  async function gate(root) {
    const GP = window.GP;
    if (!GP || !GP.license) return { name: 'Estimator', email: '' };           // licensing not bundled: open
    const saved = GP.settings.get('license', null);
    if (saved && saved.key) { const r = await GP.license.verify(saved.key, saved.email); if (r.ok) return r.info; }
    const dev = await GP.license.deviceId();
    return new Promise(resolve => {
      root.innerHTML = `<div class="gate"><div class="gate-card">
        <div class="brand big">${logo()}<span>Bidally</span></div>
        <p class="lead">Bid management, takeoff and estimating on the Guava PDF engine.</p>
        <form class="form" autocomplete="off">
          <div class="fld"><label>Email</label><input name="email" type="email" value="${esc(saved && saved.email || '')}" required></div>
          <div class="fld"><label>Licence key</label><textarea name="key" rows="3" placeholder="GPL1....">${esc(saved && saved.key || '')}</textarea></div>
          <div class="gate-err"></div>
          <div class="row"><button type="button" class="btn" data-file>Open licence file...</button><span class="sp"></span><button class="btn primary">Sign in</button></div>
          <p class="muted small">Device ID: <b>${esc(dev)}</b>. Your Guava PDF licence works here too. Ask your A2Z Millwork administrator for a key.</p>
        </form></div></div>`;
      const f = root.querySelector('form'), err = root.querySelector('.gate-err');
      root.querySelector('[data-file]').onclick = async () => {
        const fl = await BD.pickFiles('.guavalic,.json,.txt', false); if (!fl[0]) return;
        const t = await fl[0].text(); try { const j = JSON.parse(t); f.key.value = j.key || t; if (j.email) f.email.value = j.email; } catch (e) { f.key.value = t.trim(); }
      };
      f.onsubmit = async e => {
        e.preventDefault();
        const r = await GP.license.verify(f.key.value.trim(), f.email.value.trim());
        if (!r.ok) { err.textContent = r.error; return; }
        GP.settings.set('license', { key: f.key.value.trim(), email: f.email.value.trim() });
        resolve(r.info);
      };
    });
  }
  const logo = () => `<svg class="logo" viewBox="0 0 32 32" width="26" height="26"><rect x="2" y="2" width="28" height="28" rx="7" fill="#b3c94d"/><path d="M10 8h7.5a4.5 4.5 0 0 1 0 9H10zM10 17h8.5a4.5 4.5 0 0 1 0 9H10z" fill="none" stroke="#131c06" stroke-width="2.6" stroke-linejoin="round"/></svg>`;

  // ---------------------------------------------------------------- start
  App.start = async function () {
    const root = document.getElementById('app');
    try {
      BD.license = await gate(root);
      root.innerHTML = `<div class="loading"><div class="spinner"></div><span>Opening your bids...</span></div>`;
      await BD.db.init();
      await App.seed();
      App.layout(root);
      BD.engine.init(document.getElementById('engine-host'));
      BD.engine.ready.then(() => { BD.ai.resume(); App.paintAI(); });
      BD.on('route', App.render);
      const barLater = BD.debounce(() => App.paintBidBar(), 150);
      BD.on('data', store => { if (['bids', 'docs', 'estimates', 'packages', 'proposals', 'revisions', 'conditions', 'measures', '*'].includes(store)) barLater(); });
      BD.on('ai-busy', App.paintAI);
      BD.on('studio', () => { App.paintStudio(); App.paintBidBar(); });
      setInterval(App.paintStudio, 4000);
      BD.on('data', (s) => { if (s === 'jobs') App.paintAI(); });
      App.render();
      document.addEventListener('keydown', e => {
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); App.search(); }
      });
      // leaving the page: write the open takeoff into its drawing (it is also saved as you go)
      window.addEventListener('pagehide', () => { if (BD.engine.session) BD.engine.persist(); });
    } catch (e) {
      console.error(e);
      root.innerHTML = `<div class="loading"><b>Bidally could not start</b><pre>${esc(e && e.stack || e)}</pre></div>`;
    }
  };
  /** First run: the starting cost library and company settings. */
  App.seed = async function () {
    if (!BD.db.all('library').length) await BD.db.putMany('library', BD.clone(BD.ref.SEED_ITEMS.concat(BD.ref.SEED_ASSEMBLIES)));
    if (!BD.settings.get('company', null)) BD.settings.set('company', { name: (BD.license && BD.license.org) || 'Your company', role: 'sub', trades: ['Millwork & Casework'], address: '', phone: '', email: (BD.license && BD.license.email) || '', website: '', license: '', logo: '' });
  };

  // ---------------------------------------------------------------- layout
  App.layout = function (root) {
    root.innerHTML = `<div class="shell">
      <header class="topbar">
        <a class="brand" href="#/home">${logo()}<span>Bidally</span><small>on Guava PDF</small></a>
        <button class="search-box" data-act="search">${ic('search', 16)}<span>Search bids, documents, vendors...</span><kbd>Ctrl K</kbd></button>
        <span class="sp"></span>
        <button class="ai-chip studio-chip" data-act="studio" title="GStudio: work on a drawing together">${ic('vendors', 16)}<span>GStudio</span></button>
        <button class="ai-chip" data-act="ai" title="Background AI">${ic('ai', 16)}<span>AI</span></button>
        <button class="btn primary sm" data-act="newbid">${ic('plus', 16)} New bid</button>
        <button class="user" data-act="user" title="${esc(BD.user())}">${esc((BD.user() || '?').split(/\s+/).map(w => w[0]).join('').slice(0, 2).toUpperCase())}</button>
      </header>
      <nav class="rail">
        ${[['home', 'Home'], ['bids', 'Bids'], ['vendors', 'Vendors'], ['library', 'Cost library'], ['apps', 'Apps'], ['settings', 'Settings']].map(([k, l]) => `<a href="#/${k}" data-nav="${k}">${ic(k, 20)}<span>${l}</span></a>`).join('')}
      </nav>
      <main id="main"></main>
      <div id="engine-host" class="engine-host off"></div>
    </div>`;
    UI.acts(root.querySelector('.topbar'), {
      search: () => App.search(),
      newbid: () => BD.views.newBid(),
      ai: () => App.aiDrawer(),
      studio: () => App.studioDrawer(App._bid ? BD.db.get('bids', App._bid.bid.id) : null),
      user: (el) => UI.menu(el, [
        { label: BD.user() + (BD.license && BD.license.email ? ' · ' + BD.license.email : ''), disabled: true },
        { label: 'Settings', icon: 'settings', fn: () => BD.go('#/settings') },
        { label: 'Apps & integrations', icon: 'apps', fn: () => BD.go('#/apps') },
        { label: 'Back up all data...', icon: 'download', fn: () => BD.views.backup() },
        '-', { label: 'Sign out', icon: 'lock', fn: () => { if (window.GP && GP.license) GP.license.signOut(); } },
      ]),
    });
    const host = document.getElementById('engine-host');
    App.engineSlot = null;
    const place = () => {
      const s = App.engineSlot;
      if (!s || !document.body.contains(s)) { host.classList.add('off'); return; }
      const r = s.getBoundingClientRect();
      Object.assign(host.style, { left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px' });
      host.classList.remove('off');
    };
    App.placeEngine = place;
    new ResizeObserver(place).observe(document.body);
    window.addEventListener('resize', place);
  };
  /** The takeoff screen gives the engine a slot to sit over; every other screen hides it. */
  App.showEngine = (slot) => { App.engineSlot = slot; requestAnimationFrame(App.placeEngine); if (slot) new ResizeObserver(App.placeEngine).observe(slot); };

  // ---------------------------------------------------------------- routing
  let cleanup = null;
  App.render = async function () {
    const main = document.getElementById('main');
    if (!main) return;
    if (cleanup) { try { await cleanup(); } catch (e) { console.error(e); } cleanup = null; }
    App.engineSlot = null; App.placeEngine && App.placeEngine(); App._bid = null;
    UI.closeMenus();
    const { parts, name } = BD.currentRoute();
    document.querySelectorAll('.rail a').forEach(a => a.classList.toggle('on', a.dataset.nav === (name === 'bid' ? 'bids' : name === 'vendor' ? 'vendors' : name)));
    main.innerHTML = '';
    main.className = 'main-' + name;
    const fn = BD.routes[name] || BD.routes.home;
    try { const c = await fn(main, parts.slice(1)); if (typeof c === 'function') cleanup = c; }
    catch (e) { console.error(e); main.innerHTML = `<div class="page"><div class="card bad"><b>Something went wrong.</b><pre>${esc(e.stack || e)}</pre></div></div>`; }
  };

  // ---------------------------------------------------------------- the bid workspace frame
  App.STEPS = [
    ['overview', 'Overview', 'info'], ['docs', 'Documents', 'docs'], ['takeoff', 'Takeoff', 'takeoff'], ['estimate', 'Estimate', 'estimate'],
    ['packages', 'Subs & quotes', 'vendors'], ['proposal', 'Proposal', 'proposal'], ['revisions', 'Revisions', 'revision'],
  ];
  /** Progress of each step for the step bar: 'done' | 'part' | '' and a small count. */
  App.stepState = function (bid) {
    const docs = BD.db.by('docs', 'bidId', bid.id), conds = BD.db.by('conditions', 'bidId', bid.id), est = BD.ai.currentEstimate(bid.id);
    const pk = BD.db.by('packages', 'bidId', bid.id), pr = BD.db.by('proposals', 'bidId', bid.id), revs = BD.db.by('revisions', 'bidId', bid.id);
    const measured = conds.filter(c => BD.calc.condQty(c).qty > 0).length;
    return {
      overview: { st: bid.dates && bid.dates.bidDue ? 'done' : 'part' },
      docs: { st: docs.length ? 'done' : '', n: docs.length },
      takeoff: { st: !conds.length ? '' : measured === conds.length ? 'done' : 'part', n: conds.length },
      estimate: { st: est && (est.lines || []).length ? 'done' : '', n: est ? 'v' + est.version : '' },
      packages: { st: !pk.length ? '' : pk.every(p => p.selectedQuoteId) ? 'done' : 'part', n: pk.length },
      proposal: { st: pr.some(p => p.status === 'sent' || p.status === 'accepted') ? 'done' : pr.length ? 'part' : '', n: pr.length ? 'v' + Math.max(...pr.map(p => p.version)) : '' },
      revisions: { st: revs.some(r => r.status === 'open') ? 'part' : revs.length ? 'done' : '', n: revs.length },
    };
  };
  App.bidFrame = function (main, bid, tab) {
    main.innerHTML = `<div class="bidhead"></div><div class="bidbody"></div>`;
    App._bid = { bid, tab, main };
    App.paintBidBar();
    return main.querySelector('.bidbody');
  };
  App.paintBidBar = function () {
    const ctx = App._bid; if (!ctx || !document.body.contains(ctx.main)) return;
    const bid = BD.db.get('bids', ctx.bid.id); if (!bid) return;
    const est = BD.ai.currentEstimate(bid.id), tot = est ? BD.calc.estimate(est).total : 0;
    const st = BD.ref.status(bid.status), due = bid.dates && bid.dates.bidDue, dn = BD.daysUntil(due);
    const steps = App.stepState(bid);
    const head = ctx.main.querySelector('.bidhead');
    if (!head) { App._bid = null; return; }
    head.innerHTML = `<div class="bh-top">
        <a class="back" href="#/bids" title="All bids">${ic('back', 18)}</a>
        <div class="bh-name"><h1>${esc(bid.name)}</h1><div class="muted">${esc(bid.number || '')}${bid.client && bid.client.company ? ' · ' + esc(bid.client.company) : ''}${bid.location ? ' · ' + esc(bid.location) : ''}</div></div>
        <span class="sp"></span>
        ${due ? `<div class="kv"><small>Bid due</small><b class="${dn != null && dn <= 2 && BD.ref.OPEN.includes(bid.status) ? 'hot' : ''}">${esc(BD.fmt.dateTime(due))}</b><small>${esc(BD.ref.OPEN.includes(bid.status) ? BD.dueLabel(due) : '')}</small></div>` : `<div class="kv"><small>Bid due</small><b class="muted">not set</b></div>`}
        <div class="kv"><small>Bid total</small><b>${tot ? BD.fmt.money(tot, { cents: false }) : '—'}</b><small>${est ? 'estimate v' + est.version : ''}</small></div>
        <button class="pill ${st.tone} status-btn" data-act="status">${esc(st.label)} ▾</button>
        <button class="btn sm" data-act="apps" title="Outlook, Teams, SharePoint and QuickBooks for this bid">${ic('apps', 16)} Apps</button>
        <button class="btn sm studio-btn ${BD.engine.studio() && BD.engine.studio().bd && BD.engine.studio().bd.bidId === bid.id ? 'live' : ''}" data-act="gstudio" title="Work on this bid's drawings with others at the same time">${ic('vendors', 16)} GStudio${BD.engine.studio() && BD.engine.studio().bd && BD.engine.studio().bd.bidId === bid.id ? ' · ' + (BD.engine.studio().members || []).filter(m => m.online !== false).length : ''}</button>
        <button class="btn sm" data-act="ask" title="Ask about this bid">${ic('ai', 16)} Ask</button>
      </div>
      <div class="steps">${App.STEPS.map(([k, l, i], n) => `<a href="#/bid/${bid.id}/${k}" class="step ${ctx.tab === k ? 'on' : ''} ${steps[k].st}"><span class="num">${steps[k].st === 'done' ? ic('check', 14) : n + 1}</span><span>${l}</span>${steps[k].n ? `<small>${esc(steps[k].n)}</small>` : ''}</a>`).join('')}</div>`;
    UI.acts(head, {
      status: (el) => UI.menu(el, BD.ref.STATUSES.map(s => ({ label: s.label, fn: () => App.setStatus(bid, s.id) }))),
      ask: () => App.aiDrawer(bid),
      gstudio: () => App.studioDrawer(bid),
      apps: (el) => BD.views.bidApps(BD.db.get('bids', bid.id) || bid, el),
    });
  };
  App.setStatus = async function (bid, status) {
    const old = bid.status; bid.status = status;
    if (status === 'submitted' && !bid.dates.submitted) bid.dates.submitted = BD.nowIso();
    if ((status === 'won' || status === 'lost') && !bid.dates.decided) bid.dates.decided = BD.nowIso();
    await BD.db.put('bids', bid);
    BD.log(bid.id, 'status', `Status ${BD.ref.status(old).label} → ${BD.ref.status(status).label}`);
    BD.emit('bid-status', bid, status, old);
    if (status === 'won' || status === 'lost') {
      const r = await UI.form(status === 'won' ? 'Bid won' : 'Bid lost', [
        { key: 'final', label: 'Contract / winning amount', type: 'number', value: bid.result && bid.result.final || '' },
        { key: 'winner', label: status === 'lost' ? 'Who won' : 'Competitors', value: bid.result && bid.result.winner || '' },
        { key: 'reason', label: status === 'lost' ? 'Why we lost' : 'Why we won', type: 'select', options: ['', 'Price', 'Relationship', 'Scope / qualifications', 'Schedule', 'Experience', 'Other'], value: bid.result && bid.result.reason || '' },
        { key: 'notes', label: 'Notes', type: 'textarea', value: bid.result && bid.result.notes || '' },
      ], { ok: 'Save', intro: 'Recording the result builds your win/loss history (Home > Insights).' });
      if (r) { bid.result = r; await BD.db.put('bids', bid); }
    }
    App.render();
  };

  // ---------------------------------------------------------------- the AI chip and drawer
  App.paintAI = function () {
    const chip = document.querySelector('.ai-chip[data-act="ai"]'); if (!chip) return;
    const running = BD.db.all('jobs', j => j.status === 'running' || j.status === 'queued').length;
    const open = BD.db.all('jobs', j => j.kind === 'suggestion' && j.status === 'open').length;
    chip.classList.toggle('busy', running > 0);
    chip.classList.toggle('on', BD.ai.enabled());
    chip.querySelector('span').textContent = running ? `AI working (${running})` : open ? `AI · ${open} suggestion${open === 1 ? '' : 's'}` : 'AI';
  };
  App.aiDrawer = function (bid) {
    document.querySelectorAll('.drawer').forEach(d => d.remove());
    const d = UI.h(`<aside class="drawer"><div class="dr-head"><h3>${ic('ai', 18)} ${bid ? 'Ask about this bid' : 'Background AI'}</h3><button class="icon-btn" data-act="x">${ic('close', 18)}</button></div><div class="dr-body"></div></aside>`);
    document.body.appendChild(d);
    UI.acts(d, { x: () => d.remove() });
    const body = d.querySelector('.dr-body');
    const paint = () => {
      const jobs = BD.db.all('jobs', j => (!bid || j.bidId === bid.id)).sort((a, b) => BD.cmp(b.at, a.at));
      const sugg = jobs.filter(j => j.kind === 'suggestion' && j.status === 'open');
      const work = jobs.filter(j => j.kind !== 'suggestion').slice(0, 12);
      const svc = BD.ai.enabled() ? `<span class="pill green">${esc(BD.ai.label())} connected</span>` : `<span class="pill grey">Rules only</span> <a href="#/settings/ai">Connect an AI service</a>`;
      body.innerHTML = `<div class="muted small">Reading files, finding dates and risks, comparing revisions and checking bids happens in the background. ${svc}</div>
        ${bid ? `<div class="chat"><div class="chat-log"></div><form class="chat-in"><input placeholder="${BD.ai.enabled() ? 'e.g. What does the spec say about cabinet hardware?' : 'Connect an AI service in Settings to ask questions'}" ${BD.ai.enabled() ? '' : 'disabled'}><button class="btn primary sm" ${BD.ai.enabled() ? '' : 'disabled'}>Ask</button></form></div>` : ''}
        <h4>Suggestions</h4>${sugg.length ? sugg.map(s => App.suggestionCard(s)).join('') : '<p class="muted small">Nothing waiting.</p>'}
        <h4>Recent background work</h4><div class="jobs">${work.map(j => `<div class="job ${j.status}"><span class="dot"></span><span>${esc(j.label)}</span><small>${esc(j.status === 'running' ? (j.progress || 'working...') : j.status === 'failed' ? 'failed: ' + (j.error || '') : BD.fmt.ago(j.finished || j.at))}</small></div>`).join('') || '<p class="muted small">No work yet.</p>'}</div>`;
      App.wireSuggestions(body, paint);
      if (bid) {
        const log = body.querySelector('.chat-log'), f = body.querySelector('.chat-in');
        const hist = App._chat = App._chat && App._chat.bid === bid.id ? App._chat : { bid: bid.id, items: [] };
        const draw = () => { log.innerHTML = hist.items.map(h => `<div class="msg ${h.role}">${esc(h.text).replace(/\n/g, '<br>')}</div>`).join(''); log.scrollTop = 1e9; };
        draw();
        f.onsubmit = async e => {
          e.preventDefault(); const q = f.querySelector('input').value.trim(); if (!q) return;
          f.querySelector('input').value = ''; hist.items.push({ role: 'user', text: q }); hist.items.push({ role: 'ai', text: '...' }); draw();
          try { hist.items[hist.items.length - 1].text = await BD.ai.ask(bid, q, hist.items.slice(0, -2)); } catch (er) { hist.items[hist.items.length - 1].text = 'Could not answer: ' + er.message; }
          draw();
        };
      }
    };
    paint();
    const off = BD.on('data', s => { if (s === 'jobs' && document.body.contains(d) && !d.querySelector('.chat-in input:focus')) paint(); });
    const obs = new MutationObserver(() => { if (!document.body.contains(d)) { off(); obs.disconnect(); } });
    obs.observe(document.body, { childList: true });
  };
  App.suggestionCard = s => `<div class="sugg" data-id="${s.id}"><div><b>${esc(s.title)}</b><p>${esc(s.text)}</p><small class="muted">${esc(s.source || 'Rules')} · ${esc(BD.fmt.ago(s.at))}${s.bidId && BD.db.get('bids', s.bidId) ? ' · ' + esc(BD.db.get('bids', s.bidId).name) : ''}</small></div>
    <div class="sugg-btns"><button class="btn sm primary" data-sa="ok">${s.action && s.action.type === 'open' ? 'Open' : 'Apply'}</button><button class="btn sm ghost" data-sa="no">Dismiss</button></div></div>`;
  App.wireSuggestions = function (root, after) {
    root.querySelectorAll('.sugg').forEach(el => {
      el.querySelector('[data-sa="ok"]').onclick = async () => { const s = BD.db.get('jobs', el.dataset.id); await App.applySuggestion(s); after && after(); };
      el.querySelector('[data-sa="no"]').onclick = async () => { const s = BD.db.get('jobs', el.dataset.id); s.status = 'dismissed'; await BD.db.put('jobs', s); after && after(); };
    });
  };
  App.applySuggestion = async function (s) {
    const a = s.action || {}, bid = BD.db.get('bids', s.bidId);
    if (a.type === 'open') { s.status = 'done'; await BD.db.put('jobs', s); document.querySelectorAll('.drawer').forEach(d => d.remove()); BD.go(a.hash); return; }
    if (a.type === 'dates' && bid) {
      bid.dates = bid.dates || {};
      for (const [k, v] of Object.entries(a.dates || {})) if (v) bid.dates[k] = v;
      await BD.db.put('bids', bid); BD.log(bid.id, 'ai', 'Dates applied from documents');
      UI.toast('Dates applied to ' + bid.name, 'good');
    }
    if (a.type === 'trades' && bid) {
      bid.trades = [...new Set((bid.trades || []).concat(a.trades || []))];
      await BD.db.put('bids', bid);
      UI.toast('Trades added. Set up packages and conditions from them.', 'good');
    }
    s.status = 'done'; await BD.db.put('jobs', s);
    App.render();
  };


  // ---------------------------------------------------------------- GStudio (live collaboration)
  App.paintStudio = function () {
    const L = BD.engine.studio(), chip = document.querySelector('.studio-chip');
    if (chip) { chip.classList.toggle('on', !!L); chip.querySelector('span').textContent = L ? `GStudio · ${(L.members || []).filter(m => m.online !== false).length} in session` : 'GStudio'; }
  };
  App.studioDrawer = async function (bid) {
    document.querySelectorAll('.drawer').forEach(d => d.remove());
    const d = UI.h(`<aside class="drawer studio-dr"><div class="dr-head"><h3>${ic('vendors', 18)} GStudio</h3><button class="icon-btn" data-act="x">${ic('close', 18)}</button></div><div class="dr-body"></div></aside>`);
    document.body.appendChild(d);
    const body = d.querySelector('.dr-body');
    let timer = null;
    const close = () => { clearInterval(timer); d.remove(); };
    d.querySelector('[data-act="x"]').onclick = close;
    const E = BD.engine;
    const places = await E.studioPlaces().catch(() => []);
    const paint = () => {
      if (!document.body.contains(d)) return clearInterval(timer);
      const L = E.studio();
      if (L) {
        const myId = L.member && L.member.id, sb = L.bd && BD.db.get('bids', L.bd.bidId);
        body.innerHTML = `<div class="st-live"><span class="dot on"></span><b>${esc(L.name)}</b><small class="muted">Session ${esc(L.id)}${L.ended ? ' · ended' : ''}</small></div>
          ${sb ? `<p class="small">Bid: <a href="#/bid/${sb.id}/takeoff">${esc(sb.name)}</a></p>` : ''}
          <h4>People in the session</h4><ul class="st-people">${(L.members || []).map(m => `<li><span class="dot ${m.online ? 'on' : ''}"></span><span class="sw" style="background:${esc(m.color || '#888')}"></span><span>${esc(m.name)}${m.id === myId ? ' (you)' : ''}${m.id === L.owner ? ' · host' : ''}</span><small>${m.online ? 'online' : 'away'}</small></li>`).join('')}</ul>
          <h4>Add people</h4><textarea class="st-inv" rows="5" readonly>${esc(E.inviteText(L))}</textarea>
          <div class="row wrap"><button class="btn sm primary" data-s="copy">${ic('copy', 14)} Copy invitation</button><button class="btn sm" data-s="mail">${ic('mail', 14)} Email it</button></div>
          <p class="muted small">Anyone with the invitation joins from Bidally (GStudio > Join) or Guava PDF (Studio > Join session). They see the same drawing; every measurement and markup appears for everyone as it is made, with the takeoff conditions, cursors and chat.</p>
          <div class="row wrap"><button class="btn sm" data-s="open">${ic('takeoff', 14)} Open the drawing</button><button class="btn sm" data-s="room">${ic('list', 14)} Chat & cursors</button></div>
          <hr><div class="row wrap"><button class="btn sm" data-s="leave">Leave the session</button>${L.owner === myId ? `<button class="btn sm danger" data-s="end">End for everyone</button>` : ''}</div>
          <div class="studio-status muted small">${esc(L.status || '')}</div>`;
      } else {
        const draw = bid && BD.db.by('docs', 'bidId', bid.id).filter(x => x.versions.some(v => v.type === 'drawings' || (v.sheets || []).length));
        const last = BD.settings.get('studio_place', places[0] ? places[0].id : 'other');
        body.innerHTML = `<p class="muted small">Work on the same drawing with anyone - your team in India or Canada, a sub, the GC - at the same time. Everyone's measurements and markups show for everyone as they are made, and the quantities update in each person's estimate.</p>
          ${bid ? `<h4>Start a session on this bid</h4>${draw.length ? `<form class="form st-start">
            <div class="fld"><label>Drawing</label><select name="doc">${draw.map(x => `<option value="${x.id}">${esc(x.name)}</option>`).join('')}</select></div>
            <div class="fld"><label>Session name</label><input name="name" value="${esc(bid.name + ' - takeoff')}"></div>
            <div class="fld"><label>Host it on</label><select name="where">${places.map(p => `<option value="${esc(p.id)}" ${p.id === last ? 'selected' : ''}>${esc(p.label)}</option>`).join('')}<option value="other" ${last === 'other' ? 'selected' : ''}>A Studio server (type its address)</option></select></div>
            <div class="fld st-addr"><label>Studio server address</label><input name="address" placeholder="studio.a2zmillwork.com" value="${esc(BD.settings.get('studio_addr', ''))}"></div>
            <div class="fld st-addr"><label>Access code (if the server has one)</label><input name="access" type="password"></div>
            <label class="chk small"><input type="checkbox" name="listed" checked> List it so people on the server can join without an invitation</label>
            <button class="btn primary">${ic('play', 14)} Start GStudio session</button></form>` : `<p class="small">Add the drawings in <a href="#/bid/${bid.id}/docs">Documents</a> first.</p>`}` : ''}
          <h4>Join a session</h4><form class="form st-join"><div class="fld"><label>Invitation</label><textarea name="inv" rows="4" placeholder="Paste the invitation (it has a line starting with guava-studio:)"></textarea></div>
            ${bid ? `<label class="chk small"><input type="checkbox" name="into" checked> Into this bid (${esc(bid.name)})</label>` : '<p class="muted small">A bid is made for the session; its conditions come with the drawing.</p>'}
            <button class="btn primary">${ic('send', 14)} Join</button></form>`;
        const sf = body.querySelector('.st-start');
        if (sf) {
          const addr = () => sf.querySelectorAll('.st-addr').forEach(x => x.style.display = sf.where.value === 'other' ? '' : 'none');
          sf.where.onchange = addr; addr();
          sf.onsubmit = async e => {
            e.preventDefault();
            const v = { doc: sf.doc.value, name: sf.name.value.trim() || bid.name, where: sf.where.value, address: sf.address.value.trim(), access: sf.access.value, listed: sf.listed.checked };
            BD.settings.set('studio_place', v.where); if (v.address) BD.settings.set('studio_addr', v.address);
            const busy = UI.busy('Starting the GStudio session...');
            try {
              const dr = BD.db.get('docs', v.doc);
              BD.go(`#/bid/${bid.id}/takeoff/${dr.id}`);
              for (let i = 0; i < 150 && !(E.session && E.session.docId === dr.id); i++) await BD.sleep(100);
              await E.startStudio({ name: v.name, where: v.where, address: v.address, access: v.access, listed: v.listed, who: BD.user() });
              UI.toast('GStudio session started. Send the invitation to the people you want in it.', 'good');
            } catch (er) { UI.toast(er.message, 'bad'); } finally { busy.done(); }
            App.paintStudio(); App.paintBidBar(); paint();
          };
        }
        const jf = body.querySelector('.st-join');
        jf.onsubmit = async e => {
          e.preventDefault();
          const busy = UI.busy('Joining the GStudio session...');
          try {
            const r = await E.joinStudio(jf.inv.value, bid && jf.into && jf.into.checked ? bid : null);
            UI.toast('You are in the session: ' + E.studio().name, 'good');
            BD.go(`#/bid/${r.bid.id}/takeoff/${r.doc.id}/1`);
          } catch (er) { UI.toast(er.message, 'bad'); } finally { busy.done(); }
          App.paintStudio(); paint();
        };
      }
      UI.acts(body, {});
      body.querySelectorAll('[data-s]').forEach(b => b.onclick = async () => {
        const L = E.studio(); if (!L) return;
        const a = b.dataset.s;
        if (a === 'copy') { try { await navigator.clipboard.writeText(E.inviteText(L)); UI.toast('Invitation copied', 'good'); } catch (er) { body.querySelector('.st-inv').select(); } }
        if (a === 'mail') location.href = `mailto:?subject=${encodeURIComponent('Join my GStudio session: ' + L.name)}&body=${encodeURIComponent(E.inviteText(L))}`;
        if (a === 'open' && L.bd) BD.go(`#/bid/${L.bd.bidId}/takeoff/${L.bd.docId}/${L.bd.v}`);
        if (a === 'room' && L.bd) { BD.go(`#/bid/${L.bd.bidId}/takeoff/${L.bd.docId}/${L.bd.v}`); setTimeout(() => { try { E.GP.app.showLeft('room'); App.placeEngine(); } catch (er) { } }, 600); }
        if (a === 'leave') { await E.leaveStudio(false); UI.toast('You left the session. Your copy keeps every markup.', ''); }
        if (a === 'end') { if (await UI.confirm('End the session', 'End the GStudio session for everyone? Everyone keeps their copy of the drawing with every markup.', { ok: 'End it', danger: true })) await E.leaveStudio(true); }
        App.paintStudio(); App.paintBidBar(); paint();
      });
    };
    paint();
    timer = setInterval(() => { if (E.studio() && !body.contains(document.activeElement)) { paint(); App.paintStudio(); } }, 2500);
  };
  // ---------------------------------------------------------------- search (Ctrl+K)
  App.search = function () {
    const m = UI.modal({ title: 'Search', wide: true, body: `<div class="search-pal"><input class="sp-in" placeholder="Bid, client, sheet number, spec words, vendor, estimate line..." autofocus><div class="sp-res"><p class="muted small">Searches bids, every page of every document (full text), sheets, vendors and estimate lines.</p></div></div>` });
    const inp = m.body.querySelector('.sp-in'), res = m.body.querySelector('.sp-res');
    let seq = 0;
    const run = BD.debounce(async () => {
      const q = inp.value.trim().toLowerCase(), my = ++seq;
      if (q.length < 2) { res.innerHTML = ''; return; }
      const out = [];
      for (const b of BD.db.all('bids')) if ([b.name, b.number, b.client && b.client.company, b.location].join(' ').toLowerCase().includes(q)) out.push({ g: 'Bids', t: b.name, s: (b.client && b.client.company) || '', h: `#/bid/${b.id}/overview` });
      for (const v of BD.db.all('vendors')) if ([v.company, (v.trades || []).join(' '), (v.contacts || []).map(c => c.name + ' ' + c.email).join(' ')].join(' ').toLowerCase().includes(q)) out.push({ g: 'Vendors', t: v.company, s: (v.trades || []).join(', '), h: `#/vendor/${v.id}` });
      for (const d of BD.db.all('docs')) {
        const bid = BD.db.get('bids', d.bidId);
        if (d.name.toLowerCase().includes(q)) out.push({ g: 'Documents', t: d.name, s: bid ? bid.name : '', h: `#/bid/${d.bidId}/docs/${d.id}` });
        for (const v of d.versions) for (const s of v.sheets || []) if ((s.number + ' ' + s.title).toLowerCase().includes(q)) out.push({ g: 'Sheets', t: `${s.number} ${s.title}`, s: `${d.name} v${v.v}${s.superseded ? ' (superseded)' : ''}`, h: `#/bid/${d.bidId}/takeoff/${d.id}/${v.v}/${s.page}` });
      }
      for (const e of BD.db.all('estimates')) for (const l of e.lines || []) if ((l.desc || '').toLowerCase().includes(q)) { const b = BD.db.get('bids', e.bidId); out.push({ g: 'Estimate lines', t: l.desc, s: (b ? b.name : '') + ' · v' + e.version, h: `#/bid/${e.bidId}/estimate` }); }
      const words = q.split(/\s+/).filter(w => w.length > 1);
      const hits = [];
      await BD.db.scanPages((k, t) => { const low = t.toLowerCase(); if (words.every(w => low.includes(w))) { const i = low.indexOf(words[0]); hits.push({ k, snip: t.slice(Math.max(0, i - 60), i + 120).replace(/\s+/g, ' ') }); } });
      if (my !== seq) return;
      for (const h of hits.slice(0, 40)) {
        const [vk, pg] = h.k.split('|'); const [docId, v] = vk.split('@'); const d = BD.db.get('docs', docId); if (!d) continue;
        out.push({ g: 'Inside documents', t: `${d.name} — page ${+pg + 1}`, s: h.snip, h: `#/bid/${d.bidId}/docs/${d.id}/${v}/${pg}`, hl: words });
      }
      const groups = BD.groupBy(out.slice(0, 160), x => x.g);
      const hl = (s, ws) => { let t = esc(s); for (const w of ws || []) t = t.replace(new RegExp('(' + w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ')', 'ig'), '<mark>$1</mark>'); return t; };
      res.innerHTML = out.length ? Object.entries(groups).map(([g, l]) => `<h5>${esc(g)} <small>${l.length}</small></h5>` + l.map(x => `<a class="sp-hit" href="${x.h}"><b>${esc(x.t)}</b><span>${hl(x.s, x.hl)}</span></a>`).join('')).join('') : '<p class="muted">Nothing found.</p>';
      res.querySelectorAll('a').forEach(a => a.addEventListener('click', () => m.close()));
    }, 180);
    inp.addEventListener('input', run);
  };

  BD.views = BD.views || {};
})();
