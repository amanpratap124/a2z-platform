/* Talks to the background page renderers (render_worker.mjs).
 *
 * Several renderers run side by side - one per spare processor core, up to four - each holding a
 * copy of the open documents, so the tiles of a big sheet are drawn in parallel instead of one after
 * another. Requests wait here, in one queue, most urgent first (the part of the page on screen, from
 * the middle out), and go to whichever renderer comes free; anything the view no longer needs is
 * dropped before it is drawn. Each document is sent to a renderer again (debounced) after every
 * content edit. If background workers aren't available, GP.renderer.ok is false and views draw on
 * the main thread instead. */
(function () {
  'use strict';
  const GP = window.GP;
  const R = GP.renderer = { ok: false, seq: 0, waiting: new Map(), workers: [], queue: [] };
  let nextId = 1;
  const BIG = 120e6;              // a document this big is held by two renderers only (memory)

  R.init = function () {
    try {
      const cores = (navigator.hardwareConcurrency || 2);
      const n = GP.clamp(GP.settings.get('render_threads', 0) || cores - 1, 2, 4);
      for (let k = 0; k < n; k++) R.workers.push(start(k));
      R.ok = true;
    } catch (e) { console.warn('renderer unavailable', e); R.ok = false; R.workers = []; }
    GP.on('doc-changed', (d, what) => { if (what === 'doc' || what === 'content' || what === 'forms') { d._cver = (d._cver || 0) + 1; d._wbytes = null; } });
  };
  function start(k) {
    const w = { k, worker: new Worker(new URL('js/render_worker.mjs', location.href), { type: 'module' }), busy: null, docs: new Map(), dead: false };
    w.worker.onmessage = e => {
      const m = e.data;
      if (m.type === 'loaded') return;
      if (m.type === 'error' && m.token == null) {
        console.warn('renderer', m.message);
        // the document would not open there: let the view draw it on the main thread
        for (const d of (GP.app ? GP.app.docs : [])) if (d.doc._rid === m.id) d.doc._wver = -1;
        return;
      }
      if (m.token != null && w.busy === m.token) w.busy = null;
      const wt = m.token != null && R.waiting.get(m.token);
      if (!wt) { if (m.bitmap) m.bitmap.close(); dispatch(); return; }
      R.waiting.delete(m.token);
      wt.resolve(m.type === 'done' ? m : null);
      dispatch();
    };
    w.worker.onerror = e => {
      console.warn('renderer', e.message || e);
      w.dead = true;
      if (w.busy != null) { const wt = R.waiting.get(w.busy); if (wt) { R.waiting.delete(w.busy); wt.resolve(null); } w.busy = null; }
      if (R.workers.every(x => x.dead)) R.fail(); else dispatch();
    };
    return w;
  }
  R.fail = function () {
    R.ok = false;
    R.queue.forEach(q => q.resolve(null)); R.queue = [];
    R.waiting.forEach(w => w.resolve(null)); R.waiting.clear();
    GP.emit('renderer-failed');
  };
  R.id = doc => doc._rid || (doc._rid = nextId++);
  /** The bytes renderers load, saved once per version of the document's content. */
  function bytesOf(doc) {
    const ver = doc._cver || 0;
    if (doc._wbytes && doc._wbytes.ver === ver) return doc._wbytes.bytes;
    // the same copy the app saves from (kept encrypted if the file is), with its password
    const buf = doc.mdoc.saveToBuffer('');
    const bytes = buf.asUint8Array().slice();
    buf.destroy && buf.destroy();
    doc._wbytes = { ver, bytes };
    return bytes;
  }
  /** Make sure renderer w has this version of the document's content. */
  function sync(doc, w) {
    const ver = doc._cver || 0, id = R.id(doc);
    if (w.docs.get(id) === ver) return true;
    try {
      const bytes = bytesOf(doc).slice();                       // each renderer gets its own copy
      w.docs.set(id, ver);
      w.worker.postMessage({ type: 'load', id, ver, bytes, password: doc.password || '' }, [bytes.buffer]);
      doc._wver = ver;
      return true;
    } catch (e) { console.warn('renderer sync', e); return false; }
  }
  R.sync = doc => { for (const w of R.workers) if (!w.dead && w.docs.has(R.id(doc))) sync(doc, w); };
  const allowed = (q, w) => !(q.big && w.k > 1);
  /** Hand the most urgent waiting requests to the renderers that are free. */
  const IDLE_WORK = 6;            // requests this unurgent (drawing ahead) never take the last free renderer
  function dispatch() {
    for (const w of R.workers) {
      if (w.dead || w.busy != null || !R.queue.length) continue;
      const free = R.workers.filter(x => !x.dead && x.busy == null).length;
      // most urgent first; among equals, one this renderer already holds, then the newest
      let k = -1;
      for (let j = 0; j < R.queue.length; j++) {
        const q = R.queue[j];
        if (!allowed(q, w)) continue;
        if (q.prio >= IDLE_WORK && free <= 1) continue;        // keep one renderer for what is on screen
        if (k < 0) { k = j; continue; }
        const b = R.queue[k];
        if (q.prio < b.prio - 1e-9 || (Math.abs(q.prio - b.prio) < 1e-9 && ((w.docs.get(q.id) === q.ver) - (w.docs.get(b.id) === b.ver) || q.token - b.token) > 0)) k = j;
      }
      if (k < 0) continue;
      const q = R.queue.splice(k, 1)[0];
      if (!sync(q.doc, w)) { q.resolve(null); continue; }
      w.busy = q.token;
      R.waiting.set(q.token, { resolve: q.resolve });
      w.worker.postMessage(q.msg);
    }
  }
  function enqueue(doc, prio, view, key, make) {
    const token = ++R.seq;
    return new Promise(resolve => {
      const msg = make(token);
      R.queue.push({ token, prio, view, key, doc, id: R.id(doc), ver: doc._cver || 0, msg, resolve, big: bytesOf(doc).length > BIG });
      dispatch();
    });
  }
  /** Ask for a picture: {doc, view, page, kind, scale, box, prio, key}. Resolves to
   *  {bitmap | pixels, w, h} or null (dropped, stale or failed). */
  R.render = function (o) {
    if (!R.ok) return Promise.resolve(null);
    return enqueue(o.doc, o.prio, o.view, o.key, token => ({ type: 'render', token, seq: token, id: R.id(o.doc), ver: o.doc._cver || 0, view: o.view, page: o.page, kind: o.kind, key: o.key, scale: o.scale, box: o.box, bounds: o.bounds, prio: o.prio }));
  };
  /** The rectangles of a page's text lines (for the mouse cursor). */
  R.lines = function (doc, page) {
    if (!R.ok) return Promise.resolve(null);
    return enqueue(doc, 1, 'lines', 'l' + page, token => ({ type: 'lines', token, id: R.id(doc), ver: doc._cver || 0, page })).then(m => m && m.rects);
  };
  /** A page's text lines with their characters' boxes: { texts, counts, boxes } or null. */
  R.chars = function (doc, page) {
    if (!R.ok) return Promise.resolve(null);
    return enqueue(doc, 4, 'chars', 'c' + page, token => ({ type: 'chars', token, id: R.id(doc), ver: doc._cver || 0, page }));
  };
  /** Drop a view's waiting requests except the ones still wanted. */
  R.cancel = function (view, keep) {
    if (!R.ok) return;
    const k = new Set(keep || []);
    R.queue = R.queue.filter(q => { if (q.view !== view || k.has(q.key)) return true; q.resolve(null); return false; });
  };
  R.close = function (doc) {
    if (!R.ok || !doc._rid) return;
    R.queue = R.queue.filter(q => { if (q.id !== doc._rid) return true; q.resolve(null); return false; });
    for (const w of R.workers) { if (w.docs.delete(doc._rid)) w.worker.postMessage({ type: 'close', id: doc._rid }); }
    doc._wbytes = null;
  };
  /** How many requests are waiting or being drawn (for tests and the status bar). */
  R.pending = () => R.queue.length + R.workers.filter(w => w.busy != null).length;
})();
