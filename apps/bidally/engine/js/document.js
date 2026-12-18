/* The open document: a PDF engine document plus the editable markups on each page, page
 * scales, undo/redo and saving.
 *
 * While a file is open its markups live in the markup model (annotations.js), not in the
 * the PDF engine document: they are read out of the file when it opens and written back (as real PDF
 * annotations, through the PDF engine) whenever it's saved, so editing them is instant. Annotations
 * the app doesn't edit (links, form fields, foreign stamps, attachments) stay in the file. */
(function () {
  'use strict';
  const GP = window.GP, tr = GP.tr;

  /* Keep a page cache to the most recently used pages.
   *
   * These caches hold objects belonging to the PDF engine - loaded pages, drawing lists, the text of
   * a page with every character's position. The engine keeps them in its own memory, which is a
   * fixed amount, and a small JavaScript object holding thirty megabytes of it looks cheap to the
   * browser, so nothing hurries to collect it. Left unbounded, these grew for as long as a document
   * was open: a long document read end to end, or a comparison that walks every page of two
   * documents at once, would eventually ask for memory the engine could not give and the only thing
   * it could say was "realloc of N bytes failed".
   *
   * So each cache keeps a sensible number of recent pages and lets the rest go. What is dropped is
   * only ever let go of, never destroyed from under anybody: whoever still holds one can finish what
   * they were doing with it, and the engine takes the memory back once nobody does. */
  function keepRecent(map, keep) {
    while (map.size > keep) {
      const oldest = map.keys().next();
      if (oldest.done) break;
      map.delete(oldest.value);
    }
  }

  class GPDocument {
    constructor(bytes, name) {
      this.name = name || 'Untitled.pdf';
      this.markups = [];               // [page] -> [model]
      this.undoStack = [];
      this.redoStack = [];
      this.dirty = false;
      this.password = null;
      this.security = null;            // {user, owner, method, perms} to apply on save
      this.pageCache = new Map();
      this.dlCache = new Map();
      this.textCache = new Map();
      this.vecCache = new Map();
      this.id = GP.uid();
      this.cad = GPDocument.emptyCad();
      this._open(bytes);
    }
    static create(bytes, name, password) {
      const d = new GPDocument(null, name);
      d._open(bytes, password);
      return d;
    }
    _open(bytes, password) {
      if (!bytes) return;
      const mp = GP.engine;
      const doc = mp.Document.openDocument(bytes, 'application/pdf');
      if (doc.needsPassword()) {
        if (!password || !doc.authenticatePassword(password)) { const e = new Error('password'); e.needsPassword = true; throw e; }
        this.password = password;
      }
      this.mdoc = doc.asPDF();
      if (!this.mdoc) throw new Error(tr('Not a PDF file'));
      this._invalidate();
      this._importAll();
      this.cad = this._readCad();
    }
    // ---- CAD data kept with the document: layers, blocks, external references, constraints
    //      (/GPCad in the document catalog, a JSON stream) ----
    static emptyCad() { return { layers: [{ name: '0', color: null, width: null, on: true, lock: false }], cur: '0', blocks: {}, xrefs: [], cons: [], conShow: true }; }
    _readCad() {
      const c = GPDocument.emptyCad();
      try {
        const o = this.mdoc.getTrailer().get('Root').get('GPCad');
        if (o && !o.isNull()) Object.assign(c, JSON.parse(o.readStream().asString()));
      } catch (e) { console.warn('cad data', e); }
      if (!c.layers.some(l => l.name === '0')) c.layers.unshift({ name: '0', color: null, width: null, on: true, lock: false });
      return c;
    }
    _writeCad(mdoc) {
      const c = this.cad; if (!c) return;
      const root = mdoc.getTrailer().get('Root');
      const empty = c.layers.length === 1 && c.cur === '0' && !Object.keys(c.blocks).length && !c.xrefs.length && !c.cons.length;
      if (empty) { try { root.delete('GPCad'); } catch (e) { } return; }
      const json = JSON.stringify(c).replace(/[\u0080-\uffff]/g, ch => '\\u' + ch.charCodeAt(0).toString(16).padStart(4, '0'));
      root.put('GPCad', mdoc.addStream(json, {}));
    }
    layer(name) { return this.cad.layers.find(l => l.name === (name || '0')) || this.cad.layers[0]; }
    /** A markup on a layer that is turned off. */
    layerOff(m) { if (!this.cad) return false; const l = this.cad.layers.find(x => x.name === (m.layer || '0')); return !!(l && !l.on); }
    /** New markups go on the current layer, with its color and line width if it has them. */
    onCurrentLayer(m) {
      const c = this.cad; if (!c || m.layer != null) return m;
      m.layer = c.cur || '0';
      const l = this.layer(c.cur);
      if (l.color && m.props && 'stroke' in m.props && m.props.stroke) m.props.stroke = l.color;
      if (l.width && m.props && 'width' in m.props && !m.rect) m.props.width = l.width;
      if (l.lock) { m.locked = true; m.layerLocked = true; }
      return m;
    }
    _invalidate() { this.pageCache.clear(); this.dlCache.clear(); this.textCache.clear(); this.vecCache.clear(); this._bounds = null; this._slLines = null; }
    get pageCount() { return this.mdoc.countPages(); }
    page(i) {
      let p = this.pageCache.get(i);
      if (p) { this.pageCache.delete(i); this.pageCache.set(i, p); }                 // keep it recent
      if (!p) { p = this.mdoc.loadPage(i); this.pageCache.set(i, p); keepRecent(this.pageCache, 64); }
      return p;
    }
    bounds(i) {
      if (!this._bounds) this._bounds = [];
      if (!this._bounds[i]) this._bounds[i] = this.page(i).getBounds();
      return this._bounds[i];
    }
    displayList(i) {
      let d = this.dlCache.get(i);
      if (d) { this.dlCache.delete(i); this.dlCache.set(i, d); }                     // keep it recent
      if (!d) { d = this.page(i).toDisplayList(true); this.dlCache.set(i, d); keepRecent(this.dlCache, 24); }
      return d;
    }
    stext(i) {
      let t = this.textCache.get(i);
      if (t) { this.textCache.delete(i); this.textCache.set(i, t); return t; }      // keep it recent
      t = this.page(i).toStructuredText('preserve-whitespace');
      this.textCache.set(i, t);
      keepRecent(this.textCache, 16);
      return t;
    }
    pageText(i) { return this.stext(i).asText(); }
    pageXf(i) { return Array.from(this.page(i).getTransform()); }

    /* ---- what belongs to the whole document (/GPDoc in the catalog) ----
     *
     * Page scales live in the page dictionary and markups in their own annotations, but some things
     * belong to the document itself: what the job is called, and the rates a takeoff is priced at.
     * A rate is a price for this job, so it has to travel in the file rather than sit in a setting
     * on one person's computer - send the PDF to the estimator and the rates go with it.
     *
     * It is one JSON object in the PDF catalog, which every PDF reader carries through untouched
     * and none of them shows, so nothing is lost by a round trip through another program. */
    meta() {
      if (this._meta) return this._meta;
      let o = {};
      try {
        const v = this.mdoc.getTrailer().get('Root').get('GPDoc');
        if (v && v.isString()) { const j = JSON.parse(v.asString()); if (j && typeof j === 'object') o = j; }
      } catch (e) { /* a document with none, or one somebody else wrote: start empty */ }
      return (this._meta = o);
    }
    setMeta(key, value) {
      const m = this.meta();
      if (value === undefined || value === null) delete m[key]; else m[key] = value;
      this.dirty = true;
      return m;
    }
    _writeMeta(mdoc) {
      const m = this._meta;
      if (!m) return;                                  // never read, so nothing to write back
      try {
        const root = mdoc.getTrailer().get('Root');
        if (Object.keys(m).length) root.put('GPDoc', mdoc.newString(JSON.stringify(m)));
        else root.delete('GPDoc');
      } catch (e) { /* a document that will not take it is still saved, just without this */ }
    }

    // ---- page scale (/GPScale in the page dictionary) ----
    scale(i) {
      try {
        const v = this.page(i).getObject().get('GPScale');
        if (v && v.isString()) return GP.measure.parseScale(v.asString());
      } catch (e) { /* */ }
      return GP.measure.parseScale(null);
    }
    /** The scale at a point of page i: a kept viewport's (a drawing at its own scale) if the point is in
     *  one, else the page's. */
    scaleAt(i, p) {
      if (p && GP.views) { const v = GP.views.at(this, i, p); if (v) return GP.views.scaleOf(v); }
      return this.scale(i);
    }
    /** The scale a measurement markup is measured at: its own (set when it was made in a drawing with
     *  its own scale), else the scale where it sits. */
    scaleFor(m) {
      if (m && m.props && m.props.scale) { const s = GP.measure.parseScale(m.props.scale); if (s.ok) return s; }
      if (!m || !m.pts || !m.pts.length) return this.scale(m ? m.page : 0);
      const c = m.pts.reduce((a, q) => [a[0] + q[0] / m.pts.length, a[1] + q[1] / m.pts.length], [0, 0]);
      return this.scaleAt(m.page, c);
    }
    setScale(pages, f, unit, label) {
      this.pushUndo(tr('Set scale'), true);
      for (const i of pages) this.page(i).getObject().put('GPScale', this.mdoc.newString(GP.measure.encodeScale(f, unit, label)));
      this.changed('scale');
    }

    // ---- markups in and out ----
    _importAll() {
      const n = this.pageCount;
      this.markups = [];
      for (let i = 0; i < n; i++) {
        const page = this.page(i), xf = this.pageXf(i), list = [];
        const annots = page.getAnnotations();
        const taken = new Set();
        const pairs = [];
        for (const a of annots) {
          let m = null;
          // a reply note (IRT) is read under the markup it answers, below
          try { const o = a.getObject(); if (o.get('IRT') && !o.get('IRT').isNull() && (!o.get('GPJS') || o.get('GPJS').isNull())) continue; } catch (e) { }
          try { m = GP.annotations.read(a, i, xf); } catch (e) { m = null; }
          if (m) { list.push(m); taken.add(a); pairs.push([a, m]); }
        }
        if (GP.review) for (const a of GP.review.readReplies(annots, pairs)) taken.add(a);
        // popups belonging to markups taken out go too
        for (const a of annots) {
          try {
            if (a.getType() === 'Popup') {
              const par = a.getObject().get('Parent');
              if (par && !par.isNull() && [...taken].some(t => t.getObject().asIndirect() === par.asIndirect())) taken.add(a);
            }
          } catch (e) { }
        }
        for (const a of taken) { try { page.deleteAnnotation(a); } catch (e) { } }
        this.markups.push(list);
      }
      this.dlCache.clear();
    }
    allMarkups() { return [].concat(...this.markups); }
    /** A markup by its id. An index makes this instant on sheets with thousands of markups; it is
     *  checked on every use (the markup must still be where the index says) and rebuilt when stale. */
    find(id) {
      const ix = this._mkIndex;
      const same = ix && ix.lists === this.markups && this._mkSame(ix);
      if (same) {
        const e = ix.map.get(id);
        if (e) { const l = this.markups[e.m.page]; if (l && (l[e.k] === e.m || (e.k = l.indexOf(e.m)) >= 0) && e.m.id === id) return e.m; }
        // not in the index and nothing was added or removed since it was made: not here (a few such
        // misses still rebuild it, in case a markup was swapped in place)
        else if (ix.miss.has(id) || ++ix.misses > 20) { ix.miss.add(id); return null; }
      }
      this._buildIndex();
      const e = this._mkIndex.map.get(id);
      if (!e) this._mkIndex.miss.add(id);
      return e ? e.m : null;
    }
    _mkSame(ix) {
      if (ix.pages.length !== this.markups.length) return false;
      for (let i = 0; i < this.markups.length; i++) { const l = this.markups[i]; if (ix.pages[i] !== l || ix.lens[i] !== l.length) return false; }
      return true;
    }
    _buildIndex() {
      const map = new Map();
      this.markups.forEach(l => l.forEach((m, k) => { if (!map.has(m.id)) map.set(m.id, { m, k }); }));
      this._mkIndex = { lists: this.markups, pages: this.markups.slice(), lens: this.markups.map(l => l.length), map, miss: new Set(), misses: 0 };
    }
    /** In a room you are in to look at, a markup never gets made here in the first place - the server
     *  would refuse it anyway, and a drawing left stranded in one person's window helps nobody. */
    _looking() { return !!(this._studio && GP.studio && GP.studio.readOnly && GP.studio.readOnly()); }
    addMarkup(m, label) {
      if (this._looking()) { GP.app && GP.app.status(tr('You are in this room to look, not to mark up. Ask the host to change that.')); return m; }
      this.pushUndo(label || tr('Add {kind}').replace('{kind}', GP.annotations.LABELS[m.kind] || m.kind));
      this.onCurrentLayer(m);
      GP.emit('markup-adding', this, m);           // tool settings (layer, status, comment) apply here
      if (m._drop) { delete m._drop; this.changed('markups', m.page); return m; }        // taken over (a cutout joined its area)
      this.markups[m.page].push(m);
      this.changed('markups', m.page);
      return m;
    }
    updateMarkups(list, label) {     // list of models already changed in place (call pushUndo first)
      const pages = new Set(list.map(m => m.page));
      pages.forEach(p => this.changed('markups', p));
    }
    removeMarkups(ids, label) {
      if (this._looking()) { GP.app && GP.app.status(tr('You are in this room to look, not to mark up. Ask the host to change that.')); return; }
      const set = new Set(ids);
      if (!set.size) return;
      this.pushUndo(label || tr('Delete'));
      const pages = new Set();
      this.markups.forEach((l, i) => { const n = l.length; this.markups[i] = l.filter(m => !set.has(m.id) || m.locked); if (n !== this.markups[i].length) pages.add(i); });
      pages.forEach(p => this.changed('markups', p));
    }

    /** Write every markup into a PDF engine document (this one or a copy). */
    _writeMarkups(mdoc, onlyPages) {
      this._writeMeta(mdoc);
      const mp = GP.engine;
      this._writeCad(mdoc);
      const fonts = mdoc.addObject({
        Helv: mdoc.addSimpleFont(new mp.Font('Helvetica')),
        TiRo: mdoc.addSimpleFont(new mp.Font('Times-Roman')),
        Cour: mdoc.addSimpleFont(new mp.Font('Courier')),
        // bold and italic, for rich text in text boxes (added only when some text box uses them)
        ...(this.markups.some(l => l.some(m => m.rich && m.rich.length)) ? Object.fromEntries(Object.entries(GP.rich.FONT_RES).filter(([k]) => !['Helv', 'TiRo', 'Cour'].includes(k)).map(([k, n]) => [k, mdoc.addSimpleFont(new mp.Font(n))])) : {}),
      });
      for (let i = 0; i < this.markups.length; i++) {
        if (onlyPages && !onlyPages.has(i)) continue;
        if (!this.markups[i].length) continue;
        const page = mdoc.loadPage(i);
        const ctx = { doc: mdoc, page, scale: this.scale(i), scaleFor: m => this.scaleFor(m), fonts, pageXf: Array.from(page.getTransform()), hidden: m => this.layerOff(m) };
        for (const m of this.markups[i]) {
          if (m.kind === 'redact' || m.kind === 'placeholder') { if (!this.keepMarks) { /* marks are kept so they survive a save */ } }
          GP.annotations.write(m, ctx);
        }
        page.update();
      }
    }
    _bytesNoMarkups() { return this.mdoc.saveToBuffer('').asUint8Array().slice(); }
    _openCopy(bytes) {
      const d = GP.engine.Document.openDocument(bytes, 'application/pdf');
      if (d.needsPassword()) d.authenticatePassword(this.password || '');
      return d.asPDF();
    }
    saveOptions(extra, base) {
      const o = base ? base.slice() : ['garbage=compact', 'compress'];
      const s = this.security;
      if (s && s.remove) o.push('encrypt=none');
      else if (s && (s.user || s.owner)) {
        o.push('encrypt=' + (s.method || 'aes-256'));
        if (s.user) o.push('user-password=' + s.user);
        o.push('owner-password=' + (s.owner || s.user));
        if (s.perms != null) o.push('permissions=' + s.perms);
      }
      if (extra) o.push(extra);
      return o.join(',');
    }
    /** The finished PDF: this document with its markups written in. */
    toBytes(opts = {}) {
      const copy = this._openCopy(this._bytesNoMarkups());
      this._writeMarkups(copy);
      if (opts.flatten) copy.bake(true, false);
      return copy.saveToBuffer(opts.options || this.saveOptions(opts.extra)).asUint8Array().slice();
    }
    /** A copy with markups written in (for printing, exporting, comparing). */
    renderCopy(withMarkups = true) {
      const copy = this._openCopy(this._bytesNoMarkups());
      if (withMarkups) this._writeMarkups(copy);
      return copy;
    }

    // ---- operations on the document itself (pages, content): undoable snapshots ----
    /** Run fn(mdoc) with the markups written into the file first and read back after, so
     *  page moves, rotations and deletions carry the markups with them. */
    docOp(label, fn) {
      this.pushUndo(label, true);
      this._writeMarkups(this.mdoc);
      this.markups = [];
      let result;
      try { result = fn(this.mdoc); }
      finally {
        this._invalidate();
        this._importAll();
        this.changed('doc');
      }
      return result;
    }
    /** Replace the whole document (e.g. after redaction on a copy). */
    replaceBytes(bytes, label) {
      this.pushUndo(label, true);
      this._open(bytes, this.password);
      this.changed('doc');
    }

    // ---- undo / redo ----
    snapshot(withBytes) {
      return { markups: JSON.stringify(this.markups), cad: JSON.stringify(this.cad || null), bytes: withBytes ? this._bytesNoMarkups() : null };
    }
    restore(s) {
      if (s.bytes) {
        const doc = GP.engine.Document.openDocument(s.bytes, 'application/pdf');
        if (doc.needsPassword()) doc.authenticatePassword(this.password || '');
        this.mdoc = doc.asPDF();
        this._invalidate();
        // markups were not in those bytes: drop anything there and use the snapshot's
        for (let i = 0; i < this.pageCount; i++) { const p = this.page(i); for (const a of p.getAnnotations()) { try { const k = a.getObject().get('GPJS'); if (k && !k.isNull()) p.deleteAnnotation(a); } catch (e) { } } }
      }
      this.markups = JSON.parse(s.markups);
      if (s.cad && s.cad !== 'null') this.cad = JSON.parse(s.cad);
      while (this.markups.length < this.pageCount) this.markups.push([]);
      this.changed(s.bytes ? 'doc' : 'markups');
    }
    pushUndo(label, withBytes = false) {
      if (GP.constraints) GP.constraints.beforeChange(this);       // (where constrained points are, before this change)
      this.undoStack.push(Object.assign(this.snapshot(withBytes), { label }));
      if (this.undoStack.length > 200) this.undoStack.shift();
      this.redoStack = [];
      this.dirty = true;
    }
    undo() {
      const s = this.undoStack.pop();
      if (!s) return false;
      this.redoStack.push(Object.assign(this.snapshot(!!s.bytes), { label: s.label }));
      this.restore(s);
      this.dirty = true;
      return s.label;
    }
    redo() {
      const s = this.redoStack.pop();
      if (!s) return false;
      this.undoStack.push(Object.assign(this.snapshot(!!s.bytes), { label: s.label }));
      this.restore(s);
      return s.label;
    }
    changed(what, page) {
      if (what !== 'view') this.dirty = true;
      if (what === 'doc' || what === 'content') { this._invalidate(); }
      GP.emit('doc-changed', this, what, page);
    }
    /** After the page content itself changed (watermark, add text, OCR...). */
    contentChanged(pages) {
      for (const i of pages || []) { this.pageCache.delete(i); this.dlCache.delete(i); this.textCache.delete(i); this.vecCache.delete(i); if (this._slLines) this._slLines.pages.delete(i); }
      if (!pages) this._invalidate();
      if (this._bounds) pages ? pages.forEach(i => { this._bounds[i] = null; }) : (this._bounds = null);
      GP.emit('doc-changed', this, 'content');
    }

    // ---- page content helpers (used by background.js, text_edit.js, ocr.js) ----
    /** Append (or prepend) a content stream to a page, wrapping the old content in q/Q so
     *  its graphics state can't leak into what's added. tag: a comment line marking it. */
    addContent(i, ops, { prepend = false, tag = '', fonts = true } = {}) {
      const mp = GP.engine, doc = this.mdoc, pobj = this.page(i).getObject();
      let res = pobj.getInheritable('Resources');
      if (!res || res.isNull()) { res = doc.newDictionary(); }
      if (!pobj.get('Resources') || pobj.get('Resources').isNull()) pobj.put('Resources', res);
      let fontDict = res.get('Font');
      if (!fontDict || fontDict.isNull()) { fontDict = doc.newDictionary(); res.put('Font', fontDict); }
      if (fonts) {
        if (!this._gpFonts || this._gpFontsDoc !== this.mdoc) this._gpFontsDoc = this.mdoc, this._gpFonts = {
          GPHelv: doc.addSimpleFont(new mp.Font('Helvetica')), GPHelvB: doc.addSimpleFont(new mp.Font('Helvetica-Bold')),
          GPTiRo: doc.addSimpleFont(new mp.Font('Times-Roman')), GPCour: doc.addSimpleFont(new mp.Font('Courier')),
        };
        for (const [k, v] of Object.entries(this._gpFonts)) fontDict.put(k, v);
      }
      let gs = res.get('ExtGState');
      if (!gs || gs.isNull()) { gs = doc.newDictionary(); res.put('ExtGState', gs); }
      for (const a of [10, 20, 30, 40, 50, 60, 70, 80, 90]) gs.put('GPa' + a, doc.addObject({ ca: a / 100, CA: a / 100 }));
      const body = (tag ? `%${tag}\n` : '') + 'q\n' + ops + '\nQ\n';
      const stream = doc.addStream(body, {});
      let contents = pobj.get('Contents');
      const arr = doc.newArray();
      const existing = [];
      if (contents && !contents.isNull()) {
        const c = contents.resolve();
        if (c.isArray()) { for (let k = 0; k < c.length; k++) existing.push(c.get(k)); }
        else existing.push(contents);
      }
      const wrapped = existing.length && !this._isWrapped(existing);
      if (prepend) arr.push(stream);
      if (wrapped) arr.push(doc.addStream('q\n', {}));
      existing.forEach(e => arr.push(e));
      if (wrapped) arr.push(doc.addStream('\nQ\n', {}));
      if (!prepend) arr.push(stream);
      pobj.put('Contents', arr);
    }
    _isWrapped(list) {
      try { return list[0].readStream().asString().trim() === 'q'; } catch (e) { return false; }
    }
    /** The content stream this page carries under a given tag (see addContent), or null.
     *  Used to correct the OCR text layer without touching anything else the page draws. */
    taggedContent(i, tag) {
      for (const { s } of this._contentStreams(i)) if (s.startsWith('%' + tag)) return s;
      return null;
    }
    /** Replace that tagged stream. Returns true if one was found. */
    setTaggedContent(i, tag, text) {
      for (const { ref, s, at } of this._contentStreams(i)) {
        if (!s.startsWith('%' + tag)) continue;
        const fresh = this.mdoc.addStream(text, {});
        const c = this.page(i).getObject().get('Contents').resolve();
        if (c.isArray()) c.put(at, fresh); else this.page(i).getObject().put('Contents', fresh);
        return true;
      }
      return false;
    }
    _contentStreams(i) {
      const out = [];
      try {
        const c = this.page(i).getObject().get('Contents');
        if (!c || c.isNull()) return out;
        const r = c.resolve();
        if (r.isArray()) { for (let k = 0; k < r.length; k++) { const ref = r.get(k); try { out.push({ ref, at: k, s: ref.readStream().asString() }); } catch (e) { } } }
        else { try { out.push({ ref: c, at: -1, s: c.readStream().asString() }); } catch (e) { } }
      } catch (e) { }
      return out;
    }
    /** Cut a rectangle (page space) out of everything the page draws: the page's content is
     *  wrapped in a clip that leaves out the rectangle, so lines crossing the edge of an erased
     *  area stop at its edge instead of running through it. */
    clipOut(i, r) {
      const doc = this.mdoc, pobj = this.page(i).getObject();
      const xf = this.pageXf(i), inv = GP.engine.Matrix.invert(xf);
      const T = (x, y) => [x * inv[0] + y * inv[2] + inv[4], x * inv[1] + y * inv[3] + inv[5]];
      const q = GP.bboxOf([T(r[0], r[1]), T(r[2], r[1]), T(r[2], r[3]), T(r[0], r[3])]);
      const f = v => (Math.round(v * 1000) / 1000).toString();
      const contents = pobj.get('Contents');
      const existing = [];
      if (contents && !contents.isNull()) {
        const c = contents.resolve();
        if (c.isArray()) { for (let k = 0; k < c.length; k++) existing.push(c.get(k)); } else existing.push(contents);
      }
      if (!existing.length) return;
      const arr = doc.newArray();
      arr.push(doc.addStream(`%GPER\nq\n-100000 -100000 200000 200000 re ${f(q[0])} ${f(q[1])} ${f(q[2] - q[0])} ${f(q[3] - q[1])} re W* n\n`, {}));
      existing.forEach(e => arr.push(e));
      arr.push(doc.addStream('\nQ\n', {}));
      pobj.put('Contents', arr);
    }
    /** Remove content streams added with the given tag. Returns how many were removed. */
    removeTagged(i, tag) {
      const pobj = this.page(i).getObject(), contents = pobj.get('Contents');
      if (!contents || contents.isNull()) return 0;
      const c = contents.resolve();
      if (!c.isArray()) return 0;
      const arr = this.mdoc.newArray();
      let n = 0;
      for (let k = 0; k < c.length; k++) {
        const s = c.get(k);
        let txt = '';
        try { txt = s.readStream().asString().slice(0, 20); } catch (e) { }
        if (txt.startsWith('%' + tag)) n++; else arr.push(s);
      }
      if (n) pobj.put('Contents', arr);
      return n;
    }

    /** The page's links: the PDF engine's list, kept to the ones still in the page's /Annots (the PDF engine
     *  keeps a loaded page's links in memory after one is deleted). */
    links(i) {
      const all = this.page(i).getLinks();
      if (!all.length) return all;
      const xf = this.pageXf(i), T = (x, y) => [x * xf[0] + y * xf[2] + xf[4], x * xf[1] + y * xf[3] + xf[5]];
      const rects = [];
      const annots = this.page(i).getObject().get('Annots');
      if (annots && !annots.isNull()) {
        const A = annots.resolve();
        for (let k = 0; k < A.length; k++) {
          const o = A.get(k).resolve();
          if (!o.isDictionary() || o.get('Subtype').toString() !== '/Link') continue;
          const r = o.get('Rect'); if (!r || !r.isArray()) continue;
          const a = T(r.get(0).asNumber(), r.get(1).asNumber()), c = T(r.get(2).asNumber(), r.get(3).asNumber());
          rects.push(GP.normRect([a[0], a[1], c[0], c[1]]));
        }
      }
      // a deleted link stays in the PDF engine's list: keep each place once, the newest link for it
      const kept = all.filter(l => { const b = l.getBounds(); return rects.some(fr => fr.every((v, j) => Math.abs(v - b[j]) < 1.5)); });
      const out = [];
      for (let k = kept.length - 1; k >= 0; k--) { const b = kept[k].getBounds(); if (out.filter(o => o.getBounds().every((v, j) => Math.abs(v - b[j]) < 1.5)).length < rects.filter(fr => fr.every((v, j) => Math.abs(v - b[j]) < 1.5)).length) out.unshift(kept[k]); }
      return out;
    }
    /** Delete a link. (the engine's page.deleteLink leaves the link annotation in the page, so
     *  it's removed from the page's /Annots here.) */
    deleteLink(i, link) {
      const b = link.getBounds(), xf = this.pageXf(i);
      const T = (x, y) => [x * xf[0] + y * xf[2] + xf[4], x * xf[1] + y * xf[3] + xf[5]];
      const annots = this.page(i).getObject().get('Annots');
      if (!annots || annots.isNull()) return false;
      const A = annots.resolve();
      for (let k = A.length - 1; k >= 0; k--) {
        const o = A.get(k).resolve();
        if (!o.isDictionary() || o.get('Subtype').toString() !== '/Link') continue;
        const r = o.get('Rect'); if (!r || !r.isArray()) continue;
        const a = T(r.get(0).asNumber(), r.get(1).asNumber()), c = T(r.get(2).asNumber(), r.get(3).asNumber());
        const fr = GP.normRect([a[0], a[1], c[0], c[1]]);
        if (fr.every((v, j) => Math.abs(v - b[j]) < 1.5)) {
          A.delete(k);
          this.contentChanged([i]);
          return true;
        }
      }
      return false;
    }
    /** Vector geometry of a page (for snapping and DXF): [{pts:[[x,y]..], closed, stroke}] */
    vectors(i) {
      if (this.vecCache.has(i)) return this.vecCache.get(i);
      const mp = GP.engine, out = [];
      const grab = (path, ctm, closedFill) => {
        let cur = null;
        const T = (x, y) => [x * ctm[0] + y * ctm[2] + ctm[4], x * ctm[1] + y * ctm[3] + ctm[5]];
        path.walk({
          moveTo: (x, y) => { cur = { pts: [T(x, y)], closed: false, fill: closedFill }; out.push(cur); },
          lineTo: (x, y) => { if (cur) cur.pts.push(T(x, y)); },
          // curves (arcs, door swings, round corners) as short pieces, flagged so snapping can tell
          curveTo: (a, b, c, d, x, y) => {
            if (!cur) return;
            const p0 = cur.pts[cur.pts.length - 1], p1 = T(a, b), p2 = T(c, d), p3 = T(x, y);
            const len = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) + Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) + Math.hypot(p3[0] - p2[0], p3[1] - p2[1]);
            const n = Math.max(1, Math.min(16, Math.ceil(len / 4)));
            if (!cur.curved) cur.curved = new Set();
            for (let k = 1; k <= n; k++) {
              const t = k / n, u = 1 - t;
              cur.pts.push([u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0], u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1]]);
              cur.curved.add(cur.pts.length - 1);
            }
          },
          closePath: () => { if (cur) cur.closed = true; },
        });
      };
      try {
        const dev = new mp.Device({
          fillPath: (path, eo, ctm) => grab(path, ctm, true),
          strokePath: (path, st, ctm) => grab(path, ctm, false),
        });
        this.page(i).runPageContents(dev, mp.Matrix.identity);
        dev.close();
      } catch (e) { console.warn('vectors', e); }
      const list = out.filter(o => o.pts.length > 1).slice(0, 60000);
      this.vecCache.set(i, list);
      return list;
    }
  }
  GP.GPDocument = GPDocument;
})();
