/* Rooms: the simple way in.
 *
 * Nobody should have to know an address or paste a link to work with the person at the next desk.
 * Whoever runs the firm sets the Studio server up once - one setup code, or nothing at all on the
 * office network, where the app finds it by itself. After that this panel shows the rooms you may
 * walk into: their name, who is hosting, who is in them, and a Join button.
 *
 * A room is given to people, to groups (QC, Drafting), to a whole firm, or to everyone, and each of
 * them gets a part to play: host, markup, QC, or looking only. Looking only is kept by the server,
 * not just by hiding buttons here. */
(function () {
  'use strict';
  const GP = window.GP, tr = GP.tr;
  const R = GP.studioRooms = {};
  const S = () => GP.settings;
  const ST = () => GP.studio;
  const esc = GP.esc;

  R.ROLES = () => [
    ['host', tr('Host'), tr('runs the room, ends it, decides who may do what')],
    ['edit', tr('Markup'), tr('draws, measures and comments')],
    ['qc', tr('QC'), tr('marks up and signs work off as checked')],
    ['view', tr('View'), tr('looks only - the server refuses their edits')],
  ];
  R.roleName = r => (R.ROLES().find(x => x[0] === r) || [r, r])[1];

  // ---------------------------------------------------------------- asking every server we know
  /** Being signed in is your way in: the server checks the pass it signed for you, or your A2Z
   *  licence key, and knows who you are - so there is no second password and no access code to pass
   *  round. The pass comes first, because an account is how nearly everybody signs in. */
  R.creds = function (srv) {
    const h = {};
    const pass = (GP.settings.get('account', null) || {}).pass;
    if (pass) h['x-studio-pass'] = pass;
    const key = GP.license && GP.license.key && GP.license.key();
    if (key) h['x-studio-license'] = key;
    if (srv && srv.access) h['x-studio-access'] = srv.access;
    if (srv && srv.admin) h['x-studio-admin'] = srv.admin;
    return h;
  };
  const q = (srv, path, extra) => {
    const u = new URL(GP.studio.address(srv.base) + path);
    const me = GP.studio.me();
    if (me.email) u.searchParams.set('who', me.email);
    if (me.name) u.searchParams.set('name', me.name);
    for (const [k, v] of Object.entries(extra || {})) u.searchParams.set(k, v);
    return fetch(u.toString(), { headers: R.creds(srv) });
  };
  R.ask = async function (srv, path, extra) {
    const r = await q(srv, path, extra);
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(j.error || r.statusText), j);
    // a firm that has registered Dropbox, Drive, OneDrive or Box once sets everybody up by this alone
    if (j && j.cloud && GP.cloud && GP.cloud.adopt) GP.cloud.adopt(j.cloud);
    return j;
  };
  R.put = async function (srv, path, body) {
    if (path === '/studio/directory' && body && body.cloud && GP.cloud && GP.cloud.adopt) GP.cloud.adopt(body.cloud);
    const u = new URL(GP.studio.address(srv.base) + path);
    const h = Object.assign({ 'content-type': 'application/json' }, R.creds(srv));
    const r = await fetch(u.toString(), { method: 'POST', headers: h, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(j.error || r.statusText), j);
    return j;
  };

  /** Every room this person may walk into, on every server the firm has, plus the office network. */
  R.rooms = async function (opts) {
    const out = [], trouble = [];
    const servers = (opts && opts.only) ? [opts.only] : GP.studio.known().slice();
    if ((opts && opts.local) && GP.host && GP.host.studioScan) {
      try {
        for (const f of await GP.host.studioScan(S().get('studio_port', 37218))) {
          if (!servers.some(x => GP.studio.address(x.base) === f.base)) servers.push({ id: 'lan:' + f.ip, name: tr('On the office network'), base: f.base, access: '', lan: true });
        }
      } catch (e) { }
    }
    await Promise.all(servers.map(async srv => {
      try {
        const j = await R.ask(srv, '/studio/rooms');
        for (const x of j.sessions || []) out.push(Object.assign({ srv }, x));
      } catch (e) { trouble.push({ srv, error: e.message, access: !!e.access }); }
    }));
    out.sort((a, b) => (b.people - a.people) || String(b.started).localeCompare(String(a.started)));
    R.last = { rooms: out, trouble, at: Date.now() };
    return R.last;
  };

  // ---------------------------------------------------------------- the panel, with no session on
  /** The place being looked at: one country's server, every place at once, or the office network. */
  R.place = () => S().get('studio_place', 'all');
  R.setPlace = (app, v) => { S().set('studio_place', v); GP.studio.refresh(); };
  R.placeList = () => {
    const known = GP.studio.known();
    const out = [['all', tr('Every place')]];
    for (const x of known) out.push([x.id, x.region ? x.name + ' - ' + x.region : x.name]);
    if (GP.host && GP.host.studioScan) out.push(['lan', tr('On the office network')]);
    return out;
  };
  R.panel = function (app, el) {
    const servers = GP.studio.known();
    const box = document.createElement('div');
    box.className = 'rooms-box';
    if (!servers.length && !(GP.host && GP.host.studioScan)) {
      box.innerHTML = `<p class="hint">${esc(tr('Studio is not set up on this computer yet. Paste the setup code your administrator gave you - one line, once - and the rooms your firm is working in will appear here.'))}</p>
        <div class="sp-btns"><button data-r="setup" class="primary">${tr('Paste the setup code')}</button><button data-r="servers">${tr('Set it up by hand...')}</button></div>`;
    } else {
      const me = GP.studio.me();
      const places = R.placeList();
      box.innerHTML = `
        <div class="rooms-who">${me.email
          ? tr('Signed in as {n}').replace('{n}', esc(me.name || me.email)) + (me.org ? ' · ' + esc(me.org) : '')
          : tr('Not signed in - Guava PDF needs a licence to use Studio')}</div>
        ${places.length > 2 ? `<div class="rooms-place"><label>${tr('Place')}</label><select data-r="place">${places.map(x => `<option value="${esc(x[0])}"${x[0] === R.place() ? ' selected' : ''}>${esc(x[1])}</option>`).join('')}</select></div>` : ''}
        <div class="sp-btns"><button data-r="new" class="primary">${tr('New room')}</button><button data-r="refresh">${tr('Refresh')}</button><button data-r="more">${tr('More...')}</button></div>
        <div class="rooms-list"><p class="hint">${tr('Looking for rooms...')}</p></div>`;
      R.fill(app, box.querySelector('.rooms-list'));
    }
    box.addEventListener('change', e => { if (e.target.dataset.r === 'place') R.setPlace(app, e.target.value); });
    box.addEventListener('click', async e => {
      const a = e.target.dataset.r;
      if (a === 'place') return;
      if (a === 'setup') await GP.studio.applySetup(app);
      if (a === 'servers') await GP.studio.serverManager(app);
      if (a === 'new') await R.newRoom(app);
      if (a === 'refresh') R.fill(app, box.querySelector('.rooms-list'), true);
      if (a === 'more') R.more(app, e.target);
      const row = e.target.closest('.room-row');
      if (row) {
        const k = +row.dataset.k, got = (R.last && R.last.rooms[k]);
        if (got) GP.studio.joinWith(app, { base: GP.studio.address(got.srv.base), id: got.id, key: got.key });
      }
    });
    el.appendChild(box);
    return box;
  };
  R.more = function (app, at) {
    const r = at.getBoundingClientRect();
    GP.dialogs.menu(r.left, r.bottom + 2, [
      { label: tr('People and groups...'), fn: () => R.directory(app) },
      { label: tr('Studio servers...'), fn: () => GP.studio.serverManager(app) },
      { label: tr('Paste a setup code...'), fn: () => GP.studio.applySetup(app) },
      { label: tr('Copy the setup code for my team'), fn: () => R.copySetup(app) },
      '-',
      { label: tr('Join with an invitation...'), fn: () => GP.studio.joinPick(app) },
    ]);
  };
  R.copySetup = async function (app) {
    const list = GP.studio.servers();
    if (!list.length) return GP.dialogs.alert(tr('Add a Studio server first.'), tr('Setup code'));
    const code = GP.studio.setupCode(list);
    const body = document.createElement('div');
    body.innerHTML = `<p>${esc(tr('Send this to your team. Each person pastes it once (Studio panel > More > Paste a setup code) and never needs an address again.'))}</p>
      <textarea class="studio-inv" rows="4" readonly>${esc(code)}</textarea>
      <p class="hint">${esc(tr('It carries the server access code, so send it to your own people only. It is deliberately left out of the shared setup profile.'))}</p>`;
    const ok = await GP.dialogs.modal(tr('Setup code'), body, [{ label: tr('Close'), value: false }, { label: tr('Copy'), value: true, primary: true }], { wide: true });
    if (ok) { try { await navigator.clipboard.writeText(code); GP.dialogs.toast(tr('Copied')); } catch (e) { } }
  };

  /** The list itself: what is running, and what you would be in it. */
  R.fill = async function (app, el, force) {
    if (!el) return;
    el.innerHTML = `<p class="hint">${tr('Looking for rooms...')}</p>`;
    if (force || !R._discovered || Date.now() - R._discovered > 300000) {
      R._discovered = Date.now();
      const had = GP.studio.known().length;
      try { await GP.studio.discover(); } catch (e) { }
      if (GP.studio.known().length !== had) return GP.studio.refresh();      // new places to choose from
    }
    let got;
    const place = R.place();
    const only = place !== 'all' && place !== 'lan' ? GP.studio.known().find(x => x.id === place) : null;
    try { got = await R.rooms({ local: place === 'all' || place === 'lan', only }); }
    catch (e) { el.innerHTML = `<p class="hint bad">${esc(e.message)}</p>`; return; }
    const rows = got.rooms.map((x, k) => `<div class="room-row" data-k="${k}">
        <div class="rr-top"><b>${esc(x.name)}</b><span class="rr-role role-${esc(x.role)}">${esc(R.roleName(x.role))}</span></div>
        <div class="hint">${esc(x.host ? tr('hosted by {who}').replace('{who}', x.host) : '')}${x.people ? ' · ' + esc(x.here.slice(0, 4).join(', ')) + (x.people > 4 ? ' +' + (x.people - 4) : '') : ' · ' + tr('nobody in it yet')}</div>
        <div class="hint rr-docs">${esc((x.docs || []).join(', ').slice(0, 80))}</div>
      </div>`).join('');
    el.innerHTML = (rows || `<p class="hint">${tr('No rooms are running that you may join. Start one with New room, and invite the people who should be in it.')}</p>`)
      + got.trouble.map(t => `<p class="hint bad">${esc(t.srv.name)}: ${esc(t.access ? tr('sign in with your Guava PDF licence, or give this server\'s access code (Studio servers...)') : t.error)}</p>`).join('');
  };

  // ---------------------------------------------------------------- who a room is for
  /** Pick people, groups and firms, each with what they may do. Returns [{kind, id, role}]. */
  R.invitePicker = async function (app, srv, start, title) {
    let dir = { people: [], groups: [], org: { name: '', domains: [] } };
    try { dir = await R.ask(srv, '/studio/directory'); } catch (e) { }
    let picked = (start || []).slice();
    const me = GP.studio.me().email;
    const body = document.createElement('div');
    body.className = 'inv-pick';
    const roleSel = (v, k) => `<select data-role="${k}">${R.ROLES().filter(r => r[0] !== 'host').map(r => `<option value="${r[0]}"${r[0] === v ? ' selected' : ''}>${esc(r[1])}</option>`).join('')}</select>`;
    const has = (kind, id) => picked.find(x => x.kind === kind && String(x.id || '').toLowerCase() === String(id || '').toLowerCase());
    const draw = () => {
      const people = (dir.people || []).filter(p => p.active !== false && p.email !== me);
      const ours = people.filter(p => !p.guest), guests = people.filter(p => p.guest);
      const line = (p, k) => { const on = has('person', p.email); return `<label class="inv-row"><input type="checkbox" data-kind="person" data-id="${esc(p.email)}"${on ? ' checked' : ''}><span class="nm">${esc(p.name || p.email)}</span><span class="hint">${esc(p.email)}</span>${on ? roleSel(on.role, 'person:' + p.email) : ''}</label>`; };
      const all = has('everyone');
      body.innerHTML = `
        <div class="inv-sec"><label class="inv-row"><input type="checkbox" data-kind="everyone" data-id=""${all ? ' checked' : ''}><span class="nm">${tr('Everyone who can reach this server')}</span>${all ? roleSel(all.role, 'everyone:') : ''}</label></div>
        ${(dir.groups || []).length ? `<div class="sp-t">${tr('Groups')}</div><div class="inv-sec">${dir.groups.map(g => { const on = has('group', g.name); return `<label class="inv-row"><input type="checkbox" data-kind="group" data-id="${esc(g.name)}"${on ? ' checked' : ''}><span class="nm">${esc(g.name)}</span><span class="hint">${(g.members || []).length} ${tr('people')}</span>${on ? roleSel(on.role, 'group:' + g.name) : ''}</label>`; }).join('')}</div>` : ''}
        ${ours.length ? `<div class="sp-t">${esc(dir.org && dir.org.name ? dir.org.name : tr('Our firm'))}</div><div class="inv-sec">${ours.map(line).join('')}</div>` : ''}
        ${guests.length ? `<div class="sp-t">${tr('People from other firms')}</div><div class="inv-sec">${guests.map(line).join('')}</div>` : ''}
        <div class="sp-t">${tr('Someone not on the list')}</div>
        <div class="inv-add"><input data-new="email" type="email" placeholder="name@theirfirm.com"><button data-add="1">${tr('Add')}</button></div>
        <p class="hint">${esc(tr('People you add from another firm are guests: they can join the rooms you invite them to, and nothing else.'))}</p>`;
    };
    draw();
    body.addEventListener('change', e => {
      const t = e.target;
      if (t.dataset.kind != null) {
        const kind = t.dataset.kind, id = t.dataset.id;
        if (t.checked) picked.push({ kind, id, role: 'edit' });
        else picked = picked.filter(x => !(x.kind === kind && String(x.id || '').toLowerCase() === String(id || '').toLowerCase()));
        draw();
      } else if (t.dataset.role) {
        const [kind, id] = t.dataset.role.split(':');
        const x = has(kind, id); if (x) x.role = t.value;
      }
    });
    body.addEventListener('click', e => {
      if (!e.target.dataset.add) return;
      const inp = body.querySelector('[data-new=email]');
      const v = String(inp.value || '').trim().toLowerCase();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v)) return GP.dialogs.toast(tr('That is not an email address'));
      if (!(dir.people || []).some(p => p.email === v)) dir.people.push({ email: v, name: v, guest: true, active: true });
      if (!has('person', v)) picked.push({ kind: 'person', id: v, role: 'edit' });
      draw();
    });
    const ok = await GP.dialogs.modal(title || tr('Who is this room for?'), body, [
      { label: tr('Cancel'), value: null },
      { label: tr('OK'), primary: true, value: () => picked },
    ], { wide: true });
    return ok || null;
  };

  // ---------------------------------------------------------------- opening a room
  R.newRoom = async function (app) {
    if (GP.studio.link) return GP.dialogs.alert(tr('You are already in a room. Leave it first.'));
    if (!app.docs.length) return app.status(tr('Open a PDF first'));
    const servers = GP.studio.known();
    let pool = servers.slice();
    if (GP.host && GP.host.studioScan) pool = pool.concat([{ id: 'here', name: tr('On this computer - the office network'), here: true }]);
    if (!pool.length) { await GP.studio.applySetup(app); return; }
    const r = await GP.dialogs.form(tr('New room'), [
      { key: 'name', label: tr('Room name'), value: GP.basename(app.doc().name) + ' ' + tr('review') },
      { key: 'where', label: tr('Where'), type: 'select', options: pool.map(x => [x.id, x.here ? x.name : tr('On the {n} Studio server').replace('{n}', x.name)]), value: (R.place() !== 'all' && R.place() !== 'lan' && pool.some(x => x.id === R.place()) ? R.place() : (S().get('studio_where', '') || '').replace('srv:', '')) || pool[0].id },
      { key: 'who', label: tr('Who is it for'), type: 'select', options: [['pick', tr('Particular people and groups (choose next)')], ['all', tr('Anyone in the firm who can reach the server')]], value: 'pick' },
      { key: 'role', label: tr('What they may do'), type: 'select', options: R.ROLES().filter(x => x[0] !== 'host').map(x => [x[0], x[1] + ' - ' + x[2]]), value: 'edit' },
      { type: 'html', html: `<p class="hint">${tr('The documents open in this window are shared:')} ${app.docs.map(d => esc(d.doc.name)).join(', ')}.</p>` },
    ], { ok: tr('Open the room') });
    if (!r) return;
    const srv = pool.find(x => x.id === r.where) || pool[0];
    if (!srv.here && !GP.studio.servers().some(x => GP.studio.address(x.base) === GP.studio.address(srv.base))) {
      GP.studio.saveServers(GP.studio.servers().concat([{ id: srv.id, name: srv.name, base: srv.base, access: srv.access || '', admin: srv.admin || '' }]));
    }
    let invited = [{ kind: 'everyone', id: '', role: r.role }];
    if (r.who === 'pick') {
      const got = await R.invitePicker(app, srv.here ? { base: 'http://127.0.0.1:' + S().get('studio_port', 37218) } : srv, [], tr('Who is this room for?'));
      if (!got) return;
      invited = got.length ? got : [{ kind: 'everyone', id: '', role: r.role }];
    }
    return GP.studio.start(app, { name: r.name, where: srv.here ? 'here' : 'srv:' + srv.id, role: r.role, invited });
  };

  // ---------------------------------------------------------------- the firm's people and groups
  /** Accounts: who can sign in, and which computer each license is on.
   *
   *  One license works on one computer at a time. A person who has changed computer - or whose
   *  laptop was lost, stolen or dropped in a river - is turned away on the new one until the seat
   *  is freed here. Freeing it takes a moment and is the only way a seat moves, which is what keeps
   *  one license from quietly ending up on four machines. */
  R.accounts = async function (app) {
    const servers = GP.studio.known();
    if (!servers.length) return GP.dialogs.alert(tr('Add a Studio server first, or paste your setup code.'), tr('Accounts'));
    const srv = servers.length === 1 ? servers[0] : await pickServer(app, servers);
    if (!srv) return;
    const call = async (what, b) => {
      const me = GP.settings.get('account', null) || {};
      const r = await fetch(GP.studio.address(srv.base) + '/studio/auth/' + what, {
        method: 'POST', cache: 'no-store',
        headers: Object.assign({ 'content-type': 'application/json' }, srv.admin ? { 'x-studio-admin': srv.admin } : {}),
        body: JSON.stringify(Object.assign({ email: me.email, sid: me.sid }, b || {})),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw Object.assign(new Error(j.error || ('the server answered ' + r.status)), { code: r.status });
      return j;
    };
    let list = [], days = 7;
    try { const r = await call('people'); list = r.people || []; days = r.days || 7; }
    catch (e) { return GP.dialogs.alert(e.code === 403 ? tr('Only an administrator can see accounts. Sign in as one, or set the server\'s admin code under Studio servers...') : e.message, tr('Accounts')); }

    const body = document.createElement('div');
    body.className = 'acct-man';
    const when = t => t ? new Date(t).toLocaleString() : '';
    const draw = () => {
      body.innerHTML = `
        <p class="hint">${esc(tr('People sign in with their email and password. One license works on one computer at a time, and a copy keeps working for {n} days away from the server.').replace('{n}', days))}</p>
        <table class="dir-tab"><tr><th>${tr('Name')}</th><th>${tr('Email')}</th><th>${tr('Signed in on')}</th><th>${tr('Last seen')}</th><th></th></tr>
        ${list.map((u, k) => `<tr data-u="${k}">
          <td>${esc(u.name || '')}${u.admin ? ' <span class="hint">· ' + tr('administrator') + '</span>' : ''}${u.disabled ? ' <span class="hint">· ' + tr('turned off') + '</span>' : ''}</td>
          <td>${esc(u.email)}</td>
          <td>${u.signedIn ? esc(u.device || tr('a computer')) : '<span class="hint">' + tr('nowhere') + '</span>'}</td>
          <td class="hint">${esc(when(u.lastSeen))}</td>
          <td class="c">${u.signedIn ? `<button data-a="free">${tr('Free the seat')}</button>` : ''}
            <button data-a="pw">${tr('Set a password')}</button>
            <button data-a="off">${u.disabled ? tr('Turn on') : tr('Turn off')}</button></td>
        </tr>`).join('')}</table>
        <div class="dir-add"><input data-new="email" type="email" placeholder="name@a2zmillwork.com"><input data-new="name" placeholder="${tr('Name')}"><button data-a="add">${tr('Add a person')}</button></div>`;
    };
    const refresh = async () => { try { const r = await call('people'); list = r.people || []; } catch (e) { } draw(); };
    draw();
    body.onclick = async e => {
      const b = e.target.closest('button'); if (!b) return;
      const row = b.closest('tr[data-u]'), u = row ? list[+row.dataset.u] : null;
      try {
        if (b.dataset.a === 'free' && u) {
          if (!await GP.dialogs.confirm(tr('Free {name}\'s license, so it can be signed in on another computer? The computer it is on now stops being able to mark up.').replace('{name}', u.name || u.email), tr('Accounts'), tr('Free it'))) return;
          const r = await call('free', { free: u.email });
          GP.dialogs.toast(tr('Freed. It was on {device}.').replace('{device}', r.was || tr('a computer')), 5000);
          return refresh();
        }
        if (b.dataset.a === 'pw' && u) {
          const sug = (await call('suggest')).password;
          const pw = await GP.dialogs.prompt(tr('A new password for {name}. Read it out to them - they can keep this one.').replace('{name}', u.name || u.email), sug, tr('Set a password'));
          if (!pw) return;
          await call('put', { who: { email: u.email, password: pw } });
          GP.dialogs.alert(tr('Done. {name} signs in with {email} and this password: {pw}').replace('{name}', u.name || u.email).replace('{email}', u.email).replace('{pw}', pw) + '\n\n' + tr('Setting a password also signs them out everywhere, so they start fresh on one computer.'), tr('Set a password'));
          return refresh();
        }
        if (b.dataset.a === 'off' && u) { await call('put', { who: { email: u.email, disabled: !u.disabled } }); return refresh(); }
        if (b.dataset.a === 'add') {
          const mail = body.querySelector('[data-new=email]').value.trim(), name = body.querySelector('[data-new=name]').value.trim();
          if (!mail) return;
          const pw = (await call('suggest')).password;
          await call('put', { who: { email: mail, name, role: 'edit', password: pw } });
          GP.dialogs.alert(tr('{name} can sign in with {email} and this password: {pw}').replace('{name}', name || mail).replace('{email}', mail).replace('{pw}', pw), tr('Add a person'));
          return refresh();
        }
      } catch (err) { GP.dialogs.alert(err.message, tr('Accounts')); }
    };
    await GP.dialogs.modal(tr('Accounts'), body, [{ label: tr('Close'), value: null, primary: true }]);
  };

  R.directory = async function (app) {
    const servers = GP.studio.known();
    if (!servers.length) return GP.dialogs.alert(tr('Add a Studio server first, or paste your setup code.'), tr('People and groups'));
    const srv = servers.length === 1 ? servers[0] : await pickServer(app, servers);
    if (!srv) return;
    let dir;
    try { dir = await R.ask(srv, '/studio/directory'); }
    catch (e) { return GP.dialogs.alert(e.access ? tr('That server needs its access code (Studio servers...).') : e.message, tr('People and groups')); }
    dir.org = dir.org || { name: '', domains: [] };
    const body = document.createElement('div');
    body.className = 'dir-man';
    const draw = () => {
      const people = dir.people || [];
      body.innerHTML = `
        <div class="form">
          <div class="form-row"><label>${tr('Firm name')}</label><input data-o="name" value="${esc(dir.org.name || '')}" placeholder="A2Z Millwork Design LLC"></div>
          <div class="form-row"><label>${tr('Our email domains')}</label><input data-o="domains" value="${esc((dir.org.domains || []).join(', '))}" placeholder="a2zmillwork.com"></div>
        </div>
        <p class="hint">${esc(tr('Anyone with one of these domains is one of your people; everyone else is a guest from another firm. A seat lets someone open rooms of their own - guests join the rooms they are invited to.'))}</p>
        <div class="sp-t">${tr('Cloud storage for the firm')}</div>
        <p class="hint">${esc(tr('Register each service once here and nobody else has to: everyone who signs in gets the setup, and File > Cloud accounts becomes a single Sign in button. A desktop app\'s client id is not a secret - these services publish them.'))}</p>
        <table class="dir-tab">${[['dropbox', 'Dropbox'], ['gdrive', 'Google Drive'], ['onedrive', 'OneDrive'], ['box', 'Box']].map(([k, n]) => `<tr>
          <td style="width:7em">${esc(n)}</td>
          <td><input data-c="${k}:id" value="${esc(((dir.cloud || {})[k] || {}).id || '')}" placeholder="${tr('App key / client ID')}"></td>
          <td><input data-c="${k}:secret" type="password" value="${esc(((dir.cloud || {})[k] || {}).secret || '')}" placeholder="${tr('Client secret (Box, Google)')}"></td></tr>`).join('')}</table>
        <p class="hint">${esc(tr('Sign-in return address to register with each service:'))} <code>${esc(GP.cloud ? GP.cloud.redirectUri() : '')}</code></p>
        <div class="sp-t">${tr('Tell the team')}</div>
        <div class="form">
          <div class="form-row"><label>${tr('Where your team talks')}</label><select data-n="kind"><option value="">${tr('Nowhere - do not send anything')}</option><option value="teams"${(dir.notify || {}).kind === 'teams' ? ' selected' : ''}>Microsoft Teams</option><option value="slack"${(dir.notify || {}).kind === 'slack' ? ' selected' : ''}>Slack</option></select></div>
          <div class="form-row"><label>${tr('Channel webhook address')}</label><input data-n="webhook" value="${esc((dir.notify || {}).webhook || '')}" placeholder="https://..."></div>
        </div>
        <p class="hint">${esc(tr('In Teams: the channel menu > Connectors > Incoming Webhook. In Slack: an app with an Incoming Webhook. People in a room can then send "we are working on this" to the channel.'))}</p>
        <div class="sp-t">${tr('People')} (${people.length})</div>
        <table class="dir-tab"><tr><th>${tr('Name')}</th><th>${tr('Email')}</th><th>${tr('Firm')}</th><th>${tr('Groups')}</th><th>${tr('Seat')}</th><th>${tr('Admin')}</th><th>${tr('Active')}</th></tr>
        ${people.map((p, k) => `<tr data-p="${k}">
          <td><input data-f="name" value="${esc(p.name || '')}"></td>
          <td><input data-f="email" value="${esc(p.email || '')}"></td>
          <td class="hint">${esc(p.org || '')}${p.guest ? ' · ' + tr('guest') : ''}</td>
          <td><input data-f="groups" value="${esc((p.groups || []).join(', '))}" placeholder="QC, Drafting"></td>
          <td class="c"><input type="checkbox" data-f="seat"${p.seat ? ' checked' : ''}></td>
          <td class="c"><input type="checkbox" data-f="admin"${p.admin ? ' checked' : ''}></td>
          <td class="c"><input type="checkbox" data-f="active"${p.active !== false ? ' checked' : ''}></td>
        </tr>`).join('')}</table>
        <div class="dir-add"><input data-new="email" type="email" placeholder="name@a2zmillwork.com"><input data-new="name" placeholder="${tr('Name')}"><button data-a="add">${tr('Add a person')}</button></div>
        <div class="sp-t">${tr('Groups')}</div>
        <table class="dir-tab">${(dir.groups || []).map((g, k) => `<tr data-g="${k}">
          <td><input data-gf="name" value="${esc(g.name || '')}"></td>
          <td><input data-gf="members" value="${esc((g.members || []).join(', '))}" placeholder="name@firm.com, name2@firm.com"></td>
          <td class="c"><button data-a="delg">${tr('Remove')}</button></td></tr>`).join('')}</table>
        <div class="sp-btns"><button data-a="addg">${tr('Add a group')}</button></div>`;
    };
    draw();
    const read = () => {
      dir.cloud = dir.cloud || {};
      body.querySelectorAll('[data-c]').forEach(el => { const [k, f] = el.dataset.c.split(':'); dir.cloud[k] = dir.cloud[k] || {}; dir.cloud[k][f] = el.value.trim(); });
      for (const k of Object.keys(dir.cloud)) if (!dir.cloud[k].id) delete dir.cloud[k];
      dir.notify = dir.notify || { kind: '', webhook: '' };
      body.querySelectorAll('[data-n]').forEach(el => { dir.notify[el.dataset.n] = el.value; });
      body.querySelectorAll('[data-o]').forEach(el => {
        if (el.dataset.o === 'name') dir.org.name = el.value;
        else dir.org.domains = el.value.split(/[,\s]+/).map(x => x.trim().toLowerCase()).filter(Boolean);
      });
      body.querySelectorAll('tr[data-p]').forEach(tr2 => {
        const p = dir.people[+tr2.dataset.p];
        tr2.querySelectorAll('[data-f]').forEach(el => {
          const f = el.dataset.f;
          if (f === 'groups') p.groups = el.value.split(/[,]+/).map(x => x.trim()).filter(Boolean);
          else if (el.type === 'checkbox') p[f] = el.checked;
          else p[f] = el.value;
        });
      });
      body.querySelectorAll('tr[data-g]').forEach(tr2 => {
        const g = dir.groups[+tr2.dataset.g];
        tr2.querySelectorAll('[data-gf]').forEach(el => {
          if (el.dataset.gf === 'members') g.members = el.value.split(/[,\s]+/).map(x => x.trim().toLowerCase()).filter(Boolean);
          else g.name = el.value;
        });
      });
    };
    body.addEventListener('click', e => {
      const a = e.target.dataset.a;
      if (!a) return;
      read();
      if (a === 'add') {
        const em = String(body.querySelector('[data-new=email]').value || '').trim().toLowerCase();
        if (!em) return;
        const nm = String(body.querySelector('[data-new=name]').value || '').trim() || em;
        dir.people.push({ email: em, name: nm, org: em.split('@')[1] || '', groups: [], guest: !(dir.org.domains || []).includes(em.split('@')[1] || ''), seat: false, admin: false, active: true });
      }
      if (a === 'addg') (dir.groups = dir.groups || []).push({ name: '', members: [] });
      if (a === 'delg') dir.groups.splice(+e.target.closest('tr').dataset.g, 1);
      draw();
    });
    const ok = await GP.dialogs.modal(tr('People and groups'), body, [
      { label: tr('Cancel'), value: false },
      { label: tr('Save'), value: true, primary: true },
    ], { wide: true });
    if (!ok) return;
    read();
    try {
      await R.put(srv, '/studio/directory', dir);
      if (dir.cloud && GP.cloud && GP.cloud.adopt) GP.cloud.adopt(dir.cloud);     // so the setup code carries them too
      app.status(tr('{n} people saved').replace('{n}', (dir.people || []).length));
    } catch (e) {
      GP.dialogs.alert(e.admin ? tr('Changing the people list needs this server\'s administrator code. Put it in with Studio servers...') : e.message, tr('People and groups'));
    }
  };
  async function pickServer(app, servers) {
    const r = await GP.dialogs.form(tr('Which Studio server'), [
      { key: 's', label: tr('Server'), type: 'select', options: servers.map(x => [x.id, x.name]), value: servers[0].id },
    ], { noCustom: true });
    return r ? servers.find(x => x.id === r.s) : null;
  }
})();
