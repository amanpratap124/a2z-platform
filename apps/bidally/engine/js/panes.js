/* Split screen and page windows.
 * The document area can be split side by side, one above the other, or both ways (four panes).
 * Each pane has a tab on top: which document it shows, its page, a button to move it into its
 * own window, and a close button. Any pane - or the document itself - can be opened in a new
 * window that can be dragged to another screen; the window has the same tab on top. All panes
 * and windows show the same open document, so a markup made in one shows up in all of them.
 * The pane or window last clicked is the one menus, tools and keys work on. */
(function () {
  'use strict';
  const GP = window.GP, tr = GP.tr;
  const COUNT = { single: 1, v: 2, h: 2, grid: 4 };

  class Panes {
    constructor(app) {
      this.app = app;
      this.mode = 'single';
      this.extra = [];            // split panes besides the main one: {el, head, body, view}
      this.pops = [];             // page windows: {w, el, head, body, view}
      this.sx = 0.5; this.sy = 0.5;
      const views = app.viewsEl, center = views.parentElement;
      this.grid = document.createElement('div');
      this.grid.className = 'panes';
      center.insertBefore(this.grid, views);
      this.main = this._pane(document, true);
      this.main.body.appendChild(views);
      this.grid.appendChild(this.main.el);
      this.dv = Object.assign(document.createElement('div'), { className: 'pane-split v' });
      this.dh = Object.assign(document.createElement('div'), { className: 'pane-split h' });
      this.grid.append(this.dv, this.dh);
      this._divider(this.dv, 'x'); this._divider(this.dh, 'y');
      GP.on('page-changed', () => this.updateHeads());
      GP.on('zoom-changed', () => this.updateHeads());
      GP.on('doc-changed', (d, what) => { if (what !== 'view') this.updateHeads(); });
      window.addEventListener('focus', () => { const f = app.focusExtra; if (f && f.pane && f.pane.pop) app.setFocusView(null); });
      window.addEventListener('pagehide', () => this.pops.slice().forEach(p => { try { p.w.close(); } catch (e) { } }));
      GP.uiDoc = () => { const f = app.focusView && app.focusView(), P = f && f.pane; return P && P.pop && P.w && !P.w.closed ? P.w.document : document; };
      this.layout();
    }

    // ---------------------------------------------------------------- pane elements
    _pane(doc, isMain, isPop) {
      const el = doc.createElement('div');
      el.className = 'pane' + (isMain ? ' main' : '') + (isPop ? ' pop' : '');
      el.innerHTML = `<div class="pane-head"><span class="pane-grip">${GP.icon('pages', 14)}</span><select class="pd" title="${tr('Document shown here')}"></select>
        <span class="pnav"><button class="pprev" title="${tr('Previous page')}">‹</button><input class="ppg" title="${tr('Page')}"><span class="pof"></span><button class="pnext" title="${tr('Next page')}">›</button></span>
        <span class="pzoom"><button class="pzo" title="${tr('Zoom out')}">−</button><button class="pfit" title="${tr('Fit page')}">${tr('Fit')}</button><button class="pzi" title="${tr('Zoom in')}">+</button></span>
        <span class="sp"></span>
        ${isPop ? `<button class="pdock" title="${tr('Put this window back into the main window as a split pane')}">${tr('Dock')}</button>` : `<button class="po" title="${tr('Open in a new window (drag it to another screen)')}">${GP.icon('popout', 14)}</button>`}
        <button class="pc" title="${tr('Close')}">×</button></div><div class="pane-body"></div>`;
      const P = { el, head: el.querySelector('.pane-head'), body: el.querySelector('.pane-body'), main: !!isMain, pop: !!isPop };
      const view = () => P.main ? (this.app.docs[this.app.active] || {}).view : P.view;
      const q = s => el.querySelector(s);
      q('.pd').onchange = e => this.showDoc(P, +e.target.value);
      q('.pprev').onclick = () => { const v = view(); v && v.gotoPage(v.currentPage() - 1); };
      q('.pnext').onclick = () => { const v = view(); v && v.gotoPage(v.currentPage() + 1); };
      q('.ppg').onkeydown = e => { e.stopPropagation(); if (e.key === 'Enter') { const v = view(); v && v.gotoPage(parseInt(e.target.value, 10) - 1); } };
      q('.pzo').onclick = () => { const v = view(); v && v.zoomOut(); };
      q('.pzi').onclick = () => { const v = view(); v && v.zoomIn(); };
      q('.pfit').onclick = () => { const v = view(); v && v.fitPage(); };
      if (q('.po')) q('.po').onclick = () => this.popout(view(), P.main ? null : P);
      if (q('.pdock')) q('.pdock').onclick = () => this.dock(P);
      q('.pc').onclick = () => this.close(P);
      el.addEventListener('pointerdown', () => this.app.setFocusView(P.main ? null : P.view), true);
      return P;
    }
    _divider(d, axis) {
      d.addEventListener('pointerdown', e => {
        e.preventDefault();
        const r = this.grid.getBoundingClientRect();
        const mv = ev => {
          if (axis === 'x') this.sx = GP.clamp((ev.clientX - r.left) / r.width, 0.15, 0.85);
          else this.sy = GP.clamp((ev.clientY - r.top) / r.height, 0.15, 0.85);
          this.layout();
        };
        const up = () => { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); };
        window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up);
      });
      d.addEventListener('dblclick', () => { if (axis === 'x') this.sx = 0.5; else this.sy = 0.5; this.layout(); });
    }
    _newView(P, entry, page, zoom) {
      if (P.view) P.view.destroy();
      P.view = new GP.DocumentView(this.app, entry.doc, P.body);
      if (this.app.night) P.view.setNight(true);
      P.view.pane = P;
      const W = P.view.win;
      W.setTimeout(() => { if (P.view._dead) return; P.view.gotoPage(page || 0); if (zoom === 'fit') P.view.fitPage(); else if (zoom) { P.view.setZoom(zoom); P.view.gotoPage(page || 0); } this.updateHeads(); }, 60);
      return P.view;
    }

    // ---------------------------------------------------------------- split modes
    views() { return this.extra.map(p => p.view).concat(this.pops.map(p => p.view)).filter(v => v && !v._dead); }
    toggle(mode) { this.set(this.mode === mode ? 'single' : mode); }
    set(mode) {
      const app = this.app, main = app.docs[app.active];
      if (mode !== 'single' && !main) { GP.dialogs.toast(tr('Open a document first')); return; }
      const want = COUNT[mode] - 1;
      while (this.extra.length > want) this._remove(this.extra[this.extra.length - 1]);
      const src = app.view() || main.view, entry = app.docs.find(d => d.doc === src.doc) || main;
      while (this.extra.length < want) {
        const P = this._pane(document);
        this.grid.insertBefore(P.el, this.dv);
        this.extra.push(P);
        // each new pane starts on the next sheet, so sheets can be compared straight away
        const page = GP.clamp(src.currentPage() + this.extra.length, 0, entry.doc.pageCount - 1);
        this._newView(P, entry, page, 'fit');
      }
      this.mode = want ? mode : 'single';
      this.layout();
      app.refreshChecks();
    }
    _remove(P) {
      if (P.view) P.view.destroy();
      P.el.remove();
      this.extra = this.extra.filter(x => x !== P);
      if (this.app.focusExtra === P.view) this.app.setFocusView(null);
    }
    /** Close a pane (its tab's ×). Closing the main pane shows the next pane's document there. */
    close(P) {
      if (P.pop) { try { P.w.close(); } catch (e) { } return; }
      if (P.main) {
        const n = this.extra[0];
        if (!n) return;
        const k = this.app.docs.findIndex(d => d.doc === n.view.doc), page = n.view.currentPage(), zoom = n.view.zoom;
        if (k >= 0) this.app.activate(k);
        const mv = this.app.docs[this.app.active].view;
        mv.setZoom(zoom); mv.gotoPage(page);
        P = n;
      }
      this._remove(P);
      const n = this.extra.length;
      this.mode = n === 0 ? 'single' : n === 1 ? (this.mode === 'grid' ? 'v' : this.mode) : 'grid';
      this.layout();
      this.app.refreshChecks();
    }
    /** Show another open document in a pane or window. */
    showDoc(P, k) {
      const entry = this.app.docs[k];
      if (!entry) return;
      if (P.main) { this.app.activate(k); return; }
      this._newView(P, entry, 0, null);
      this.app.setFocusView(P.view);
      if (P.pop) P.w.document.title = entry.doc.name + ' - Guava PDF';
    }
    layout() {
      const g = this.grid, n = 1 + this.extra.length, m = this.mode;
      g.dataset.mode = m; g.dataset.n = n;
      const c = `calc(${this.sx * 100}% - 3px) calc(${(1 - this.sx) * 100}% - 3px)`, r = `calc(${this.sy * 100}% - 3px) calc(${(1 - this.sy) * 100}% - 3px)`;
      g.style.gridTemplateColumns = m === 'v' || m === 'grid' ? c : '100%';
      g.style.gridTemplateRows = m === 'h' || m === 'grid' ? r : '100%';
      this.extra.forEach((P, j) => { P.el.style.gridColumn = m === 'grid' && n === 3 && j === 1 ? '1 / span 2' : ''; });
      this.dv.hidden = !(m === 'v' || m === 'grid'); this.dh.hidden = !(m === 'h' || m === 'grid');
      this.dv.style.left = `calc(${this.sx * 100}% - 3px)`; this.dh.style.top = `calc(${this.sy * 100}% - 3px)`;
      this.markFocus();
      this.updateHeads();
    }
    markFocus() {
      const f = this.app.focusView && this.app.focusView();
      this.main.el.classList.toggle('focus', this.mode !== 'single' && !f);
      this.extra.concat(this.pops).forEach(P => P.el.classList.toggle('focus', !!f && P.view === f));
    }
    updateHeads() {
      const app = this.app;
      const fill = (P, v) => {
        const sel = P.el.querySelector('.pd'), names = app.docs.map((d, k) => `<option value="${k}">${GP.esc((d.doc.dirty ? '● ' : '') + d.doc.name)}</option>`).join('');
        if (sel._names !== names) { sel.innerHTML = names; sel._names = names; }
        if (!v) return;
        sel.value = String(app.docs.findIndex(d => d.doc === v.doc));
        const inp = P.el.querySelector('.ppg');
        if (P.el.ownerDocument.activeElement !== inp) inp.value = v.currentPage() + 1;
        P.el.querySelector('.pof').textContent = '/ ' + v.doc.pageCount;
        P.el.querySelector('.pc').hidden = P.main && !this.extra.length;
      };
      const mv = (app.docs[app.active] || {}).view;
      fill(this.main, mv);
      this.extra.forEach(P => fill(P, P.view));
      this.pops.forEach(P => { fill(P, P.view); try { P.w.document.title = (P.view.doc.name || '') + ' - Guava PDF'; } catch (e) { } });
    }
    /** Close panes and windows showing a document that's being closed. */
    forget(doc) {
      this.extra.filter(P => P.view && P.view.doc === doc).forEach(P => this._remove(P));
      this.pops.filter(P => P.view && P.view.doc === doc).forEach(P => { try { P.w.close(); } catch (e) { } this._popGone(P); });
      const n = this.extra.length;
      this.mode = n === 0 ? 'single' : n === 1 ? (this.mode === 'grid' ? 'v' : this.mode) : 'grid';
      this.layout();
    }

    // ---------------------------------------------------------------- page windows
    /** Open a view of a document in its own window (from a pane: the pane moves into it). */
    popout(src, fromPane) {
      const app = this.app;
      src = src || app.view();
      if (!src) { GP.dialogs.toast(tr('Open a document first')); return null; }
      const entry = app.docs.find(d => d.doc === src.doc);
      const page = src.currentPage(), zoom = src.zoom;
      const sw = window.screen || {}, W = Math.min(1280, (sw.availWidth || 1400) - 80), H = Math.min(900, (sw.availHeight || 900) - 80);
      const w = window.open('', '', `popup=yes,width=${W},height=${H},left=${(window.screenX || 0) + 60},top=${(window.screenY || 0) + 60}`);
      if (!w) { GP.dialogs.alert(tr('The new window was blocked. Allow pop-up windows for Guava PDF and try again.')); return null; }
      const css = new URL('css/app.css', location.href).href;
      w.document.open();
      w.document.write(`<!doctype html><html data-theme="${document.documentElement.dataset.theme || 'light'}"><head><meta charset="utf-8"><title>${GP.esc(entry.doc.name)} - Guava PDF</title><link rel="stylesheet" href="${css}"></head><body class="gp-pop"></body></html>`);
      w.document.close();
      const P = this._pane(w.document, false, true);
      P.w = w;
      w.document.body.appendChild(P.el);
      this.pops.push(P);
      this._newView(P, entry, page, zoom);
      app.bindKeys(w.document);
      w.addEventListener('focus', () => app.setFocusView(P.view));
      w.addEventListener('pagehide', () => this._popGone(P));
      w.addEventListener('beforeunload', () => this._popGone(P));
      if (fromPane) this.close(fromPane);
      app.setFocusView(P.view);
      this.updateHeads();
      try { w.focus(); } catch (e) { }
      return P;
    }
    _popGone(P) {
      if (!this.pops.includes(P)) return;
      this.pops = this.pops.filter(x => x !== P);
      if (P.view) P.view.destroy();
      if (this.app.focusExtra === P.view) this.app.setFocusView(null);
      this.app.refreshSide && this.app.refreshSide();
    }
    /** Put a page window back into the main window as a split pane. */
    dock(P) {
      const v = P.view, entry = this.app.docs.find(d => d.doc === v.doc), page = v.currentPage(), zoom = v.zoom;
      try { P.w.close(); } catch (e) { }
      this._popGone(P);
      if (this.extra.length >= 3) return;
      const Q = this._pane(document);
      this.grid.insertBefore(Q.el, this.dv);
      this.extra.push(Q);
      this._newView(Q, entry, page, zoom);
      const n = this.extra.length;
      this.mode = n === 1 ? (this.mode === 'h' ? 'h' : 'v') : 'grid';
      this.layout();
      this.app.setFocusView(Q.view);
      this.app.refreshChecks();
    }
    syncTheme() { this.pops.forEach(P => { try { P.w.document.documentElement.dataset.theme = document.documentElement.dataset.theme; } catch (e) { } }); }
  }
  GP.Panes = Panes;
})();
