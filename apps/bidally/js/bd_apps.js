/* Bidally - apps and integrations: Microsoft 365 (Outlook mail and calendar, SharePoint), Microsoft Teams,
 * QuickBooks Online and the A2Z ERP.
 *
 * Sign-in is OAuth 2.0 with PKCE. In the browser it runs in a pop-up that comes back to auth.html; in the
 * desktop app it runs in its own window and the redirect is caught before it loads, so any registered
 * redirect address works. Network calls go through the desktop shell when there is one (no browser
 * cross-origin limits), otherwise through fetch.
 *
 * Settings (not secret) are kept under bidally.apps.*; tokens under bidally.apps.*.token on this computer. */
(function () {
  'use strict';
  const BD = window.BD;
  const A = BD.apps = {};
  const S = BD.settings;

  // ---------------------------------------------------------------- http
  const dec = new TextDecoder();
  const wrap = (status, bytes, headers = {}) => ({
    status, ok: status >= 200 && status < 300, bytes, headers,
    text() { return dec.decode(bytes || new Uint8Array()); },
    json() { const t = this.text(); try { return t ? JSON.parse(t) : {}; } catch (e) { return { raw: t }; } },
  });
  /** One request: {method, headers, body (string or bytes)} -> {status, ok, bytes, text(), json()} */
  A.http = async function (url, init = {}) {
    const method = init.method || 'GET', headers = init.headers || {}, body = init.body;
    if (BD.host && BD.host.fetchBytes) {
      const r = await BD.host.fetchBytes(url, { method, headers, body });
      if (!r || r.error) throw new Error('Could not reach ' + new URL(url).host + (r && r.error ? ': ' + r.error : ''));
      return wrap(r.status, r.bytes, r.headers || {});
    }
    let r;
    try { r = await fetch(url, { method, headers, body }); }
    catch (e) { const err = new Error(`Could not reach ${new URL(url).host} from the browser (${e.message}).`); err.network = true; throw err; }
    const h = {}; r.headers.forEach((v, k) => { h[k] = v; });
    return wrap(r.status, new Uint8Array(await r.arrayBuffer()), h);
  };
  const form = o => Object.entries(o).filter(([, v]) => v != null && v !== '').map(([k, v]) => encodeURIComponent(k) + '=' + encodeURIComponent(v)).join('&');
  const b64url = u8 => BD.b64(u8).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const rand = (n = 32) => b64url(crypto.getRandomValues(new Uint8Array(n)));
  const pkce = async () => { const verifier = rand(48); const d = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))); return { verifier, challenge: b64url(d) }; };
  A.desktop = () => !!(BD.host && BD.host.oauthWindow);
  /** Where sign-in comes back to. Browser: auth.html next to index.html. Desktop: a loopback address that is caught. */
  A.browserRedirect = () => location.origin + location.pathname.replace(/[^/]*$/, '') + 'auth.html';

  /** Open the provider's sign-in page; resolves with the address it redirected to (with ?code=...). */
  A.authorize = function (url, redirect) {
    if (A.desktop()) return BD.host.oauthWindow(url, redirect).then(u => { if (!u) throw new Error('Sign-in was closed'); return u; });
    return new Promise((res, rej) => {
      const w = window.open(url, 'bd_oauth', 'width=520,height=700');
      if (!w) return rej(new Error('The sign-in window was blocked. Allow pop-ups for Bidally and try again.'));
      let done = false;
      const fin = (fn, v) => { if (done) return; done = true; window.removeEventListener('message', on); clearInterval(t); fn(v); };
      const on = e => { if (e.origin === location.origin && e.data && e.data.bdOauth) fin(res, e.data.bdOauth); };
      window.addEventListener('message', on);
      const t = setInterval(() => { try { if (w.closed) fin(rej, new Error('Sign-in was closed')); } catch (e) { } }, 600);
    });
  };
  const callback = (u, state) => {
    const q = new URL(u).searchParams;
    if (q.get('error')) throw new Error(q.get('error_description') || q.get('error'));
    if (state && q.get('state') !== state) throw new Error('Sign-in answer did not match (state). Try again.');
    if (!q.get('code')) throw new Error('Sign-in did not return a code');
    return q;
  };

  // ---------------------------------------------------------------- Microsoft 365 (Outlook, SharePoint)
  const M = A.m365 = {};
  M.SCOPES = 'offline_access openid profile email User.Read Mail.ReadWrite Mail.Send Calendars.ReadWrite Files.ReadWrite.All Sites.ReadWrite.All';
  M.config = () => Object.assign({ clientId: '', tenant: 'organizations', redirect: '' }, S.get('apps.m365', {}));
  M.redirect = () => M.config().redirect || (A.desktop() ? 'http://localhost:53682/bidally-auth' : A.browserRedirect());
  M.token = () => S.get('apps.m365.token', null);
  M.connected = () => !!(M.token() && M.token().refresh);
  M.account = () => (M.token() || {}).account || null;
  const authority = () => `https://login.microsoftonline.com/${encodeURIComponent(M.config().tenant || 'organizations')}/oauth2/v2.0`;
  const saveMs = (j, account) => {
    const old = M.token() || {};
    S.set('apps.m365.token', { access: j.access_token, refresh: j.refresh_token || old.refresh, exp: Date.now() + (j.expires_in || 3600) * 1000, account: account || old.account || null });
  };
  M.connect = async function () {
    const cfg = M.config();
    if (!cfg.clientId) throw new Error('Enter the Application (client) ID of your Microsoft Entra app registration first.');
    const { verifier, challenge } = await pkce(), state = rand(12), redirect = M.redirect();
    const url = `${authority()}/authorize?` + form({ client_id: cfg.clientId, response_type: 'code', redirect_uri: redirect, response_mode: 'query', scope: M.SCOPES, state, code_challenge: challenge, code_challenge_method: 'S256', prompt: 'select_account' });
    const q = callback(await A.authorize(url, redirect), state);
    const r = await A.http(`${authority()}/token`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: form({ client_id: cfg.clientId, grant_type: 'authorization_code', code: q.get('code'), redirect_uri: redirect, code_verifier: verifier, scope: M.SCOPES }) });
    const j = r.json();
    if (!r.ok || !j.access_token) throw new Error('Microsoft sign-in failed: ' + (j.error_description || j.error || r.status));
    saveMs(j);
    const me = await M.graph('/me?$select=displayName,mail,userPrincipalName');
    saveMs(j, { name: me.displayName, email: me.mail || me.userPrincipalName });
    BD.emit('apps');
    return M.account();
  };
  M.disconnect = () => { S.set('apps.m365.token', null); BD.emit('apps'); };
  M.access = async function (force) {
    const t = M.token();
    if (!t || !t.refresh) throw Object.assign(new Error('Microsoft 365 is not connected. Connect it in Apps.'), { setup: 'outlook' });
    if (!force && t.access && t.exp - 60000 > Date.now()) return t.access;
    const r = await A.http(`${authority()}/token`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: form({ client_id: M.config().clientId, grant_type: 'refresh_token', refresh_token: t.refresh, scope: M.SCOPES }) });
    const j = r.json();
    if (!r.ok || !j.access_token) { if (/invalid_grant/.test(j.error || '')) M.disconnect(); throw Object.assign(new Error('Microsoft sign-in has expired. Connect again in Apps.'), { setup: 'outlook' }); }
    saveMs(j);
    return j.access_token;
  };
  /** Microsoft Graph: path ('/me/...') or full URL; json body or raw bytes; returns parsed JSON (or bytes with raw). */
  M.graph = async function (path, opts = {}) {
    const url = /^https:/.test(path) ? path : 'https://graph.microsoft.com/v1.0' + path;
    const go = async force => {
      const headers = Object.assign({ Authorization: 'Bearer ' + await M.access(force) }, opts.headers || {});
      let body = opts.body;
      if (opts.json !== undefined) { body = JSON.stringify(opts.json); headers['Content-Type'] = 'application/json'; }
      return A.http(url, { method: opts.method || (body != null ? 'POST' : 'GET'), headers, body });
    };
    let r = await go(false);
    if (r.status === 401) r = await go(true);
    if (!r.ok) { const j = r.json(); throw new Error('Microsoft 365: ' + ((j.error && (j.error.message || j.error.code)) || 'error ' + r.status)); }
    return opts.raw ? r.bytes : r.json();
  };

  // ---------------------------------------------------------------- Outlook mail and calendar
  const O = A.outlook = {};
  const addr = list => (list || []).map(s => String(s).trim()).filter(Boolean).map(a => ({ emailAddress: { address: a } }));
  const ctype = n => /\.pdf$/i.test(n) ? 'application/pdf' : /\.xlsx$/i.test(n) ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' : /\.docx$/i.test(n) ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' : /\.ics$/i.test(n) ? 'text/calendar' : 'application/octet-stream';
  const htmlBody = text => '<div style="font-family:Segoe UI,Arial,sans-serif;font-size:14px">' + BD.esc(text).replace(/\n/g, '<br>') + '</div>';
  /** Send from the signed-in mailbox. msg: {to:[], cc:[], bcc:[], subject, text|html, attachments:[{name, bytes}]} */
  O.send = async function (msg) {
    const atts = msg.attachments || [], size = atts.reduce((a, x) => a + x.bytes.length, 0);
    const message = { subject: msg.subject || '', body: { contentType: 'HTML', content: msg.html || htmlBody(msg.text || '') }, toRecipients: addr(msg.to), ccRecipients: addr(msg.cc), bccRecipients: addr(msg.bcc) };
    if (!message.toRecipients.length && !message.bccRecipients.length) throw new Error('Add at least one recipient');
    if (size < 3 * 1024 * 1024) {
      message.attachments = atts.map(a => ({ '@odata.type': '#microsoft.graph.fileAttachment', name: a.name, contentType: a.type || ctype(a.name), contentBytes: BD.b64(a.bytes) }));
      await M.graph('/me/sendMail', { json: { message, saveToSentItems: true } });
      return { sent: true, attachments: atts.length };
    }
    // large files: a draft, attachments uploaded in parts, then send
    const draft = await M.graph('/me/messages', { json: message });
    for (const a of atts) {
      if (a.bytes.length < 3 * 1024 * 1024) { await M.graph(`/me/messages/${draft.id}/attachments`, { json: { '@odata.type': '#microsoft.graph.fileAttachment', name: a.name, contentType: a.type || ctype(a.name), contentBytes: BD.b64(a.bytes) } }); continue; }
      const up = await M.graph(`/me/messages/${draft.id}/attachments/createUploadSession`, { json: { AttachmentItem: { attachmentType: 'file', name: a.name, size: a.bytes.length, contentType: a.type || ctype(a.name) } } });
      const CH = 327680 * 10;   // parts in multiples of 320 KB
      for (let i = 0; i < a.bytes.length; i += CH) {
        const part = a.bytes.subarray(i, Math.min(i + CH, a.bytes.length));
        const r = await A.http(up.uploadUrl, { method: 'PUT', headers: { 'Content-Type': 'application/octet-stream', 'Content-Range': `bytes ${i}-${i + part.length - 1}/${a.bytes.length}` }, body: part });
        if (!r.ok) throw new Error('Outlook attachment upload failed (' + r.status + ')');
      }
    }
    await M.graph(`/me/messages/${draft.id}/send`, { method: 'POST', body: '' });
    return { sent: true, attachments: atts.length };
  };
  const BIDWORDS = /\b(bid|bids|itb|itq|rfp|rfq|invitation|invite|tender|addend(um|a)|plans?|specs?|drawings|pre-?bid|proposal request|pricing request|due)\b/i;
  /** Recent inbox messages with attachments, bid invitations first. */
  O.inbox = async function (q) {
    const j = await M.graph('/me/mailFolders/inbox/messages?' + form({ $top: 40, $filter: 'hasAttachments eq true', $orderby: 'receivedDateTime desc', $select: 'id,subject,from,receivedDateTime,bodyPreview,hasAttachments' }));
    let list = (j.value || []).map(m => ({ id: m.id, subject: m.subject || '(no subject)', from: (m.from && m.from.emailAddress) || {}, at: m.receivedDateTime, preview: m.bodyPreview || '', bid: BIDWORDS.test((m.subject || '') + ' ' + (m.bodyPreview || '')) }));
    if (q) { const k = q.toLowerCase(); list = list.filter(m => (m.subject + ' ' + m.preview + ' ' + (m.from.name || '') + ' ' + (m.from.address || '')).toLowerCase().includes(k)); }
    return list.sort((a, b) => (b.bid - a.bid) || BD.cmp(b.at, a.at));
  };
  /** One message with its body text and file attachments ({name, bytes}). */
  O.message = async function (id) {
    const m = await M.graph(`/me/messages/${encodeURIComponent(id)}?$select=id,subject,from,receivedDateTime,body`, { headers: { Prefer: 'outlook.body-content-type="text"' } });
    const at = await M.graph(`/me/messages/${encodeURIComponent(id)}/attachments`);
    const files = (at.value || []).filter(a => a['@odata.type'] === '#microsoft.graph.fileAttachment' && !a.isInline && a.contentBytes).map(a => ({ name: a.name, bytes: BD.unb64(a.contentBytes), size: a.size }));
    return { id: m.id, subject: m.subject || '', from: (m.from && m.from.emailAddress) || {}, at: m.receivedDateTime, text: (m.body && m.body.content) || '', files };
  };
  O.tz = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; } catch (e) { return 'UTC'; } };
  /** Bid dates as Outlook calendar events (updated in place when sent again). Returns the number written. */
  O.calendar = async function (bid) {
    const d = bid.dates || {}, ms = bid.ms = bid.ms || {}, evs = ms.events = ms.events || {};
    const items = [['bidDue', 'Bid due', 30], ['jobWalk', 'Job walk', 120], ['rfiDue', 'RFIs due', 30], ['prebid', 'Pre-bid meeting', 60]].filter(([k]) => d[k]);
    if (!items.length) throw new Error('This bid has no dates yet');
    let n = 0;
    for (const [k, label, mins] of items) {
      const start = d[k].length <= 10 ? d[k] + 'T09:00:00' : d[k].slice(0, 16) + ':00';
      const end = new Date(new Date(start).getTime() + mins * 60000);
      const pad = x => String(x).padStart(2, '0');
      const endS = `${end.getFullYear()}-${pad(end.getMonth() + 1)}-${pad(end.getDate())}T${pad(end.getHours())}:${pad(end.getMinutes())}:00`;
      const ev = { subject: `${label}: ${bid.name}`, start: { dateTime: start, timeZone: O.tz() }, end: { dateTime: endS, timeZone: O.tz() }, isReminderOn: true, reminderMinutesBeforeStart: k === 'bidDue' ? 1440 : 120,
        body: { contentType: 'Text', content: `${bid.number || ''} ${bid.name}\nClient: ${(bid.client && bid.client.company) || ''}\nLocation: ${bid.location || ''}\n\nFrom Bidally` }, location: { displayName: k === 'jobWalk' ? (bid.location || '') : '' }, categories: ['Bidally'] };
      if (evs[k]) { try { await M.graph(`/me/events/${evs[k]}`, { method: 'PATCH', json: ev }); n++; continue; } catch (e) { /* deleted in Outlook: create again */ } }
      const r = await M.graph('/me/events', { json: ev }); evs[k] = r.id; n++;
    }
    await BD.db.put('bids', bid);
    BD.log(bid.id, 'apps', `${n} date${n === 1 ? '' : 's'} put on the Outlook calendar`);
    return n;
  };

  // ---------------------------------------------------------------- SharePoint (bid files in a document library)
  const SP = A.sharepoint = {};
  SP.config = () => Object.assign({ siteId: '', siteName: '', driveId: '', driveName: '', folder: 'Bidally', webUrl: '' }, S.get('apps.sharepoint', {}));
  SP.ready = () => M.connected() && !!SP.config().driveId;
  SP.sites = async q => ((await M.graph('/sites?search=' + encodeURIComponent(q || '*'))).value || []).map(s => ({ id: s.id, name: s.displayName || s.name, url: s.webUrl }));
  SP.drives = async siteId => ((await M.graph(`/sites/${siteId}/drives`)).value || []).map(d => ({ id: d.id, name: d.name, url: d.webUrl }));
  const clean = s => String(s || '').replace(/["*:<>?/\\|#%{}~&]/g, ' ').replace(/\s+/g, ' ').replace(/^[ .]+|[ .]+$/g, '').slice(0, 120) || 'file';
  const enc = p => p.split('/').map(encodeURIComponent).join('/');
  SP.bidPath = bid => `${clean(SP.config().folder || 'Bidally')}/${clean(((bid.number || '') + ' ' + bid.name).trim())}`;
  SP.upload = async function (path, bytes) {
    const c = SP.config();
    return M.graph(`/drives/${c.driveId}/root:/${enc(path)}:/content`, { method: 'PUT', body: bytes, headers: { 'Content-Type': 'application/octet-stream' } });
  };
  /** Copy a bid's current documents, estimate (Excel) and latest proposal (Word) to its SharePoint folder. */
  SP.sync = async function (bid, progress = () => { }) {
    if (!SP.ready()) throw Object.assign(new Error('Choose a SharePoint site and library in Apps first.'), { setup: 'sharepoint' });
    const V = BD.views, base = SP.bidPath(bid), st = bid.sp = bid.sp || { items: {} };
    st.items = st.items || {};
    const jobs = [];
    for (const d of BD.db.by('docs', 'bidId', bid.id)) {
      const ver = V.latest ? V.latest(d) : (d.versions || [])[d.versions.length - 1];
      if (!ver || !ver.blobId) continue;
      const key = d.id, tag = d.id + '@' + ver.v;
      if (st.items[key] && st.items[key].tag === tag) continue;
      jobs.push({ key, tag, path: `${base}/${clean(d.folder || 'Documents')}/${clean(d.name)}`, get: () => BD.db.getBlob(ver.blobId) });
    }
    const est = BD.ai.currentEstimate(bid.id);
    if (est && (est.lines || []).length && V.exportEstimate) {
      const tag = est.id + '@' + Math.round(BD.calc.estimate(est).total * 100);
      if (!st.items.estimate || st.items.estimate.tag !== tag) jobs.push({ key: 'estimate', tag, path: `${base}/Estimate/${clean(V.estimateFileName(bid, est))}`, get: () => V.exportEstimate(bid, est, { bytes: true }) });
    }
    const pr = BD.db.by('proposals', 'bidId', bid.id).sort((a, b) => b.version - a.version)[0];
    if (pr && V.proposalDocx) {
      const tag = pr.id + '@' + pr.status + '@' + Math.round(((pr.snapshot || {}).total || 0) * 100);
      if (!st.items.proposal || st.items.proposal.tag !== tag) jobs.push({ key: 'proposal', tag, path: `${base}/Proposal/${clean(V.proposalFileName(bid, pr, 'docx'))}`, get: () => V.proposalDocx(bid, pr, { bytes: true }) });
    }
    let n = 0;
    for (const j of jobs) {
      progress(`Uploading ${j.path.split('/').pop()} (${++n}/${jobs.length})`);
      const bytes = await j.get();
      if (!bytes) continue;
      const it = await SP.upload(j.path, bytes);
      st.items[j.key] = { tag: j.tag, id: it.id, url: it.webUrl, at: BD.nowIso() };
    }
    st.at = BD.nowIso();
    try { const f = await M.graph(`/drives/${SP.config().driveId}/root:/${enc(base)}?$select=webUrl`); st.url = f.webUrl; } catch (e) { }
    await BD.db.put('bids', bid);
    BD.log(bid.id, 'apps', jobs.length ? `${jobs.length} file${jobs.length === 1 ? '' : 's'} copied to SharePoint` : 'SharePoint folder already up to date');
    return { uploaded: jobs.length, url: st.url || '' };
  };
  /** Files and folders in a library folder (path '' = the library root). */
  SP.list = async function (path) {
    const c = SP.config();
    const u = path ? `/drives/${c.driveId}/root:/${enc(path)}:/children` : `/drives/${c.driveId}/root/children`;
    const j = await M.graph(u + '?$top=200&$select=id,name,size,folder,file,webUrl,lastModifiedDateTime');
    return (j.value || []).map(x => ({ id: x.id, name: x.name, size: x.size, folder: !!x.folder, at: x.lastModifiedDateTime, url: x.webUrl, download: x['@microsoft.graph.downloadUrl'] }))
      .sort((a, b) => (b.folder - a.folder) || BD.cmp(a.name, b.name));
  };
  SP.download = async function (item) {
    if (item.download) { const r = await A.http(item.download); if (r.ok) return r.bytes; }
    return M.graph(`/drives/${SP.config().driveId}/items/${item.id}/content`, { raw: true });
  };

  // ---------------------------------------------------------------- Microsoft Teams (channel posts by webhook)
  const T = A.teams = {};
  T.EVENTS = [['created', 'New bid created'], ['status', 'Bid status changes (submitted, won, lost...)'], ['proposal', 'Proposal sent or accepted'], ['revision', 'Addendum or new drawing issue received'], ['package', 'Sub quotes received'], ['estimate', 'Estimate locked']];
  T.config = () => Object.assign({ webhook: '', on: true, events: { created: true, status: true, proposal: true, revision: true, package: false, estimate: false } }, S.get('apps.teams', {}));
  T.connected = () => /^https:\/\//.test(T.config().webhook || '');
  const appLink = bid => (location.protocol === 'http:' || location.protocol === 'https:') ? `${location.origin}${location.pathname}#/bid/${bid.id}/overview` : '';
  /** An adaptive card for a bid with a headline. */
  T.card = function (bid, title, text) {
    const est = bid && BD.ai.currentEstimate(bid.id), tot = est ? BD.calc.estimate(est).total : 0;
    const facts = bid ? [['Bid', `${bid.number || ''} ${bid.name}`], ['Client', (bid.client && bid.client.company) || '-'], ['Status', BD.ref.status(bid.status).label], ['Due', (bid.dates && bid.dates.bidDue) ? BD.fmt.dateTime(bid.dates.bidDue) : '-']].concat(tot ? [['Estimate', BD.fmt.money(tot)]] : []) : [];
    const body = [{ type: 'TextBlock', size: 'Medium', weight: 'Bolder', text: title, wrap: true }];
    if (text) body.push({ type: 'TextBlock', text, wrap: true });
    if (facts.length) body.push({ type: 'FactSet', facts: facts.map(([t, v]) => ({ title: t, value: String(v) })) });
    body.push({ type: 'TextBlock', text: 'Bidally · ' + BD.user(), isSubtle: true, size: 'Small' });
    const link = bid && appLink(bid);
    return { type: 'message', attachments: [{ contentType: 'application/vnd.microsoft.card.adaptive', contentUrl: null, content: { $schema: 'http://adaptivecards.io/schemas/adaptive-card.json', type: 'AdaptiveCard', version: '1.4', body, actions: link ? [{ type: 'Action.OpenUrl', title: 'Open in Bidally', url: link }] : [] } }] };
  };
  T.post = async function (bid, title, text) {
    const c = T.config();
    if (!T.connected()) throw Object.assign(new Error('Add a Teams channel webhook in Apps first.'), { setup: 'teams' });
    const r = await A.http(c.webhook, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(T.card(bid, title, text)) });
    const st = { at: BD.nowIso(), ok: r.ok, status: r.status, error: r.ok ? '' : (r.text() || '').slice(0, 200) };
    S.set('apps.teams.last', st);
    if (!r.ok) throw new Error('Teams did not accept the message (' + r.status + ') ' + st.error);
    return true;
  };
  /** Post bid activity that the channel wants (called for every activity entry). */
  T.onActivity = function (bidId, kind, text) {
    const c = T.config();
    if (!c.on || !T.connected() || !c.events[kind]) return;
    const bid = BD.db.get('bids', bidId); if (!bid) return;
    const title = kind === 'created' ? 'New bid: ' + bid.name : kind === 'status' ? text.replace(/^Status /, 'Status: ') : text;
    T.post(bid, title, kind === 'created' ? '' : bid.name).catch(e => console.warn('Teams', e.message));
  };
  // every logged activity can go to Teams
  const log = BD.log;
  BD.log = function (bidId, kind, text, extra) { const r = log.apply(this, arguments); try { if (kind !== 'apps') T.onActivity(bidId, kind, text); } catch (e) { } return r; };

  // ---------------------------------------------------------------- QuickBooks Online
  const Q = A.qbo = {};
  Q.config = () => Object.assign({ clientId: '', clientSecret: '', env: 'production', redirect: '', itemId: '', itemName: '', autoWon: false }, S.get('apps.qbo', {}));
  Q.token = () => S.get('apps.qbo.token', null);
  Q.connected = () => !!(Q.token() && Q.token().refresh && Q.token().realmId);
  Q.company = () => (Q.token() || {}).company || '';
  Q.redirect = () => Q.config().redirect || (A.desktop() ? 'http://localhost:53682/bidally-quickbooks' : A.browserRedirect());
  const QTOKEN = 'https://oauth.platform.intuit.com/oauth2/v1/tokens/bearer';
  const qbase = () => (Q.config().env === 'sandbox' ? 'https://sandbox-quickbooks.api.intuit.com' : 'https://quickbooks.api.intuit.com') + '/v3/company/' + (Q.token() || {}).realmId;
  const basic = () => 'Basic ' + btoa(Q.config().clientId + ':' + Q.config().clientSecret);
  const qsave = (j, extra) => { const old = Q.token() || {}; S.set('apps.qbo.token', Object.assign({}, old, { access: j.access_token, refresh: j.refresh_token || old.refresh, exp: Date.now() + (j.expires_in || 3600) * 1000 }, extra || {})); };
  const qerr = (e) => e.network ? new Error('QuickBooks only accepts sign-in from a server or the desktop app, so the browser was refused. Use the Bidally desktop app to connect QuickBooks, or use the file exports.') : e;
  Q.connect = async function () {
    const c = Q.config();
    if (!c.clientId || !c.clientSecret) throw new Error('Enter the Client ID and Client Secret of your Intuit developer app first.');
    const state = rand(12), redirect = Q.redirect();
    const url = 'https://appcenter.intuit.com/connect/oauth2?' + form({ client_id: c.clientId, response_type: 'code', scope: 'com.intuit.quickbooks.accounting', redirect_uri: redirect, state });
    const q = callback(await A.authorize(url, redirect), state);
    let r;
    try { r = await A.http(QTOKEN, { method: 'POST', headers: { Authorization: basic(), 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' }, body: form({ grant_type: 'authorization_code', code: q.get('code'), redirect_uri: redirect }) }); }
    catch (e) { throw qerr(e); }
    const j = r.json();
    if (!r.ok || !j.access_token) throw new Error('QuickBooks sign-in failed: ' + (j.error_description || j.error || r.status));
    qsave(j, { realmId: q.get('realmId') });
    try { const ci = await Q.api('/companyinfo/' + q.get('realmId')); qsave(j, { realmId: q.get('realmId'), company: ci.CompanyInfo && ci.CompanyInfo.CompanyName }); } catch (e) { console.warn(e); }
    BD.emit('apps');
    return Q.company();
  };
  Q.disconnect = async function () {
    const t = Q.token();
    if (t && t.refresh) { try { await A.http('https://developer.api.intuit.com/v2/oauth2/tokens/revoke', { method: 'POST', headers: { Authorization: basic(), 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ token: t.refresh }) }); } catch (e) { } }
    S.set('apps.qbo.token', null); BD.emit('apps');
  };
  Q.access = async function (force) {
    const t = Q.token();
    if (!Q.connected()) throw Object.assign(new Error('QuickBooks is not connected. Connect it in Apps.'), { setup: 'quickbooks' });
    if (!force && t.access && t.exp - 60000 > Date.now()) return t.access;
    let r;
    try { r = await A.http(QTOKEN, { method: 'POST', headers: { Authorization: basic(), 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' }, body: form({ grant_type: 'refresh_token', refresh_token: t.refresh }) }); }
    catch (e) { throw qerr(e); }
    const j = r.json();
    if (!r.ok || !j.access_token) { if (/invalid_grant/.test(j.error || '')) S.set('apps.qbo.token', null); throw Object.assign(new Error('QuickBooks sign-in has expired. Connect again in Apps.'), { setup: 'quickbooks' }); }
    qsave(j);
    return j.access_token;
  };
  Q.api = async function (path, opts = {}) {
    const url = qbase() + path + (path.includes('?') ? '&' : '?') + 'minorversion=73';
    const go = async force => A.http(url, { method: opts.json ? 'POST' : 'GET', headers: Object.assign({ Authorization: 'Bearer ' + await Q.access(force), Accept: 'application/json' }, opts.json ? { 'Content-Type': 'application/json' } : {}), body: opts.json ? JSON.stringify(opts.json) : undefined });
    let r;
    try { r = await go(false); if (r.status === 401) r = await go(true); } catch (e) { throw qerr(e); }
    const j = r.json();
    if (!r.ok || j.Fault) { const f = j.Fault && j.Fault.Error && j.Fault.Error[0]; throw new Error('QuickBooks: ' + (f ? (f.Detail || f.Message) : 'error ' + r.status)); }
    return j;
  };
  const qs = s => String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'");
  Q.query = async (sql) => (await Q.api('/query?query=' + encodeURIComponent(sql))).QueryResponse || {};
  const qname = s => String(s || '').replace(/[:\t\n]/g, ' ').trim().slice(0, 100);
  Q.customer = async function (bid) {
    const c = bid.client || {}, name = qname(c.company || bid.name);
    const found = (await Q.query(`select * from Customer where DisplayName = '${qs(name)}'`)).Customer;
    if (found && found.length) return found[0];
    const body = { DisplayName: name, CompanyName: name };
    if (c.email) body.PrimaryEmailAddr = { Address: c.email };
    if (c.contact) { const p = c.contact.split(/\s+/); body.GivenName = p[0].slice(0, 25); if (p.length > 1) body.FamilyName = p.slice(1).join(' ').slice(0, 25); }
    return (await Q.api('/customer', { json: body })).Customer;
  };
  /** The service item estimate lines use: the one chosen in Apps, else "Construction services" (made if missing). */
  Q.item = async function () {
    const c = Q.config();
    if (c.itemId) return { Id: c.itemId, Name: c.itemName };
    const name = 'Construction services';
    const f = (await Q.query(`select * from Item where Name = '${name}'`)).Item;
    let it = f && f[0];
    if (!it) {
      const acc = ((await Q.query("select * from Account where AccountType = 'Income' maxresults 1")).Account || [])[0];
      if (!acc) throw new Error('QuickBooks has no income account to attach the service item to. Choose an item in Apps > QuickBooks.');
      it = (await Q.api('/item', { json: { Name: name, Type: 'Service', IncomeAccountRef: { value: acc.Id } } })).Item;
    }
    S.set('apps.qbo', Object.assign(S.get('apps.qbo', {}), { itemId: it.Id, itemName: it.Name }));
    return it;
  };
  Q.items = async () => ((await Q.query("select * from Item where Type in ('Service', 'NonInventory') maxresults 200")).Item || []).map(i => ({ id: i.Id, name: i.FullyQualifiedName || i.Name }));
  /** Lines of a bid for an accounting system: one per division with markups spread in, cents that add up. */
  A.priceLines = function (est) {
    const r = BD.calc.estimate(est), total = Math.round(r.total * 100);
    const groups = Object.values(r.groups).sort((a, b) => BD.cmp(a.code, b.code)).filter(g => Math.abs(g.sell) >= 0.005);
    const lines = groups.map(g => ({ code: g.code, desc: `${g.code} ${BD.ref.divName(g.code)}`, cents: Math.round(g.sell * 100) }));
    const diff = total - lines.reduce((a, l) => a + l.cents, 0);
    if (lines.length && diff) lines[lines.length - 1].cents += diff;
    return { lines: lines.map(l => ({ code: l.code, desc: l.desc, amount: l.cents / 100 })), total: total / 100, alts: r.alts };
  };
  /** Create (or update) the QuickBooks estimate for a bid from its current estimate version. */
  Q.sendEstimate = async function (bid) {
    const est = BD.ai.currentEstimate(bid.id);
    if (!est || !(est.lines || []).length) throw new Error('This bid has no estimate yet');
    const cust = await Q.customer(bid), item = await Q.item(), pl = A.priceLines(est);
    const body = {
      CustomerRef: { value: cust.Id }, DocNumber: String(bid.number || '').slice(0, 21), TxnDate: BD.todayIso(),
      Line: pl.lines.map(l => ({ DetailType: 'SalesItemLineDetail', Amount: l.amount, Description: l.desc, SalesItemLineDetail: { ItemRef: { value: item.Id }, Qty: 1, UnitPrice: l.amount } })),
      CustomerMemo: { value: `${bid.name}${bid.location ? ' - ' + bid.location : ''}. Estimate v${est.version}.`.slice(0, 1000) },
      PrivateNote: `From Bidally ${bid.number || ''}${pl.alts.length ? '. Alternates not included: ' + pl.alts.map(a => a.name + ' ' + BD.fmt.money(a.sell)).join('; ') : ''}`.slice(0, 4000),
    };
    if (bid.client && bid.client.email) body.BillEmail = { Address: bid.client.email };
    const prev = bid.qbo && bid.qbo.estimateId;
    let saved;
    if (prev) {
      try { const cur = (await Q.api('/estimate/' + prev)).Estimate; saved = (await Q.api('/estimate', { json: Object.assign(body, { Id: cur.Id, SyncToken: cur.SyncToken, sparse: false }) })).Estimate; }
      catch (e) { if (!/not found|deleted|Object Not Found/i.test(e.message)) throw e; }
    }
    if (!saved) saved = (await Q.api('/estimate', { json: body })).Estimate;
    bid.qbo = { estimateId: saved.Id, docNumber: saved.DocNumber, total: saved.TotalAmt, at: BD.nowIso(), customer: cust.DisplayName, version: est.version };
    await BD.db.put('bids', bid);
    BD.log(bid.id, 'apps', `${prev ? 'Updated' : 'Created'} QuickBooks estimate ${saved.DocNumber || saved.Id} for ${cust.DisplayName}: ${BD.fmt.money(saved.TotalAmt != null ? saved.TotalAmt : pl.total)}`);
    return bid.qbo;
  };
  /** Vendors from the Bidally directory into QuickBooks (made when missing). */
  Q.pushVendors = async function (vendors) {
    let made = 0, linked = 0;
    for (const v of vendors) {
      const name = qname(v.company); if (!name) continue;
      const f = (await Q.query(`select * from Vendor where DisplayName = '${qs(name)}'`)).Vendor;
      let q = f && f[0];
      if (!q) {
        const c = (v.contacts || [])[0] || {}, body = { DisplayName: name, CompanyName: name };
        if (c.email || v.email) body.PrimaryEmailAddr = { Address: c.email || v.email };
        if (c.phone || v.phone) body.PrimaryPhone = { FreeFormNumber: c.phone || v.phone };
        if (v.address) body.BillAddr = { Line1: String(v.address).slice(0, 500) };
        q = (await Q.api('/vendor', { json: body })).Vendor; made++;
      } else linked++;
      v.qboId = q.Id; await BD.db.put('vendors', v);
    }
    return { made, linked };
  };
  /** Vendors in QuickBooks that are not in the directory yet, added to it. */
  Q.pullVendors = async function () {
    const list = (await Q.query('select * from Vendor where Active = true maxresults 1000')).Vendor || [];
    const have = new Set(BD.db.all('vendors').map(v => String(v.company || '').toLowerCase()));
    let n = 0;
    for (const q of list) {
      const name = q.CompanyName || q.DisplayName; if (!name || have.has(name.toLowerCase())) continue;
      await BD.db.put('vendors', { company: name, trades: [], contacts: [{ name: [q.GivenName, q.FamilyName].filter(Boolean).join(' '), email: q.PrimaryEmailAddr && q.PrimaryEmailAddr.Address || '', phone: q.PrimaryPhone && q.PrimaryPhone.FreeFormNumber || '', primary: true }], address: q.BillAddr ? [q.BillAddr.Line1, q.BillAddr.City, q.BillAddr.CountrySubDivisionCode, q.BillAddr.PostalCode].filter(Boolean).join(', ') : '', qboId: q.Id, notes: 'Imported from QuickBooks', status: 'active' });
      have.add(name.toLowerCase()); n++;
    }
    return { added: n, total: list.length };
  };
  /** QuickBooks Desktop: the estimate as an IIF import file (no connection needed). */
  Q.iif = function (bid) {
    const est = BD.ai.currentEstimate(bid.id);
    if (!est || !(est.lines || []).length) throw new Error('This bid has no estimate yet');
    const pl = A.priceLines(est), d = new Date(), date = `${d.getMonth() + 1}/${d.getDate()}/${d.getFullYear()}`;
    const cust = qname((bid.client && bid.client.company) || bid.name).replace(/\t/g, ' '), item = Q.config().itemName || 'Construction services';
    const t = s => String(s).replace(/[\t\r\n]+/g, ' ');
    const rows = ['!TRNS\tTRNSID\tTRNSTYPE\tDATE\tACCNT\tNAME\tAMOUNT\tDOCNUM\tMEMO', '!SPL\tSPLID\tTRNSTYPE\tDATE\tACCNT\tNAME\tAMOUNT\tDOCNUM\tMEMO\tINVITEM\tQNTY\tPRICE', '!ENDTRNS',
      `TRNS\t\tESTIMATE\t${date}\tEstimates\t${t(cust)}\t${pl.total.toFixed(2)}\t${t(bid.number || '')}\t${t(bid.name)}`]
      .concat(pl.lines.map(l => `SPL\t\tESTIMATE\t${date}\tEstimates\t\t${(-l.amount).toFixed(2)}\t\t${t(l.desc)}\t${t(item)}\t-1\t${l.amount.toFixed(2)}`)).concat(['ENDTRNS']);
    return rows.join('\r\n') + '\r\n';
  };
  /** The vendor directory as a CSV laid out for QuickBooks Online's vendor import. */
  Q.vendorCsv = function () {
    const rows = [['Name', 'Company', 'Email', 'Phone', 'Street', 'Note']].concat(BD.db.all('vendors').map(v => { const c = (v.contacts || [])[0] || {}; return [v.company, v.company, c.email || '', c.phone || '', v.address || '', (v.trades || []).join('; ')]; }));
    return BD.csv(rows);
  };


  // ---------------------------------------------------------------- A2Z ERP (the suite's public API)
  // A won bid goes to the suite: customer, project and estimate are made there and the ERP opens the
  // job by itself. Sending the same bid again never makes a second job.
  const E = A.erp = {};
  E.config = () => Object.assign({ url: '', autoWon: true, company: '', products: [] }, S.get('apps.erp', {}));
  const ekey = () => S.get('apps.erp.key', '');
  E.base = () => String(E.config().url || '').trim().replace(/\/+$/, '');
  E.connected = () => /^https?:\/\//.test(E.base()) && /^a2z_/.test(ekey()) && !!E.config().company;
  E.api = async function (path, opts = {}) {
    if (!/^https?:\/\//.test(E.base()) || !ekey()) throw Object.assign(new Error('Connect the ERP in Apps first.'), { setup: 'erp' });
    let r;
    try { r = await A.http(E.base() + path, { method: opts.json ? 'POST' : 'GET', headers: Object.assign({ Authorization: 'Bearer ' + ekey(), Accept: 'application/json' }, opts.json ? { 'Content-Type': 'application/json' } : {}), body: opts.json ? JSON.stringify(opts.json) : undefined }); }
    catch (e) { throw new Error('ERP: ' + e.message); }
    const j = r.json();
    if (!r.ok) {
      if (r.status === 404 && opts.missingOk) return null;
      throw new Error('ERP: ' + ((j.error && j.error.message) || 'error ' + r.status));
    }
    return j;
  };
  /** Save the address and key, then check them; the company name comes back from the ERP. */
  E.connect = async function (url, key) {
    S.set('apps.erp', Object.assign(E.config(), { url: String(url || '').trim(), company: '', products: [] }));
    S.set('apps.erp.key', String(key || '').trim());
    const j = await E.api('/v1/ping');
    S.set('apps.erp', Object.assign(E.config(), { company: (j.company && j.company.name) || 'ERP', products: j.products || [] }));
    BD.emit('apps');
    return E.config();
  };
  E.disconnect = function () { S.set('apps.erp.key', ''); S.set('apps.erp', Object.assign(E.config(), { company: '', products: [] })); BD.emit('apps'); };
  /** A bid as the ERP takes it: one line per division with markups spread in, in whole cents. */
  E.payload = function (bid) {
    const est = BD.ai.currentEstimate(bid.id);
    if (!est || !(est.lines || []).length) throw new Error('This bid has no estimate yet');
    const pl = A.priceLines(est), c = bid.client || {};
    if (!pl.lines.length) throw new Error('This bid\'s estimate has no priced lines yet');
    const clean = o => { const out = {}; for (const [k, v] of Object.entries(o)) if (v != null && String(v).trim() !== '') out[k] = String(v).trim(); return out; };
    return {
      bid: Object.assign(clean({ id: bid.id, number: bid.number, name: bid.name, location: bid.location }), { client: clean({ company: c.company, contact: c.contact, email: c.email, phone: c.phone }) }),
      estimate: { version: est.version || 1, currency: S.get('currency', 'USD'), lines: pl.lines.map(l => ({ code: l.code || null, description: l.desc, cents: Math.round(l.amount * 100) })) },
    };
  };
  const ekeep = async (bid, j, version) => {
    bid.erp = { estimateId: j.estimate_id, number: j.estimate_number || (bid.erp && bid.erp.number) || '', total: j.total_cents != null ? j.total_cents / 100 : (bid.erp && bid.erp.total), job: j.job || null, erpOn: j.erp_enabled !== false, at: (bid.erp && bid.erp.at) || BD.nowIso(), version: version || (bid.erp && bid.erp.version) };
    await BD.db.put('bids', bid);
    return bid.erp;
  };
  /** Send a won bid to the ERP. Returns {estimateId, number, total, job, erpOn}. */
  E.sendWon = async function (bid) {
    const body = E.payload(bid);
    const j = await E.api('/v1/bidally/won-bids', { json: body });
    const first = !j.already_received;
    const r = await ekeep(bid, j, body.estimate.version);
    if (first) BD.log(bid.id, 'apps', `Sent to the ERP as ${r.number}: ${BD.fmt.money(r.total)}`);
    return Object.assign({ first }, r);
  };
  /** Ask the ERP whether the job has been opened yet (it usually is within a couple of seconds). */
  E.refresh = async function (bid) {
    if (!bid.erp) return null;
    const j = await E.api('/v1/bidally/won-bids/' + encodeURIComponent(bid.id), { missingOk: true });
    if (!j) return bid.erp;
    const had = bid.erp.job && bid.erp.job.number;
    const r = await ekeep(bid, j);
    if (r.job && !had) BD.log(bid.id, 'apps', `ERP opened job ${r.job.number}`);
    return r;
  };

  // ---------------------------------------------------------------- the list shown in Apps
  A.LIST = [
    { id: 'outlook', name: 'Outlook', by: 'Microsoft 365', icon: 'mail', color: '#0f6cbd', what: 'Send invitations, proposals and document requests from your mailbox; turn bid-invitation emails into bids; put bid dates on your calendar.', connected: () => M.connected(), status: () => M.connected() ? 'Signed in as ' + ((M.account() || {}).email || 'Microsoft 365') : 'Not connected' },
    { id: 'teams', name: 'Teams', by: 'Microsoft', icon: 'chat', color: '#5b5fc7', what: 'Post new bids, status changes, wins and losses, proposals and addenda to a channel; share any bid with one click.', connected: () => T.connected(), status: () => T.connected() ? 'Posting to a channel' + (T.config().on ? '' : ' (paused)') : 'Not connected' },
    { id: 'sharepoint', name: 'SharePoint', by: 'Microsoft 365', icon: 'cloud', color: '#038387', what: 'Keep each bid\'s drawings, specs, estimate and proposal in a SharePoint library folder; bring files in from SharePoint.', connected: () => SP.ready(), status: () => SP.ready() ? `${SP.config().siteName} › ${SP.config().driveName}` : M.connected() ? 'Choose a site and library' : 'Not connected' },
    { id: 'quickbooks', name: 'QuickBooks', by: 'Intuit', icon: 'ledger', color: '#2ca01c', what: 'Send won bids to QuickBooks Online as estimates (customer made for you); sync subcontractors and suppliers as vendors; QuickBooks Desktop export.', connected: () => Q.connected(), status: () => Q.connected() ? 'Connected to ' + (Q.company() || 'QuickBooks') : 'Not connected' },
    { id: 'erp', name: 'A2Z ERP', by: 'A2Z Core', icon: 'layers', color: '#7a4a1e', what: 'Send won bids to the ERP: the customer, project and estimate are made there and the job opens by itself with a budget line per division. No retyping.', connected: () => E.connected(), status: () => E.connected() ? 'Connected to ' + E.config().company : 'Not connected' },
  ];
  A.get = id => A.LIST.find(a => a.id === id);
  A.count = () => A.LIST.filter(a => a.connected()).length;
})();
