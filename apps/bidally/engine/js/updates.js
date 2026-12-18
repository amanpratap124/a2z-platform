/* Guava PDF - updates, from the app's side.
 *
 * The shell does the work (electron/updater.cjs): it asks the firm's Studio server whether anything
 * newer has been signed by A2Z, installs the small code bundle into this user's own folder, and
 * serves it in front of the files that shipped. This file is what people see of it: a quiet word in
 * the status bar when an update is ready, Help > Check for updates, and a short note of what
 * changed. Nothing is ever installed over a document someone is working on - the new version comes
 * in on the next restart, and Restart now is a button, not a demand.
 *
 * In the browser version there is nothing to install: the page is always the current one, so the
 * dialog says so.
 */
(function () {
  const GP = window.GP, tr = GP.tr;
  const U = GP.updates = {};
  const host = () => (window.gpHost && window.gpHost.updateState ? window.gpHost : null);
  U.desktop = () => !!host();
  let last = null;

  /** Where to ask. The firm's own Studio places first: an update lives beside the rooms. */
  U.places = function () {
    const out = [];
    const add = u => { u = String(u || '').trim().replace(/\/+$/, ''); if (u && !out.includes(u)) out.push(u); };
    try { for (const s of (GP.studio && GP.studio.servers ? GP.studio.servers() : [])) add(s.base || s.url || s.addr || s); } catch (e) { }
    try { for (const s of ((window.GP_STUDIO_CONFIG || {}).servers || [])) add(s.base || s.url || s.addr); } catch (e) { }
    add(GP.settings.get('update_url', ''));
    return out;
  };

  U.auto = () => GP.settings.get('update_auto', true);
  U.setAuto = function (on) {
    GP.settings.set('update_auto', !!on);
    const h = host(); if (h) h.updateAuto(!!on);
  };

  /** Called once the app is up: tells the shell this version works, and starts the quiet checking. */
  U.start = function (app) {
    const h = host();
    if (!h) return;
    try { h.updateBooted(); } catch (e) { }
    try { h.updatePlaces(U.places()); } catch (e) { }
    try { h.updateAuto(U.auto()); } catch (e) { }
    h.onUpdateReady && h.onUpdateReady(st => { last = st; U.chip(app); if (st.ready) app.status(tr('Guava PDF {v} is ready - restart to use it').replace('{v}', st.ready.version)); });
    h.updateState().then(st => { last = st; U.chip(app); });
  };

  /** A small word in the status bar, and nothing at all when there is nothing to say. */
  U.chip = function (app) {
    const bar = app && app.root && app.root.querySelector('.statusbar');
    if (!bar) return;
    let el = bar.querySelector('.sb-update');
    const st = last;
    const show = st && (st.ready || (st.available && st.available.kind === 'full'));
    if (!show) { if (el) el.remove(); return; }
    if (!el) {
      el = document.createElement('button');
      el.className = 'sb sb-update';
      el.onclick = () => U.dialog(app);
      const anchor = bar.querySelector('.st-size') || bar.lastChild;
      bar.insertBefore(el, anchor);
    }
    el.textContent = st.ready ? tr('Update ready') : tr('Update available');
    el.title = st.ready
      ? tr('Guava PDF {v} is installed and starts with the next restart').replace('{v}', st.ready.version)
      : tr('Guava PDF {v} is out, and needs the full package').replace('{v}', st.available.version);
  };

  /** Ask now, with the button showing that something is happening. */
  U.check = async function (app, quiet) {
    const h = host();
    if (!h) { if (!quiet) U.dialog(app); return null; }
    try { h.updatePlaces(U.places()); } catch (e) { }
    if (!quiet) app.status(tr('Looking for updates...'));
    try { last = await h.updateCheck(true); } catch (e) { last = { error: String(e.message || e) }; }
    U.chip(app);
    if (!quiet) {
      if (last.ready) app.status(tr('Guava PDF {v} is ready - restart to use it').replace('{v}', last.ready.version));
      else if (last.available) app.status(tr('Guava PDF {v} is out').replace('{v}', last.available.version));
      else if (last.error) app.status(tr('Could not check for updates: {e}').replace('{e}', last.error));
      else app.status(tr('Guava PDF is up to date'));
    }
    return last;
  };

  const esc = s => GP.esc(String(s == null ? '' : s));

  U.dialog = async function (app) {
    const h = host();
    if (!h) {
      return GP.dialogs.html(tr('Updates'), `<p class="msg">${esc(tr('You are using Guava PDF in a browser, so you always have the current version - there is nothing to install. The desktop app updates itself.'))}</p>`);
    }
    let st = last || await h.updateState();
    const body = () => {
      const lines = [];
      lines.push(`<p><b>${esc(tr('This computer is running Guava PDF {v}').replace('{v}', st.running))}</b></p>`);
      if (st.ready) {
        lines.push(`<p>${esc(tr('Guava PDF {v} is installed and waiting. It starts the next time you open the app.').replace('{v}', st.ready.version))}</p>`);
        if (st.ready.notes) lines.push(`<div class="up-notes">${esc(st.ready.notes)}</div>`);
        lines.push(`<p><button type="button" class="up-restart">${esc(tr('Restart now'))}</button></p>`);
      } else if (st.available && st.available.kind === 'bundle') {
        lines.push(`<p>${esc(tr('Guava PDF {v} is out.').replace('{v}', st.available.version))}</p>`);
        if (st.available.notes) lines.push(`<div class="up-notes">${esc(st.available.notes)}</div>`);
        lines.push(`<p><button type="button" class="up-get">${esc(tr('Get it now'))}</button></p>`);
      } else if (st.available) {
        lines.push(`<p>${esc(tr('Guava PDF {v} is out, but {why}, so it comes as a full package rather than an update.').replace('{v}', st.available.version).replace('{why}', st.available.why || tr('this one is a larger change')))}</p>`);
        if (st.available.notes) lines.push(`<div class="up-notes">${esc(st.available.notes)}</div>`);
        if (st.available.page) lines.push(`<p><button type="button" class="up-page">${esc(tr('Open the download page'))}</button></p>`);
      } else if (st.checking) {
        lines.push(`<p>${esc(tr('Looking...'))}</p>`);
      } else if (st.error) {
        lines.push(`<p>${esc(tr('Guava PDF could not reach an update server.'))}</p><p class="hint">${esc(st.error)}</p>`);
      } else {
        lines.push(`<p>${esc(tr('Guava PDF is up to date.'))}</p>`);
      }
      if (st.checkedAt) lines.push(`<p class="hint">${esc(tr('Last checked {t}').replace('{t}', new Date(st.checkedAt).toLocaleString()))}${st.server ? ' · ' + esc(st.server.replace(/\/studio\/updates\/latest\.json$/, '')) : ''}</p>`);
      if (!st.places || !st.places.length) lines.push(`<p class="hint">${esc(tr('No update server is set yet. Updates come from the same place as your Studio rooms, so adding a Studio server is all it takes.'))}</p>`);
      lines.push(`<label class="up-auto"><input type="checkbox" ${U.auto() ? 'checked' : ''}> ${esc(tr('Keep Guava PDF up to date on its own'))}</label>`);
      lines.push(`<p class="hint">${esc(tr('Only updates signed by A2Z Millwork are installed, and they go into your own folder - the installed app is never written over. If an update ever misbehaves, Go back to the shipped version undoes it.'))}</p>`);
      if (st.running !== st.shippedVersion) lines.push(`<p><button type="button" class="up-revert">${esc(tr('Go back to the version that shipped ({v})').replace('{v}', st.shippedVersion))}</button></p>`);
      return lines.join('');
    };
    GP.dialogs.html(tr('Updates'), `<div class="up-body">${body()}</div>`, {
      onOpen: el => {
        const wrap = el.querySelector('.up-body');
        const redraw = () => { wrap.innerHTML = body(); wire(); };
        const wire = () => {
          const b = n => wrap.querySelector(n);
          const r = b('.up-restart'); if (r) r.onclick = () => h.updateRestart();
          const g = b('.up-get'); if (g) g.onclick = async () => { g.disabled = true; g.textContent = tr('Getting it...'); try { st = await h.updateInstall(); } catch (e) { st = Object.assign({}, st, { error: String(e.message || e), available: null }); } last = st; U.chip(app); redraw(); };
          const pp = b('.up-page'); if (pp) pp.onclick = () => GP.openExternal ? GP.openExternal(st.available.page) : window.open(st.available.page, '_blank');
          const rv = b('.up-revert'); if (rv) rv.onclick = async () => { if (await GP.dialogs.confirm(tr('Go back to the version that shipped with this app? Guava PDF restarts.'), tr('Updates'), tr('Go back'))) h.updateRevert(); };
          const au = b('.up-auto input'); if (au) au.onchange = () => U.setAuto(au.checked);
        };
        wire();
        if (!st.ready && !st.available) U.check(app, true).then(s => { if (s) { st = s; redraw(); } });
      },
    });
  };
})();
