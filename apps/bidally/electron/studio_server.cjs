// Guava Studio server: live review sessions - several people mark up the same PDFs at the same
// time, see each other's markups as they're made, chat, and keep a record of the session.
//
// Runs inside the Guava PDF desktop app ("Host on this computer"), or on its own on any always-on
// computer or server that everyone can reach (an office PC, a cloud server):
//   node studio_server.cjs --port 37218 --data ./studio-data --access-code <code>
//   (or with Guava PDF itself: set ELECTRON_RUN_AS_NODE=1 and run "Guava PDF.exe" studio_server.cjs ...)
// Sessions are kept in the data folder, so they survive a restart. No other software is needed;
// on the internet, put it behind HTTPS (the Studio server kit has a ready Caddy setup).
//
// Every session has an ID and a key; only people given both (the invitation) can open it.
// With an access code, only people who have the code can start sessions on the server.
//
// Settings: --port / PORT, --host / HOST, --data / STUDIO_DATA, --access-code / STUDIO_ACCESS_CODE,
// --keep-days / STUDIO_KEEP_DAYS (ended sessions are deleted after this many days, default 90;
// sessions nobody has used for twice as long too; 0 keeps everything), --max-mb / STUDIO_MAX_MB
// (largest upload, default 300).
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const VERSION = '1.0';
const COLORS = ['#d00000', '#0050ff', '#00a000', '#e8710a', '#8e24aa', '#00838f', '#c2185b', '#5d4037', '#3949ab', '#7cb342'];
const rid = n => crypto.randomBytes(n).toString('base64').replace(/[^A-Za-z0-9]/g, '').slice(0, n);
const code = () => { const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; let s = ''; const b = crypto.randomBytes(8); for (let k = 0; k < 8; k++) s += A[b[k] % A.length]; return s.slice(0, 4) + '-' + s.slice(4); };

const sameCode = (a, b) => { const x = Buffer.from(String(a || '')), y = Buffer.from(String(b || '')); return x.length === y.length && crypto.timingSafeEqual(x, y); };
const say = (...a) => { if (!say.quiet) console.log(new Date().toISOString(), ...a); };

function createStudio(opts = {}) {
  const dataDir = opts.data || null;
  // Accounts: the firm's own people sign in here with an email and a password, one computer each.
  // A2Z's key is not involved and never reaches a server - this server signs its own passes.
  const accounts = dataDir || opts.accounts
    ? require('./accounts.cjs').createAccounts({ file: opts.accounts || path.join(dataDir, 'accounts.json'), org: opts.org || '', log: opts.log || (() => { }) })
    : null;
  // where published updates live: alongside the session data, or wherever the host says
  const updatesDir = opts.updates || (dataDir ? path.join(dataDir, 'updates') : path.join(require('os').tmpdir(), 'guava-updates'));
  try { fs.mkdirSync(updatesDir, { recursive: true }); } catch (e) { }
  const accessCode = opts.accessCode || '';
  const maxBytes = (opts.maxMb || 300) * 1e6;
  // Whether this server will tell people what sessions are running on it, so they can join from a
  // list instead of an invitation. On a server with an access code, that code is the gate and the
  // list is a convenience for the office; on one with no code at all - anybody who can reach it
  // could join - it stays off unless it was turned on deliberately (a session hosted on somebody's
  // own computer on the office network is started with it on).
  const openList = opts.openList == null ? !!accessCode : !!opts.openList;
  // Who may change the firm's people list, and whether starting a room needs a seat. A server sold to
  // one firm gives its own people seats; people from other firms are guests, invited room by room.
  const adminCode = opts.adminCode || '';
  /* Signing in with the Guava PDF licence people already have, instead of an access code passed
   * round by hand. A licence is signed by whoever issues them; this server only has to hold the
   * public half to know that a key is real, who it belongs to and which firm they are in. */
  const licenceKey = opts.licenseKey || null;             // the public key, as a JWK
  const onlyOrg = String(opts.org || '').trim().toLowerCase();
  const { webcrypto } = require('crypto');
  let pub = null;
  const publicKey = async () => {
    if (!licenceKey) return null;
    if (!pub) pub = await webcrypto.subtle.importKey('jwk', Object.assign({}, licenceKey, { ext: true }), { name: 'ECDSA', namedCurve: 'P-256' }, true, ['verify']);
    return pub;
  };
  const b64url = t => Buffer.from(String(t).replace(/-/g, '+').replace(/_/g, '/'), 'base64');
  /** {ok, info} for a Guava PDF licence key, or {ok:false, error}. */
  async function checkLicence(key) {
    if (!licenceKey) return { ok: false, error: 'This Studio server does not accept Guava PDF sign-in' };
    const m = String(key || '').replace(/\s+/g, '').match(/^GPL1\.([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)$/);
    if (!m) return { ok: false, error: 'That is not a Guava PDF licence key' };
    let info;
    try {
      const data = b64url(m[1]);
      const good = await webcrypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, await publicKey(), b64url(m[2]), data);
      if (!good) return { ok: false, error: 'That licence key was not issued for Guava PDF, or it was changed' };
      info = JSON.parse(data.toString('utf8'));
    } catch (e) { return { ok: false, error: 'That licence key could not be read' }; }
    if (info.expires && new Date().toISOString().slice(0, 10) > info.expires) return { ok: false, error: 'That licence expired on ' + info.expires };
    if (onlyOrg && String(info.org || '').toLowerCase() !== onlyOrg) return { ok: false, error: 'This Studio server is for ' + (directory.org.name || onlyOrg) + ' only' };
    return { ok: true, info };
  }
  /** Who is asking: their licence if they sent one, otherwise what they say they are. */
  async function identify(req, u) {
    // An account on this server is the ordinary way in: the pass it signed says who this is, and
    // which computer, so no license key and no access code are needed.
    const pass = req.headers['x-studio-pass'] || u.searchParams.get('pass');
    if (pass && accounts) {
      const r = checkPass(pass);
      if (r.error) return { error: r.error };
      return { email: r.email, name: r.name, org: r.org, role: r.role, signed: true };
    }
    const key = req.headers['x-studio-license'] || u.searchParams.get('license');
    // a server set up before licences were accepted simply takes no notice of one
    if (key && licenceKey) {
      const r = await checkLicence(key);
      if (!r.ok) return { error: r.error };
      return { email: String(r.info.email || '').toLowerCase(), name: r.info.name || '', org: r.info.org || '', signed: true };
    }
    return { email: who(u.searchParams.get('who')), name: String(u.searchParams.get('name') || '').slice(0, 80), signed: false };
  }
  /** Read a pass this server signed: who it is for, and that it is still that person's session.
   *  The signature is this server's own, so a pass from anywhere else means nothing here. */
  function checkPass(pass) {
    const m = String(pass || '').replace(/\s+/g, '').match(/^GPA1\.([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)$/);
    if (!m) return { error: 'that is not a Guava PDF pass' };
    let p = null;
    try {
      const data = Buffer.from(m[1], 'base64url');
      const key = crypto.createPublicKey({ key: Object.assign({ ext: true }, accounts.publicKey()), format: 'jwk' });
      if (!crypto.verify('sha256', data, { key, dsaEncoding: 'ieee-p1363' }, Buffer.from(m[2], 'base64url'))) return { error: 'this pass was not issued by this server' };
      p = JSON.parse(data.toString('utf8'));
    } catch (e) { return { error: 'that pass could not be read' }; }
    if (p.expires && new Date(p.expires) < new Date()) return { error: 'this pass has run out: please sign in again' };
    // the seat must still be this person's, on this computer - a pass alone is not enough
    const live = accounts.ping({ email: p.email, sid: p.sid, device: p.device });
    if (!live.ok) return { error: live.help || 'this sign-in has ended: please sign in again' };
    return { email: String(p.email || '').toLowerCase(), name: p.name || '', org: p.org || '', role: live.role || p.role || 'edit' };
  }

  /** A server that takes licences needs no access code from the people who have one. */
  const letIn = async (req, u) => {
    const id = await identify(req, u);
    if (id.error) return { error: id.error, bad: true };
    if (id.signed) return id;
    if (accessCode && !sameCode(req.headers['x-studio-access'] || u.searchParams.get('access'), accessCode)) return { error: licenceKey ? 'Sign in with your Guava PDF licence, or give this server\'s access code' : 'This Studio server needs its access code', access: true };
    return id;
  };
  /** Other Studio servers this one knows about, so people pick a place rather than an address. */
  const peers = (opts.peers || []).map(x => ({ name: String(x.name || '').slice(0, 80), base: String(x.base || ''), region: String(x.region || '').slice(0, 60) })).filter(x => x.base);
  const requireSeat = !!opts.requireSeat;
  const sessions = new Map();
  if (dataDir) {
    try { fs.mkdirSync(dataDir, { recursive: true }); } catch (e) { }
    for (const f of fs.readdirSync(dataDir).filter(f => f.endsWith('.json') && f !== 'directory.json')) {
      try {
        const s = JSON.parse(fs.readFileSync(path.join(dataDir, f), 'utf8'));
        s.members = new Map((s.members || []).map(m => [m.id, Object.assign(m, { online: 0 })]));
        s.state = new Map(s.state || []);
        s.clients = new Set();
        s.docs = (s.docs || []).map(d => ({ name: d.name, file: d.file }));
        sessions.set(s.id, s);
      } catch (e) { }
    }
  }
  const save = s => {
    if (!dataDir) return;
    clearTimeout(s._t);
    s._t = setTimeout(() => {
      const o = { id: s.id, key: s.key, name: s.name, created: s.created, ended: s.ended, listed: s.listed !== false, invited: s.invited || [], role: s.role || 'edit', owner: s.owner, seq: s.seq, docs: s.docs.map(d => ({ name: d.name, file: d.file })), members: [...s.members.values()].map(m => ({ id: m.id, name: m.name, email: m.email || '', role: m.role, color: m.color, joined: m.joined, last: m.last })), state: [...s.state], chat: s.chat, log: s.log };
      s._t = null;
      try { fs.writeFileSync(path.join(dataDir, s.id + '.json'), JSON.stringify(o)); } catch (e) { }
    }, 300);
  };
  /** Delete sessions that ended more than keepDays ago, and ones nobody has used for twice that. */
  function sweep(keepDays) {
    if (!keepDays) return 0;
    const now = Date.now(), day = 864e5; let n = 0;
    for (const s of [...sessions.values()]) {
      if (s.clients.size) continue;
      const last = Math.max(Date.parse(s.ended || 0) || 0, ...[...s.members.values()].map(m => Date.parse(m.last || m.joined || 0) || 0), Date.parse(s.created) || 0);
      const old = s.ended ? now - Date.parse(s.ended) > keepDays * day : now - last > keepDays * 2 * day;
      if (!old) continue;
      sessions.delete(s.id); n++;
      if (dataDir) for (const f of fs.readdirSync(dataDir).filter(f => f.startsWith(s.id))) { try { fs.unlinkSync(path.join(dataDir, f)); } catch (e) { } }
    }
    if (n) say(`removed ${n} old session(s)`);
    return n;
  }
  /** Write every session now (on shut-down). */
  function flush() {
    if (!dataDir) return;
    for (const s of sessions.values()) { if (!s._t) continue; clearTimeout(s._t); s._t = null; const o = { id: s.id, key: s.key, name: s.name, created: s.created, ended: s.ended, owner: s.owner, seq: s.seq, docs: s.docs.map(d => ({ name: d.name, file: d.file })), members: [...s.members.values()].map(m => ({ id: m.id, name: m.name, email: m.email || '', role: m.role, color: m.color, joined: m.joined, last: m.last })), state: [...s.state], chat: s.chat, log: s.log }; try { fs.writeFileSync(path.join(dataDir, s.id + '.json'), JSON.stringify(o)); } catch (e) { } }
  }
  const docBytes = (s, d) => d.bytes || (d.file && dataDir ? fs.readFileSync(path.join(dataDir, d.file)) : null);
  const memberList = s => [...s.members.values()].map(m => ({ id: m.id, name: m.name, email: m.email || '', role: roleOf(s, m), color: m.color, online: m.online > 0, joined: m.joined }));
  // Where everyone is looking, what they have picked and where their pointer is. It changes many
  // times a second, so it is passed straight on and never saved or put in the record.
  /* What each person may do in a room. 'host' runs it, 'edit' marks up, 'qc' marks up and signs work
   * off as checked, 'view' looks only - and looking only is kept here, not just in their window. */
  const ROLES = ['host', 'edit', 'qc', 'view'];
  const roleOf = (s, m) => (m && m.id === s.owner) ? 'host' : ((m && m.role) || s.role || 'edit');
  const mayMark = (s, m) => roleOf(s, m) !== 'view';

  /* The firm's people and groups, so a room is given to "QC" or to three names rather than to a list
   * of addresses. Anybody who joins a room is remembered here, so the list fills itself in. */
  const dirFile = () => dataDir ? path.join(dataDir, 'directory.json') : null;
  let directory = { org: { name: '', domains: [] }, people: [], groups: [], notify: { kind: '', webhook: '' }, cloud: {} };
  const loadDir = () => {
    const f = dirFile(); if (!f) return;
    try { directory = JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { }
    directory.org = directory.org || { name: '', domains: [] };
    directory.org.domains = (directory.org.domains || []).map(d => String(d).trim().toLowerCase()).filter(Boolean);
    directory.people = directory.people || []; directory.groups = directory.groups || []; directory.notify = directory.notify || { kind: '', webhook: '' }; directory.cloud = directory.cloud || {};
  };
  const saveDir = () => { const f = dirFile(); if (!f) return; try { fs.writeFileSync(f, JSON.stringify(directory)); } catch (e) { } };
  const who = x => String((x && (x.email || x.id || x)) || '').trim().toLowerCase();
  const domainOf = id => String(id || '').split('@')[1] || '';
  /** Our own people, or someone from another firm working with us. */
  const ours = id => {
    const ds = directory.org.domains || [];
    if (!ds.length) return true;                 // nobody has said yet which firm this server is for
    return ds.includes(domainOf(id));
  };
  const person = id => directory.people.find(x => who(x) === id) || null;
  const active = id => { const p = person(id); return !p || p.active !== false; };
  /** Somebody who turned up: remembered, with their firm, so the list fills itself in. */
  const remember = p => {
    const id = who(p); if (!id) return null;
    let had = person(id);
    if (had) {
      let ch = false;
      if (p.name && had.name !== p.name) { had.name = p.name; ch = true; }
      if (!had.org) { had.org = domainOf(id); ch = true; }
      if (ch) saveDir();
      return had;
    }
    had = { email: id, name: String(p.name || id).slice(0, 80), org: domainOf(id), groups: [], guest: !ours(id), seat: false, admin: false, active: true, first: new Date().toISOString() };
    directory.people.push(had);
    saveDir();
    return had;
  };
  /** Everyone an invitation reaches: the people named, plus everyone in the groups named. */
  const reaches = (s, id) => {
    if (!id) return false;
    const inv = s.invited || [];
    if (!active(id)) return false;                      // somebody taken off the list gets in nowhere
    if (!inv.length) return true;                       // a room given to nobody in particular is open
    if (inv.some(x => x.kind === 'everyone')) return true;
    if (inv.some(x => x.kind === 'person' && who(x.id) === id)) return true;
    if (inv.some(x => x.kind === 'org' && String(x.id).toLowerCase() === (person(id) || {}).org)) return true;
    if (inv.some(x => x.kind === 'org' && String(x.id).toLowerCase() === domainOf(id))) return true;
    const groups = (directory.groups || []).filter(g => inv.some(x => x.kind === 'group' && String(x.id).toLowerCase() === String(g.name).toLowerCase()));
    return groups.some(g => (g.members || []).some(e => who(e) === id));
  };
  /** The role this person was invited with. */
  const invitedRole = (s, id) => {
    const inv = s.invited || [];
    const mine = inv.find(x => x.kind === 'person' && who(x.id) === id);
    if (mine && ROLES.includes(mine.role)) return mine.role;
    const g = (directory.groups || []).find(g => (g.members || []).some(e => who(e) === id) && inv.some(x => x.kind === 'group' && String(x.id).toLowerCase() === String(g.name).toLowerCase() && ROLES.includes(x.role)));
    if (g) { const x = inv.find(x => x.kind === 'group' && String(x.id).toLowerCase() === String(g.name).toLowerCase()); if (x && ROLES.includes(x.role)) return x.role; }
    const org = inv.find(x => x.kind === 'org' && String(x.id).toLowerCase() === domainOf(id) && ROLES.includes(x.role));
    if (org) return org.role;
    const all = inv.find(x => x.kind === 'everyone');
    if (all && ROLES.includes(all.role)) return all.role;
    return s.role || 'edit';
  };
  loadDir();
  const presenceList = s => [...s.members.values()].filter(m => m.online > 0 && m.p).map(m => ({ who: m.id, p: m.p }));
  function send(s, ev, except) {
    const line = `id: ${ev.seq || ''}\ndata: ${JSON.stringify(ev)}\n\n`;
    for (const c of s.clients) if (c !== except) { try { c.res.write(line); } catch (e) { } }
  }
  function log(s, member, what, extra) {
    const e = Object.assign({ t: new Date().toISOString(), who: member ? member.name : '', what }, extra || {});
    s.log.push(e); if (s.log.length > 20000) s.log.shift();
    return e;
  }

  function handle(req, res) {
    const u = new URL(req.url, 'http://x');
    const parts = u.pathname.split('/').filter(Boolean);
    const json = (code, o, headers) => { res.writeHead(code, Object.assign({ 'content-type': 'application/json', 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type, x-studio-key, x-studio-access, x-studio-admin, x-studio-license, x-studio-pass', 'access-control-allow-methods': 'GET, POST, OPTIONS', 'cache-control': 'no-store' }, headers || {})); res.end(JSON.stringify(o)); };
    if (req.method === 'OPTIONS') return json(204, {});
    if (parts[0] !== 'studio') return json(404, { error: 'not found' });
    const body = () => new Promise((resolve, reject) => { const ch = []; let n = 0; req.on('data', c => { n += c.length; if (n > maxBytes) { req.destroy(); reject(new Error('too big')); } else ch.push(c); }); req.on('end', () => { try { resolve(ch.length ? JSON.parse(Buffer.concat(ch).toString('utf8')) : {}); } catch (e) { reject(e); } }); req.on('error', reject); });
    const fail = e => json(400, { error: String(e && e.message || e) });
    if (parts[1] === 'ping') return json(200, { ok: true, app: 'guava-studio', version: VERSION, access: !!accessCode, sessions: [...sessions.values()].filter(s => !s.ended).length });
    /* Updates. Drop a signed manifest (latest.json) and the bundle beside it in the server's
     * updates folder, and every copy of Guava PDF that uses this server picks it up on its own.
     * These files are public on purpose: a manifest only counts if A2Z signed it, so there is
     * nothing here worth guarding, and a laptop that has not signed in yet still gets its update. */
    /* Signing in. The app sends an email, a password and the identity of the computer it is on;
     * it gets back a signed pass naming that computer. A second computer is turned away and told
     * where the seat is in use - only an administrator can free it. */
    if (parts[1] === 'auth') {
      if (!accounts) return json(503, { error: 'this server is not keeping accounts' });
      const who = parts[2] || '';
      const ip = (req.headers['x-forwarded-for'] || '').split(',')[0].trim() || (req.socket && req.socket.remoteAddress) || '';
      if (who === 'key' && req.method === 'GET') return json(200, { publicKey: accounts.publicKey(), org: opts.org || '', days: accounts.passDays });
      if (req.method !== 'POST') return json(405, { error: 'not allowed' });
      return body().then(b => {
        if (who === 'signin') { const r = accounts.signIn(Object.assign({}, b, { ip })); return json(r.ok ? 200 : (r.inUse ? 409 : (r.locked ? 429 : 401)), r); }
        if (who === 'ping') { const r = accounts.ping(b); return json(r.ok ? 200 : 401, r); }
        if (who === 'signout') return json(200, accounts.signOut(b));
        // the rest is for administrators: the admin code, or the signed-in account of one
        const code = String(req.headers['x-studio-admin'] || '');
        const byCode = !!adminCode && code.length === String(adminCode).length &&
          crypto.timingSafeEqual(Buffer.from(code), Buffer.from(String(adminCode)));
        if (!byCode && !accounts.isAdmin(b)) return json(403, { error: 'only an administrator can do that' });
        if (who === 'people') return json(200, { people: accounts.list(), days: accounts.passDays });
        if (who === 'put') { const r = accounts.put(b.who || {}); return json(r.error ? 400 : 200, r); }
        if (who === 'remove') { const r = accounts.remove(b.email); return json(r.error ? 400 : 200, r); }
        if (who === 'free') { const r = accounts.free(b.free || b.email, b.by || 'an administrator'); return json(r.error ? 400 : 200, r); }
        if (who === 'suggest') return json(200, { password: accounts.suggestPassword() });
        return json(404, { error: 'no such thing' });
      }).catch(fail);
    }
    if (parts[1] === 'updates') {
      if (req.method !== 'GET' && req.method !== 'HEAD') return json(405, { error: 'not allowed' });
      const name = parts.slice(2).join('/') || 'latest.json';
      if (!/^[A-Za-z0-9._-]+$/.test(name) || name.includes('..')) return json(400, { error: 'bad name' });
      const f = path.join(updatesDir, name);
      let st = null;
      try { st = fs.statSync(f); } catch (e) { }
      if (!st || !st.isFile()) return json(404, { error: 'no update has been published here' });
      const type = name.endsWith('.json') ? 'application/json' : (name.endsWith('.zip') ? 'application/zip' : 'application/octet-stream');
      res.writeHead(200, { 'content-type': type, 'content-length': st.size, 'access-control-allow-origin': '*', 'cache-control': name.endsWith('.json') ? 'no-store' : 'public, max-age=86400' });
      if (req.method === 'HEAD') return res.end();
      return fs.createReadStream(f).pipe(res);
    }
    /* The firm's people and groups. Read by everybody (that is how a room is given to "QC"), written
     * by whoever is putting the list together. */
    const directoryRoute = me => {
      if (req.method === 'GET') return json(200, directory);
      if (req.method === 'POST') {
        if (adminCode && !sameCode(req.headers['x-studio-admin'] || u.searchParams.get('admin'), adminCode)) return json(401, { error: 'Changing the people list needs this server\'s administrator code', admin: true });
        return body().then(b => {
          // the firm's app registrations with Dropbox, Google Drive, OneDrive and Box, so that signing
          // in here is all anybody has to do before using their own account
          if (b.cloud && typeof b.cloud === 'object') {
            const out = {};
            for (const k of ['dropbox', 'gdrive', 'onedrive', 'box']) if (b.cloud[k] && b.cloud[k].id) out[k] = { id: String(b.cloud[k].id).slice(0, 300), secret: String(b.cloud[k].secret || '').slice(0, 300) };
            directory.cloud = out;
          }
          if (b.notify) directory.notify = { kind: String(b.notify.kind || '').slice(0, 20), webhook: String(b.notify.webhook || '').slice(0, 500) };
          if (b.org) directory.org = { name: String(b.org.name || '').slice(0, 120), domains: (b.org.domains || []).slice(0, 50).map(d => String(d).trim().toLowerCase()).filter(Boolean) };
          if (Array.isArray(b.people)) directory.people = b.people.slice(0, 5000).map(x => ({ email: who(x), name: String(x.name || '').slice(0, 80), org: String(x.org || domainOf(who(x))).toLowerCase().slice(0, 120), groups: (x.groups || []).slice(0, 20).map(String), guest: !!x.guest, seat: !!x.seat, admin: !!x.admin, active: x.active !== false, first: x.first || new Date().toISOString() })).filter(x => x.email);
          if (Array.isArray(b.groups)) directory.groups = b.groups.slice(0, 200).map(g => ({ name: String(g.name || '').slice(0, 60), members: (g.members || []).slice(0, 2000).map(who).filter(Boolean) })).filter(g => g.name);
          saveDir();
          json(200, directory);
        }, fail);
      }
      return json(405, { error: 'not allowed' });
    };
    if (parts[1] === 'directory') {
      return letIn(req, u).then(me => {
        if (me.error) return json(me.bad ? 403 : 401, { error: me.error, access: !!me.access });
        return directoryRoute(me);
      }, fail);
    }
    /* Every room this person may walk into, with the part they play in it. This is what the Rooms
     * list shows: no addresses, no invitations to paste. */
    /* What this server is, and what this person is on it: enough for the app to show the right things
     * without anybody typing an address or a role. */
    if (parts[1] === 'me' && req.method === 'GET') {
      return letIn(req, u).then(id => {
        if (id.error) return json(id.bad ? 403 : 401, { error: id.error, access: !!id.access });
        const me = id.email;
        const p = me ? (person(me) || remember({ email: me, name: id.name })) : null;
        if (p && id.signed && id.org && !p.firm) { p.firm = id.org; saveDir(); }
      return json(200, {
        org: directory.org, requireSeat, people: directory.people.length,
        groups: (directory.groups || []).map(g => g.name),
        you: p ? { email: p.email, name: p.name, org: p.org, guest: !!p.guest, seat: !!p.seat, admin: !!p.admin, active: p.active !== false } : null,
        mayStart: !p ? !requireSeat : (p.active !== false && (!requireSeat || !!p.seat)),
        signedIn: !!id.signed,
        servers: [{ name: directory.org.name || 'This server', base: '', region: '' }].concat(peers),
      });
      }, fail);
    }
    /* The places this firm runs, so the app can show a list to pick from rather than ask for an
     * address. Any server tells you about the others it knows. */
    if (parts[1] === 'servers' && req.method === 'GET') {
      return json(200, { org: directory.org.name || '', licence: !!licenceKey, access: !!accessCode, servers: peers });
    }
    if (parts[1] === 'rooms' && req.method === 'GET') {
      return letIn(req, u).then(id => {
        if (id.error) return json(id.bad ? 403 : 401, { error: id.error, access: !!id.access });
        const me = id.email, name = id.name;
        if (me) remember({ email: me, name });
      const out = [];
      for (const x of sessions.values()) {
        if (x.ended || x.listed === false) continue;
        if (!reaches(x, me)) continue;
        out.push({
          id: x.id, key: x.key, name: x.name, started: x.created,
          host: (x.members.get(x.owner) || {}).name || '',
          people: [...x.members.values()].filter(m => m.online > 0).length,
          here: [...x.members.values()].filter(m => m.online > 0).map(m => m.name),
          docs: x.docs.map(d => d.name),
          role: invitedRole(x, me),
          mine: who((x.members.get(x.owner) || {}).email) === me,
          invited: (x.invited || []).length > 0,
        });
      }
      out.sort((a, b) => (b.people - a.people) || String(b.started).localeCompare(String(a.started)));
      return json(200, { sessions: out, you: me, cloud: directory.cloud || {} });
      }, fail);
    }
    if (parts[1] === 'open' && req.method === 'GET') {
      if (!openList) return json(403, { error: 'This Studio server does not list the sessions running on it. Ask whoever invited you for the invitation.' });
      if (accessCode && !sameCode(req.headers['x-studio-access'] || u.searchParams.get('access'), accessCode)) return json(401, { error: 'This Studio server needs its access code', access: true });
      return json(200, {
        sessions: [...sessions.values()].filter(x => !x.ended && x.listed !== false).map(x => ({
          id: x.id, key: x.key, name: x.name, started: x.created,
          host: (x.members.get(x.owner) || {}).name || '',
          people: [...x.members.values()].filter(m => m.online > 0).length,
          docs: x.docs.map(d => d.name),
        })),
      });
    }

    if (parts[1] === 'sessions' && parts.length === 2 && req.method === 'POST') {
      return letIn(req, u).then(id => {
        if (id.error) return json(id.bad ? 403 : 401, { error: id.error, access: !!id.access });
        return body().then(b => {
        const host = id.signed ? id.email : who(b.member);
        if (id.signed && id.email) remember({ email: id.email, name: id.name });
        if (host && !active(host)) return json(403, { error: 'Your access to this Studio server has been removed. Ask your administrator.' });
        if (requireSeat && host) {
          const p = person(host);
          if (!p || !p.seat) return json(403, { error: p && p.guest ? 'Guests from other firms can join rooms they are invited to, but cannot start them.' : 'You do not have a seat on this Studio server yet. Ask your administrator to add you.', seat: true });
        }
        const s = { id: code(), key: rid(16), name: String(b.name || 'Review session').slice(0, 120), created: new Date().toISOString(), ended: null, listed: b.listed !== false, seq: 0, docs: [], members: new Map(), state: new Map(), clients: new Set(), chat: [], log: [] };
        while (sessions.has(s.id)) s.id = code();
        (b.docs || []).forEach((d, n) => {
          const bytes = Buffer.from(String(d.data || ''), 'base64');
          const doc = { name: String(d.name || 'document.pdf').slice(0, 200), bytes };
          if (dataDir) { doc.file = s.id + '-' + n + '.pdf'; fs.writeFileSync(path.join(dataDir, doc.file), bytes); delete doc.bytes; }
          s.docs.push(doc);
        });
        s.invited = (b.invited || []).slice(0, 500).map(x => ({ kind: ['group', 'everyone', 'org'].includes(x.kind) ? x.kind : 'person', id: String(x.id || '').slice(0, 120), role: ROLES.includes(x.role) ? x.role : 'edit' })).filter(x => x.kind === 'everyone' || x.id);
        s.role = ROLES.includes(b.role) ? b.role : 'edit';           // what someone not named gets
        const m = { id: rid(10), name: String((b.member && b.member.name) || 'Host').slice(0, 80), email: host, color: COLORS[0], joined: new Date().toISOString(), online: 0, role: 'host' };
        s.members.set(m.id, m); s.owner = m.id;
        remember({ email: m.email, name: m.name });
        log(s, m, 'started the session');
        sessions.set(s.id, s); save(s);
        say(`session ${s.id} started by ${m.name}: ${s.name} (${s.docs.length} document(s))`);
        json(200, { id: s.id, key: s.key, member: m, name: s.name });
        }, fail);
      }, fail);
    }
    const s = sessions.get(parts[2]);
    if (!s) return json(404, { error: 'No session with that ID' });
    const key = req.headers['x-studio-key'] || u.searchParams.get('key');
    if (key !== s.key) return json(403, { error: 'Wrong session key' });
    const what = parts[3] || '';
    const member = id => s.members.get(String(id || ''));

    if (!what && req.method === 'GET') return json(200, { id: s.id, name: s.name, created: s.created, ended: s.ended, owner: s.owner, docs: s.docs.map((d, n) => ({ n, name: d.name })), members: memberList(s), seq: s.seq });
    if (what === 'docs' && req.method === 'GET') {
      const d = s.docs[+parts[4]]; if (!d) return json(404, { error: 'no such document' });
      const bytes = docBytes(s, d);
      res.writeHead(200, { 'content-type': 'application/pdf', 'access-control-allow-origin': '*', 'content-length': bytes.length }); return res.end(bytes);
    }
    if (what === 'join' && req.method === 'POST') {
      return body().then(b => {
        if (s.ended) return json(410, { error: 'This session has ended' });
        const name = String(b.name || 'Guest').slice(0, 80);
        const me = who(b.email);
        // (a licence sent with the request is checked below by `letIn` on the listing routes; here the
        // session key is what lets somebody in, and the invitation list decides what they may do)
        if (me && !active(me)) return json(403, { error: 'Your access to this Studio server has been removed. Ask your administrator.' });
        if ((s.invited || []).length && !reaches(s, me)) return json(403, { error: 'This room is for particular people, and you are not one of them. Ask whoever started it to invite you.' });
        let m = b.rejoin && member(b.rejoin);
        if (!m) {
          m = { id: rid(10), name, email: me, color: COLORS[s.members.size % COLORS.length], joined: new Date().toISOString(), online: 0, role: invitedRole(s, me) };
          s.members.set(m.id, m); remember({ email: me, name });
          log(s, m, 'joined'); say(`session ${s.id}: ${name} joined as ${m.role}`); send(s, { type: 'members', members: memberList(s) }); save(s);
        }
        json(200, { member: m });
      }, fail);
    }
    if (what === 'events' && req.method === 'GET') {
      const m = member(u.searchParams.get('member'));
      if (!m) return json(403, { error: 'Join the session first' });
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive', 'access-control-allow-origin': '*', 'x-accel-buffering': 'no' });
      res.write('retry: 2000\n\n');
      const since = +(u.searchParams.get('since') || 0);
      // everything as it stands (or only what changed since the client's last event)
      const state = [...s.state.values()].filter(e => e.seq > since);
      res.write(`data: ${JSON.stringify({ type: 'hello', seq: s.seq, name: s.name, ended: s.ended, owner: s.owner, members: memberList(s), docs: s.docs.map((d, n) => ({ n, name: d.name })), presence: presenceList(s), chat: since ? [] : s.chat.slice(-200), ops: state, removed: since ? (s.removed || []).filter(r => r.seq > since) : [] })}\n\n`);
      const c = { res, member: m.id };
      s.clients.add(c); m.online++; m.last = new Date().toISOString();
      send(s, { type: 'members', members: memberList(s) });
      const beat = setInterval(() => { try { res.write(': beat\n\n'); } catch (e) { } }, 20000);
      req.on('close', () => {
        clearInterval(beat); s.clients.delete(c); m.online = Math.max(0, m.online - 1); m.last = new Date().toISOString();
        if (!m.online) { m.p = null; send(s, { type: 'presence', who: m.id, p: null }); }     // their cursor goes with them
        send(s, { type: 'members', members: memberList(s) });
      });
      return;
    }
    if (what === 'ops' && req.method === 'POST') {
      return body().then(b => {
        const m = member(b.member); if (!m) return json(403, { error: 'Join the session first' });
        if (s.ended) return json(410, { error: 'This session has ended' });
        // looking only is kept here, not only in their window
        if (!mayMark(s, m)) return json(403, { error: 'You are in this room to look, not to mark up. Ask the host to change that.', role: roleOf(s, m) });
        const out = [];
        for (const o of (b.ops || []).slice(0, 5000)) {
          const k = (o.doc | 0) + ':' + String(o.id);
          const seq = ++s.seq;
          if (o.op === 'del') { s.state.delete(k); (s.removed = s.removed || []).push({ k, doc: o.doc | 0, id: String(o.id), seq }); if (s.removed.length > 50000) s.removed.shift(); out.push({ op: 'del', doc: o.doc | 0, id: String(o.id), seq, by: m.id }); log(s, m, 'deleted a markup', { kind: o.kind || '', page: o.page }); }
          else if (o.op === 'put' && o.m) { const e = { op: 'put', doc: o.doc | 0, id: String(o.id), m: o.m, seq, by: m.id }; const isNew = !s.state.has(k); s.state.set(k, e); out.push(e); log(s, m, isNew ? 'added a markup' : 'changed a markup', { kind: o.m.kind, page: (o.m.page | 0) + 1, text: String(o.m.text || '').slice(0, 120) }); }
        }
        if (out.length) send(s, { type: 'ops', ops: out, seq: s.seq });
        save(s);
        json(200, { seq: s.seq });
      }, fail);
    }
    /* The host decides what each person may do, and may invite more people or take them out while
     * the room is running. */
    if (what === 'role' && req.method === 'POST') {
      return body().then(b => {
        const m = member(b.member); if (!m) return json(403, { error: 'Join the session first' });
        if (roleOf(s, m) !== 'host') return json(403, { error: 'Only the host decides what people may do here' });
        const t = member(b.target); if (!t) return json(404, { error: 'no such person in this room' });
        if (t.id === s.owner) return json(400, { error: 'The host always runs the room' });
        if (b.remove) {
          s.members.delete(t.id);
          for (const c of [...s.clients]) if (c.member === t.id) { try { c.res.end(); } catch (e) { } s.clients.delete(c); }
          if (t.email) s.invited = (s.invited || []).filter(x => !(x.kind === 'person' && who(x.id) === who(t.email)));
          log(s, m, 'took ' + t.name + ' out of the room');
        } else {
          if (!ROLES.includes(b.role)) return json(400, { error: 'unknown role' });
          t.role = b.role;
          const x = (s.invited || []).find(x => x.kind === 'person' && who(x.id) === who(t.email));
          if (x) x.role = b.role;
          log(s, m, 'made ' + t.name + ' ' + b.role);
        }
        send(s, { type: 'members', members: memberList(s) });
        save(s);
        json(200, { members: memberList(s) });
      }, fail);
    }
    if (what === 'invite' && req.method === 'POST') {
      return body().then(b => {
        const m = member(b.member); if (!m) return json(403, { error: 'Join the session first' });
        if (roleOf(s, m) !== 'host') return json(403, { error: 'Only the host invites people here' });
        s.invited = (b.invited || []).slice(0, 500).map(x => ({ kind: ['group', 'everyone', 'org'].includes(x.kind) ? x.kind : 'person', id: String(x.id || '').slice(0, 120), role: ROLES.includes(x.role) ? x.role : 'edit' })).filter(x => x.kind === 'everyone' || x.id);
        for (const x of s.invited) if (x.kind === 'person') remember({ email: x.id, name: '' });
        for (const t of s.members.values()) if (t.id !== s.owner && t.email) { const r = invitedRole(s, who(t.email)); if (ROLES.includes(r)) t.role = r; }
        log(s, m, 'changed who the room is for');
        send(s, { type: 'members', members: memberList(s) });
        save(s);
        json(200, { invited: s.invited, members: memberList(s) });
      }, fail);
    }
    if (what === 'invited' && req.method === 'GET') return json(200, { invited: s.invited || [], role: s.role || 'edit', listed: s.listed !== false });
    if (what === 'adddocs' && req.method === 'POST') {
      return body().then(b => {
        const m = member(b.member); if (!m) return json(403, { error: 'Join the session first' });
        if (s.ended) return json(410, { error: 'This session has ended' });
        const added = [];
        for (const d of (b.docs || []).slice(0, 20)) {
          const bytes = Buffer.from(String(d.data || ''), 'base64');
          if (!bytes.length) continue;
          const n = s.docs.length, doc = { name: String(d.name || 'document.pdf').slice(0, 200), bytes };
          if (dataDir) { doc.file = s.id + '-' + n + '.pdf'; fs.writeFileSync(path.join(dataDir, doc.file), bytes); delete doc.bytes; }
          s.docs.push(doc); added.push({ n, name: doc.name });
          log(s, m, 'added a document', { text: doc.name });
        }
        if (added.length) { send(s, { type: 'docs', docs: s.docs.map((d, n) => ({ n, name: d.name })), added, by: m.name, byId: m.id }); save(s); }
        json(200, { added });
      }, fail);
    }
    if (what === 'presence' && req.method === 'POST') {
      return body().then(b => {
        const m = member(b.member); if (!m) return json(403, { error: 'Join the session first' });
        const now = Date.now();
        if (m._pt && now - m._pt < 40) return json(200, { ok: true, skipped: true });         // no faster than 25 a second
        m._pt = now;
        m.p = b.p && typeof b.p === 'object' ? b.p : null;
        const line = `data: ${JSON.stringify({ type: 'presence', who: m.id, p: m.p })}\n\n`;
        for (const c of s.clients) if (c.member !== m.id) { try { c.res.write(line); } catch (e) { } }
        json(200, { ok: true });
      }, fail);
    }
    if (what === 'chat' && req.method === 'POST') {
      return body().then(b => {
        const m = member(b.member); if (!m) return json(403, { error: 'Join the session first' });
        const c = { id: rid(8), t: new Date().toISOString(), who: m.name, by: m.id, color: m.color, text: String(b.text || '').slice(0, 4000) };
        // a message can point at a place on a drawing, so "look at this" takes everybody there
        if (b.at && typeof b.at === 'object') c.at = { doc: b.at.doc | 0, page: b.at.page | 0, view: Array.isArray(b.at.view) ? b.at.view.slice(0, 4).map(Number) : null, markup: b.at.markup ? String(b.at.markup).slice(0, 60) : '', name: String(b.at.name || '').slice(0, 120) };
        if (Array.isArray(b.mentions)) c.mentions = b.mentions.slice(0, 20).map(x => String(x).slice(0, 60));
        s.chat.push(c); log(s, m, 'chat', { text: c.text.slice(0, 200) });
        send(s, { type: 'chat', chat: c }); save(s);
        json(200, { ok: true });
      }, fail);
    }
    /* Telling the team in the place they already talk: the server posts a short line to a Teams or
     * Slack incoming webhook, so people who are not in Guava PDF at that moment still hear about it. */
    if (what === 'tell' && req.method === 'POST') {
      return body().then(async b => {
        const m = member(b.member); if (!m) return json(403, { error: 'Join the session first' });
        const hook = (directory.notify && directory.notify.webhook) || '';
        if (!hook) return json(400, { error: 'Nobody has set up a Teams or Slack channel for this server yet (People and groups... > Tell the team).' });
        const text = String(b.text || '').slice(0, 1000) || `${m.name} is working in "${s.name}" in Guava PDF${s.docs.length ? ' (' + s.docs.map(d => d.name).join(', ') + ')' : ''}. Open Guava PDF > Studio to join.`;
        const kind = (directory.notify.kind || '').toLowerCase();
        const payload = kind === 'slack' ? { text } : { text };          // both take {"text": "..."}
        try {
          const r = await fetch(hook, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) });
          if (!r.ok) return json(502, { error: 'The channel would not take it (' + r.status + ')' });
          log(s, m, 'told the team');
          json(200, { ok: true });
        } catch (e) { json(502, { error: 'Could not reach the channel: ' + e.message }); }
      }, fail);
    }
    if (what === 'end' && req.method === 'POST') {
      return body().then(b => {
        const m = member(b.member); if (!m || m.id !== s.owner) return json(403, { error: 'Only the person who started the session can end it' });
        s.ended = new Date().toISOString(); log(s, m, 'ended the session'); say(`session ${s.id} ended by ${m.name}`);
        send(s, { type: 'ended', at: s.ended, by: m.name }); save(s);
        json(200, { ok: true });
      }, fail);
    }
    if (what === 'record' && req.method === 'GET') return json(200, { name: s.name, created: s.created, ended: s.ended, members: memberList(s), log: s.log, chat: s.chat });
    return json(404, { error: 'not found' });
  }
  return { handle, sessions, sweep, flush };
}

/** Start a server: {port, host, data}. Resolves {server, port, close}. */
function start(o = {}) {
  const studio = createStudio({ data: o.data, updates: o.updates, accessCode: o.accessCode, maxMb: o.maxMb, openList: o.openList, adminCode: o.adminCode, requireSeat: o.requireSeat, licenseKey: o.licenseKey, org: o.org, peers: o.peers });
  const keep = o.keepDays == null ? 90 : +o.keepDays;
  if (keep) { studio.sweep(keep); setInterval(() => studio.sweep(keep), 6 * 3600e3).unref(); }
  const server = http.createServer(studio.handle);
  server.keepAliveTimeout = 0;
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(o.port || 37218, o.host || '0.0.0.0', () => resolve({ server, port: server.address().port, studio, close: () => new Promise(r => { for (const s of studio.sessions.values()) for (const c of s.clients) { try { c.res.end(); } catch (e) { } } server.close(() => r()); setTimeout(r, 800); }) }));
  });
}
/** Every address on the networks this computer is on, for a /24; around us on a wider one. */
function localHosts() {
  const os = require('os'), hosts = [], mine = new Set();
  for (const list of Object.values(os.networkInterfaces())) {
    for (const a of list || []) {
      if (a.family !== 'IPv4' || a.internal) continue;
      mine.add(a.address);
      const ip = a.address.split('.').map(Number), mask = String(a.netmask || '255.255.255.0').split('.').map(Number);
      const lo = (mask[0] === 255 && mask[1] === 255 && mask[2] >= 255) ? 1 : Math.max(1, ip[3] - 127);
      const hi = (mask[0] === 255 && mask[1] === 255 && mask[2] >= 255) ? 254 : Math.min(254, ip[3] + 127);
      for (let k = lo; k <= hi; k++) hosts.push(`${ip[0]}.${ip[1]}.${ip[2]}.${k}`);
    }
  }
  return { hosts: [...new Set(hosts)], mine };
}
/** Look for Guava Studio servers on the office network: ask every address on it, briefly, whether
 *  something is listening on the Studio port and whether it answers as a Studio server. A /24 takes
 *  a couple of seconds. {port, hosts (for tests), lanes, waitMs}. */
async function scan(o = {}) {
  const net = require('net');
  const P = +o.port || 37218;
  const L = localHosts();
  const todo = o.hosts || L.hosts;
  const wait = o.waitMs || 700;
  const reach = ip => new Promise(r => {
    const sock = net.connect({ host: ip, port: P });
    const done = ok => { try { sock.destroy(); } catch (e) { } r(ok); };
    sock.setTimeout(wait, () => done(false));
    sock.once('connect', () => done(true));
    sock.once('error', () => done(false));
  });
  const ping = ip => new Promise(r => {
    const req = http.get({ host: ip, port: P, path: '/studio/ping', timeout: Math.max(1200, wait * 2) }, res => {
      let t = ''; res.setEncoding('utf8');
      res.on('data', c => { t += c; if (t.length > 4000) req.destroy(); });
      res.on('end', () => { try { const j = JSON.parse(t); r(j && j.app === 'guava-studio' ? j : null); } catch (e) { r(null); } });
    });
    req.on('timeout', () => req.destroy());
    req.on('error', () => r(null));
  });
  const found = [];
  let n = 0;
  await Promise.all(Array.from({ length: Math.min(o.lanes || 64, Math.max(1, todo.length)) }, async () => {
    while (n < todo.length) {
      const ip = todo[n++];
      if (!(await reach(ip))) continue;
      const j = await ping(ip);
      if (j) found.push({ ip, port: P, base: `http://${ip}:${P}`, access: !!j.access, sessions: j.sessions || 0, me: L.mine.has(ip) });
    }
  }));
  found.sort((a, b) => (b.sessions - a.sessions) || a.ip.localeCompare(b.ip));
  return found;
}

module.exports = { start, createStudio, scan, localHosts };

if (require.main === module) {
  const arg = (n, env, d) => { const k = process.argv.indexOf('--' + n); return k > 0 ? process.argv[k + 1] : (process.env[env] != null && process.env[env] !== '' ? process.env[env] : d); };
  const o = { port: +arg('port', 'PORT', 37218), host: arg('host', 'HOST', '0.0.0.0'), data: arg('data', 'STUDIO_DATA', path.join(process.cwd(), 'studio-data')), accessCode: arg('access-code', 'STUDIO_ACCESS_CODE', ''), keepDays: +arg('keep-days', 'STUDIO_KEEP_DAYS', 90), maxMb: +arg('max-mb', 'STUDIO_MAX_MB', 300), openList: /^(1|true|yes|on)$/i.test(String(arg('open-list', 'STUDIO_OPEN_LIST', ''))) ? true : (/^(0|false|no|off)$/i.test(String(arg('open-list', 'STUDIO_OPEN_LIST', ''))) ? false : null), adminCode: arg('admin-code', 'STUDIO_ADMIN_CODE', ''), requireSeat: /^(1|true|yes|on)$/i.test(String(arg('require-seat', 'STUDIO_REQUIRE_SEAT', ''))), org: arg('org', 'STUDIO_ORG', '') };
  // the public half of the key Guava PDF licences are signed with: with it, people sign in with the
  // licence they already have and no access code has to be passed round
  const lk = arg('license-key', 'STUDIO_LICENSE_KEY', '');
  if (lk) { try { o.licenseKey = JSON.parse(fs.existsSync(lk) ? fs.readFileSync(lk, 'utf8') : lk); if (o.licenseKey.publicKey) o.licenseKey = o.licenseKey.publicKey; } catch (e) { console.error('Could not read --license-key:', e.message); process.exit(1); } }
  const pr = arg('peers', 'STUDIO_PEERS', '');
  if (pr) { try { o.peers = JSON.parse(fs.existsSync(pr) ? fs.readFileSync(pr, 'utf8') : pr); } catch (e) { o.peers = String(pr).split(',').map(x => { const [name, base, region] = x.split('|'); return { name: (name || '').trim(), base: (base || name || '').trim(), region: (region || '').trim() }; }); } }
  start(o)
    .then(r => {
      console.log(`Guava Studio server on port ${r.port}`);
      say(`data in ${o.data}; ${o.licenseKey ? 'people sign in with their Guava PDF licence' + (o.org ? ' (' + o.org + ' only)' : '') + '; ' : ''}${o.accessCode ? 'access code required to start sessions' : 'NO access code: anyone who can reach this server can start sessions'}; ended sessions kept ${o.keepDays || 'forever'}${o.keepDays ? ' days' : ''}`);
      const stop = () => { say('stopping'); r.studio.flush(); r.close().then(() => process.exit(0)); setTimeout(() => process.exit(0), 3000).unref(); };
      process.on('SIGTERM', stop); process.on('SIGINT', stop);
    })
    .catch(e => { console.error('Could not start:', e.message); process.exit(1); });
}
