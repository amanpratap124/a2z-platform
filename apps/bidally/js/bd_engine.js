/* Bidally - the Guava PDF engine.
 *
 * One copy of Guava PDF runs inside Bidally, in a frame (engine/index.html). Bidally uses it two ways:
 *   1. Out of sight, as the PDF engine: reading every page's text, sheet numbers and titles from title
 *      blocks, drawing scales, thumbnails, and comparing two versions of a sheet pixel by pixel.
 *   2. On screen, in the Takeoff step: Guava's own measuring tools (length, polylength, area, one-click
 *      room, dynamic fill, count, VisualSearch auto-count, calibrate, snapping) with Bidally's takeoff
 *      conditions wired in - pick a condition, and everything measured is tagged with it, coloured
 *      with it and totalled into the estimate.
 * The takeoff is written into the drawing itself as standard PDF markups (Guava's format), so a
 * takeoff file opened in Guava PDF, Bluebeam or Acrobat still shows every measurement. */
(function () {
  'use strict';
  const BD = window.BD;
  const E = BD.engine = { frame: null, session: null };
  let readyResolve;
  E.ready = new Promise(r => { readyResolve = r; });

  Object.defineProperty(E, 'GP', { get() { try { return E.frame && E.frame.contentWindow && E.frame.contentWindow.GP; } catch (e) { return null; } } });
  /** Bytes as the frame's own Uint8Array (the engine checks types in its own window). */
  E.wrap = bytes => { const U = E.frame.contentWindow.Uint8Array; return bytes instanceof U ? bytes : new U(bytes); };

  E.init = function (host) {
    const f = E.frame = document.createElement('iframe');
    f.className = 'engine-frame';
    f.title = 'Guava PDF engine';
    f.src = 'engine/index.html?embed=takeoff';
    host.appendChild(f);
    const t0 = Date.now();
    const poll = () => {
      const GP = E.GP;
      if (GP && GP.app && GP.engine) { E.hook(); readyResolve(GP); BD.emit('engine-ready'); return; }
      if (Date.now() - t0 > 90000) { console.error('engine did not start'); BD.emit('engine-failed'); return; }
      setTimeout(poll, 120);
    };
    f.addEventListener('load', poll);
    return E.ready;
  };

  // ---------------------------------------------------------------- reading a PDF
  /** Open bytes as an engine document (not shown). Call doc.close() is not needed: it is garbage collected. */
  E.open = async function (bytes, name) {
    const GP = await E.ready;
    return GP.GPDocument.create(E.wrap(bytes), name || 'document.pdf');
  };
  /** Everything Bidally wants to know about a PDF: pages, text, sheets, scales, sizes. */
  E.analyze = async function (bytes, name, progress = () => { }) {
    const GP = await E.ready;
    const doc = GP.GPDocument.create(E.wrap(bytes), name || 'document.pdf');
    const n = doc.pageCount;
    const texts = [], sizes = [], scales = [];
    for (let i = 0; i < n; i++) {
      if (i % 5 === 0) { progress(`Reading page ${i + 1} of ${n}...`); await BD.sleep(0); }
      let t = '';
      try { t = doc.pageText(i) || ''; } catch (e) { t = ''; }
      texts.push(t.length > 60000 ? t.slice(0, 60000) : t);
      const b = doc.bounds(i); sizes.push({ w: Math.round(b[2] - b[0]), h: Math.round(b[3] - b[1]) });
      let sc = null;
      try { sc = await GP.sheetScale.sheetScale(fakePage(doc, i)); } catch (e) { sc = null; }
      scales.push(sc && sc.ratio ? { label: sc.label, ratio: sc.ratio, unit: sc.unit } : null);
    }
    let sheets = [];
    try {
      sheets = GP.sheetIndex.read(doc).map(s => ({ page: s.page, number: s.number || '', title: s.title || '', sure: !!s.sure, discipline: s.number && GP.sets ? GP.sets.discipline(s.number) : '' }));
    } catch (e) { sheets = []; }
    const meta = (() => { try { return doc.meta(); } catch (e) { return {}; } })();
    return { pages: n, texts, sizes, scales, sheets, title: meta && meta.title || '' };
  };
  /** Guava's title-block scale reader works on pdf.js-like pages: give it the engine's text. */
  function fakePage(doc, i) {
    const js = JSON.parse(doc.stext(i).asJSON()), b = doc.bounds(i);
    const items = [];
    for (const bl of js.blocks || []) for (const l of bl.lines || []) items.push({ str: l.text, transform: [1, 0, 0, 1, l.bbox.x, b[3] - (l.bbox.y + l.bbox.h)], width: l.bbox.w });
    return { getTextContent: async () => ({ items }), getViewport: () => ({ width: b[2] - b[0], height: b[3] - b[1], convertToViewportPoint: (x, y) => [x - b[0], b[3] - y] }) };
  }
  /** A picture of one page (PNG data URL), `width` pixels wide. */
  E.thumb = async function (bytesOrDoc, page = 0, width = 360) {
    const GP = await E.ready, M = GP.engine;
    const doc = bytesOrDoc && bytesOrDoc.pageCount != null ? bytesOrDoc : GP.GPDocument.create(E.wrap(bytesOrDoc), 'thumb.pdf');
    const pg = doc.renderCopy ? doc.renderCopy(true).loadPage(page) : doc.page(page);
    const b = pg.getBounds(), s = width / (b[2] - b[0]);
    const pix = pg.toPixmap(M.Matrix.scale(s, s), M.ColorSpace.DeviceRGB, false, true);
    const png = pix.asPNG().slice();
    return 'data:image/png;base64,' + BD.b64(new Uint8Array(png));
  };
  /** Changed areas between page ia of old bytes and page ib of new bytes, as rects on the new page. */
  E.diff = async function (oldDoc, ia, newDoc, ib) {
    const GP = await E.ready;
    return GP.planTools.diffRects(oldDoc, ia, newDoc, ib);
  };

  // ---------------------------------------------------------------- the takeoff session (on screen)
  /** Wire Guava's events to Bidally once the engine has started. */
  E.hook = function () {
    const GP = E.GP;
    // Guava's own "Bidally takeoff" workspace: only the measuring, takeoff, markup and view tabs; no CAD
    // toolbar, command line or side panels (Bidally shows the sheets and conditions beside it)
    try {
      const ws = GP.settings.get('workspaces_custom', []).filter(w => w.id !== 'bd_takeoff');
      ws.push({ id: 'bd_takeoff', name: 'Bidally takeoff', desc: 'Measuring for Bidally estimates', icon: 'takeoff', tabs: ['view', 'measure', 'takeoff', 'markup'], cadbar: false, cmdline: false, left: false, right: false });
      GP.settings.set('workspaces_custom', ws);
      GP.ribbon.apply(GP.app, 'bd_takeoff', true);
    } catch (e) { console.warn('workspace', e); }
    GP.on('markup-adding', (doc, m) => {
      const s = E.session;
      if (!s || doc !== s.doc || !s.cond) return;
      if (!GP.annotations.isMeasure(m.kind)) return;
      E.tag(m, s.cond);
    });
    const later = BD.debounce(() => E.sync(), 350);
    const persist = BD.debounce(() => E.persist(), 1200);
    GP.on('doc-changed', (d, what) => {
      const s = E.session;
      if (!s || d !== s.doc) return;
      if (what === 'markups' || what === 'scale' || what === 'doc' || what === 'content') { later(); persist(); }
    });
  };
  /** The look of a condition's measurements: colour, line thickness (pt), opacity, line style, symbol size. */
  E.look = function (cond) {
    const area = cond.type === 'area' || cond.type === 'volume';
    const op = cond.opacity === '' || cond.opacity == null ? (area ? 0.45 : 1) : Math.max(0.05, Math.min(1, +cond.opacity));
    return { stroke: cond.color, width: BD.num(cond.width) || (area ? 1.5 : 2), opacity: op, lstyle: cond.lstyle || 'solid', size: BD.num(cond.size) || 6, area };
  };
  /** Mark a measurement as belonging to a condition (group name, look, condition id). */
  E.tag = function (m, cond) {
    const L = E.look(cond);
    m.props = Object.assign({}, m.props);
    m.props.group = cond.name;
    m.props.stroke = L.stroke; m.props.width = L.width; m.props.opacity = L.opacity; m.props.lstyle = L.lstyle;
    if (m.kind === 'm_area' || m.kind === 'm_volume') m.props.fill = cond.color;
    if (m.kind === 'm_count') { if (cond.shape) m.props.shape = cond.shape; m.props.size = L.size; }
    if (m.kind === 'm_volume' && BD.num(cond.depth)) m.props.depth = BD.num(cond.depth);
    m.props.custom = Object.assign({}, m.props.custom, { bd_cond: cond.id });
    m.subject = cond.name;
  };
  /** Open a drawing for takeoff: its takeoff copy (with earlier measurements) if there is one. */
  E.openTakeoff = async function (docRec, verNo, page) {
    const GP = await E.ready, app = GP.app;
    const ver = (docRec.versions || []).find(v => v.v === verNo) || docRec.versions[docRec.versions.length - 1];
    if (E.session && E.session.docId === docRec.id && E.session.v === ver.v && app.docs.length) {
      if (page != null) E.goto(page);
      return E.session;
    }
    if (E.studio()) { await E.leaveStudio(); BD.ui.toast('You left the GStudio session to open another drawing.', 'warn'); }
    await E.close();
    const bytes = (ver.takeoffBlob && await BD.db.getBlob(ver.takeoffBlob)) || await BD.db.getBlob(ver.blobId);
    if (!bytes) throw new Error('The file for ' + docRec.name + ' is missing.');
    const doc = await app.openBytes(E.wrap(bytes), ver.name || docRec.name);
    if (!doc) throw new Error('The engine could not open ' + docRec.name);
    E.session = { doc, docId: docRec.id, v: ver.v, bidId: docRec.bidId, cond: null };
    // scales read from the title blocks for sheets that have none yet (zzTakeoff-style auto scale)
    if (!ver.takeoffBlob) E.autoScale(doc, ver);
    if (page != null) E.goto(page);
    E.sync();
    BD.emit('takeoff-open', E.session);
    return E.session;
  };
  E.autoScale = function (doc, ver) {
    const GP = E.GP, M = GP.measure;
    let n = 0;
    (ver.scales || []).forEach((s, i) => {
      if (!s || !s.ratio || i >= doc.pageCount) return;
      try { if (doc.scale(i).ok) return; } catch (e) { }
      try { doc.page(i).getObject().put('GPScale', doc.mdoc.newString(M.encodeScale(M.scaleFromPreset(s.ratio), s.unit, s.label))); n++; } catch (e) { console.warn('scale', e); }
    });
    if (n) { doc.changed('scale'); GP.app.updateStatus && GP.app.updateStatus(); }
    return n;
  };
  E.goto = function (page) {
    const GP = E.GP, v = GP && GP.app.view();
    if (v && v.gotoPage) v.gotoPage(page);
  };
  E.currentPage = function () { const v = E.GP && E.GP.app.view(); return v ? v.currentPage() : 0; };
  /** Hand the person the right measuring tool for a condition (or put the tool down). */
  E.useCondition = function (cond, tool) {
    const GP = E.GP; if (!GP || !E.session) return;
    E.session.cond = cond || null;
    if (!cond) { GP.app.setTool('select'); return; }
    const t = tool || BD.ref.condType(cond.type).tool;
    if (!t) { GP.app.setTool('select'); return; }
    const A = GP.annotations;
    // the tool's own look, so what is drawn while measuring is already in the condition's colour
    const kinds = { m_poly: 1, m_length: 1, m_area: 1, m_count: 1, m_volume: 1, m_room: 0, vsearch: 0, dfill: 0 };
    if (kinds[t]) {
      const st = A.style(t), L = E.look(cond);
      Object.assign(st, { stroke: L.stroke, width: L.width, opacity: L.opacity, lstyle: L.lstyle });
      if (t === 'm_count') { st.group = cond.name; if (cond.shape) st.shape = cond.shape; st.size = L.size; }
      if (t === 'm_area' || t === 'm_volume') st.fill = cond.color;
      if (t === 'm_volume' && BD.num(cond.depth)) st.depth = BD.num(cond.depth);
      A.saveStyle(t, st);
    }
    GP.app.setTool(t);
  };
  /** Read the measurements out of the open drawing into Bidally's takeoff records. */
  E.sync = async function () {
    const s = E.session, GP = E.GP;
    if (!s || !GP) return;
    const doc = s.doc, M = GP.measure, A = GP.annotations;
    const conds = BD.db.by('conditions', 'bidId', s.bidId);
    const byName = new Map(conds.map(c => [c.name, c]));
    const docRec = BD.db.get('docs', s.docId);
    const ver = docRec && docRec.versions.find(v => v.v === s.v);
    const sheetOf = p => { const sh = ver && (ver.sheets || []).find(x => x.page === p); return sh && sh.number ? sh.number : 'p' + (p + 1); };
    const rows = [];
    for (const m of doc.allMarkups()) {
      if (!A.isMeasure(m.kind)) continue;
      const cid = (m.props.custom || {}).bd_cond;
      let cond = (cid && BD.db.get('conditions', cid)) || byName.get(m.props.group);
      // in a GStudio session someone else may measure with a condition this computer has not seen yet
      if (!cond && cid && m.props.group && E.studio()) { cond = E.condFromMarkup(m, s.bidId); await BD.db.put('conditions', cond); byName.set(cond.name, cond); }
      if (!cond) continue;
      const sc = doc.scaleFor(m);
      let val = 1, unit = 'count', perim = 0;
      try { [val, unit] = M.rawValues(m.kind, m.pts, sc, m.props); } catch (e) { continue; }
      if (m.kind === 'm_area' && sc.ok) { try { perim = M.perim(m.pts, m.props) * sc.f / M.UNITS[sc.unit === 'ft-in' ? 'ft' : sc.unit]; } catch (e) { } }
      rows.push({ id: s.docId + ':' + s.v + ':' + m.id, bidId: s.bidId, condId: cond.id, docId: s.docId, ver: s.v, page: m.page, sheet: sheetOf(m.page), kind: m.kind, value: +val || 0, unit, perim: +perim || 0, noScale: !sc.ok && m.kind !== 'm_count', markupId: m.id, status: m.status || '' });
    }
    await BD.db.delWhere('measures', r => r.docId === s.docId && r.ver === s.v);
    if (rows.length) await BD.db.putMany('measures', rows);
    BD.emit('takeoff-changed', s);
  };
  /** Write the takeoff into the drawing's takeoff copy. */
  E.persist = async function () {
    const s = E.session; if (!s || !E.GP) return;
    const docRec = BD.db.get('docs', s.docId); if (!docRec) return;
    const ver = docRec.versions.find(v => v.v === s.v); if (!ver) return;
    try {
      const bytes = s.doc.toBytes();
      ver.takeoffBlob = await BD.db.putBlob(new Uint8Array(bytes), ver.takeoffBlob || null);
      ver.takeoffAt = BD.nowIso();
      s.doc.dirty = false;
      await BD.db.put('docs', docRec);
      BD.emit('takeoff-saved', s);
    } catch (e) { console.error('takeoff save', e); BD.ui.toast('Could not save the takeoff: ' + e.message, 'bad'); }
  };
  E.close = async function () {
    const GP = E.GP; if (!GP) return;
    if (E.session) { await E.sync(); if (E.session.doc.dirty) await E.persist(); }
    E.session = null;
    const app = GP.app;
    while (app.docs.length) { app.docs[0].doc.dirty = false; app.closeTab(0); }
  };
  /** Remove a condition's measurements from the open drawing (when a condition is deleted). */
  E.removeCondition = function (cond) {
    const s = E.session; if (!s) return 0;
    const ids = s.doc.allMarkups().filter(m => (m.props.custom || {}).bd_cond === cond.id || m.props.group === cond.name).map(m => m.id);
    if (ids.length) s.doc.removeMarkups(ids, 'Delete condition');
    return ids.length;
  };
  /** Re-style every measurement of a condition (after its name or look changed). undo:false while a slider moves. */
  E.restyle = function (cond, oldName, { undo = true } = {}) {
    const s = E.session; if (!s) return 0;
    const list = s.doc.allMarkups().filter(m => (m.props.custom || {}).bd_cond === cond.id || (oldName && m.props.group === oldName));
    if (!list.length) return 0;
    if (undo) s.doc.pushUndo('Condition style');
    list.forEach(m => E.tag(m, cond));
    s.doc.updateMarkups(list);
    if (s.cond && s.cond.id === cond.id) { s.cond = cond; }
    return list.length;
  };
  /** Change the look of some markups (the Properties panel). */
  E.setProps = function (list, props, { undo = true } = {}) {
    const s = E.session; if (!s || !list.length) return;
    if (undo) s.doc.pushUndo('Properties');
    for (const m of list) {
      m.props = Object.assign({}, m.props, props);
      if (props.stroke && (m.kind === 'm_area' || m.kind === 'm_volume') && m.props.fill) m.props.fill = props.stroke;
    }
    s.doc.updateMarkups(list);
  };
  /** Move markups to another condition (or take them out of any condition). */
  E.assign = function (list, cond) {
    const s = E.session; if (!s || !list.length) return;
    s.doc.pushUndo('Change condition');
    for (const m of list) {
      if (cond) E.tag(m, cond);
      else { m.props = Object.assign({}, m.props); const c = Object.assign({}, m.props.custom); delete c.bd_cond; m.props.custom = c; delete m.props.group; }
    }
    s.doc.updateMarkups(list);
  };
  /** Set a sheet's scale from a preset (one page or every page of the drawing). */
  E.setScale = function (pages, preset) {
    const s = E.session, GP = E.GP; if (!s) return;
    const M = GP.measure, p = M.PRESETS.find(x => x[0] === preset); if (!p) return;
    s.doc.setScale(pages, M.scaleFromPreset(p[1]), p[2], p[0]);
  };
  /** Select (and zoom to) every measurement of a condition on the current sheet. */
  E.selectCondition = function (cond) {
    const s = E.session, GP = E.GP; if (!s) return;
    const v = GP.app.view();
    const list = s.doc.allMarkups().filter(m => (m.props.custom || {}).bd_cond === cond.id);
    if (v && v.select) v.select(list.filter(m => m.page === v.currentPage()).map(m => m.id));
  };

  /** Carry a takeoff onto a revised drawing: every measurement on a sheet that was replaced is
   *  copied onto the new sheet at the same place. Measurements that touch an area that changed are
   *  marked "Check - sheet revised" so the estimator looks at them. Returns {copied, flagged}. */
  E.carryTakeoff = async function (oldRec, oldVer, newRec, newVer, pairs) {
    const GP = await E.ready;
    const oldBytes = oldVer.takeoffBlob ? await BD.db.getBlob(oldVer.takeoffBlob) : null;
    if (!oldBytes) return { copied: 0, flagged: 0 };
    const od = GP.GPDocument.create(E.wrap(oldBytes), oldVer.name);
    const nbytes = (newVer.takeoffBlob && await BD.db.getBlob(newVer.takeoffBlob)) || await BD.db.getBlob(newVer.blobId);
    const nd = GP.GPDocument.create(E.wrap(nbytes), newVer.name);
    let copied = 0, flagged = 0;
    for (const p of pairs) {
      const ms = od.allMarkups().filter(m => m.page === p.oldPage && GP.annotations.isMeasure(m.kind) && (m.props.custom || {}).bd_cond);
      for (const m of ms) {
        const c = JSON.parse(JSON.stringify(m));
        c.id = GP.uid(); c.page = p.newPage;
        const box = c.pts ? GP.bboxOf(c.pts) : c.rect;
        const hit = box && (p.rects || []).some(r => GP.rectsIntersect(r, box));
        if (hit) { c.status = 'Check - sheet revised'; flagged++; }
        nd.markups[p.newPage].push(c); copied++;
      }
      // the new sheet keeps the old sheet's scale when it has none of its own
      try { const sc = od.scale(p.oldPage); if (sc.ok && !nd.scale(p.newPage).ok) nd.setScale([p.newPage], sc.f, sc.unit, sc.label); } catch (e) { }
    }
    if (copied) {
      const bytes = nd.toBytes();
      newVer.takeoffBlob = await BD.db.putBlob(new Uint8Array(bytes), newVer.takeoffBlob || null);
      await BD.db.put('docs', newRec);
      // measurements of the old version stop counting; the new version's are read in
      for (const r of BD.db.all('measures', r => r.docId === oldRec.id && r.ver === oldVer.v && pairs.some(p => p.oldPage === r.page))) r.superseded = true;
      await BD.db.putMany('measures', BD.db.all('measures', r => r.docId === oldRec.id && r.ver === oldVer.v));
      await E.readTakeoff(newRec, newVer, nd);
    }
    return { copied, flagged };
  };
  /** Read the measurements of a takeoff file without showing it. */
  E.readTakeoff = async function (docRec, ver, doc) {
    const GP = await E.ready;
    if (!doc) { const b = ver.takeoffBlob && await BD.db.getBlob(ver.takeoffBlob); if (!b) return 0; doc = GP.GPDocument.create(E.wrap(b), ver.name); }
    const keep = E.session;
    E.session = { doc, docId: docRec.id, v: ver.v, bidId: docRec.bidId, cond: null, offscreen: true };
    try { await E.sync(); } finally { E.session = keep; }
    return BD.db.all('measures', r => r.docId === docRec.id && r.ver === ver.v).length;
  };


  // ---------------------------------------------------------------- GStudio: working on one drawing together
  /* GStudio is Guava Studio inside Bidally. Everyone in a session has the same drawing open; each
   * person's measurements and markups appear for the others as they are made, with everyone's cursor,
   * chat and a record of the session. Bidally adds the takeoff: the conditions travel with the drawing,
   * so a guest's measurements are tagged, coloured and totalled exactly like the host's, and each
   * person's estimate re-prices as the quantities change. Sessions run on the firm's Studio server, or
   * (desktop app) on this computer for people on the same office network or VPN. */
  E.studio = () => { const GP = E.GP; return GP && GP.studio && GP.studio.link && !GP.studio.link.closed ? GP.studio.link : null; };
  const CKEY = 'BDConds';
  /** A condition rebuilt from a shared measurement (name, colour, type and look). */
  E.condFromMarkup = function (m, bidId) {
    const type = m.kind === 'm_count' ? 'count' : m.kind === 'm_area' ? 'area' : m.kind === 'm_volume' ? 'volume' : 'linear';
    const p = m.props || {};
    return { id: p.custom.bd_cond, bidId, name: p.group, type, color: p.stroke || '#e03131', width: p.width, opacity: p.opacity, lstyle: p.lstyle, shape: p.shape, size: p.size, shared: true, order: BD.db.by('conditions', 'bidId', bidId).length };
  };
  /** Put the bid's conditions into the drawing (page 1's dictionary), so guests receive them. */
  E.writeConds = function (doc, bidId) {
    const keep = ['id', 'name', 'type', 'color', 'width', 'opacity', 'lstyle', 'shape', 'size', 'height', 'depth', 'trade', 'division', 'notes', 'order'];
    const list = BD.db.by('conditions', 'bidId', bidId).map(c => Object.fromEntries(keep.filter(k => c[k] !== undefined && c[k] !== '').map(k => [k, c[k]])));
    doc.page(0).getObject().put(CKEY, doc.mdoc.newString(encodeURIComponent(JSON.stringify(list))));
    return list.length;
  };
  E.readConds = function (doc) {
    try { const v = doc.page(0).getObject().get(CKEY); if (v && v.isString()) return JSON.parse(decodeURIComponent(v.asString())); } catch (e) { }
    return [];
  };
  /** Where sessions can be hosted: the firm's Studio servers, and this computer in the desktop app. */
  E.studioPlaces = async function () {
    const GP = await E.ready, ST = GP.studio;
    const out = [];
    if (GP.host && GP.host.studioHost) out.push({ id: 'here', label: 'This computer (office network / VPN - nothing to set up)' });
    for (const s of ST.known()) out.push({ id: 'srv:' + s.id, label: `${s.name}${s.region ? ' (' + s.region + ')' : ''} - Studio server`, base: s.base });
    return out;
  };
  /** Start a session on the drawing open in Takeoff. Returns the invitation text. */
  E.startStudio = async function ({ name, where, address, access, listed = true, who }) {
    const GP = await E.ready, ST = GP.studio, s = E.session;
    if (!s) throw new Error('Open a drawing in Takeoff first.');
    if (E.studio()) throw new Error('You are already in a GStudio session.');
    E.writeConds(s.doc, s.bidId);
    await E.persist();
    // a typed address becomes one of the firm's servers if it works
    let preset;
    if (where === 'here') preset = { name, where: 'here', listed, who };
    else if (where && where.indexOf('srv:') === 0) preset = { name, where, listed, who };
    else {
      const base = String(address || '').trim(); if (!base) throw new Error('Type the Studio server address.');
      const known = ST.servers().find(x => x.base.replace(/\/+$/, '') === base.replace(/\/+$/, ''));
      if (known) preset = { name, where: 'srv:' + known.id, listed, who };
      else preset = { name, where: 'other', server: base, access: access || '', listed, who };
    }
    if (where === 'other' && access) { const list = ST.servers(); const k = list.find(x => x.base === address); if (k) { k.access = access; ST.saveServers(list); } }
    const show = ST.showInvite; ST.showInvite = () => { };
    let link;
    try { link = await ST.start(GP.app, preset); } finally { ST.showInvite = show; }
    if (!link) throw new Error('The session was not started.');
    link.bd = { bidId: s.bidId, docId: s.docId, v: s.v };
    BD.log(s.bidId, 'studio', `GStudio session "${link.name}" started`);
    BD.emit('studio', link);
    return E.inviteText(link);
  };
  E.inviteText = function (link) {
    link = link || E.studio(); if (!link) return '';
    const t = link.invite().replace(link.base, link.shareBase || link.base);
    return t.replace('Guava PDF Studio session', 'GStudio session').replace(/In Guava PDF: Studio > Join session, and paste this:/, 'In Bidally: GStudio > Join, and paste this (Guava PDF users: Studio > Join session):');
  };
  /** Join from an invitation, into a bid (made for it when none is given). */
  E.joinStudio = async function (invitation, bid) {
    const GP = await E.ready, ST = GP.studio;
    const inv = ST.parseInvite(invitation);
    if (!inv) throw new Error('That is not a GStudio invitation: it has a line starting with guava-studio:');
    if (E.studio()) await E.leaveStudio();
    await E.close();
    const show = GP.app.showLeft; let link;
    try { link = await ST.joinWith(GP.app, inv); } finally { }
    if (!link || !GP.app.docs.length) throw new Error('Could not join the session (check the invitation and that the server can be reached).');
    if (!bid) bid = await BD.db.put('bids', { number: BD.views.nextNumber ? BD.views.nextNumber() : '', name: link.name || 'Shared takeoff', client: {}, status: 'bidding', dates: { received: BD.todayIso() }, checklist: [], trades: [], gonogo: {}, source: 'GStudio session' });
    const doc = GP.app.docs[0].doc;
    // the drawing becomes one of the bid's documents, read in the background like any other
    const bytes = new Uint8Array(doc.toBytes());
    const blobId = await BD.db.putBlob(bytes), tblob = await BD.db.putBlob(bytes);
    const rec = await BD.db.put('docs', { bidId: bid.id, name: doc.name, folder: 'Drawings', versions: [{ v: 1, blobId, takeoffBlob: tblob, name: doc.name, size: bytes.length, uploadedAt: BD.nowIso(), by: BD.user(), note: 'From GStudio session ' + link.id }], current: 1, tags: ['GStudio'], studio: { base: inv.base, id: inv.id } });
    // the host's conditions, with the same ids so everyone's measurements count in the same place
    for (const c of E.readConds(doc)) if (!BD.db.get('conditions', c.id)) await BD.db.put('conditions', Object.assign({}, c, { bidId: bid.id, shared: true }));
    E.session = { doc, docId: rec.id, v: 1, bidId: bid.id, cond: null };
    link.bd = { bidId: bid.id, docId: rec.id, v: 1 };
    BD.log(bid.id, 'studio', `Joined GStudio session "${link.name}"`);
    BD.ai.queue('ingest', { docId: rec.id, v: 1, bidId: bid.id }, 'Read ' + doc.name);
    await E.sync();
    BD.emit('studio', link);
    return { bid, doc: rec };
  };
  E.leaveStudio = async function (end = false) {
    const GP = E.GP; if (!E.studio()) return;
    const L = E.studio();
    await GP.studio.leave(end);
    if (L.bd) BD.log(L.bd.bidId, 'studio', end ? `GStudio session "${L.name}" ended` : `Left GStudio session "${L.name}"`);
    BD.emit('studio', null);
  };
  /** An Excel workbook from rows, made by the engine's exporter: sheets [{name, rows:[[...]]}]. */
  BD.xlsx = async function (sheets, fileName, opts = {}) {
    const GP = await E.ready;
    const bytes = new Uint8Array(await GP.exporter.bytes(GP.exporter.xlsxFromRows(sheets)));
    if (opts.bytes) return bytes;
    BD.download(bytes, fileName, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    return bytes;
  };
})();
