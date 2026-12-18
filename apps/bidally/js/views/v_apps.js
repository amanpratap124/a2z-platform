/* Apps & integrations: the hub (menu > Apps), one page per app (connection, options, actions), the
 * Outlook email dialog, importing a bid invitation from the inbox, the SharePoint file picker and the
 * Apps menu on each bid. */
(function () {
  'use strict';
  const BD = window.BD, UI = BD.ui, esc = BD.esc, ic = (n, s) => UI.icon(n, s);
  const V = BD.views = BD.views || {};
  const A = () => BD.apps, S = BD.settings;

  const tile = (a, size = 40) => `<span class="app-tile" style="--app:${a.color};width:${size}px;height:${size}px">${ic(a.icon, Math.round(size * 0.55))}</span>`;
  /** Run an app action with a busy note; errors that need set-up offer to open the app's page. */
  V.appRun = async function (text, fn) {
    const busy = UI.busy(text);
    try { return await fn(busy); }
    catch (e) {
      console.warn(e);
      busy.done();
      if (e.setup) { if (await UI.confirm('Set up needed', e.message, { ok: 'Open Apps' })) BD.go('#/apps/' + e.setup); }
      else UI.toast(e.message, 'bad', 7000);
      return null;
    } finally { busy.done(); }
  };

  // ---------------------------------------------------------------- the hub
  BD.route('apps', (main, parts) => {
    const id = parts[0];
    if (id && A().get(id)) return appPage(main, A().get(id));
    const paint = () => {
      main.innerHTML = `<div class="page apps"><div class="page-head"><h1>Apps &amp; integrations</h1><span class="sp"></span><span class="muted small">${A().count()} of ${A().LIST.length} connected</span></div>
        <p class="muted apps-intro">Connect the tools your team already uses. Bidally then sends, files and posts for you from the step you are working in - no copying between programs.</p>
        <div class="app-grid">${A().LIST.map(a => `<a class="app-card card ${a.connected() ? 'on' : ''}" href="#/apps/${a.id}" data-app="${a.id}">
          <div class="ac-head">${tile(a)}<div><b>${esc(a.name)}</b><small>${esc(a.by)}</small></div>${a.connected() ? UI.pill('Connected', 'green') : UI.pill('Set up', '')}</div>
          <p>${esc(a.what)}</p><div class="ac-st">${ic(a.connected() ? 'check' : 'plug', 14)} ${esc(a.status())}</div></a>`).join('')}</div>
        <div class="card apps-where"><h3>Where they show up</h3><ul>
          <li>${ic('bids', 15)} <b>Bids</b> - <i>Import from Outlook</i> turns a bid-invitation email and its attachments into a new bid.</li>
          <li>${ic('apps', 15)} <b>Every bid</b> - the <i>Apps</i> button: post to Teams, put dates on the Outlook calendar, sync files with SharePoint, send the estimate to QuickBooks, send a won bid to the ERP.</li>
          <li>${ic('vendors', 15)} <b>Subs &amp; quotes</b> - invitations to bid go out from your Outlook mailbox.</li>
          <li>${ic('proposal', 15)} <b>Proposal</b> - <i>Email</i> sends the proposal to the client with the file attached.</li>
          <li>${ic('shield', 15)} <b>Vendors</b> - requests for missing insurance and documents go out from Outlook; vendors sync with QuickBooks.</li>
          <li>${ic('chat', 15)} <b>Teams</b> - new bids, status changes, wins and losses, proposals and addenda are posted as they happen.</li></ul></div></div>`;
    };
    paint();
    return BD.on('apps', () => { if (BD.currentRoute().name === 'apps' && !BD.currentRoute().parts[1]) paint(); });
  });

  const steps = (title, list) => `<details class="app-steps"><summary>${ic('info', 14)} ${esc(title)}</summary><ol>${list.map(x => `<li>${x}</li>`).join('')}</ol></details>`;
  const copyRow = (label, value, key) => `<div class="fld full"><label>${esc(label)}</label><div class="copy-row"><input readonly value="${esc(value)}" data-copyv="${key}"><button class="btn sm" type="button" data-copy="${key}">${ic('file', 13)} Copy</button></div></div>`;
  const wireCopy = el => el.querySelectorAll('[data-copy]').forEach(b => b.onclick = async () => { const i = el.querySelector(`[data-copyv="${b.dataset.copy}"]`); try { await navigator.clipboard.writeText(i.value); UI.toast('Copied', 'good'); } catch (e) { i.select(); } });

  /** The Microsoft 365 sign-in shared by Outlook and SharePoint. */
  const m365Box = () => {
    const M = A().m365, c = M.config(), acc = M.account();
    if (M.connected()) return `<div class="card app-conn on"><div class="row">${ic('check', 18)}<div><b>Microsoft 365 connected</b><small>${esc((acc && acc.name) || '')} · ${esc((acc && acc.email) || '')}</small></div><span class="sp"></span><button class="btn sm" data-act="m365test">Send me a test email</button><button class="btn sm ghost" data-act="m365off">Disconnect</button></div><p class="muted small">Outlook and SharePoint both use this sign-in.</p></div>`;
    return `<div class="card app-conn"><h3>Sign in with Microsoft 365</h3>
      <p class="muted small">Your IT admin registers Bidally once in Microsoft Entra (free, about five minutes). Each person then signs in with their own work account - Bidally never sees passwords.</p>
      ${steps('How to register Bidally in Microsoft Entra', [
        'Go to <b>entra.microsoft.com</b> &gt; Applications &gt; App registrations &gt; <b>New registration</b>. Name: Bidally. Who can use it: <i>Accounts in this organizational directory only</i>.',
        A().desktop() ? 'Under <b>Authentication</b> &gt; Add a platform &gt; <b>Mobile and desktop applications</b>, add the redirect address shown below.' : 'Under <b>Authentication</b> &gt; Add a platform &gt; <b>Single-page application</b>, add the redirect address shown below.',
        'Under <b>API permissions</b> &gt; Microsoft Graph &gt; Delegated, add: User.Read, Mail.ReadWrite, Mail.Send, Calendars.ReadWrite, Files.ReadWrite.All, Sites.ReadWrite.All, offline_access. Then <i>Grant admin consent</i>.',
        'Copy the <b>Application (client) ID</b> and the <b>Directory (tenant) ID</b> from the Overview page into the boxes below.'])}
      <form class="form grid2" data-form="m365">
        <div class="fld"><label>Application (client) ID</label><input name="clientId" value="${esc(c.clientId)}" placeholder="00000000-0000-0000-0000-000000000000"></div>
        <div class="fld"><label>Directory (tenant) ID</label><input name="tenant" value="${esc(c.tenant)}" placeholder="organizations"><small>Leave "organizations" to allow any work account</small></div>
        ${copyRow('Redirect address (add this to the app registration)', M.redirect(), 'msr')}
      </form><div class="row"><span class="sp"></span><button class="btn primary" data-act="m365on">${ic('plug', 15)} Connect Microsoft 365</button></div></div>`;
  };
  const wireM365 = (el, again) => {
    UI.acts(el, Object.assign(el._appActs || {}, {
      m365on: async () => {
        const f = el.querySelector('[data-form="m365"]');
        S.set('apps.m365', Object.assign(S.get('apps.m365', {}), { clientId: f.clientId.value.trim(), tenant: f.tenant.value.trim() || 'organizations' }));
        const acc = await V.appRun('Waiting for Microsoft sign-in...', () => A().m365.connect());
        if (acc) { UI.toast('Connected as ' + acc.email, 'good'); again(); }
      },
      m365off: async () => { if (await UI.confirm('Disconnect Microsoft 365', 'Outlook and SharePoint stop working until you connect again. Nothing is deleted.', { ok: 'Disconnect', danger: true })) { A().m365.disconnect(); again(); } },
      m365test: async () => { const acc = A().m365.account() || {}; const ok = await V.appRun('Sending...', () => A().outlook.send({ to: [acc.email], subject: 'Bidally test', text: `This message was sent by Bidally from ${acc.email}.\n\nOutlook is connected.` })); if (ok) UI.toast('Test email sent to ' + acc.email, 'good'); },
    }));
  };

  // ---------------------------------------------------------------- one page per app
  function appPage(main, a) {
    const paint = () => {
      main.innerHTML = `<div class="page apps app-page"><div class="page-head"><a class="back" href="#/apps">${ic('back', 18)}</a>${tile(a, 36)}<div><h1>${esc(a.name)}</h1><small class="muted">${esc(a.by)} · ${esc(a.status())}</small></div></div>
        <p class="muted apps-intro">${esc(a.what)}</p><div class="app-body"></div></div>`;
      const el = main.querySelector('.app-body');
      el._appActs = {};
      PAGES[a.id](el, paint);
    };
    paint();
  }
  const PAGES = {};

  PAGES.outlook = function (el, again) {
    const M = A().m365, on = M.connected(), o = S.get('apps.outlook', { useForMail: true });
    el.innerHTML = m365Box() + (on ? `<div class="card"><h3>Outlook in Bidally</h3>
      <label class="chk-line"><input type="checkbox" data-o="useForMail" ${o.useForMail !== false ? 'checked' : ''}> Send Bidally's emails (sub invitations, proposals, document requests) from my Outlook mailbox</label>
      <div class="app-actions">
        <button class="btn primary" data-act="importmail">${ic('mail', 15)} Import a bid invitation from my inbox</button>
        <span class="muted small">Opens your recent emails with attachments; bid invitations are listed first. The email's files become the bid's documents and its dates are read for you.</span></div>
      <div class="app-actions"><button class="btn" data-act="calall">${ic('calendar', 15)} Put all open bids' dates on my calendar</button><span class="muted small">Bid due, job walk and RFI dates as Outlook events with reminders (updated, not duplicated, when sent again).</span></div></div>` : '');
    wireM365(el, again);
    wireCopy(el);
    const cb = el.querySelector('[data-o="useForMail"]'); if (cb) cb.onchange = () => S.set('apps.outlook', Object.assign(o, { useForMail: cb.checked }));
    UI.acts(el, Object.assign(el._appActs, {
      importmail: () => V.importFromOutlook(),
      calall: async () => {
        const bids = BD.db.all('bids', b => BD.ref.OPEN.includes(b.status) && b.dates && (b.dates.bidDue || b.dates.jobWalk || b.dates.rfiDue));
        if (!bids.length) return UI.toast('No open bids with dates', 'warn');
        const n = await V.appRun('Adding to your calendar...', async busy => { let n = 0; for (const b of bids) { busy.set('Calendar: ' + b.name); n += await A().outlook.calendar(b); } return n; });
        if (n) UI.toast(`${n} events on your Outlook calendar`, 'good');
      },
    }));
  };

  PAGES.sharepoint = function (el, again) {
    const M = A().m365, SP = A().sharepoint, c = SP.config();
    el.innerHTML = m365Box() + (M.connected() ? `<div class="card"><h3>Document library</h3>
      ${SP.ready() ? `<p>${ic('cloud', 15)} Files go to <b>${esc(c.siteName)}</b> › <b>${esc(c.driveName)}</b> › <b>${esc(c.folder)}</b> › <i>bid number and name</i> › folder (Drawings, Specs, Estimate, Proposal...).</p>` : '<p class="muted">Choose the SharePoint site and document library where bid files should be kept.</p>'}
      <div class="sp-pick"><div class="fld"><label>Find a site</label><div class="copy-row"><input data-sp="q" placeholder="e.g. Estimating, Preconstruction" value=""><button class="btn sm" data-act="spfind">${ic('search', 13)} Search</button></div></div>
        <div class="sp-sites"></div>
        <div class="fld"><label>Folder in the library</label><input data-sp="folder" value="${esc(c.folder)}"></div></div>
      ${SP.ready() ? `<div class="app-actions"><button class="btn primary" data-act="spall">${ic('upload', 15)} Sync all open bids now</button><span class="muted small">Only new or changed files are copied. Each bid also has <i>Apps › Sync files to SharePoint</i>.</span></div>
        <table class="tbl small"><thead><tr><th>Bid</th><th>Last synced</th><th>Files</th><th></th></tr></thead><tbody>${BD.db.all('bids', b => b.sp && b.sp.at).sort((x, y) => BD.cmp(y.sp.at, x.sp.at)).slice(0, 12).map(b => `<tr><td>${esc(b.number || '')} ${esc(b.name)}</td><td>${BD.fmt.dateTime(b.sp.at)}</td><td>${Object.keys(b.sp.items || {}).length}</td><td>${b.sp.url ? `<a href="${esc(b.sp.url)}" target="_blank" rel="noopener">Open</a>` : ''}</td></tr>`).join('') || '<tr><td colspan="4" class="none">No bid synced yet.</td></tr>'}</tbody></table>` : ''}</div>` : '');
    wireM365(el, again); wireCopy(el);
    const fi = el.querySelector('[data-sp="folder"]'); if (fi) fi.onchange = () => S.set('apps.sharepoint', Object.assign(SP.config(), { folder: fi.value.trim() || 'Bidally' }));
    const box = el.querySelector('.sp-sites');
    const find = async () => {
      const q = el.querySelector('[data-sp="q"]').value.trim();
      const sites = await V.appRun('Looking for sites...', () => SP.sites(q || '*')); if (!sites) return;
      box.innerHTML = sites.length ? `<div class="pick-list">${sites.map(s => `<button class="pick" data-site="${esc(s.id)}" data-name="${esc(s.name)}" data-url="${esc(s.url || '')}">${ic('cloud', 15)}<span><b>${esc(s.name)}</b><small>${esc(s.url || '')}</small></span></button>`).join('')}</div>` : '<p class="muted">No sites found.</p>';
      box.querySelectorAll('[data-site]').forEach(b => b.onclick = async () => {
        const drives = await V.appRun('Reading libraries...', () => SP.drives(b.dataset.site)); if (!drives) return;
        box.innerHTML = `<p class="small"><b>${esc(b.dataset.name)}</b> - choose a library:</p><div class="pick-list">${drives.map(d => `<button class="pick" data-drive="${esc(d.id)}" data-name="${esc(d.name)}">${ic('folder', 15)}<span><b>${esc(d.name)}</b></span></button>`).join('')}</div>`;
        box.querySelectorAll('[data-drive]').forEach(d => d.onclick = () => {
          S.set('apps.sharepoint', Object.assign(SP.config(), { siteId: b.dataset.site, siteName: b.dataset.name, webUrl: b.dataset.url, driveId: d.dataset.drive, driveName: d.dataset.name, folder: (fi && fi.value.trim()) || 'Bidally' }));
          UI.toast(`Bid files will go to ${b.dataset.name} › ${d.dataset.name}`, 'good'); BD.emit('apps'); again();
        });
      });
    };
    UI.acts(el, Object.assign(el._appActs, {
      spfind: find,
      spall: async () => {
        const bids = BD.db.all('bids', b => BD.ref.OPEN.includes(b.status));
        const n = await V.appRun('Syncing...', async busy => { let n = 0; for (const b of bids) { busy.set('SharePoint: ' + b.name); n += (await SP.sync(b, t => busy.set(t))).uploaded; } return n; });
        if (n != null) { UI.toast(`${n} files copied to SharePoint`, 'good'); again(); }
      },
    }));
    const qi = el.querySelector('[data-sp="q"]'); if (qi) qi.addEventListener('keydown', e => { if (e.key === 'Enter') find(); });
  };

  PAGES.teams = function (el, again) {
    const T = A().teams, c = T.config(), last = S.get('apps.teams.last', null);
    el.innerHTML = `<div class="card app-conn ${T.connected() ? 'on' : ''}"><h3>Channel</h3>
      ${steps('How to get the channel address (one minute)', [
        'In Teams, open the channel (for example <i>Estimating</i>) and choose <b>•••</b> &gt; <b>Workflows</b>.',
        'Pick <b>Post to a channel when a webhook request is received</b>, name it Bidally and finish.',
        'Copy the address it shows and paste it below.'])}
      <form class="form" data-form="teams"><div class="fld full"><label>Channel webhook address</label><input name="webhook" value="${esc(c.webhook)}" placeholder="https://...logic.azure.com/workflows/... or https://...webhook.office.com/..."></div></form>
      <div class="row"><label class="chk-line"><input type="checkbox" data-t="on" ${c.on ? 'checked' : ''}> Post automatically</label><span class="sp"></span>${T.connected() ? `<button class="btn sm ghost" data-act="toff">Remove</button>` : ''}<button class="btn sm" data-act="ttest">Send a test message</button><button class="btn primary sm" data-act="tsave">Save</button></div>
      ${last ? `<p class="small ${last.ok ? 'muted' : 'bad-text'}">Last message ${BD.fmt.dateTime(last.at)}: ${last.ok ? 'delivered' : 'refused (' + last.status + ') ' + esc(last.error || '')}</p>` : ''}</div>
      <div class="card"><h3>What gets posted</h3><div class="checks col">${T.EVENTS.map(([k, l]) => `<label><input type="checkbox" data-ev="${k}" ${c.events[k] ? 'checked' : ''}> ${esc(l)}</label>`).join('')}</div>
      <p class="muted small">Any bid can also be shared by hand from its <i>Apps</i> button &gt; Post to Teams.</p></div>`;
    const save = () => { const f = el.querySelector('[data-form="teams"]'); const ev = {}; el.querySelectorAll('[data-ev]').forEach(i => { ev[i.dataset.ev] = i.checked; }); S.set('apps.teams', Object.assign(T.config(), { webhook: f.webhook.value.trim(), on: el.querySelector('[data-t="on"]').checked, events: ev })); BD.emit('apps'); };
    el.querySelectorAll('[data-ev],[data-t]').forEach(i => i.onchange = save);
    UI.acts(el, {
      tsave: () => { const w = el.querySelector('[name="webhook"]').value.trim(); if (w && !/^https:\/\//.test(w)) return UI.toast('The address should start with https://', 'warn'); save(); UI.toast(w ? 'Saved' : 'Removed', 'good'); again(); },
      ttest: async () => { save(); const ok = await V.appRun('Posting...', () => T.post(null, 'Bidally is connected', `This channel will get bid updates from ${BD.user()}.`)); if (ok) UI.toast('Test message posted to Teams', 'good'); again(); },
      toff: () => { S.set('apps.teams', Object.assign(T.config(), { webhook: '' })); again(); },
    });
  };

  PAGES.quickbooks = function (el, again) {
    const Q = A().qbo, c = Q.config(), on = Q.connected();
    el.innerHTML = (on ? `<div class="card app-conn on"><div class="row">${ic('check', 18)}<div><b>Connected to ${esc(Q.company() || 'QuickBooks Online')}</b><small>${c.env === 'sandbox' ? 'Sandbox company' : 'Production'}</small></div><span class="sp"></span><button class="btn sm ghost" data-act="qoff">Disconnect</button></div></div>
      <div class="card"><h3>Estimates</h3>
        <p class="muted small">Each bid's estimate goes to QuickBooks as an Estimate for the client (made as a customer if new), one line per CSI division with your markups spread in, so the total matches the bid. Sending again updates the same estimate.</p>
        <div class="form grid2"><div class="fld"><label>Service item for the lines</label><div class="copy-row"><select data-q="item"><option value="${esc(c.itemId)}">${esc(c.itemName || 'Construction services (made if missing)')}</option></select><button class="btn sm" data-act="qitems">Load items</button></div></div>
        <div class="fld chk"><label><input type="checkbox" data-q="autoWon" ${c.autoWon ? 'checked' : ''}> Send automatically when a bid is marked Won</label></div></div>
        <table class="tbl small"><thead><tr><th>Bid</th><th>QuickBooks estimate</th><th>Amount</th><th>Sent</th></tr></thead><tbody>${BD.db.all('bids', b => b.qbo).sort((x, y) => BD.cmp(y.qbo.at, x.qbo.at)).slice(0, 12).map(b => `<tr><td>${esc(b.number || '')} ${esc(b.name)}</td><td>${esc(b.qbo.docNumber || b.qbo.estimateId)} · ${esc(b.qbo.customer || '')}</td><td>${BD.fmt.money(b.qbo.total)}</td><td>${BD.fmt.dateTime(b.qbo.at)}</td></tr>`).join('') || '<tr><td colspan="4" class="none">None yet - use a bid\'s Apps button &gt; Send estimate to QuickBooks.</td></tr>'}</tbody></table></div>
      <div class="card"><h3>Vendors</h3><div class="app-actions"><button class="btn" data-act="qpush">${ic('upload', 15)} Send our vendors to QuickBooks</button><button class="btn" data-act="qpull">${ic('download', 15)} Add QuickBooks vendors to our directory</button></div><p class="muted small">Matched by company name; nothing is overwritten.</p></div>`
      : `<div class="card app-conn"><h3>Connect QuickBooks Online</h3>
      ${A().desktop() ? '' : `<p class="warn-box small">${ic('warn', 14)} QuickBooks only allows sign-in from a server or a desktop program, so connect it from the <b>Bidally desktop app</b>. The exports below work anywhere.</p>`}
      ${steps('How to get your QuickBooks keys', [
        'Sign in at <b>developer.intuit.com</b> with the QuickBooks admin account &gt; Dashboard &gt; <b>Create an app</b> &gt; QuickBooks Online and Payments; scope <i>com.intuit.quickbooks.accounting</i>.',
        'Under <b>Keys &amp; credentials</b> (Production, or Development for a sandbox company) add the redirect address shown below.',
        'Copy the <b>Client ID</b> and <b>Client Secret</b> below and choose Connect. Pick your company when QuickBooks asks.'])}
      <form class="form grid2" data-form="qbo">
        <div class="fld"><label>Client ID</label><input name="clientId" value="${esc(c.clientId)}"></div>
        <div class="fld"><label>Client Secret</label><input name="clientSecret" type="password" value="${esc(c.clientSecret)}"><small>Kept on this computer only</small></div>
        <div class="fld"><label>Company type</label><select name="env"><option value="production" ${c.env !== 'sandbox' ? 'selected' : ''}>My QuickBooks company</option><option value="sandbox" ${c.env === 'sandbox' ? 'selected' : ''}>Sandbox (testing)</option></select></div>
        <div class="fld full"><label>Redirect address (add the same in Keys &amp; credentials)</label><div class="copy-row"><input name="redirect" data-copyv="qr" value="${esc(Q.redirect())}"><button class="btn sm" type="button" data-copy="qr">${ic('file', 13)} Copy</button></div><small>${A().desktop() ? 'Production keys need an https address, e.g. https://yourcompany.com/bidally-quickbooks - the desktop app catches it, so no page has to exist there.' : 'Must be this Bidally page\'s auth.html address.'}</small></div>
      </form><div class="row"><span class="sp"></span><button class="btn primary" data-act="qon">${ic('plug', 15)} Connect QuickBooks</button></div></div>`)
      + `<div class="card"><h3>Files for QuickBooks (no connection needed)</h3><div class="app-actions"><button class="btn" data-act="qcsv">${ic('download', 15)} Vendors CSV (QuickBooks Online import)</button></div><p class="muted small">QuickBooks Desktop: each bid's Apps button has <i>Export estimate for QuickBooks Desktop (.iif)</i> - File &gt; Utilities &gt; Import &gt; IIF Files.</p></div>`;
    wireCopy(el);
    const setQ = o => S.set('apps.qbo', Object.assign(S.get('apps.qbo', {}), o));
    const it = el.querySelector('[data-q="item"]'); if (it) it.onchange = () => setQ({ itemId: it.value, itemName: it.selectedOptions[0].textContent });
    const aw = el.querySelector('[data-q="autoWon"]'); if (aw) aw.onchange = () => setQ({ autoWon: aw.checked });
    UI.acts(el, {
      qon: async () => {
        const f = el.querySelector('[data-form="qbo"]');
        setQ({ clientId: f.clientId.value.trim(), clientSecret: f.clientSecret.value.trim(), env: f.env.value, redirect: f.redirect.value.trim() === Q.redirect() && !Q.config().redirect ? '' : f.redirect.value.trim() });
        const co = await V.appRun('Waiting for QuickBooks sign-in...', () => Q.connect());
        if (co != null) { UI.toast('Connected to ' + (co || 'QuickBooks'), 'good'); again(); }
      },
      qoff: async () => { if (await UI.confirm('Disconnect QuickBooks', 'Bidally stops sending to QuickBooks. Nothing in QuickBooks is changed.', { ok: 'Disconnect', danger: true })) { await Q.disconnect(); again(); } },
      qitems: async () => { const items = await V.appRun('Reading QuickBooks items...', () => Q.items()); if (!items) return; it.innerHTML = `<option value="">Construction services (made if missing)</option>` + items.map(x => `<option value="${esc(x.id)}" ${x.id === c.itemId ? 'selected' : ''}>${esc(x.name)}</option>`).join(''); },
      qpush: async () => { const r = await V.appRun('Sending vendors...', () => Q.pushVendors(BD.db.all('vendors'))); if (r) UI.toast(`${r.made} vendor${r.made === 1 ? '' : 's'} created in QuickBooks, ${r.linked} matched`, 'good'); },
      qpull: async () => { const r = await V.appRun('Reading QuickBooks vendors...', () => Q.pullVendors()); if (r) UI.toast(`${r.added} vendor${r.added === 1 ? "" : "s"} added to the directory (${r.total} in QuickBooks)`, "good"); },
      qcsv: () => BD.download(Q.vendorCsv(), 'Vendors for QuickBooks.csv', 'text/csv'),
    });
  };


  PAGES.erp = function (el, again) {
    const E = A().erp, c = E.config(), on = E.connected();
    const sent = BD.db.all('bids', b => b.erp).sort((x, y) => BD.cmp(y.erp.at, x.erp.at)).slice(0, 12);
    el.innerHTML = (on ? `<div class="card app-conn on"><div class="row">${ic('check', 18)}<div><b>Connected to ${esc(c.company)}</b><small>${esc(E.base())}${(c.products || []).includes('erp') ? '' : ' · the ERP is not switched on for this company yet'}</small></div><span class="sp"></span><button class="btn sm" data-act="etest">Test</button><button class="btn sm ghost" data-act="eoff">Disconnect</button></div></div>
      <div class="card"><h3>Won bids</h3>
        <p class="muted small">When a bid is won, its estimate goes to the ERP: the client becomes a customer (if new), the project and estimate are made, and the ERP opens the job with one budget line per CSI division, markups spread in, so the job budget equals the bid. Sending the same bid again never makes a second job.</p>
        <div class="form"><div class="fld chk"><label><input type="checkbox" data-e="autoWon" ${c.autoWon ? 'checked' : ''}> Send automatically when a bid is marked Won</label></div></div>
        <table class="tbl small"><thead><tr><th>Bid</th><th>ERP job</th><th>Budget</th><th>Sent</th></tr></thead><tbody>${sent.map(b => `<tr><td>${esc(b.number || '')} ${esc(b.name)}</td><td>${b.erp.job ? esc(b.erp.job.number) : b.erp.erpOn === false ? '<span class="muted">Recorded (ERP not switched on)</span>' : '<span class="muted">Opening...</span>'}</td><td>${BD.fmt.money(b.erp.job ? b.erp.job.budget_cents / 100 : b.erp.total)}</td><td>${BD.fmt.dateTime(b.erp.at)}</td></tr>`).join('') || '<tr><td colspan="4" class="none">None yet. Mark a bid Won, or use its Apps button &gt; Send to the ERP.</td></tr>'}</tbody></table>
        ${sent.some(b => !b.erp.job && b.erp.erpOn !== false) ? `<div class="row"><span class="sp"></span><button class="btn sm" data-act="erefresh">Check for jobs</button></div>` : ''}</div>`
      : `<div class="card app-conn"><h3>Connect the ERP</h3>
      ${steps('Where to get the address and key', [
        'The <b>address</b> is where your company\'s A2Z suite runs, for example <i>https://api.yourcompany.com</i> (or <i>http://localhost:8787</i> on a test computer).',
        'The <b>API key</b> is made by the suite\'s administrator for this company (<i>Bidally desktop</i>, scope <i>bidally:write</i>). It starts with <b>a2z_</b> and is shown once.',
        'Paste both below and choose Connect. Bidally checks them and shows the company name.'])}
      <form class="form grid2" data-form="erp">
        <div class="fld full"><label>ERP address</label><input name="url" value="${esc(c.url)}" placeholder="https://api.yourcompany.com"></div>
        <div class="fld full"><label>API key</label><input name="key" type="password" value="" placeholder="a2z_..."><small>Kept on this computer only</small></div>
      </form><div class="row"><span class="sp"></span><button class="btn primary" data-act="eon">${ic('plug', 15)} Connect</button></div></div>`);
    const aw = el.querySelector('[data-e="autoWon"]'); if (aw) aw.onchange = () => S.set('apps.erp', Object.assign(E.config(), { autoWon: aw.checked }));
    UI.acts(el, {
      eon: async () => {
        const f = el.querySelector('[data-form="erp"]'), url = f.url.value.trim(), key = f.key.value.trim();
        if (!/^https?:\/\//.test(url)) return UI.toast('The address should start with https://', 'warn');
        if (!/^a2z_/.test(key)) return UI.toast('The API key starts with a2z_', 'warn');
        const r = await V.appRun('Checking the ERP...', () => E.connect(url, key));
        if (r) UI.toast('Connected to ' + r.company, 'good'); else E.disconnect();
        again();
      },
      eoff: async () => { if (await UI.confirm('Disconnect the ERP', 'Bidally stops sending won bids to the ERP. Nothing in the ERP is changed.', { ok: 'Disconnect', danger: true })) { E.disconnect(); again(); } },
      etest: async () => { const r = await V.appRun('Checking the ERP...', () => E.connect(E.config().url, S.get('apps.erp.key', ''))); if (r) { UI.toast('The ERP answered: ' + r.company, 'good'); again(); } },
      erefresh: async () => { await V.appRun('Asking the ERP...', async () => { for (const b of sent) if (!b.erp.job) await E.refresh(b); return true; }); again(); },
    });
  };
  /** Send a bid to the ERP, then look once more a moment later for the job the ERP opens. */
  V.sendToErp = async function (bid, quiet) {
    const E = A().erp;
    const r = quiet ? await E.sendWon(bid).catch(e => { UI.toast(e.message, 'warn', 7000); return null; }) : await V.appRun('Sending to the ERP...', () => E.sendWon(bid));
    if (!r) return null;
    const say = x => UI.toast(x.job ? `ERP job ${x.job.number} opened: ${BD.fmt.money(x.job.budget_cents / 100)}` : x.erpOn === false ? 'Recorded in the suite. The ERP is not switched on for this company, so no job was opened.' : 'Sent to the ERP. The job is being opened.', x.job ? 'good' : 'info', 6000);
    if (r.job || r.erpOn === false) { say(r); BD.app.render(); return r; }
    setTimeout(async () => { try { const x = await E.refresh(BD.db.get('bids', bid.id) || bid); if (x) { say(x); BD.app.render(); } } catch (e) { console.warn(e); } }, 2500);
    say(r);
    return r;
  };

  // ---------------------------------------------------------------- Outlook: email dialog
  V.useOutlook = () => A().m365.connected() && S.get('apps.outlook', { useForMail: true }).useForMail !== false;
  /** Write and send an email from Outlook. m: {to, cc, bcc (arrays or comma text), subject, text, attachments:[{name, bytes}], title}. Resolves true when sent. */
  V.compose = function (m) {
    const list = x => Array.isArray(x) ? x.join(', ') : (x || '');
    const atts = (m.attachments || []).filter(a => a && a.bytes);
    return new Promise(res => {
      const body = UI.h(`<div class="compose"><div class="from muted small">${ic('mail', 14)} From ${esc((A().m365.account() || {}).email || 'Outlook')}</div>
        <div class="fld"><label>To</label><input data-m="to" value="${esc(list(m.to))}"></div>
        ${m.cc ? `<div class="fld"><label>Cc</label><input data-m="cc" value="${esc(list(m.cc))}"></div>` : ''}
        ${m.bcc != null ? `<div class="fld"><label>Bcc</label><input data-m="bcc" value="${esc(list(m.bcc))}"></div>` : ''}
        <div class="fld"><label>Subject</label><input data-m="subject" value="${esc(m.subject || '')}"></div>
        <div class="fld"><label>Message</label><textarea data-m="text" rows="12">${esc(m.text || '')}</textarea></div>
        ${atts.length ? `<div class="atts">${atts.map((a, i) => `<label class="att"><input type="checkbox" data-att="${i}" checked>${ic('file', 14)} ${esc(a.name)} <small>${BD.fmt.bytes(a.bytes.length)}</small></label>`).join('')}</div>` : ''}
        ${m.note ? `<p class="muted small">${esc(m.note)}</p>` : ''}</div>`);
      const split = s => String(s || '').split(/[,;\s]+/).filter(x => /@/.test(x));
      UI.modal({
        title: m.title || 'Email', wide: true, body, onClose: v => res(!!v), actions: [{ label: 'Cancel', value: false }, {
          label: 'Send with Outlook', primary: true, value: true, fn: async (b, btn) => {
            const g = k => { const i = b.querySelector(`[data-m="${k}"]`); return i ? i.value : ''; };
            const msg = { to: split(g('to')), cc: split(g('cc')), bcc: split(g('bcc')), subject: g('subject'), text: g('text'), attachments: atts.filter((a, i) => { const c = b.querySelector(`[data-att="${i}"]`); return !c || c.checked; }) };
            if (!msg.to.length && !msg.bcc.length) { UI.toast('Add at least one email address', 'warn'); return false; }
            btn.disabled = true; btn.textContent = 'Sending...';
            const r = await V.appRun('Sending from Outlook...', () => A().outlook.send(msg));
            if (!r) { btn.disabled = false; btn.textContent = 'Send with Outlook'; return false; }
            UI.toast(`Sent to ${msg.to.concat(msg.bcc).length} recipient${msg.to.concat(msg.bcc).length === 1 ? '' : 's'}`, 'good');
            if (m.bidId) BD.log(m.bidId, 'apps', `Email sent from Outlook: ${msg.subject}`);
          },
        }],
      });
    });
  };

  // ---------------------------------------------------------------- Outlook: a bid invitation email becomes a bid
  V.importFromOutlook = async function () {
    if (!A().m365.connected()) { if (await UI.confirm('Connect Outlook', 'Connect Microsoft 365 first to read bid invitations from your inbox.', { ok: 'Open Apps' })) BD.go('#/apps/outlook'); return; }
    const body = UI.h(`<div class="mail-pick"><div class="copy-row"><input data-q placeholder="Search subject, sender or text"><button class="btn sm" data-go>${ic('search', 13)}</button></div><div class="mail-list"><p class="muted">Reading your inbox...</p></div></div>`);
    const md = UI.modal({ title: 'Import a bid invitation from Outlook', wide: true, body });
    const list = body.querySelector('.mail-list');
    const load = async () => {
      const ms = await V.appRun('Reading your inbox...', () => A().outlook.inbox(body.querySelector('[data-q]').value.trim()));
      if (!ms) return;
      const used = new Set(BD.db.all('bids').map(b => b.ms && b.ms.messageId).filter(Boolean));
      list.innerHTML = ms.length ? ms.map(m => `<button class="mail ${m.bid ? 'bidish' : ''}" data-mid="${esc(m.id)}" ${used.has(m.id) ? 'disabled' : ''}>
          <span class="m-top"><b>${esc(m.subject)}</b><small>${BD.fmt.dateTime(m.at)}</small></span>
          <span class="m-from">${esc(m.from.name || '')} &lt;${esc(m.from.address || '')}&gt;${m.bid ? ' ' + UI.pill('Bid invitation', 'blue') : ''}${used.has(m.id) ? ' ' + UI.pill('Imported', 'green') : ''}</span>
          <span class="m-prev muted">${esc(m.preview.slice(0, 180))}</span></button>`).join('') : '<p class="muted">No emails with attachments found.</p>';
      list.querySelectorAll('[data-mid]').forEach(b => b.onclick = async () => {
        const msg = await V.appRun('Downloading the email and its files...', () => A().outlook.message(b.dataset.mid));
        if (!msg) return;
        md.close();
        await V.bidFromEmail(msg);
      });
    };
    body.querySelector('[data-go]').onclick = load;
    body.querySelector('[data-q]').addEventListener('keydown', e => { if (e.key === 'Enter') load(); });
    load();
  };
  /** A new bid from an email: name from the subject, client from the sender, dates read from the text, files attached. */
  V.bidFromEmail = async function (msg) {
    const subj = msg.subject.replace(/^\s*((re|fw|fwd)\s*:\s*)+/i, '').replace(/^\s*(invitation to bid|request for (proposal|quote|pricing)|itb|rfp|rfq|bid invite|invitation)\s*[:\-–]\s*/i, '').trim();
    const dom = (msg.from.address || '').split('@')[1] || '';
    const company = msg.from.name && !/@/.test(msg.from.name) && !/\s/.test(msg.from.name.trim()) ? msg.from.name : dom.split('.').slice(-2, -1)[0] ? dom.split('.').slice(-2, -1)[0].replace(/^./, c => c.toUpperCase()) : '';
    const dates = BD.ai.extractDates ? BD.ai.extractDates(msg.text || '') : {};
    const due = (dates.bidDue && dates.bidDue.date) || '';
    const toLocal = v => !v ? '' : v.length <= 10 ? v + 'T14:00' : v.slice(0, 16);
    const bid = await V.newBid({ prefill: { name: subj || msg.subject, company, contact: msg.from.name || '', email: msg.from.address || '', bidDue: toLocal(due), source: (BD.ref.SOURCES.find(s => /email/i.test(s)) || '') }, attach: msg.files, intro: `From "${msg.subject}" - ${msg.files.length} attachment${msg.files.length === 1 ? '' : 's'} will be added and read.` });
    if (!bid) return null;
    bid.ms = Object.assign(bid.ms || {}, { messageId: msg.id });
    bid.dates = Object.assign({}, bid.dates, ...['jobWalk', 'rfiDue', 'start'].filter(k => dates[k] && !(bid.dates || {})[k]).map(k => ({ [k]: dates[k].date })));
    bid.notes = (bid.notes ? bid.notes + '\n\n' : '') + `Invitation email from ${msg.from.name || ''} <${msg.from.address || ''}>, ${BD.fmt.dateTime(msg.at)}:\n${msg.text.trim().slice(0, 4000)}`;
    await BD.db.put('bids', bid);
    BD.log(bid.id, 'apps', `Imported from Outlook: "${msg.subject}" with ${msg.files.length} file${msg.files.length === 1 ? '' : 's'}`);
    return bid;
  };

  // ---------------------------------------------------------------- SharePoint: pick files for a bid
  V.sharepointImport = async function (bid) {
    const SP = A().sharepoint;
    if (!SP.ready()) { if (await UI.confirm('Set up SharePoint', 'Connect Microsoft 365 and choose a document library first.', { ok: 'Open Apps' })) BD.go('#/apps/sharepoint'); return; }
    let path = '';
    const body = UI.h(`<div class="sp-browse"><div class="crumbs"></div><div class="sp-items"><p class="muted">Loading...</p></div></div>`);
    const md = UI.modal({ title: 'Add files from SharePoint', wide: true, body, actions: [{ label: 'Cancel', value: false }, { label: 'Add selected files', primary: true, fn: async (b) => {
      const pick = [...b.querySelectorAll('[data-file]:checked')].map(i => items[+i.dataset.file]);
      if (!pick.length) { UI.toast('Tick the files to add', 'warn'); return false; }
      const files = await V.appRun('Downloading from SharePoint...', async busy => { const out = []; for (const it of pick) { busy.set('Downloading ' + it.name); out.push({ name: it.name, bytes: await SP.download(it) }); } return out; });
      if (!files) return false;
      await V.addFiles(bid, files, null, { note: 'From SharePoint' });
      BD.log(bid.id, 'apps', `${files.length} file${files.length === 1 ? '' : 's'} added from SharePoint`);
      UI.toast(`${files.length} files added - reading them now`, 'good');
      if (BD.currentRoute().parts[1] !== 'docs') BD.go(`#/bid/${bid.id}/docs`); else BD.app.render();
    } }] });
    let items = [];
    const open = async p => {
      path = p;
      const segs = path ? path.split('/') : [];
      body.querySelector('.crumbs').innerHTML = `<a data-p="">${esc(SP.config().driveName)}</a>` + segs.map((s, i) => ` › <a data-p="${esc(segs.slice(0, i + 1).join('/'))}">${esc(s)}</a>`).join('');
      body.querySelectorAll('.crumbs [data-p]').forEach(a => a.onclick = () => open(a.dataset.p));
      const r = await V.appRun('Reading SharePoint...', () => SP.list(path)); if (!r) return;
      items = r;
      body.querySelector('.sp-items').innerHTML = items.length ? items.map((it, i) => it.folder
        ? `<button class="sp-row folder" data-dir="${esc(it.name)}">${ic('folder', 16)} <b>${esc(it.name)}</b></button>`
        : `<label class="sp-row"><input type="checkbox" data-file="${i}" ${/\.pdf$/i.test(it.name) ? '' : ''}>${ic('file', 16)} ${esc(it.name)} <small class="muted">${BD.fmt.bytes(it.size || 0)} · ${BD.fmt.date(it.at)}</small></label>`).join('') : '<p class="muted">This folder is empty.</p>';
      body.querySelectorAll('[data-dir]').forEach(b => b.onclick = () => open((path ? path + '/' : '') + b.dataset.dir));
    };
    open('');
    return md;
  };

  // ---------------------------------------------------------------- the Apps button on a bid
  V.bidApps = function (bid, anchor) {
    const ap = A(), go = id => BD.go('#/apps/' + id);
    const est = BD.ai.currentEstimate(bid.id);
    const items = [];
    items.push(ap.teams.connected() ? { label: 'Post to Teams...', icon: 'chat', fn: () => V.postToTeams(bid) } : { label: 'Connect Teams...', icon: 'chat', fn: () => go('teams') });
    if (ap.m365.connected()) {
      items.push({ label: bid.ms && bid.ms.events ? 'Update dates on Outlook calendar' : 'Put dates on Outlook calendar', icon: 'calendar', fn: async () => { const n = await V.appRun('Adding to your calendar...', () => ap.outlook.calendar(bid)); if (n) { UI.toast(`${n} events on your Outlook calendar`, 'good'); BD.app.render(); } } });
      items.push({ label: 'Email the client...', icon: 'mail', fn: () => V.compose({ title: 'Email the client', bidId: bid.id, to: bid.client && bid.client.email ? [bid.client.email] : [], subject: bid.name, text: `Hello ${((bid.client && bid.client.contact) || '').split(' ')[0]},\n\n\n\nThank you,\n${BD.user()}\n${(S.get('company', {})).name || ''}` }) });
    } else items.push({ label: 'Connect Outlook...', icon: 'mail', fn: () => go('outlook') });
    if (ap.sharepoint.ready()) {
      items.push({ label: 'Sync files to SharePoint', icon: 'cloud', fn: async () => { const r = await V.appRun('Copying to SharePoint...', busy => ap.sharepoint.sync(bid, t => busy.set(t))); if (r) { UI.toast(r.uploaded ? `${r.uploaded} files copied to SharePoint` : 'SharePoint is already up to date', 'good'); BD.app.render(); } } });
      items.push({ label: 'Add files from SharePoint...', icon: 'download', fn: () => V.sharepointImport(bid) });
      if (bid.sp && bid.sp.url) items.push({ label: 'Open the SharePoint folder', icon: 'folder', fn: () => window.open(bid.sp.url, '_blank', 'noopener') });
    } else items.push({ label: 'Connect SharePoint...', icon: 'cloud', fn: () => go('sharepoint') });
    if (ap.qbo.connected()) items.push({ label: bid.qbo ? `Update QuickBooks estimate ${bid.qbo.docNumber || ''}` : 'Send estimate to QuickBooks', icon: 'ledger', disabled: !est, fn: async () => { const r = await V.appRun('Sending to QuickBooks...', () => ap.qbo.sendEstimate(bid)); if (r) { UI.toast(`QuickBooks estimate ${r.docNumber || r.estimateId}: ${BD.fmt.money(r.total)}`, 'good'); BD.app.render(); } } });
    else items.push({ label: 'Connect QuickBooks...', icon: 'ledger', fn: () => go('quickbooks') });
    items.push({ label: 'Export estimate for QuickBooks Desktop (.iif)', icon: 'download', disabled: !est, fn: () => { try { BD.download(ap.qbo.iif(bid), `${bid.number || bid.name} estimate.iif`, 'text/plain'); } catch (e) { UI.toast(e.message, 'warn'); } } });
    if (ap.erp.connected()) items.push({ label: bid.erp ? (bid.erp.job ? `ERP job ${bid.erp.job.number}` : 'Check the ERP job') : 'Send to the ERP', icon: 'layers', disabled: !bid.erp && !est, fn: () => bid.erp ? (bid.erp.job ? BD.go('#/apps/erp') : V.appRun('Asking the ERP...', () => ap.erp.refresh(bid)).then(r => { if (r) { UI.toast(r.job ? `ERP job ${r.job.number} opened` : 'The ERP has not opened the job yet', r.job ? 'good' : 'info'); BD.app.render(); } })) : V.sendToErp(bid) });
    else items.push({ label: 'Connect the ERP...', icon: 'layers', fn: () => go('erp') });
    items.push('-', { label: 'Manage apps...', icon: 'apps', fn: () => BD.go('#/apps') });
    UI.menu(anchor, items);
  };
  V.postToTeams = async function (bid) {
    const r = await UI.form('Post to Teams', [{ key: 'title', label: 'Headline', value: `${BD.ref.status(bid.status).label}: ${bid.name}` }, { key: 'text', label: 'Message (optional)', type: 'textarea', rows: 3, placeholder: 'e.g. Need help with the millwork takeoff by Thursday' }], { ok: 'Post' });
    if (!r) return;
    const ok = await V.appRun('Posting to Teams...', () => A().teams.post(bid, r.title, r.text));
    if (ok) { UI.toast('Posted to Teams', 'good'); BD.log(bid.id, 'apps', 'Shared to Teams: ' + r.title); }
  };

  // when a bid is won, QuickBooks can get the estimate straight away
  BD.on('bid-status', async (bid, status) => {
    const Q = A().qbo;
    if (status !== 'won' || !Q.connected() || !Q.config().autoWon) return;
    try { const r = await Q.sendEstimate(bid); UI.toast(`QuickBooks estimate ${r.docNumber || r.estimateId} created`, 'good'); } catch (e) { UI.toast('QuickBooks: ' + e.message, 'warn', 7000); }
  });
  // ...and the ERP gets the job
  BD.on('bid-status', async (bid, status) => {
    const E = A().erp;
    if (status !== 'won' || !E.connected() || !E.config().autoWon || bid.erp) return;
    if (!BD.ai.currentEstimate(bid.id)) return UI.toast('Not sent to the ERP: this bid has no estimate yet', 'warn', 6000);
    await V.sendToErp(bid, true);
  });
})();
