/* Your own workspaces: set up the window the way you work and keep it.
 *
 * Opened from the workspace switcher ("Customize this workspace...", "New workspace from this
 * layout...") or View > Workspace. Choose which ribbon tabs show, in what order, and which panels on
 * each; whether the CAD toolbar, command line and side panels are open; ribbon or single toolbar,
 * labels, theme; and optionally your Quick Access bar and CAD toolbar buttons. Saved in the settings
 * (and in settings files), listed in the switcher under "Your workspaces". A changed built-in
 * workspace can go back to how it came with "Reset to original". */
(function () {
  'use strict';
  const GP = window.GP, tr = GP.tr;
  const R = () => GP.ribbon;
  const ICONS = ['workspace', 'comment', 'm_area', 'c_pline', 'edittext', 'studio', 'cm_layers', 'm_room', 'stamp', 'signature', 'compare', 'cm_block'];

  /** The window as it is now, as workspace settings. */
  function current(app) {
    const w = R().wsById(app.workspace);
    return {
      tabs: w.tabs ? w.tabs.slice() : R().tabs().map(t => t.id), hide: (w.hide || []).slice(),
      cadbar: !!(app.cadBar && app.cadBar.shown), cmdline: !!(app.cad && app.cad.shown),
      left: app.left.hidden ? false : (app.leftTab || 'thumbs'), right: app.right.hidden ? false : (app.rightTab || 'props'),
      ribbon: app.ribbonMode, labels: app.labels, theme: app.theme || 'system',
      qat: app.quick ? app.quick.items.slice() : null, cadbarItems: app.cadBar ? app.cadBar.items.slice() : null,
    };
  }

  async function open(app, mode = 'edit') {
    const base = R().wsById(app.workspace), isNew = mode === 'new' || base.id === 'all';
    const now = current(app);
    // what the form starts with: a new one from the window as it is; an edit from the workspace
    const st = isNew ? Object.assign({ name: '', desc: '', icon: 'workspace' }, now, { bars: true })
      : Object.assign({}, now, {
        name: R().nameOf(base), desc: R().descOf(base), icon: base.icon || 'workspace',
        tabs: base.tabs ? base.tabs.slice() : now.tabs, hide: (base.hide || []).slice(),
        cadbar: base.cadbar != null ? base.cadbar : now.cadbar, cmdline: base.cmdline != null ? base.cmdline : now.cmdline,
        left: base.left === true ? (app.leftTab || 'thumbs') : base.left != null ? base.left : now.left,
        right: base.right != null ? base.right : now.right,
        ribbon: base.ribbon != null ? base.ribbon : now.ribbon, labels: base.labels != null ? base.labels : now.labels,
        theme: base.theme || 'keep', bars: !!(base.qat || base.cadbarItems),
      });
    if (isNew && st.theme) st.theme = 'keep';
    const all = R().tabs();
    // tabs in the workspace's order first, then the others (unticked)
    const order = st.tabs.concat(all.map(t => t.id).filter(id => !st.tabs.includes(id)));
    const on = new Set(st.tabs), hide = new Set(st.hide);

    const body = document.createElement('div'); body.className = 'wse';
    const seg = (key, opts, val) => `<div class="pv-seg wse-seg" data-k="${key}">${opts.map(([v, l]) => `<button type="button" data-v="${v}" class="${String(v) === String(val) ? 'on' : ''}">${GP.esc(l)}</button>`).join('')}</div>`;
    body.innerHTML = `
      <div class="wse-col">
        <label class="wse-f"><span>${GP.esc(tr('Name'))}</span><input type="text" data-k="name" value="${GP.esc(st.name)}" placeholder="${GP.esc(tr('For example: Shop drawings review'))}"></label>
        <label class="wse-f"><span>${GP.esc(tr('Description'))}</span><input type="text" data-k="desc" value="${GP.esc(st.desc)}" placeholder="${GP.esc(tr('What it is for (optional)'))}"></label>
        <div class="wse-f"><span>${GP.esc(tr('Icon'))}</span><div class="wse-icons">${ICONS.map(i => `<button type="button" data-ic="${i}" class="${i === st.icon ? 'on' : ''}">${GP.icon(i, 18)}</button>`).join('')}</div></div>
        <h4>${GP.esc(tr('Ribbon tabs and panels'))}</h4>
        <p class="wse-hint">${GP.esc(tr('Tick the tabs to show; drag them, or use the arrows, to put them in order. Open a tab to choose its panels.'))}</p>
        <div class="wse-tabs"></div>
      </div>
      <div class="wse-col">
        <h4>${GP.esc(tr('Window'))}</h4>
        <div class="wse-grid">
          <span>${GP.esc(tr('CAD toolbar'))}</span>${seg('cadbar', [[true, tr('Show')], [false, tr('Hide')]], st.cadbar)}
          <span>${GP.esc(tr('Command line'))}</span>${seg('cmdline', [[true, tr('Show')], [false, tr('Hide')]], st.cmdline)}
          <span>${GP.esc(tr('Left panel'))}</span>${seg('left', [['thumbs', tr('Pages')], ['bookmarks', tr('Bookmarks')], ['layers', tr('Layers')], [false, tr('Closed')]], st.left)}
          <span>${GP.esc(tr('Right panel'))}</span>${seg('right', [['props', tr('Properties')], ['chest', tr('Tool chest')], ['studio', tr('Studio')], [false, tr('Closed')]], st.right)}
          <span>${GP.esc(tr('Commands'))}</span>${seg('ribbon', [[true, tr('Ribbon')], [false, tr('Single toolbar')]], st.ribbon)}
          <span>${GP.esc(tr('Button labels'))}</span>${seg('labels', [[true, tr('Show')], [false, tr('Icons only')]], st.labels)}
          <span>${GP.esc(tr('Theme'))}</span>${seg('theme', [['keep', tr('Keep mine')], ['light', tr('Light')], ['dark', tr('Dark')], ['system', tr('Match the system')]], st.theme)}
        </div>
        <label class="wse-check"><input type="checkbox" data-k="bars" ${st.bars ? 'checked' : ''}><span><b>${GP.esc(tr('Keep my Quick Access bar and CAD toolbar buttons with it'))}</b><small>${GP.esc(tr('Switching to this workspace puts these buttons back'))}</small></span></label>
        <div class="wse-preview"><span class="wse-pt">${GP.esc(tr('Tabs shown'))}</span><div class="wse-chips"></div></div>
      </div>`;
    const tabsBox = body.querySelector('.wse-tabs'), chips = body.querySelector('.wse-chips');
    const paintChips = () => { chips.innerHTML = order.filter(id => on.has(id)).map(id => `<span>${GP.esc(all.find(t => t.id === id).title)}</span>`).join('') || `<em>${GP.esc(tr('None: Home is shown'))}</em>`; };
    const paintTabs = () => {
      tabsBox.innerHTML = '';
      order.forEach((id, k) => {
        const t = all.find(x => x.id === id);
        const row = document.createElement('div'); row.className = 'wse-tab' + (on.has(id) ? '' : ' off'); row.dataset.tab = id; row.draggable = true;
        const nPanels = t.panels.length, nShown = t.panels.filter(p => !hide.has(R().panelKey(id, p))).length;
        row.innerHTML = `<span class="wse-grip" title="${GP.esc(tr('Drag to reorder'))}"></span><input type="checkbox" class="tab-on" ${on.has(id) ? 'checked' : ''}><b>${GP.esc(t.title)}</b><span class="wse-n">${nShown}/${nPanels} ${GP.esc(tr('panels'))}</span><button type="button" class="up" title="${GP.esc(tr('Move up'))}">${GP.icon('collapse', 14)}</button><button type="button" class="dn" title="${GP.esc(tr('Move down'))}">${GP.icon('expand', 14)}</button><button type="button" class="pn" title="${GP.esc(tr('Choose panels'))}">${GP.icon('settings', 14)}</button>
          <div class="wse-panels" hidden>${t.panels.map(p => { const pk = R().panelKey(id, p); return `<label><input type="checkbox" data-p="${GP.esc(pk)}" ${hide.has(pk) ? '' : 'checked'}> ${GP.esc(p[0])}</label>`; }).join('')}</div>`;
        row.querySelector('input').onchange = e => { if (e.target.checked) on.add(id); else on.delete(id); row.classList.toggle('off', !e.target.checked); paintChips(); };
        row.querySelector('.up').onclick = () => { if (k > 0) { [order[k - 1], order[k]] = [order[k], order[k - 1]]; paintTabs(); } };
        row.querySelector('.dn').onclick = () => { if (k < order.length - 1) { [order[k + 1], order[k]] = [order[k], order[k + 1]]; paintTabs(); } };
        row.querySelector('.pn').onclick = () => { const p = row.querySelector('.wse-panels'); p.hidden = !p.hidden; row.classList.toggle('open', !p.hidden); };
        row.querySelectorAll('[data-p]').forEach(c => c.onchange = () => { if (c.checked) hide.delete(c.dataset.p); else hide.add(c.dataset.p); row.querySelector('.wse-n').textContent = `${t.panels.filter(p => !hide.has(R().panelKey(id, p))).length}/${nPanels} ${tr('panels')}`; });
        row.addEventListener('dragstart', e => { e.dataTransfer.setData('text/plain', id); row.classList.add('dragging'); });
        row.addEventListener('dragend', () => row.classList.remove('dragging'));
        row.addEventListener('dragover', e => e.preventDefault());
        row.addEventListener('drop', e => { e.preventDefault(); const from = order.indexOf(e.dataTransfer.getData('text/plain')); if (from < 0 || from === k) return; const [x] = order.splice(from, 1); order.splice(k, 0, x); paintTabs(); });
        tabsBox.appendChild(row);
      });
      paintChips();
    };
    paintTabs();
    body.querySelectorAll('.wse-seg').forEach(s => s.onclick = e => { const b = e.target.closest('button'); if (!b) return; s.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b)); });
    body.querySelector('.wse-icons').onclick = e => { const b = e.target.closest('button'); if (!b) return; body.querySelectorAll('.wse-icons button').forEach(x => x.classList.toggle('on', x === b)); };
    const val = k => { const b = body.querySelector(`.wse-seg[data-k=${k}] button.on`); if (!b) return null; const v = b.dataset.v; return v === 'true' ? true : v === 'false' ? false : v; };
    const read = () => {
      const name = body.querySelector('[data-k=name]').value.trim();
      if (!name) { const i = body.querySelector('[data-k=name]'); i.classList.add('bad'); i.focus(); setTimeout(() => i.classList.remove('bad'), 1200); return undefined; }
      const bars = body.querySelector('[data-k=bars]').checked;
      const theme = val('theme');
      return {
        name, desc: body.querySelector('[data-k=desc]').value.trim(), icon: (body.querySelector('.wse-icons button.on') || {}).dataset ? body.querySelector('.wse-icons button.on').dataset.ic : 'workspace',
        tabs: order.filter(id => on.has(id)), hide: [...hide].filter(pk => on.has(pk.split('/')[0])),
        cadbar: val('cadbar'), cmdline: val('cmdline'), left: val('left'), right: val('right'), ribbon: val('ribbon'), labels: val('labels'),
        theme: theme === 'keep' ? null : theme,
        qat: bars && app.quick ? app.quick.items.slice() : null, cadbarItems: bars && app.cadBar ? app.cadBar.items.slice() : null,
      };
    };
    const buttons = [{ label: tr('Cancel'), value: null }];
    if (!isNew && base.builtin && base.edited) buttons.push({ label: tr('Reset to original'), value: 'reset' });
    if (!isNew && !base.builtin) buttons.push({ label: tr('Delete'), value: 'delete' });
    if (!isNew) buttons.push({ label: tr('Save as new...'), value: () => { const r = read(); return r && Object.assign(r, { asNew: true }); }, keepOpen: true });
    buttons.push({ label: isNew ? tr('Create workspace') : tr('Save'), value: () => read(), primary: true, keepOpen: true });
    const title = isNew ? tr('New workspace') : tr('Customize workspace: {name}').replace('{name}', R().nameOf(base));
    const r = await GP.dialogs.modal(title, body, buttons, { wide: true, cls: 'wse-modal' });
    if (!r) return null;
    let list = GP.settings.get('workspaces_custom', []);
    if (r === 'reset' || r === 'delete') {
      if (r === 'delete' && !(await GP.dialogs.confirm(tr('Delete the workspace "{name}"?').replace('{name}', R().nameOf(base)), tr('Delete'), tr('Delete')))) return null;
      list = list.filter(x => x.id !== base.id);
      GP.settings.set('workspaces_custom', list);
      after(app, r === 'delete' ? 'all' : base.id);
      GP.dialogs.toast(r === 'delete' ? tr('Workspace deleted') : tr('Workspace reset to how it came'));
      return r;
    }
    let id;
    if (isNew || r.asNew) {
      id = 'u' + Date.now().toString(36);
      if (r.asNew && r.name === R().nameOf(base)) r.name += ' (2)';
      delete r.asNew;
      list.push(Object.assign({ id }, r));
    } else {
      id = base.id;
      const i = list.findIndex(x => x.id === id), rec = Object.assign({ id }, r);
      if (base.builtin) { rec.base = id; delete rec.name; delete rec.desc; const orig = R().WORKSPACES.find(w => w.id === id) || base; if (r.name !== R().nameOf(orig)) rec.name = r.name; if (r.desc && r.desc !== R().descOf(orig)) rec.desc = r.desc; }
      if (i >= 0) list[i] = rec; else list.push(rec);
    }
    GP.settings.set('workspaces_custom', list);
    after(app, id);
    GP.dialogs.toast(tr('Workspace saved'));
    return id;
  }
  /** Bring the menus, switcher and start page up to date, and switch. */
  function after(app, id) {
    R().ensureActions(app);
    app.buildMenus();
    R().apply(app, id, true);
    if (app.welcome) { app.welcome.remove(); app.welcome = null; if (!app.docs.length) app.showWelcome(); }
  }
  GP.wsEditor = { open, current };
})();
