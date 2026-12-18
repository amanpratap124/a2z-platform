/* Guava Studio: working on drawings together.
 *  - Sessions: everyone invited opens the same PDFs and marks them up at the same time; each
 *    person's markups appear for the others as they're made. Attendees, chat, and a record of who
 *    did what. Hosted on this computer (people on the same network join) or on a Studio server.
 *  - Projects: a shared project folder (network drive, synced folder). Check a PDF out to edit
 *    it - nobody else can check it in meanwhile - and check it in again; every earlier version is
 *    kept and can be opened. (Desktop app.) */
(function () {
  'use strict';
  const GP = window.GP, tr = GP.tr;
  const ST = GP.studio = { link: null };
  const S = () => GP.settings;
  const strip = m => JSON.stringify(m, (k, v) => (k && k[0] === '_') ? undefined : v);

  // ---------------------------------------------------------------- a live session
  class Link {
    constructor(app, o) {
      Object.assign(this, { app, base: o.base.replace(/\/+$/, ''), id: o.id, key: o.key, member: o.member, name: o.name, owner: o.owner, docs: [], members: [], chat: [], record: [], lastSeq: 0, ended: null });
      this.theirs = []; this.restores = [];   // ids of markups others made, per document
      this.synced = new Map();          // doc number -> Map(markup id -> its JSON as last sent / received)
      this.queue = new Map(); this._t = null;
      this.onDoc = (d, what) => { if (what === 'markups' || what === 'doc') { const n = this.docs.indexOf(d); if (n >= 0 && !this.applying) this.schedule(n); } };
      GP.on('doc-changed', this.onDoc);
    }
    url(p, q = {}) { const u = new URL(this.base + '/studio/sessions/' + this.id + p); u.searchParams.set('key', this.key); for (const [k, v] of Object.entries(q)) u.searchParams.set(k, v); return u.toString(); }
    async post(p, body) { const r = await fetch(this.url(p), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(Object.assign({ member: this.member.id }, body)) }); const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || r.statusText); return j; }
    /** Treat the markups of `doc` as the session's document number n. */
    attach(doc, n) {
      this.docs[n] = doc; doc._studio = this;
      const map = new Map(); for (const m of doc.allMarkups()) map.set(m.id, strip(m));
      this.synced.set(n, map);
      // Undo and redo restore a whole snapshot of the markups: in a session they must only take back
      // your own changes, never other people's markups made since.
      const theirs = this.theirs[n] = this.theirs[n] || new Set();
      const restore = doc.restore;
      doc.restore = s => {
        const L = this; if (L.closed || doc._studio !== L) return restore.call(doc, s);
        const ms = JSON.parse(s.markups), cur = L.synced.get(n) || new Map();
        for (let p = 0; p < ms.length; p++) ms[p] = ms[p].filter(m => !theirs.has(m.id));
        for (const id of theirs) { const j = cur.get(id); if (j) { const m = JSON.parse(j); (ms[m.page] = ms[m.page] || []).push(m); } }
        return restore.call(doc, Object.assign({}, s, { markups: JSON.stringify(ms) }));
      };
      this.restores.push(() => { doc.restore = restore; });
    }
    schedule(n) { this.queue.set(n, true); clearTimeout(this._t); this._t = setTimeout(() => this.flush(), 120); }
    /** Send what changed in our documents since last time. */
    async flush() {
      const ops = [];
      for (const n of this.queue.keys()) {
        const d = this.docs[n]; if (!d) continue;
        const old = this.synced.get(n) || new Map(), now = new Map();
        for (const m of d.allMarkups()) {
          const j = strip(m); now.set(m.id, j);
          if (old.get(m.id) !== j) ops.push({ op: 'put', doc: n, id: m.id, m: JSON.parse(j) });
        }
        for (const [id, j] of old) if (!now.has(id)) { const m = JSON.parse(j); ops.push({ op: 'del', doc: n, id, kind: m.kind, page: m.page + 1 }); }
        this.synced.set(n, now);
      }
      this.queue.clear();
      if (!ops.length || this.ended) return;
      try { await this.post('/ops', { ops }); this.setStatus(''); }
      catch (e) { this.setStatus(tr('Not sent: {e}').replace('{e}', e.message)); for (const o of ops) this.queue.set(o.doc, true); this.synced.forEach((m, n) => { if (this.queue.has(n)) this.synced.set(n, new Map()); }); setTimeout(() => this.flush(), 3000); }
    }
    /** Markups from the others. */
    apply(ops) {
      const pages = new Map();
      this.applying = true;
      try {
        for (const o of ops) {
          if (o.seq) this.lastSeq = Math.max(this.lastSeq, o.seq);
          if (o.by === this.member.id) continue;
          const d = this.docs[o.doc]; if (!d) continue;
          const map = this.synced.get(o.doc) || new Map(); this.synced.set(o.doc, map);
          const old = d.find(o.id);
          if (old) { d.markups[old.page] = d.markups[old.page].filter(m => m.id !== o.id); pages.set(d, (pages.get(d) || new Set()).add(old.page)); }
          (this.theirs[o.doc] = this.theirs[o.doc] || new Set()).add(o.id);
          if (o.op === 'put' && o.m && o.m.page >= 0 && o.m.page < d.pageCount) {
            const m = JSON.parse(JSON.stringify(o.m));
            d.markups[m.page].push(m); map.set(m.id, strip(m));
            pages.set(d, (pages.get(d) || new Set()).add(m.page));
          } else map.delete(o.id);
        }
        pages.forEach((ps, d) => ps.forEach(p => d.changed('markups', p)));
      } finally { this.applying = false; }
    }
    connect() {
      if (this.es) this.es.close();
      const es = this.es = new EventSource(this.url('/events', { member: this.member.id, since: this.lastSeq }));
      es.onmessage = e => {
        let ev; try { ev = JSON.parse(e.data); } catch (err) { return; }
        if (ev.type === 'hello') {
          this.members = ev.members; this.ended = ev.ended; this.owner = ev.owner;
          this.presence = new Map((ev.presence || []).map(x => [x.who, x.p]));
          this.sessionDocs = ev.docs || [];
          if (ev.chat && ev.chat.length) this.chat = ev.chat;
          this.apply((ev.removed || []).map(r => ({ op: 'del', doc: r.doc, id: r.id, seq: r.seq })).concat(ev.ops || []));
          this.lastSeq = Math.max(this.lastSeq, ev.seq || 0);
          GP.studioLive.attach(this.app); GP.studioLive.paintAll();
          this.setStatus(''); ST.refresh();
        } else if (ev.type === 'ops') { this.apply(ev.ops); this.lastSeq = Math.max(this.lastSeq, ev.seq || 0); ST.refresh(true); }
        else if (ev.type === 'members') {
          const was = myRole(this, this.member.id);
          this.members = ev.members;
          const now = myRole(this, this.member.id);
          if (now !== was) { this.setStatus(''); GP.dialogs.toast(tr('You are now {r} in this room').replace('{r}', GP.studioRooms.roleName(now))); }
          GP.studioLive.paintAll(); ST.refresh();
        }
        else if (ev.type === 'presence') { GP.studioLive.got(this, ev.who, ev.p); }
        else if (ev.type === 'docs') { this.sessionDocs = ev.docs || []; GP.studioLive.gotDocs(this, ev); }
        else if (ev.type === 'chat') {
          this.chat.push(ev.chat); ST.refresh();
          if (ev.chat.who !== this.member.name) {
            const mine = (ev.chat.mentions || []).some(x => this.member.name.toLowerCase().startsWith(String(x).toLowerCase()));
            GP.dialogs.toast((mine ? '\u25cf ' : '') + ev.chat.who + ': ' + ev.chat.text.slice(0, 80));
            if (mine) GP.app && GP.app.status(tr('{who} wants you: {t}').replace('{who}', ev.chat.who).replace('{t}', ev.chat.text.slice(0, 120)));
          }
        }
        else if (ev.type === 'ended') { this.ended = ev.at; this.setStatus(tr('The session has ended. Your markups stay in your copy; save it to keep them.')); ST.refresh(); es.close(); }
      };
      es.onerror = () => { if (this.ended || this.closed) return; this.setStatus(tr('Reconnecting...')); es.close(); clearTimeout(this._rc); this._rc = setTimeout(() => this.connect(), 2500); };
    }
    setStatus(t) { this.status = t; const el = document.querySelector('.studio-status'); if (el) el.textContent = t; }
    invite() {
      const link = `guava-studio:${this.base}/${this.id}?key=${this.key}`;
      return tr('You are invited to the Guava PDF Studio session "{name}".').replace('{name}', this.name) + '\n' + tr('In Guava PDF: Studio > Join session, and paste this:') + '\n' + link;
    }
    close() { this.closed = true; GP.studioLive.detach(); this.restores.forEach(f => f()); if (this.es) this.es.close(); GP.off && GP.off('doc-changed', this.onDoc); this.docs.forEach(d => { if (d) delete d._studio; }); }
  }
  ST.Link = Link;
  /** "guava-studio:http://host:port/ID?key=K" (or the http address alone) -> {base, id, key}. */
  ST.parseInvite = function (text) {
    const m = String(text || '').match(/(https?:\/\/[^\s/]+)\/(?:studio\/sessions\/)?([A-Z0-9]{4}-[A-Z0-9]{4})\?key=([A-Za-z0-9]+)/);
    return m ? { base: m[1], id: m[2], key: m[3] } : null;
  };
  const b64 = bytes => { let s = ''; const C = 0x8000; for (let k = 0; k < bytes.length; k += C) s += String.fromCharCode.apply(null, bytes.subarray(k, k + C)); return btoa(s); };
  const pause = () => new Promise(r => setTimeout(r, 0));          // let the window paint between sheets

  /* A server that is not there usually does not say so: the address accepts the connection and then
   * nothing comes back. Without this, "Starting the session..." would sit there for ever. Every call
   * that goes out to a Studio server gives up after a while and can be stopped by hand. */
  const REPLY_WAIT = 60000;
  function waiting(ms = REPLY_WAIT) {
    const c = new AbortController();
    const t = setTimeout(() => { try { c.abort(new DOMException('The server did not answer in time', 'TimeoutError')); } catch (e) { c.abort(); } }, ms);
    return { signal: c.signal, stop() { try { c.abort(new DOMException('Stopped', 'AbortError')); } catch (e) { c.abort(); } }, done() { clearTimeout(t); } };
  }
  const stopped = e => e && (e.name === 'AbortError' || /^Stopped$/.test(String(e.message)));
  const tooSlow = e => e && (e.name === 'TimeoutError' || /did not answer in time/.test(String(e.message)));

  /** Start a session with open documents. */
  ST.start = async function (app, preset) {
    if (ST.link) return GP.dialogs.alert(tr('You are already in a session. Leave it first.'));
    const desktop = !!(GP.host && GP.host.studioHost);
    const open = app.docs.map((d, k) => [k, d.doc.name]);
    if (!open.length) return app.status(tr('Open a PDF first'));
    const servers = ST.servers();
    const where = (desktop ? [['here', tr('On this computer - the office network (nothing to set up)')]] : [])
      .concat(servers.map(x => ['srv:' + x.id, tr('On the {n} Studio server').replace('{n}', x.name)]))
      .concat([['other', tr('On another Studio server (type its address)')], ['manage', tr('Studio servers... (add or change them)')]]);
    const was = S().get('studio_where', desktop ? 'here' : (servers[0] ? 'srv:' + servers[0].id : 'other'));
    // the Rooms panel has already asked everything: open it without asking again
    const r = preset ? Object.assign({ who: GP.author(), listed: true, access: '', server: '' }, preset)
      : await GP.dialogs.form(tr('Start a Studio session'), [
      { key: 'name', label: tr('Session name'), value: GP.basename(app.doc().name) + ' ' + tr('review') },
      { key: 'who', label: tr('Your name'), value: GP.author() },
      { key: 'where', label: tr('Host it'), type: 'select', options: where, value: where.some(w => w[0] === was) ? was : where[0][0] },
      { key: 'server', label: tr('Address (only for "another Studio server")'), value: '', placeholder: 'studio.yourcompany.com' },
      { key: 'access', label: tr('Its access code'), type: 'password', value: '', placeholder: tr('If the server has one') },
      { key: 'listed', label: tr('Let people join from the list, without an invitation'), type: 'checkbox', value: S().get('studio_listed', true) },
      { type: 'html', html: `<p class="hint">${tr('The documents open in this window are shared:')} ${open.map(o => GP.esc(o[1])).join(', ')}. ${tr('Everyone sees the same pages; each person\'s markups appear for the others as they make them.')}</p>` },
      ]);
    if (!r) return;
    if (r.where === 'manage') { await ST.serverManager(app); return ST.start(app); }
    S().set('studio_where', r.where); S().set('author', r.who || GP.author()); S().set('studio_listed', !!r.listed);
    let base, local, access = '', newServer = null;
    if (r.where === 'here' && desktop) {
      const info = await GP.host.studioHost(S().get('studio_port', 37218));
      if (!info.running) return GP.dialogs.alert(tr('Could not start hosting: {e}').replace('{e}', info.error || ''));
      local = `http://127.0.0.1:${info.port}`;
      base = `http://${info.ips[0] || '127.0.0.1'}:${info.port}`;
    } else {
      const srv = r.where.indexOf('srv:') === 0 ? ST.server(r.where.slice(4)) : null;
      base = addr(srv ? srv.base : r.server);
      access = srv ? (srv.access || '') : (r.access || '');
      if (!base) return GP.dialogs.alert(tr('No Studio server address.') + ' ' + (desktop ? tr('Choose one of your firm\'s Studio servers, type the address of another, or choose "On this computer" to host the session here with nothing to set up.') : tr('Choose one of your firm\'s Studio servers or type the address of another. If there is none yet, your IT team sets one up with the Guava PDF Studio Server kit.')), tr('Start a Studio session'));
      if (!srv && r.server) newServer = { id: GP.uid(), name: base.replace(/^https?:\/\//, ''), base, access };
      S().set('studio_server', base);
    }
    r.access = access;
    let res;
    const io = waiting();
    try {
      res = await GP.dialogs.busy(tr('Starting the session...'), async set => {
        const docs = [];
        for (let k = 0; k < app.docs.length; k++) {            // a big sheet takes a moment to pack up: say so
          const d = app.docs[k].doc;
          set(tr('Preparing {name} ({i} of {n})...').replace('{name}', d.name).replace('{i}', k + 1).replace('{n}', app.docs.length));
          await pause();
          docs.push({ name: d.name, data: b64(d.toBytes()) });
        }
        set(tr('Starting the session...'));
        await pause();
        const rr = await fetch((local || base) + '/studio/sessions', { method: 'POST', signal: io.signal, headers: Object.assign({ 'content-type': 'application/json' }, !local && r.access ? { 'x-studio-access': r.access } : {}), body: JSON.stringify({ name: r.name, listed: r.listed !== false, invited: r.invited || [], role: r.role || 'edit', member: { name: r.who || GP.author(), email: ST.me().email }, docs }) });
        const j = await rr.json(); if (!rr.ok) throw Object.assign(new Error(j.error || rr.statusText), { access: rr.status === 401 }); return j;
      }, { stop: io.stop });
    } catch (e) {
      if (stopped(e)) return app.status(tr('The session was not started'));
      if (e.access) return GP.dialogs.alert(tr('The Studio server at {a} did not accept the access code. Check it with whoever set up the server, and try again.').replace('{a}', base));
      return ST.unreachable(app, local || base, e, desktop && r.where !== 'here');
    } finally { io.done(); }
    if (newServer) {              // an address typed by hand that turned out to work: keep it by name
      const list = ST.servers().concat([newServer]);
      ST.saveServers(list); S().set('studio_where', 'srv:' + newServer.id);
    }
    const link = ST.link = new Link(app, { base: local || base, id: res.id, key: res.key, member: res.member, name: res.name, owner: res.member.id });
    link.shareBase = base;
    app.docs.forEach((d, n) => link.attach(d.doc, n));
    link.connect();
    app.showLeft('room');
    ST.showInvite(link);
    return link;
  };
  ST.showInvite = async function (link) {
    const t = link.invite().replace(link.base, link.shareBase || link.base);
    const body = document.createElement('div');
    body.innerHTML = `<p>${tr('Send this to the people you want in the session:')}</p><textarea class="studio-inv" rows="4" readonly>${GP.esc(t)}</textarea><p class="hint">${tr('Session ID {id}. People join with Studio > Join session.').replace('{id}', link.id)}</p>`;
    const ok = await GP.dialogs.modal(tr('Invite people'), body, [{ label: tr('Close'), value: false }, { label: tr('Copy'), value: true, primary: true }]);
    if (ok) { try { await navigator.clipboard.writeText(t); GP.dialogs.toast(tr('Copied')); } catch (e) { } }
  };
  /** Join a session from an invitation. */
  /** "Could not reach the server": say which of the few likely reasons it is, and what to do. */
  ST.unreachable = async function (app, addr, e, offerHere) {
    const msg = String((e && e.message) || e || '');
    const why = /Failed to fetch|NetworkError|load failed/i.test(msg) ? tr('Nothing answered at that address.')
      : /ENOTFOUND|getaddrinfo|name not resolved|ERR_NAME/i.test(msg) ? tr('That address could not be found.')
        : /ECONNREFUSED|refused/i.test(msg) ? tr('The address was found, but nothing is listening on it.')
          : /certificate|SSL|ERR_CERT/i.test(msg) ? tr('The server answered, but its HTTPS certificate was not accepted.')
            : /timed out|ETIMEDOUT/i.test(msg) ? tr('The server did not answer in time.') : msg;
    const lines = [
      `${tr('Could not reach the Studio server at {a}.').replace('{a}', addr)} ${why}`,
      '',
      tr('The usual reasons:'),
      '\u2022 ' + tr('No Studio server has been set up yet. One has to be running somewhere before sessions can be hosted on it: your IT team installs it in one step from the Guava PDF Studio Server kit (its SETUP.md explains how).'),
      '\u2022 ' + tr('The address is wrong. Use exactly what whoever set up the server gave you, for example studio.yourcompany.com.'),
      '\u2022 ' + tr('The server is off, or a firewall is in the way. Opening the address with /studio/ping after it in a web browser shows whether it is running.'),
    ];
    if (offerHere) {
      const here = await GP.dialogs.confirm(lines.join('\n') + '\n\n' + tr('Host this session on this computer instead? People on the same office network or VPN can join; nothing needs to be set up.'), tr('Could not reach the Studio server'), tr('Host on this computer'));
      if (here) { S().set('studio_where', 'here'); return ST.start(app); }
      return null;
    }
    return GP.dialogs.alert(lines.join('\n'), tr('Could not reach the Studio server'));
  };

  ST.join = async function (app, inviteText) {
    if (ST.link) return GP.dialogs.alert(tr('You are already in a session. Leave it first.'));
    if (!inviteText) return ST.joinPick(app);               // the office network, a server, or an invitation
    const inv = ST.parseInvite(inviteText);
    if (!inv) return GP.dialogs.alert(tr('That isn\'t a Studio invitation. It contains a line starting with guava-studio:'));
    return ST.joinWith(app, inv);
  };
  /** Join a session we already know the address, id and key of. */
  ST.joinWith = async function (app, inv) {
    if (ST.link) return GP.dialogs.alert(tr('You are already in a session. Leave it first.'));
    const io = waiting();
    try {
      return await GP.dialogs.busy(tr('Joining...'), async set => {
        const info = await (await fetch(`${inv.base}/studio/sessions/${inv.id}?key=${inv.key}`, { signal: io.signal })).json();
        if (info.error) throw new Error(info.error);
        if (info.ended) throw new Error(tr('This session has ended'));
        const j = await (await fetch(`${inv.base}/studio/sessions/${inv.id}/join?key=${inv.key}`, { method: 'POST', signal: io.signal, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: GP.author(), email: ST.me().email }) })).json();
        if (j.error) throw new Error(j.error);
        const link = ST.link = new Link(app, { base: inv.base, id: inv.id, key: inv.key, member: j.member, name: info.name, owner: info.owner });
        for (const d of info.docs) {
          set(tr('Opening {name}...').replace('{name}', d.name));
          const bytes = new Uint8Array(await (await fetch(`${inv.base}/studio/sessions/${inv.id}/docs/${d.n}?key=${inv.key}`, { signal: io.signal })).arrayBuffer());
          await app.openBytes(bytes, d.name);
          link.attach(app.doc(), d.n);
        }
        link.connect();
        app.showLeft('room');
        return link;
      }, { stop: io.stop });
    } catch (e) {
      ST.link = null;
      if (stopped(e)) { app.status(tr('You did not join the session')); return null; }
      const msg = String((e && e.message) || e || '');
      if (/Failed to fetch|NetworkError|load failed|ENOTFOUND|ECONNREFUSED|timed out|did not answer in time/i.test(msg)) {
        const own = /^https?:\/\/(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(inv.base);
        return GP.dialogs.alert([
          tr('Could not reach the session at {a}.').replace('{a}', inv.base),
          '',
          own ? tr('This session is hosted on the computer of whoever invited you, so you can only join from the same office network or over the company VPN. If you are working from elsewhere, ask them to host it on the company Studio server instead.')
            : tr('The server may be off, or a firewall may be in the way. Check with whoever invited you; opening the address with /studio/ping after it in a web browser shows whether the server is running.'),
        ].join('\n'), tr('Could not join the session'));
      }
      return GP.dialogs.alert(tr('Could not join: {e}').replace('{e}', msg), tr('Could not join the session'));
    } finally { io.done(); }
  };
  // ---------------------------------------------------------------- who I am, and setting up once
  /** The person at this computer: their licence says who they are, so nobody types an address or a
   *  name to be known in a room. */
  ST.me = function () {
    const i = (GP.license && GP.license.current) || {};
    return { name: GP.author() || i.name || '', email: String(i.email || S().get('studio_email', '') || '').toLowerCase(), org: i.org || '' };
  };

  /* Setting a firm up should happen once, by whoever runs it - not by each of 130 people. The
   * administrator copies one setup code; everyone else pastes it once (or, on the office network,
   * the app finds the server by itself and nothing is pasted at all). After that there are only
   * rooms. The code carries the access code, so it is for your own people, and it is kept out of the
   * shared setup profile, which travels further. */
  ST.setupCode = function (list) {
    const servers = (list || ST.servers()).map(x => ({ n: x.name, b: x.base, a: x.access || '', m: x.admin || '' }));
    const cloud = (GP.cloud && GP.cloud.firmApps) ? GP.cloud.firmApps() : null;   // Drive, Dropbox and the rest, set up once
    const json = JSON.stringify({ v: 1, s: servers, c: cloud && Object.keys(cloud).length ? cloud : undefined });
    return 'GUAVA-STUDIO-' + btoa(unescape(encodeURIComponent(json))).replace(/=+$/, '');
  };
  ST.readSetup = function (code) {
    const m = String(code || '').trim().match(/GUAVA-STUDIO-([A-Za-z0-9+/=_-]+)/);
    if (!m) return null;
    try {
      const o = JSON.parse(decodeURIComponent(escape(atob(m[1].replace(/-/g, '+').replace(/_/g, '/')))));
      if (!o || !Array.isArray(o.s)) return null;
      const out = o.s.map(x => ({ id: GP.uid(), name: String(x.n || x.b || '').slice(0, 80), base: String(x.b || ''), access: String(x.a || ''), admin: String(x.m || '') })).filter(x => x.base);
      out.cloud = o.c || null;
      return out;
    } catch (e) { return null; }
  };
  /** Paste the firm's setup code: the servers are in, and the Rooms list fills itself. */
  ST.applySetup = async function (app, code) {
    let text = code;
    if (!text) {
      const r = await GP.dialogs.form(tr('Set up Studio'), [
        { key: 'code', label: tr('Setup code from your administrator'), type: 'textarea', rows: 3, value: '' },
        { type: 'html', html: `<p class="hint">${GP.esc(tr('One code sets up every Studio server your firm runs. You only do this once on this computer.'))}</p>` },
      ], { noCustom: true, ok: tr('Set up') });
      if (!r) return;
      text = r.code;
    }
    const list = ST.readSetup(text);
    if (!list) return GP.dialogs.alert(tr('That is not a Studio setup code. It is one long line starting with GUAVA-STUDIO-.'), tr('Set up Studio'));
    const have = ST.servers();
    const merged = have.slice();
    for (const x of list) {
      const k = merged.findIndex(y => y.base.replace(/\/+$/, '') === x.base.replace(/\/+$/, ''));
      if (k >= 0) merged[k] = Object.assign({}, merged[k], { name: x.name, access: x.access, admin: x.admin });
      else merged.push(x);
    }
    ST.saveServers(merged);
    const gotCloud = list.cloud && GP.cloud && GP.cloud.adopt && GP.cloud.adopt(list.cloud);
    app.status(gotCloud
      ? tr('Studio is set up: {n} server(s), and your cloud storage is ready to sign in to').replace('{n}', merged.length)
      : tr('Studio is set up: {n} server(s)').replace('{n}', merged.length));
    ST.refresh();
    return merged;
  };

  // ---------------------------------------------------------------- the Studio servers of the firm
  /* A firm with people in several countries runs a Studio server in each of them, so that everybody
   * works against one nearby rather than across an ocean. They are kept here by name - "US
   * (Austin)", "Canada (Windsor)", "India" - and picked by name when starting or joining. The
   * addresses travel in a shared setup profile; the access codes stay on the computer. */
  ST.servers = function () {
    const list = S().get('studio_servers', null);
    if (Array.isArray(list)) return list;
    const old = S().get('studio_server', '');                 // what was typed before there was a list
    const mine = old ? [{ id: GP.uid(), name: tr('Our Studio server'), base: old, access: S().get('studio_access', '') }] : [];
    S().set('studio_servers', mine);
    return mine;
  };
  ST.saveServers = list => { S().set('studio_servers', list); GP.emit('studio-servers', list); };

  /* The places on offer. A fresh installation already knows the ones built into studio_config.js, so
   * there is nothing to paste; each server also says which others it knows, so a place added later
   * reaches everybody without a new build; and a setup code or a hand-typed address still works. */
  const CFG = () => (window.GP_STUDIO_CONFIG || { servers: [], registryUrl: '' });
  const sameBase = (a, b) => addr(a).replace(/\/+$/, '').toLowerCase() === addr(b).replace(/\/+$/, '').toLowerCase();
  ST.known = function () {
    const out = [];
    const add = (x, from) => {
      if (!x || !x.base) return;
      const had = out.find(y => sameBase(y.base, x.base));
      if (had) { if (!had.name && x.name) had.name = x.name; if (!had.region && x.region) had.region = x.region; return; }
      out.push({ id: x.id || ('s_' + out.length + '_' + String(x.base).replace(/\W+/g, '')), name: x.name || String(x.base).replace(/^https?:\/\//, ''), base: addr(x.base), region: x.region || '', access: x.access || '', admin: x.admin || '', from });
    };
    (CFG().servers || []).forEach(x => add(x, 'built in'));
    (S().get('studio_found', []) || []).forEach(x => add(x, 'told by another server'));
    ST.servers().forEach(x => add(x, 'set up here'));
    return out;
  };
  /** Ask the places we know which others they know, and remember them. */
  ST.discover = async function () {
    const seen = ST.known();
    const found = [];
    await Promise.all(seen.map(async srv => {
      try {
        const io = waiting(8000);
        try {
          const r = await fetch(addr(srv.base) + '/studio/servers', { signal: io.signal });
          const j = await r.json();
          (j.servers || []).forEach(x => { if (x && x.base && !seen.some(y => sameBase(y.base, x.base)) && !found.some(y => sameBase(y.base, x.base))) found.push({ name: x.name, base: x.base, region: x.region || '' }); });
          srv.licence = !!j.licence; srv.needsCode = !!j.access && !j.licence;
        } finally { io.done(); }
      } catch (e) { srv.unreachable = true; }
    }));
    if (found.length) {
      const keep = (S().get('studio_found', []) || []).concat(found).filter((x, k, l) => l.findIndex(y => sameBase(y.base, x.base)) === k).slice(0, 50);
      S().set('studio_found', keep);
    }
    return ST.known();
  };
  ST.server = id => ST.servers().find(x => x.id === id) || null;
  /* "studio.yourcompany.com" is enough: a name on the internet is reached over HTTPS, while a
   * computer on the office network - an address in numbers, or one with a port on it - is not. */
  const addr = a => {
    a = String(a || '').trim().replace(/\/+$/, '').replace(/\/studio$/, '');
    if (!a || /^https?:\/\//.test(a)) return a;
    const plain = /^(\d{1,3}\.){3}\d{1,3}(:\d+)?$/.test(a) || /^localhost(:\d+)?$/i.test(a) || a.split(':')[0].indexOf('.') < 0;
    return (plain ? 'http://' : 'https://') + a;
  };
  ST.address = addr;

  /** What sessions are running on a server (and can be joined without an invitation). */
  ST.openOn = async function (srv, ms = 12000) {
    const io = waiting(ms);
    try {
      const r = await fetch(addr(srv.base) + '/studio/open', { signal: io.signal, headers: srv.access ? { 'x-studio-access': srv.access } : {} });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw Object.assign(new Error(j.error || r.statusText), { access: r.status === 401, off: r.status === 403 });
      return j.sessions || [];
    } finally { io.done(); }
  };
  /** Studio servers running on the networks this computer is on (desktop app). */
  ST.scanLocal = async function () {
    if (!(GP.host && GP.host.studioScan)) return [];
    const found = await GP.host.studioScan(S().get('studio_port', 37218));
    const out = [];
    for (const f of found) {
      let list = [];
      try { list = await ST.openOn({ base: f.base }, 6000); } catch (e) { list = []; }
      out.push(Object.assign({}, f, { list }));
    }
    return out;
  };

  /** Add, change and remove the firm's Studio servers. */
  ST.serverManager = async function (app) {
    let list = ST.servers().map(x => Object.assign({}, x));
    const body = document.createElement('div');
    body.className = 'sv-man';
    const draw = () => {
      body.innerHTML = `<p class="hint">${GP.esc(tr('One server per place your people work. Everyone picks the nearest one by name instead of typing an address. The addresses are part of the shared setup profile; the access codes stay on this computer.'))}</p>
        <table class="sv-tab"><tr><th>${tr('Name')}</th><th>${tr('Address')}</th><th>${tr('Access code')}</th><th></th></tr>
        ${list.map((x, k) => `<tr data-k="${k}">
          <td><input data-f="name" value="${GP.esc(x.name || '')}" placeholder="${tr('India')}"></td>
          <td><input data-f="base" value="${GP.esc(x.base || '')}" placeholder="studio.yourcompany.com"></td>
          <td><input data-f="access" type="password" value="${GP.esc(x.access || '')}" placeholder="${tr('If it has one')}"></td>
          <td class="b"><button data-a="test">${tr('Test')}</button><button data-a="del">${tr('Remove')}</button></td></tr>
          <tr class="sv-msg" data-m="${k}"><td colspan="4"></td></tr>`).join('')}
        </table>
        <div class="sp-btns"><button data-a="add">${tr('Add a server')}</button></div>`;
    };
    draw();
    body.addEventListener('input', e => {
      const f = e.target.dataset.f; if (!f) return;
      list[+e.target.closest('tr').dataset.k][f] = e.target.value;
    });
    body.addEventListener('click', async e => {
      const a = e.target.dataset.a;
      if (a === 'add') { list.push({ id: GP.uid(), name: '', base: '', access: '' }); draw(); return; }
      const row = e.target.closest('tr[data-k]'); if (!row) return;
      const k = +row.dataset.k;
      if (a === 'del') { list.splice(k, 1); draw(); return; }
      if (a === 'test') {
        const cell = body.querySelector(`[data-m="${k}"] td`);
        cell.textContent = tr('Checking...');
        const io = waiting(10000);
        try {
          const r = await fetch(addr(list[k].base) + '/studio/ping', { signal: io.signal });
          const j = await r.json();
          cell.className = 'ok';
          cell.textContent = j.app === 'guava-studio'
            ? tr('A Studio server, version {v}; {n} session(s) running; {c}').replace('{v}', j.version).replace('{n}', j.sessions).replace('{c}', j.access ? tr('an access code is needed') : tr('no access code'))
            : tr('Something answered, but it is not a Studio server.');
        } catch (err) {
          cell.className = 'bad';
          cell.textContent = tooSlow(err) ? tr('The server did not answer in time.') : tr('Could not reach it: {e}').replace('{e}', err.message);
        } finally { io.done(); }
      }
    });
    const ok = await GP.dialogs.modal(tr('Studio servers'), body, [
      { label: tr('Cancel'), value: false },
      { label: tr('Save'), value: true, primary: true },
    ], { wide: true });
    if (!ok) return;
    list = list.filter(x => (x.name || '').trim() || (x.base || '').trim()).map(x => Object.assign(x, { name: (x.name || '').trim() || x.base, base: addr(x.base) }));
    ST.saveServers(list);
    app.status(tr('{n} Studio server(s) saved').replace('{n}', list.length));
    ST.refresh();
  };

  // ---------------------------------------------------------------- joining: the three ways in
  ST.joinPick = async function (app) {
    const local = !!(GP.host && GP.host.studioScan);
    const servers = ST.servers();
    let picked = null;                       // {base, id, key} chosen from one of the lists
    const body = document.createElement('div');
    body.className = 'sv-join';
    body.innerHTML = `
      <div class="form"><div class="form-row"><label>${tr('Your name')}</label><input data-key="who" value="${GP.esc(GP.author())}"></div></div>
      <div class="sv-sec">
        <div class="sp-t">${tr('On the office network')}</div>
        ${local
        ? `<div class="sp-btns"><button data-a="scan">${tr('Look for sessions')}</button></div><div class="sv-list" data-l="local"><p class="hint">${tr('Finds sessions other people are hosting on their own computers, on the networks this computer is on.')}</p></div>`
        : `<p class="hint">${tr('Looking for sessions on the office network needs the Guava PDF desktop app. In a web browser, join with a server below or with an invitation.')}</p>`}
      </div>
      <div class="sv-sec">
        <div class="sp-t">${tr('On a Studio server')}</div>
        ${servers.length
        ? `<div class="sp-btns"><select data-key="srv">${servers.map(x => `<option value="${GP.esc(x.id)}">${GP.esc(x.name)}</option>`).join('')}</select><button data-a="show">${tr('Show sessions')}</button><button data-a="man">${tr('Servers...')}</button></div><div class="sv-list" data-l="srv"></div>`
        : `<p class="hint">${tr('No Studio servers have been added yet.')}</p><div class="sp-btns"><button data-a="man">${tr('Add a Studio server...')}</button></div>`}
      </div>
      <div class="sv-sec">
        <div class="sp-t">${tr('With an invitation')}</div>
        <textarea data-key="inv" rows="3" placeholder="guava-studio:https://..."></textarea>
      </div>`;
    const listEl = k => body.querySelector(`.sv-list[data-l="${k}"]`);
    const rows = (el, sessions, base) => {
      if (!sessions.length) { el.innerHTML = `<p class="hint">${tr('No sessions are running there just now.')}</p>`; return; }
      el.innerHTML = sessions.map(x => `<div class="sv-row" data-base="${GP.esc(base || x._base)}" data-id="${GP.esc(x.id)}" data-key2="${GP.esc(x.key)}">
        <div><b>${GP.esc(x.name)}</b> <span class="hint">${GP.esc(x.host ? tr('hosted by {who}').replace('{who}', x.host) : '')}${x.people ? ' · ' + tr('{n} here now').replace('{n}', x.people) : ''}</span></div>
        <div class="hint">${GP.esc((x.docs || []).join(', ').slice(0, 90))}</div></div>`).join('');
    };
    const mark = el => { body.querySelectorAll('.sv-row.on').forEach(r => r.classList.remove('on')); if (el) el.classList.add('on'); };
    body.addEventListener('click', async e => {
      const row = e.target.closest('.sv-row');
      if (row) { picked = { base: row.dataset.base, id: row.dataset.id, key: row.dataset.key2 }; mark(row); return; }
      const a = e.target.dataset.a;
      if (a === 'scan') {
        const el = listEl('local'); el.innerHTML = `<p class="hint">${tr('Looking on the office network...')}</p>`;
        const found = await ST.scanLocal();
        const all = [];
        for (const f of found) for (const x of f.list) all.push(Object.assign({ _base: f.base }, x));
        if (!found.length) el.innerHTML = `<p class="hint">${tr('Nothing hosting a session was found on this network. The other person may be on a different network or VPN, or a firewall may be in the way.')}</p>`;
        else rows(el, all, null);
      }
      if (a === 'show') {
        const srv = ST.server(body.querySelector('[data-key=srv]').value);
        const el = listEl('srv'); el.innerHTML = `<p class="hint">${tr('Asking {n}...').replace('{n}', srv.name)}</p>`;
        try { rows(el, await ST.openOn(srv), addr(srv.base)); }
        catch (err) {
          el.innerHTML = `<p class="hint bad">${GP.esc(err.access ? tr('That server needs its access code: put it in with Servers...')
            : err.off ? tr('That server does not list its sessions. Join it with an invitation.')
              : tooSlow(err) ? tr('The server did not answer in time.') : tr('Could not reach it: {e}').replace('{e}', err.message))}</p>`;
        }
      }
      if (a === 'man') { await ST.serverManager(app); }
    });
    const go = await GP.dialogs.modal(tr('Join a Studio session'), body, [
      { label: tr('Cancel'), value: null },
      { label: tr('Join'), primary: true, value: () => ({ who: body.querySelector('[data-key=who]').value, inv: body.querySelector('[data-key=inv]').value }) },
    ], { wide: true });
    if (!go) return;
    if (go.who) S().set('author', go.who);
    const inv = go.inv && go.inv.trim() ? ST.parseInvite(go.inv) : picked;
    if (!inv) return GP.dialogs.alert(picked || go.inv ? tr('That isn\'t a Studio invitation. It contains a line starting with guava-studio:') : tr('Pick a session from one of the lists, or paste an invitation.'), tr('Join a Studio session'));
    return ST.joinWith(app, inv);
  };

  ST.leave = async function (end) {
    const L = ST.link; if (!L) return;
    if (end) { try { await L.post('/end', {}); } catch (e) { return GP.dialogs.alert(e.message); } }
    await L.flush();
    L.close(); ST.link = null; ST.refresh();
  };
  ST.chat = async function (text, at) {
    const L = ST.link; if (!L || !String(text || '').trim()) return;
    const names = (L.members || []).map(m => m.name);
    const mentions = (String(text).match(/@([\w.'-]+(?: [\w.'-]+)?)/g) || [])
      .map(x => x.slice(1).trim()).filter(x => names.some(n => n.toLowerCase().startsWith(x.toLowerCase())));
    try { await L.post('/chat', { text, at: at || null, mentions }); } catch (e) { GP.dialogs.toast(e.message); }
  };
  /** Where I am looking now, to point everyone at it. */
  ST.herePoint = function (app) {
    const L = ST.link, v = app.view();
    if (!L || !v) return null;
    const n = L.docs.indexOf(v.doc); if (n < 0) return null;
    const i = v.currentPage(), pg = v.pages[i];
    const sel = v.selected();
    const at = { doc: n, page: i, markup: sel.length === 1 ? sel[0].id : '', name: v.doc.name };
    if (pg) {
      const a = v.viewToPage(pg, v.el.scrollLeft, v.el.scrollTop);
      const b = v.viewToPage(pg, v.el.scrollLeft + v.el.clientWidth, v.el.scrollTop + v.el.clientHeight);
      at.view = [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])].map(Math.round);
    }
    return at;
  };
  /** Go where a message points. */
  ST.goTo = function (app, at) {
    const L = ST.link; if (!L || !at) return;
    const d = L.docs[at.doc]; if (!d) return app.status(tr('That sheet is not open here'));
    const k = app.docs.findIndex(x => x.doc === d);
    if (k >= 0 && k !== app.active) app.activate(k);
    const v = app.view(); if (!v || v.doc !== d) return;
    if (at.markup) { const m = d.find(at.markup); if (m) { v.showRect(m.page, GP.annotations.bbox(m)); v.select([m.id]); return; } }
    v.gotoPage(at.page || 0);
    const pg = v.pages[at.page || 0];
    if (pg && at.view) {
      const want = at.view[2] - at.view[0];
      if (want > 1) { const z = GP.clamp(v.el.clientWidth / want, 0.05, 20); if (Math.abs(z / v.zoom - 1) > 0.08) v.setZoom(z); }
      const a = v.pageToView(pg, [at.view[0], at.view[1]]);
      v.el.scrollLeft = a[0]; v.el.scrollTop = a[1];
    }
  };
  /** Say so in the channel the team already watches (Teams or Slack). */
  ST.tellTeam = async function (app) {
    const L = ST.link; if (!L) return;
    const r = await GP.dialogs.form(tr('Tell the team'), [
      { key: 'text', label: tr('Message'), type: 'textarea', rows: 3, value: tr('{who} is working in "{room}" in Guava PDF. Open Guava PDF > Studio to join.').replace('{who}', GP.author()).replace('{room}', L.name) },
      { type: 'html', html: `<p class="hint">${GP.esc(tr('This goes to the Teams or Slack channel set up for this server, so people who are not in Guava PDF right now still see it.'))}</p>` },
    ], { noCustom: true, ok: tr('Send it') });
    if (!r) return;
    try { await L.post('/tell', { text: r.text }); app.status(tr('Sent to the team channel')); }
    catch (e) { GP.dialogs.alert(e.message, tr('Tell the team')); }
  };
  ST.record = async function () {
    const L = ST.link; if (!L) return;
    const rec = await (await fetch(L.url('/record'))).json();
    const rows = [[tr('Time'), tr('Who'), tr('What'), tr('Type'), tr('Page'), tr('Text')]].concat(rec.log.map(e => [e.t.replace('T', ' ').slice(0, 19), e.who, e.what, e.kind || '', e.page || '', e.text || '']));
    GP.download(GP.exporter.xlsxFromRows([{ name: tr('Session record'), rows }, { name: tr('Chat'), rows: [[tr('Time'), tr('Who'), tr('Message')]].concat(rec.chat.map(c => [c.t.replace('T', ' ').slice(0, 19), c.who, c.text])) }]), GP.basename(rec.name) + '-record.xlsx');
  };

  // ---------------------------------------------------------------- the Studio panel
  /** One attendee: their dot and colour, where they are, and a way to follow them. */
  const mention = t => String(t).replace(/@([\w.'-]+)/g, '<span class="mn">@$1</span>');
  const myRole = (L, me) => ((L.members || []).find(m => m.id === me) || {}).role || 'edit';
  ST.myRole = () => { const L = ST.link; return L ? myRole(L, L.member.id) : null; };
  /** In a room to look only: the app says so, and the server refuses edits anyway. */
  ST.readOnly = () => ST.myRole() === 'view';
  function memberLine(L, m, me) {
    const live = GP.studioLive;
    const p = m.id === me ? null : (L.presence && L.presence.get(m.id));
    const where = p && p.page != null
      ? tr('page {n}').replace('{n}', p.page + 1) + ((L.sessionDocs || []).length > 1 && (L.sessionDocs[p.doc] || {}).name ? ' \u00b7 ' + GP.esc((L.sessionDocs[p.doc].name || '').replace(/\.pdf$/i, '')) : '')
      : '';
    const canFollow = !!p && m.online;
    return `<li><span class="dot ${m.online ? 'on' : ''}"></span><span class="sw" style="background:${m.color}"></span>`
      + `<span class="nm">${GP.esc(m.name)}${m.id === me ? ' (' + tr('you') + ')' : ''}${m.id === L.owner ? ' \u00b7 ' + tr('host') : ''}</span>`
      + (where ? `<span class="pg">${where}</span>` : '')
      + (canFollow ? `<button class="fl${live.follow === m.id ? ' on' : ''}" data-follow="${GP.esc(m.id)}" title="${tr('Go where they go')}">${live.follow === m.id ? tr('Following') : tr('Follow')}</button>` : '')
      + `<span class="rl role-${GP.esc(m.role || 'edit')}"${L.owner === me && m.id !== me ? ` data-role="${GP.esc(m.id)}" title="${tr('Change what they may do')}"` : ''}>${GP.esc(GP.studioRooms.roleName(m.role || 'edit'))}</span>`
      + `</li>`;
  }
  ST.refresh = function (light) {
    const app = GP.app; if (!app || app.leftTab !== 'room' || app.left.hidden) return;
    if (light) { const n = document.querySelector('.studio-seq'); if (n && ST.link) n.textContent = ST.link.lastSeq; return; }
    ST.panel(app, app.left.querySelector('.side-body'));
  };
  ST.panel = function (app, body) {
    const L = ST.link;
    const el = document.createElement('div'); el.className = 'studio-panel';
    if (L) {
      const me = L.member.id, owner = L.owner === me;
      el.innerHTML = `<div class="sp-h">${GP.icon('studio', 15)} <b>${GP.esc(L.name)}</b></div>
        <div class="sp-sub">${tr('Session')} ${GP.esc(L.id)}${L.ended ? ' · <b>' + tr('ended') + '</b>' : ''} <span class="studio-seq" hidden>${L.lastSeq}</span></div>
        <div class="studio-status">${GP.esc(L.status || '')}</div>
        <div class="sp-role">${tr('You are here as {r}').replace('{r}', GP.esc(GP.studioRooms.roleName(myRole(L, me))))}${myRole(L, me) === 'view' ? ' · ' + tr('looking only') : ''}</div>
        <div class="sp-btns">${owner ? `<button data-s="people">${tr('Who is it for...')}</button>` : ''}<button data-s="invite">${tr('Invite')}</button><button data-s="adddoc">${tr('Add a document')}</button><button data-s="record">${tr('Session record')}</button>${owner && !L.ended ? `<button data-s="end">${tr('End session')}</button>` : ''}<button data-s="leave">${tr('Leave')}</button></div>
        <div class="sp-t">${tr('Attendees')}</div>
        <ul class="sp-members">${L.members.map(m => memberLine(L, m, me)).join('')}</ul>
        <div class="sp-live">
          <label><input type="checkbox" data-s="cursors" ${GP.studioLive.on() ? 'checked' : ''}> ${tr('Show everyone\'s cursors and selections')}</label>
          <label><input type="checkbox" data-s="views" ${GP.studioLive.showViews() ? 'checked' : ''}> ${tr('Show what part of the sheet they are looking at')}</label>
          ${GP.studioLive.follow ? `<div class="sp-following">${tr('Following {who}').replace('{who}', GP.esc((GP.studioLive.others().find(o => o.who === GP.studioLive.follow) || {}).name || ''))} <button data-s="unfollow">${tr('Stop')}</button></div>` : ''}
        </div>
        <div class="sp-t">${tr('Documents in the session')}</div>
        <ul class="sp-docs">${(L.sessionDocs || []).map(d => `<li>${GP.esc(d.name)}${L.docs[d.n] ? '' : ' · <span class="hint">' + tr('not open here') + '</span>'}</li>`).join('') || `<li class="hint">${tr('None yet.')}</li>`}</ul>
        <div class="sp-t">${tr('Points on the drawings')}</div>
        <div class="sp-points">${L.chat.filter(c => c.at).slice(-30).map(c => `<div class="pt" data-at="${GP.esc(c.id || '')}"><span class="pin">${GP.icon('m_length', 11)}</span><b style="color:${c.color || '#555'}">${GP.esc(c.who)}</b> ${GP.esc(c.text.slice(0, 60))}<span class="hint"> · ${GP.esc(c.at.name || '')} ${tr('p.{n}').replace('{n}', (c.at.page || 0) + 1)}</span></div>`).join('') || `<div class="hint">${tr('Nobody has pointed at anything yet. Use "Point here" to send everyone to the part of the sheet you are looking at.')}</div>`}</div>
        <div class="sp-t">${tr('Chat')}</div>
        <div class="sp-chat">${L.chat.map(c => `<div class="cm${c.at ? ' has-at' : ''}" data-at="${GP.esc(c.id || '')}"><b style="color:${c.color || '#555'}">${GP.esc(c.who)}</b> <span class="t">${GP.esc(c.t.slice(11, 16))}</span><div>${mention(GP.esc(c.text))}</div>${c.at ? `<div class="at-line">${GP.icon('m_length', 11)} ${GP.esc(c.at.name || '')} ${tr('p.{n}').replace('{n}', (c.at.page || 0) + 1)} · ${tr('go there')}</div>` : ''}</div>`).join('') || `<div class="hint">${tr('No messages yet.')}</div>`}</div>
        <div class="sp-say"><input class="sp-in" placeholder="${tr('Message everyone, @name to call them... (Enter)')}" ${L.ended ? 'disabled' : ''}><button class="sp-point" title="${tr('Send everyone to the part of the sheet you are looking at')}" ${L.ended ? 'disabled' : ''}>${tr('Point here')}</button></div>
        <div class="sp-btns"><button data-s="tell">${tr('Tell the team...')}</button></div>`;
      el.addEventListener('click', e => {
        const a = e.target.dataset.s;
        if (a === 'invite') ST.showInvite(L); if (a === 'record') ST.record(); if (a === 'leave') ST.leave(false);
        if (a === 'adddoc') GP.studioLive.addDocs(app);
        if (a === 'people') ST.whoFor(app);
        if (a === 'tell') ST.tellTeam(app);
        const pt = e.target.closest('[data-at]');
        if (pt && pt.dataset.at) { const c = (L.chat || []).find(x => x.id === pt.dataset.at); if (c && c.at) ST.goTo(app, c.at); }
        const rl = e.target.dataset.role;
        if (rl) ST.roleMenu(app, rl, e.target);
        if (a === 'cursors') GP.studioLive.setOn(e.target.checked);
        if (a === 'views') GP.studioLive.setShowViews(e.target.checked);
        if (a === 'unfollow') GP.studioLive.stopFollow();
        if (a === 'end') GP.dialogs.confirm(tr('End the session for everyone?')).then(ok => ok && ST.leave(true));
        const f = e.target.dataset.follow; if (f) GP.studioLive.followWho(f);
      });
      const inp = el.querySelector('.sp-in');
      inp.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') { ST.chat(inp.value); inp.value = ''; } });
      const pb = el.querySelector('.sp-point');
      if (pb) pb.onclick = () => {
        const at = ST.herePoint(app);
        if (!at) return app.status(tr('Open one of the room\'s sheets first'));
        ST.chat(inp.value.trim() || tr('Look at this'), at); inp.value = '';
      };
      setTimeout(() => { const c = el.querySelector('.sp-chat'); if (c) c.scrollTop = c.scrollHeight; }, 0);
    } else {
      el.innerHTML = `<div class="sp-h">${GP.icon('studio', 15)} <b>${tr('Rooms')}</b></div>
        <p class="hint">${tr('Mark up the same drawings with other people at the same time: everyone sees each other\'s markups as they are made.')}</p>`;
      GP.studioRooms.panel(app, el);
    }
    el.appendChild(ST.projectBox(app));
    body.innerHTML = ''; body.appendChild(el);
  };

  /** The host decides what somebody may do, or takes them out of the room. */
  ST.roleMenu = function (app, memberId, at) {
    const L = ST.link; if (!L) return;
    const m = (L.members || []).find(x => x.id === memberId); if (!m) return;
    const r = at.getBoundingClientRect();
    const items = GP.studioRooms.ROLES().filter(x => x[0] !== 'host').map(x => ({
      label: (m.role === x[0] ? '✓ ' : '  ') + x[1] + ' - ' + x[2],
      fn: async () => { try { await L.post('/role', { target: m.id, role: x[0] }); app.status(tr('{who} is now {r}').replace('{who}', m.name).replace('{r}', x[1])); } catch (e) { GP.dialogs.toast(e.message); } },
    }));
    items.push('-', { label: tr('Take {who} out of the room').replace('{who}', m.name), fn: async () => { try { await L.post('/role', { target: m.id, remove: true }); } catch (e) { GP.dialogs.toast(e.message); } } });
    GP.dialogs.menu(r.left, r.bottom + 2, items);
  };
  /** Change who the room is for while it is running. */
  ST.whoFor = async function (app) {
    const L = ST.link; if (!L) return;
    const srv = { base: L.shareBase || L.base, access: (ST.servers().find(x => ST.address(x.base) === (L.shareBase || L.base)) || {}).access || '' };
    let now = [];
    try { now = (await (await fetch(L.url('/invited'))).json()).invited || []; } catch (e) { }
    const got = await GP.studioRooms.invitePicker(app, srv, now, tr('Who is this room for?'));
    if (!got) return;
    try { await L.post('/invite', { invited: got }); app.status(tr('Who the room is for was changed')); ST.refresh(); }
    catch (e) { GP.dialogs.alert(e.message, tr('Who is this room for?')); }
  };

  // ---------------------------------------------------------------- project folders
  const user = async () => ({ name: GP.author(), device: GP.license && GP.license.deviceId ? await GP.license.deviceId() : 'this-computer' });
  ST.projectBox = function (app) {
    const box = document.createElement('div'); box.className = 'sp-project';
    const desktop = !!(GP.host && GP.host.projList);
    const folder = S().get('studio_project', '');
    box.innerHTML = `<div class="sp-t">${tr('Project folder')}</div>` + (desktop
      ? `<div class="sp-btns"><button data-p="pick">${folder ? tr('Change folder') : tr('Open a project folder')}</button>${folder ? `<button data-p="refresh">${tr('Refresh')}</button>` : ''}</div>${folder ? `<div class="sp-sub" title="${GP.esc(folder)}">${GP.esc(folder)}</div><div class="sp-files">${tr('Loading...')}</div>` : `<p class="hint">${tr('A shared folder (network drive or synced folder) where PDFs are checked out to edit and checked in again, with every version kept.')}</p>`}`
      : `<p class="hint">${tr('Project folders need the Guava PDF desktop app.')}</p>`);
    box.addEventListener('click', async e => {
      const a = e.target.dataset.p;
      if (a === 'pick') { const f = await GP.host.projPick(); if (f) { S().set('studio_project', f); ST.refresh(); } }
      if (a === 'refresh') ST.refresh();
      const row = e.target.closest('[data-rel]'); if (!row) return;
      const rel = row.dataset.rel, act = e.target.dataset.f;
      if (act === 'open') ST.projOpen(app, folder, rel, false);
      if (act === 'out') ST.projOpen(app, folder, rel, true);
      if (act === 'ver') ST.versions(app, folder, rel);
    });
    if (desktop && folder) GP.host.projList(folder).then(list => {
      const el = box.querySelector('.sp-files'); if (!el) return;
      el.innerHTML = list.files.length ? `<table>${list.files.map(f => `<tr data-rel="${GP.esc(f.rel)}"><td title="${GP.esc(f.rel)}"><div class="fn">${GP.esc(f.rel)}</div><div class="hint">${f.lock ? tr('Checked out by {who}').replace('{who}', GP.esc(f.lock.user)) : tr('Available')}${f.versions ? ' · ' + tr('{n} earlier versions').replace('{n}', f.versions) : ''}</div><div class="b"><button data-f="open" title="${tr('Open to read')}">${tr('Open')}</button>${f.lock ? '' : `<button data-f="out" title="${tr('Check out to edit')}">${tr('Check out')}</button>`}${f.versions ? `<button data-f="ver">${tr('Versions')}</button>` : ''}</div></td></tr>`).join('')}</table>` : `<p class="hint">${tr('No PDFs in this folder.')}</p>`;
      const mine = app.docs.filter(d => d.doc._proj && d.doc._proj.out);
      if (mine.length) el.insertAdjacentHTML('afterbegin', `<div class="sp-mine">${mine.map(d => `<div>${tr('Checked out by you: {name}').replace('{name}', '<b>' + GP.esc(d.doc._proj.rel) + '</b>')} <button data-c="in" data-d="${app.docs.indexOf(d)}">${tr('Check in')}</button><button data-c="undo" data-d="${app.docs.indexOf(d)}">${tr('Undo check out')}</button></div>`).join('')}</div>`);
      el.querySelectorAll('[data-c]').forEach(b => b.onclick = () => { const d = app.docs[+b.dataset.d]; if (b.dataset.c === 'in') ST.checkin(app, d.doc); else ST.undoCheckout(app, d.doc); });
    }).catch(err => { const el = box.querySelector('.sp-files'); if (el) el.textContent = String(err.message || err); });
    return box;
  };
  ST.projOpen = async function (app, folder, rel, checkout) {
    if (checkout) {
      const r = await GP.host.projCheckout(folder, rel, await user());
      if (!r.ok) return GP.dialogs.alert(tr('{who} has it checked out (since {when}).').replace('{who}', r.lock.user).replace('{when}', String(r.lock.at).replace('T', ' ').slice(0, 16)));
    }
    const bytes = await GP.host.projRead(folder, rel);
    await app.openBytes(bytes, rel.split(/[\\/]/).pop() + (checkout ? '' : ' ' + tr('(read only)')));
    const d = app.doc(); d._proj = { folder, rel, out: !!checkout };
    d.path = null;
    app.status(checkout ? tr('Checked out: Save (Ctrl+S) keeps a version in the project; Check in when you are done') : tr('Opened to read: check it out to save changes into the project'));
    ST.refresh();
  };
  /** Save into the project (keeping the earlier version); release it too unless `keep`. */
  ST.checkin = async function (app, doc, keep) {
    const p = doc._proj; if (!p || !p.out) return false;
    const note = keep ? '' : await GP.dialogs.prompt(tr('Check in: a note about the changes (optional)'), '');
    if (note === null) return false;
    const r = await GP.host.projCheckin(p.folder, p.rel, await user(), doc.toBytes(), note || '', !!keep);
    if (!r.ok) { GP.dialogs.alert(tr('{who} has it checked out now.').replace('{who}', r.lock.user)); return false; }
    doc.dirty = false; app.updateTabNames && app.updateTabNames();
    if (!keep) { p.out = false; GP.dialogs.toast(tr('Checked in')); } else GP.dialogs.toast(tr('Saved a version to the project'));
    ST.refresh();
    return true;
  };
  ST.undoCheckout = async function (app, doc) {
    const p = doc._proj; if (!p || !p.out) return;
    if (doc.dirty && !(await GP.dialogs.confirm(tr('Your changes will not be saved into the project. Undo the check out?')))) return;
    await GP.host.projUndoCheckout(p.folder, p.rel, await user());
    p.out = false; ST.refresh();
  };
  ST.versions = async function (app, folder, rel) {
    const list = await GP.host.projVersions(folder, rel);
    const body = document.createElement('div');
    body.innerHTML = `<div class="mk-table"><table><tr><th>${tr('Saved')}</th><th>${tr('Replaced by')}</th><th></th></tr>${list.map(v => `<tr><td>${GP.esc(v.at)}</td><td>${GP.esc(v.who)}</td><td><button data-v="${GP.esc(v.file)}">${tr('Open')}</button></td></tr>`).join('')}</table></div>`;
    body.addEventListener('click', async e => { const f = e.target.dataset.v; if (!f) return; const bytes = await GP.host.projVersionRead(folder, rel, f); await app.openBytes(bytes, rel.split(/[\\/]/).pop().replace(/\.pdf$/i, '') + ' (' + f.split('__')[0].slice(0, 16) + ').pdf'); });
    await GP.dialogs.modal(tr('Earlier versions of {f}').replace('{f}', rel), body, [{ label: tr('Close'), value: true, primary: true }], { wide: true });
  };
})();
