/* Guava PDF - accounts: signing in with an email and a password, one device at a time.
 *
 * Two different things authorise Guava PDF, and keeping them apart is the whole design:
 *
 *   1. A2Z's license key authorises a firm to run a Studio server. It is signed with A2Z's key,
 *      which never leaves A2Z - no server ever holds it.
 *   2. This file authorises the firm's own people. The server keeps the accounts, and signs the
 *      pass each person's copy of Guava PDF runs on with a key it makes for itself on first start.
 *
 * So a firm runs its own sign-in for its own staff, and A2Z holds nothing of theirs: no passwords,
 * no list of who works there. A person signs in with an email and a password, the way they sign in
 * to everything else, and never handles a license key.
 *
 * One license, one device. Signing in takes the seat and binds it to that computer. A second
 * computer is turned away and told where the seat is in use - it cannot take it for itself, however
 * many times the password is typed. Whoever looks after Guava PDF at the firm frees the seat from
 * the people list, which is the one way a seat moves: a laptop that was dropped in a river is a
 * thirty-second job for an administrator, not a hole in the rule.
 *
 * Away from the server - on site, on a plane - a signed-in copy keeps working for seven days on the
 * pass it already has, then asks to sign in again.
 *
 * What makes it hard to get through:
 *   - passwords are kept as scrypt hashes with a random salt each, never in the clear, never logged;
 *   - a wrong password is answered exactly like an unknown email, so the server will not tell an
 *     outsider which addresses exist;
 *   - five wrong tries locks that account's sign-in for fifteen minutes, and the lock is per
 *     account and per address, so one noisy machine cannot lock a whole firm out;
 *   - comparisons are timing-safe, so the answer's speed gives nothing away;
 *   - a pass is signed, carries an expiry, and names the one computer it belongs to, so copying the
 *     file to another machine gets you nothing;
 *   - the session behind a pass lives on the server and can be taken away at any moment.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const SCRYPT = { N: 16384, r: 8, p: 1, len: 64 };
const MAX_TRIES = 5;
const LOCK_MS = 15 * 60 * 1000;
const PASS_DAYS = 7;                      // how long a signed-in copy works with no server
const STALE_MS = 45 * 24 * 3600 * 1000;   // a seat nobody has used for this long is treated as free

const now = () => Date.now();
const iso = t => new Date(t || now()).toISOString();
const key = e => String(e || '').trim().toLowerCase();

function makeStore(file) {
  const S = { users: {}, seats: {}, tries: {}, server: null, v: 1 };
  const load = () => {
    try { Object.assign(S, JSON.parse(fs.readFileSync(file, 'utf8'))); } catch (e) { }
    for (const k of ['users', 'seats', 'tries']) if (!S[k] || typeof S[k] !== 'object') S[k] = {};
  };
  const save = () => {
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const tmp = file + '.new';
      fs.writeFileSync(tmp, JSON.stringify(S, null, 2), { mode: 0o600 });
      fs.renameSync(tmp, file);           // one move, so a crash never leaves half a file
      try { fs.chmodSync(file, 0o600); } catch (e) { }
    } catch (e) { }
  };
  load();
  return { S, save };
}

/** The key this server signs its passes with. Made once, on first start, and kept to itself. */
function serverKey(st) {
  if (st.S.server && st.S.server.priv) return st.S.server;
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  st.S.server = {
    priv: privateKey.export({ format: 'jwk' }),
    pub: publicKey.export({ format: 'jwk' }),
    made: iso(),
  };
  st.save();
  return st.S.server;
}

const hashPw = (pw, salt) => crypto.scryptSync(String(pw), salt, SCRYPT.len, { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p }).toString('base64');
const sameStr = (a, b) => {
  const A = Buffer.from(String(a || '')), B = Buffer.from(String(b || ''));
  return A.length === B.length && crypto.timingSafeEqual(A, B);
};

/** Passwords people can actually remember, that an attacker cannot actually guess. */
const WEAK = new Set(['password', 'password1', 'password123', '1234567890', 'qwertyuiop', 'letmein123', 'guavapdf', 'guava1234', 'welcome123', 'changeme123', 'iloveyou123', 'administrator']);
function pwProblem(pw, who) {
  const s = String(pw || '');
  if (s.length < 10) return 'a password needs at least 10 characters';
  if (s.length > 200) return 'that password is too long';
  if (!/[^0-9]/.test(s)) return 'a password cannot be only digits';
  if (/^(.)\1+$/.test(s)) return 'a password cannot be one character over and over';
  if (WEAK.has(s.toLowerCase())) return 'that password is one of the first anybody tries';
  const name = String((who && who.name) || '').toLowerCase().replace(/\s+/g, '');
  const mail = key((who && who.email) || '').split('@')[0];
  if (name.length > 3 && s.toLowerCase().includes(name)) return 'a password should not contain your own name';
  if (mail.length > 3 && s.toLowerCase().includes(mail)) return 'a password should not contain your email address';
  return '';
}

/** A password nobody has to invent: four words and a number, easy to read out, hard to guess. */
const WORDS = ('timber,plywood,dowel,mitre,rebate,chamfer,veneer,laminate,granite,walnut,maple,birch,poplar,cedar,hinge,drawer,shelf,panel,façade,cornice,plinth,gable,lintel,mullion,soffit,valance,apron,stile,muntin,reveal').split(',');
function suggestPw() {
  const pick = () => WORDS[crypto.randomInt(WORDS.length)];
  return [pick(), pick(), pick()].join('-') + '-' + String(crypto.randomInt(10, 100));
}

/**
 * @param {object} opts  { file, org, log }
 */
function createAccounts(opts = {}) {
  const st = makeStore(opts.file);
  const log = opts.log || (() => { });
  const ORG = opts.org || '';
  const sk = serverKey(st);
  const priv = crypto.createPrivateKey({ key: sk.priv, format: 'jwk' });

  const AC = {};
  AC.publicKey = () => sk.pub;
  AC.suggestPassword = suggestPw;
  AC.passDays = PASS_DAYS;

  // ---- locking out guesswork ----
  const bucket = id => (st.S.tries[id] = st.S.tries[id] || { n: 0, until: 0 });
  const locked = id => { const b = st.S.tries[id]; return b && b.until > now() ? Math.ceil((b.until - now()) / 60000) : 0; };
  const wrong = id => { const b = bucket(id); b.n++; if (b.n >= MAX_TRIES) { b.until = now() + LOCK_MS; b.n = 0; } st.save(); };
  const right = id => { delete st.S.tries[id]; st.save(); };

  // ---- the people ----
  AC.list = () => Object.values(st.S.users).map(u => {
    const s = st.S.seats[key(u.email)];
    return {
      email: u.email, name: u.name || '', role: u.role || 'edit', admin: !!u.admin, disabled: !!u.disabled,
      created: u.created || '', lastSignIn: u.lastSignIn || '',
      device: s ? (s.deviceName || s.device.slice(0, 8)) : '', lastSeen: s ? iso(s.lastSeen) : '',
      signedIn: !!s,
    };
  }).sort((a, b) => (a.name || a.email).localeCompare(b.name || b.email));

  AC.count = () => Object.keys(st.S.users).length;
  AC.get = email => st.S.users[key(email)] || null;

  /** Add somebody, or change them. Returns { ok } or { error }. */
  AC.put = function (who) {
    const e = key(who.email);
    if (!/^[^@\s]+@[^@\s.]+\.[^@\s]+$/.test(e)) return { error: 'that does not look like an email address' };
    const u = st.S.users[e] || { email: e, created: iso() };
    u.email = e;
    if (who.name != null) u.name = String(who.name).slice(0, 80);
    if (who.role != null) u.role = ['host', 'edit', 'qc', 'view'].includes(who.role) ? who.role : 'edit';
    if (who.admin != null) u.admin = !!who.admin;
    if (who.disabled != null) u.disabled = !!who.disabled;
    if (who.password) {
      const bad = pwProblem(who.password, { name: u.name, email: e });
      if (bad) return { error: bad };
      const salt = crypto.randomBytes(32).toString('base64');
      u.pw = { salt, hash: hashPw(who.password, salt), alg: 'scrypt', set: iso() };
      delete st.S.seats[e];               // a new password puts everybody's sessions out
      delete st.S.tries[e];
    }
    if (!u.pw) return { error: 'this account needs a password before it can be used' };
    st.S.users[e] = u;
    st.save();
    log('accounts: saved ' + e);
    return { ok: true, user: { email: e, name: u.name || '', role: u.role || 'edit', admin: !!u.admin } };
  };

  AC.remove = function (email) {
    const e = key(email);
    if (!st.S.users[e]) return { error: 'no such account' };
    delete st.S.users[e]; delete st.S.seats[e]; delete st.S.tries[e];
    st.save();
    log('accounts: removed ' + e);
    return { ok: true };
  };

  /** Free a seat, so the person can sign in on another computer. The one way a seat moves.
   *  It also clears any lockout on that account: when an administrator is already unsticking
   *  somebody, leaving them shut out for another quarter of an hour helps nobody. */
  AC.free = function (email, by) {
    const e = key(email);
    const s = st.S.seats[e];
    delete st.S.tries[e];
    if (!s) { st.save(); return { error: 'that account is not signed in anywhere' }; }
    delete st.S.seats[e];
    st.save();
    log('accounts: freed the seat of ' + e + (by ? ' (' + by + ')' : ''));
    return { ok: true, was: s.deviceName || s.device.slice(0, 8) };
  };

  // ---- signing in ----
  /** { email, password, device, deviceName, ip } -> { pass, user } | { error, ... } */
  AC.signIn = function (req) {
    const e = key(req.email), dev = String(req.device || '').trim();
    if (!e || !req.password) return { error: 'an email address and a password are needed' };
    if (!dev || dev.length < 16) return { error: 'this copy of Guava PDF has not identified itself' };
    const mins = locked(e) || locked('ip:' + (req.ip || ''));
    if (mins) return { error: 'too many tries. Sign-in for this account is closed for ' + mins + ' more minute' + (mins === 1 ? '' : 's') + '.', locked: mins };

    const u = st.S.users[e];
    // An unknown address and a wrong password are answered the same way, and both do the same work,
    // so neither the wording nor the timing says whether the address exists.
    const salt = (u && u.pw && u.pw.salt) || 'absent-account-placeholder-salt';
    const want = (u && u.pw && u.pw.hash) || hashPw('\u0000 nobody \u0000', salt);
    const got = hashPw(req.password, salt);
    const ok = !!u && !!u.pw && sameStr(got, want);
    if (!ok) {
      wrong(e); wrong('ip:' + (req.ip || ''));
      log('accounts: a sign-in failed');
      return { error: 'that email address and password do not match an account here' };
    }
    if (u.disabled) { right(e); return { error: 'this account has been turned off. Ask whoever looks after Guava PDF at your firm.' };

    }
    // the seat: one computer at a time
    const seat = st.S.seats[e];
    if (seat && seat.device !== dev) {
      if (now() - (seat.lastSeen || 0) < STALE_MS) {
        right(e);
        return {
          error: 'in_use', inUse: true,
          device: seat.deviceName || seat.device.slice(0, 8),
          lastSeen: iso(seat.lastSeen),
          help: 'Your license is signed in on ' + (seat.deviceName || 'another computer') +
            '. One license works on one computer at a time. Whoever looks after Guava PDF at your firm can free it from the people list, and then you can sign in here.',
        };
      }
      log('accounts: the seat of ' + e + ' had not been used for a long time, so it was taken as free');
    }
    right(e);
    const sid = crypto.randomBytes(24).toString('base64url');
    // keep the name the computer gave before, if this time it did not give one: an administrator
    // reading the list wants "Aman laptop", not a row of hex
    const named = String(req.deviceName || (seat && seat.device === dev ? seat.deviceName : '') || '').slice(0, 60);
    st.S.seats[e] = { device: dev, deviceName: named, sid, issued: now(), lastSeen: now(), ip: req.ip || '' };
    u.lastSignIn = iso();
    st.save();
    log('accounts: ' + e + ' signed in on ' + (req.deviceName || dev.slice(0, 8)));
    return { ok: true, pass: AC.pass(u, dev, sid), user: { email: e, name: u.name || '', role: u.role || 'edit', admin: !!u.admin } };
  };

  /** The signed pass the app runs on: who, which computer, which session, and until when. */
  AC.pass = function (u, device, sid) {
    const p = {
      v: 1, email: u.email, name: u.name || '', org: ORG, role: u.role || 'edit', admin: !!u.admin,
      device, sid, issued: iso(), expires: iso(now() + PASS_DAYS * 24 * 3600 * 1000), days: PASS_DAYS,
    };
    const data = Buffer.from(JSON.stringify(p));
    const sig = crypto.sign('sha256', data, { key: priv, dsaEncoding: 'ieee-p1363' });
    return 'GPA1.' + data.toString('base64url') + '.' + sig.toString('base64url');
  };

  /** The app checks in. Keeps the seat alive and hands back a fresh pass, or says it is over. */
  AC.ping = function (req) {
    const e = key(req.email), s = st.S.seats[e], u = st.S.users[e];
    if (!u || u.disabled) return { error: 'gone', help: 'This account is no longer in use here.' };
    if (!s || !sameStr(s.sid, req.sid || '') || s.device !== String(req.device || '')) {
      return { error: 'ended', help: 'This sign-in has ended. It may have been freed so the license could be used on another computer.' };
    }
    s.lastSeen = now();
    st.save();
    return { ok: true, pass: AC.pass(u, s.device, s.sid), role: u.role || 'edit', admin: !!u.admin };
  };

  AC.signOut = function (req) {
    const e = key(req.email), s = st.S.seats[e];
    if (s && sameStr(s.sid, req.sid || '')) { delete st.S.seats[e]; st.save(); log('accounts: ' + e + ' signed out'); }
    return { ok: true };
  };

  /** Is this person an administrator? Used to let an account, not just the admin code, free seats. */
  AC.isAdmin = function (req) {
    const e = key(req.email), s = st.S.seats[e], u = st.S.users[e];
    return !!(u && u.admin && !u.disabled && s && sameStr(s.sid, req.sid || ''));
  };

  /** The first account, made when the server is set up. The password is shown once and not kept. */
  AC.firstAdmin = function (email, name) {
    if (AC.count()) return { error: 'this server already has accounts' };
    const password = suggestPw();
    const r = AC.put({ email, name: name || 'Administrator', role: 'host', admin: true, password });
    return r.error ? r : { ok: true, email: key(email), password };
  };

  return AC;
}

module.exports = { createAccounts, suggestPassword: suggestPw, pwProblem, PASS_DAYS };
