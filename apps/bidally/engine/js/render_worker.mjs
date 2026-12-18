// Background page renderer: draws pages with the PDF engine off the main thread, so scrolling, zooming
// and the tools never wait for a big drawing to render. The main thread sends it a copy of each
// document's content (again after every content edit) and asks for pictures of pages or parts
// of pages; it answers with ready-to-draw bitmaps. Requests the main thread no longer needs are
// dropped, and the most urgent one (the page being looked at) is always drawn first.
// The engine loads asynchronously; messages that arrive meanwhile wait for it (in order) rather
// than being lost.
let pdf = null;            // the PDF engine (vendor/engine)
const engine = import('../vendor/engine/engine.js').then(m => { pdf = m; });
let chain = engine;
let current = null;              // what the worker is doing (named in its error messages)
const err0 = console.error.bind(console);
console.error = (...a) => err0(...a, current ? `[renderer: ${current.type} doc ${current.id} v${current.ver}${current.page != null ? ' page ' + (current.page + 1) : ''}]` : '[renderer]');

const docs = new Map();          // id -> { ver, doc, pages, lists }
let queue = [];
let scheduled = false;

self.onmessage = e => { chain = chain.then(() => handle(e.data), () => handle(e.data)); };
function handle(m) {
  current = m;
  try {
    if (m.type === 'load') {
      const old = docs.get(m.id);
      if (old) drop(old);
      const doc = pdf.Document.openDocument(m.bytes, 'application/pdf');
      if (doc.needsPassword()) doc.authenticatePassword(m.password || '');
      docs.set(m.id, { ver: m.ver, doc, pages: new Map(), lists: new Map() });
      queue = queue.filter(q => q.id !== m.id || q.ver === m.ver);
      self.postMessage({ type: 'loaded', id: m.id, ver: m.ver });
      pump();
    } else if (m.type === 'close') {
      const d = docs.get(m.id);
      if (d) drop(d);
      docs.delete(m.id);
      queue = queue.filter(q => q.id !== m.id);
    } else if (m.type === 'render') {
      // a newer request for the same thing replaces the waiting one
      queue = queue.filter(q => !(q.id === m.id && q.view === m.view && q.page === m.page && q.kind === m.kind));
      queue.push(m);
      pump();
    } else if (m.type === 'lines') {
      // where the page's text lines are (for the mouse cursor), without the main thread reading it
      const d = docs.get(m.id);
      if (!d || d.ver !== m.ver) { self.postMessage({ type: 'stale', token: m.token }); return; }
      let page = d.pages.get(m.page);
      if (!page) { page = d.doc.loadPage(m.page); d.pages.set(m.page, page); }
      const st = page.toStructuredText(), rects = [];
      st.walk({ beginLine(b) { rects.push([b[0], b[1], b[2], b[3]]); } });
      st.destroy && st.destroy();
      self.postMessage({ type: 'done', token: m.token, rects });
    } else if (m.type === 'chars') {
      // a page's text lines with each character's box (Auto-link sheet tags reads whole sets this way,
      // several pages at once on the spare renderers)
      const d = docs.get(m.id);
      if (!d || d.ver !== m.ver) { self.postMessage({ type: 'stale', token: m.token }); return; }
      const page = d.doc.loadPage(m.page);
      const st = page.toStructuredText('preserve-whitespace'), texts = [], counts = [], boxes = [];
      let cur = null;
      st.walk({
        beginLine() { cur = []; },
        onChar(c, o, f, s2, q) { cur.push(c); boxes.push(Math.min(q[0], q[2], q[4], q[6]), Math.min(q[1], q[3], q[5], q[7]), Math.max(q[0], q[2], q[4], q[6]), Math.max(q[1], q[3], q[5], q[7])); },
        endLine() { if (cur && cur.length) { texts.push(cur.join('')); counts.push(cur.length); } cur = null; },
      });
      st.destroy && st.destroy(); page.destroy && page.destroy();
      const fb = new Float32Array(boxes);
      self.postMessage({ type: 'done', token: m.token, texts, counts, boxes: fb }, [fb.buffer]);
    } else if (m.type === 'cancel') {
      const keep = new Set(m.keep || []);
      queue = queue.filter(q => q.view !== m.view || keep.has(q.key));
    }
  } catch (err) {
    self.postMessage({ type: 'error', token: m.token, id: m.id, message: String(err && err.message || err) });
  }
}

function drop(d) {
  try { d.lists.forEach(l => l.destroy && l.destroy()); d.pages.forEach(p => p.destroy && p.destroy()); d.doc.destroy && d.doc.destroy(); } catch (e) { }
}
function pump() {
  if (scheduled) return;
  scheduled = true;
  setTimeout(work, 0);
}
function work() {
  scheduled = false;
  if (!queue.length) return;
  // most urgent first; among equals, the newest request
  let k = 0;
  for (let j = 1; j < queue.length; j++) if (queue[j].prio < queue[k].prio || (queue[j].prio === queue[k].prio && queue[j].seq > queue[k].seq)) k = j;
  const m = queue.splice(k, 1)[0];
  current = m;
  const d = docs.get(m.id);
  if (!d || d.ver !== m.ver) { if (d && m.ver > d.ver) queue.push(m); else self.postMessage({ type: 'stale', token: m.token }); if (queue.length) pump(); return; }
  try {
    let list = d.lists.get(m.page);
    if (!list) {
      let page = d.pages.get(m.page);
      if (!page) { page = d.doc.loadPage(m.page); d.pages.set(m.page, page); }
      list = page.toDisplayList(true);
      d.lists.set(m.page, list);
      if (d.lists.size > 12) { const [i0, l0] = d.lists.entries().next().value; l0.destroy && l0.destroy(); d.lists.delete(i0); }
    }
    const b = m.bounds, s = m.scale, box = m.box;
    // drawn without an alpha channel (about a sixth quicker), then widened to RGBA for the screen
    const pix = new pdf.Pixmap(pdf.ColorSpace.DeviceRGB, box, false);
    pix.clear(255);
    const dev = new pdf.DrawDevice(pdf.Matrix.identity, pix);
    list.run(dev, pdf.Matrix.concat(pdf.Matrix.translate(-b[0], -b[1]), pdf.Matrix.scale(s, s)));
    dev.close();
    const w = pix.getWidth(), h = pix.getHeight();
    const rgb = pix.getPixels(), data = new Uint8ClampedArray(w * h * 4);
    const out32 = new Uint32Array(data.buffer);
    for (let k = 0, j = 0, n = w * h; k < n; k++, j += 3) out32[k] = 0xff000000 | (rgb[j + 2] << 16) | (rgb[j + 1] << 8) | rgb[j];
    pix.destroy && pix.destroy(); dev.destroy && dev.destroy();
    const img = new ImageData(data, w, h);
    createImageBitmap(img).then(bmp => {
      self.postMessage({ type: 'done', token: m.token, bitmap: bmp, w, h }, [bmp]);
      if (queue.length) pump();
    }, () => { self.postMessage({ type: 'done', token: m.token, pixels: data.buffer, w, h }, [data.buffer]); if (queue.length) pump(); });
  } catch (err) {
    self.postMessage({ type: 'error', token: m.token, message: String(err && err.message || err) });
    if (queue.length) pump();
  }
}
