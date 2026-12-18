/* Restore settings, and settings files.
 *
 * Everything Guava PDF remembers on this computer is kept under "guava." keys. Restore settings puts
 * the chosen groups back to how the app came (the window layout, toolbars, shortcuts, markup styles,
 * drawing aids...), after keeping a copy so "Undo last restore" can bring them back. Your license
 * and device ID are never touched. Settings can also be saved to a .guavasettings file and loaded on
 * another computer (or after a reinstall).
 *
 * If the app ever fails to start, the start-up error screen offers "Restore settings and start
 * again" (boot.mjs), which uses the same code without needing the main window. */
(function () {
  'use strict';
  const GP = window.GP, tr = (s) => (GP.tr ? GP.tr(s) : s);
  const PREFIX = 'guava.', BACKUP = 'guava_restore_backup';
  const NEVER = /^(license|license_.*|device_id)$/;          // kept whatever is chosen

  // groups of settings, by what they are about; the first match wins
  const GROUPS = [
    { id: 'layout', on: true, name: () => tr('Window layout and workspace'), desc: () => tr('Workspace, ribbon, panels open, theme, page view'),
      test: k => /^(workspace|ribbon|labels|left_open|right_open|pv_closed|page_layout|open_zoom|theme|cad_cmdline)$/.test(k) },
    { id: 'toolbars', on: true, name: () => tr('Quick Access bar and CAD toolbar'), desc: () => tr('Their buttons and where they are docked'),
      test: k => /^(qat|cadbar)_/.test(k) },
    { id: 'shortcuts', on: true, name: () => tr('Keyboard shortcuts'), desc: () => tr('Shortcuts you changed'),
      test: k => k === 'shortcuts' },
    { id: 'styles', on: true, name: () => tr('Markup styles and tool chest'), desc: () => tr('Default colors and widths of each tool, the tool chest, custom columns'),
      test: k => /^style\./.test(k) || ['tool_chest', 'chest_sets', 'chest_recent', 'chest_ui', 'custom_columns'].includes(k) },
    { id: 'cad', on: true, name: () => tr('Drawing aids and CAD'), desc: () => tr('Snaps, ortho, polar, grid, mouse, CAD command options, room settings'),
      test: k => /^(snap_|ortho$|polar|otrack$|show_grid$|grid_step$|room_|arrow_pages$|free_pan$|page_wheel$|mouse_mode$)/.test(k) || (/^cad_/.test(k) && k !== 'cad_block_library') },
    { id: 'general', on: true, name: () => tr('Preferences'), desc: () => tr('Your name, language, units, rounding, date format, export quality'),
      test: k => /^(author|language|date_format|measure_|export_)/.test(k) },
    { id: 'workspaces', on: false, name: () => tr('Your own workspaces'), desc: () => tr('Workspaces you made or changed'),
      test: k => k === 'workspaces_custom' },
    { id: 'connections', on: false, name: () => tr('AI and connections'), desc: () => tr('AI service keys, MCP, Studio server and project folder'),
      test: k => /^(ai_|mcp_|studio_)/.test(k) },
    { id: 'library', on: false, name: () => tr('Signatures, stamps and blocks'), desc: () => tr('Your saved signatures and initials, stamp images, block library'),
      test: k => /^sig\./.test(k) || ['stamp_library', 'cad_block_library'].includes(k) },
    { id: 'history', on: false, name: () => tr('Recent files'), desc: () => tr('Recently opened files and the last CAD command'),
      test: k => ['recent'].includes(k) },
  ];
  const OTHER = { id: 'other', on: true, name: () => tr('Other settings'), desc: () => '' };
  const groupOf = k => GROUPS.find(g => g.test(k)) || OTHER;

  /** Every remembered setting: [{key (without the prefix), raw}] */
  function all() {
    const out = [];
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.startsWith(PREFIX)) out.push({ key: k.slice(PREFIX.length), raw: localStorage.getItem(k) });
      }
    } catch (e) { }
    return out.filter(x => !NEVER.test(x.key));
  }
  const inGroups = (ids, list = all()) => list.filter(x => ids.includes(groupOf(x.key).id));
  /** How many settings each group holds now. */
  const counts = () => { const c = {}; for (const x of all()) { const g = groupOf(x.key).id; c[g] = (c[g] || 0) + 1; } return c; };

  /** Put the groups back to how the app came; the old values are kept for Undo. */
  function reset(ids) {
    const gone = inGroups(ids);
    try { localStorage.setItem(BACKUP, JSON.stringify({ at: new Date().toISOString(), groups: ids, data: Object.fromEntries(gone.map(x => [x.key, x.raw])) })); } catch (e) { }
    for (const x of gone) try { localStorage.removeItem(PREFIX + x.key); } catch (e) { }
    return gone.length;
  }
  const backup = () => { try { return JSON.parse(localStorage.getItem(BACKUP) || 'null'); } catch (e) { return null; } };
  /** Bring back what the last restore (or settings file) replaced. */
  function undo() {
    const b = backup(); if (!b) return 0;
    if (b.added) for (const k of b.added) try { localStorage.removeItem(PREFIX + k); } catch (e) { }
    for (const [k, v] of Object.entries(b.data || {})) try { localStorage.setItem(PREFIX + k, v); } catch (e) { }
    try { localStorage.removeItem(BACKUP); } catch (e) { }
    return Object.keys(b.data || {}).length;
  }
  /** The settings of some groups, for a file. */
  function exportData(ids) {
    const data = {};
    for (const x of inGroups(ids)) { try { data[x.key] = JSON.parse(x.raw); } catch (e) { data[x.key] = x.raw; } }
    return { app: 'Guava PDF', kind: 'settings', version: 1, exported: new Date().toISOString(), groups: ids, data };
  }
  /** Apply a settings file's values (only the chosen groups); what they replace is kept for Undo. */
  function importData(file, ids) {
    if (!file || file.kind !== 'settings' || !file.data) throw new Error(tr('This is not a Guava PDF settings file.'));
    const keys = Object.keys(file.data).filter(k => !NEVER.test(k) && ids.includes(groupOf(k).id));
    const old = {}, added = [];
    for (const k of keys) { const v = localStorage.getItem(PREFIX + k); if (v === null) added.push(k); else old[k] = v; }
    try { localStorage.setItem(BACKUP, JSON.stringify({ at: new Date().toISOString(), groups: ids, data: old, added })); } catch (e) { }
    for (const k of keys) try { localStorage.setItem(PREFIX + k, JSON.stringify(file.data[k])); } catch (e) { }
    return keys.length;
  }
  const restart = () => { setTimeout(() => location.reload(), 350); };

  // ---------------------------------------------------------------- dialogs
  /** Checkboxes for the groups; returns the box and a function giving the ticked ids. */
  function groupPicker(present, defaults) {
    const box = document.createElement('div'); box.className = 'rs-groups';
    const c = present || counts();
    for (const g of GROUPS.concat([OTHER])) {
      if (g === OTHER && !c.other) continue;
      const on = defaults ? defaults.includes(g.id) : g.on;
      const row = document.createElement('label'); row.className = 'rs-g'; row.dataset.g = g.id;
      row.innerHTML = `<input type="checkbox" ${on ? 'checked' : ''}><span><b>${GP.esc(g.name())}</b><small>${GP.esc(g.desc())}</small></span><span class="rs-n">${c[g.id] ? c[g.id] + ' ' + GP.esc(tr('changed')) : GP.esc(tr('as installed'))}</span>`;
      box.appendChild(row);
    }
    const ticked = () => [...box.querySelectorAll('.rs-g')].filter(r => r.querySelector('input').checked).map(r => r.dataset.g);
    return { box, ticked, setAll: on => box.querySelectorAll('input').forEach(i => { i.checked = on; }) };
  }

  /** Restore settings: pick what goes back to how the app came. */
  async function dialog(app) {
    const D = GP.dialogs, body = document.createElement('div'); body.className = 'rs';
    body.innerHTML = `<p class="rs-lead">${GP.esc(tr('Put Guava PDF back the way it came, all of it or part. Your documents are not touched, and your license stays as it is.'))}</p>`;
    const pick = groupPicker();
    const tools = document.createElement('div'); tools.className = 'rs-tools';
    tools.innerHTML = `<button data-p="factory">${GP.esc(tr('Choose everything (factory settings)'))}</button><button data-p="layout">${GP.esc(tr('Only the window layout'))}</button><button data-p="none">${GP.esc(tr('Clear'))}</button>`;
    tools.onclick = e => {
      const p = e.target.dataset.p; if (!p) return;
      pick.setAll(p === 'factory');
      if (p === 'layout') ['layout', 'toolbars'].forEach(id => { const r = pick.box.querySelector(`[data-g=${id}] input`); if (r) r.checked = true; });
    };
    body.append(tools, pick.box);
    const b = backup();
    const foot = document.createElement('p'); foot.className = 'rs-note';
    foot.textContent = tr('A copy of what you restore is kept: File > Settings > Undo last restore brings it back. Guava PDF starts again to apply it.');
    body.appendChild(foot);
    const r = await D.modal(tr('Restore settings'), body, [
      { label: tr('Cancel'), value: null },
      { label: tr('Restore and restart'), value: () => pick.ticked(), primary: true },
    ], { wide: true, cls: 'rs-modal' });
    if (!r) return false;
    if (!r.length) { D.toast(tr('Nothing was chosen')); return false; }
    const factory = r.length >= GROUPS.length;
    const ok = await D.confirm(factory ? tr('Restore every setting to how Guava PDF came? Guava PDF starts again.') : tr('Restore the chosen settings? Guava PDF starts again.'), tr('Restore settings'), tr('Restore and restart'));
    if (!ok) return false;
    const n = reset(r);
    GP.settings.set('restored_note', { n, at: new Date().toISOString(), groups: r });
    restart();
    return n;
  }
  async function undoDialog(app) {
    const D = GP.dialogs, b = backup();
    if (!b) { await D.alert(tr('There is no restore to undo.')); return false; }
    const ok = await D.confirm(tr('Bring back the settings as they were before {date}? Guava PDF starts again.').replace('{date}', new Date(b.at).toLocaleString()), tr('Undo last restore'), tr('Undo and restart'));
    if (!ok) return false;
    undo(); restart(); return true;
  }
  /** Save settings to a file. AI keys and tokens only when asked. */
  async function exportDialog(app) {
    const D = GP.dialogs, body = document.createElement('div'); body.className = 'rs';
    body.innerHTML = `<p class="rs-lead">${GP.esc(tr('Save your settings to a file, to keep as a backup or to set up Guava PDF the same way on another computer.'))}</p>`;
    const pick = groupPicker(null, ['layout', 'toolbars', 'shortcuts', 'styles', 'cad', 'general', 'workspaces', 'library', 'other']);
    body.appendChild(pick.box);
    body.insertAdjacentHTML('beforeend', `<p class="rs-note">${GP.esc(tr('"AI and connections" holds service keys and access tokens: tick it only for a file you keep safe.'))}</p>`);
    const ids = await D.modal(tr('Save settings to a file'), body, [{ label: tr('Cancel'), value: null }, { label: tr('Save file'), value: () => pick.ticked(), primary: true }], { wide: true, cls: 'rs-modal' });
    if (!ids || !ids.length) return false;
    const data = exportData(ids);
    const name = 'Guava PDF settings ' + new Date().toISOString().slice(0, 10) + '.guavasettings';
    GP.download(JSON.stringify(data, null, 1), name, 'application/json');
    D.toast(tr('Settings saved: {n}').replace('{n}', Object.keys(data.data).length));
    return data;
  }
  async function importDialog(app, given) {
    const D = GP.dialogs;
    let file = given;
    if (!file) {
      const fl = await GP.pickFiles('.guavasettings,.json,application/json');
      if (!fl.length) return false;
      try { file = JSON.parse(new TextDecoder().decode(await GP.readFile(fl[0]))); } catch (e) { await D.alert(tr('This is not a Guava PDF settings file.')); return false; }
    }
    if (!file || file.kind !== 'settings' || !file.data) { await D.alert(tr('This is not a Guava PDF settings file.')); return false; }
    const present = {};
    for (const k of Object.keys(file.data)) { if (NEVER.test(k)) continue; const g = groupOf(k).id; present[g] = (present[g] || 0) + 1; }
    const body = document.createElement('div'); body.className = 'rs';
    body.innerHTML = `<p class="rs-lead">${GP.esc(tr('Settings saved on {date}. Choose what to load; it replaces what you have now (Undo last restore brings it back).').replace('{date}', new Date(file.exported || Date.now()).toLocaleDateString()))}</p>`;
    const pick = groupPicker(present, Object.keys(present));
    pick.box.querySelectorAll('.rs-g').forEach(r => { if (!present[r.dataset.g]) r.remove(); else r.querySelector('.rs-n').textContent = present[r.dataset.g] + ' ' + tr('in the file'); });
    body.appendChild(pick.box);
    const ids = await D.modal(tr('Load settings from a file'), body, [{ label: tr('Cancel'), value: null }, { label: tr('Load and restart'), value: () => pick.ticked(), primary: true }], { wide: true, cls: 'rs-modal' });
    if (!ids || !ids.length) return false;
    const n = importData(file, ids);
    restart();
    return n;
  }
  /** After a restart from a restore, say what happened. */
  function announce() {
    const note = GP.settings.get('restored_note', null);
    if (!note) return;
    GP.settings.remove('restored_note');
    setTimeout(() => GP.dialogs && GP.dialogs.toast(tr('Settings restored ({n}). File > Settings > Undo last restore brings them back.').replace('{n}', note.n)), 600);
  }
  /** The safe reset used by the start-up error screen. */
  const safeReset = () => reset(GROUPS.filter(g => g.on).map(g => g.id).concat(['other']));

  GP.restore = { GROUPS, groupOf, all, counts, reset, undo, backup, exportData, importData, dialog, undoDialog, exportDialog, importDialog, announce, safeReset };
})();
