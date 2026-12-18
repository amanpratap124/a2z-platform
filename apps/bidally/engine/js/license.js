/* Guava PDF licensing: only people A2Z Millwork authorises can use the app.
 *
 * A license key is   GPL1.<payload>.<signature>   (base64url), where the payload is
 *   {v, id, name, email, org, device, issued, expires}
 * signed by A2Z with ECDSA P-256 / SHA-256 (License Admin tool). The app checks the
 * signature with the public key in license_config.js, that the email the user signs in with
 * is the one in the key, that the key is for this computer (device "*" = any computer), that
 * it hasn't expired, and (when a revocation list is configured) that it hasn't been revoked.
 * Nothing works until a valid key is entered; the key is checked again at every start. */
(function () {
  'use strict';
  const GP = window.GP, tr = GP.tr;
  const L = GP.license = {};
  const CFG = () => window.GP_LICENSE_CONFIG || {};

  // ---- encoding ----
  const b64urlToBytes = s => { s = s.replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '='; const b = atob(s); const o = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) o[i] = b.charCodeAt(i); return o; };
  const today = () => new Date().toISOString().slice(0, 10);

  /** Parse a key: {payload, data, sig} or null. */
  L.parse = function (key) {
    const k = String(key || '').replace(/\s+/g, '');
    const m = k.match(/^GPL1\.([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)$/);
    if (!m) return null;
    try {
      const data = b64urlToBytes(m[1]);
      return { payload: JSON.parse(new TextDecoder().decode(data)), data, sig: b64urlToBytes(m[2]) };
    } catch (e) { return null; }
  };

  let pubKey = null;
  async function publicKey() {
    if (!pubKey) pubKey = await crypto.subtle.importKey('jwk', Object.assign({ ext: true }, CFG().publicKey), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
    return pubKey;
  }

  /** This computer's ID: from the desktop shell (Windows machine GUID, hashed), else a
   *  random ID kept by this browser. */
  L.deviceId = async function () {
    if (GP.host && GP.host.deviceId) { try { const id = await GP.host.deviceId(); if (id) return id; } catch (e) { } }
    let id = GP.settings.get('device_id', null);
    if (!id) {
      const r = crypto.getRandomValues(new Uint8Array(8));
      id = Array.from(r, b => b.toString(16).padStart(2, '0')).join('').toUpperCase().match(/.{4}/g).join('-');
      GP.settings.set('device_id', id);
    }
    return id;
  };

  /** The latest date this computer has seen (so turning the clock back doesn't extend a key). */
  function effectiveDate() {
    const seen = GP.settings.get('license_seen', '');
    const t = today();
    if (!seen || t > seen) { GP.settings.set('license_seen', t); return t; }
    return seen;
  }

  async function revokedIds() {
    const url = CFG().revocationUrl;
    if (!url) return [];
    try {
      const ctl = new AbortController(); setTimeout(() => ctl.abort(), 6000);
      const r = await fetch(url + (url.includes('?') ? '&' : '?') + 't=' + Date.now(), { signal: ctl.signal, cache: 'no-store' });
      if (r.ok) { const j = await r.json(); const ids = Array.isArray(j.revoked) ? j.revoked : []; GP.settings.set('license_revoked', ids); return ids; }
    } catch (e) { /* offline: use the last list seen */ }
    return GP.settings.get('license_revoked', []);
  }

  /** Check a key for an email: {ok, info} or {ok:false, error}. */
  L.verify = async function (key, email) {
    const p = L.parse(key);
    if (!p) return { ok: false, error: tr("That isn't a Guava PDF license key. Check it was copied completely.") };
    let good = false;
    try { good = await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, await publicKey(), p.sig, p.data); } catch (e) { good = false; }
    if (!good) return { ok: false, error: tr('This license key is not valid (it was not issued by A2Z Millwork, or it was changed).') };
    const info = p.payload;
    if (info.v !== 1) return { ok: false, error: tr('This license key is for a different version of Guava PDF.') };
    if (String(email || '').trim().toLowerCase() !== String(info.email || '').toLowerCase())
      return { ok: false, error: tr('This license key belongs to a different email address.') };
    const dev = await L.deviceId();
    if (info.device && info.device !== '*' && info.device.toUpperCase() !== dev.toUpperCase())
      return { ok: false, error: tr('This license key is for another computer. Send your Device ID ({id}) to get a key for this one.').replace('{id}', dev) };
    if (info.expires && effectiveDate() > info.expires)
      return { ok: false, error: tr('This license expired on {date}. Ask for a renewed key.').replace('{date}', info.expires) };
    if ((await revokedIds()).includes(info.id))
      return { ok: false, error: tr('This license has been withdrawn. Contact A2Z Millwork.') };
    return { ok: true, info };
  };

  L.current = null;
  /** The signed key itself: Studio servers take it as proof of who this is, so people sign in to a
   *  server with the licence they already have rather than another password. */
  L.key = () => { const saved = GP.settings.get('license', null); return (saved && saved.key) || ''; };
  L.signOut = function () { GP.settings.remove('license'); location.reload(); };

  /** A pass from the firm's own server, in the shape the rest of the app reads a license in. */
  L.fromPass = info => ({
    v: 1, id: 'ACCT-' + String(info.email || '').toLowerCase(), name: info.name || '', email: info.email || '',
    org: info.org || '', device: info.device || '', issued: info.issued || '', expires: '',
    account: true, role: info.role || 'edit', admin: !!info.admin, offlineUntil: info.expires || '',
  });

  /** Resolve once this copy is authorised, showing the sign-in screen until then.
   *  Two ways in: an account on the firm's own server (an email and a password), or a license key
   *  A2Z issued. An account is tried first, because it is how nearly everybody signs in. */
  L.ensure = async function (root) {
    let acctMsg = '';
    if (GP.account) {
      const a = await GP.account.check();
      if (a.ok) { GP.account.current = a.info; L.current = L.fromPass(a.info); return L.current; }
      if (a.reason !== 'none') acctMsg = a.error || '';
    }
    const saved = GP.settings.get('license', null);
    let msg = acctMsg;
    if (saved && saved.key) {
      const r = await L.verify(saved.key, saved.email);
      if (r.ok) { L.current = r.info; return r.info; }
      msg = msg || r.error;
    }
    return new Promise(resolve => gate(root, msg, saved, info => { L.current = info; resolve(info); }));
  };

  async function gate(root, msg, saved, done) {
    const dev = await L.deviceId();
    const el = document.createElement('div');
    el.className = 'license-gate';
    // An account on the firm's own server is how nearly everybody signs in, so that is the tab
    // that opens - unless this copy knows of no server, in which case a key is the only way in.
    const canAccount = !!(GP.account && GP.account.available());
    const mail = (GP.settings.get('account', null) || {}).email || (saved && saved.email) || '';
    el.innerHTML = `<span class="corner tl"></span><span class="corner br"></span>
      <form class="lg-box" autocomplete="on">
        <div class="logo-row">${GP.logoMark(52)}<div>${GP.wordmark()}<div class="by">by A2Z Millwork</div></div></div>
        <h1>${tr('Sign in')}</h1>
        ${canAccount ? `<div class="lg-tabs" role="tablist">
          <button type="button" class="lg-tab on" data-w="account">${tr('Email and password')}</button>
          <button type="button" class="lg-tab" data-w="key">${tr('License key')}</button></div>` : ''}
        <div class="lg-pane" data-w="account" ${canAccount ? '' : 'hidden'}>
          <p class="lead">${tr('Sign in with the email and password your firm gave you.')}</p>
          <label>${tr('Email')}<input name="amail" type="email" autocomplete="username" value="${GP.esc(mail)}"></label>
          <label>${tr('Password')}<input name="pw" type="password" autocomplete="current-password"></label>
        </div>
        <div class="lg-pane" data-w="key" ${canAccount ? 'hidden' : ''}>
          <p class="lead">${tr('Guava PDF is for people authorised by A2Z Millwork. Sign in with your email and the license key you were given.')}</p>
          <label>${tr('Email')}<input name="email" type="email" autocomplete="username" value="${GP.esc((saved && saved.email) || '')}"></label>
          <label>${tr('License key')}<textarea name="key" rows="3" spellcheck="false" placeholder="GPL1....">${GP.esc((saved && saved.key) || '')}</textarea></label>
          <div class="lg-row"><button type="button" class="lg-file">${tr('Use a license file...')}</button></div>
        </div>
        <div class="lg-error" role="alert">${GP.esc(msg)}</div>
        <button type="submit" class="primary lg-go">${tr('Sign in')}</button>
        <div class="lg-device">${tr('Device ID')}: <b>${GP.esc(dev)}</b> <button type="button" class="lg-copy">${tr('Copy')}</button>
          <div class="hint lg-hint-account" ${canAccount ? '' : 'hidden'}>${tr('Your license works on one computer at a time. If it is signed in somewhere else, ask {who} to free it.').replace('{who}', GP.esc(CFG().adminContact || 'whoever looks after Guava PDF at your firm'))}</div>
          <div class="hint lg-hint-key" ${canAccount ? 'hidden' : ''}>${tr('No key yet? Ask {who} and send them your email and this Device ID.').replace('{who}', GP.esc(CFG().adminContact || 'A2Z Millwork'))}</div></div>
      </form>`;
    root.innerHTML = '';
    root.appendChild(el);
    const form = el.querySelector('form'), err = el.querySelector('.lg-error');
    let way = canAccount ? 'account' : 'key';
    // `keep` is for the first call: whatever brought the person back to this screen - a licence that
    // expired, a sign-in that was ended elsewhere - is the one thing they need to read, so laying
    // out the tabs must not wipe it. Choosing a tab by hand does clear it.
    const show = (w, keep) => {
      way = w;
      for (const t of el.querySelectorAll('.lg-tab')) t.classList.toggle('on', t.dataset.w === w);
      for (const q of el.querySelectorAll('.lg-pane')) q.hidden = q.dataset.w !== w;
      el.querySelector('.lg-hint-account').hidden = w !== 'account';
      el.querySelector('.lg-hint-key').hidden = w !== 'key';
      if (!keep) err.textContent = '';
      setTimeout(() => { const f = w === 'account' ? (form.amail.value ? form.pw : form.amail) : (form.email.value ? form.key : form.email); f.focus(); }, 20);
    };
    for (const t of el.querySelectorAll('.lg-tab')) t.onclick = () => show(t.dataset.w);
    el.querySelector('.lg-copy').onclick = async () => { try { await navigator.clipboard.writeText(dev); err.textContent = tr('Device ID copied.'); } catch (e) { err.textContent = dev; } };
    el.querySelector('.lg-file').onclick = async () => {
      const fl = await GP.pickFiles('.guavalic,.txt,.json');
      if (!fl.length) return;
      const text = new TextDecoder().decode(await GP.readFile(fl[0]));
      let key = text.trim(), email = '';
      try { const j = JSON.parse(text); key = j.key || key; email = j.email || ''; } catch (e) { }
      form.key.value = key; if (email && !form.email.value) form.email.value = email;
    };
    const go = el.querySelector('.lg-go');
    form.onsubmit = async e => {
      e.preventDefault();
      go.disabled = true;
      try {
        if (way === 'account') {
          if (!form.amail.value.trim() || !form.pw.value) { err.textContent = tr('An email address and a password are needed.'); return; }
          err.textContent = tr('Signing in...');
          const a = await GP.account.signIn(form.amail.value, form.pw.value);
          form.pw.value = '';                        // the password is never kept, not even in the box
          if (!a.ok) {
            err.textContent = a.error;
            // signed in elsewhere: say where and when, so the person knows which machine to go to
            if (a.inUse && a.lastSeen) err.textContent += ' ' + tr('Last used {when}.').replace('{when}', new Date(a.lastSeen).toLocaleString());
            return;
          }
          GP.account.current = a.info;
          done(L.fromPass(a.info));
          return;
        }
        err.textContent = tr('Checking...');
        const r = await L.verify(form.key.value, form.email.value);
        if (!r.ok) { err.textContent = r.error; return; }
        GP.settings.set('license', { key: form.key.value.replace(/\s+/g, ''), email: form.email.value.trim(), activated: new Date().toISOString() });
        done(r.info);
      } finally { go.disabled = false; }
    };
    // a key that was already there and did not pass is a reason to start on that tab, so the person
    // sees the key the message is about
    if (canAccount && msg && saved && saved.key && !GP.settings.get('account', null)) way = 'key';
    show(way, true);
  }

  /** Help > License: who it's licensed to, until when; sign out. */
  L.showInfo = async function () {
    const i = L.current || {};
    const days = i.expires ? Math.round((new Date(i.expires) - new Date(today())) / 864e5) : null;
    const r = await GP.dialogs.modal(tr('License'), `<div class="form">
      <label>${tr('Licensed to')}</label><div><b>${GP.esc(i.name || '')}</b></div>
      <label>${tr('Email')}</label><div>${GP.esc(i.email || '')}</div>
      <label>${tr('Organization')}</label><div>${GP.esc(i.org || '')}</div>
      <label>${tr('Valid until')}</label><div>${i.expires ? GP.esc(i.expires) + ` (${days} ${tr('days')})` : tr('No expiry')}</div>
      <label>${tr('This computer')}</label><div>${i.device && i.device !== '*' ? GP.esc(i.device) : tr('Any computer')}</div>
      <label>${tr('License ID')}</label><div><code>${GP.esc(i.id || '')}</code></div></div>`,
      [{ label: tr('Sign out'), value: 'out' }, { label: tr('Close'), value: null, primary: true }]);
    if (r === 'out' && await GP.dialogs.confirm(tr('Sign out of Guava PDF on this computer? You will need your license key to sign in again.'))) L.signOut();
  };
  /** A reminder when the license runs out soon. */
  L.remind = function () {
    const i = L.current;
    if (!i || !i.expires) return;
    const days = Math.round((new Date(i.expires) - new Date(today())) / 864e5);
    if (days <= 14) GP.dialogs.toast(tr('Your Guava PDF license expires in {n} days. Ask A2Z Millwork to renew it.').replace('{n}', days), 7000);
  };
})();
