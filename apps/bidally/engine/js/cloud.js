/* Cloud storage: Dropbox, Box, Google Drive and OneDrive / SharePoint.
 *
 * Each person connects their own accounts (File > Cloud accounts) - Guava signs in to the service
 * with OAuth in the web browser, and keeps a renewable key on this computer (encrypted by the
 * operating system in the desktop app); the password never passes through Guava. Then:
 *   File > Open from cloud      browse folders (and "Shared with me"), search, open a PDF;
 *   Save (Ctrl+S)               a PDF opened from the cloud is saved back to the same file there;
 *   File > Save to cloud        put the drawing in a folder of any connected account;
 *   File > Open from link       paste a share link - Dropbox, Google Drive, OneDrive, SharePoint, Box -
 *                               or any web address of a PDF. With the matching account connected,
 *                               links that need signing in open too.
 *
 * Signing in needs the company's app registration with each service (a client ID, made once by an
 * administrator - see the README). Set them in Cloud accounts > App setup, or ship them in
 * js/cloud_config.js. */
(function () {
  'use strict';
  const GP = window.GP, tr = GP.tr;
  const D = () => GP.dialogs;
  const C = GP.cloud = {};
  const REDIRECT_PORT = 53682;

  // ---------------------------------------------------------------- the services
  const P = C.PROVIDERS = {
    dropbox: {
      name: 'Dropbox', root: '', pkce: true,
      auth: 'https://www.dropbox.com/oauth2/authorize', token: 'https://api.dropboxapi.com/oauth2/token',
      authExtra: { token_access_type: 'offline' },
      scope: 'account_info.read files.metadata.read files.content.read files.content.write sharing.read',
    },
    gdrive: {
      name: 'Google Drive', root: 'root', pkce: true,
      auth: 'https://accounts.google.com/o/oauth2/v2/auth', token: 'https://oauth2.googleapis.com/token',
      authExtra: { access_type: 'offline', prompt: 'consent' },
      scope: 'https://www.googleapis.com/auth/drive openid email profile',
    },
    onedrive: {
      name: 'OneDrive / SharePoint', root: 'root', pkce: true,
      auth: 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize', token: 'https://login.microsoftonline.com/common/oauth2/v2.0/token',
      authExtra: {},
      scope: 'offline_access User.Read Files.ReadWrite.All Sites.Read.All',
    },
    box: {
      name: 'Box', root: '0', pkce: false,
      auth: 'https://account.box.com/api/oauth2/authorize', token: 'https://api.box.com/oauth2/token',
      authExtra: {}, scope: '',
    },
  };
  C.ORDER = ['dropbox', 'gdrive', 'onedrive', 'box'];

  /** The app registration for a service: { id, secret } (settings first, then js/cloud_config.js). */
  C.app = function (prov) {
    const set = (GP.settings.get('cloud_apps', {}) || {})[prov] || {};
    const firm = (GP.settings.get('cloud_apps_firm', {}) || {})[prov] || {};     // from the Studio sign-in
    const ship = ((GP.cloudConfig || {})[prov]) || {};
    return { id: set.id || firm.id || ship.id || '', secret: set.secret || firm.secret || ship.secret || '' };
  };
  /* Nobody should have to register an app to open a file on their own Drive. The firm registers each
   * service once; the registration then travels with the Studio sign-in, so on every other computer
   * the person just presses Sign in. (A desktop app's client id and "secret" are not secrets - anyone
   * can read them out of the app - which is why these services hand them out for this use.) */
  C.adopt = function (apps) {
    if (!apps || typeof apps !== 'object') return false;
    const keep = {};
    for (const k of C.ORDER) if (apps[k] && apps[k].id) keep[k] = { id: String(apps[k].id), secret: String(apps[k].secret || '') };
    if (!Object.keys(keep).length) return false;
    const had = JSON.stringify(GP.settings.get('cloud_apps_firm', {}) || {});
    if (had === JSON.stringify(keep)) return false;
    GP.settings.set('cloud_apps_firm', keep);
    GP.emit('cloud-apps', keep);
    return true;
  };
  C.firmApps = () => {
    const out = {};
    for (const k of C.ORDER) { const a = C.app(k); if (a.id) out[k] = { id: a.id, secret: a.secret || '' }; }
    return out;
  };
  const redirectUri = () => (GP.host && GP.host.oauthWait) ? `http://localhost:${REDIRECT_PORT}/callback` : new URL('oauth.html', location.href).toString();
  C.redirectUri = redirectUri;

  // ---------------------------------------------------------------- talking to the services
  /** A request. In the desktop app it goes out from the app itself (no browser rules in the way). */
  C.http = async function (url, o = {}) {
    const init = { method: o.method || 'GET', headers: o.headers || {}, body: o.body };
    if (GP.host && GP.host.fetchBytes) {
      let body = init.body;
      if (body instanceof Blob) body = new Uint8Array(await body.arrayBuffer());
      const r = await GP.host.fetchBytes(url, { method: init.method, headers: init.headers, body });
      if (r.error) throw new Error(tr('Could not reach {h}: {e}').replace('{h}', new URL(url).host).replace('{e}', r.error));
      return { status: r.status, ok: r.status >= 200 && r.status < 300, headers: r.headers || {}, bytes: r.bytes, url: r.url || url, text: () => new TextDecoder().decode(r.bytes), json: () => JSON.parse(new TextDecoder().decode(r.bytes) || 'null') };
    }
    const r = await fetch(url, init);
    const bytes = new Uint8Array(await r.arrayBuffer());
    const headers = {}; r.headers.forEach((v, k) => { headers[k] = v; });
    return { status: r.status, ok: r.ok, headers, bytes, url: r.url, text: () => new TextDecoder().decode(bytes), json: () => JSON.parse(new TextDecoder().decode(bytes) || 'null') };
  };
  const form = o => Object.entries(o).filter(([, v]) => v != null && v !== '').map(([k, v]) => encodeURIComponent(k) + '=' + encodeURIComponent(v)).join('&');
  const b64url = bytes => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const rand = n => b64url(crypto.getRandomValues(new Uint8Array(n)));

  // ---------------------------------------------------------------- accounts
  const KEY = 'cloud_accounts';
  C.accounts = () => GP.settings.get(KEY, []) || [];
  const saveAccounts = list => GP.settings.set(KEY, list);
  C.account = id => C.accounts().find(a => a.id === id) || null;
  C.accountFor = prov => C.accounts().find(a => a.provider === prov) || null;
  async function protect(s) { try { if (s && GP.host && GP.host.protect) return 'enc:' + await GP.host.protect(s); } catch (e) { } return s; }
  async function unprotect(s) { try { if (s && /^enc:/.test(s) && GP.host && GP.host.unprotect) return await GP.host.unprotect(s.slice(4)); } catch (e) { } return s; }
  C.addAccount = async function (prov, tok, who) {
    const list = C.accounts().filter(a => !(a.provider === prov && a.email && who && a.email === who.email));
    const acc = { id: prov + '-' + Date.now().toString(36), provider: prov, name: (who && who.name) || P[prov].name, email: (who && who.email) || '',
      refresh: await protect(tok.refresh_token || ''), access: tok.access_token, expires: Date.now() + ((tok.expires_in || 3600) - 60) * 1000 };
    list.push(acc); saveAccounts(list);
    GP.emit && GP.emit('cloud-accounts');
    return acc;
  };
  C.removeAccount = function (id) { saveAccounts(C.accounts().filter(a => a.id !== id)); GP.emit && GP.emit('cloud-accounts'); };
  function update(acc) { saveAccounts(C.accounts().map(a => a.id === acc.id ? acc : a)); }

  /** A working access key for an account, renewed when it has run out. */
  C.token = async function (acc) {
    if (acc.access && acc.expires > Date.now()) return acc.access;
    const refresh = await unprotect(acc.refresh);
    if (!refresh) throw new Error(tr('Sign in to {p} again (Cloud accounts).').replace('{p}', P[acc.provider].name));
    const app = C.app(acc.provider);
    const r = await C.http(P[acc.provider].token, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form({ grant_type: 'refresh_token', refresh_token: refresh, client_id: app.id, client_secret: app.secret, scope: acc.provider === 'onedrive' ? P.onedrive.scope : '' }) });
    const j = (() => { try { return r.json(); } catch (e) { return null; } })();
    if (!r.ok || !j || !j.access_token) throw new Error(tr('{p} would not renew the sign-in: sign in again (Cloud accounts).').replace('{p}', P[acc.provider].name) + (j && (j.error_description || j.error) ? ' (' + (j.error_description || j.error) + ')' : ''));
    acc.access = j.access_token; acc.expires = Date.now() + ((j.expires_in || 3600) - 60) * 1000;
    if (j.refresh_token) acc.refresh = await protect(j.refresh_token);           // Box and Microsoft hand out a new one
    update(acc);
    return acc.access;
  };
  async function api(acc, url, o = {}) {
    const tok = await C.token(acc);
    const r = await C.http(url, Object.assign({}, o, { headers: Object.assign({ Authorization: 'Bearer ' + tok }, o.headers || {}) }));
    if (r.status === 401 && !o.retried) { acc.expires = 0; return api(acc, url, Object.assign({}, o, { retried: true })); }
    if (!r.ok) {
      let msg = ''; try { const j = r.json(); msg = (j && (j.error_summary || (j.error && (j.error.message || j.error)) || j.message)) || ''; } catch (e) { msg = r.text().slice(0, 200); }
      const err = new Error(P[acc.provider].name + ': ' + (typeof msg === 'string' ? msg : JSON.stringify(msg)) + ' (' + r.status + ')');
      err.status = r.status; throw err;
    }
    return r;
  }

  // ---------------------------------------------------------------- signing in
  /** Sign in to a service in the web browser and keep the account. */
  C.connect = async function (prov) {
    const p = P[prov], app = C.app(prov);
    if (!app.id) throw new Error(tr('{p} is not set up for this company yet: an administrator enters its app key in Cloud accounts > App setup.').replace('{p}', p.name));
    const state = rand(16), verifier = rand(48);
    const challenge = b64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
    const redirect = redirectUri();
    const q = Object.assign({ client_id: app.id, response_type: 'code', redirect_uri: redirect, state, scope: p.scope }, p.authExtra);
    if (p.pkce) Object.assign(q, { code_challenge: challenge, code_challenge_method: 'S256' });
    const url = p.auth + '?' + form(q);
    const back = await waitForCode(url, state);
    if (!back || !back.code) throw new Error(back && back.error ? (back.error_description || back.error) : tr('Signing in was cancelled.'));
    const r = await C.http(p.token, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form({ grant_type: 'authorization_code', code: back.code, redirect_uri: redirect, client_id: app.id, client_secret: app.secret, code_verifier: p.pkce ? verifier : '' }) });
    let tok = null; try { tok = r.json(); } catch (e) { }
    if (!r.ok || !tok || !tok.access_token) throw new Error(p.name + ': ' + ((tok && (tok.error_description || tok.error)) || tr('sign-in failed')));
    const tmp = { provider: prov, access: tok.access_token, expires: Date.now() + 600000 };
    let who = null; try { who = await C.whoami(tmp); } catch (e) { }
    return C.addAccount(prov, tok, who);
  };
  /** Open the service's sign-in page and wait for it to send the person back with a code. */
  function waitForCode(url, state) {
    // the desktop app: the system browser, back to a little server on this computer
    if (GP.host && GP.host.oauthWait) {
      return GP.host.oauthWait(url, REDIRECT_PORT).then(r => (r && r.state && r.state !== state) ? { error: 'state' } : r);
    }
    // in a browser: a pop-up, back to oauth.html on this site, which posts the answer here
    return new Promise(resolve => {
      const w = window.open(url, 'gp-oauth', 'width=560,height=720');
      if (!w) return resolve({ error: tr('The sign-in window was blocked: allow pop-ups for this site.') });
      let done = false;
      const fin = v => { if (done) return; done = true; window.removeEventListener('message', on); clearInterval(t); try { w.close(); } catch (e) { } resolve(v); };
      const on = e => {
        if (e.origin !== location.origin || !e.data || e.data.type !== 'gp-oauth') return;
        const q = Object.fromEntries(new URLSearchParams(e.data.search || ''));
        fin(q.state === state ? q : { error: 'state' });
      };
      window.addEventListener('message', on);
      const t = setInterval(() => { try { if (w.closed) fin(null); } catch (e) { } }, 500);
    });
  }
  C.whoami = async function (acc) {
    if (acc.provider === 'dropbox') { const j = (await api(acc, 'https://api.dropboxapi.com/2/users/get_current_account', { method: 'POST' })).json(); return { name: j.name && j.name.display_name, email: j.email }; }
    if (acc.provider === 'gdrive') { const j = (await api(acc, 'https://www.googleapis.com/drive/v3/about?fields=user')).json(); return { name: j.user && j.user.displayName, email: j.user && j.user.emailAddress }; }
    if (acc.provider === 'onedrive') { const j = (await api(acc, 'https://graph.microsoft.com/v1.0/me')).json(); return { name: j.displayName, email: j.mail || j.userPrincipalName }; }
    if (acc.provider === 'box') { const j = (await api(acc, 'https://api.box.com/2.0/users/me')).json(); return { name: j.name, email: j.login }; }
    return null;
  };

  // ---------------------------------------------------------------- files and folders
  /* An item: { id, name, folder, size, modified, path, driveId, provider } */
  const isPdf = it => /\.pdf$/i.test(it.name) || it.mime === 'application/pdf';
  C.isPdf = isPdf;
  /** The items in a folder (folder = null for the top). */
  C.list = async function (acc, folder) {
    const id = folder ? folder.id : P[acc.provider].root;
    const out = [];
    if (acc.provider === 'dropbox') {
      let j = (await api(acc, 'https://api.dropboxapi.com/2/files/list_folder', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ path: folder ? folder.path : '', limit: 2000 }) })).json();
      for (;;) {
        for (const e of j.entries) out.push({ id: e.id, name: e.name, folder: e['.tag'] === 'folder', size: e.size, modified: e.server_modified, path: e.path_lower, display: e.path_display });
        if (!j.has_more || out.length > 5000) break;
        j = (await api(acc, 'https://api.dropboxapi.com/2/files/list_folder/continue', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ cursor: j.cursor }) })).json();
      }
    } else if (acc.provider === 'gdrive') {
      const q = id === 'shared' ? 'sharedWithMe and trashed=false' : `'${id}' in parents and trashed=false`;
      let page = '';
      do {
        const j = (await api(acc, 'https://www.googleapis.com/drive/v3/files?' + form({ q, pageSize: 1000, pageToken: page, fields: 'nextPageToken,files(id,name,mimeType,size,modifiedTime,shortcutDetails)', supportsAllDrives: true, includeItemsFromAllDrives: true, orderBy: 'folder,name' }))).json();
        for (const f of j.files || []) {
          const sc = f.shortcutDetails;
          const mime = sc ? sc.targetMimeType : f.mimeType;
          out.push({ id: sc ? sc.targetId : f.id, name: f.name, folder: mime === 'application/vnd.google-apps.folder', size: +f.size || 0, modified: f.modifiedTime, mime });
        }
        page = j.nextPageToken || '';
      } while (page && out.length < 5000);
    } else if (acc.provider === 'onedrive') {
      let url = id === 'shared' ? 'https://graph.microsoft.com/v1.0/me/drive/sharedWithMe'
        : folder && folder.driveId ? `https://graph.microsoft.com/v1.0/drives/${folder.driveId}/items/${id}/children?$top=999`
          : `https://graph.microsoft.com/v1.0/me/drive/${id === 'root' ? 'root' : 'items/' + id}/children?$top=999`;
      while (url && out.length < 5000) {
        const j = (await api(acc, url)).json();
        for (const e of j.value || []) {
          const rem = e.remoteItem;
          const it = rem || e;
          out.push({ id: it.id, name: e.name || it.name, folder: !!(it.folder || (rem && rem.folder)), size: it.size, modified: it.lastModifiedDateTime || e.lastModifiedDateTime, driveId: (it.parentReference && it.parentReference.driveId) || (folder && folder.driveId) || '' });
        }
        url = j['@odata.nextLink'] || '';
      }
    } else if (acc.provider === 'box') {
      let offset = 0;
      for (;;) {
        const j = (await api(acc, `https://api.box.com/2.0/folders/${id}/items?fields=name,size,modified_at,type&limit=1000&offset=${offset}`)).json();
        for (const e of j.entries || []) out.push({ id: e.id, name: e.name, folder: e.type === 'folder', size: e.size, modified: e.modified_at });
        offset += (j.entries || []).length;
        if (!j.entries || !j.entries.length || offset >= (j.total_count || 0) || out.length > 5000) break;
      }
    }
    out.forEach(it => { it.provider = acc.provider; });
    return out.sort((a, b) => (b.folder - a.folder) || a.name.localeCompare(b.name, undefined, { numeric: true }));
  };
  /** Files whose name has the words in it. */
  C.search = async function (acc, q) {
    const out = [];
    if (acc.provider === 'dropbox') {
      const j = (await api(acc, 'https://api.dropboxapi.com/2/files/search_v2', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ query: q, options: { max_results: 200, file_extensions: ['pdf'] } }) })).json();
      for (const m of j.matches || []) { const e = m.metadata && m.metadata.metadata; if (e) out.push({ id: e.id, name: e.name, folder: e['.tag'] === 'folder', size: e.size, modified: e.server_modified, path: e.path_lower, display: e.path_display }); }
    } else if (acc.provider === 'gdrive') {
      const j = (await api(acc, 'https://www.googleapis.com/drive/v3/files?' + form({ q: `name contains '${q.replace(/'/g, "\\'")}' and trashed=false`, pageSize: 200, fields: 'files(id,name,mimeType,size,modifiedTime)', supportsAllDrives: true, includeItemsFromAllDrives: true }))).json();
      for (const f of j.files || []) out.push({ id: f.id, name: f.name, folder: f.mimeType === 'application/vnd.google-apps.folder', size: +f.size || 0, modified: f.modifiedTime, mime: f.mimeType });
    } else if (acc.provider === 'onedrive') {
      const j = (await api(acc, `https://graph.microsoft.com/v1.0/me/drive/root/search(q='${encodeURIComponent(q.replace(/'/g, "''"))}')?$top=200`)).json();
      for (const e of j.value || []) out.push({ id: e.id, name: e.name, folder: !!e.folder, size: e.size, modified: e.lastModifiedDateTime, driveId: e.parentReference && e.parentReference.driveId });
    } else if (acc.provider === 'box') {
      const j = (await api(acc, 'https://api.box.com/2.0/search?' + form({ query: q, limit: 200, fields: 'name,size,modified_at,type' }))).json();
      for (const e of j.entries || []) out.push({ id: e.id, name: e.name, folder: e.type === 'folder', size: e.size, modified: e.modified_at });
    }
    out.forEach(it => { it.provider = acc.provider; });
    return out;
  };
  /** A file's bytes. */
  C.download = async function (acc, it) {
    let r;
    if (acc.provider === 'dropbox') r = await api(acc, 'https://content.dropboxapi.com/2/files/download', { method: 'POST', headers: { 'Dropbox-API-Arg': JSON.stringify({ path: it.id }) } });
    else if (acc.provider === 'gdrive') r = await api(acc, `https://www.googleapis.com/drive/v3/files/${it.id}?alt=media&supportsAllDrives=true`);
    else if (acc.provider === 'onedrive') r = await api(acc, it.driveId ? `https://graph.microsoft.com/v1.0/drives/${it.driveId}/items/${it.id}/content` : `https://graph.microsoft.com/v1.0/me/drive/items/${it.id}/content`);
    else if (acc.provider === 'box') r = await api(acc, `https://api.box.com/2.0/files/${it.id}/content`);
    return r.bytes;
  };
  /** Write bytes: over the file `it`, or as a new file `name` in `folder` (null = the top). Hands back the item. */
  C.upload = async function (acc, bytes, o) {
    const it = o.item, name = o.name || (it && it.name), folder = o.folder || null;
    const blob = new Blob([bytes], { type: 'application/pdf' });
    if (acc.provider === 'dropbox') {
      const path = it ? it.path || it.id : ((folder ? folder.path : '') + '/' + name);
      const j = (await api(acc, 'https://content.dropboxapi.com/2/files/upload', { method: 'POST', headers: { 'Content-Type': 'application/octet-stream', 'Dropbox-API-Arg': JSON.stringify({ path, mode: it ? 'overwrite' : 'add', autorename: !it }) }, body: blob })).json();
      return { id: j.id, name: j.name, path: j.path_lower, display: j.path_display, provider: 'dropbox', size: j.size };
    }
    if (acc.provider === 'gdrive') {
      if (it) { const j = (await api(acc, `https://www.googleapis.com/upload/drive/v3/files/${it.id}?uploadType=media&supportsAllDrives=true`, { method: 'PATCH', headers: { 'Content-Type': 'application/pdf' }, body: blob })).json(); return Object.assign({}, it, { id: j.id || it.id }); }
      const bnd = 'gp' + rand(8);
      const meta = JSON.stringify({ name, parents: [folder ? folder.id : 'root'], mimeType: 'application/pdf' });
      const body = new Blob([`--${bnd}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${bnd}\r\nContent-Type: application/pdf\r\n\r\n`, bytes, `\r\n--${bnd}--`]);
      const j = (await api(acc, 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&supportsAllDrives=true', { method: 'POST', headers: { 'Content-Type': 'multipart/related; boundary=' + bnd }, body })).json();
      return { id: j.id, name: j.name, provider: 'gdrive' };
    }
    if (acc.provider === 'onedrive') {
      const base = d => d ? `https://graph.microsoft.com/v1.0/drives/${d}` : 'https://graph.microsoft.com/v1.0/me/drive';
      const url = it ? `${base(it.driveId)}/items/${it.id}/content`
        : `${base(folder && folder.driveId)}/${folder && folder.id !== 'root' ? 'items/' + folder.id : 'root'}:/${encodeURIComponent(name)}:/content?@microsoft.graph.conflictBehavior=rename`;
      const j = (await api(acc, url, { method: 'PUT', headers: { 'Content-Type': 'application/pdf' }, body: blob })).json();
      return { id: j.id, name: j.name, driveId: j.parentReference && j.parentReference.driveId, provider: 'onedrive' };
    }
    if (acc.provider === 'box') {
      // built by hand (FormData can't go through the desktop app's own requests)
      const bnd = 'gp' + rand(8), parts = [];
      if (!it) parts.push(`--${bnd}\r\nContent-Disposition: form-data; name="attributes"\r\n\r\n${JSON.stringify({ name, parent: { id: folder ? folder.id : '0' } })}\r\n`);
      parts.push(`--${bnd}\r\nContent-Disposition: form-data; name="file"; filename="${name.replace(/"/g, '')}"\r\nContent-Type: application/pdf\r\n\r\n`, bytes, `\r\n--${bnd}--\r\n`);
      const url = it ? `https://upload.box.com/api/2.0/files/${it.id}/content` : 'https://upload.box.com/api/2.0/files/content';
      const j = (await api(acc, url, { method: 'POST', headers: { 'Content-Type': 'multipart/form-data; boundary=' + bnd }, body: new Blob(parts) })).json();
      const e = (j.entries || [])[0] || {};
      return { id: e.id || (it && it.id), name: e.name || name, provider: 'box' };
    }
    throw new Error('unknown service');
  };

  // ---------------------------------------------------------------- share links
  /** Which service a link belongs to, or ''. */
  C.linkKind = function (url) {
    let u; try { u = new URL(String(url).trim()); } catch (e) { return ''; }
    const h = u.hostname.toLowerCase();
    if (/(^|\.)dropbox\.com$|(^|\.)dropboxusercontent\.com$|^db\.tt$/.test(h)) return 'dropbox';
    if (/(^|\.)drive\.google\.com$|(^|\.)docs\.google\.com$|drive\.usercontent\.google\.com$/.test(h)) return 'gdrive';
    if (/^1drv\.ms$|(^|\.)onedrive\.live\.com$|(^|\.)sharepoint\.com$|(^|\.)onedrive\.com$/.test(h)) return 'onedrive';
    if (/(^|\.)box\.com$|(^|\.)boxcloud\.com$|(^|\.)box\.net$/.test(h)) return 'box';
    return /^https?:$/.test(u.protocol) ? 'web' : '';
  };
  /** A Google Drive file's ID from any of its link shapes. */
  C.driveId = function (url) {
    const m = String(url).match(/\/d\/([A-Za-z0-9_-]{10,})/) || String(url).match(/[?&]id=([A-Za-z0-9_-]{10,})/);
    return m ? m[1] : '';
  };
  /** The web address that hands over the file itself, for a link anyone can open. */
  C.directUrl = function (url) {
    const k = C.linkKind(url), u = new URL(String(url).trim());
    if (k === 'dropbox') { u.searchParams.delete('dl'); u.searchParams.set('dl', '1'); return u.toString(); }
    if (k === 'gdrive') { const id = C.driveId(url); return id ? `https://drive.usercontent.google.com/download?id=${id}&export=download&confirm=t` : u.toString(); }
    if (k === 'onedrive') {
      if (/sharepoint\.com$/i.test(u.hostname)) { u.searchParams.set('download', '1'); return u.toString(); }
      return 'https://api.onedrive.com/v1.0/shares/u!' + b64url(new TextEncoder().encode(String(url).trim())) + '/root/content';
    }
    if (k === 'box') {
      // a "direct link" (/shared/static/...) is the file; other Box links need a Box account
      return u.toString();
    }
    return u.toString();
  };
  const fileName = (headers, url, fallback) => {
    const cd = headers['content-disposition'] || headers['Content-Disposition'] || '';
    const m = cd.match(/filename\*=UTF-8''([^;]+)/i) || cd.match(/filename="?([^";]+)"?/i);
    if (m) { try { return decodeURIComponent(m[1]); } catch (e) { return m[1]; } }
    try { const p = decodeURIComponent(new URL(url).pathname.split('/').pop() || ''); if (/\.pdf$/i.test(p)) return p; } catch (e) { }
    return fallback || 'download.pdf';
  };
  const looksPdf = b => b && b.length > 4 && b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46;
  /** Fetch the PDF behind a link: through a connected account of that service when there is one
   *  (private links work too), else as a link anyone can open. { bytes, name, cloud } */
  C.fetchLink = async function (url) {
    url = String(url).trim();
    const k = C.linkKind(url);
    if (!k) throw new Error(tr('That is not a web address.'));
    const acc = k !== 'web' ? C.accountFor(k) : null;
    const tries = [];
    if (acc) {
      try {
        if (k === 'dropbox') {
          const r = await api(acc, 'https://content.dropboxapi.com/2/sharing/get_shared_link_file', { method: 'POST', headers: { 'Dropbox-API-Arg': JSON.stringify({ url }) } });
          let meta = {}; try { meta = JSON.parse(r.headers['dropbox-api-result'] || '{}'); } catch (e) { }
          return { bytes: r.bytes, name: meta.name || fileName(r.headers, url), cloud: null };
        }
        if (k === 'gdrive') {
          const id = C.driveId(url);
          const meta = (await api(acc, `https://www.googleapis.com/drive/v3/files/${id}?fields=id,name,mimeType&supportsAllDrives=true`)).json();
          const bytes = await C.download(acc, { id });
          return { bytes, name: meta.name, cloud: { account: acc.id, item: { id, name: meta.name, provider: 'gdrive' } } };
        }
        if (k === 'onedrive') {
          const enc = 'u!' + b64url(new TextEncoder().encode(url));
          const it = (await api(acc, `https://graph.microsoft.com/v1.0/shares/${enc}/driveItem`)).json();
          const item = { id: it.id, name: it.name, driveId: it.parentReference && it.parentReference.driveId, provider: 'onedrive' };
          return { bytes: await C.download(acc, item), name: it.name, cloud: { account: acc.id, item } };
        }
        if (k === 'box') {
          const it = (await api(acc, 'https://api.box.com/2.0/shared_items', { headers: { BoxApi: 'shared_link=' + url } })).json();
          if (it.type !== 'file') throw new Error(tr('That Box link is a folder, not a file.'));
          const r = await api(acc, `https://api.box.com/2.0/files/${it.id}/content`, { headers: { BoxApi: 'shared_link=' + url } });
          return { bytes: r.bytes, name: it.name, cloud: { account: acc.id, item: { id: it.id, name: it.name, provider: 'box' } } };
        }
      } catch (e) { tries.push(e.message || String(e)); }
    }
    const direct = C.directUrl(url);
    let r;
    try { r = await C.http(direct, { headers: { Accept: 'application/pdf,*/*' } }); }
    catch (e) { throw new Error(tr('Could not open the link: {e}').replace('{e}', e.message || e) + (GP.host ? '' : ' ' + tr('(In a web browser, many sites do not allow their files to be read by other pages: use the desktop app, or connect the account.)'))); }
    if (r.ok && looksPdf(r.bytes)) return { bytes: r.bytes, name: fileName(r.headers, r.url || direct, k === 'web' ? 'download.pdf' : P[k].name + '.pdf'), cloud: null };
    const why = !r.ok ? tr('the site answered {s}').replace('{s}', r.status) : tr('it is not a PDF (it may be a sign-in page or a folder)');
    let msg = tr('Could not open that link: {why}.').replace('{why}', why);
    if (k !== 'web' && !acc) msg += ' ' + tr('If the link is not shared with "anyone with the link", connect your {p} account (File > Cloud accounts) and try again.').replace('{p}', P[k].name);
    if (tries.length) msg += '\n' + tries.join('\n');
    throw new Error(msg);
  };

  // ---------------------------------------------------------------- opening and saving
  async function openItem(app, acc, it) {
    if (it.folder) return;
    if (!isPdf(it)) return D().alert(tr('Only PDF files can be opened here.'));
    const bytes = await D().busy(tr('Downloading {n}...').replace('{n}', it.name), () => C.download(acc, it));
    const doc = await app.openBytes(bytes, it.name);
    if (doc) mark(app, doc, { account: acc.id, item: it });
    addRecent({ account: acc.id, item: it });
    return doc;
  }
  function mark(app, doc, cloud) {
    doc.cloud = cloud;
    const acc = C.account(cloud.account);
    doc.path = null;
    doc.cloudLabel = (acc ? P[acc.provider].name + (acc.email ? ' (' + acc.email + ')' : '') : '') + ': ' + (cloud.item.display || cloud.item.name);
    app.updateTabNames && app.updateTabNames();
  }
  C.mark = mark;
  function addRecent(r) {
    const list = (GP.settings.get('cloud_recent', []) || []).filter(x => !(x.account === r.account && x.item.id === r.item.id));
    list.unshift({ account: r.account, item: r.item, at: Date.now() });
    GP.settings.set('cloud_recent', list.slice(0, 15));
  }
  /** Save a document opened from the cloud back to its file there. True when saved. */
  C.saveBack = async function (app, doc) {
    const acc = C.account(doc.cloud.account);
    if (!acc) throw new Error(tr('The account this file came from is no longer connected.'));
    const bytes = doc.toBytes();
    const it = await D().busy(tr('Saving to {p}...').replace('{p}', P[acc.provider].name), () => C.upload(acc, bytes, { item: doc.cloud.item }));
    doc.cloud.item = Object.assign({}, doc.cloud.item, it || {});
    doc.dirty = false;
    app.updateTabNames && app.updateTabNames();
    app.status && app.status(tr('Saved to {p}').replace('{p}', P[acc.provider].name));
    return true;
  };

  // ---------------------------------------------------------------- the windows
  const fmtSize = n => !n ? '' : n > 1e6 ? (n / 1e6).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1e3)) + ' KB';
  const fmtDate = s => { if (!s) return ''; const d = new Date(s); return isNaN(d) ? '' : d.toLocaleDateString() + ' ' + d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }); };

  /** Browse the connected accounts. mode 'open' (pick a PDF) or 'save' (pick a folder and a name). */
  C.browse = async function (app, mode = 'open', o = {}) {
    if (!C.accounts().length) {
      const go = await D().confirm(tr('No cloud account is connected yet. Connect Dropbox, Box, Google Drive or OneDrive now?'), tr('Cloud storage'), tr('Connect...'));
      if (go) await C.manage(app);
      if (!C.accounts().length) return null;
    }
    const esc = GP.esc;
    const st = { acc: C.account(GP.settings.get('cloud_last', '')) || C.accounts()[0], trail: [], items: [], sel: null, searching: '' };
    const body = document.createElement('div');
    body.className = 'cl';
    body.innerHTML = `
      <div class="cl-cols">
        <div class="cl-accts"></div>
        <div class="cl-main">
          <div class="cl-bar"><div class="cl-crumbs"></div><input type="search" class="cl-q" placeholder="${esc(tr('Search this account...'))}"></div>
          <div class="cl-list" tabindex="0"></div>
          ${mode === 'save' ? `<div class="form-row cl-name-row"><label>${esc(tr('File name'))}</label><input type="text" class="cl-name" value="${esc(o.name || 'Drawing.pdf')}"></div>` : ''}
        </div>
      </div>`;
    const acctEl = body.querySelector('.cl-accts'), listEl = body.querySelector('.cl-list'), crumbs = body.querySelector('.cl-crumbs'), q = body.querySelector('.cl-q');
    const paintAccts = () => {
      acctEl.innerHTML = C.accounts().map(a => `<button type="button" class="cl-acct ${st.acc && a.id === st.acc.id ? 'on' : ''}" data-acct="${esc(a.id)}"><b>${esc(P[a.provider].name)}</b><span>${esc(a.email || a.name || '')}</span></button>`).join('')
        + (mode === 'open' && (GP.settings.get('cloud_recent', []) || []).length ? `<button type="button" class="cl-acct ${st.recent ? 'on' : ''}" data-recent="1"><b>${esc(tr('Recent'))}</b><span>${esc(tr('files opened lately'))}</span></button>` : '')
        + `<button type="button" class="cl-add">${esc(tr('Cloud accounts...'))}</button>`;
    };
    const paintCrumbs = () => {
      if (st.recent) { crumbs.innerHTML = `<span>${esc(tr('Recent'))}</span>`; return; }
      const parts = [`<a href="#" data-crumb="-1">${esc(P[st.acc.provider].name)}</a>`].concat(st.trail.map((f, k) => `<a href="#" data-crumb="${k}">${esc(f.name)}</a>`));
      if (st.searching) parts.push(`<span>${esc(tr('Search: {q}').replace('{q}', st.searching))}</span>`);
      crumbs.innerHTML = parts.join(' <span class="cl-sep">›</span> ');
    };
    const paintList = () => {
      const top = !st.trail.length && !st.searching && !st.recent && (st.acc.provider === 'gdrive' || st.acc.provider === 'onedrive');
      const rows = (top ? [{ id: 'shared', name: tr('Shared with me'), folder: true, special: true }] : []).concat(st.items);
      if (!rows.length) { listEl.innerHTML = `<p class="hint cl-empty">${esc(st.searching ? tr('Nothing found.') : tr('This folder is empty.'))}</p>`; return; }
      listEl.innerHTML = rows.map((it, k) => {
        const off = !it.folder && !isPdf(it);
        return `<div class="cl-row ${it.folder ? 'dir' : ''} ${off ? 'off' : ''} ${st.sel === it ? 'sel' : ''}" data-k="${k}" title="${esc(it.display || it.name)}">
          <span class="cl-ic">${it.folder ? GP.icon('folder', 16) : GP.icon('file', 16)}</span><span class="cl-n">${esc(it.name)}</span>
          <span class="cl-s">${it.folder ? '' : fmtSize(it.size)}</span><span class="cl-d">${fmtDate(it.modified)}</span></div>`;
      }).join('');
      listEl._rows = rows;
    };
    const load = async () => {
      listEl.innerHTML = `<p class="hint cl-empty">${esc(tr('Loading...'))}</p>`;
      st.sel = null;
      try {
        if (st.recent) {
          st.items = (GP.settings.get('cloud_recent', []) || []).filter(r => C.account(r.account)).map(r => Object.assign({}, r.item, { _acc: r.account }));
        } else if (st.searching) st.items = (await C.search(st.acc, st.searching)).filter(it => it.folder || mode === 'open');
        else st.items = await C.list(st.acc, st.trail[st.trail.length - 1] || null);
        if (mode === 'save') st.items = st.items.filter(it => it.folder || isPdf(it));
      } catch (e) { listEl.innerHTML = `<p class="msg bad">${esc(e.message || String(e))}</p>`; return; }
      paintCrumbs(); paintList();
    };
    let closeIt = null;
    const pick = async it => {
      if (it.folder) { st.trail.push(it); st.searching = ''; q.value = ''; return load(); }
      if (mode === 'save') { const n = body.querySelector('.cl-name'); n.value = it.name; st.over = it; return; }
      if (!isPdf(it)) return;
      closeIt && closeIt({ acc: it._acc ? C.account(it._acc) : st.acc, item: it });
    };
    body.addEventListener('click', async e => {
      const a = e.target.closest('[data-acct]');
      if (a) { st.acc = C.account(a.dataset.acct); st.recent = false; st.trail = []; st.searching = ''; q.value = ''; GP.settings.set('cloud_last', st.acc.id); paintAccts(); return load(); }
      if (e.target.closest('[data-recent]')) { st.recent = true; st.trail = []; st.searching = ''; paintAccts(); return load(); }
      if (e.target.closest('.cl-add')) { await C.manage(app); if (!C.account(st.acc && st.acc.id)) st.acc = C.accounts()[0]; paintAccts(); if (st.acc) load(); return; }
      const c = e.target.closest('[data-crumb]');
      if (c) { e.preventDefault(); st.recent = false; st.searching = ''; q.value = ''; st.trail = st.trail.slice(0, +c.dataset.crumb + 1); return load(); }
      const r = e.target.closest('.cl-row');
      if (r) { const it = listEl._rows[+r.dataset.k]; st.sel = it; listEl.querySelectorAll('.cl-row').forEach(x => x.classList.toggle('sel', x === r)); if (mode === 'save' && !it.folder) { body.querySelector('.cl-name').value = it.name; st.over = it; } }
    });
    body.addEventListener('dblclick', e => { const r = e.target.closest('.cl-row'); if (r) pick(listEl._rows[+r.dataset.k]); });
    q.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); st.searching = q.value.trim(); st.recent = false; load(); } });
    paintAccts();
    const buttons = mode === 'open'
      ? [{ label: tr('Cancel'), value: null }, { label: tr('Open'), value: () => { const it = st.sel; if (!it) return undefined; if (it.folder) { pick(it); return undefined; } if (!isPdf(it)) return undefined; return { acc: it._acc ? C.account(it._acc) : st.acc, item: it }; }, primary: true, keepOpen: true }]
      : [{ label: tr('Cancel'), value: null }, { label: tr('Save here'), value: () => { let name = body.querySelector('.cl-name').value.trim(); if (!name) return undefined; if (!/\.pdf$/i.test(name)) name += '.pdf'; const folder = st.sel && st.sel.folder && st.sel.id !== 'shared' ? st.sel : (st.trail[st.trail.length - 1] || null); const over = st.over && st.over.name === name ? st.over : null; return { acc: st.acc, folder: folder && folder.id === 'shared' ? null : folder, name, over }; }, primary: true, keepOpen: true }];
    const res = await D().modal(mode === 'open' ? tr('Open from cloud') : tr('Save to cloud'), body, buttons, { wide: true, cls: 'cl-modal', onOpen: (el, close) => { closeIt = close; load(); } });
    return res;
  };

  /** The command: browse, then open. */
  C.openDialog = async function (app) {
    const r = await C.browse(app, 'open');
    if (r) return openItem(app, r.acc, r.item);
  };
  /** The command: save the drawing being looked at into a cloud folder. */
  C.saveDialog = async function (app) {
    const doc = app.doc();
    if (!doc) return;
    const r = await C.browse(app, 'save', { name: doc.name });
    if (!r) return;
    if (r.over && !(await D().confirm(tr('{n} is already there. Replace it?').replace('{n}', r.name)))) return;
    const bytes = doc.toBytes();
    const it = await D().busy(tr('Saving to {p}...').replace('{p}', P[r.acc.provider].name), () => C.upload(r.acc, bytes, r.over ? { item: r.over } : { folder: r.folder, name: r.name }));
    doc.name = it.name || r.name;
    mark(app, doc, { account: r.acc.id, item: Object.assign({ name: r.name }, it) });
    doc.dirty = false; app.updateTabNames && app.updateTabNames();
    D().toast(tr('Saved to {p}').replace('{p}', P[r.acc.provider].name));
    return it;
  };
  /** The command: open a PDF from a link. */
  C.linkDialog = async function (app, url) {
    if (!url) {
      const r = await D().form(tr('Open from link'), [
        { type: 'html', html: `<p class="hint">${GP.esc(tr('Paste a share link from Dropbox, Google Drive, OneDrive, SharePoint or Box, or the web address of any PDF.'))}</p>` },
        { key: 'url', label: tr('Link'), value: '', placeholder: 'https://' },
      ], { ok: tr('Open') });
      if (!r || !r.url) return;
      url = r.url;
    }
    return C.openLink(app, url);
  };
  C.openLink = async function (app, url) {
    const got = await D().busy(tr('Opening the link...'), () => C.fetchLink(url));
    const doc = await app.openBytes(got.bytes, got.name);
    if (doc && got.cloud) mark(app, doc, got.cloud);
    return doc;
  };

  /** Connect and disconnect accounts; the administrator's app setup. */
  C.manage = async function (app) {
    const esc = GP.esc;
    const body = document.createElement('div');
    body.className = 'cl-man';
    const paint = () => {
      const anyReady = C.ORDER.some(k => !!C.app(k).id);
      body.innerHTML = `<p class="hint">${esc(tr('Press Sign in and the service asks you to sign in, in your web browser, as it would any app. Your password never passes through Guava PDF; a renewable key is kept on this computer, and Disconnect takes it away.'))}</p>
        ${anyReady ? '' : `<p class="hint bad">${esc(tr('Nothing is set up for your firm on this computer yet. Signing in to Studio brings the setup with it; otherwise paste your firm\'s setup code (Studio panel > More), or fill the registrations in below.'))}</p>`}
        <div class="cl-provs">${C.ORDER.map(k => {
          const accs = C.accounts().filter(a => a.provider === k), ready = !!C.app(k).id;
          return `<div class="cl-prov"><div class="cl-ph"><b>${esc(P[k].name)}</b>
            <button type="button" data-connect="${k}" ${ready ? '' : 'disabled'}>${esc(accs.length ? tr('Sign in to another account') : tr('Sign in'))}</button></div>
            ${accs.map(a => `<div class="cl-acc"><span>${esc(a.email || a.name || P[k].name)}</span><button type="button" data-remove="${esc(a.id)}">${esc(tr('Disconnect'))}</button></div>`).join('')}
            ${ready ? '' : `<div class="hint">${esc(tr('Your firm has not set this service up yet.'))}</div>`}</div>`;
        }).join('')}</div>
        <details class="cl-setup"${anyReady ? '' : ' open'}><summary>${esc(tr('Registering the services - once per firm (administrator)'))}</summary>
          <p class="hint">${esc(tr('Each service needs the company\'s app registration once. Enter its app key / client ID (and, for Box and Google, its client secret). Use this sign-in return address when registering:'))} <code>${esc(redirectUri())}</code></p>
          ${C.ORDER.map(k => `<div class="cl-appr"><b>${esc(P[k].name)}</b><input type="text" data-app="${k}" data-f="id" placeholder="${esc(tr('App key / client ID'))}" value="${esc((GP.settings.get('cloud_apps', {})[k] || {}).id || '')}">
            <input type="password" data-app="${k}" data-f="secret" placeholder="${esc(tr('Client secret (Box, Google)'))}" value="${esc((GP.settings.get('cloud_apps', {})[k] || {}).secret || '')}"></div>`).join('')}
          <button type="button" class="cl-saveapps">${esc(tr('Save the app setup'))}</button></details>`;
    };
    paint();
    body.addEventListener('click', async e => {
      const c = e.target.closest('[data-connect]');
      if (c) {
        try { const acc = await C.connect(c.dataset.connect); D().toast(tr('Connected: {a}').replace('{a}', acc.email || P[acc.provider].name)); }
        catch (err) { D().alert(String(err && err.message || err), P[c.dataset.connect].name); }
        return paint();
      }
      const r = e.target.closest('[data-remove]');
      if (r) { const a = C.account(r.dataset.remove); if (a && await D().confirm(tr('Disconnect {a}? Drawings already open from it stay open, but cannot be saved back to it.').replace('{a}', a.email || P[a.provider].name))) { C.removeAccount(a.id); paint(); } return; }
      if (e.target.closest('.cl-saveapps')) {
        const apps = GP.settings.get('cloud_apps', {}) || {};
        body.querySelectorAll('[data-app]').forEach(i => { apps[i.dataset.app] = apps[i.dataset.app] || {}; apps[i.dataset.app][i.dataset.f] = i.value.trim(); });
        GP.settings.set('cloud_apps', apps);
        D().toast(tr('App setup saved'));
        paint();
      }
    });
    await D().modal(tr('Cloud accounts'), body, [{ label: tr('Close'), value: true, primary: true }], { wide: true, cls: 'cl-man-modal' });
  };

  /** A link pasted or dropped into the window, or given on the command line: offer to open it. */
  C.isLink = s => /^https?:\/\/\S+$/i.test(String(s || '').trim());
})();
