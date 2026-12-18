/* Customizing every command and tool.
 *
 * Commands: every command that asks its questions in a dialog gets, at the foot of that dialog,
 *   - Presets: save the settings under a name, pick a saved set, delete one;
 *   - Defaults: put the factory settings back;
 *   - "Don't ask next time": the command then runs straight away with these settings (hold Shift
 *     while choosing the command, or use Command settings, to see the dialog again).
 * The settings last used are filled in next time (Preferences: "Remember the settings of each
 * command"). Right-click any button on the ribbon for: Command settings, Tool settings, a keyboard
 * shortcut, the Quick Access bar.
 *
 * Tools: Tool settings for any tool - its look (every property it has), what happens after drawing
 * (stay on the tool or go back to Select, select the new markup, a layer, a status, a comment to start
 * with) and named presets of its look.
 *
 * Customize (File > Preferences > Customize commands and tools): every command and tool changed so
 * far, to edit or reset; and a profile - export all of it (looks, command settings, tool settings,
 * shortcuts, Quick Access bar, workspaces, tool chest) to a file and import it on another computer,
 * so a whole office can work the same way. */
(function () {
  'use strict';
  const GP = window.GP, tr = GP.tr, S = GP.settings;
  const D = () => GP.dialogs;
  const C = GP.custom = {};
  const esc = s => GP.esc(s);

  // ---------------------------------------------------------------- the command being run
  let current = null, shiftAt = 0;
  C.current = () => current;
  /** app.run calls this: the command id is known to its dialogs until it finishes. */
  C.begin = function (id) {
    const prev = current; current = id;
    return () => { if (current === id) current = prev; };
  };
  // Shift held while choosing a command: show its dialog even if it is set not to ask
  for (const ev of ['pointerdown', 'keydown', 'click']) window.addEventListener(ev, e => { if (e.shiftKey) shiftAt = Date.now(); }, true);
  const forceAsk = () => Date.now() - shiftAt < 1500 || C._ask;

  // ---------------------------------------------------------------- stored command settings
  const KEY = 'cmdset';
  const all = () => S.get(KEY, {}) || {};
  const put = (k, v) => { const a = all(); if (v) a[k] = v; else delete a[k]; S.set(KEY, a); };
  C.settingsOf = cmd => Object.entries(all()).filter(([k]) => k.split('::')[0] === cmd).map(([k, v]) => Object.assign({ key: k }, v));
  const DATA = f => f && f.key && f.type !== 'html' && f.type !== 'file' && f.type !== 'password';
  const plainField = f => ({ key: f.key, label: f.label, type: f.type || 'text', options: f.options ? f.options.map(o => Array.isArray(o) ? [o[0], String(o[1])] : [o, String(o)]) : undefined, min: f.min, max: f.max, step: f.step, unit: f.unit, rows: f.rows });
  const valueOk = (f, v) => {
    if (v === undefined) return false;
    if (f.type === 'select') return (f.options || []).some(o => String(Array.isArray(o) ? o[0] : o) === String(v));
    if (f.type === 'checkbox') return typeof v === 'boolean';
    if (f.type === 'number' || f.type === 'range') return v === null || typeof v === 'number';
    return typeof v === 'string';
  };

  /** D.form for a command's dialog: filled with the settings last used, a bar of presets at its foot,
   *  and skipped entirely when set not to ask. */
  C.form = async function (base, title, fields, opts = {}) {
    const cmd = current;
    if (!cmd || opts.noCustom || !Array.isArray(fields) || !fields.some(DATA) || fields.some(f => f && (f.type === 'file' || f.type === 'password'))) return base(title, fields, opts);
    const key = cmd + '::' + String(title || '');
    const st = all()[key] || {};
    const data = fields.filter(DATA);
    const factory = {};
    data.forEach(f => { factory[f.key] = f.type === 'checkbox' ? !!f.value : (f.type === 'number' || f.type === 'range') ? (f.value === '' || f.value == null ? null : +f.value) : (f.value == null ? '' : f.value); });
    const remember = S.get('cmd_remember', true);
    const use = Object.assign({}, factory);
    if (remember && st.last) data.forEach(f => { if (valueOk(f, st.last[f.key])) use[f.key] = st.last[f.key]; });
    // set not to ask: straight on with the kept settings
    if (st.skip && st.last && !forceAsk()) {
      D().toast(tr('{c}: used your saved settings (hold Shift to see them)').replace('{c}', String(title || '').replace(/\.\.\.$/, '')), 2200);
      return Object.assign({}, use);
    }
    const shown = fields.map(f => DATA(f) && f.key in use ? Object.assign({}, f, { value: use[f.key] }) : f);
    const presets = st.presets || {};
    const bar = `<div class="cs-bar">
      <select class="cs-preset" title="${esc(tr('Saved settings'))}"><option value="">${esc(tr('Presets'))}</option>${Object.keys(presets).sort().map(n => `<option value="${esc(n)}">${esc(n)}</option>`).join('')}</select>
      <button type="button" class="cs-save" title="${esc(tr('Keep these settings under a name'))}">${esc(tr('Save preset...'))}</button>
      <button type="button" class="cs-del" title="${esc(tr('Delete the chosen preset'))}">${esc(tr('Delete'))}</button>
      <button type="button" class="cs-reset" title="${esc(tr('Put the factory settings back'))}">${esc(tr('Defaults'))}</button>
      <label class="cs-skip"><input type="checkbox" ${st.skip ? 'checked' : ''}><span>${esc(tr("Don't ask next time - use these settings"))}</span></label></div>`;
    let body = null;
    const setValues = vals => {
      body.querySelectorAll('[data-key]').forEach(el => {
        const k = el.dataset.key; if (!(k in vals)) return;
        if (el.type === 'checkbox') el.checked = !!vals[k]; else el.value = vals[k] == null ? '' : vals[k];
        el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true }));
      });
    };
    const read = () => {
      const out = {};
      body.querySelectorAll('[data-key]').forEach(el => {
        const k = el.dataset.key, f = data.find(x => x.key === k); if (!f) return;
        out[k] = el.type === 'checkbox' ? el.checked : (el.type === 'number' || el.type === 'range') ? (el.value === '' ? null : parseFloat(el.value)) : el.value;
      });
      return out;
    };
    const onOpen = (el, close) => {
      body = el;
      const b = el.querySelector('.cs-bar');
      const sel = b.querySelector('.cs-preset');
      sel.onchange = () => { const p = (all()[key] || {}).presets || {}; if (p[sel.value]) setValues(p[sel.value]); };
      b.querySelector('.cs-save').onclick = async () => {
        const name = await D().form(tr('Save preset'), [{ key: 'n', label: tr('Name of these settings'), value: sel.value || '' }], { noCustom: true });
        if (!name || !name.n || !name.n.trim()) return;
        const n = name.n.trim(), s2 = all()[key] || {};
        s2.presets = Object.assign({}, s2.presets || {}, { [n]: read() }); s2.fields = data.map(plainField); s2.title = title; s2.cmd = cmd;
        put(key, s2);
        if (![...sel.options].some(o => o.value === n)) sel.insertAdjacentHTML('beforeend', `<option value="${esc(n)}">${esc(n)}</option>`);
        sel.value = n;
        D().toast(tr('Preset saved: {n}').replace('{n}', n));
      };
      b.querySelector('.cs-del').onclick = () => {
        if (!sel.value) return;
        const s2 = all()[key] || {}; if (s2.presets) delete s2.presets[sel.value]; put(key, s2);
        sel.querySelector(`option[value="${CSS.escape(sel.value)}"]`).remove(); sel.value = '';
      };
      b.querySelector('.cs-reset').onclick = () => setValues(factory);
      if (opts.onOpen) opts.onOpen(el, close);
    };
    const r = await base(title, shown.concat([{ type: 'html', html: bar, full: true }]), Object.assign({}, opts, { onOpen }));
    if (r && body) {
      const s2 = all()[key] || {};
      const last = {}; data.forEach(f => { if (f.key in r) last[f.key] = r[f.key]; });
      s2.last = last; s2.fields = data.map(plainField); s2.title = title; s2.cmd = cmd;
      s2.skip = !!body.querySelector('.cs-skip input').checked;
      put(key, s2);
    }
    return r;
  };

  /** Edit a command's kept settings without running it. */
  C.editCommand = async function (app, cmd) {
    const list = C.settingsOf(cmd);
    const a = app.actions[cmd];
    if (!list.length) {
      return D().alert(tr('"{c}" has no settings kept yet. Run it once: its dialog then offers presets and "Don\'t ask next time", and its settings are kept here.').replace('{c}', a ? String(a.label).replace(/\.\.\.$/, '') : cmd), tr('Command settings'));
    }
    for (const s of list) {
      const fields = (s.fields || []).map(f => Object.assign({}, f, { value: s.last && f.key in s.last ? s.last[f.key] : (f.type === 'checkbox' ? false : '') }));
      fields.push({ key: '__skip', label: tr("Don't ask - use these settings straight away"), type: 'checkbox', value: !!s.skip });
      if (s.presets && Object.keys(s.presets).length) fields.push({ type: 'html', html: `<p class="hint">${esc(tr('Presets: {list}').replace('{list}', Object.keys(s.presets).join(', ')))}</p>` });
      const r = await D().form(tr('Settings: {t}').replace('{t}', s.title || cmd), fields, { noCustom: true, ok: tr('Save') });
      if (!r) return;
      const s2 = all()[s.key] || {};
      s2.skip = !!r.__skip; delete r.__skip; s2.last = r;
      put(s.key, s2);
    }
    D().toast(tr('Settings saved'));
  };
  C.resetCommand = cmd => { for (const s of C.settingsOf(cmd)) put(s.key, null); };

  // ---------------------------------------------------------------- tools
  const TKEY = 'toolset';
  const tools = () => S.get(TKEY, {}) || {};
  C.toolBehaviour = t => (tools()[t] || {});
  const kindOf = t => ({ redactbox: 'redact' }[t] || t);
  const PROP_LABEL = {
    stroke: 'Line colour', fill: 'Fill colour', width: 'Line width', opacity: 'Opacity', fontsize: 'Font size', font: 'Font', text_color: 'Text colour',
    cloud: 'Cloudy border', dash: 'Dashes', label: 'Label', shape: 'Shape', size: 'Size', showName: 'Show the name', arrow: 'Arrowhead', head: 'Arrowhead',
    char: 'Letter or code in the marker', segs: 'Label every segment with its length',
    align: 'Alignment', bold: 'Bold', italic: 'Italic', lineHeight: 'Line spacing', padding: 'Padding', radius: 'Corner radius',
  };
  const FONTS = ['Helvetica', 'Times', 'Courier'];
  function styleFields(kind, st) {
    const d = (GP.annotations.DEFAULTS || {})[kind] || {};
    const out = [];
    for (const k of Object.keys(d)) {
      const v = k in st ? st[k] : d[k], dv = d[k];
      const label = tr(PROP_LABEL[k] || k.replace(/_/g, ' ').replace(/^./, c => c.toUpperCase()));
      const isColour = /colou?r|stroke|fill/.test(k) && (typeof dv === 'string' || dv === null) && (dv === null || /^#/.test(dv));
      if (isColour) {
        out.push({ key: 's_' + k, label, type: 'color', value: v || '#ffffff' });
        out.push({ key: 'n_' + k, label: tr('No {x}').replace('{x}', label.toLowerCase()), type: 'checkbox', value: v == null });
      } else if (k === 'font') out.push({ key: 's_' + k, label, type: 'select', options: FONTS, value: v || 'Helvetica' });
      else if (k === 'symd' && kind === 'm_count') continue;         // the symbol's drawing follows its name
      else if (k === 'shape' && kind === 'm_count' && GP.takeoff) {
        const T = GP.takeoff, cats = T.CATS().concat([['custom', tr('Your own symbols')]]);
        const opts = T.BASIC().map(([id, nm]) => [id, nm]).concat([['char', tr('Letter only')]]);
        for (const [cat, title] of cats) for (const sy of T.all().filter(x => x.cat === cat)) opts.push(['sym:' + sy.id, title + ': ' + T.nameOf(sy)]);
        out.push({ key: 's_' + k, label: tr('Marker'), type: 'select', options: opts, value: v || 'check' });
      }
      else if (typeof dv === 'boolean') out.push({ key: 's_' + k, label, type: 'checkbox', value: !!v });
      else if (typeof dv === 'number') out.push({ key: 's_' + k, label, type: 'number', step: k === 'opacity' ? 0.05 : 0.5, min: 0, max: k === 'opacity' ? 1 : undefined, value: v });
      else if (typeof dv === 'string' || dv == null) out.push({ key: 's_' + k, label, type: 'text', value: v == null ? '' : v });
    }
    return out;
  }
  function readStyle(kind, r) {
    const d = (GP.annotations.DEFAULTS || {})[kind] || {}, st = {};
    for (const k of Object.keys(d)) {
      if (('n_' + k) in r) { st[k] = r['n_' + k] ? null : r['s_' + k]; continue; }
      if (!(('s_' + k) in r)) continue;
      const v = r['s_' + k];
      st[k] = typeof d[k] === 'number' ? (v == null || isNaN(v) ? d[k] : +v) : v;
    }
    // a count marker keeps its symbol's drawing with it, so the symbol travels with the markup
    if (kind === 'm_count' && GP.takeoff) st.symd = GP.takeoff.symdFor(st.shape);
    return st;
  }
  /** Tool settings: its look, what happens after drawing, and presets of its look. */
  C.toolSettings = async function (app, tool) {
    const kind = kindOf(tool), A = GP.annotations;
    const label = app.toolLabel ? app.toolLabel(tool) : tool;
    const hasStyle = Object.keys((A.DEFAULTS || {})[kind] || {}).length > 0;
    const beh = Object.assign({ after: 'stay', select: false, layer: '', status: '', comment: '' }, C.toolBehaviour(tool));
    const doc = app.doc();
    const layers = doc && doc.cad && doc.cad.layers ? doc.cad.layers.map(l => l.name) : [];
    const presets = S.get('tool_presets.' + kind, {}) || {};
    const fields = [];
    if (hasStyle) fields.push({ type: 'html', html: `<h4 class="cs-h">${esc(tr('Look'))}</h4>` }, ...styleFields(kind, A.style(kind)));
    fields.push({ type: 'html', html: `<h4 class="cs-h">${esc(tr('After drawing'))}</h4>` },
      { key: 'after', label: tr('Then'), type: 'select', value: beh.after, options: [['stay', tr('Stay on this tool (draw another)')], ['select', tr('Go back to Select')]] },
      { key: 'select', label: tr('Select the new markup'), type: 'checkbox', value: !!beh.select },
      { key: 'layer', label: tr('Put it on layer'), type: 'select', value: beh.layer || '', options: [['', tr('(the current layer)')]].concat(layers.map(n => [n, n])).concat(beh.layer && !layers.includes(beh.layer) ? [[beh.layer, beh.layer]] : []) },
      { key: 'layerNew', label: tr('or a new layer named'), type: 'text', value: '' },
      { key: 'status', label: tr('Status'), type: 'select', value: beh.status || '', options: [['', tr('(none)')]].concat((GP.panels && GP.panels.STATUSES || ['Accepted', 'Rejected', 'Cancelled', 'Completed', 'None']).map(s => [s, s])) },
      { key: 'comment', label: tr('Comment to start with'), type: 'text', value: beh.comment || '' },
      { key: 'seq', label: tr('Number with'), type: 'select', value: beh.seq || '', options: [['', tr('(no numbering)')]].concat(GP.seq ? GP.seq.list().map(s => [s.id, s.name + '  (' + tr('next: {n}').replace('{n}', GP.seq.peek(s.id)) + ')']) : []) },
      { type: 'html', html: `<button type="button" class="cs-seqs">${esc(tr('Sequences...'))}</button>` });
    if (hasStyle) fields.push({ type: 'html', html: `<h4 class="cs-h">${esc(tr('Presets of its look'))}</h4><div class="cs-tp"><select class="cs-tp-sel"><option value="">${esc(tr('Choose a preset...'))}</option>${Object.keys(presets).sort().map(n => `<option>${esc(n)}</option>`).join('')}</select>
        <button type="button" class="cs-tp-save">${esc(tr('Save the look as...'))}</button><button type="button" class="cs-tp-del">${esc(tr('Delete'))}</button><button type="button" class="cs-tp-reset">${esc(tr('Factory look'))}</button></div>` });
    let bodyEl = null;
    const setLook = st => {
      for (const [k, v] of Object.entries(st)) {
        const s = bodyEl.querySelector(`[data-key="s_${k}"]`), n = bodyEl.querySelector(`[data-key="n_${k}"]`);
        if (n) n.checked = v == null;
        if (s) { if (s.type === 'checkbox') s.checked = !!v; else if (v != null) s.value = v; }
      }
    };
    const collect = () => { const r = {}; bodyEl.querySelectorAll('[data-key]').forEach(el => { r[el.dataset.key] = el.type === 'checkbox' ? el.checked : el.type === 'number' ? (el.value === '' ? null : parseFloat(el.value)) : el.value; }); return r; };
    const r = await D().form(tr('Tool settings: {t}').replace('{t}', label), fields, { noCustom: true, ok: tr('Save'), wide: true, onOpen: el => {
      bodyEl = el;
      const sq = el.querySelector('.cs-seqs');
      if (sq) sq.onclick = async () => {
        await GP.seq.manage(app);
        const s = el.querySelector('[data-key="seq"]'), cur = s.value;
        s.innerHTML = `<option value="">${esc(tr('(no numbering)'))}</option>` + GP.seq.list().map(q => `<option value="${esc(q.id)}">${esc(q.name + '  (' + tr('next: {n}').replace('{n}', GP.seq.peek(q.id)) + ')')}</option>`).join('');
        s.value = cur;
      };
      const sel = el.querySelector('.cs-tp-sel');
      if (!sel) return;
      sel.onchange = () => { const p = S.get('tool_presets.' + kind, {}) || {}; if (p[sel.value]) setLook(p[sel.value]); };
      el.querySelector('.cs-tp-save').onclick = async () => {
        const n = await D().form(tr('Save the look'), [{ key: 'n', label: tr('Name'), value: sel.value || '' }], { noCustom: true });
        if (!n || !n.n || !n.n.trim()) return;
        const p = S.get('tool_presets.' + kind, {}) || {}; p[n.n.trim()] = readStyle(kind, collect()); S.set('tool_presets.' + kind, p);
        if (![...sel.options].some(o => o.value === n.n.trim())) sel.insertAdjacentHTML('beforeend', `<option>${esc(n.n.trim())}</option>`);
        sel.value = n.n.trim();
      };
      el.querySelector('.cs-tp-del').onclick = () => { if (!sel.value) return; const p = S.get('tool_presets.' + kind, {}) || {}; delete p[sel.value]; S.set('tool_presets.' + kind, p); sel.querySelector(`option[value="${CSS.escape(sel.value)}"]`) && sel.querySelector(`option[value="${CSS.escape(sel.value)}"]`).remove(); [...sel.options].forEach(o => { if (o.value === sel.value && o.value) o.remove(); }); sel.value = ''; };
      el.querySelector('.cs-tp-reset').onclick = () => setLook(Object.assign({}, (A.DEFAULTS || {})[kind] || {}));
    } });
    if (!r) return;
    if (hasStyle) A.saveStyle(kind, Object.assign(A.style(kind), readStyle(kind, r)));
    const t = tools();
    t[tool] = { after: r.after, select: !!r.select, layer: (r.layerNew || '').trim() || r.layer || '', status: r.status || '', comment: r.comment || '', seq: r.seq || '' };
    if (t[tool].after === 'stay' && !t[tool].select && !t[tool].layer && !t[tool].status && !t[tool].comment && !t[tool].seq) delete t[tool];
    S.set(TKEY, t);
    app.refreshSide && app.refreshSide();
    D().toast(tr('Tool settings saved: {t}').replace('{t}', label));
  };
  C.resetTool = function (tool) {
    const t = tools(); delete t[tool]; S.set(TKEY, t);
    S.remove('style.' + kindOf(tool));
  };
  /** What a tool does after drawing (called when a markup is added while that tool is in hand). */
  C.afterDraw = function (app, doc, m) {
    const tool = app.tool;
    if (!tool || tool === 'select' || tool === 'hand') return;
    if (kindOf(tool) !== m.kind && !(tool === 'stamp' && m.kind === 'stamp')) return;
    const b = C.toolBehaviour(tool);
    if (!b || (!b.layer && !b.status && !b.comment && !b.select && !b.seq && b.after !== 'select')) return;
    if (b.seq && GP.seq) GP.seq.applyTo(m, b.seq);
    if (b.layer) {
      m.layer = b.layer;
      if (doc.cad && doc.cad.layers && !doc.cad.layers.some(l => l.name === b.layer)) doc.cad.layers.push({ name: b.layer, color: null, width: null, on: true, lock: false });
    }
    if (b.status) m.status = b.status;
    if (b.comment && !m.text && !['textbox', 'callout', 'note', 'date'].includes(m.kind)) m.text = b.comment;
    setTimeout(() => {
      if (b.select) { const v = app.view(); if (v && v.doc === doc) v.select([m.id]); }
      if (b.after === 'select' && app.tool === tool) app.setTool('select');
      if (b.select) { const v = app.view(); if (v && v.doc === doc) v.select([m.id]); }
    }, 0);
  };

  // ---------------------------------------------------------------- right-click on a command
  C.commandMenu = function (app, id, x, y) {
    const a = app.actions[id];
    if (!a) return;
    const items = [{ label: tr('Run: {c}').replace('{c}', String(a.label).replace(/\.\.\.$/, '')), fn: () => app.run(id) }];
    const kept = C.settingsOf(id);
    if (!a.tool) {
      items.push({ label: tr('Run and show its settings'), fn: () => { C._ask = true; try { app.run(id); } finally { setTimeout(() => { C._ask = false; }, 0); } } });
      items.push({ label: tr('Command settings...'), fn: () => C.editCommand(app, id) });
      if (kept.some(s => s.skip)) items.push({ label: tr('Ask for its settings again'), fn: () => { for (const s of kept) { const s2 = all()[s.key]; s2.skip = false; put(s.key, s2); } D().toast(tr('It will ask next time')); } });
      if (kept.length) items.push({ label: tr('Forget its settings'), fn: () => { C.resetCommand(id); D().toast(tr('Back to the factory settings')); } });
    } else {
      items.push({ label: tr('Tool settings...'), fn: () => C.toolSettings(app, a.tool) });
      if (S.get('style.' + kindOf(a.tool), null) || C.toolBehaviour(a.tool).after) items.push({ label: tr('Reset the tool'), fn: () => { C.resetTool(a.tool); D().toast(tr('Back to the factory settings')); } });
    }
    items.push('-', { label: tr('Keyboard shortcut...'), fn: () => GP.commands.editShortcuts(app, a.label) });
    if (app.quick) {
      const on = app.quick.items.includes(id);
      items.push(on ? { label: tr('Remove from Quick Access bar'), fn: () => app.quick.remove(id) } : { label: tr('Add to Quick Access bar'), fn: () => app.quick.add(id) }, { label: tr('Customize Quick Access bar...'), fn: () => app.quick.customize() });
    }
    items.push({ label: tr('Customize commands and tools...'), fn: () => C.manage(app) });
    D().menu(x, y, items);
  };

  // ---------------------------------------------------------------- the Customize window and profiles
  /** Settings that make up a profile: how things look and behave - not licences, accounts, keys,
   *  signatures or recent files. */
  const PRIVATE = /licen|cloud_|^ai|api|key$|token|secret|recent|session|studio|password|signature|initials|author|device|pending/i;
  C.profileKeys = function () {
    const out = [];
    for (let k = 0; k < localStorage.length; k++) {
      const name = localStorage.key(k);
      if (!name || !name.startsWith('guava.')) continue;
      const key = name.slice(6);
      if (PRIVATE.test(key)) continue;
      out.push(key);
    }
    return out.sort();
  };
  C.exportProfile = function (name) {
    const data = {};
    for (const k of C.profileKeys()) data[k] = S.get(k, null);
    return { guavaProfile: 1, name: name || 'Guava PDF profile', made: new Date().toISOString(), settings: data };
  };
  C.importProfile = function (p, replace) {
    if (!p || p.guavaProfile !== 1 || !p.settings) throw new Error(tr('That file is not a Guava PDF profile.'));
    if (replace) for (const k of C.profileKeys()) S.remove(k);
    let n = 0;
    for (const [k, v] of Object.entries(p.settings)) { if (PRIVATE.test(k)) continue; S.set(k, v); n++; }
    return n;
  };
  C.manage = async function (app) {
    const body = document.createElement('div');
    body.className = 'cs-man';
    const paint = () => {
      const cmds = {};
      for (const [k, v] of Object.entries(all())) { const c = k.split('::')[0]; (cmds[c] = cmds[c] || []).push(v); }
      const tl = new Set(Object.keys(tools()));
      for (let k = 0; k < localStorage.length; k++) { const n = localStorage.key(k) || ''; if (n.startsWith('guava.style.')) tl.add(n.slice(12)); }
      const cmdRows = Object.entries(cmds).map(([c, list]) => {
        const a = app.actions[c];
        const np = list.reduce((s, x) => s + Object.keys(x.presets || {}).length, 0);
        return `<tr data-cmd="${esc(c)}"><td>${esc(a ? String(a.label).replace(/\.\.\.$/, '') : c)}</td><td>${np || ''}</td><td>${list.some(x => x.skip) ? esc(tr('no')) : esc(tr('yes'))}</td>
          <td><button type="button" data-edit>${esc(tr('Edit'))}</button> <button type="button" data-reset>${esc(tr('Reset'))}</button></td></tr>`;
      }).join('');
      const toolRows = [...tl].sort().map(t => `<tr data-tool="${esc(t)}"><td>${esc(app.toolLabel ? app.toolLabel(t) : t)}</td><td>${S.get('style.' + kindOf(t), null) ? esc(tr('changed')) : ''}</td><td>${esc(({ select: tr('back to Select'), stay: '' })[(tools()[t] || {}).after] || '')}</td>
          <td><button type="button" data-tset>${esc(tr('Settings'))}</button> <button type="button" data-treset>${esc(tr('Reset'))}</button></td></tr>`).join('');
      body.innerHTML = `
        <p class="hint">${esc(tr('Every command with a dialog keeps its last settings and offers presets and "Don\'t ask next time" at the foot of the dialog. Right-click any ribbon button for its settings, a shortcut or the Quick Access bar.'))}</p>
        <label class="cs-opt"><input type="checkbox" class="cs-remember" ${S.get('cmd_remember', true) ? 'checked' : ''}><span>${esc(tr('Remember the settings of each command'))}</span></label>
        <h4 class="cs-h">${esc(tr('Commands'))}</h4>
        ${cmdRows ? `<div class="mk-table cs-t"><table><thead><tr><th>${esc(tr('Command'))}</th><th>${esc(tr('Presets'))}</th><th>${esc(tr('Asks'))}</th><th></th></tr></thead><tbody>${cmdRows}</tbody></table></div>` : `<p class="hint">${esc(tr('No command has kept settings yet.'))}</p>`}
        <h4 class="cs-h">${esc(tr('Tools'))}</h4>
        <div class="cs-addtool"><select class="cs-toolpick"><option value="">${esc(tr('Settings for a tool...'))}</option>${(GP.ALL_TOOLS || []).filter(t => t[0] !== 'select' && t[0] !== 'hand').map(t => `<option value="${esc(t[0])}">${esc(t[1] || t[0])}</option>`).join('')}</select></div>
        ${toolRows ? `<div class="mk-table cs-t"><table><thead><tr><th>${esc(tr('Tool'))}</th><th>${esc(tr('Look'))}</th><th>${esc(tr('After drawing'))}</th><th></th></tr></thead><tbody>${toolRows}</tbody></table></div>` : `<p class="hint">${esc(tr('No tool has been changed yet.'))}</p>`}
        <h4 class="cs-h">${esc(tr('Profile'))}</h4>
        <p class="hint">${esc(tr('A profile is all of this - looks of the tools, command settings and presets, tool settings, keyboard shortcuts, Quick Access bar, workspaces and the tool chest - in one file, to use on another computer or give to the whole office. Accounts, licences, keys and signatures are never in it.'))}</p>
        <div class="cs-prof"><button type="button" class="cs-export">${esc(tr('Export profile...'))}</button> <button type="button" class="cs-import">${esc(tr('Import profile...'))}</button> <button type="button" class="cs-resetall">${esc(tr('Reset everything'))}</button></div>`;
    };
    paint();
    body.addEventListener('change', e => {
      if (e.target.classList.contains('cs-remember')) S.set('cmd_remember', e.target.checked);
      if (e.target.classList.contains('cs-toolpick') && e.target.value) { const t = e.target.value; C.toolSettings(app, t).then(paint); }
    });
    body.addEventListener('click', async e => {
      const row = e.target.closest('tr');
      if (e.target.closest('[data-edit]')) { await C.editCommand(app, row.dataset.cmd); return paint(); }
      if (e.target.closest('[data-reset]')) { C.resetCommand(row.dataset.cmd); return paint(); }
      if (e.target.closest('[data-tset]')) { await C.toolSettings(app, row.dataset.tool); return paint(); }
      if (e.target.closest('[data-treset]')) { C.resetTool(row.dataset.tool); return paint(); }
      if (e.target.closest('.cs-export')) {
        const r = await D().form(tr('Export profile'), [{ key: 'n', label: tr('Name'), value: 'A2Z standard' }], { noCustom: true, ok: tr('Export') });
        if (!r) return;
        const p = C.exportProfile(r.n);
        GP.download(JSON.stringify(p, null, 1), (r.n || 'profile').replace(/[\\/:*?"<>|]+/g, '-') + '.guavaprofile.json', 'application/json');
        return;
      }
      if (e.target.closest('.cs-import')) {
        const files = await GP.pickFiles('.json,application/json');
        if (!files || !files.length) return;
        try {
          const p = JSON.parse(new TextDecoder().decode(await GP.readFile(files[0])));
          const replace = await D().confirm(tr('Replace your own customization with "{n}", or add it to yours?').replace('{n}', p.name || files[0].name), tr('Import profile'), tr('Replace'), tr('Add to mine'));
          const n = C.importProfile(p, replace);
          D().alert(tr('{n} settings imported. Restart Guava PDF to see the new shortcuts, toolbars and workspaces everywhere.').replace('{n}', n), tr('Import profile'));
        } catch (err) { D().alert(String(err && err.message || err), tr('Import profile')); }
        return paint();
      }
      if (e.target.closest('.cs-resetall')) {
        if (!(await D().confirm(tr('Put every command and tool back to the factory settings? Shortcuts, toolbars and workspaces are kept.')))) return;
        S.remove(KEY); S.remove(TKEY);
        for (const k of C.profileKeys()) if (/^style\.|^tool_presets\./.test(k)) S.remove(k);
        return paint();
      }
    });
    await D().modal(tr('Customize commands and tools'), body, [{ label: tr('Close'), value: true, primary: true }], { wide: true, cls: 'cs-modal' });
  };

  // every dialog built with GP.dialogs.form goes through C.form (the command running is known)
  const base = GP.dialogs.form;
  GP.dialogs.form = function (title, fields, opts) { return C.form(base, title, fields, opts || {}); };
  GP.dialogs.formPlain = base;
})();
