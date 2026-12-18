/* One document's scrolling page view.
 * Pages are rendered by the PDF engine into canvases (only the ones on screen); when a page would be
 * too big to render whole at the current zoom (large CAD sheets), the visible part is drawn
 * sharp as a tile over a lower resolution image of the whole page. Markups are drawn on top
 * as SVG (annotations.js) so editing them is instant. */
(function () {
  'use strict';
  const GP = window.GP, tr = GP.tr;
  const GAP = 12, MAX_PIXELS = 12e6;
  const PREVIEW_PX = 2e6, PREVIEW_MAX = 2.5;        // the whole-page picture: at most this many pixels, at most 2.5 per point
  const PTILE = 1024;                                // the whole-page picture is drawn in pieces this big
  const TILE = 768, MAX_TILES = 96;                  // sharp tiles, device pixels square; how many are kept

  class DocumentView {
    constructor(app, doc, host) {
      this.app = app; this.doc = doc;
      this.win = (host.ownerDocument && host.ownerDocument.defaultView) || window;     // a page window on another screen has its own
      this.zoom = 1; this.selection = new Set(); this._tick = 0;
      this.el = document.createElement('div');
      this.el.className = 'docview';
      this.el.tabIndex = 0;
      this.inner = document.createElement('div');
      this.inner.className = 'docview-inner';
      this.el.appendChild(this.inner);
      host.appendChild(this.el);
      this.pages = [];
      this.renderQueue = new Set();
      this.nightMode = false;
      this.showMarkups = true;
      // 'continuous': all pages in one scrolling column; 'single': one sheet at a time
      this.single = (app.pageLayout || GP.settings.get('page_layout', 'continuous')) === 'single';
      this.cur = 0;
      this.tools = new GP.PageTools(this);
      this.el.addEventListener('scroll', () => { this._schedule(); GP.emit('view-scrolled', this); });
      this.el.addEventListener('wheel', e => this._wheel(e), { passive: false });
      // a click on the grey beside the pages, with a drawing tool in hand, puts the tool down
      this.el.addEventListener('pointerdown', e => {
        if (e.button !== 0 || e.target.closest('.page')) return;
        const r = this.el.getBoundingClientRect();
        if (e.clientX - r.left >= this.el.clientWidth || e.clientY - r.top >= this.el.clientHeight) return;      // (the scroll bars)
        if (this.tools.draft || (this.app.cad && this.app.cad.busy && this.app.cad.busy())) return;
        this.app.leaveTool && this.app.leaveTool(this, null, null) && this.select([]);
      });
      this._ro = new this.win.ResizeObserver(() => { if (this._lastW !== this.el.clientWidth && this.pages.length) { this._lastW = this.el.clientWidth; this.layout(); } else this._schedule(); });      // (re-centred on a resize)
      this._ro.observe(this.el);
      this._onDoc = (d, what, page) => { if (d !== this.doc) return; this._docChanged(what, page); };
      GP.on('doc-changed', this._onDoc);
      this.build();
      if (GP.cursorFx) GP.cursorFx.attach(this);
      const z = GP.settings.get('open_zoom', 'fitwidth');
      this.win.requestAnimationFrame(() => { if (z === 'fitpage') this.fitPage(); else if (z === 'fitwidth') this.fitWidth(); else this.setZoom(parseFloat(z) || 1); });
    }
    destroy() { if (GP.cursorFx) GP.cursorFx.detach(this); this._ro.disconnect(); this.el.remove(); this._dead = true; }

    // ---- layout ----
    build() {
      this.inner.innerHTML = '';
      this.pages = [];
      for (let i = 0; i < this.doc.pageCount; i++) {
        const div = document.createElement('div');
        div.className = 'page';
        div.dataset.page = i;
        const canvas = document.createElement('canvas');
        canvas.className = 'page-canvas';
        const tile = document.createElement('canvas');
        tile.className = 'page-tile';
        const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        svg.classList.add('page-svg');
        const forms = document.createElement('div');
        forms.className = 'page-forms';
        const tl = document.createElement('div');
        tl.className = 'page-tiles';
        div.append(canvas, tl, tile, svg, forms);
        this.inner.appendChild(div);
        const pg = { i, div, canvas, tile, tl, svg, forms, renderedZoom: 0, tileKey: '', tiles: new Map(), asked: new Set(), pcver: -1 };
        this.pages.push(pg);
        this.tools.attach(pg);
      }
      this.layout();
    }
    layout() {
      let y = GAP, maxW = 0;
      const free = this.app.freePan;
      this.cur = GP.clamp(this.cur, 0, Math.max(0, this.pages.length - 1));
      for (const pg of this.pages) {
        const shown = !this.single || pg.i === this.cur;
        pg.div.style.display = shown ? '' : 'none';
        const b = this.doc.bounds(pg.i);
        pg.w = (b[2] - b[0]) * this.zoom; pg.h = (b[3] - b[1]) * this.zoom;
        // a turned view (Rotate view): the page keeps its own size and is turned in a slot of the turned size
        const R = this.rot || 0;
        pg.sw = R % 180 ? pg.h : pg.w; pg.sh = R % 180 ? pg.w : pg.h;
        pg.top = y;
        Object.assign(pg.div.style, { width: pg.w + 'px', height: pg.h + 'px', top: y + 'px', transformOrigin: '0 0',
          transform: R === 90 ? `translate(${pg.sw}px, 0) rotate(90deg)` : R === 180 ? `translate(${pg.w}px, ${pg.h}px) rotate(180deg)` : R === 270 ? `translate(0, ${pg.sh}px) rotate(270deg)` : '' });
        pg.svg.setAttribute('width', pg.w); pg.svg.setAttribute('height', pg.h);
        pg.svg.setAttribute('viewBox', `${b[0]} ${b[1]} ${b[2] - b[0]} ${b[3] - b[1]}`);
        if (!shown) { pg.top = -1e9; continue; }
        y = Math.round(y + pg.sh + GAP);            // pages start on whole pixels (a half pixel blurs a sheet)
        maxW = Math.max(maxW, pg.sw);
      }
      const padX = free ? this.el.clientWidth * 0.8 : 0;
      let padY = free ? this.el.clientHeight * 0.8 : 0;
      const innerW = Math.round(Math.max(maxW + 2 * GAP + 2 * padX, this.el.clientWidth));
      padY = Math.round(padY);
      this.inner.style.width = innerW + 'px';
      this.inner.style.height = (y + 2 * padY) + 'px';
      // centred, on a whole pixel (sharp lines: the pictures land pixel for pixel on the screen)
      for (const pg of this.pages) { if (pg.top < -1e8) continue; pg.div.style.left = Math.floor((innerW - pg.sw) / 2) + 'px'; pg.div.style.top = (pg.top + padY) + 'px'; pg.top += padY; }
      // markups: the pages in view now; the others shortly after (or when they come into view)
      const vis = new Set(this.visiblePages());
      this.pages.forEach(pg => { if (vis.has(pg)) this.drawMarkups(pg.i); });
      clearTimeout(this._mkT);
      this._mkT = this.win.setTimeout(() => { if (!this._dead) this.pages.forEach(pg => { if (pg.mkZoom !== this.zoom) this.drawMarkups(pg.i); }); }, 250);
      this._schedule();
    }

    // ---- zoom ----
    setZoom(z, anchor) {
      z = GP.clamp(z, 0.05, 64);
      const el = this.el;
      const ax = anchor ? anchor[0] : el.clientWidth / 2, ay = anchor ? anchor[1] : el.clientHeight / 2;
      const fx = (el.scrollLeft + ax) / (this.inner.offsetWidth || 1), fy = (el.scrollTop + ay) / (this.inner.offsetHeight || 1);
      // keep the point under the anchor fixed
      const pageAt = this.pageAtClient(ax, ay);
      this.zoom = z;
      this.layout();
      if (pageAt) {
        const pg = this.pages[pageAt.page];
        const q = this.pageToView(pg, pageAt.pt);
        el.scrollLeft = q[0] - ax;
        el.scrollTop = q[1] - ay;
      } else {
        el.scrollLeft = fx * this.inner.offsetWidth - ax; el.scrollTop = fy * this.inner.offsetHeight - ay;
      }
      GP.emit('zoom-changed', this);
    }
    zoomIn() { this.setZoom(this.zoom * 1.25); }
    zoomOut() { this.setZoom(this.zoom / 1.25); }
    fitWidth() {
      const i = this.currentPage(), b = this.doc.bounds(i);
      const top = this.pages[i] ? this.el.scrollTop - this.pages[i].top : 0;
      this.setZoom((this.el.clientWidth - 2 * GAP - 16) / (b[2] - b[0]));
      this.gotoPage(i, top > 0 ? top : 0);
    }
    fitPage() {
      const i = this.currentPage(), b = this.doc.bounds(i);
      this.setZoom(Math.min((this.el.clientWidth - 2 * GAP - 16) / (b[2] - b[0]), (this.el.clientHeight - 2 * GAP) / (b[3] - b[1])));
      this.gotoPage(i);
    }
    _wheel(e) {
      const cad = this.app.mouseMode === 'cad';
      if (e.ctrlKey || e.metaKey || cad) {
        e.preventDefault();
        const r = this.el.getBoundingClientRect();
        this.setZoom(this.zoom * Math.pow(1.0015, -e.deltaY), [e.clientX - r.left, e.clientY - r.top]);
      } else if (this.single) {
        // sheet by sheet: the wheel scrolls inside the sheet; pushing on past its top or
        // bottom edge turns to the previous or next sheet
        const el = this.el, dir = Math.sign(e.deltaY);
        if (!dir) return;
        const atEdge = dir > 0 ? el.scrollTop + el.clientHeight >= el.scrollHeight - 2 : el.scrollTop <= 1;
        if (!this.app.pageWheel) {
          if (!atEdge) { this._edge = 0; return; }
          e.preventDefault();
          if (++this._edge < 2) return;            // one extra wheel step at the edge before turning
        } else e.preventDefault();
        if (this._wheelLock) return;
        const n = GP.clamp(this.cur + dir, 0, this.doc.pageCount - 1);
        if (n === this.cur) return;
        this._edge = 0;
        this._wheelLock = true; setTimeout(() => { this._wheelLock = false; }, 250);
        this.gotoPage(n);
        if (dir < 0 && !this.app.pageWheel) el.scrollTop = el.scrollHeight;
      } else if (this.app.pageWheel) {
        e.preventDefault();
        if (this._wheelLock) return;
        this._wheelLock = true; setTimeout(() => { this._wheelLock = false; }, 180);
        this.gotoPage(GP.clamp(this.currentPage() + (e.deltaY > 0 ? 1 : -1), 0, this.doc.pageCount - 1));
      }
    }

    // ---- navigation ----
    currentPage() {
      if (this.single) return this.cur;
      // just went to a page (Page Down, Go to...) that can't scroll to the top - the last pages
      // of a document - it still counts as the current page until the view is scrolled
      if (this._nav && Math.abs(this.el.scrollTop - this._nav.top) < 2 && this._nav.zoom === this.zoom) return this._nav.i;
      const mid = this.el.scrollTop + this.el.clientHeight * 0.35;
      let best = 0;
      for (const pg of this.pages) if (pg.top <= mid) best = pg.i;
      return best;
    }
    gotoPage(i, offset = 0) {
      i = GP.clamp(i, 0, this.pages.length - 1);
      if (i !== this.currentPage()) this.remember();
      if (this.single && i !== this.cur) { this.cur = i; this.layout(); }
      const pg = this.pages[i];
      if (!pg) return;
      this.el.scrollTop = pg.top - GAP + offset;
      this._nav = { i, top: this.el.scrollTop, zoom: this.zoom };
      GP.emit('page-changed', this);
    }
    /** Scroll so a page point is in view (optionally flash a rect). */
    showRect(i, r, flash = true) {
      const pg = this.pages[i]; if (!pg) return;
      this.remember();
      if (this.single && i !== this.cur) { this.cur = i; this.layout(); }
      const q0 = this.pageToView(pg, [r[0], r[1]]), q1 = this.pageToView(pg, [r[2], r[3]]);
      const x = Math.min(q0[0], q1[0]), y = Math.min(q0[1], q1[1]);
      this.el.scrollTop = y - this.el.clientHeight / 3;
      this.el.scrollLeft = x - this.el.clientWidth / 3;
      if (flash) this.tools.flash(i, r);
    }
    /** Go to a drawing on a sheet: its title (r) is put in the lower part of the window, with
     *  the drawing above it in view, and flashed. */
    showDetail(i, r) {
      const pg = this.pages[i]; if (!pg) return;
      this.remember();
      if (this.single && i !== this.cur) { this.cur = i; this.layout(); }
      const q = this.pageToView(pg, [(r[0] + r[2]) / 2, r[3]]);
      const x = q[0], y = q[1];
      this.el.scrollTop = y - this.el.clientHeight * 0.75;
      this.el.scrollLeft = x - this.el.clientWidth / 2;
      this.tools.flash(i, [r[0] - 4, r[1] - 4, r[2] + 4, r[3] + 4]);
      GP.emit('page-changed', this);
    }
    // ---- previous / next view (as a browser's Back and Forward) ----
    viewState() { return { i: this.currentPage(), zoom: this.zoom, left: this.el.scrollLeft, top: this.el.scrollTop }; }
    /** Note where the view is before jumping somewhere else. */
    remember() {
      if (this._restoring || !this.pages.length) return;
      const h = this._hist || (this._hist = { back: [], fwd: [] }), s = this.viewState(), last = h.back[h.back.length - 1];
      if (last && last.i === s.i && Math.abs(last.top - s.top) < 4 && last.zoom === s.zoom) return;
      h.back.push(s); if (h.back.length > 60) h.back.shift();
      h.fwd = [];
    }
    canBack() { return !!(this._hist && this._hist.back.length); }
    canForward() { return !!(this._hist && this._hist.fwd.length); }
    /** Go back (-1) or forward (1) through the views. */
    stepView(dir) {
      const h = this._hist; if (!h) return false;
      const from = dir < 0 ? h.back : h.fwd, to = dir < 0 ? h.fwd : h.back;
      const s = from.pop(); if (!s) return false;
      to.push(this.viewState());
      this._restoring = true;
      try {
        if (this.single && s.i !== this.cur) { this.cur = s.i; this.layout(); }
        if (s.zoom !== this.zoom) { this.zoom = s.zoom; this.layout(); GP.emit('zoom-changed', this); }
        this.el.scrollLeft = s.left; this.el.scrollTop = s.top;
        this._nav = { i: s.i, top: this.el.scrollTop, zoom: this.zoom };
      } finally { this._restoring = false; }
      GP.emit('page-changed', this);
      return true;
    }
    /** Client (relative to view) -> {page, pt} in page points. */
    pageAtClient(cx, cy) {
      const x = cx + this.el.scrollLeft, y = cy + this.el.scrollTop;
      for (const pg of this.pages) {
        if (this.single && pg.i !== this.cur) continue;
        if (y >= pg.top && y <= pg.top + pg.sh) return { page: pg.i, pt: this.viewToPage(pg, x, y) };
      }
      return null;
    }
    // ---- a turned view: slot (on screen, turned) <-> page pixels (the page's own way up) ----
    slotToPx(pg, x, y) {
      const R = this.rot || 0;
      return R === 90 ? [y, pg.sw - x] : R === 180 ? [pg.w - x, pg.h - y] : R === 270 ? [pg.sh - y, x] : [x, y];
    }
    pxToSlot(pg, u, v) {
      const R = this.rot || 0;
      return R === 90 ? [pg.sw - v, u] : R === 180 ? [pg.w - u, pg.h - v] : R === 270 ? [v, pg.sh - u] : [u, v];
    }
    /** A page point to scroll coordinates of the view, and back. */
    pageToView(pg, p) {
      const b = this.doc.bounds(pg.i), s = this.pxToSlot(pg, (p[0] - b[0]) * this.zoom, (p[1] - b[1]) * this.zoom);
      return [pg.div.offsetLeft + s[0], pg.top + s[1]];
    }
    viewToPage(pg, X, Y) {
      const b = this.doc.bounds(pg.i), u = this.slotToPx(pg, X - pg.div.offsetLeft, Y - pg.top);
      return [b[0] + u[0] / this.zoom, b[1] + u[1] / this.zoom];
    }
    /** Turn the view (not the document) by a quarter turn: +1 clockwise, -1 the other way, 0 back. */
    rotateView(dir) {
      const mid = this.pageAtClient(this.el.clientWidth / 2, this.el.clientHeight / 2);
      this.rot = dir === 0 ? 0 : (((this.rot || 0) + (dir > 0 ? 90 : 270)) % 360);
      this.pages.forEach(pg => { pg.tileKey = ''; });
      this.layout();
      if (mid) { const q = this.pageToView(this.pages[mid.page], mid.pt); this.el.scrollLeft = q[0] - this.el.clientWidth / 2; this.el.scrollTop = q[1] - this.el.clientHeight / 2; }
      this._schedule();
      GP.emit('view-rotated', this);
    }
    /** The visible part of a slot rectangle, in the page's own pixels. */
    _slotRectToPx(pg, r) {
      const a = this.slotToPx(pg, r[0], r[1]), c = this.slotToPx(pg, r[2], r[3]);
      return [Math.min(a[0], c[0]), Math.min(a[1], c[1]), Math.max(a[0], c[0]), Math.max(a[1], c[1])];
    }

    // ---- rendering ----
    // Each page shows two layers. Underneath, a picture of the whole page at a fixed resolution (the
    // preview: up to PREVIEW_PX pixels), drawn once per version of the page and never again for a
    // zoom - zooming out only shrinks it. On top, when zoomed in past the preview, a grid of tiles at
    // the exact screen resolution, covering what is on screen and one tile round it. Tiles are kept
    // (up to MAX_TILES), so panning back over a part already seen needs nothing new, and are drawn by
    // several background renderers at once, the middle of the screen first. While a new zoom is being
    // drawn, the tiles of the old one stay up, stretched, until the new ones cover them: the picture
    // never goes blank or blurs all at once.
    _schedule() {
      if (this._raf) return;
      this._raf = this.win.requestAnimationFrame(() => { this._raf = null; this._renderVisible(); });
    }
    visiblePages() {
      const top = this.el.scrollTop - 200, bot = this.el.scrollTop + this.el.clientHeight + 200;
      return this.pages.filter(pg => (!this.single || pg.i === this.cur) && pg.top + (pg.sh || pg.h) >= top && pg.top <= bot);
    }
    _renderVisible() {
      if (this._dead) return;
      const vis = this.visiblePages(), cur = this.currentPage();
      for (const pg of this.pages) {          // let go of pictures of pages far from the view (memory)
        if (!vis.includes(pg) && Math.abs(pg.i - cur) > 4 && (pg.renderedZoom || (pg.tiles && pg.tiles.size))) this._forget(pg);
      }
      for (const pg of vis) {
        pg.canvas.style.width = pg.w + 'px'; pg.canvas.style.height = pg.h + 'px';
        if (pg.mkZoom !== this.zoom) this.drawMarkups(pg.i);             // markups of pages coming into view
      }
      clearTimeout(this._rt);
      // a zoom in progress: wait for the wheel to pause (the old pictures are stretched meanwhile);
      // a scroll: ask straight away - most of what is needed is usually drawn already
      const zoomed = this._lastZoom !== this.zoom;
      this._lastZoom = this.zoom;
      this._rt = this.win.setTimeout(() => this._requestRenders(), zoomed && this._first ? 70 : 0);
      this._first = true;
      GP.emit('page-changed', this);
    }
    _forget(pg) {
      pg.canvas.width = pg.canvas.height = 0; pg.renderedZoom = 0; pg.baseKey = ''; pg.pdone = null; pg.pcver = -1;
      pg.tile.style.display = 'none'; pg.tileKey = ''; pg.tileRect = null;
      if (pg.tiles) { pg.tiles.forEach(t => t.el.remove()); pg.tiles.clear(); }
    }
    _requestRenders() {
      if (this._dead) return;
      const R = GP.renderer, cur = this.currentPage();
      const vis = this.visiblePages().sort((a, b) => Math.abs(a.i - cur) - Math.abs(b.i - cur));
      if (!R || !R.ok || this.doc._wver === -1) { for (const pg of vis) this._renderPageSync(pg); return; }
      const keep = [];
      vis.forEach((pg, n) => keep.push(...this._renderPageAsync(pg, n ? 3 : 0)));
      // when nothing else is waiting, the sheets either side are drawn ahead, so Page Down is instant
      for (const d of [1, -1, 2]) {
        const pg = this.pages[cur + d];
        if (pg && !vis.includes(pg) && true) keep.push(...this._renderPageAsync(pg, 8, true));
      }
      R.cancel(this._vid || (this._vid = ++DocumentView.n), keep);
      this._trimTiles(vis);
    }
    _scales(pg) {
      const dpr = this.win.devicePixelRatio || 1, s = this.zoom * dpr;
      const b = this.doc.bounds(pg.i), W = b[2] - b[0], H = b[3] - b[1];
      const ps = Math.min(PREVIEW_MAX, Math.sqrt(PREVIEW_PX / (W * H)));
      return { dpr, s, b, W, H, ps, whole: W * H * s * s > MAX_PIXELS ? Math.sqrt(MAX_PIXELS / (W * H)) : s };
    }
    /** The CSS filter on the page pictures: night mode, enhanced thin lines, and the footer's contrast,
     *  brightness and line weight (screen only - the PDF is not changed). */
    _filter() {
      const d = this.app.display || { contrast: 1, brightness: 1, weight: 0 };
      const f = [];
      if (d.weight) { GP.lineWeightFilters(); f.push(`url(#gp-lw${d.weight > 0 ? 'p' : 'm'}${Math.abs(d.weight)})`); }
      if (this.nightMode) f.push('invert(1) hue-rotate(180deg)');
      let c = d.contrast || 1;
      if (!this.nightMode && this.app.thinLines) c *= 1.6;
      if (Math.abs(c - 1) > 0.001) f.push(`contrast(${c.toFixed(2)})`);
      if (Math.abs((d.brightness || 1) - 1) > 0.001) f.push(`brightness(${(+d.brightness).toFixed(2)})`);
      return f.join(' ');
    }
    /** The part of a page on screen, in CSS pixels of the page: [x0, y0, x1, y1] or null. */
    _onScreen(pg) {
      const vx0 = this.el.scrollLeft - pg.div.offsetLeft, vy0 = this.el.scrollTop - pg.top, sw = pg.sw || pg.w, sh = pg.sh || pg.h;
      let v = [Math.max(0, vx0), Math.max(0, vy0), Math.min(sw, vx0 + this.el.clientWidth), Math.min(sh, vy0 + this.el.clientHeight)];
      if (v[2] <= v[0] || v[3] <= v[1]) return null;
      if (this.rot) v = this._slotRectToPx(pg, v);
      return v;
    }
    /** Tiles of a grid at scale s covering a CSS-pixel rectangle r (grown by `ring` tiles). */
    _tilesFor(W, H, s, dpr, r, ring, T = TILE) {
      const Wd = Math.ceil(W * s), Hd = Math.ceil(H * s), nx = Math.ceil(Wd / T), ny = Math.ceil(Hd / T);
      const tx0 = Math.max(0, Math.floor(r[0] * dpr / T) - ring), ty0 = Math.max(0, Math.floor(r[1] * dpr / T) - ring);
      const tx1 = Math.min(nx - 1, Math.floor((r[2] * dpr - 1) / T) + ring), ty1 = Math.min(ny - 1, Math.floor((r[3] * dpr - 1) / T) + ring);
      const cx = (r[0] + r[2]) / 2 * dpr, cy = (r[1] + r[3]) / 2 * dpr, out = [];
      for (let ty = ty0; ty <= ty1; ty++) for (let tx = tx0; tx <= tx1; tx++) {
        const box = [tx * T, ty * T, Math.min(Wd, (tx + 1) * T), Math.min(Hd, (ty + 1) * T)];
        const ins = box[2] > r[0] * dpr && box[0] < r[2] * dpr && box[3] > r[1] * dpr && box[1] < r[3] * dpr;
        out.push({ tx, ty, box, Wd, Hd, Wf: W * s, Hf: H * s, inside: ins, d: Math.hypot((box[0] + box[2]) / 2 - cx, (box[1] + box[3]) / 2 - cy) });
      }
      return out.sort((a, b) => (b.inside - a.inside) || a.d - b.d);
    }
    _renderPageAsync(pg, prio, previewOnly) {
      const R = GP.renderer, { dpr, s, b, W, H, ps } = this._scales(pg), cver = (this.doc._cver || 0) + '.' + (this._gen || 0), vid = this._vid || (this._vid = ++DocumentView.n);
      const keys = [], filter = this._filter();
      pg.canvas.style.filter = filter; pg.tl.style.filter = filter;
      const ask = (kind, scale, box, pr, key, onDone) => {
        keys.push(key);
        if (pg.asked.has(key)) return;
        pg.asked.add(key);
        R.render({ doc: this.doc, view: vid, page: pg.i, kind, scale, box, bounds: b, prio: pr, key }).then(res => {
          pg.asked.delete(key);
          if (res && !this._dead) onDone(res); else if (res && res.bitmap) res.bitmap.close();
        });
      };
      const v = this._onScreen(pg) || [0, 0, Math.min(pg.w, this.el.clientWidth), Math.min(pg.h, this.el.clientHeight)];
      // 1. the preview: the whole page, once per version, in tiles so the renderers share it
      const Pw = Math.ceil(W * ps), Ph = Math.ceil(H * ps);
      if (pg.pcver !== cver || !pg.pdone) {
        if (!pg.pdone || pg.canvas.width !== Pw || pg.canvas.height !== Ph) {
          if (pg.canvas.width !== Pw || pg.canvas.height !== Ph) { pg.canvas.width = Pw; pg.canvas.height = Ph; }
          pg.pdone = new Set();
        }
        if (pg.pcver !== cver) { pg.pdone = new Set(); pg.pcver = cver; }
      }
      const fresh = !pg.renderedZoom;                                       // nothing on this page yet
      const ptiles = this._tilesFor(W, H, ps, ps / this.zoom, [0, 0, pg.w, pg.h], 0, PTILE);
      const pvis = this._tilesFor(W, H, ps, ps / this.zoom, v, 0, PTILE).filter(t => t.inside).map(t => t.tx + ',' + t.ty);
      for (const t of ptiles) {
        const id = t.tx + ',' + t.ty, key = `p|${pg.i}|${cver}|${id}`;
        if (pg.pdone.has(id)) continue;
        const onScreen = pvis.includes(id);
        ask('preview', ps, t.box, prio + (fresh && onScreen ? -0.5 : onScreen ? 2 : 4) + t.d / 1e7, key, res => {
          if (pg.pcver !== cver || !pg.pdone || pg.canvas.width !== Pw) { if (res.bitmap) res.bitmap.close(); return; }
          const g = pg.canvas.getContext('2d');
          if (res.bitmap) { g.drawImage(res.bitmap, t.box[0], t.box[1]); res.bitmap.close(); }
          else g.putImageData(new ImageData(new Uint8ClampedArray(res.pixels), res.w, res.h), t.box[0], t.box[1]);
          pg.pdone.add(id); pg.renderedZoom = ps; pg.cver = cver; pg._ver = this.doc._ver;
          if (pg.pdone.size === ptiles.length) { pg.baseKey = 'p|' + cver; this._cleanTiles(pg); }
        });
      }
      // 2. the sharp tiles, when zoomed in past the preview
      if (previewOnly) return keys;
      // any zoom but the preview's own gets tiles drawn at exactly that zoom: a preview stretched looks
      // soft, and one shrunk greys out thin lines (the drawing looks washed out)
      if (Math.abs(s / ps - 1) <= 0.001) { this._cleanTiles(pg); return keys; }
      // what is on screen first; one tile round it (for the next pan) once the screen is covered
      let need = this._tilesFor(W, H, s, dpr, v, 1);
      const tkey = t => `t|${pg.i}|${s.toFixed(4)}|${cver}|${t.tx},${t.ty}`;
      if (!need.filter(t => t.inside).every(t => pg.tiles.has(tkey(t)))) need = need.filter(t => t.inside);
      for (const t of need) {
        const key = `t|${pg.i}|${s.toFixed(4)}|${cver}|${t.tx},${t.ty}`;
        if (pg.tiles.has(key)) { keys.push(key); pg.tiles.get(key).used = ++this._tick; continue; }
        ask('tile', s, t.box, prio + (t.inside ? 0 : 1) + t.d / 1e7, key, res => {
          if (pg.tiles.has(key)) { if (res.bitmap) res.bitmap.close(); return; }
          const el = document.createElement('canvas');
          el.className = 'page-tile2';
          el.width = res.w; el.height = res.h;
          if (res.bitmap) {
            const g = el.getContext('bitmaprenderer');
            if (g) g.transferFromImageBitmap(res.bitmap); else { el.getContext('2d').drawImage(res.bitmap, 0, 0); res.bitmap.close(); }
          } else el.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(res.pixels), res.w, res.h), 0, 0);
          // placed as a fraction of the page, so a zoom stretches it with the page until it is replaced
          // (fractions of the page's exact size at this zoom, so each tile lands pixel for pixel, unscaled)
          Object.assign(el.style, { left: t.box[0] / t.Wf * 100 + '%', top: t.box[1] / t.Hf * 100 + '%', width: (t.box[2] - t.box[0]) / t.Wf * 100 + '%', height: (t.box[3] - t.box[1]) / t.Hf * 100 + '%' });
          pg.tl.appendChild(el);
          pg.tiles.set(key, { el, s, cver, used: ++this._tick });
          this._cleanTiles(pg);
        });
      }
      return keys;
    }
    /** Once the screen is covered at the current zoom, take away tiles of other zooms or versions. */
    _cleanTiles(pg) {
      if (!pg.tiles.size) return;
      const { dpr, s, W, H, ps } = this._scales(pg), cver = (this.doc._cver || 0) + '.' + (this._gen || 0), v = this._onScreen(pg);
      const wantDetail = Math.abs(s / ps - 1) > 0.001;
      let covered;
      if (!wantDetail) covered = pg.pcver === cver && pg.pdone && pg.pdone.size === this._tilesFor(W, H, ps, ps / this.zoom, [0, 0, pg.w, pg.h], 0, PTILE).length;
      else covered = !v || this._tilesFor(W, H, s, dpr, v, 0).filter(t => t.inside).every(t => pg.tiles.has(`t|${pg.i}|${s.toFixed(4)}|${cver}|${t.tx},${t.ty}`));
      if (!covered) return;
      for (const [k, t] of pg.tiles) if (!wantDetail || t.s !== s || t.cver !== cver) { t.el.remove(); pg.tiles.delete(k); }
    }
    /** Keep at most MAX_TILES tiles, letting go of the ones least recently needed. */
    _trimTiles(vis) {
      const all = [];
      for (const pg of this.pages) if (pg.tiles) for (const [k, t] of pg.tiles) all.push([pg, k, t]);
      if (all.length <= MAX_TILES) return;
      all.sort((a, b) => a[2].used - b[2].used);
      for (const [pg, k, t] of all.slice(0, all.length - MAX_TILES)) { t.el.remove(); pg.tiles.delete(k); }
    }
    /** Is everything on screen drawn at full sharpness for the current zoom and content? */
    isSharp() {
      const R = GP.renderer;
      if (!R || !R.ok || this.doc._wver === -1) return true;
      const cver = (this.doc._cver || 0) + '.' + (this._gen || 0);
      for (const pg of this.visiblePages()) {
        const { dpr, s, W, H, ps } = this._scales(pg), v = this._onScreen(pg);
        if (!v) continue;
        if (pg.pcver !== cver || !pg.pdone) return false;
        if (s <= ps * 1.05) { if (!this._tilesFor(W, H, ps, ps / this.zoom, v, 0, PTILE).filter(t => t.inside).every(t => pg.pdone.has(t.tx + ',' + t.ty))) return false; continue; }
        if (!this._tilesFor(W, H, s, dpr, v, 0).filter(t => t.inside).every(t => pg.tiles.has(`t|${pg.i}|${s.toFixed(4)}|${cver}|${t.tx},${t.ty}`))) return false;
      }
      return true;
    }
    _blit(canvas, res) {
      canvas.width = res.w; canvas.height = res.h;
      const g = canvas.getContext('2d');
      if (res.bitmap) { g.drawImage(res.bitmap, 0, 0); res.bitmap.close(); }
      else g.putImageData(new ImageData(new Uint8ClampedArray(res.pixels), res.w, res.h), 0, 0);
    }
    /** Draw on the main thread (no background renderer, or right after an edit). cap: pixels. */
    _renderPageSync(pg, cap) {
      const { s, W, H, whole } = this._scales(pg);
      const sc = cap ? Math.min(whole, Math.sqrt(cap / (W * H))) : whole;
      try {
        if (cap || pg.renderedZoom !== sc || pg._ver !== this.doc._ver) {
          const pix = this._pixmap(pg.i, sc, [0, 0, Math.ceil(W * sc), Math.ceil(H * sc)]);
          this._toCanvas(pix, pg.canvas);
          pg.renderedZoom = sc; pg._ver = this.doc._ver; pg.cver = this.doc._cver || 0; pg.baseKey = cap ? '' : pg.baseKey;
          pg.tile.style.display = cap ? 'none' : pg.tile.style.display;
        }
        pg.canvas.style.filter = this._filter();
        if (!cap && whole < s) this._renderTile(pg, s); else if (!cap) { pg.tile.style.display = 'none'; pg.tileKey = ''; }
      } catch (e) { console.error('render', e); }
    }
    _renderTile(pg, s) {
      const dpr = this.win.devicePixelRatio || 1;
      const on = this._onScreen(pg);
      if (!on) { pg.tile.style.display = 'none'; return; }
      const [x0, y0, x1, y1] = on;
      const key = [s, x0, y0, x1, y1].map(v => Math.round(v)).join(',') + this.doc._ver;
      if (key === pg.tileKey) return;
      pg.tileKey = key;
      const box = [Math.floor(x0 * dpr), Math.floor(y0 * dpr), Math.ceil(x1 * dpr), Math.ceil(y1 * dpr)];
      const pix = this._pixmap(pg.i, s, box);
      this._toCanvas(pix, pg.tile);
      Object.assign(pg.tile.style, { display: 'block', left: box[0] / dpr + 'px', top: box[1] / dpr + 'px', width: (box[2] - box[0]) / dpr + 'px', height: (box[3] - box[1]) / dpr + 'px', filter: pg.canvas.style.filter });
    }
    _pixmap(i, s, box) {
      const mp = GP.engine;
      const pix = new mp.Pixmap(mp.ColorSpace.DeviceRGB, box, true);       // RGBA: goes straight onto a canvas
      pix.clear(255);
      const b = this.doc.bounds(i);
      const dev = new mp.DrawDevice(mp.Matrix.identity, pix);
      this.doc.displayList(i).run(dev, mp.Matrix.concat(mp.Matrix.translate(-b[0], -b[1]), mp.Matrix.scale(s, s)));
      dev.close();
      return pix;
    }
    _toCanvas(pix, canvas) {
      const w = pix.getWidth(), h = pix.getHeight();
      canvas.width = w; canvas.height = h;
      canvas.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(pix.getPixels()), w, h), 0, 0);
      pix.destroy && pix.destroy();
    }
    rerender(pages) {
      this.doc._ver = (this.doc._ver || 0) + 1;
      this._gen = (this._gen || 0) + 1;                 // pictures drawn before this are out of date
      // keep showing the current pictures until the new ones are ready (no blank flash)
      for (const pg of this.pages) if (!pages || pages.includes(pg.i)) {
        pg.baseKey = ''; pg.tileKey = ''; pg.tileRect = null; pg.pcver = -1;
        if (!(GP.renderer && GP.renderer.ok)) pg.renderedZoom = 0;
      }
      this._schedule();
    }
    setNight(on) { this.nightMode = on; this.pages.forEach(pg => { pg.canvas.style.filter = pg.tile.style.filter = pg.tl.style.filter = this._filter(); }); this._schedule(); }
    /** 'single' (one sheet at a time) or 'continuous' (scroll through all pages). */
    setLayout(mode) {
      const i = this.currentPage(), single = mode === 'single';
      if (single === this.single) return;
      const zoom = this.zoom;
      this.single = single; this.cur = i;
      this.layout();
      this.gotoPage(i);
      if (this.zoom !== zoom) this.setZoom(zoom);
      GP.emit('page-changed', this);
    }

    // ---- markups ----
    drawMarkups(i) {
      const pg = this.pages[i];
      if (!pg) return;
      const sel = this.selection;
      const ctx = { scale: this.doc.scale(i), scaleFor: m => this.doc.scaleFor(m) };
      let s = '';
      if (this.showMarkups) {
        for (const m of this.doc.markups[i] || []) {
          if (this.app.hiddenKinds && this.app.hiddenKinds.has(m.kind)) continue;
          if (this.doc.layerOff(m)) continue;                                  // its layer is turned off
          s += `<g class="mk${sel.has(m.id) ? ' sel' : ''}${m.locked ? ' locked' : ''}${m.layerLocked ? ' lyrlock' : ''}" data-id="${m.id}">${GP.annotations.svg(m, ctx)}</g>`;
        }
      }
      if (this.app.showGrid) s = this._grid(i) + s;
      if (GP.constraints) s += GP.constraints.svg(this, i);
      pg.svg.innerHTML = s + '<g class="ovl">' + this.tools.overlay(i) + '</g>';
      pg.svg.classList.toggle('many-sel', sel.size > 100);          // no glow on each of a big selection (slow to paint)
      pg.mkZoom = this.zoom;
    }
    /** Redraw just these markups of page i (and the overlay) - a live move or a grip drag on a sheet
     *  with thousands of markups. Falls back to drawing the page when that is simpler. */
    redrawSome(i, list) {
      const pg = this.pages[i];
      const o = pg && pg.svg && pg.svg.querySelector(':scope > g.ovl');
      const cons = this.doc.cad && this.doc.cad.cons && this.doc.cad.cons.length;
      if (!o || pg.mkZoom !== this.zoom || list.length > 300 || cons) return this.drawMarkups(i);
      const idx = new Map();
      for (const g of pg.svg.children) { const id = g.dataset && g.dataset.id; if (id) idx.set(id, g); }
      const ctx = { scale: this.doc.scale(i), scaleFor: m => this.doc.scaleFor(m) };
      for (const m of list) {
        if (m.page !== i) continue;
        const g = idx.get(m.id);
        if (!g) return this.drawMarkups(i);
        g.innerHTML = GP.annotations.svg(m, ctx);
      }
      o.innerHTML = this.tools.overlay(i);
    }
    /** Redraw only the overlay (selection boxes, the rubber band, snaps...), not the markups. */
    drawOverlay(i) {
      const pg = this.pages[i];
      if (!pg) return;
      const o = pg.svg && pg.svg.querySelector(':scope > g.ovl');
      if (!o || pg.mkZoom !== this.zoom) return this.drawMarkups(i);
      o.innerHTML = this.tools.overlay(i);
    }
    /** Show the selection: mark the selected markups and redraw the overlays (the markups themselves
     *  are not drawn again, which matters with thousands of them). */
    showSelection() {
      const sel = this.selection;
      for (const pg of this.pages) {
        const o = pg.svg && pg.svg.querySelector(':scope > g.ovl');
        if (!o || pg.mkZoom !== this.zoom) { this.drawMarkups(pg.i); continue; }
        const gs = pg.svg.children;
        pg.svg.classList.toggle('many-sel', sel.size > 100);
        for (let k = 0; k < gs.length; k++) { const g = gs[k]; const id = g.dataset && g.dataset.id; if (id) g.classList.toggle('sel', sel.has(id)); }
        o.innerHTML = this.tools.overlay(pg.i);
      }
    }
    _grid(i) {
      const b = this.doc.bounds(i), step = this.app.gridStep || 18;
      let d = '';
      for (let x = b[0]; x <= b[2]; x += step) d += `M${x} ${b[1]}V${b[3]}`;
      for (let y = b[1]; y <= b[3]; y += step) d += `M${b[0]} ${y}H${b[2]}`;
      return `<path d="${d}" stroke="#4a90d9" stroke-opacity="0.18" stroke-width="${0.5 / this.zoom}" fill="none" pointer-events="none"/>`;
    }
    _docChanged(what, page) {
      if (what === 'doc' || this.pages.length !== this.doc.pageCount) {
        const cur = this.currentPage(), top = this.el.scrollTop;
        this.selection.clear();
        this.build();
        this.rerender();
        this.el.scrollTop = top;
        return;
      }
      if (what === 'content' || what === 'forms') { this.layout(); this.rerender(); return; }
      if (page != null) this.drawMarkups(page); else this.pages.forEach(pg => this.drawMarkups(pg.i));
      GP.emit('selection-changed', this);
    }
    select(ids, add = false) {
      if (!add) this.selection.clear();
      const groups = new Set();
      for (const id of ids) {
        this.selection.add(id);
        const m = this.doc.find(id);          // a grouped markup brings its group along
        if (m && m.groupId && !groups.has(m.groupId)) { groups.add(m.groupId); this.doc.allMarkups().forEach(x => { if (x.groupId === m.groupId) this.selection.add(x.id); }); }
      }
      this.showSelection();
      GP.emit('selection-changed', this);
    }
    selected() { return [...this.selection].map(id => this.doc.find(id)).filter(Boolean); }
    deleteSelected() {
      const ids = [...this.selection];
      if (!ids.length) return false;
      this.selection.clear();                         // first, so nothing looks for what has gone
      this.doc.removeMarkups(ids, tr('Delete'));
      GP.emit('selection-changed', this);
      return true;
    }
    undo() { const l = this.doc.undo(); if (l) this.app.status(tr('Undo') + ': ' + l); this.rerender(); }
    redo() { const l = this.doc.redo(); if (l) this.app.status(tr('Redo') + ': ' + l); this.rerender(); }
    /** Go to the next/previous markup in page order. */
    gotoMarkup(dir) {
      const all = this.doc.allMarkups();
      if (!all.length) return;
      const cur = this.selected()[0];
      let k = cur ? all.findIndex(m => m.id === cur.id) + dir : (dir > 0 ? 0 : all.length - 1);
      k = (k + all.length) % all.length;
      const m = all[k];
      this.select([m.id]);
      this.showRect(m.page, GP.annotations.bbox(m));
    }
  }
  DocumentView.n = 0;
  GP.DocumentView = DocumentView;
})();
