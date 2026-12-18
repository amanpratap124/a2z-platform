/* Side panels: page thumbnails (page tools), bookmarks, layers, attachments, the markups
 * list, properties and the tool chest. */
(function () {
  'use strict';
  const GP = window.GP, tr = GP.tr;
  const P = GP.panels = {};

  // ---------------------------------------------------------------- thumbnails
  P.Thumbnails = class {
    constructor(app, el) {
      this.app = app; this.el = el; this.selected = new Set(); this.cache = new Map();
      el.addEventListener('scroll', GP.debounce(() => this.renderVisible(), 60));
      el.addEventListener('keydown', e => {
        if (e.key === 'Delete') { e.preventDefault(); app.pageOp('del'); }
      });
    }
    pagesSelected() { const v = this.app.view(); return this.selected.size ? [...this.selected].sort((a, b) => a - b) : (v ? [v.currentPage()] : []); }
    refresh() {
      const v = this.app.view();
      this.el.innerHTML = '';
      this.cache.clear();
      if (!v) { this.el.innerHTML = `<div class="empty">${tr('No document open')}</div>`; return; }
      const doc = v.doc;
      this.selected = new Set([...this.selected].filter(i => i < doc.pageCount));
      for (let i = 0; i < doc.pageCount; i++) {
        const b = doc.bounds(i), w = 120, h = w * (b[3] - b[1]) / (b[2] - b[0]);
        const item = document.createElement('div');
        item.className = 'thumb' + (this.selected.has(i) ? ' sel' : '');
        item.draggable = true;
        item.dataset.page = i;
        item.innerHTML = `<canvas width="${w}" height="${Math.round(h)}" style="width:${w}px;height:${Math.round(h)}px"></canvas><div class="lbl">${i + 1}${this.label(doc, i)}</div>`;
        item.onclick = e => {
          if (e.ctrlKey || e.metaKey) { this.selected.has(i) ? this.selected.delete(i) : this.selected.add(i); }
          else if (e.shiftKey && this.anchor != null) { this.selected = new Set(); for (let k = Math.min(this.anchor, i); k <= Math.max(this.anchor, i); k++) this.selected.add(k); }
          else { this.selected = new Set([i]); this.anchor = i; }
          this.el.querySelectorAll('.thumb').forEach(t => t.classList.toggle('sel', this.selected.has(+t.dataset.page)));
          v.gotoPage(i);
        };
        item.oncontextmenu = e => { e.preventDefault(); if (!this.selected.has(i)) { this.selected = new Set([i]); item.onclick({}); } this.app.pageMenu(e.clientX, e.clientY); };
        item.ondragstart = e => { e.dataTransfer.setData('text/gp-pages', JSON.stringify(this.selected.has(i) ? [...this.selected] : [i])); };
        item.ondragover = e => { e.preventDefault(); item.classList.add('drop'); };
        item.ondragleave = () => item.classList.remove('drop');
        item.ondrop = e => {
          e.preventDefault(); item.classList.remove('drop');
          const src = JSON.parse(e.dataTransfer.getData('text/gp-pages') || '[]');
          if (!src.length) return;
          this.app.movePages(src, i);
        };
        this.el.appendChild(item);
      }
      this.highlightCurrent();
      this.renderVisible();
    }
    label(doc, i) {
      try { const l = doc.page(i).getLabel(); return l && l !== String(i + 1) ? ` (${GP.esc(l)})` : ''; } catch (e) { return ''; }
    }
    highlightCurrent() {
      const v = this.app.view(); if (!v) return;
      const cur = v.currentPage();
      this.el.querySelectorAll('.thumb').forEach(t => t.classList.toggle('cur', +t.dataset.page === cur));
    }
    renderVisible() {
      const v = this.app.view(); if (!v || this.el.offsetParent === null) return;
      const mp = GP.engine, top = this.el.scrollTop - 200, bot = this.el.scrollTop + this.el.clientHeight + 200;
      this.el.querySelectorAll('.thumb').forEach(t => {
        const i = +t.dataset.page;
        if (this.cache.has(i) || t.offsetTop + t.offsetHeight < top || t.offsetTop > bot) return;
        this.cache.set(i, true);
        const c = t.querySelector('canvas'), b = v.doc.bounds(i), s = c.width / (b[2] - b[0]), doc = v.doc;
        const R = GP.renderer;
        if (R && R.ok) {             // drawn in the background, after the pages on screen
          R.render({ doc, view: 'thumbs', page: i, kind: 'thumb', scale: s, box: [0, 0, c.width, c.height], bounds: b, prio: 6, key: 'th' + i }).then(res => {
            if (!res) { this.cache.delete(i); return; }
            if (!c.isConnected || doc !== (this.app.view() || {}).doc) { if (res.bitmap) res.bitmap.close(); return; }
            v._blit(c, res); c.style.width = c.width + 'px';
          });
          return;
        }
        setTimeout(() => {
          try {
            const pix = new mp.Pixmap(mp.ColorSpace.DeviceRGB, [0, 0, c.width, c.height], true); pix.clear(255);
            const dev = new mp.DrawDevice(mp.Matrix.identity, pix);
            doc.displayList(i).run(dev, mp.Matrix.concat(mp.Matrix.translate(-b[0], -b[1]), mp.Matrix.scale(s, s))); dev.close();
            v._toCanvas(pix, c);
            c.style.width = c.width + 'px';
          } catch (e) { console.warn(e); }
        }, 0);
      });
    }
  };

  // ---------------------------------------------------------------- bookmarks
  P.bookmarks = function (app, el) {
    const v = app.view();
    el.innerHTML = '';
    if (!v) return;
    const bar = document.createElement('div');
    bar.className = 'panel-bar';
    bar.innerHTML = `<button data-a="add" title="${tr('Add a bookmark to this page')}">+ ${tr('Add')}</button><button data-a="del">${tr('Delete')}</button><button data-a="ren">${tr('Rename')}</button>`;
    el.appendChild(bar);
    const list = document.createElement('div');
    list.className = 'tree';
    el.appendChild(list);
    let outline = null;
    try { outline = v.doc.mdoc.loadOutline(); } catch (e) { }
    let selPath = null;
    const walk = (items, depth, path) => (items || []).forEach((it, k) => {
      const row = document.createElement('div');
      row.className = 'tree-row';
      row.style.paddingLeft = (6 + depth * 14) + 'px';
      row.textContent = it.title || '(untitled)';
      row.onclick = () => {
        list.querySelectorAll('.sel').forEach(x => x.classList.remove('sel')); row.classList.add('sel'); selPath = path.concat(k);
        let pg = it.page;
        if (pg == null && it.uri) try { pg = v.doc.mdoc.resolveLink(it.uri); } catch (e) { }
        if (pg != null && pg >= 0) v.gotoPage(pg);
      };
      list.appendChild(row);
      walk(it.down, depth + 1, path.concat(k));
    });
    walk(outline, 0, []);
    if (!outline || !outline.length) list.innerHTML = `<div class="empty">${tr('No bookmarks. Add one for the page you are on with + Add.')}</div>`;
    const iterTo = path => {
      const it = v.doc.mdoc.outlineIterator();
      path.forEach((k, d) => { if (d) it.down(); for (let n = 0; n < k; n++) it.next(); });
      return it;
    };
    bar.onclick = async e => {
      const a = e.target.dataset.a; if (!a) return;
      const doc = v.doc;
      if (a === 'add') {
        const t = await GP.dialogs.prompt(tr('Bookmark title'), tr('Page') + ' ' + (v.currentPage() + 1));
        if (!t) return;
        doc.pushUndo(tr('Add bookmark'), true);
        const it = doc.mdoc.outlineIterator();
        while (it.item()) { if (it.next() !== 0) break; }
        it.insert({ title: t, uri: doc.mdoc.formatLinkURI({ type: 'Fit', page: v.currentPage() }), open: false });
      } else if (!selPath) return GP.dialogs.toast(tr('Click a bookmark first'));
      else if (a === 'del') { doc.pushUndo(tr('Delete bookmark'), true); iterTo(selPath).delete(); }
      else if (a === 'ren') {
        const it = iterTo(selPath), cur = it.item();
        const t = await GP.dialogs.prompt(tr('Bookmark title'), cur.title); if (!t) return;
        doc.pushUndo(tr('Rename bookmark'), true); cur.title = t; it.update(cur);
      }
      doc.dirty = true;
      P.bookmarks(app, el);
    };
  };

  // ---------------------------------------------------------------- layers (OCGs)
  P.layers = function (app, el) {
    const v = app.view();
    el.innerHTML = '';
    if (!v) return;
    const md = v.doc.mdoc;
    let n = 0;
    try { n = md.countLayers(); } catch (e) { }
    if (!n) { el.innerHTML = `<div class="empty">${tr('This document has no layers.')}</div>`; return; }
    for (let k = 0; k < n; k++) {
      const row = document.createElement('label');
      row.className = 'tree-row check';
      row.innerHTML = `<input type="checkbox" ${md.isLayerVisible(k) ? 'checked' : ''}> ${GP.esc(md.getLayerName(k))}`;
      row.querySelector('input').onchange = e => { md.setLayerVisible(k, e.target.checked); v.doc.contentChanged(); v.rerender(); };
      el.appendChild(row);
    }
  };

  // ---------------------------------------------------------------- attachments
  P.attachments = function (app, el) {
    const v = app.view();
    el.innerHTML = '';
    if (!v) return;
    const md = v.doc.mdoc;
    const bar = document.createElement('div');
    bar.className = 'panel-bar';
    bar.innerHTML = `<button data-a="add">+ ${tr('Add file')}</button>`;
    el.appendChild(bar);
    let files = {};
    try { files = md.getEmbeddedFiles() || {}; } catch (e) { }
    const names = Object.keys(files);
    const markupFiles = v.doc.allMarkups().filter(m => m.kind === 'attach');
    if (!names.length && !markupFiles.length) el.insertAdjacentHTML('beforeend', `<div class="empty">${tr('No attached files.')}</div>`);
    for (const name of names) {
      const row = document.createElement('div');
      row.className = 'tree-row';
      row.innerHTML = `<span class="grow">📎 ${GP.esc(name)}</span><button data-a="save">${tr('Save')}</button><button data-a="rm">×</button>`;
      row.querySelector('[data-a=save]').onclick = () => { const b = md.getEmbeddedFileContents(files[name]); if (b) GP.download(b.asUint8Array().slice(), name); };
      row.querySelector('[data-a=rm]').onclick = () => { v.doc.pushUndo(tr('Delete attachment'), true); md.deleteEmbeddedFile(name); v.doc.dirty = true; P.attachments(app, el); };
      el.appendChild(row);
    }
    for (const m of markupFiles) {
      const row = document.createElement('div');
      row.className = 'tree-row';
      row.innerHTML = `<span class="grow">📎 ${GP.esc(m.props.fileName || 'file')} <small>(${tr('Page')} ${m.page + 1})</small></span><button>${tr('Save')}</button>`;
      row.querySelector('button').onclick = () => GP.download(GP.dataURLtoBytes(m.props.fileData), m.props.fileName || 'file');
      el.appendChild(row);
    }
    bar.onclick = async e => {
      if (e.target.dataset.a !== 'add') return;
      const fl = await GP.pickFiles('', true);
      if (!fl.length) return;
      v.doc.pushUndo(tr('Attach file'), true);
      for (const f of fl) {
        const bytes = await GP.readFile(f);
        const fs = md.addEmbeddedFile(f.name, f.type || 'application/octet-stream', bytes, new Date(f.lastModified || Date.now()), new Date());
        md.insertEmbeddedFile(f.name, fs);
      }
      v.doc.dirty = true;
      P.attachments(app, el);
    };
  };

  // ---------------------------------------------------------------- markups list
  P.MarkupsList = class {
    constructor(app, el) {
      this.app = app; this.el = el; this.filter = ''; this.kindFilter = ''; this.sort = 'page';
      el.innerHTML = `<div class="panel-bar"><input class="flt" placeholder="${tr('Filter...')}"><select class="kf"><option value="">${tr('All types')}</option></select>
        <select class="st"><option value="">${tr('Any status')}</option></select>
        <button data-a="csv">${tr('Export CSV')}</button><button data-a="xlsx">${tr('Export Excel')}</button><button data-a="sum">${tr('Measurement summary')}</button><span class="count"></span></div>
        <div class="mk-table"><table><thead><tr></tr></thead><tbody></tbody></table></div>`;
      this.rebuild = () => { this.head(); this.refresh(); };
      this.head();
      el.querySelector('.flt').oninput = e => { this.filter = e.target.value.toLowerCase(); this.refresh(); };
      el.querySelector('.kf').onchange = e => { this.kindFilter = e.target.value; this.refresh(); };
      el.querySelector('.st').onchange = e => { this.statusFilter = e.target.value; this.refresh(); };
      el.querySelector('.panel-bar').insertAdjacentHTML('beforeend', `<button data-a="cols">${tr('Columns...')}</button><button data-a="sets">${tr('Status sets...')}</button>`);
      el.querySelector('.panel-bar').addEventListener('click', e => {
        const a = e.target.dataset.a;
        if (a === 'csv') this.exportCSV(); if (a === 'xlsx') this.exportXLSX(); if (a === 'sum') app.measureSummary(); if (a === 'cols') P.editColumns(app); if (a === 'sets') GP.review.manageSets(app);
      });
      this.refresh = GP.debounce(() => this._refresh(), 80);
    }
    head() {
      const cols = [['checked', '✓'], ['page', tr('Page')], ['kind', tr('Type')], ['text', tr('Comment')], ['value', tr('Measurement')], ['author', tr('Author')], ['modified', tr('Date')], ['status', tr('Status')]].concat(P.columns().map(c => ['c:' + c.name, c.name + (c.type === 'formula' ? ' ƒ' : '')]));
      const h = this.el.querySelector('thead tr');
      h.innerHTML = cols.map(([k, l]) => `<th data-s="${GP.esc(k)}"${k === 'checked' ? ` class="mk-chk-h" title="${GP.esc(tr('Check marks: tick markups as you work through them'))}"` : ''}>${GP.esc(l)}</th>`).join('');
      h.querySelectorAll('th').forEach(th => th.onclick = () => { this.sort = th.dataset.s; this.refresh(); });
    }
    rows() {
      const v = this.app.view(); if (!v) return [];
      return v.doc.allMarkups().map(m => {
        let value = '';
        if (GP.annotations.isMeasure(m.kind)) value = GP.measure.measureText(m.kind, m.pts, v.doc.scaleFor(m), m.props.group, m.props).replace(/\n/g, '; ');
        const row = { m, checked: m.checked ? 1 : 0, page: m.page + 1, kind: GP.annotations.LABELS[m.kind] || m.kind, text: m.text || m.props.selected_text || m.props.label || '', replies: (m.replies || []).length, value, author: m.author || '', modified: (m.modified || '').slice(0, 16).replace('T', ' '), status: m.status || '' };
        for (const c of P.columns()) row['c:' + c.name] = GP.review ? GP.review.cell(v.doc, m, c) : ((m.props.custom || {})[c.name] == null ? '' : (m.props.custom || {})[c.name]);
        return row;
      });
    }
    filtered() {
      const sf = this.statusFilter, okStatus = r => !sf || (sf === '\u0001checked' ? r.checked : sf === '\u0001unchecked' ? !r.checked : sf === '\u0001replies' ? r.replies > 0 : r.status === sf);
      return this.rows().filter(r => (!this.kindFilter || r.m.kind === this.kindFilter) && okStatus(r) &&
        (!this.filter || [r.kind, r.text, r.author, r.value, r.status].concat(P.columns().map(c => r['c:' + c.name])).join(' ').toLowerCase().includes(this.filter)))
        .sort((a, b) => this.sort === 'page' ? a.page - b.page : typeof a[this.sort] === 'number' && typeof b[this.sort] === 'number' ? a[this.sort] - b[this.sort] : String(a[this.sort] == null ? '' : a[this.sort]).localeCompare(String(b[this.sort] == null ? '' : b[this.sort]), undefined, { numeric: true }));
    }
    /** Only the selection changed: mark the rows, without building the list again. */
    syncSelection() {
      const v = this.app.view(), tb = this.el.querySelector('tbody');
      if (!v || !tb || !tb.children.length || this._doc !== v.doc) return this.refresh();
      const sel = v.selection;
      for (const tr2 of tb.children) tr2.classList.toggle('sel', sel.has(tr2.dataset.id));
    }
    _refresh() {
      const v = this.app.view(), tb = this.el.querySelector('tbody');
      this._doc = v ? v.doc : null;
      if (!v) { tb.innerHTML = ''; return; }
      const all = this.rows();
      const kinds = [...new Set(all.map(r => r.m.kind))];
      const kf = this.el.querySelector('.kf');
      kf.innerHTML = `<option value="">${tr('All types')}</option>` + kinds.map(k => `<option value="${k}" ${k === this.kindFilter ? 'selected' : ''}>${GP.esc(GP.annotations.LABELS[k] || k)}</option>`).join('');
      const st = this.el.querySelector('.st');
      st.innerHTML = `<option value="">${tr('Any status')}</option>` + P.STATUSES.map(s => `<option ${s === this.statusFilter ? 'selected' : ''}>${GP.esc(s)}</option>`).join('') +
        [['\u0001checked', tr('Checked')], ['\u0001unchecked', tr('Not checked')], ['\u0001replies', tr('With replies')]].map(([k, l]) => `<option value="${k}" ${k === this.statusFilter ? 'selected' : ''}>${GP.esc(l)}</option>`).join('');
      const rows = this.filtered();
      this.el.querySelector('.count').textContent = `${rows.length} / ${all.length}`;
      const sel = v.selection;
      // a very long list is shown in part (tens of thousands of rows would freeze the window); filter
      // or sort to see the rest, or show them all
      const LIMIT = 2000, shown = this.showAll || rows.length <= LIMIT ? rows : rows.slice(0, LIMIT);
      const more = this.el.querySelector('.mk-more') || (() => { const d = document.createElement('div'); d.className = 'mk-more hint'; this.el.querySelector('.mk-table').after(d); return d; })();
      more.hidden = shown.length === rows.length;
      more.innerHTML = more.hidden ? '' : `${GP.esc(tr('Showing the first {n} of {m} markups. Filter or sort to find others, or').replace('{n}', LIMIT.toLocaleString()).replace('{m}', rows.length.toLocaleString()))} <a href="#" class="mk-all">${GP.esc(tr('show them all'))}</a>`;
      const all2 = more.querySelector('.mk-all'); if (all2) all2.onclick = e => { e.preventDefault(); this.showAll = true; this._refresh(); };
      const scol = s => (GP.review && s ? GP.review.colorOf(s) : null);
      const cols = P.columns();
      tb.innerHTML = shown.map(r => `<tr data-id="${r.m.id}" class="${sel.has(r.m.id) ? 'sel' : ''}${r.checked ? ' chk' : ''}"><td class="mk-chk"><input type="checkbox" ${r.checked ? 'checked' : ''} tabindex="-1"></td><td>${r.page}</td><td><span class="sw" style="background:${r.m.props.stroke || r.m.props.fill || '#999'}"></span>${GP.esc(r.kind)}</td><td>${GP.esc(r.text.slice(0, 120))}${r.replies ? ` <span class="mk-rep" title="${GP.esc(tr('Replies'))}">💬 ${r.replies}</span>` : ''}</td><td>${GP.esc(r.value)}</td><td>${GP.esc(r.author)}</td><td>${GP.esc(r.modified)}</td><td>${r.status && scol(r.status) ? `<span class="st-dot" style="background:${scol(r.status)}"></span>` : ''}${GP.esc(r.status)}</td>${cols.map(c => `<td${c.type === 'formula' || c.type === 'number' ? ' class="num"' : ''}>${GP.esc(String(r['c:' + c.name]))}</td>`).join('')}</tr>`).join('');
      // totals of the number and formula columns, under the list
      const tf = this.el.querySelector('tfoot') || (() => { const t = document.createElement('tfoot'); this.el.querySelector('.mk-table table').appendChild(t); return t; })();
      const numCols = cols.filter(c => c.type === 'formula' || c.type === 'number');
      if (numCols.length && rows.length) {
        const sum = c => rows.reduce((s, r) => s + (typeof r['c:' + c.name] === 'number' && isFinite(r['c:' + c.name]) ? r['c:' + c.name] : 0), 0);
        tf.innerHTML = `<tr class="mk-tot"><td></td><td colspan="7">${GP.esc(tr('Total'))}</td>${cols.map(c => numCols.includes(c) ? `<td class="num">${GP.esc(String(Math.round(sum(c) * 100) / 100))}</td>` : '<td></td>').join('')}</tr>`;
      } else tf.innerHTML = '';
      tb.querySelectorAll('tr').forEach(tr2 => {
        const cb = tr2.querySelector('.mk-chk input');
        cb.onclick = e => { e.stopPropagation(); const m = v.doc.find(tr2.dataset.id); if (m && GP.review) GP.review.setChecked(v.doc, [m], cb.checked); };
        tr2.onclick = e => { const m = v.doc.find(tr2.dataset.id); if (!m) return; v.select([m.id], e.ctrlKey || e.metaKey); v.showRect(m.page, GP.annotations.bbox(m)); };
        tr2.ondblclick = () => { const m = v.doc.find(tr2.dataset.id); if (m && m.text != null) v.tools.editText(m); };
        tr2.oncontextmenu = e => { e.preventDefault(); const m = v.doc.find(tr2.dataset.id); if (!m) return; v.select([m.id]); this.app.markupMenu(e.clientX, e.clientY, m, m.page); };
      });
    }
    table() { const cc = P.columns().map(c => c.name); return [[tr('Checked'), tr('Page'), tr('Type'), tr('Comment'), tr('Replies'), tr('Measurement'), tr('Author'), tr('Date'), tr('Status'), tr('Color')].concat(cc)].concat(this.filtered().map(r => [r.checked ? '✓' : '', r.page, r.kind, r.text, (r.m.replies || []).map(x => x.author + ': ' + x.text).join(' | '), r.value, r.author, r.modified, r.status, r.m.props.stroke || ''].concat(cc.map(n => r['c:' + n])))); }
    exportCSV() {
      const csv = this.table().map(r => r.map(c => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\r\n');
      GP.download('﻿' + csv, GP.basename(this.app.view().doc.name) + '-markups.csv', 'text/csv');
    }
    exportXLSX() { GP.download(GP.exporter.xlsxFromRows([{ name: tr('Markups'), rows: this.table() }]), GP.basename(this.app.view().doc.name) + '-markups.xlsx'); }
  };
  P.STATUSES = [tr('Accepted'), tr('Rejected'), tr('Cancelled'), tr('Completed'), tr('None')];

  // ---------------------------------------------------------------- properties
  P.properties = function (app, el) {
    const v = app.view();
    el.innerHTML = '';
    const sel = v ? v.selected() : [];
    const kind = sel.length ? sel[0].kind : app.tool;
    const forTool = !sel.length;
    const props = sel.length ? sel[0].props : GP.annotations.style(kind);
    const keys = Object.keys(GP.annotations.DEFAULTS[kind] || {});
    const head = document.createElement('div');
    head.className = 'props-head';
    head.textContent = forTool ? tr('Tool style: {kind}').replace('{kind}', GP.annotations.LABELS[kind] || app.toolLabel(kind)) : (sel.length > 1 ? `${sel.length} ${tr('markups')}` : (GP.annotations.LABELS[kind] || kind));
    el.appendChild(head);
    // a markup whose point is its words: the way to change them should be in front of you, not a
    // double-click you have to know about
    if (sel.length === 1 && !sel[0].locked && ['textbox', 'callout', 'note', 'comment', 'date'].includes(sel[0].kind)) {
      const m = sel[0];
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'props-edit-text';
      b.innerHTML = GP.icon('edittext', 14) + ' ' + GP.esc(String(m.text || '').trim() ? tr('Edit the text') : tr('Add text'));
      b.title = tr('Change the words in this markup (Enter, or double-click it)');
      b.onclick = () => { const vv = app.view(); if (vv) vv.tools.editText(m); };
      el.appendChild(b);
    }
    if (!keys.length && !sel.length) { el.insertAdjacentHTML('beforeend', `<div class="empty">${tr('Select a markup (or pick a markup tool) to see its properties.')}</div>`); return; }
    const form = document.createElement('div');
    form.className = 'form props';
    const apply = (key, val) => {
      if (forTool) { const st = GP.annotations.style(kind); st[key] = val; GP.annotations.saveStyle(kind, st); return; }
      v.doc.pushUndo(tr('Change properties'));
      for (const m of sel) { if (m.locked) continue; m.props[key] = val; if (key === 'label' && m.kind === 'stamp') app.restamp(m); m.modified = new Date().toISOString(); }
      v.doc.updateMarkups(sel);
    };
    const row = (label, input) => { const r = document.createElement('div'); r.className = 'form-row'; const l = document.createElement('label'); l.textContent = label; r.append(l, input); form.appendChild(r); return input; };
    const color = (key, label, allowNone) => {
      const wrap = document.createElement('div'); wrap.className = 'color-pick';
      const inp = document.createElement('input'); inp.type = 'color'; inp.value = props[key] || '#ffffff';
      const none = document.createElement('label'); none.className = 'none';
      none.innerHTML = `<input type="checkbox" ${props[key] ? '' : 'checked'}> ${tr('None')}`;
      inp.oninput = GP.debounce(() => { none.querySelector('input').checked = false; apply(key, inp.value); }, 120);
      none.querySelector('input').onchange = e => apply(key, e.target.checked ? null : inp.value);
      wrap.appendChild(inp); if (allowNone) wrap.appendChild(none);
      row(label, wrap);
      const pal = document.createElement('div'); pal.className = 'swatches';
      ['#d00000', '#ff7f00', '#ffdc00', '#00a000', '#0050ff', '#7f00ff', '#000000', '#808080', '#ffffff'].forEach(c => { const s = document.createElement('span'); s.style.background = c; s.onclick = () => { inp.value = c; apply(key, c); }; pal.appendChild(s); });
      form.lastChild.appendChild(pal);
    };
    const num = (key, label, min, max, step) => { const i = document.createElement('input'); i.type = 'number'; i.min = min; i.max = max; i.step = step; i.value = props[key]; i.onchange = () => apply(key, parseFloat(i.value)); row(label, i); };
    const sel2 = (key, label, opts) => { const s = document.createElement('select'); opts.forEach(([val, l]) => { const o = document.createElement('option'); o.value = val; o.textContent = l; if (String(props[key]) === String(val)) o.selected = true; s.appendChild(o); }); s.onchange = () => apply(key, s.value === 'true' ? true : s.value === 'false' ? false : s.value); row(label, s); };
    const chk = (key, label) => { const i = document.createElement('input'); i.type = 'checkbox'; i.checked = !!props[key]; i.onchange = () => apply(key, i.checked); const r = row(label, i); };
    const txt = (key, label) => { const i = document.createElement('input'); i.value = props[key] || ''; i.onchange = () => apply(key, i.value); row(label, i); };
    if (keys.includes('stroke')) color('stroke', ['highlight', 'underline', 'strikeout', 'note', 'm_count', 'comment', 'stamp'].includes(kind) ? tr('Color') : tr('Line color'), ['textbox', 'rect', 'ellipse', 'circle', 'polygon', 'cloud', 'mask', 'callout', 'date'].includes(kind));
    if (keys.includes('fill')) color('fill', tr('Fill'), true);
    if (keys.includes('text_color')) color('text_color', tr('Text color'));
    if (keys.includes('width')) num('width', tr('Line width (pt)'), 0, 50, 0.25);
    if (keys.includes('font')) sel2('font', tr('Font'), [['Helvetica', 'Helvetica'], ['Times', 'Times'], ['Courier', 'Courier']]);
    if (keys.includes('fontsize')) num('fontsize', tr('Font size'), 4, 144, 1);
    if (keys.includes('cloud')) chk('cloud', tr('Cloudy border'));
    if (['rect', 'ellipse', 'polygon', 'line', 'arrow', 'polyline', 'circle'].includes(kind)) chk('dash', tr('Dashed'));
    if (keys.includes('head')) sel2('head', tr('Arrow head'), [['open', tr('Open')], ['closed', tr('Closed')]]);
    if (keys.includes('group')) txt('group', tr('Count group'));
    if (keys.includes('depth')) num('depth', tr('Depth (page unit)'), 0, 1e6, 0.1);
    if (keys.includes('label')) {
      const s = document.createElement('select');
      const opts = GP.stamps.PRESETS.concat(GP.stamps.FORM_PRESETS).concat(GP.stamps.library().map(l => GP.stamps.IMAGE_PREFIX + l.name));
      if (!opts.includes(props.label)) opts.unshift(props.label);
      opts.forEach(o => { const op = document.createElement('option'); op.value = o; op.textContent = o.replace(GP.stamps.FORM_PREFIX, tr('Fill-in: ')).replace(GP.stamps.IMAGE_PREFIX, tr('Image: ')); if (o === props.label) op.selected = true; s.appendChild(op); });
      s.onchange = () => apply('label', s.value);
      row(tr('Stamp'), s);
      chk('name', tr('Show my name')); chk('date', tr('Show the date'));
    }
    if (keys.includes('for')) sel2('for', tr('Placeholder for'), [['signature', tr('Signature')], ['initials', tr('Initials')]]);
    if (keys.includes('opacity')) {
      const i = document.createElement('input'); i.type = 'range'; i.min = 0.1; i.max = 1; i.step = 0.05; i.value = props.opacity;
      i.onchange = () => apply('opacity', parseFloat(i.value)); row(tr('Opacity'), i);
    }
    if (sel.length === 1) {
      const m = sel[0];
      if (m.text != null && ['textbox', 'callout', 'note', 'comment', 'date', 'highlight', 'rect', 'cloud', 'ellipse', 'polygon', 'line', 'arrow', 'm_length', 'm_area'].includes(m.kind)) {
        const t = document.createElement('textarea'); t.rows = 3; t.value = m.text || '';
        t.onchange = () => { v.doc.pushUndo(tr('Edit text')); m.text = t.value; v.doc.updateMarkups([m]); };
        row(tr('Comment'), t);
      }
      const st = document.createElement('select');
      [''].concat(P.STATUSES).forEach(s => { const o = document.createElement('option'); o.value = s; o.textContent = s || '—'; if (s === m.status) o.selected = true; st.appendChild(o); });
      st.onchange = () => GP.review.setStatus(v.doc, [m], st.value);
      row(tr('Status'), st);
      const au = document.createElement('input'); au.value = m.author || '';
      au.onchange = () => { v.doc.pushUndo(tr('Author')); m.author = au.value; v.doc.updateMarkups([m]); };
      row(tr('Author'), au);
      const lk = document.createElement('input'); lk.type = 'checkbox'; lk.checked = !!m.locked;
      lk.onchange = () => { v.doc.pushUndo(tr('Lock')); m.locked = lk.checked; v.doc.updateMarkups([m]); };
      row(tr('Locked'), lk);
      P.geometry(app, v, m, form, row);
      if (GP.annotations.isMeasure(m.kind) && m.kind !== 'm_count') {
        const val = GP.measure.measureText(m.kind, m.pts, v.doc.scaleFor(m), m.props.group, m.props);
        form.insertAdjacentHTML('beforeend', `<div class="measure-val">${GP.esc(val).replace(/\n/g, '<br>')}</div><div class="hint">${GP.esc(GP.measure.describe(v.doc.scaleFor(m)))}</div>`);
      }
    }
    if (sel.length) P.customFields(app, v, sel, form);
    el.appendChild(form);
    const btns = document.createElement('div');
    btns.className = 'panel-bar';
    if (!forTool) {
      btns.innerHTML = `<button data-a="def">${tr('Set as default style')}</button><button data-a="chest">${tr('Add to tool chest')}</button>`;
      btns.onclick = e => {
        if (e.target.dataset.a === 'def') { GP.annotations.saveStyle(kind, sel[0].props); GP.dialogs.toast(tr('Saved as the default for this tool')); }
        if (e.target.dataset.a === 'chest') app.addToChest(sel[0]);
      };
    } else {
      btns.innerHTML = `<button data-a="reset">${tr('Reset to defaults')}</button>`;
      btns.onclick = () => { GP.settings.remove('style.' + kind); P.properties(app, el); };
    }
    el.appendChild(btns);
  };

  // ---------------------------------------------------------------- geometry: exact sizes and positions
  /** Drawing units <-> page points for page i (x from the left edge, y up from the bottom edge). */
  function units(doc, i) {
    const sc = doc.scale(i), b = doc.bounds(i), Cad = GP.Cad;
    return {
      sc, len: v => GP.measure.fmtLength(v * sc.f, sc.unit), parse: t => Cad.parseLen(t, sc),
      x: px => GP.measure.fmtLength((px - b[0]) * sc.f, sc.unit), y: py => GP.measure.fmtLength((b[3] - py) * sc.f, sc.unit),
      px: t => b[0] + Cad.parseLen(t, sc), py: t => b[3] - Cad.parseLen(t, sc),
    };
  }
  P.units = units;
  /** Exact geometry of one markup, typed in drawing units: length and angle of a line, the
   *  position and size of a box, the radius of a circle; area and perimeter of a shape. */
  P.geometry = function (app, v, m, form, row) {
    const doc = v.doc, U = units(doc, m.page), A = GP.annotations;
    const head = document.createElement('div'); head.className = 'props-sub'; head.textContent = tr('Geometry');
    const fields = [];
    const field = (label, value, set, ro) => {
      const i = document.createElement('input'); i.value = value; i.className = 'geo';
      if (ro) i.readOnly = true;
      else i.onchange = () => {
        const ok = (() => { try { return set(i.value.trim()); } catch (e) { return false; } })();
        if (ok === false) { i.classList.add('bad'); setTimeout(() => i.classList.remove('bad'), 900); return; }
        m.modified = new Date().toISOString(); doc.updateMarkups([m]);
      };
      fields.push([label, i]);
    };
    const edit = fn => v2 => { const before = JSON.stringify([m.pts, m.rect]); doc.pushUndo(tr('Change size')); const r = fn(v2); if (r === false) { doc.undo(); return false; } return JSON.stringify([m.pts, m.rect]) !== before; };
    const two = ['line', 'arrow', 'm_length'].includes(m.kind) && m.pts && m.pts.length === 2;
    if (two) {
      const [a, b] = m.pts, L = GP.dist(a, b), ang = (Math.atan2(a[1] - b[1], b[0] - a[0]) * 180 / Math.PI + 360) % 360;
      field(tr('Length'), U.len(L), edit(t => { const n = U.parse(t); if (!(n > 0)) return false; const d = GP.dist(m.pts[0], m.pts[1]) || 1; m.pts[1] = [m.pts[0][0] + (m.pts[1][0] - m.pts[0][0]) * n / d, m.pts[0][1] + (m.pts[1][1] - m.pts[0][1]) * n / d]; }));
      field(tr('Angle (°)'), (+ang.toFixed(2)) + '', edit(t => { const g = parseFloat(t) * Math.PI / 180; if (!isFinite(g)) return false; const d = GP.dist(m.pts[0], m.pts[1]); m.pts[1] = [m.pts[0][0] + d * Math.cos(g), m.pts[0][1] - d * Math.sin(g)]; }));
      field(tr('Start X, Y'), U.x(a[0]) + ', ' + U.y(a[1]), edit(t => { const [x, y] = t.split(',').map(s2 => s2.trim()); const q = [U.px(x), U.py(y)]; if (!q.every(isFinite)) return false; const dx = q[0] - m.pts[0][0], dy = q[1] - m.pts[0][1]; m.pts = m.pts.map(p => [p[0] + dx, p[1] + dy]); }));
    } else if (m.kind === 'circle' || m.kind === 'm_radius') {
      const c = m.pts[0], r = GP.dist(c, m.pts[1]);
      field(tr('Radius'), U.len(r), edit(t => { const n = U.parse(t); if (!(n > 0)) return false; const d = GP.dist(m.pts[0], m.pts[1]) || 1; m.pts[1] = [m.pts[0][0] + (m.pts[1][0] - m.pts[0][0]) * n / d, m.pts[0][1] + (m.pts[1][1] - m.pts[0][1]) * n / d]; }));
      field(tr('Diameter'), U.len(2 * r), edit(t => { const n = U.parse(t) / 2; if (!(n > 0)) return false; const d = GP.dist(m.pts[0], m.pts[1]) || 1; m.pts[1] = [m.pts[0][0] + (m.pts[1][0] - m.pts[0][0]) * n / d, m.pts[0][1] + (m.pts[1][1] - m.pts[0][1]) * n / d]; }));
      field(tr('Center X, Y'), U.x(c[0]) + ', ' + U.y(c[1]), edit(t => { const [x, y] = t.split(',').map(s2 => s2.trim()); const q = [U.px(x), U.py(y)]; if (!q.every(isFinite)) return false; const dx = q[0] - c[0], dy = q[1] - c[1]; m.pts = m.pts.map(p => [p[0] + dx, p[1] + dy]); }));
    } else if (m.rect && (!m.pts || m.kind === 'callout')) {
      const r = m.rect;
      field(tr('Width'), U.len(r[2] - r[0]), edit(t => { const n = U.parse(t); if (!(n > 0)) return false; m.rect[2] = m.rect[0] + n; }));
      field(tr('Height'), U.len(r[3] - r[1]), edit(t => { const n = U.parse(t); if (!(n > 0)) return false; m.rect[1] = m.rect[3] - n; }));
      field(tr('Lower left X, Y'), U.x(r[0]) + ', ' + U.y(r[3]), edit(t => { const [x, y] = t.split(',').map(s2 => s2.trim()); const q = [U.px(x), U.py(y)]; if (!q.every(isFinite)) return false; const dx = q[0] - m.rect[0], dy = q[1] - m.rect[3]; A.move(m, dx, dy); }));
    } else if (m.pts && m.pts.length > 1) {
      const P2 = GP.Cad.pathOf(m), closed = P2 && P2.closed;
      const len = (pts, cl) => { let s2 = 0; for (let k = 1; k < pts.length; k++) s2 += GP.dist(pts[k - 1], pts[k]); if (cl) s2 += GP.dist(pts[pts.length - 1], pts[0]); return s2; };
      if (closed) {
        const area = GP.measure.area(m.pts) * Math.pow(U.sc.f / GP.measure.UNITS[U.sc.unit === 'ft-in' ? 'ft' : U.sc.unit], 2);
        field(tr('Area'), area.toFixed(2) + ' ' + (U.sc.unit === 'ft-in' ? 'sq ft' : 'sq ' + U.sc.unit), null, true);
        field(tr('Perimeter'), U.len(len(m.pts, true)), null, true);
      } else field(tr('Length'), U.len(len(P2 ? P2.pts : m.pts, false)), null, true);
      field(tr('Points'), String(m.pts.length), null, true);
      const bb = A.bbox(m);
      field(tr('Width × height'), U.len(bb[2] - bb[0]) + ' × ' + U.len(bb[3] - bb[1]), null, true);
    }
    if (!fields.length) return;
    form.appendChild(head);
    fields.forEach(([l, i]) => row(l, i));
  };

  // ---------------------------------------------------------------- custom columns
  /** Columns of your own for markups (Trade, Cost code, Responsible, Due...): defined once,
   *  filled in Properties, shown in the Markups list and its exports. */
  P.columns = () => GP.settings.get('custom_columns', []);
  P.customFields = function (app, v, sel, form) {
    const cols = P.columns();
    const head = document.createElement('div'); head.className = 'props-sub';
    head.innerHTML = `${tr('Custom columns')} <a href="#" class="cc-edit">${tr('Edit columns...')}</a>`;
    head.querySelector('.cc-edit').onclick = e => { e.preventDefault(); P.editColumns(app); };
    form.appendChild(head);
    const val = name => { const vals = [...new Set(sel.map(m => (m.props.custom || {})[name] == null ? '' : String((m.props.custom || {})[name])))]; return vals.length === 1 ? vals[0] : ''; };
    for (const c of cols) {
      let inp;
      if (c.type === 'formula') {
        inp = document.createElement('output'); inp.className = 'cc-val';
        const vals = [...new Set(sel.map(m => String(GP.review.cell(v.doc, m, c))))];
        inp.textContent = vals.length === 1 ? vals[0] : tr('(varies)'); inp.title = c.formula || '';
        const r = document.createElement('div'); r.className = 'form-row'; const l = document.createElement('label'); l.textContent = c.name + ' ƒ'; r.append(l, inp); form.appendChild(r);
        continue;
      }
      if (c.type === 'choice') { inp = document.createElement('select'); [''].concat(c.options || []).forEach(o => { const op = document.createElement('option'); op.value = o; op.textContent = o || '—'; inp.appendChild(op); }); inp.value = val(c.name); }
      else { inp = document.createElement('input'); inp.type = c.type === 'number' ? 'number' : c.type === 'date' ? 'date' : 'text'; inp.value = val(c.name); }
      inp.onchange = () => {
        v.doc.pushUndo(tr('Change {c}').replace('{c}', c.name));
        for (const m of sel) { if (m.locked) continue; m.props.custom = Object.assign({}, m.props.custom || {}); if (inp.value === '') delete m.props.custom[c.name]; else m.props.custom[c.name] = c.type === 'number' ? parseFloat(inp.value) : inp.value; m.modified = new Date().toISOString(); }
        v.doc.updateMarkups(sel);
      };
      const r = document.createElement('div'); r.className = 'form-row'; const l = document.createElement('label'); l.textContent = c.name; r.append(l, inp); form.appendChild(r);
    }
    if (!cols.length) form.insertAdjacentHTML('beforeend', `<div class="hint">${tr('Add columns of your own (trade, cost code, who is responsible...) to fill in for each markup.')}</div>`);
  };
  P.editColumns = async function (app) {
    let cols = P.columns().map(c => Object.assign({}, c));
    const body = document.createElement('div'); body.className = 'cols-edit';
    const draw = () => {
      body.innerHTML = `<table class="cols"><tr><th>${tr('Name')}</th><th>${tr('Type')}</th><th>${tr('Choices (comma separated)')}</th><th></th></tr>${cols.map((c, k) => `<tr data-k="${k}"><td><input data-f="name" value="${GP.esc(c.name)}"></td><td><select data-f="type">${[['text', tr('Text')], ['number', tr('Number')], ['choice', tr('Choice')], ['date', tr('Date')], ['formula', tr('Formula')]].map(([t, l]) => `<option value="${t}" ${c.type === t ? 'selected' : ''}>${l}</option>`).join('')}</select></td><td>${c.type === 'formula' ? `<input data-f="formula" class="cc-formula" placeholder="${GP.esc(tr('e.g. Area * 4.5'))}" value="${GP.esc(c.formula || '')}"><input data-f="decimals" type="number" min="0" max="6" title="${GP.esc(tr('Decimal places'))}" value="${GP.esc(c.decimals == null ? 2 : c.decimals)}" style="width:44px"><div class="cc-err hint"></div>` : `<input data-f="options" value="${GP.esc((c.options || []).join(', '))}" ${c.type === 'choice' ? '' : 'disabled'}>`}</td><td><button data-x="${k}">✕</button></td></tr>`).join('')}</table><button class="cols-add">${tr('Add column')}</button>`;
    };
    draw();
    body.addEventListener('input', e => {
      const tr2 = e.target.closest('tr[data-k]'); if (!tr2) return; const c = cols[+tr2.dataset.k], f = e.target.dataset.f;
      if (f === 'options') c.options = e.target.value.split(',').map(x => x.trim()).filter(Boolean); else c[f] = e.target.value;
      if (f === 'formula') { const er = tr2.querySelector('.cc-err'); try { GP.review.compile(c.formula); er.textContent = ''; } catch (x) { er.textContent = x.message; } }
      if (f === 'type') draw();
    });
    body.addEventListener('change', e => { if (e.target.dataset.f === 'type') { const c = cols[+e.target.closest('tr').dataset.k]; c.type = e.target.value; draw(); } });
    body.addEventListener('click', e => { if (e.target.classList.contains('cols-add')) { cols.push({ name: tr('Column {n}').replace('{n}', cols.length + 1), type: 'text' }); draw(); } if (e.target.dataset.x != null) { cols.splice(+e.target.dataset.x, 1); draw(); } });
    body.insertAdjacentHTML('beforeend', '');
    const help = document.createElement('p'); help.className = 'hint cc-help';
    help.textContent = tr('Formulas use + - * / ^ ( ), round(x, 2), ceil, floor, min, max, abs, sqrt, if(test, a, b), and: Length, Area, Perimeter, Volume, Depth, Count, Value, Page, Plan, Rise, Height, Wall_area, Slope (%), and other number columns by name (Unit_cost, or [Unit cost]).');
    const wrapB = document.createElement('div'); wrapB.append(body, help);
    const ok = await GP.dialogs.modal(tr('Custom columns'), wrapB, [{ label: tr('Cancel'), value: false }, { label: tr('OK'), value: true, primary: true }], { wide: true });
    if (!ok) return false;
    cols = cols.filter(c => c.name && c.name.trim()).map(c => Object.assign({ name: c.name.trim(), type: c.type || 'text', options: c.type === 'choice' ? (c.options || []) : undefined }, c.type === 'formula' ? { formula: c.formula || '', decimals: c.decimals === '' || c.decimals == null ? 2 : +c.decimals } : {}));
    GP.settings.set('custom_columns', cols);
    app.refreshSide && app.refreshSide();
    app.markupsList && app.markupsList.rebuild && app.markupsList.rebuild();
    return true;
  };

  // ---------------------------------------------------------------- tool chest
  P.chest = function (app, el) { GP.chest.render(app, el); };
})();
