/* CAD: layers, blocks and attributes, external references, hatch patterns.
 *
 *  Layers      LA (manager), LAYMCUR, LAYCUR, LAYMCH, LAYOFF, LAYON, LAYISO, LAYUNISO, LAYLCK, LAYULK.
 *              Every markup is on a layer (0 by default); new ones go on the current layer. A layer can
 *              be turned off (hidden here and in other PDF viewers), locked (can't be selected or
 *              changed; drawn faded), and has a color and line width given to what is drawn on it.
 *  Blocks      BLOCK (B), INSERT (I), WBLOCK (W), ATTDEF (ATT), ATTEDIT (ATE), BCOUNT, DATAEXTRACTION (DX).
 *              A block is a named set of objects with a base point; an inserted block is a group whose
 *              members remember the block, where it was put, its scale and rotation, and its
 *              attribute values. Redefining a block updates every insert. A library of blocks is kept
 *              on this computer for use in any drawing.
 *  Xrefs       XATTACH (XA), XREF (XR), XCLIP, XBIND: a page of another PDF drawn on this page, at a
 *              scale and angle, faded or clipped; reloaded when the other file changes, unloaded,
 *              detached or bound in.
 *  Hatch       HATCH (H) with patterns (SOLID, ANSI31, ANSI32, ANSI37, LINE, NET, DOTS, BRICK) and
 *              HATCHEDIT (HE): pattern, scale, angle, color, transparency.
 * All of it is stored in the PDF (see GPDocument.cad). */
(function () {
  'use strict';
  const GP = window.GP, tr = GP.tr, Cad = GP.Cad, R = Cad.RUN, A = () => GP.annotations;
  const { pathOf, xform, rot, lineish } = Cad;
  const stamp = () => new Date().toISOString();
  const newId = m => { m.id = GP.uid(); m.created = m.modified = stamp(); return m; };

  // ================================================================ layers
  const L = GP.layers = {};
  L.list = doc => doc.cad.layers;
  L.on = (doc, m) => !doc.layerOff(m);
  L.count = (doc, name) => doc.allMarkups().filter(m => (m.layer || '0') === name).length;
  /** Change something about a layer (undoable), and what is on it. */
  L.set = function (doc, name, key, val, label) {
    const l = doc.cad.layers.find(x => x.name === name); if (!l) return;
    doc.pushUndo(label || tr('Layer'));
    const mine = doc.allMarkups().filter(m => (m.layer || '0') === name);
    if (key === 'lock') {
      l.lock = !!val;
      mine.forEach(m => { if (val && !m.locked) { m.locked = true; m.layerLocked = true; } else if (!val && m.layerLocked) { m.locked = false; delete m.layerLocked; } });
    } else if (key === 'color') {
      l.color = val || null;
      if (val) mine.forEach(m => { if (m.props && m.props.stroke) { m.props.stroke = val; m.modified = stamp(); } });
    } else if (key === 'width') {
      l.width = val || null;
      if (val) mine.forEach(m => { if (m.props && 'width' in m.props && m.props.stroke && !m.rect) { m.props.width = val; m.modified = stamp(); } });
    } else if (key === 'name') {
      const nn = String(val || '').trim();
      if (!nn || doc.cad.layers.some(x => x.name === nn) || name === '0') return;
      l.name = nn; mine.forEach(m => { m.layer = nn; });
      if (doc.cad.cur === name) doc.cad.cur = nn;
    } else l[key] = val;
    doc.changed('markups');
    GP.emit('layers-changed', doc);
  };
  L.add = function (doc, name) {
    let n = name || tr('Layer') + '1', k = 1;
    while (doc.cad.layers.some(x => x.name === n)) n = tr('Layer') + (++k);
    doc.pushUndo(tr('New layer'));
    doc.cad.layers.push({ name: n, color: null, width: null, on: true, lock: false });
    GP.emit('layers-changed', doc);
    return n;
  };
  L.remove = function (doc, name) {
    if (name === '0' || name === doc.cad.cur) return tr('Layer 0 and the current layer can\'t be deleted');
    if (L.count(doc, name)) return tr('Only empty layers can be deleted');
    doc.pushUndo(tr('Delete layer'));
    doc.cad.layers = doc.cad.layers.filter(x => x.name !== name);
    GP.emit('layers-changed', doc);
    return null;
  };
  L.setCurrent = function (doc, name) {
    if (!doc.cad.layers.some(x => x.name === name)) return;
    doc.cad.cur = name; doc.dirty = true;
    GP.emit('layers-changed', doc);
  };
  /** Put markups on a layer (they take its color and width). */
  L.move = function (doc, list, name) {
    const l = doc.layer(name);
    list.forEach(m => {
      if (m.layerLocked) { m.locked = false; delete m.layerLocked; }
      m.layer = name;
      if (l.color && m.props && m.props.stroke) m.props.stroke = l.color;
      if (l.width && m.props && 'width' in m.props && m.props.stroke && !m.rect) m.props.width = l.width;
      if (l.lock) { m.locked = true; m.layerLocked = true; }
      m.modified = stamp();
    });
  };
  /** The layer manager. */
  L.manager = function (app) {
    const doc = app.doc(); if (!doc) return;
    const body = document.createElement('div'); body.className = 'lyr-man no-enter';
    const draw = () => {
      const rows = doc.cad.layers.map(l => {
        const cur = doc.cad.cur === l.name, n = L.count(doc, l.name);
        return `<tr data-l="${GP.esc(l.name)}" class="${cur ? 'cur' : ''}">
          <td><input type="radio" name="lcur" data-k="cur" ${cur ? 'checked' : ''} title="${tr('Make current')}"></td>
          <td><input class="ln" data-k="name" value="${GP.esc(l.name)}" ${l.name === '0' ? 'readonly' : ''}></td>
          <td><input type="checkbox" data-k="on" ${l.on ? 'checked' : ''}></td>
          <td><input type="checkbox" data-k="lock" ${l.lock ? 'checked' : ''}></td>
          <td><input type="color" data-k="color" value="${l.color || '#000000'}" ${l.color ? '' : 'data-unset="1"'}></td>
          <td><input type="number" data-k="width" min="0" step="0.25" value="${l.width || ''}" placeholder="-"></td>
          <td class="n">${n}</td>
          <td><button data-k="del" title="${tr('Delete layer')}" ${l.name === '0' || cur || n ? 'disabled' : ''}>✕</button></td></tr>`;
      }).join('');
      body.innerHTML = `<div class="lyr-bar"><button data-a="new">${tr('New layer')}</button><button data-a="sel">${tr('Put selected markups on the current layer')}</button></div>
        <table class="lyr-table"><tr><th>${tr('Current')}</th><th>${tr('Name')}</th><th>${tr('On')}</th><th>${tr('Lock')}</th><th>${tr('Color')}</th><th>${tr('Width')}</th><th>${tr('Objects')}</th><th></th></tr>${rows}</table>
        <p class="hint">${tr('Turned-off layers are hidden here and in other PDF viewers; locked layers can\'t be selected or changed. A color or width given to a layer is applied to everything on it and to what is drawn on it next.')}</p>`;
    };
    body.addEventListener('change', e => {
      const tr0 = e.target.closest('[data-l]'); if (!tr0) return;
      const name = tr0.dataset.l, k = e.target.dataset.k;
      if (k === 'cur') L.setCurrent(doc, name);
      else if (k === 'on' || k === 'lock') L.set(doc, name, k, e.target.checked);
      else if (k === 'color') L.set(doc, name, 'color', e.target.value);
      else if (k === 'width') L.set(doc, name, 'width', parseFloat(e.target.value) || null);
      else if (k === 'name') L.set(doc, name, 'name', e.target.value, tr('Rename layer'));
      draw(); app.updateToggles();
    });
    body.addEventListener('click', e => {
      const a = e.target.dataset.a, k = e.target.dataset.k;
      if (a === 'new') { const n = L.add(doc); L.setCurrent(doc, n); draw(); app.updateToggles(); setTimeout(() => { const i = body.querySelector(`tr[data-l="${CSS.escape(n)}"] .ln`); if (i) { i.focus(); i.select(); } }, 0); }
      if (a === 'sel') { const v = app.view(), sel = v ? v.selected() : []; if (sel.length) { doc.pushUndo(tr('Change layer')); L.move(doc, sel, doc.cad.cur); doc.changed('markups'); draw(); } }
      if (k === 'del') { const msg = L.remove(doc, e.target.closest('[data-l]').dataset.l); if (msg) GP.dialogs.toast(msg); draw(); }
    });
    body.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter' && e.target.tagName === 'INPUT') e.target.blur(); });
    draw();
    return GP.dialogs.modal(tr('Layers'), body, [{ label: tr('Close'), value: true, primary: true }], { wide: true });
  };
  /** The layer button in the status bar: the current layer; click for a quick list. */
  L.menu = function (app, anchor) {
    const doc = app.doc(); if (!doc) return;
    const r = anchor.getBoundingClientRect();
    const items = doc.cad.layers.map(l => ({ label: (l.name === doc.cad.cur ? '✓ ' : '    ') + l.name + (l.on ? '' : '  (' + tr('off') + ')') + (l.lock ? '  🔒' : ''), fn: () => { L.setCurrent(doc, l.name); app.updateToggles(); } }));
    items.push({ sep: true }, { label: tr('Layer manager...'), fn: () => L.manager(app) });
    GP.dialogs.menu(r.left, Math.max(10, r.top - 8 - 24 * items.length), items);
  };

  const pickLayerOf = async (self, prompt) => { const pk = await self.pick(prompt, {}); return pk ? (pk.m.layer || '0') : null; };
  R.layer = async function () { await L.manager(this.app); };
  R.laymcur = async function () { const n = await pickLayerOf(this, tr('Select object whose layer will become current')); if (n) { L.setCurrent(this.doc(), n); this.app.updateToggles(); this.say(tr('Current layer: {l}').replace('{l}', n)); } };
  R.laycur = async function () {
    const sel = await this.objects(tr('Select objects to put on the current layer'));
    const d = this.doc(); this.edit(tr('Change layer'), () => L.move(d, sel, d.cad.cur));
    this.say(tr('{n} moved to layer {l}').replace('{n}', sel.length).replace('{l}', d.cad.cur));
  };
  R.laymch = async function () {
    const sel = await this.objects(tr('Select objects to change'));
    const n = await pickLayerOf(this, tr('Select object on destination layer'));
    if (!n) return;
    const d = this.doc(); this.edit(tr('Change layer'), () => L.move(d, sel, n));
    this.say(tr('{n} moved to layer {l}').replace('{n}', sel.length).replace('{l}', n));
  };
  R.layoff = async function () {
    for (;;) {
      const n = await pickLayerOf(this, tr('Select an object on the layer to turn off (Enter to finish)'));
      if (!n) return;
      L.set(this.doc(), n, 'on', false, tr('Layer off'));
      this.say(tr('Layer {l} is off').replace('{l}', n));
    }
  };
  R.layon = async function () {
    const d = this.doc(), off = d.cad.layers.filter(l => !l.on);
    if (!off.length) return this.say(tr('All layers are on'));
    d.pushUndo(tr('Layers on')); off.forEach(l => { l.on = true; }); d.changed('markups'); GP.emit('layers-changed', d);
    this.say(tr('{n} layers turned on').replace('{n}', off.length));
  };
  R.layiso = async function () {
    const sel = await this.objects(tr('Select objects on the layers to isolate'));
    const d = this.doc(), keep = new Set(sel.map(m => m.layer || '0'));
    d.pushUndo(tr('Isolate layers'));
    d.cad.iso = d.cad.layers.map(l => ({ name: l.name, on: l.on }));
    d.cad.layers.forEach(l => { l.on = keep.has(l.name); });
    if (!keep.has(d.cad.cur)) d.cad.cur = [...keep][0];
    d.changed('markups'); GP.emit('layers-changed', d); this.app.updateToggles();
    this.say(tr('Isolated: {l}').replace('{l}', [...keep].join(', ')));
  };
  R.layuniso = async function () {
    const d = this.doc(); if (!d.cad.iso) return this.say(tr('No isolated layers'));
    d.pushUndo(tr('Restore layers'));
    d.cad.iso.forEach(s => { const l = d.cad.layers.find(x => x.name === s.name); if (l) l.on = s.on; });
    delete d.cad.iso; d.changed('markups'); GP.emit('layers-changed', d);
    this.say(tr('Layers restored'));
  };
  R.laylck = async function () { const n = await pickLayerOf(this, tr('Select an object on the layer to lock')); if (n) { L.set(this.doc(), n, 'lock', true, tr('Lock layer')); this.say(tr('Layer {l} is locked').replace('{l}', n)); } };
  R.layulk = async function () {
    const d = this.doc(), locked = d.cad.layers.filter(l => l.lock);
    if (!locked.length) return this.say(tr('No locked layers'));
    // objects on locked layers can't be clicked, so pick from the list
    const r = await GP.dialogs.form(tr('Unlock layer'), [{ key: 'l', label: tr('Layer'), type: 'select', options: locked.map(l => [l.name, l.name]), value: locked[0].name }]);
    if (r) { L.set(d, r.l, 'lock', false, tr('Unlock layer')); this.say(tr('Layer {l} is unlocked').replace('{l}', r.l)); }
  };

  // ================================================================ blocks
  const B = GP.blocks = {};
  const LIB_KEY = 'cad_block_library';
  B.library = () => GP.settings.get(LIB_KEY, {}) || {};
  B.saveToLibrary = (name, def) => { const lib = B.library(); lib[name] = def; GP.settings.set(LIB_KEY, lib); };
  /** The references (inserts) of a block in a document: [{ref, members}]. */
  B.refs = function (doc, name) {
    const map = new Map();
    for (const m of doc.allMarkups()) if (m.props && m.props.blk && (!name || m.props.blk.name === name)) { const k = m.props.blk.ref; if (!map.has(k)) map.set(k, []); map.get(k).push(m); }
    return [...map.entries()].map(([ref, members]) => ({ ref, members, info: members[0].props.blk, page: members[0].page }));
  };
  /** The markups of one insert of a block definition. */
  B.instance = function (def, name, page, at, s, r, values) {
    const ref = GP.uid(), c = Math.cos(r), sn = Math.sin(r);
    const fn = q => { const x = q[0] * s, y = q[1] * s; return [at[0] + x * c - y * sn, at[1] + x * sn + y * c]; };
    return def.items.map(it => {
      const m = newId(JSON.parse(JSON.stringify(it)));
      m.page = page;
      A().mapPoints(m, fn);
      if (r && m.rect && !m.pts && !m.strokes && !m.quads) xform(m, q => q, false);
      if (m.props && m.props.fontsize && m.rect) m.props.fontsize *= s;
      if (m.props && m.props.width && s !== 1 && m.pts) m.props.width = Math.max(0.25, m.props.width);
      if (m.props.attdef) { const t = m.props.attdef.tag; m.props.att = { tag: t, value: values && values[t] != null ? values[t] : m.props.attdef.def || '' }; m.text = m.props.att.value; delete m.props.attdef; }
      m.props.blk = { name, ref, at: at.slice(), s, r };
      m.groupId = ref;
      delete m.layerLocked; m.locked = false;
      return m;
    });
  };
  /** Insert definition `name` (undoable through the caller's edit). */
  B.insert = function (doc, name, page, at, s = 1, r = 0, values) {
    const def = doc.cad.blocks[name]; if (!def) return [];
    const ms = B.instance(def, name, page, at, s, r, values);
    ms.forEach(m => { doc.onCurrentLayer(m); doc.markups[page].push(m); });
    return ms;
  };
  /** Turn markups into a block definition with base point `base`. */
  B.define = function (sel, base) {
    const items = sel.map(m => {
      const c = A().clone(m);
      delete c.groupId; delete c.locked; delete c.layerLocked; delete c.id; delete c.page;
      if (c.props) { delete c.props.blk; if (c.props.att) { c.props.attdef = { tag: c.props.att.tag, prompt: c.props.att.tag, def: c.props.att.value }; delete c.props.att; } }
      A().mapPoints(c, q => [q[0] - base[0], q[1] - base[1]]);
      return c;
    });
    const atts = items.filter(i => i.props && i.props.attdef).map(i => i.props.attdef);
    return { items, atts, created: stamp() };
  };
  /** After a definition changes: every insert is rebuilt in place, keeping its attribute values. */
  B.updateRefs = function (doc, name) {
    let n = 0;
    for (const r of B.refs(doc, name)) {
      const values = {}; r.members.forEach(m => { if (m.props.att) values[m.props.att.tag] = m.props.att.value; });
      const ids = new Set(r.members.map(m => m.id)), page = r.page, layer = r.members[0].layer;
      doc.markups[page] = doc.markups[page].filter(m => !ids.has(m.id));
      const ms = B.instance(doc.cad.blocks[name], name, page, r.info.at, r.info.s, r.info.r, values);
      ms.forEach(m => { m.layer = layer; doc.markups[page].push(m); });
      n++;
    }
    return n;
  };
  async function chooseBlock(self) {
    const doc = self.doc(), names = Object.keys(doc.cad.blocks).sort(), lib = B.library(), libNames = Object.keys(lib).filter(n => !doc.cad.blocks[n]).sort();
    const body = document.createElement('div'); body.className = 'blk-pick';
    const preview = def => {
      if (!def || !def.items.length) return '';
      const ms = def.items.map(it => JSON.parse(JSON.stringify(it)));
      const bb = ms.map(m => A().bbox(m)).reduce((a, b) => GP.rectUnion(a, b)), w = Math.max(1, bb[2] - bb[0]), h = Math.max(1, bb[3] - bb[1]);
      return `<svg viewBox="${bb[0] - w * 0.08} ${bb[1] - h * 0.08} ${w * 1.16} ${h * 1.16}" preserveAspectRatio="xMidYMid meet">${ms.map(m => A().svg(m, { scale: null })).join('')}</svg>`;
    };
    const tile = (n, def, src) => `<button class="blk-tile" data-n="${GP.esc(n)}" data-src="${src}" title="${GP.esc(n)}">${preview(def)}<span>${GP.esc(n)}</span></button>`;
    body.innerHTML = `<div class="blk-h">${tr('In this drawing')}</div><div class="blk-grid">${names.map(n => tile(n, doc.cad.blocks[n], 'doc')).join('') || `<p class="hint">${tr('No blocks yet: make one with BLOCK (B).')}</p>`}</div>
      <div class="blk-h">${tr('Library (on this computer)')}</div><div class="blk-grid">${libNames.map(n => tile(n, lib[n], 'lib')).join('') || `<p class="hint">${tr('Empty. WBLOCK (W) adds blocks to it.')}</p>`}</div>
      <div class="blk-bar"><button data-a="file">${tr('From a file...')}</button></div>`;
    let chosen = null, closer = null;
    body.addEventListener('click', async e => {
      const t = e.target.closest('.blk-tile');
      if (t) { chosen = { name: t.dataset.n, src: t.dataset.src }; if (closer) closer(true); return; }
      if (e.target.dataset.a === 'file') {
        const fl = await GP.pickFiles('.json,.gblk,application/json'); if (!fl.length) return;
        try { const j = JSON.parse(await fl[0].text()); if (!j.guavaBlock || !j.def) throw new Error(); chosen = { name: j.name, src: 'file', def: j.def }; if (closer) closer(true); }
        catch (err) { GP.dialogs.toast(tr('That file isn\'t a Guava PDF block')); }
      }
    });
    await GP.dialogs.modal(tr('Insert block'), body, [{ label: tr('Cancel'), value: false }], { wide: true, onOpen: (el, c) => { closer = c; } });
    if (!chosen) return null;
    if (chosen.src !== 'doc') {
      const def = chosen.src === 'lib' ? lib[chosen.name] : chosen.def;
      doc.cad.blocks[chosen.name] = JSON.parse(JSON.stringify(def));            // the definition comes into this drawing
    }
    return chosen.name;
  }
  R.block = async function () {
    const doc = this.doc();
    const t = await this.text(tr('Enter block name'), { def: 'BLOCK' + (Object.keys(doc.cad.blocks).length + 1), hint: tr('Name, then base point, then the objects') });
    const name = (t && t.text ? t.text : 'BLOCK' + (Object.keys(doc.cad.blocks).length + 1)).trim().toUpperCase();
    if (!name) return;
    if (doc.cad.blocks[name]) {
      const y = await this.text(tr('Block "{n}" already exists. Redefine it?').replace('{n}', name), { options: [['Y', tr('Yes')], ['N', tr('No')]], def: tr('No') });
      if (!y || y.opt !== 'Y') return;
    }
    const pre = this.view.selected();
    const base = (await this.mustPoint(tr('Specify insertion base point'))).p;
    if (pre.length) this.view.select(pre.map(m => m.id));
    const sel = await this.objects(tr('Select objects'));
    const mode = await this.text(tr('Then the objects should'), { options: [['C', tr('Convert to block')], ['R', tr('Retain')], ['D', tr('Delete')]], def: tr('Convert to block') });
    const opt = (mode && mode.opt) || 'C';
    const def = B.define(sel, base), redefine = !!doc.cad.blocks[name];
    this.edit(redefine ? tr('Redefine block') : tr('Block'), () => {
      doc.cad.blocks[name] = def;
      if (opt === 'D') this.remove(sel.map(m => m.id));
      if (opt === 'C') {
        // they become the first insert of the block, right where they are
        const ref = GP.uid();
        sel.forEach(m => { m.props.blk = { name, ref, at: base.slice(), s: 1, r: 0 }; m.groupId = ref; if (m.props.attdef) { m.props.att = { tag: m.props.attdef.tag, value: m.props.attdef.def || '' }; m.text = m.props.att.value; delete m.props.attdef; } });
      }
      if (redefine) B.updateRefs(doc, name);
    });
    this.say((redefine ? tr('Block {n} redefined: every insert updated') : tr('Block {n} defined ({c} objects)')).replace('{n}', name).replace('{c}', sel.length));
  };
  R.insert = async function () {
    const doc = this.doc();
    const name = await chooseBlock(this);
    if (!name) return;
    const def = doc.cad.blocks[name];
    let s = this.blkScale || 1, r = 0, at = null;
    for (;;) {
      const q = await this.point(tr('Specify insertion point for {n}').replace('{n}', name), {
        options: [['S', tr('Scale')], ['R', tr('Rotate')]],
        preview: p => ({ models: B.instance(def, name, this.view.currentPage(), p, s, r) }),
      });
      if (!q) return;
      if (q.opt === 'S') { const f = await this.number(tr('Specify scale factor'), s); if (f && f.num > 0) s = this.blkScale = f.num; continue; }
      if (q.opt === 'R') { const g = await this.number(tr('Specify rotation angle (degrees)'), 0); r = -(g && g.num ? g.num : 0) * Math.PI / 180; continue; }
      at = q.p; break;
    }
    const values = {};
    for (const a of def.atts || []) { const v = await this.text(a.prompt || a.tag, { def: a.def || '' }); values[a.tag] = v && v.text != null ? v.text : (a.def || ''); }
    let made;
    this.edit(tr('Insert {n}').replace('{n}', name), () => { made = B.insert(doc, name, this.cmd.page, at, s, r, values); });
    this.say(tr('{n} inserted').replace('{n}', name));
    return made;
  };
  R.wblock = async function () {
    const doc = this.doc(), names = Object.keys(doc.cad.blocks).sort();
    let name, def;
    if (names.length) {
      const r = await GP.dialogs.form(tr('Write block'), [
        { key: 'n', label: tr('Block'), type: 'select', options: names.map(n => [n, n]), value: names[0] },
        { key: 'lib', label: tr('Add it to the block library on this computer'), type: 'checkbox', value: true },
        { key: 'file', label: tr('Save it as a file too'), type: 'checkbox', value: false },
      ]);
      if (!r) return;
      name = r.n; def = doc.cad.blocks[name];
      if (r.lib) B.saveToLibrary(name, def);
      if (r.file) GP.download(new Blob([JSON.stringify({ guavaBlock: 1, name, def })], { type: 'application/json' }), name + '.gblk.json');
      return this.say(tr('Block {n} written').replace('{n}', name));
    }
    this.say(tr('This drawing has no blocks: make one with BLOCK (B) first'));
  };
  R.attdef = async function () {
    const tag = await this.text(tr('Enter attribute tag (a name without spaces, like CAB_NO)'));
    if (!tag || !tag.text) return;
    const T = tag.text.trim().toUpperCase().replace(/\s+/g, '_');
    const pr = await this.text(tr('Enter attribute prompt'), { def: tr('Enter {t}').replace('{t}', T) });
    const df = await this.text(tr('Enter default value'), { def: '' });
    const p = (await this.mustPoint(tr('Specify start point'))).p;
    const size = GP.clamp(this.textH || 10, 2, 400);
    const m = A().create('textbox', this.cmd.page, { rect: [p[0], p[1], p[0] + A().textWidth(T, size) + 8, p[1] + size * 1.25 + 4], text: T });
    Object.assign(m.props, { fontsize: size, stroke: null, width: 0, fill: null, text_color: '#000000', attdef: { tag: T, prompt: pr && pr.text || T, def: df && df.text || '' } });
    m.subject = tr('Attribute definition');
    this.edit(tr('Attribute definition'), () => this.add(m));
    this.say(tr('Attribute {t} defined: include it when you make a block').replace('{t}', T));
  };
  R.attedit = async function () {
    const pk = await this.pick(tr('Select block reference'), { filter: m => !!(m.props && m.props.blk) });
    if (!pk) return;
    const doc = this.doc(), ref = pk.m.props.blk.ref;
    const atts = doc.allMarkups().filter(m => m.props.blk && m.props.blk.ref === ref && m.props.att);
    if (!atts.length) return this.say(tr('That block has no attributes'));
    const r = await GP.dialogs.form(tr('Edit attributes: {n}').replace('{n}', pk.m.props.blk.name), atts.map((m, k) => ({ key: 'a' + k, label: m.props.att.tag, value: m.props.att.value })));
    if (!r) return;
    this.edit(tr('Edit attributes'), () => atts.forEach((m, k) => {
      const v = r['a' + k]; if (v === m.props.att.value) return;
      m.props.att.value = v; m.text = v;
      const size = m.props.fontsize || 10; m.rect = [m.rect[0], m.rect[1], m.rect[0] + Math.max(A().textWidth(v || ' ', size) + 8, 12), m.rect[3]];
      m.modified = stamp();
    }));
  };
  /** Counts of each block, and every insert with its attributes (for schedules). */
  B.table = function (doc) {
    const refs = B.refs(doc), counts = {}, tags = new Set(), rows = [];
    refs.forEach(r => {
      counts[r.info.name] = (counts[r.info.name] || 0) + 1;
      const vals = {}; r.members.forEach(m => { if (m.props.att) { vals[m.props.att.tag] = m.props.att.value; tags.add(m.props.att.tag); } });
      rows.push({ name: r.info.name, page: r.page + 1, layer: r.members[0].layer || '0', vals });
    });
    return { counts, tags: [...tags], rows };
  };
  R.bcount = async function () {
    const doc = this.doc(), t = B.table(doc), names = Object.keys(t.counts).sort();
    if (!names.length) return this.say(tr('No blocks inserted in this drawing'));
    const html = `<table class="mk-table"><tr><th>${tr('Block')}</th><th>${tr('Count')}</th></tr>${names.map(n => `<tr><td>${GP.esc(n)}</td><td>${t.counts[n]}</td></tr>`).join('')}<tr><th>${tr('Total')}</th><th>${t.rows.length}</th></tr></table>`;
    const body = document.createElement('div'); body.innerHTML = html;
    const ok = await GP.dialogs.modal(tr('Block count'), body, [{ label: tr('Close'), value: false }, { label: tr('Export to Excel'), value: true, primary: true }]);
    if (ok) R.dataextraction.call(this);
  };
  R.dataextraction = async function () {
    const doc = this.doc(), t = B.table(doc);
    if (!t.rows.length) return this.say(tr('No blocks inserted in this drawing'));
    const names = Object.keys(t.counts).sort();
    const sheet1 = [[tr('Block'), tr('Count')]].concat(names.map(n => [n, t.counts[n]]));
    const sheet2 = [[tr('Block'), tr('Page'), tr('Layer')].concat(t.tags)].concat(t.rows.map(r => [r.name, r.page, r.layer].concat(t.tags.map(g => r.vals[g] || ''))));
    GP.download(GP.exporter.xlsxFromRows([{ name: tr('Block count'), rows: sheet1 }, { name: tr('Blocks and attributes'), rows: sheet2 }]), GP.basename(doc.name) + '-blocks.xlsx');
    this.say(tr('{n} inserts exported').replace('{n}', t.rows.length));
  };
  // EXPLODE on an insert: its members become ordinary markups
  const explode0 = R.explode;
  R.explode = async function () {
    const sel = await this.objects(tr('Select objects to explode'));
    const blk = sel.filter(m => m.props && m.props.blk), rest = sel.filter(m => !(m.props && m.props.blk));
    if (blk.length) {
      this.edit(tr('Explode'), () => blk.forEach(m => { delete m.props.blk; delete m.groupId; if (m.props.att) { delete m.props.att; } m.modified = stamp(); }));
      this.say(tr('{n} block inserts exploded').replace('{n}', new Set(blk.map(m => m.groupId)).size || 1));
    }
    if (rest.length) { this.view.select(rest.map(m => m.id)); return explode0.call(this); }
  };

  // ================================================================ external references
  const X = GP.xrefs = {};
  const xrMark = id => '%GPXR ' + id;
  /** The PDF-space matrix that puts the source page (its MediaBox lower left at 0,0) on the
   *  target page: scale, then rotate, then move to the insertion point. */
  function xrMatrix(doc, x) {
    const inv = GP.engine.Matrix.invert(doc.pageXf(x.page));
    const at = [x.at[0] * inv[0] + x.at[1] * inv[2] + inv[4], x.at[0] * inv[1] + x.at[1] * inv[3] + inv[5]];
    // PDF space has y up, so an angle counter-clockwise on screen is an ordinary rotation here
    const a = (x.rot || 0) * Math.PI / 180, c = Math.cos(a) * x.s, s = Math.sin(a) * x.s;
    return [c, s, -s, c, at[0], at[1]];
  }
  /** The form object (the whole source page) grafted into this document. */
  function graftPage(doc, bytes, srcPage) {
    const src = GP.engine.Document.openDocument(bytes, 'application/pdf').asPDF();
    if (!src) throw new Error(tr('Not a PDF file'));
    if (srcPage < 0 || srcPage >= src.countPages()) throw new Error(tr('That file has no page {n}').replace('{n}', srcPage + 1));
    const pobj = src.findPage(srcPage);
    const get = k => pobj.getInheritable ? pobj.getInheritable(k) : pobj.get(k);
    const box = get('MediaBox'), mb = [0, 1, 2, 3].map(k => box.get(k).asNumber());
    const cont = pobj.get('Contents'); let text = '';
    const read = o => { try { return o.readStream().asString(); } catch (e) { return ''; } };
    if (cont && !cont.isNull()) { const c = cont.resolve(); if (c.isArray()) for (let k = 0; k < c.length; k++) text += read(c.get(k)) + '\n'; else text = read(cont); }
    const res = get('Resources'), rc = src.newDictionary();
    if (res && !res.isNull()) res.resolve().forEach((v, k) => rc.put(k, v));
    // the form's own space starts at the MediaBox's lower left corner
    const form = src.addStream(text, { Type: 'XObject', Subtype: 'Form', BBox: mb, Matrix: [1, 0, 0, 1, -mb[0], -mb[1]], Resources: rc });
    const g = doc.mdoc.graftObject(form);
    return { obj: g, size: [mb[2] - mb[0], mb[3] - mb[1]], pages: src.countPages() };
  }
  function pageRes(doc, i) {
    const md = doc.mdoc, pobj = doc.page(i).getObject();
    let rr = pobj.get('Resources');
    if (!rr || rr.isNull()) { const inh = pobj.getInheritable ? pobj.getInheritable('Resources') : null; const c = md.newDictionary(); if (inh && !inh.isNull()) inh.resolve().forEach((v, k) => c.put(k, v)); pobj.put('Resources', c); rr = c; }
    rr = rr.resolve();
    const sub = k => { let d = rr.get(k); if (!d || d.isNull()) { d = md.newDictionary(); rr.put(k, d); } return d.resolve(); };
    return { xo: sub('XObject'), gs: sub('ExtGState') };
  }
  /** Write (or rewrite) the content stream that draws xref x, or take it out when unloaded. */
  function writeXref(doc, x) {
    const md = doc.mdoc, pobj = doc.page(x.page).getObject(), r = pageRes(doc, x.page);
    // take out the old stream for this xref
    const cont = pobj.get('Contents'), arr = md.newArray();
    if (cont && !cont.isNull()) {
      const c = cont.resolve(), list = c.isArray() ? Array.from({ length: c.length }, (_, k) => c.get(k)) : [cont];
      for (const o of list) { let t = ''; try { t = o.readStream().asString().slice(0, 60); } catch (e) { } if (!t.startsWith(xrMark(x.id))) arr.push(o); }
    }
    if (x.loaded !== false && !x.detached) {
      const f = v => (Math.round(v * 10000) / 10000).toString();
      const M = xrMatrix(doc, x), op = [xrMark(x.id), 'q'];
      if (x.fade) { r.gs.put(x.gs, md.newDictionary()); const g = r.gs.get(x.gs).resolve(); g.put('CA', 1 - x.fade / 100); g.put('ca', 1 - x.fade / 100); op.push(`/${x.gs} gs`); }
      if (x.clip) {
        const inv = GP.engine.Matrix.invert(doc.pageXf(x.page)), T = q => [q[0] * inv[0] + q[1] * inv[2] + inv[4], q[0] * inv[1] + q[1] * inv[3] + inv[5]];
        const c = GP.bboxOf([T([x.clip[0], x.clip[1]]), T([x.clip[2], x.clip[3]])]);
        op.push(`${f(c[0])} ${f(c[1])} ${f(c[2] - c[0])} ${f(c[3] - c[1])} re W n`);
      }
      op.push(`${M.map(f).join(' ')} cm /${x.xo} Do Q`);
      arr.push(md.addStream(op.join('\n') + '\n', {}));
    }
    pobj.put('Contents', arr);
  }
  X.matrix = xrMatrix;
  /** Attach page srcPage of a PDF (bytes) to page i at `at` (page point of the source's lower left). */
  X.attach = function (doc, o) {
    return doc.docOp(tr('Attach reference {n}').replace('{n}', o.name), () => {
      const g = graftPage(doc, o.bytes, o.srcPage);
      const r = pageRes(doc, o.page);
      let k = 0; while (!r.xo.get('GPX' + k).isNull()) k++;
      const x = { id: GP.uid(), name: o.name, file: o.file || o.name, path: o.path || null, mtime: o.mtime || null, page: o.page, srcPage: o.srcPage, at: o.at.slice(), s: o.s || 1, rot: o.rot || 0, fade: o.fade || 0, clip: null, xo: 'GPX' + k, gs: 'GPXG' + k, size: g.size, loaded: true };
      r.xo.put(x.xo, g.obj);
      doc.cad.xrefs.push(x);
      writeXref(doc, x);
      return x;
    });
  };
  X.update = function (doc, x, label, changes, bytes) {
    return doc.docOp(label, () => {
      Object.assign(x, changes || {});
      if (bytes) { const g = graftPage(doc, bytes, x.srcPage); pageRes(doc, x.page).xo.put(x.xo, g.obj); x.size = g.size; }
      writeXref(doc, x);
      return x;
    });
  };
  X.detach = function (doc, x) {
    return doc.docOp(tr('Detach reference {n}').replace('{n}', x.name), () => {
      x.detached = true; writeXref(doc, x);
      try { pageRes(doc, x.page).xo.delete(x.xo); } catch (e) { }
      doc.cad.xrefs = doc.cad.xrefs.filter(y => y.id !== x.id);
    });
  };
  /** Bind: the reference becomes part of the page for good. */
  X.bind = function (doc, x) {
    return doc.docOp(tr('Bind reference {n}').replace('{n}', x.name), () => {
      const pobj = doc.page(x.page).getObject(), cont = pobj.get('Contents').resolve(), md = doc.mdoc;
      const list = cont.isArray() ? Array.from({ length: cont.length }, (_, k) => cont.get(k)) : [pobj.get('Contents')], arr = md.newArray();
      for (const o of list) { let t = ''; try { t = o.readStream().asString(); } catch (e) { } if (t.startsWith(xrMark(x.id))) arr.push(md.addStream(t.replace(xrMark(x.id), '%GPXB ' + x.name.replace(/[\r\n]/g, ' ')), {})); else arr.push(o); }
      pobj.put('Contents', arr);
      doc.cad.xrefs = doc.cad.xrefs.filter(y => y.id !== x.id);
    });
  };
  async function readSource(x) {
    if (x.path && GP.host && GP.host.readPath) { const r = await GP.host.readPath(x.path); if (r && r.bytes) return { bytes: r.bytes, mtime: r.mtime }; }
    const fl = await GP.pickFiles('.pdf,application/pdf');
    if (!fl.length) return null;
    return { bytes: new Uint8Array(await fl[0].arrayBuffer()), mtime: fl[0].lastModified, name: fl[0].name };
  }
  X.reload = async function (doc, x) {
    const src = await readSource(x); if (!src) return false;
    X.update(doc, x, tr('Reload reference {n}').replace('{n}', x.name), { mtime: src.mtime || x.mtime, loaded: true }, src.bytes);
    return true;
  };
  /** Which references have a newer file on disk (desktop app). */
  X.status = async function (x) {
    if (x.loaded === false) return tr('Unloaded');
    if (!x.path || !(GP.host && GP.host.statPath)) return tr('Loaded');
    try { const st = await GP.host.statPath(x.path); if (!st) return tr('Not found'); if (x.mtime && st.mtime > x.mtime + 1000) return tr('Needs reloading'); } catch (e) { return tr('Not found'); }
    return tr('Loaded');
  };
  R.xattach = async function () {
    let file;
    if (GP.host && GP.host.openFiles) { const fl = await GP.host.openFiles(); if (!fl.length) return; file = fl[0]; if (GP.host.statPath && file.path) { try { const st = await GP.host.statPath(file.path); file.mtime = st && st.mtime; } catch (e) { } } }
    else { const fl = await GP.pickFiles('.pdf,application/pdf'); if (!fl.length) return; file = { name: fl[0].name, bytes: new Uint8Array(await fl[0].arrayBuffer()), mtime: fl[0].lastModified }; }
    let pages = 1;
    try { pages = GP.engine.Document.openDocument(file.bytes, 'application/pdf').countPages(); } catch (e) { return this.say(tr('That isn\'t a PDF that can be read')); }
    const doc = this.doc(), here = this.view.currentPage(), dst = doc.scale(here);
    // the scale factor that brings the other sheet to this sheet's scale, when both are calibrated
    const s0 = 1;
    const r = await GP.dialogs.form(tr('Attach a PDF as a reference'), [
      { key: 'name', label: tr('Name'), value: GP.basename(file.name) },
      { key: 'page', label: tr('Page of that file ({n} pages)').replace('{n}', pages), type: 'number', value: 1, min: 1, max: pages },
      { key: 's', label: tr('Scale'), type: 'number', value: s0, step: 'any' },
      { key: 'rot', label: tr('Rotation (degrees, counter-clockwise)'), type: 'number', value: 0 },
      { key: 'fade', label: tr('Fade (0 = full strength, 90 = very faint)'), type: 'number', value: 0, min: 0, max: 90 },
      { type: 'html', html: `<p class="hint">${tr('The other drawing is drawn on this page, behind your markups; you pick where its lower left corner goes.')}${dst ? ' ' + tr('Tip: a 1/4" sheet onto a 1/2" sheet is scale 2.') : ''}</p>` },
    ]);
    if (!r) return;
    const srcPage = GP.clamp(Math.round(r.page || 1), 1, pages) - 1;
    const p = await this.mustPoint(tr('Specify insertion point (the lower left corner of the other sheet)'));
    if (!p.p) return;
    const x = X.attach(doc, { name: r.name || GP.basename(file.name), file: file.name, path: file.path, mtime: file.mtime, bytes: file.bytes, page: this.cmd.page, srcPage, at: p.p, s: r.s || 1, rot: r.rot || 0, fade: GP.clamp(r.fade || 0, 0, 90) });
    this.view.rerender && this.view.rerender();
    this.say(tr('Reference {n} attached').replace('{n}', x.name));
  };
  /** The References palette: every reference with its state, and what can be done with it. */
  X.palette = async function (app) {
    const doc = app.doc(); if (!doc) return;
    const body = document.createElement('div'); body.className = 'xr-pal';
    let closer = null;
    const draw = async () => {
      const list = doc.cad.xrefs;
      const states = await Promise.all(list.map(x => X.status(x)));
      body.innerHTML = list.length ? `<table class="mk-table"><tr><th>${tr('Name')}</th><th>${tr('Page')}</th><th>${tr('Status')}</th><th>${tr('Scale')}</th><th>${tr('Fade')}</th><th>${tr('File')}</th><th></th></tr>${list.map((x, k) => `<tr data-x="${x.id}"><td><b>${GP.esc(x.name)}</b></td><td>${x.page + 1}</td><td class="${/Needs|Not found/.test(states[k]) ? 'warn' : ''}">${GP.esc(states[k])}</td><td>${+x.s.toFixed(4)}</td><td>${x.fade || 0}%</td><td title="${GP.esc(x.path || x.file)}">${GP.esc(x.file)} · ${tr('page')} ${x.srcPage + 1}</td>
        <td class="b"><button data-a="reload">${tr('Reload')}</button>${x.loaded === false ? `<button data-a="load">${tr('Load')}</button>` : `<button data-a="unload">${tr('Unload')}</button>`}<button data-a="edit">${tr('Edit')}</button><button data-a="bind">${tr('Bind')}</button><button data-a="detach">${tr('Detach')}</button></td></tr>`).join('')}</table>`
        : `<p class="hint">${tr('No references. Attach one with XATTACH (XA).')}</p>`;
      body.insertAdjacentHTML('beforeend', `<div class="blk-bar"><button data-a="attach">${tr('Attach a PDF...')}</button></div>`);
    };
    body.addEventListener('click', async e => {
      const a = e.target.dataset.a; if (!a) return;
      if (a === 'attach') { if (closer) closer(false); return app.cad.start('xattach'); }
      const x = doc.cad.xrefs.find(y => y.id === e.target.closest('[data-x]').dataset.x); if (!x) return;
      if (a === 'reload') await X.reload(doc, x);
      if (a === 'unload') X.update(doc, x, tr('Unload reference {n}').replace('{n}', x.name), { loaded: false });
      if (a === 'load') X.update(doc, x, tr('Load reference {n}').replace('{n}', x.name), { loaded: true });
      if (a === 'bind' && await GP.dialogs.confirm(tr('Bind {n} into the page for good? It stops being a reference.').replace('{n}', x.name))) X.bind(doc, x);
      if (a === 'detach' && await GP.dialogs.confirm(tr('Detach {n}? It is taken off the page.').replace('{n}', x.name))) X.detach(doc, x);
      if (a === 'edit') {
        const r = await GP.dialogs.form(tr('Reference {n}').replace('{n}', x.name), [
          { key: 'name', label: tr('Name'), value: x.name },
          { key: 's', label: tr('Scale'), type: 'number', value: x.s, step: 'any' },
          { key: 'rot', label: tr('Rotation (degrees, counter-clockwise)'), type: 'number', value: x.rot || 0 },
          { key: 'fade', label: tr('Fade (%)'), type: 'number', value: x.fade || 0, min: 0, max: 90 },
          { key: 'noclip', label: tr('Remove the clipping boundary'), type: 'checkbox', value: false },
        ]);
        if (r) X.update(doc, x, tr('Change reference {n}').replace('{n}', x.name), { name: r.name || x.name, s: r.s || x.s, rot: r.rot || 0, fade: GP.clamp(r.fade || 0, 0, 90), clip: r.noclip ? null : x.clip });
      }
      app.view() && app.view().rerender && app.view().rerender();
      draw();
    });
    await draw();
    return GP.dialogs.modal(tr('External references'), body, [{ label: tr('Close'), value: true, primary: true }], { wide: true, onOpen: (el, c) => { closer = c; } });
  };
  async function pickXref(self, prompt) {
    const doc = self.doc(), i = self.view.currentPage(), list = doc.cad.xrefs.filter(x => x.page === i);
    if (!list.length) { self.say(tr('No references on this page')); return null; }
    if (list.length === 1) return list[0];
    const r = await GP.dialogs.form(prompt, [{ key: 'x', label: tr('Reference'), type: 'select', options: list.map(x => [x.id, x.name]), value: list[0].id }]);
    return r ? list.find(x => x.id === r.x) : null;
  }
  R.xref = async function () { await X.palette(this.app); };
  R.xclip = async function () {
    const x = await pickXref(this, tr('Clip which reference?')); if (!x) return;
    const o = await this.text(tr('Enter clipping option'), { options: [['N', tr('New boundary')], ['D', tr('Delete boundary')]], def: tr('New boundary') });
    if (o && o.opt === 'D') { X.update(this.doc(), x, tr('Clip reference'), { clip: null }); return this.view.rerender(); }
    const w = await this.ask('window', tr('Drag the clipping boundary'), {});
    if (!w) return;
    X.update(this.doc(), x, tr('Clip reference'), { clip: w.box });
    this.view.rerender();
  };
  R.xbind = async function () {
    const x = await pickXref(this, tr('Bind which reference?')); if (!x) return;
    X.bind(this.doc(), x); this.view.rerender(); this.say(tr('{n} is now part of the page').replace('{n}', x.name));
  };

  // ================================================================ hatch patterns
  const H = GP.hatch = {};
  // line families: angle (degrees), spacing between lines, shift along the line per row, dashes [on, off...]
  H.PATTERNS = {
    SOLID: null,
    ANSI31: [{ a: 45, sp: 9 }],
    ANSI32: [{ a: 45, sp: 27 }, { a: 45, sp: 27, off: 9 }],
    ANSI37: [{ a: 45, sp: 9 }, { a: 135, sp: 9 }],
    LINE: [{ a: 0, sp: 9 }],
    NET: [{ a: 0, sp: 9 }, { a: 90, sp: 9 }],
    DOTS: [{ a: 0, sp: 9, dash: [0.01, 8.99] }],
    BRICK: [{ a: 0, sp: 12 }, { a: 90, sp: 12, dash: [12, 12], shift: 12 }],
    DASH: [{ a: 0, sp: 9, dash: [6, 3] }],
  };
  H.NAMES = Object.keys(H.PATTERNS);
  H.isPattern = m => !!(m && m.props && m.props.hatch && m.props.hatch.pat && m.props.hatch.pat !== 'SOLID' && H.PATTERNS[m.props.hatch.pat]);
  /** The pattern's line pieces inside polygon pts: [[x1, y1, x2, y2]...]. */
  H.segments = function (pts, hatch) {
    const fam = H.PATTERNS[hatch.pat]; if (!fam || pts.length < 3) return [];
    const sc = hatch.scale || 1, out = [];
    for (const f of fam) {
      const ang = (f.a + (hatch.angle || 0)) * Math.PI / 180, c = Math.cos(ang), s = Math.sin(ang);
      // into the family's frame: lines run along x
      const P = pts.map(q => [q[0] * c + q[1] * s, -q[0] * s + q[1] * c]);
      const ys = P.map(q => q[1]), sp = f.sp * sc, y0 = Math.ceil((Math.min(...ys) - (f.off || 0) * sc) / sp) * sp + (f.off || 0) * sc;
      const back = (x, y) => [x * c - y * s, x * s + y * c];
      let row = 0;
      for (let y = y0; y <= Math.max(...ys); y += sp, row++) {
        if (out.length > 20000) return out;                          // (a very fine pattern on a big area)
        const xs = [];
        for (let k = 0; k < P.length; k++) {
          const a = P[k], b = P[(k + 1) % P.length];
          if ((a[1] <= y && b[1] > y) || (b[1] <= y && a[1] > y)) xs.push(a[0] + (y - a[1]) * (b[0] - a[0]) / (b[1] - a[1]));
        }
        xs.sort((u, v) => u - v);
        for (let k = 0; k + 1 < xs.length; k += 2) {
          const x0 = xs[k], x1 = xs[k + 1];
          if (!f.dash) { const p0 = back(x0, y), p1 = back(x1, y); out.push([p0[0], p0[1], p1[0], p1[1]]); continue; }
          const per = f.dash.reduce((u, v) => u + v, 0) * sc, sh = ((f.shift || 0) * sc * row) % per;
          for (let t = Math.floor((x0 - sh) / per) * per + sh; t < x1; t += per) {
            const a0 = Math.max(x0, t), a1 = Math.min(x1, t + f.dash[0] * sc);
            if (a1 > a0 - 1e-9) { const p0 = back(a0, y), p1 = back(Math.max(a1, a0 + 0.01), y); out.push([p0[0], p0[1], p1[0], p1[1]]); }
          }
        }
      }
    }
    return out;
  };
  const hatchStyle = () => ({ pat: GP.settings.get('cad_hatch_pattern', 'SOLID'), scale: GP.settings.get('cad_hatch_scale', 1), angle: GP.settings.get('cad_hatch_angle', 0) });
  /** Hatch settings, as a dialog: pattern, scale, angle, color, transparency. */
  async function hatchDialog(title, cur) {
    const r = await GP.dialogs.form(title, [
      { key: 'pat', label: tr('Pattern'), type: 'select', options: H.NAMES.map(n => [n, n]), value: cur.pat },
      { key: 'scale', label: tr('Scale'), type: 'number', value: cur.scale, step: 'any', min: 0.05 },
      { key: 'angle', label: tr('Angle (degrees)'), type: 'number', value: cur.angle },
      { key: 'color', label: tr('Color'), type: 'color', value: cur.color },
      { key: 'opacity', label: tr('Transparency (%)'), type: 'number', value: cur.transp, min: 0, max: 90 },
      { key: 'edge', label: tr('Show the boundary'), type: 'checkbox', value: cur.edge },
    ]);
    return r;
  }
  function applyHatch(m, r) {
    const pat = r.pat || 'SOLID';
    m.props.hatch = { pat, scale: GP.clamp(r.scale || 1, 0.05, 100), angle: r.angle || 0 };
    m.props.stroke = r.color; m.props.opacity = GP.clamp(1 - (r.opacity || 0) / 100, 0.1, 1);
    m.props.fill = pat === 'SOLID' ? r.color : null;
    m.props.width = 0.5; m.props.edge = !!r.edge;
    m.modified = stamp();
  }
  R.hatch = async function () {
    for (;;) {
      const st = hatchStyle();
      const r = await this.point(tr('Click inside the area to fill ({p})').replace('{p}', st.pat), { nosnap: true, options: [['S', tr('Settings')], ['O', tr('select Objects')]] });
      if (!r) return;
      if (r.opt === 'S') {
        const d = await hatchDialog(tr('Hatch'), Object.assign(st, { color: GP.settings.get('cad_hatch_color', '#7f9330'), transp: Math.round((1 - GP.settings.get('cad_hatch_opacity', 0.45)) * 100), edge: GP.settings.get('cad_hatch_edge', false) }));
        if (d) { GP.settings.set('cad_hatch_pattern', d.pat); GP.settings.set('cad_hatch_scale', d.scale || 1); GP.settings.set('cad_hatch_angle', d.angle || 0); GP.settings.set('cad_hatch_color', d.color); GP.settings.set('cad_hatch_opacity', GP.clamp(1 - (d.opacity || 0) / 100, 0.1, 1)); GP.settings.set('cad_hatch_edge', !!d.edge); }
        continue;
      }
      let pts;
      if (r.opt === 'O') {
        const pk = await this.pick(tr('Select a closed object'), { filter: m => { const P = pathOf(m); return !!(P && P.closed); } });
        if (!pk) continue;
        pts = pathOf(pk.m).pts;
      } else {
        const res = await GP.room.detect(this.view, this.cmd.page, r.p);
        if (!res.ok) { this.say(res.message); continue; }
        pts = res.pts;
      }
      const m = this.make('polygon', pts);
      const st2 = hatchStyle();
      applyHatch(m, { pat: st2.pat, scale: st2.scale, angle: st2.angle, color: GP.settings.get('cad_hatch_color', '#7f9330'), opacity: Math.round((1 - GP.settings.get('cad_hatch_opacity', 0.45)) * 100), edge: GP.settings.get('cad_hatch_edge', false) });
      if (st2.pat === 'SOLID') m.props.opacity = GP.settings.get('cad_hatch_opacity', 0.45);
      m.subject = tr('Hatch');
      this.doc().addMarkup(m, tr('Hatch'));
    }
  };
  R.hatchedit = async function () {
    const isHatch = m => m.kind === 'polygon' && (m.subject === tr('Hatch') || m.subject === 'Hatch' || !!m.props.hatch || !!m.props.fill);
    const pk = await this.pick(tr('Select hatch object'), { filter: isHatch, miss: tr('Click a hatch (or a filled shape)') });
    if (!pk) return;
    const m = pk.m, h = m.props.hatch || { pat: 'SOLID', scale: 1, angle: 0 };
    const d = await hatchDialog(tr('Edit hatch'), { pat: h.pat, scale: h.scale || 1, angle: h.angle || 0, color: m.props.stroke || m.props.fill || '#7f9330', transp: Math.round((1 - (m.props.opacity == null ? 1 : m.props.opacity)) * 100), edge: !!m.props.edge });
    if (!d) return;
    this.edit(tr('Edit hatch'), () => applyHatch(m, d));
    this.say(tr('Hatch: {p}').replace('{p}', d.pat));
  };

  // ================================================================ commands
  const ADD = [
    ['layer', tr('Layers'), 'LA LAYER', false, tr('The layer manager: current layer, on/off, lock, color, width')],
    ['laymcur', tr('Make object\'s layer current'), 'LAYMCUR', true, tr('Click an object: its layer becomes current')],
    ['laycur', tr('Change to current layer'), 'LAYCUR', true, tr('Put objects on the current layer')],
    ['laymch', tr('Layer match'), 'LAYMCH', true, tr('Put objects on the layer of another object')],
    ['layoff', tr('Layer off'), 'LAYOFF', true, tr('Click objects: their layers are turned off')],
    ['layon', tr('Turn all layers on'), 'LAYON', false, tr('Every layer on')],
    ['layiso', tr('Layer isolate'), 'LAYISO', true, tr('Only the layers of the selected objects stay on')],
    ['layuniso', tr('Layer unisolate'), 'LAYUNISO', false, tr('Back to the layers as they were before LAYISO')],
    ['laylck', tr('Layer lock'), 'LAYLCK', true, tr('Click an object: its layer is locked')],
    ['layulk', tr('Layer unlock'), 'LAYULK', true, tr('Unlock a layer')],
    ['block', tr('Make block'), 'B BLOCK BMAKE', true, tr('Name, base point, objects: a block to insert again and again')],
    ['insert', tr('Insert block'), 'I INSERT DDINSERT', true, tr('Pick a block (this drawing, the library or a file), then where it goes')],
    ['wblock', tr('Write block'), 'W WBLOCK', false, tr('Put a block in the library on this computer, or save it as a file')],
    ['attdef', tr('Define attribute'), 'ATT ATTDEF', true, tr('A tag (like CAB_NO) that asks for a value each time the block is inserted')],
    ['attedit', tr('Edit attributes'), 'ATE ATTEDIT EATTEDIT', true, tr('Change the attribute values of an inserted block')],
    ['bcount', tr('Block count'), 'BCOUNT', false, tr('How many of each block are in the drawing')],
    ['dataextraction', tr('Block schedule to Excel'), 'DX DATAEXTRACTION EATTEXT', false, tr('Every block with its page, layer and attribute values, to Excel')],
    ['xattach', tr('Attach PDF reference'), 'XA XATTACH PDFATTACH', true, tr('Draw a page of another PDF on this page, at a scale; reload it when it changes')],
    ['xref', tr('External references'), 'XR XREF', false, tr('Reload, unload, change, bind or detach references')],
    ['xclip', tr('Clip reference'), 'XC XCLIP', true, tr('Show only part of a reference')],
    ['xbind', tr('Bind reference'), 'XB XBIND', true, tr('Make a reference part of the page for good')],
    ['hatchedit', tr('Edit hatch'), 'HE HATCHEDIT', true, tr('Change a hatch\'s pattern, scale, angle, color or transparency')],
  ];
  Cad.COMMANDS.push(...ADD);
  const h = Cad.COMMANDS.find(c => c[0] === 'hatch'); if (h) h[4] = tr('Click inside an area to fill it with a pattern (S: pattern, scale, angle, color; O: a closed object)');
  Object.assign(Cad.ICONS, {
    layer: 'cm_layers', laymcur: 'cm_layers', laycur: 'cm_layers', laymch: 'cm_layers', layoff: 'cm_layoff', layon: 'cm_layers', layiso: 'cm_layiso', layuniso: 'cm_layers', laylck: 'lock', layulk: 'cm_unlock',
    block: 'cm_block', insert: 'cm_insert', wblock: 'save', attdef: 'cm_attdef', attedit: 'cm_attdef', bcount: 'm_count', dataextraction: 'xlsx',
    xattach: 'cm_xref', xref: 'cm_xref', xclip: 'crop', xbind: 'cm_xref', hatchedit: 'c_hatch',
  });
  Cad.LAYERS = ['layer', 'laymcur', 'laycur', 'laymch', 'layoff', 'layon', 'layiso', 'layuniso', 'laylck', 'layulk'];
  Cad.BLOCKS = ['block', 'insert', 'wblock', 'attdef', 'attedit', 'bcount', 'dataextraction'];
  Cad.XREFS = ['xattach', 'xref', 'xclip', 'xbind'];
  Cad.MODIFY.push('hatchedit');
})();
