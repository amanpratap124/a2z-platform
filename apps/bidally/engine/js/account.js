/* Guava PDF - signing in with an email and a password, one computer at a time.
 *
 * There are two ways into Guava PDF, and most people only ever see the first:
 *
 *   Sign in            An email and a password, checked by the firm's own Studio server. Nobody
 *                      handles a license key, and nobody has to be sent one.
 *   A license key      The older way, for a copy with no server: paste the signed key A2Z issued.
 *
 * Signing in takes the one seat the license has and ties it to this computer. On a second computer
 * the sign-in is refused and says where the seat is in use - no amount of retyping the password
 * moves it. Whoever looks after Guava PDF at the firm frees the seat from the people list, and then
 * the other computer can sign in. That is the only way a seat moves, so a license cannot quietly
 * end up on four machines, and a laptop that was dropped in a river is a half-minute job for an
 * administrator rather than a dead end.
 *
 * The server hands back a signed pass: who this is, which computer, which session, and an expiry
 * seven days out. The app carries on with that pass while the server cannot be reached - on site,
 * on a plane - and checks in whenever it can, which pushes the seven days along. Seven days with no
 * contact at all and it asks for the password again.
 *
 * What is kept on this computer is the pass and the server's public key, never the password. A pass
 * copied to another machine is no use: it names the computer it was issued for, the server checks
 * the same thing on every check-in, and the session behind it can be taken away at any moment.
 */
(function () {
  'use strict';
  const GP = window.GP, tr = GP.tr;
  const AC = GP.account = {};
  const PING_MS = 5 * 60 * 1000;

  const b64 = s => { s = String(s).replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '='; const r = atob(s); const o = new Uint8Array(r.length); for (let i = 0; i < r.length; i++) o[i] = r.charCodeAt(i); return o; };
  const hex = buf => Array.from(new Uint8Array(buf), b => b.toString(16).padStart(2, '0')).join('');

  /** This computer, as the server sees it: a hash of its own id, so the machine's own identifiers
   *  never leave it and every server sees the same steady token for this computer. */
  AC.device = async function () {
    const raw = await GP.license.deviceId();
    const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('guava-device:' + raw));
    return hex(h);
  };
  AC.deviceName = async function () {
    if (GP.host && GP.host.deviceName) { try { const n = await GP.host.deviceName(); if (n) return n; } catch (e) { } }
    const p = (GP.host && GP.host.platform) || navigator.platform || '';
    const kind = /mac|darwin/i.test(p) ? 'Mac' : (/win/i.test(p) ? 'Windows PC' : (/linux/i.test(p) ? 'Linux' : tr('a browser')));
    return tr('this {kind}').replace('{kind}', kind);
  };

  /** The servers to ask, in order: the one last signed in to, whatever the firm set, then the
   *  places this copy knows about. */
  AC.servers = function () {
    const out = [];
    const add = u => { u = String(u || '').trim().replace(/\/+$/, ''); if (u && /^https?:\/\//.test(u) && !out.includes(u)) out.push(u); };
    const saved = GP.settings.get('account', null);
    if (saved) add(saved.server);
    add(GP.settings.get('account_server', ''));
    try { for (const s of ((window.GP_STUDIO_CONFIG || {}).servers || [])) add(s.base || s.url || s.addr); } catch (e) { }
    try { for (const s of (GP.studio && GP.studio.servers ? GP.studio.servers() : [])) add(s.base || s.url || s.addr || s); } catch (e) { }
    return out;
  };
  AC.available = () => AC.servers().length > 0;

  const post = async (server, what, bodyObj, ms = 12000) => {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), ms);
    try {
      const r = await fetch(server.replace(/\/+$/, '') + '/studio/auth/' + what, {
        method: 'POST', signal: ctl.signal, cache: 'no-store',
        headers: { 'content-type': 'application/json' }, body: JSON.stringify(bodyObj || {}),
      });
      let j = {};
      try { j = await r.json(); } catch (e) { }
      return { code: r.status, j };
    } finally { clearTimeout(t); }
  };

  /** Read a pass without trusting it yet: {payload, data, sig} or null. */
  AC.parse = function (pass) {
    const m = String(pass || '').replace(/\s+/g, '').match(/^GPA1\.([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)$/);
    if (!m) return null;
    try { const data = b64(m[1]); return { payload: JSON.parse(new TextDecoder().decode(data)), data, sig: b64(m[2]) }; } catch (e) { return null; }
  };

  /** Check the pass on this computer alone: the server's signature, this computer, and the date.
   *  This is what lets Guava PDF start with no connection at all. */
  AC.check = async function (saved) {
    saved = saved || GP.settings.get('account', null);
    if (!saved || !saved.pass || !saved.pub) return { ok: false, reason: 'none' };
    const p = AC.parse(saved.pass);
    if (!p) return { ok: false, reason: 'unreadable' };
    let good = false;
    try {
      const key = await crypto.subtle.importKey('jwk', Object.assign({ ext: true }, saved.pub), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
      good = await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, p.sig, p.data);
    } catch (e) { good = false; }
    if (!good) return { ok: false, reason: 'signature', error: tr('This sign-in could not be checked. Please sign in again.') };
    const info = p.payload;
    if (info.device !== await AC.device()) return { ok: false, reason: 'device', error: tr('This sign-in belongs to another computer. Please sign in here with your email and password.') };
    // the latest date this computer has seen, so putting the clock back does not extend a pass
    const seen = GP.settings.get('account_seen', '');
    const nowIso = new Date().toISOString();
    const at = (!seen || nowIso > seen) ? nowIso : seen;
    GP.settings.set('account_seen', at);
    if (info.expires && at > info.expires) {
      const d = info.days || 7;
      return { ok: false, reason: 'stale', error: tr('Guava PDF has not been able to reach your server for {n} days, so it needs you to sign in again.').replace('{n}', d) };
    }
    return { ok: true, info };
  };

  /** Sign in. Returns {ok, info} or {ok:false, error, inUse, device, lastSeen}. */
  AC.signIn = async function (email, password, server) {
    const list = server ? [server.replace(/\/+$/, '')] : AC.servers();
    if (!list.length) return { ok: false, error: tr('Guava PDF does not know of a server to sign in to yet. Ask whoever looks after it at your firm, or sign in with a license key instead.') };
    const device = await AC.device(), deviceName = await AC.deviceName();
    const trouble = [];
    for (const s of list) {
      let pub = null;
      try {
        const r = await fetch(s + '/studio/auth/key', { cache: 'no-store' });
        if (!r.ok) throw new Error('answered ' + r.status);
        pub = (await r.json()).publicKey;
        if (!pub) throw new Error('no key');
      } catch (e) { trouble.push(s + ': ' + (e.message || e)); continue; }
      let res;
      try { res = await post(s, 'signin', { email: String(email || '').trim(), password: String(password || ''), device, deviceName }); }
      catch (e) { trouble.push(s + ': ' + (e.name === 'AbortError' ? tr('no answer') : (e.message || e))); continue; }
      const j = res.j || {};
      if (res.code === 409 && j.inUse) {
        return {
          ok: false, inUse: true, device: j.device, lastSeen: j.lastSeen,
          error: j.help || tr('Your license is already signed in on another computer.'),
        };
      }
      if (!j.ok) return { ok: false, error: j.error === 'in_use' ? (j.help || tr('Your license is signed in on another computer.')) : (j.error || tr('That did not work.')) };
      const p = AC.parse(j.pass);
      if (!p) return { ok: false, error: tr('The server sent something Guava PDF could not read.') };
      GP.settings.set('account', {
        server: s, email: p.payload.email, pass: j.pass, sid: p.payload.sid, pub,
        name: p.payload.name || '', org: p.payload.org || '', role: p.payload.role || 'edit',
        admin: !!p.payload.admin, at: new Date().toISOString(),
      });
      GP.settings.remove('account_seen');
      const chk = await AC.check();
      if (!chk.ok) return { ok: false, error: chk.error || tr('That did not work.') };
      AC.current = chk.info;
      return { ok: true, info: chk.info };
    }
    return { ok: false, error: tr('Guava PDF could not reach your server. {why}').replace('{why}', trouble.join('; ')) };
  };

  /** Check in: keeps the seat alive and pushes the offline window along. Quiet about being offline;
   *  loud only when the sign-in has actually been ended. */
  AC.ping = async function () {
    const saved = GP.settings.get('account', null);
    if (!saved || !saved.pass) return { ok: false, reason: 'none' };
    let res;
    try { res = await post(saved.server, 'ping', { email: saved.email, sid: saved.sid, device: await AC.device() }, 9000); }
    catch (e) { return { ok: false, offline: true }; }
    const j = res.j || {};
    if (j.ok && j.pass) {
      const p = AC.parse(j.pass);
      if (p) {
        GP.settings.set('account', Object.assign({}, saved, { pass: j.pass, role: j.role || saved.role, admin: !!j.admin }));
        GP.settings.remove('account_seen');
        AC.current = p.payload;
      }
      return { ok: true };
    }
    if (res.code === 401) return { ok: false, ended: true, error: j.help || tr('This sign-in has ended.') };
    return { ok: false, offline: true };
  };

  AC.signOut = async function (quiet) {
    const saved = GP.settings.get('account', null);
    if (saved) { try { await post(saved.server, 'signout', { email: saved.email, sid: saved.sid }, 6000); } catch (e) { } }
    GP.settings.remove('account');
    GP.settings.remove('account_seen');
    if (!quiet) location.reload();
  };

  AC.signedIn = () => !!(GP.settings.get('account', null) || {}).pass;
  AC.current = null;
  /** Everything known about who is signed in: what was kept on this computer (the server, the
   *  email) together with what the pass itself says (the role, when it runs out). */
  AC.info = function () {
    const kept = GP.settings.get('account', null);
    if (!kept && !AC.current) return null;
    return Object.assign({}, kept || {}, AC.current || {});
  };

  /** Keep checking in while the app is open. One ended sign-in and the app stops where it is. */
  AC.watch = function (app) {
    if (AC._watching) return;
    AC._watching = true;
    const tick = async () => {
      if (!AC.signedIn()) return;
      const r = await AC.ping();
      if (r.ended) {
        AC._watching = false;
        GP.settings.remove('account');
        await GP.dialogs.modal(tr('Signed out'), `<p class="msg">${GP.esc(r.error)}</p><p class="msg">${GP.esc(tr('Anything you have open is still on this computer. Guava PDF will ask you to sign in again.'))}</p>`, [{ label: tr('Sign in again'), value: 'ok', primary: true }]);
        location.reload();
      }
    };
    setTimeout(tick, 20000);
    setInterval(tick, PING_MS);
  };

  /** Help > Account: who is signed in, on which computer, and signing out. */
  AC.showInfo = async function () {
    const i = AC.info() || {};
    const dev = await AC.deviceName();
    const days = i.expires ? Math.max(0, Math.round((new Date(i.expires) - new Date()) / 864e5)) : null;
    const r = await GP.dialogs.modal(tr('Your account'), `<div class="form">
      <label>${tr('Signed in as')}</label><div><b>${GP.esc(i.name || '')}</b></div>
      <label>${tr('Email')}</label><div>${GP.esc(i.email || '')}</div>
      <label>${tr('Organization')}</label><div>${GP.esc(i.org || '')}</div>
      <label>${tr('This computer')}</label><div>${GP.esc(dev)}</div>
      <label>${tr('Server')}</label><div>${GP.esc(i.server || '')}</div>
      ${days != null ? `<label>${tr('Works offline until')}</label><div>${GP.esc(String(i.expires || '').slice(0, 10))} (${days} ${tr('days')})</div>` : ''}
      </div><p class="msg">${GP.esc(tr('Your license works on one computer at a time. To move it to another computer, sign out here, or ask whoever looks after Guava PDF at your firm to free it.'))}</p>`,
      [{ label: tr('Sign out'), value: 'out' }, { label: tr('Close'), value: null, primary: true }]);
    if (r === 'out' && await GP.dialogs.confirm(tr('Sign out of Guava PDF on this computer? Your license is then free to use on another one.'), tr('Your account'), tr('Sign out'))) AC.signOut();
  };
})();
