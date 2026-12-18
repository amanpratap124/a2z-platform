/* The commands behind the menus. */
(function () {
  'use strict';
  const GP = window.GP, tr = GP.tr;
  const C = GP.commands = {};
  const D = () => GP.dialogs;
  const A = () => GP.annotations;
  const mp = () => GP.engine;

  const PAPER = [['612x792', 'Letter 8.5 x 11 in'], ['612x1008', 'Legal 8.5 x 14 in'], ['792x1224', 'Tabloid 11 x 17 in'], ['595x842', 'A4'], ['842x1191', 'A3'], ['1191x1684', 'A2'], ['1684x2384', 'A1'], ['1296x1728', 'ARCH C 18 x 24 in'], ['1728x2592', 'ARCH D 24 x 36 in'], ['2160x3024', 'ARCH E1 30 x 42 in'], ['2592x3456', 'ARCH E 36 x 48 in'], ['1584x2448', 'ANSI D 22 x 34 in']];
  const pagesOf = (app, s) => D().parseRange(s, app.doc().pageCount);

  // ================================================================ files
  C.newPdf = async function (app) {
    const r = await D().form(tr('New PDF'), [
      { key: 'size', label: tr('Page size'), type: 'select', options: PAPER, value: '612x792' },
      { key: 'orient', label: tr('Orientation'), type: 'select', options: [['p', tr('Portrait')], ['l', tr('Landscape')]], value: 'p' },
      { key: 'n', label: tr('Number of pages'), type: 'number', value: 1, min: 1, max: 500 },
    ]);
    if (!r) return;
    let [w, h] = r.size.split('x').map(Number);
    if (r.orient === 'l') [w, h] = [h, w];
    const d = new (mp().PDFDocument)();
    for (let k = 0; k < (r.n || 1); k++) d.insertPage(-1, d.addPage([0, 0, w, h], 0, {}, ''));
    await app.openBytes(d.saveToBuffer('').asUint8Array().slice(), tr('Untitled') + '.pdf');
    app.doc().dirty = true; app.updateTabNames();
  };
  async function pickPdfs(multiple = true) {
    const fl = await GP.pickFiles('.pdf,application/pdf', multiple);
    const out = [];
    for (const f of fl) out.push({ name: f.name, bytes: await GP.readFile(f) });
    return out;
  }
  function openMu(bytes) {
    const d = mp().Document.openDocument(bytes, 'application/pdf');
    if (d.needsPassword()) throw new Error(tr('A file is password protected: open it, remove security, and save it first.'));
    return d.asPDF();
  }
  C.combine = async function (app) {
    const fl = await pickPdfs(true);
    if (fl.length < 1) return;
    const list = document.createElement('div');
    list.className = 'combine-list no-enter';
    const render = () => {
      list.innerHTML = fl.map((f, k) => `<div class="tree-row"><span class="grow">${k + 1}. ${GP.esc(f.name)}</span><button data-u="${k}">↑</button><button data-d="${k}">↓</button><button data-x="${k}">×</button></div>`).join('') + `<button class="add">+ ${tr('Add files...')}</button>`;
    };
    list.onclick = async e => {
      const t = e.target, u = t.dataset.u, d = t.dataset.d, x = t.dataset.x;
      if (u != null && +u > 0) [fl[+u - 1], fl[+u]] = [fl[+u], fl[+u - 1]];
      if (d != null && +d < fl.length - 1) [fl[+d + 1], fl[+d]] = [fl[+d], fl[+d + 1]];
      if (x != null) fl.splice(+x, 1);
      if (t.classList.contains('add')) fl.push(...await pickPdfs(true));
      render();
    };
    render();
    const ok = await D().modal(tr('Combine files'), list, [{ label: tr('Cancel'), value: null }, { label: tr('Combine'), value: true, primary: true }]);
    if (!ok || !fl.length) return;
    await D().busy(tr('Combining...'), async () => {
      const out = new (mp().PDFDocument)();
      let at = 0;
      const bm = [];
      for (const f of fl) {
        const src = openMu(f.bytes);
        bm.push({ title: GP.basename(f.name), page: at });
        for (let k = 0; k < src.countPages(); k++) { out.graftPage(-1, src, k); at++; }
      }
      // one bookmark per file,
      const it = out.outlineIterator();
      for (const b of bm) { it.insert({ title: b.title, uri: out.formatLinkURI({ type: 'Fit', page: b.page }), open: false }); }
      await app.openBytes(out.saveToBuffer('garbage=compact').asUint8Array().slice(), tr('Combined') + '.pdf');
      app.doc().dirty = true; app.updateTabNames();
    });
  };
  C.fromImages = async function (app) {
    const fl = await GP.pickFiles('image/*', true);
    if (!fl.length) return;
    const r = await D().form(tr('Create PDF from images'), [{ key: 'size', label: tr('Page size'), type: 'select', options: [['image', tr('Same as each picture')]].concat(PAPER), value: 'image' }]);
    if (!r) return;
    await D().busy(tr('Creating PDF...'), async () => {
      const M = mp(), out = new M.PDFDocument();
      for (const f of fl) {
        const bytes = await GP.readFile(f);
        let img;
        try { img = new M.Image(bytes); } catch (e) { continue; }
        const iw = img.getWidth() * 72 / (img.getXResolution() || 96), ih = img.getHeight() * 72 / (img.getYResolution() || 96);
        let W = iw, H = ih;
        if (r.size !== 'image') { [W, H] = r.size.split('x').map(Number); if (iw > ih && W < H) [W, H] = [H, W]; }
        const s = Math.min(W / iw, H / ih, r.size === 'image' ? 1 : 1e9), w = iw * s, h = ih * s;
        const res = out.addObject({ XObject: { Im0: out.addImage(img) } });
        out.insertPage(-1, out.addPage([0, 0, W, H], 0, res, `q ${w} 0 0 ${h} ${(W - w) / 2} ${(H - h) / 2} cm /Im0 Do Q`));
      }
      await app.openBytes(out.saveToBuffer('garbage=compact,compress').asUint8Array().slice(), tr('Images') + '.pdf');
      app.doc().dirty = true; app.updateTabNames();
    });
  };
  C.insertFromFile = async function (app) {
    const fl = await pickPdfs(false);
    if (!fl.length) return;
    const doc = app.doc(), v = app.view();
    const src = openMu(fl[0].bytes);
    const r = await D().form(tr('Insert pages from file'), [
      { key: 'pages', label: tr('Pages of {name} (e.g. 1-3, 7; empty = all)').replace('{name}', fl[0].name), value: '' },
      { key: 'where', label: tr('Insert'), type: 'select', options: [['after', tr('After the current page')], ['before', tr('Before the current page')], ['start', tr('At the start')], ['end', tr('At the end')]], value: 'after' },
    ]);
    if (!r) return;
    const pages = D().parseRange(r.pages, src.countPages());
    const cur = v.currentPage();
    let at = { after: cur + 1, before: cur, start: 0, end: doc.pageCount }[r.where];
    doc.docOp(tr('Insert pages'), md => { pages.forEach((k, j) => md.graftPage(at + j, src, k)); });
    v.gotoPage(at);
  };
  C.extract = async function (app) {
    const doc = app.doc();
    const r = await D().form(tr('Extract pages to new file'), [
      { key: 'pages', label: tr('Pages (e.g. 1-3, 7)'), value: app.thumbs.pagesSelected().map(i => i + 1).join(', ') },
      { key: 'markups', label: tr('Include markups'), type: 'checkbox', value: true },
      { key: 'del', label: tr('Delete them from this document'), type: 'checkbox', value: false },
      { key: 'open', label: tr('Open the new file in a tab'), type: 'checkbox', value: true },
    ]);
    if (!r) return;
    const pages = pagesOf(app, r.pages);
    if (!pages.length) return;
    const src = doc.renderCopy(r.markups), out = new (mp().PDFDocument)();
    pages.forEach(k => out.graftPage(-1, src, k));
    const bytes = out.saveToBuffer('garbage=compact,compress').asUint8Array().slice();
    const name = GP.basename(doc.name) + ` (${tr('pages')} ${r.pages || pages.map(i => i + 1).join(',')}).pdf`;
    if (r.del) doc.docOp(tr('Delete pages'), md => pages.slice().reverse().forEach(k => md.deletePage(k)));
    if (r.open) await app.openBytes(bytes, name); else GP.download(bytes, name, 'application/pdf');
  };
  C.splitDoc = async function (app) {
    const doc = app.doc();
    const r = await D().form(tr('Split document'), [{ key: 'n', label: tr('Pages per file'), type: 'number', value: 1, min: 1 }, { key: 'bm', label: tr('Split at top-level bookmarks instead'), type: 'checkbox', value: false }]);
    if (!r) return;
    const src = doc.renderCopy(true), n = doc.pageCount;
    let cuts = [];
    if (r.bm) { const o = src.loadOutline() || []; cuts = o.map(it => it.page != null ? it.page : src.resolveLink(it.uri)).filter(p => p > 0); }
    else for (let k = r.n; k < n; k += r.n) cuts.push(k);
    cuts = [0].concat([...new Set(cuts)].sort((a, b) => a - b)).concat([n]);
    const files = [];
    for (let k = 0; k < cuts.length - 1; k++) {
      if (cuts[k] >= cuts[k + 1]) continue;
      const out = new (mp().PDFDocument)();
      for (let p = cuts[k]; p < cuts[k + 1]; p++) out.graftPage(-1, src, p);
      files.push({ name: `${GP.basename(doc.name)}-${String(k + 1).padStart(3, '0')}.pdf`, data: out.saveToBuffer('garbage=compact,compress').asUint8Array().slice() });
    }
    GP.download(GP.exporter.zip(files), GP.basename(doc.name) + '-split.zip');
  };

  // ================================================================ pages
  C.pageOp = function (app, op, arg) {
    const v = app.view(), doc = v.doc;
    const sel = app.thumbs.pagesSelected();
    if (op === 'rot') doc.docOp(tr('Rotate pages'), () => sel.forEach(i => { const o = doc.page(i).getObject(); const r = o.getInheritable('Rotate'); const cur = r && !r.isNull() ? r.asNumber() : 0; o.put('Rotate', ((cur + arg) % 360 + 360) % 360); }));
    else if (op === 'del') {
      if (sel.length >= doc.pageCount) return D().alert(tr("A PDF needs at least one page: you can't delete them all."));
      doc.docOp(tr('Delete pages'), md => sel.slice().sort((a, b) => b - a).forEach(i => md.deletePage(i)));
      app.thumbs.selected.clear();
    } else if (op === 'move') {
      const n = doc.pageCount, order = [...Array(n).keys()];
      const s = new Set(sel);
      if (arg < 0) { for (let k = 1; k < n; k++) if (s.has(order[k]) && !s.has(order[k - 1])) [order[k - 1], order[k]] = [order[k], order[k - 1]]; }
      else { for (let k = n - 2; k >= 0; k--) if (s.has(order[k]) && !s.has(order[k + 1])) [order[k + 1], order[k]] = [order[k], order[k + 1]]; }
      doc.docOp(tr('Move pages'), md => md.rearrangePages(order));
      app.thumbs.selected = new Set(sel.map(i => GP.clamp(i + arg, 0, n - 1)));
      v.gotoPage(GP.clamp(sel[0] + arg, 0, n - 1));
    } else if (op === 'blank') {
      const i = v.currentPage(), b = doc.bounds(i);
      doc.docOp(tr('Insert blank page'), md => md.insertPage(i + 1, md.addPage([0, 0, b[2] - b[0], b[3] - b[1]], 0, {}, '')));
      v.gotoPage(i + 1);
    } else if (op === 'dup') {
      const n = doc.pageCount, order = [];
      for (let k = 0; k < n; k++) { order.push(k); if (sel.includes(k)) order.push(k); }
      doc.docOp(tr('Duplicate pages'), md => {
        // graft copies so each duplicate is a page of its own
        const copy = openMu(md.saveToBuffer('').asUint8Array().slice());
        sel.slice().sort((a, b) => b - a).forEach(k => md.graftPage(k + 1, copy, k));
      });
    }
  };
  C.movePages = function (app, src, to) {
    const doc = app.doc(), n = doc.pageCount;
    const rest = [...Array(n).keys()].filter(k => !src.includes(k));
    let at = rest.indexOf(to);
    if (at < 0) at = rest.length;
    if (to > Math.max(...src)) at++;
    const order = rest.slice(0, at).concat(src.slice().sort((a, b) => a - b)).concat(rest.slice(at));
    doc.docOp(tr('Move pages'), md => md.rearrangePages(order));
  };
  C.reverse = app => { const n = app.doc().pageCount; app.doc().docOp(tr('Reverse page order'), md => md.rearrangePages([...Array(n).keys()].reverse())); };
  C.crop = async function (app, view, i, r) {
    const res = await D().form(tr('Crop pages'), [{ key: 'which', label: tr('Crop'), type: 'select', options: [['this', tr('This page')], ['all', tr('All pages')], ['range', tr('These pages:')]], value: 'this' }, { key: 'range', label: tr('Pages'), value: '' }]);
    if (!res) return;
    const pages = res.which === 'this' ? [i] : res.which === 'all' ? [...Array(view.doc.pageCount).keys()] : pagesOf(app, res.range);
    const doc = view.doc;
    doc.docOp(tr('Crop pages'), () => {
      for (const k of pages) {
        const inv = mp().Matrix.invert(doc.pageXf(k));
        const P = q => [q[0] * inv[0] + q[1] * inv[2] + inv[4], q[0] * inv[1] + q[1] * inv[3] + inv[5]];
        const a = P([r[0], r[1]]), b = P([r[2], r[3]]);
        doc.page(k).getObject().put('CropBox', GP.normRect([a[0], a[1], b[0], b[1]]));
      }
    });
  };
  C.uncrop = async function (app) {
    const doc = app.doc();
    const ok = await D().confirm(tr('Show the whole page again on all pages (remove their crop)?'));
    if (!ok) return;
    doc.docOp(tr('Remove crop'), () => { for (let k = 0; k < doc.pageCount; k++) { const o = doc.page(k).getObject(); o.delete('CropBox'); } });
  };
  C.pageLabels = async function (app) {
    const r = await D().form(tr('Page labels'), [
      { key: 'from', label: tr('Starting at page'), type: 'number', value: 1, min: 1 },
      { key: 'style', label: tr('Style'), type: 'select', options: [['D', '1, 2, 3'], ['r', 'i, ii, iii'], ['R', 'I, II, III'], ['a', 'a, b, c'], ['A', 'A, B, C'], ['', tr('None (prefix only)')]], value: 'D' },
      { key: 'prefix', label: tr('Prefix (e.g. A-)'), value: '' }, { key: 'start', label: tr('First number'), type: 'number', value: 1, min: 1 },
      { key: 'del', label: tr('Remove labels from that page on instead'), type: 'checkbox', value: false },
    ]);
    if (!r) return;
    const doc = app.doc();
    doc.pushUndo(tr('Page labels'), true);
    if (r.del) doc.mdoc.deletePageLabels(r.from - 1); else doc.mdoc.setPageLabels(r.from - 1, r.style || undefined, r.prefix, r.start);
    doc.changed('doc');
  };

  // ================================================================ placing things
  C.placeStamp = async function (app, view, i, r, p) {
    const st = A().style('stamp'), m = A().create('stamp', i, {});
    let w, h;
    if (st.label.startsWith(GP.stamps.IMAGE_PREFIX)) {
      const it = GP.stamps.library().find(l => GP.stamps.IMAGE_PREFIX + l.name === st.label);
      if (!it) return D().alert(tr('That stamp is no longer in the library.'));
      m.props.img = it.img;
      const [iw, ih] = await GP.stamps.imageSize(it.img);
      const s = Math.min(1, 180 / iw); w = iw * s; h = ih * s;
    } else {
      const fields = GP.stamps.formFields(st.label);
      let values = null;
      if (fields) {
        const res = await D().form(GP.stamps.formFields(st.label).join(' / '), fields.map((f, k) => ({ key: 'v' + k, label: f, value: GP.stamps.isDateField(f) ? GP.today() : '' })));
        if (!res) return;
        values = fields.map((f, k) => res['v' + k]);
        m.props.values = values;
      }
      const out = GP.stamps.render(st.label, st.stroke, GP.stamps.detailLine(GP.author(), st.name, st.date), values);
      m.props.img = out.img; w = out.w; h = out.h;
      m.props.detail = GP.stamps.detailLine(GP.author(), st.name, st.date);
    }
    if (r) { const s = Math.min((r[2] - r[0]) / w, (r[3] - r[1]) / h); w *= s; h *= s; m.rect = [r[0], r[1], r[0] + w, r[1] + h]; }
    else m.rect = [p[0] - w / 2, p[1] - h / 2, p[0] + w / 2, p[1] + h / 2];
    view.doc.addMarkup(m);
  };
  C.restamp = function (app, m) {
    const p = m.props;
    if (p.label.startsWith(GP.stamps.IMAGE_PREFIX)) { const it = GP.stamps.library().find(l => GP.stamps.IMAGE_PREFIX + l.name === p.label); if (it) p.img = it.img; return; }
    const out = GP.stamps.render(p.label, p.stroke, p.detail != null ? (p.name || p.date ? GP.stamps.detailLine(m.author, p.name, p.date) : '') : '', p.values);
    p.img = out.img;
    const h = m.rect[3] - m.rect[1], w = h * out.w / out.h;
    m.rect = [m.rect[0], m.rect[1], m.rect[0] + w, m.rect[3]];
  };
  C.fillFormStamp = async function (app, m) {
    const fields = GP.stamps.formFields(m.props.label);
    const res = await D().form(fields.join(' / '), fields.map((f, k) => ({ key: 'v' + k, label: f, value: (m.props.values || [])[k] || '' })));
    if (!res) return;
    const doc = app.doc();
    doc.pushUndo(tr('Edit stamp'));
    m.props.values = fields.map((f, k) => res['v' + k]);
    C.restamp(app, m);
    doc.updateMarkups([m]);
  };
  C.placeSignature = async function (app, view, i, which, r, p) {
    let img = GP.signatures.get(which);
    if (!img) { await C.setupSignature(app, which); img = GP.signatures.get(which); if (!img) return; }
    const [iw, ih] = await GP.stamps.imageSize(img);
    let w = which === 'initials' ? 60 : 150, h = w * ih / iw;
    let rect;
    if (r) { const s = Math.min((r[2] - r[0]) / w, (r[3] - r[1]) / h); w *= s; h *= s; rect = [r[0], r[1] + ((r[3] - r[1]) - h) / 2, r[0] + w, r[1] + ((r[3] - r[1]) - h) / 2 + h]; }
    else rect = [p[0] - w / 2, p[1] - h / 2, p[0] + w / 2, p[1] + h / 2];
    const m = A().create('image', i, { rect });
    m.props.img = img; m.props.sig = which;
    view.doc.addMarkup(m, which === 'initials' ? tr('Initials') : tr('Signature'));
  };
  C.placeImage = async function (app, view, i, r, p) {
    const fl = await GP.pickFiles('image/*');
    if (!fl.length) return;
    const url = await GP.readDataURL(fl[0]);
    const [iw, ih] = await GP.stamps.imageSize(url);
    let w = iw * 0.75, h = ih * 0.75;
    const b = view.doc.bounds(i), mx = (b[2] - b[0]) * 0.6;
    if (w > mx) { h *= mx / w; w = mx; }
    let rect;
    if (r) { const s = Math.min((r[2] - r[0]) / w, (r[3] - r[1]) / h); rect = [r[0], r[1], r[0] + w * s, r[1] + h * s]; }
    else rect = [p[0], p[1], p[0] + w, p[1] + h];
    const m = A().create('image', i, { rect });
    m.props.img = url.startsWith('data:image/png') || url.startsWith('data:image/jpeg') ? url : await toPng(url);
    view.doc.addMarkup(m);
  };
  function toPng(url) { return new Promise(res => { const im = new Image(); im.onload = () => { const c = document.createElement('canvas'); c.width = im.naturalWidth; c.height = im.naturalHeight; c.getContext('2d').drawImage(im, 0, 0); res(c.toDataURL('image/png')); }; im.src = url; }); }
  C.attachFile = async function (app, view, i, p) {
    const fl = await GP.pickFiles('');
    if (!fl.length) return;
    const f = fl[0];
    if (f.size > 50e6) return D().alert(tr('That file is too big to attach (50 MB at most).'));
    const m = A().create('attach', i, { rect: [p[0], p[1], p[0] + 18, p[1] + 18] });
    m.props.fileName = f.name; m.props.mime = f.type; m.props.fileData = await GP.readDataURL(f);
    m.text = f.name;
    view.doc.addMarkup(m, tr('Attach file'));
  };
  C.multiPlace = async function (app) {
    const r = await D().form(tr('Multi-place signature or initials'), [
      { key: 'which', label: tr('Place'), type: 'select', options: [['initials', tr('My initials')], ['signature', tr('My signature')], ['date', tr("Today's date")]], value: 'initials' },
      { key: 'pages', label: tr('On pages (empty = all)'), value: '' },
      { key: 'pos', label: tr('Where'), type: 'select', options: [['br', tr('Bottom right')], ['bl', tr('Bottom left')], ['bc', tr('Bottom center')], ['tr', tr('Top right')], ['tl', tr('Top left')]], value: 'br' },
    ]);
    if (!r) return;
    const doc = app.doc(), v = app.view();
    if (r.which !== 'date' && !GP.signatures.get(r.which)) { await C.setupSignature(app, r.which); if (!GP.signatures.get(r.which)) return; }
    doc.pushUndo(tr('Multi-place'));
    const img = r.which === 'date' ? null : GP.signatures.get(r.which);
    const [iw, ih] = img ? await GP.stamps.imageSize(img) : [1, 1];
    for (const i of pagesOf(app, r.pages)) {
      const b = doc.bounds(i), w = r.which === 'signature' ? 150 : r.which === 'initials' ? 60 : 80, h = img ? w * ih / iw : 16, m = 36;
      const x = r.pos.endsWith('r') ? b[2] - m - w : r.pos.endsWith('l') ? b[0] + m : (b[0] + b[2] - w) / 2;
      const y = r.pos.startsWith('b') ? b[3] - m - h : b[1] + m;
      let mk;
      if (img) { mk = A().create('image', i, { rect: [x, y, x + w, y + h] }); mk.props.img = img; mk.props.sig = r.which; }
      else { mk = A().create('date', i, { rect: [x, y, x + w, y + h] }); mk.text = GP.today(); }
      doc.markups[i].push(mk);
    }
    doc.changed('markups');
  };
  C.applyPlaceholders = async function (app) {
    const doc = app.doc();
    const ph = doc.allMarkups().filter(m => m.kind === 'placeholder');
    if (!ph.length) return D().alert(tr('There are no signature placeholders in this document.'));
    for (const w of new Set(ph.map(m => m.props.for || 'initials'))) if (!GP.signatures.get(w)) { await C.setupSignature(app, w); if (!GP.signatures.get(w)) return; }
    doc.pushUndo(tr('Apply signature placeholders'));
    for (const m of ph) {
      const w = m.props.for || 'initials', img = GP.signatures.get(w);
      const [iw, ih] = await GP.stamps.imageSize(img);
      const r = m.rect, s = Math.min((r[2] - r[0]) / iw, (r[3] - r[1]) / ih);
      const nw = iw * s, nh = ih * s;
      const mk = A().create('image', m.page, { rect: [r[0], r[1] + (r[3] - r[1] - nh) / 2, r[0] + nw, r[1] + (r[3] - r[1] - nh) / 2 + nh] });
      mk.props.img = img; mk.props.sig = w;
      doc.markups[m.page] = doc.markups[m.page].filter(x => x.id !== m.id);
      doc.markups[m.page].push(mk);
    }
    doc.changed('markups');
    D().toast(tr('Applied {n} placeholder(s)').replace('{n}', ph.length));
  };

  // ================================================================ signatures
  C.setupSignature = function (app, which) {
    const body = document.createElement('div');
    body.className = 'sig-setup no-enter';
    body.innerHTML = `<div class="seg"><button data-m="draw" class="on">${tr('Draw')}</button><button data-m="type">${tr('Type')}</button><button data-m="image">${tr('Picture or scan')}</button></div>
      <div class="pane draw"><canvas width="600" height="200"></canvas><div class="hint">${tr('Draw with the mouse, a pen or your finger.')} <button class="clr">${tr('Clear')}</button></div></div>
      <div class="pane type" hidden><input class="tn" placeholder="${tr('Your name')}" value="${GP.esc(which === 'initials' ? (GP.author().split(/\s+/).map(s => s[0]).join('')) : GP.author())}"><select class="tf"><option value="'Segoe Script','Brush Script MT','Lucida Handwriting',cursive">Script</option><option value="'Bradley Hand','Comic Sans MS',cursive">Hand</option><option value="Georgia,serif">Serif</option></select><canvas width="600" height="200"></canvas></div>
      <div class="pane image" hidden><input type="file" accept="image/*"><div class="hint">${tr('White paper becomes transparent.')}</div><img class="prev"></div>
      ${GP.signatures.get(which) ? `<div class="hint">${tr('Current')}: <img class="cur" src="${GP.signatures.get(which)}"></div>` : ''}`;
    let mode = 'draw', scanned = null;
    const pad = body.querySelector('.draw canvas'), g = pad.getContext('2d');
    g.lineWidth = 3.2; g.lineCap = 'round'; g.lineJoin = 'round'; g.strokeStyle = '#0a1f6e';
    let drawing = false, last = null;
    const pos = e => { const r = pad.getBoundingClientRect(); return [(e.clientX - r.left) * pad.width / r.width, (e.clientY - r.top) * pad.height / r.height]; };
    pad.onpointerdown = e => { drawing = true; last = pos(e); pad.setPointerCapture(e.pointerId); };
    pad.onpointermove = e => { if (!drawing) return; const p = pos(e); g.beginPath(); g.moveTo(...last); g.lineTo(...p); g.stroke(); last = p; };
    pad.onpointerup = () => { drawing = false; };
    body.querySelector('.clr').onclick = () => g.clearRect(0, 0, pad.width, pad.height);
    const tc = body.querySelector('.type canvas'), tg = tc.getContext('2d');
    const drawType = () => { tg.clearRect(0, 0, tc.width, tc.height); tg.fillStyle = '#0a1f6e'; tg.font = `64px ${body.querySelector('.tf').value}`; tg.textBaseline = 'middle'; tg.fillText(body.querySelector('.tn').value, 20, 100); };
    body.querySelector('.tn').oninput = drawType; body.querySelector('.tf').onchange = drawType;
    body.querySelector('.image input').onchange = async e => { const f = e.target.files[0]; if (!f) return; scanned = await GP.signatures.cleanScan(await GP.readDataURL(f)); body.querySelector('.prev').src = scanned; };
    body.querySelector('.seg').onclick = e => {
      const m = e.target.dataset.m; if (!m) return; mode = m;
      body.querySelectorAll('.seg button').forEach(b => b.classList.toggle('on', b.dataset.m === m));
      body.querySelectorAll('.pane').forEach(p => { p.hidden = !p.classList.contains(m); });
      if (m === 'type') drawType();
    };
    return D().modal(which === 'initials' ? tr('Set up my initials') : tr('Set up my signature'), body, [
      { label: tr('Cancel'), value: null },
      { label: tr('Save'), primary: true, value: () => {
        const url = mode === 'draw' ? GP.signatures.trim(pad) : mode === 'type' ? GP.signatures.trim(tc) : scanned;
        if (!url) { D().toast(tr('Nothing to save yet')); return undefined; }
        GP.signatures.set(which, url); D().toast(tr('Saved')); return true;
      }, keepOpen: true },
    ], { wide: true });
  };
  C.manageStamps = async function (app) {
    const body = document.createElement('div');
    body.className = 'no-enter';
    const render = () => {
      const lib = GP.stamps.library();
      body.innerHTML = `<p class="hint">${tr('Your own image stamps (company stamp, seal, logo). Pick one from the Stamp button (right-click it) or in Properties.')}</p>` +
        lib.map(l => `<div class="tree-row"><img src="${l.img}" style="height:36px;max-width:120px"><span class="grow">${GP.esc(l.name)}</span><button data-x="${GP.esc(l.name)}">×</button></div>`).join('') + `<button class="add">+ ${tr('Add picture...')}</button>`;
    };
    body.onclick = async e => {
      if (e.target.dataset.x) { GP.stamps.removeFromLibrary(e.target.dataset.x); render(); }
      if (e.target.classList.contains('add')) { const fl = await GP.pickFiles('image/*', true); for (const f of fl) GP.stamps.addToLibrary(f.name, await toPng(await GP.readDataURL(f))); render(); }
    };
    render();
    await D().modal(tr('Stamps'), body, [{ label: tr('Close'), value: true, primary: true }]);
  };

  // ================================================================ links
  C.addLink = async function (app, view, i, r) {
    const doc = view.doc;
    const res = await D().form(tr('Link'), [
      { key: 'type', label: tr('Goes to'), type: 'select', options: [['url', tr('A web address')], ['page', tr('A page of this document')]], value: 'url' },
      { key: 'url', label: tr('Web address'), value: 'https://' }, { key: 'page', label: tr('Page number'), type: 'number', value: 1, min: 1, max: doc.pageCount },
    ]);
    if (!res) return;
    const uri = res.type === 'url' ? res.url : doc.mdoc.formatLinkURI({ type: 'Fit', page: GP.clamp((res.page || 1) - 1, 0, doc.pageCount - 1) });
    doc.pushUndo(tr('Add link'), true);
    doc.page(i).createLink(r, uri);
    doc.contentChanged([i]);
  };
  C.editLink = async function (app, view, i, link) {
    const doc = view.doc;
    const r = await D().modal(tr('Link'), `<p class="msg">${GP.esc(link.getURI())}</p>`, [{ label: tr('Cancel'), value: null }, { label: tr('Delete link'), value: 'del' }, { label: tr('Change...'), value: 'chg', primary: true }]);
    if (!r) return;
    if (r === 'del') { doc.pushUndo(tr('Delete link'), true); doc.deleteLink(i, link); return; }
    const u = await D().prompt(tr('Web address or #page=N'), link.getURI());
    if (u) { doc.pushUndo(tr('Change link'), true); link.setURI(u); doc.contentChanged([i]); }
  };
  C.linkSheets = app => GP.sheetLinks.run(app);

  // ================================================================ content editing
  /** Markups that lie in an area: wholly inside it, or at least half of their box inside it. */
  C.markupsInArea = function (doc, i, r) {
    return (doc.markups[i] || []).filter(m => {
      if (m.locked) return false;
      let b = GP.annotations.bbox(m);
      b = [b[0] - 0.5, b[1] - 0.5, b[2] + 0.5, b[3] + 0.5];
      const ix = Math.max(0, Math.min(b[2], r[2]) - Math.max(b[0], r[0])), iy = Math.max(0, Math.min(b[3], r[3]) - Math.max(b[1], r[1]));
      return ix * iy >= 0.5 * (b[2] - b[0]) * (b[3] - b[1]);
    });
  };
  /** Erase content: everything in the box goes - the page's own text, pictures and lines
   *  (lines crossing the edge are cut at it), and the markups, links and form fields in it. */
  C.eraseContent = function (app, view, i, r) {
    const doc = view.doc;
    if ((r[2] - r[0]) < 1 || (r[3] - r[1]) < 1) return;
    doc.pushUndo(tr('Erase content'), true);
    const inside = b => GP.rectContains(r, [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2]);
    let marks = 0, links = 0, fields = 0;
    // markups
    const gone = new Set(C.markupsInArea(doc, i, r).map(m => m.id));
    if (gone.size) { doc.markups[i] = doc.markups[i].filter(m => !gone.has(m.id)); marks = gone.size; }
    const page = doc.page(i);
    // links
    for (const l of doc.links(i)) if (inside(l.getBounds())) { if (doc.deleteLink(i, l)) links++; }
    // form fields
    try {
      const acro = doc.mdoc.getTrailer().get('Root').get('AcroForm');
      for (const w of page.getWidgets()) {
        if (!inside(w.getBounds())) continue;
        const o = w.getObject();
        if (acro && !acro.isNull()) {
          const F = acro.get('Fields');
          const num = x => (x && !x.isNull() && x.isIndirect()) ? x.asIndirect() : -1;
          const ids = new Set([num(o), num(o.get('Parent'))].filter(n => n > 0));
          if (F && F.isArray()) for (let k = F.length - 1; k >= 0; k--) if (ids.has(num(F.get(k)))) F.delete(k);
        }
        page.deleteAnnotation(w); fields++;
      }
    } catch (e) { console.warn('erase fields', e); }
    // the page's own text, pictures and lines
    const red = page.createAnnotation('Redact');
    red.setRect(r);
    page.applyRedactions(false, 2, 1, 0);
    doc.clipOut(i, r);
    doc.changed('doc');
    const extra = [marks && tr('{n} markups').replace('{n}', marks), links && tr('{n} links').replace('{n}', links), fields && tr('{n} form fields').replace('{n}', fields)].filter(Boolean);
    app.status(tr('Erased the area') + (extra.length ? ' (' + tr('and') + ' ' + extra.join(', ') + ')' : ''));
  };
  C.capture = async function (app, view, i, r) {
    const clip = GP.snapshot.take(view.doc, i, r, true);
    if (clip) return GP.snapshot.copy(app, clip);
  };
  C.captureOld = async function (app, view, i, r) {
    const M = mp(), s = 3, copy = view.doc.renderCopy(true), page = copy.loadPage(i);
    const b = view.doc.bounds(i);
    const box = [Math.floor((r[0] - b[0]) * s), Math.floor((r[1] - b[1]) * s), Math.ceil((r[2] - b[0]) * s), Math.ceil((r[3] - b[1]) * s)];
    const pix = new M.Pixmap(M.ColorSpace.DeviceRGB, box, false); pix.clear(255);
    const dev = new M.DrawDevice(M.Matrix.identity, pix);
    page.run(dev, M.Matrix.concat(M.Matrix.translate(-b[0], -b[1]), M.Matrix.scale(s, s))); dev.close();
    const png = pix.asPNG().slice();
    const url = 'data:image/png;base64,' + btoa(Array.from(png, c => String.fromCharCode(c)).join(''));
    app.clip = { type: 'image', img: url, w: r[2] - r[0], h: r[3] - r[1] };
    try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': new Blob([png], { type: 'image/png' }) })]); app.status(tr('Captured: Ctrl+V pastes it here, or into Word or email')); }
    catch (e) { app.status(tr('Captured: Ctrl+V pastes it here')); }
  };
  C.replaceText = app => GP.findReplace.open(app);

  // ================================================================ measuring
  C.setScale = async function (app) {
    const v = app.view(), doc = v.doc, i = v.currentPage(), cur = doc.scale(i), M = GP.measure;
    let found = [];
    try { found = await GP.sheetScale.find(fakePdfjsPage(doc, i)); } catch (e) { }
    const sug = found.filter(f => f.ratio).slice(0, 4);
    const presetVal = cur.ok ? (M.PRESETS.find(p => Math.abs(M.scaleFromPreset(p[1]) - cur.f) < 1e-12) || [null])[0] : null;
    const r = await D().form(tr('Set scale'), [
      { type: 'html', html: `<div class="hint">${GP.esc(M.describe(cur))}</div>` + (sug.length ? `<div class="hint">${tr('Written on this sheet')}: ${sug.map(s => `<b>${GP.esc(s.label)}</b> (${s.where === 'title block' ? tr('title block') : tr('drawing')})`).join(', ')}</div>` : '') },
      { key: 'preset', label: tr('Scale'), type: 'select', options: [['custom', tr('Custom...')]].concat((sug.length ? sug.map(s => ['ratio:' + s.ratio + ':' + s.unit + ':' + s.label, s.label + ' ← ' + tr('from this sheet')]) : [])).concat(M.PRESETS.map(p => [p[0], p[0]])), value: sug.length ? 'ratio:' + sug[0].ratio + ':' + sug[0].unit + ':' + sug[0].label : (presetVal || '1/4" = 1\'-0"') },
      { key: 'paper', label: tr('Custom: paper length'), type: 'number', value: 1, step: 'any' }, { key: 'paperUnit', label: tr('Paper unit'), type: 'select', options: [['in', 'in'], ['mm', 'mm'], ['cm', 'cm']], value: 'in' },
      { key: 'real', label: tr('Custom: real length'), type: 'number', value: 10, step: 'any' }, { key: 'realUnit', label: tr('Real unit'), type: 'select', options: Object.keys(M.UNITS).filter(u => u !== 'ft-in').map(u => [u, u]), value: 'ft' },
      { key: 'unit', label: tr('Show measurements in'), type: 'select', options: Object.entries(M.UNIT_LABELS), value: cur.ok ? cur.unit : M.DEFAULT_UNIT },
      { key: 'apply', label: tr('Apply to'), type: 'select', options: [['this', tr('This page')], ['all', tr('All pages')], ['range', tr('These pages:')]], value: 'this' }, { key: 'range', label: tr('Pages'), value: '' },
      { type: 'html', html: `<div class="hint">${tr('A sheet printed at another size still says its original scale: check one known dimension, or use Calibrate.')}</div>` },
    ].concat(C.precisionFields()));
    if (!r) return;
    C.applyPrecision(app, r);
    let f, label, unit = r.unit;
    if (r.preset === 'custom') {
      const paperM = r.paper * M.UNITS[r.paperUnit], realM = r.real * M.UNITS[r.realUnit];
      if (!(paperM > 0 && realM > 0)) return;
      f = M.PT_M * realM / paperM; label = `${r.paper} ${r.paperUnit} = ${r.real} ${r.realUnit}`;
    } else if (r.preset.startsWith('ratio:')) {
      const [, ratio, u, ...lab] = r.preset.split(':'); f = M.scaleFromPreset(parseFloat(ratio)); label = lab.join(':');
    } else { const p = M.PRESETS.find(x => x[0] === r.preset); f = M.scaleFromPreset(p[1]); label = p[0]; }
    const pages = r.apply === 'this' ? [i] : r.apply === 'all' ? [...Array(doc.pageCount).keys()] : pagesOf(app, r.range);
    doc.setScale(pages, f, unit, label);
    app.updateStatus();
    D().toast(M.describe(doc.scale(i)));
  };
  /** sheet_scale.find works on a pdf.js-like page; give it the PDF engine's text instead. */
  function fakePdfjsPage(doc, i) {
    const js = JSON.parse(doc.stext(i).asJSON()), b = doc.bounds(i);
    const items = [];
    for (const bl of js.blocks || []) for (const l of bl.lines || []) items.push({ str: l.text, transform: [1, 0, 0, 1, l.bbox.x, b[3] - (l.bbox.y + l.bbox.h)], width: l.bbox.w });
    return {
      getTextContent: async () => ({ items }),
      getViewport: () => ({ width: b[2] - b[0], height: b[3] - b[1], convertToViewportPoint: (x, y) => [x - b[0], b[3] - y] }),
    };
  }
  C.readSheetScales = async function (app) {
    const doc = app.doc(), M = GP.measure;
    const found = [];
    await D().busy(tr('Reading title blocks...'), async () => {
      for (let i = 0; i < doc.pageCount; i++) found.push(await GP.sheetScale.sheetScale(fakePdfjsPage(doc, i)));
    });
    const rows = found.map((f, i) => `<tr><td>${i + 1}</td><td>${f ? GP.esc(f.label) : '—'}</td><td>${f ? (f.ratio ? tr(f.where) : tr('not to scale')) : tr('none found')}</td></tr>`).join('');
    const n = found.filter(f => f && f.ratio).length;
    const ok = await D().modal(tr('Read scales from title blocks'), `<p>${tr('{n} of {m} sheets say their scale.').replace('{n}', n).replace('{m}', doc.pageCount)}</p><div class="mk-table" style="max-height:300px"><table><tr><th>${tr('Page')}</th><th>${tr('Scale')}</th><th>${tr('Where')}</th></tr>${rows}</table></div><p class="hint">${tr('A sheet plotted at reduced size still says its original scale: check one dimension.')}</p>`, [{ label: tr('Cancel'), value: false }, { label: tr('Apply'), value: true, primary: true }]);
    if (!ok || !n) return;
    doc.pushUndo(tr('Set scale'), true);
    found.forEach((f, i) => { if (f && f.ratio) doc.page(i).getObject().put('GPScale', doc.mdoc.newString(M.encodeScale(M.scaleFromPreset(f.ratio), f.unit, f.label))); });
    doc.changed('scale');
    app.updateStatus();
  };
  /** Precision of measurements: feet and inches to the nearest 1/N", decimals for other units. */
  C.precisionFields = function () {
    const M = GP.measure;
    return [
      { key: 'measure_fraction', label: tr('Precision, feet and inches'), type: 'select', options: M.FRACTIONS.map(f => [f, f === 1 ? tr('Whole inches') + ' (1")' : `1/${f}"`]), value: M.FRACTION },
      { key: 'measure_decimals', label: tr('Precision, other units'), type: 'select', options: [[-1, tr('Automatic')]].concat(M.DECIMAL_CHOICES.map(d => [d, d ? (0).toFixed(d).replace(/0$/, '1') + '  (' + tr('{n} decimals').replace('{n}', d) + ')' : '1  (' + tr('whole numbers') + ')'])), value: M.DECIMALS == null ? -1 : M.DECIMALS },
    ];
  };
  C.applyPrecision = function (app, r) {
    if (!r || r.measure_fraction == null) return;
    GP.settings.set('measure_fraction', +r.measure_fraction); GP.settings.set('measure_decimals', +r.measure_decimals);
    GP.measure.configure();
    app.redrawAll(); app.updateStatus();
    if (app.markupsList && app.bottom && !app.bottom.hidden) app.markupsList.refresh();
    app.refreshSide && app.refreshSide();
  };
  C.precision = async function (app) {
    const M = GP.measure, v = app.view(), s = v ? v.doc.scale(v.currentPage()) : null;
    const sample = () => `${M.fmtLength(3.7493, 'ft-in')}  ·  ${M.fmtLength(3.7493, 'm')}  ·  ${M.fmtLength(3.7493, 'mm')}`;
    const r = await D().form(tr('Measurement precision'), C.precisionFields().concat([
      { type: 'html', html: `<div class="hint">${tr('Applies to every measurement, on every page, and to Calibrate. The measurements keep their exact values: only how they are shown is rounded.')}</div><div class="hint prec-sample">${tr('Example')}: ${sample()}</div>` },
    ]), { onOpen: body => body.addEventListener('change', () => {
      const f = M.FRACTION, d = M.DECIMALS, q = k => body.querySelector(`[data-key="${k}"]`);
      M.FRACTION = +q('measure_fraction').value; M.DECIMALS = +q('measure_decimals').value < 0 ? null : +q('measure_decimals').value;
      body.querySelector('.prec-sample').textContent = tr('Example') + ': ' + sample();
      M.FRACTION = f; M.DECIMALS = d;
    }) });
    C.applyPrecision(app, r);
    if (r) D().toast(tr('Precision set'));
  };
  C.calibrate = async function (app, view, i, a, b) {
    const M = GP.measure, doc = view.doc, len = GP.dist(a, b);
    const r = await D().form(tr('Calibrate'), [
      { type: 'html', html: `<div class="hint">${tr('The line you drew is {len} on paper. How long is it really?').replace('{len}', M.fmtLength(len * M.PT_M, 'in'))}</div>` },
      { key: 'ft', label: tr('Feet'), type: 'number', value: 10, step: 'any' }, { key: 'in', label: tr('Inches'), type: 'text', value: '0', hint: tr('Fractions are fine: 6 1/2 or 6-1/2 or 6.5') },
      { key: 'metric', label: tr('...or metric value'), type: 'number', value: '', step: 'any' }, { key: 'munit', label: tr('Metric unit'), type: 'select', options: [['m', 'm'], ['cm', 'cm'], ['mm', 'mm']], value: 'm' },
      { key: 'unit', label: tr('Show measurements in'), type: 'select', options: Object.entries(M.UNIT_LABELS), value: M.DEFAULT_UNIT },
      { key: 'apply', label: tr('Apply to'), type: 'select', options: [['this', tr('This page')], ['all', tr('All pages')]], value: 'this' },
    ].concat(C.precisionFields()));
    if (!r) return;
    const inches = M.parseInches(r.in);
    if (!r.metric && !isFinite(inches)) { D().alert(tr('Inches: type a number such as 6, 6.5 or 6 1/2')); return; }
    C.applyPrecision(app, r);
    const meters = r.metric ? r.metric * M.UNITS[r.munit] : (r.ft || 0) * 0.3048 + (inches || 0) * 0.0254;
    if (!(meters > 0) || !(len > 0)) return;
    const f = meters / len;
    const label = tr('Calibrated') + ': ' + (r.metric ? `${r.metric} ${r.munit}` : M.fmtLength(meters, 'ft-in'));
    doc.setScale(r.apply === 'all' ? [...Array(doc.pageCount).keys()] : [i], f, r.unit, label);
    app.updateStatus();
    D().toast(tr('Scale set'));
  };
  C.measureSummary = async function (app) {
    const doc = app.doc(), M = GP.measure;
    const groups = new Map();
    const rows = [];
    for (const m of doc.allMarkups()) {
      if (!A().isMeasure(m.kind)) continue;
      const [val, unit] = M.rawValues(m.kind, m.pts, doc.scaleFor(m), m.props);
      const key = (A().LABELS[m.kind] || m.kind) + (m.kind === 'm_count' ? ': ' + (m.props.group || '') : '') + '|' + unit;
      const g = groups.get(key) || { label: key.split('|')[0], unit, total: 0, n: 0 };
      g.total += val; g.n++; groups.set(key, g);
      rows.push([m.page + 1, A().LABELS[m.kind], m.kind === 'm_count' ? m.props.group : '', M.measureText(m.kind, m.pts, doc.scaleFor(m), m.props.group, m.props).replace(/\n/g, '; '), +val.toFixed(4), unit, m.text || '']);
    }
    if (!rows.length) return D().alert(tr('There are no measurements in this document yet.'));
    const tot = [...groups.values()];
    // every leg of every polylength, perimeter, area and volume, for the estimate
    const segRows = [];
    for (const m of doc.allMarkups()) {
      if (!['m_poly', 'm_area', 'm_perimeter', 'm_volume'].includes(m.kind)) continue;
      const sc = doc.scaleFor(m), base = sc.unit === 'ft-in' ? 'ft' : sc.unit, U = M.UNITS[base];
      for (const sg of M.segments(m.kind, m.pts, sc, m.props)) segRows.push([m.page + 1, A().LABELS[m.kind], m.props.group || '', sg.i, sg.text, +(sg.m / U).toFixed(4), base]);
    }
    const html = `<h3>${tr('Totals')}</h3><div class="mk-table"><table><tr><th>${tr('Type')}</th><th>${tr('Items')}</th><th>${tr('Total')}</th></tr>${tot.map(g => `<tr><td>${GP.esc(g.label)}</td><td>${g.n}</td><td>${g.unit === 'count' ? g.n : g.total.toLocaleString('en-US', { maximumFractionDigits: 2 }) + ' ' + GP.esc(g.unit)}</td></tr>`).join('')}</table></div>
      ${segRows.length ? `<p class="hint">${tr('{n} segment lengths are included in the Excel file (one row per leg).').replace('{n}', segRows.length)}</p>` : ''}
      <h3>${tr('All measurements')}</h3><div class="mk-table" style="max-height:260px"><table><tr><th>${tr('Page')}</th><th>${tr('Type')}</th><th>${tr('Group')}</th><th>${tr('Value')}</th></tr>${rows.map(r => `<tr><td>${r[0]}</td><td>${GP.esc(r[1])}</td><td>${GP.esc(r[2] || '')}</td><td>${GP.esc(r[3])}</td></tr>`).join('')}</table></div>`;
    const head = [tr('Page'), tr('Type'), tr('Group'), tr('Measurement'), tr('Value'), tr('Unit'), tr('Comment')];
    const r = await D().modal(tr('Measurement summary'), html, [{ label: tr('Export CSV'), value: 'csv' }, { label: tr('Export Excel'), value: 'xlsx' }, { label: tr('Close'), value: null, primary: true }], { wide: true });
    const name = GP.basename(doc.name) + '-measurements';
    if (r === 'csv') GP.download('﻿' + [head].concat(rows).map(x => x.map(c => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\r\n'), name + '.csv', 'text/csv');
    if (r === 'xlsx') GP.download(GP.exporter.xlsxFromRows([{ name: tr('Measurements'), rows: [head].concat(rows) }, { name: tr('Totals'), rows: [[tr('Type'), tr('Items'), tr('Total'), tr('Unit')]].concat(tot.map(g => [g.label, g.n, g.unit === 'count' ? g.n : +g.total.toFixed(4), g.unit])) }]
      .concat(segRows.length ? [{ name: tr('Segments'), rows: [[tr('Page'), tr('Type'), tr('Group'), tr('Leg'), tr('Length'), tr('Value'), tr('Unit')]].concat(segRows) }] : [])), name + '.xlsx');
  };

  // ================================================================ document tools
  const rangeFields = (extra = []) => extra.concat([{ key: 'pages', label: tr('Pages (empty = all)'), value: '' }]);
  C.watermark = async function (app) {
    const r = await D().form(tr('Watermark'), rangeFields([
      { key: 'text', label: tr('Text'), value: tr('DRAFT') }, { key: 'size', label: tr('Font size'), type: 'number', value: 72 },
      { key: 'angle', label: tr('Angle (degrees)'), type: 'number', value: 45 }, { key: 'color', label: tr('Color'), type: 'color', value: '#c00000' },
      { key: 'opacity', label: tr('Opacity'), type: 'range', min: 0.1, max: 1, step: 0.05, value: 0.3 }, { key: 'behind', label: tr('Behind the page content'), type: 'checkbox', value: false },
    ]));
    if (!r || !r.text) return;
    GP.background.watermark(app.doc(), pagesOf(app, r.pages), r);
  };
  C.headerFooter = async function (app) {
    const r = await D().form(tr('Header & footer, page numbers, Bates'), rangeFields([
      { type: 'html', html: `<div class="hint">${tr('Codes')}: &lt;&lt;page&gt;&gt; &lt;&lt;pages&gt;&gt; &lt;&lt;date&gt;&gt; &lt;&lt;file&gt;&gt; &lt;&lt;bates&gt;&gt;</div>` },
      { key: 'tl', label: tr('Header left'), value: '' }, { key: 'tc', label: tr('Header center'), value: '' }, { key: 'tr', label: tr('Header right'), value: '' },
      { key: 'bl', label: tr('Footer left'), value: '' }, { key: 'bc', label: tr('Footer center'), value: tr('Page') + ' <<page>> ' + tr('of') + ' <<pages>>' }, { key: 'br', label: tr('Footer right'), value: '' },
      { key: 'size', label: tr('Font size'), type: 'number', value: 10 }, { key: 'margin', label: tr('Margin (pt)'), type: 'number', value: 24 }, { key: 'color', label: tr('Color'), type: 'color', value: '#000000' },
      { key: 'batesPrefix', label: tr('Bates prefix'), value: '' }, { key: 'batesStart', label: tr('Bates start'), type: 'number', value: 1 }, { key: 'batesDigits', label: tr('Bates digits'), type: 'number', value: 6 }, { key: 'batesSuffix', label: tr('Bates suffix'), value: '' },
    ]), { wide: true });
    if (!r) return;
    GP.background.headerFooter(app.doc(), pagesOf(app, r.pages), r);
  };
  C.background = async function (app) {
    const r = await D().form(tr('Background'), rangeFields([{ key: 'color', label: tr('Color'), type: 'color', value: '#fffbe6' }]));
    if (!r) return;
    GP.background.background(app.doc(), pagesOf(app, r.pages), r.color);
  };
  C.removeTagged = async function (app, what) {
    const doc = app.doc(), all = [...Array(doc.pageCount).keys()];
    const n = what === 'wm' ? GP.background.removeWatermarks(doc, all) : what === 'bg' ? GP.background.removeBackground(doc, all) : GP.background.removeHeaderFooter(doc, all);
    D().toast(n ? tr('Removed {n}').replace('{n}', n) : tr('Nothing added by Guava PDF was found to remove.'));
  };
  C.compress = async function (app) {
    const doc = app.doc();
    const r = await D().form(tr('Compress (save a smaller copy)'), [{ key: 'clean', label: tr('Clean up and compress everything (recommended)'), type: 'checkbox', value: true }, { key: 'meta', label: tr('Also remove metadata'), type: 'checkbox', value: false }]);
    if (!r) return;
    await D().busy(tr('Compressing...'), async () => {
      const before = doc.toBytes();
      const opts = doc.saveOptions(null, ['garbage=deduplicate', 'compress', 'compress-images', 'compress-fonts', 'clean', 'sanitize']);
      let after = doc.toBytes({ options: opts });
      if (r.meta) { const d = openMuPw(after, doc.password); d.getTrailer().delete('Info'); d.getTrailer().get('Root').delete('Metadata'); after = d.saveToBuffer(opts).asUint8Array().slice(); }
      const name = GP.basename(doc.name) + ' (compressed).pdf';
      await D().alert(tr('{a} → {b}').replace('{a}', fmtSize(before.length)).replace('{b}', fmtSize(after.length)), tr('Compress'));
      GP.download(after, name, 'application/pdf');
    });
  };
  function openMuPw(bytes, pw) { const d = mp().Document.openDocument(bytes, 'application/pdf'); if (d.needsPassword()) d.authenticatePassword(pw || ''); return d.asPDF(); }
  const fmtSize = n => n > 1e6 ? (n / 1e6).toFixed(2) + ' MB' : (n / 1e3).toFixed(0) + ' KB';
  C.docProperties = async function (app) {
    const doc = app.doc(), md = doc.mdoc, g = k => md.getMetaData('info:' + k) || '';
    const r = await D().form(tr('Document properties'), [
      { key: 'Title', label: tr('Title'), value: g('Title') }, { key: 'Author', label: tr('Author'), value: g('Author') },
      { key: 'Subject', label: tr('Subject'), value: g('Subject') }, { key: 'Keywords', label: tr('Keywords'), value: g('Keywords') },
      { type: 'html', html: `<div class="hint">${tr('Pages')}: ${doc.pageCount} · PDF ${(md.getMetaData('format') || '').replace('PDF ', '')} · ${tr('Producer')}: ${GP.esc(g('Producer'))} · ${tr('Encryption')}: ${GP.esc(md.getMetaData('encryption') || tr('none'))}</div>` },
    ]);
    if (!r) return;
    doc.pushUndo(tr('Document properties'), true);
    for (const k of ['Title', 'Author', 'Subject', 'Keywords']) md.setMetaData('info:' + k, r[k]);
    doc.dirty = true; app.updateTabNames();
  };
  C.flatten = async function (app) {
    const doc = app.doc();
    const r = await D().form(tr('Flatten'), [{ type: 'html', html: `<p class="hint">${tr('Flattening makes markups part of the page: they look the same but can no longer be edited or moved.')}</p>` }, { key: 'forms', label: tr('Also flatten form fields'), type: 'checkbox', value: false }, { key: 'keep', label: tr('Keep them so Unflatten can give them back'), type: 'checkbox', value: true }]);
    if (!r) return;
    await D().busy(tr('Flattening...'), async () => { GP.flat.flatten(doc, { forms: !!r.forms, keep: r.keep !== false }); });
  };
  C.deleteComments = async function (app) {
    const doc = app.doc(), all = doc.allMarkups();
    const kinds = [...new Set(all.map(m => m.kind))], authors = [...new Set(all.map(m => m.author || ''))];
    const r = await D().form(tr('Delete comments'), [
      { key: 'kind', label: tr('Type'), type: 'select', options: [['', tr('All types')]].concat(kinds.map(k => [k, A().LABELS[k] || k])), value: '' },
      { key: 'author', label: tr('Author'), type: 'select', options: [['*', tr('Anyone')]].concat(authors.map(a => [a, a || '—'])), value: '*' },
      { key: 'pages', label: tr('Pages (empty = all)'), value: '' },
    ]);
    if (!r) return;
    const pages = new Set(pagesOf(app, r.pages));
    const ids = all.filter(m => pages.has(m.page) && (!r.kind || m.kind === r.kind) && (r.author === '*' || (m.author || '') === r.author)).map(m => m.id);
    if (!ids.length) return D().toast(tr('Nothing to delete'));
    if (!(await D().confirm(tr('Delete {n} markup(s)?').replace('{n}', ids.length)))) return;
    doc.removeMarkups(ids, tr('Delete comments'));
  };
  C.commentSummary = function (app) {
    const doc = app.doc(), M = GP.measure;
    const rows = doc.allMarkups().map(m => `<tr><td>${m.page + 1}</td><td>${GP.esc(A().LABELS[m.kind] || m.kind)}</td><td>${GP.esc(m.text || m.props.selected_text || m.props.label || '')}${A().isMeasure(m.kind) ? '<br><i>' + GP.esc(M.measureText(m.kind, m.pts, doc.scaleFor(m), m.props.group, m.props)) + '</i>' : ''}</td><td>${GP.esc(m.author || '')}</td><td>${GP.esc((m.modified || '').slice(0, 10))}</td><td>${GP.esc(m.status || '')}</td></tr>`).join('');
    const html = `<!doctype html><html><head><meta charset="utf-8"><title>${GP.esc(tr('Comment summary'))} - ${GP.esc(doc.name)}</title><style>body{font:13px Segoe UI,Arial,sans-serif;margin:24px}table{border-collapse:collapse;width:100%}td,th{border:1px solid #bbb;padding:5px 7px;text-align:left;vertical-align:top}th{background:#eee}</style></head><body><h2>${GP.esc(tr('Comment summary'))}: ${GP.esc(doc.name)}</h2><p>${GP.today()} · ${doc.allMarkups().length} ${tr('markups')}</p><table><tr><th>${tr('Page')}</th><th>${tr('Type')}</th><th>${tr('Comment')}</th><th>${tr('Author')}</th><th>${tr('Date')}</th><th>${tr('Status')}</th></tr>${rows}</table></body></html>`;
    GP.download(html, GP.basename(doc.name) + ' - comment summary.html', 'text/html');
  };

  // ================================================================ redaction & security
  C.searchRedact = async function (app) {
    const r = await D().form(tr('Search & redact'), [
      { key: 'terms', label: tr('Words or phrases to redact (one per line)'), type: 'textarea', value: '' },
      { key: 'email', label: tr('Email addresses'), type: 'checkbox', value: false }, { key: 'phone', label: tr('Phone numbers'), type: 'checkbox', value: false },
      { key: 'ssn', label: tr('Social security numbers (US)'), type: 'checkbox', value: false }, { key: 'cc', label: tr('Card numbers'), type: 'checkbox', value: false },
      { key: 'regex', label: tr('Regular expression (advanced)'), value: '' },
    ]);
    if (!r) return;
    const doc = app.doc();
    const pats = [];
    if (r.email) pats.push(/[\w.+-]+@[\w-]+\.[\w.-]+/g);
    if (r.phone) pats.push(/(?:\+?1[\s.-]?)?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}\b/g);
    if (r.ssn) pats.push(/\b\d{3}-\d{2}-\d{4}\b/g);
    if (r.cc) pats.push(/\b(?:\d[ -]?){13,16}\b/g);
    if (r.regex) try { pats.push(new RegExp(r.regex, 'g')); } catch (e) { return D().alert(tr('That regular expression is not valid.')); }
    const terms = (r.terms || '').split('\n').map(s => s.trim()).filter(Boolean);
    doc.pushUndo(tr('Search & redact'));
    let n = 0;
    for (let i = 0; i < doc.pageCount; i++) {
      const page = doc.page(i), text = doc.pageText(i), words = new Set(terms);
      for (const p of pats) for (const m of text.matchAll(p)) words.add(m[0].trim());
      for (const w of words) {
        let hits = [];
        try { hits = page.search(w); } catch (e) { }
        for (const q of hits) for (const Q of q) { doc.markups[i].push(A().create('redact', i, { rect: GP.bboxOf([[Q[0], Q[1]], [Q[2], Q[3]], [Q[4], Q[5]], [Q[6], Q[7]]]), text: w })); n++; }
      }
    }
    doc.changed('markups');
    D().alert(n ? tr('Marked {n} places for redaction. Check them (Markups list, F7), then Protect > Apply redactions.').replace('{n}', n) : tr('No matches found.'));
  };
  C.applyRedactions = async function (app, selectedOnly) {
    const doc = app.doc(), v = app.view();
    let marks = doc.allMarkups().filter(m => m.kind === 'redact');
    if (selectedOnly) marks = marks.filter(m => v.selection.has(m.id));
    if (!marks.length) return D().alert(tr('There are no redaction marks. Use the Redact tool (Shift+R) or Search & redact first.'));
    const r = await D().form(tr('Apply redactions'), [
      { type: 'html', html: `<p class="msg">${tr('{n} marked area(s) will be removed for good: the text, pictures and lines under them are deleted from the file, not just covered.').replace('{n}', marks.length)}</p>` },
      { key: 'black', label: tr('Fill the areas with black boxes'), type: 'checkbox', value: true },
      { key: 'scrub', label: tr('Also remove metadata, attachments, hidden data and scripts'), type: 'checkbox', value: true },
    ], { ok: tr('Apply redactions') });
    if (!r) return;
    C.applyRedactionsTo(doc, marks, Object.assign({ selectedOnly }, r));
    D().alert(tr('Redactions applied. Check the result before sharing, then save.'));
  };
  /** Remove whatever is under the redaction marks, for good. Used by the command and by batch. */
  C.applyRedactionsTo = function (doc, marks, o = {}) {
    marks = marks || doc.allMarkups().filter(m => m.kind === 'redact');
    if (!marks.length) return 0;
    const black = o.black !== false, keepOthers = !!o.selectedOnly;
    doc.pushUndo(tr('Apply redactions'), true);
    const byPage = new Map();
    marks.forEach(m => { (byPage.get(m.page) || byPage.set(m.page, []).get(m.page)).push(m); });
    for (const [i, list] of byPage) {
      const page = doc.page(i);
      for (const m of list) { const a = page.createAnnotation('Redact'); a.setRect(m.rect); }
      page.applyRedactions(black, 2, 2, 0);
      // markups whose text or area held redacted content go too
      const areas = list.map(m => m.rect);
      doc.markups[i] = doc.markups[i].filter(m => m.kind !== 'redact' || (keepOthers && !list.includes(m)));
      doc.markups[i] = doc.markups[i].filter(m => m.kind === 'redact' || !areas.some(a => GP.rectsIntersect(a, A().bbox(m))) || !list.some(x => x.text && (m.text || '').includes(x.text)));
    }
    if (o.scrub !== false) scrub(doc, { meta: true, files: true, js: true });
    doc.changed('doc');
    return marks.length;
  };
  C.scrub = scrub;
  function scrub(doc, o) {
    const md = doc.mdoc, root = md.getTrailer().get('Root');
    if (o.meta) { for (const k of ['Title', 'Author', 'Subject', 'Keywords', 'Creator', 'Producer']) try { md.setMetaData('info:' + k, ''); } catch (e) { } root.delete('Metadata'); }
    if (o.files) { try { for (const n of Object.keys(md.getEmbeddedFiles() || {})) md.deleteEmbeddedFile(n); } catch (e) { } }
    if (o.js) {
      const names = root.get('Names'); if (names && !names.isNull()) names.delete('JavaScript');
      root.delete('OpenAction'); root.delete('AA');
      for (let i = 0; i < doc.pageCount; i++) doc.page(i).getObject().delete('AA');
    }
  }
  C.sanitize = async function (app) {
    const r = await D().form(tr('Sanitize document'), [
      { key: 'meta', label: tr('Metadata (title, author, XMP)'), type: 'checkbox', value: true }, { key: 'files', label: tr('Attached files'), type: 'checkbox', value: true },
      { key: 'js', label: tr('Scripts and automatic actions'), type: 'checkbox', value: true }, { key: 'markups', label: tr('Comments and markups'), type: 'checkbox', value: false },
      { key: 'links', label: tr('Links'), type: 'checkbox', value: false },
    ]);
    if (!r) return;
    const doc = app.doc();
    doc.pushUndo(tr('Sanitize document'), true);
    scrub(doc, r);
    if (r.markups) doc.markups = doc.markups.map(() => []);
    if (r.links) for (let i = 0; i < doc.pageCount; i++) for (const l of doc.links(i)) doc.deleteLink(i, l);
    doc.changed('doc');
    D().toast(tr('Sanitized. Save to keep the result.'));
  };
  C.security = async function (app) {
    const doc = app.doc(), s = doc.security || {};
    const r = await D().form(tr('Security properties (passwords & permissions)'), [
      { key: 'user', label: tr('Password to open (empty = anyone can open it)'), type: 'password', value: s.user || '' },
      { key: 'owner', label: tr('Permissions password'), type: 'password', value: s.owner || '' },
      { key: 'method', label: tr('Encryption'), type: 'select', options: [['aes-256', 'AES 256-bit'], ['aes-128', 'AES 128-bit'], ['rc4-128', 'RC4 128-bit (old readers)']], value: s.method || 'aes-256' },
      { key: 'print', label: tr('Allow printing'), type: 'checkbox', value: s.allow ? s.allow.print : true }, { key: 'copy', label: tr('Allow copying text and pictures'), type: 'checkbox', value: s.allow ? s.allow.copy : true },
      { key: 'modify', label: tr('Allow changing the document'), type: 'checkbox', value: s.allow ? s.allow.modify : false }, { key: 'annot', label: tr('Allow comments and filling in forms'), type: 'checkbox', value: s.allow ? s.allow.annot : true },
      { key: 'assemble', label: tr('Allow inserting, deleting and rotating pages'), type: 'checkbox', value: s.allow ? s.allow.assemble : false },
    ]);
    if (!r) return;
    if (!r.user && !r.owner) return D().alert(tr('Type at least one password.'));
    let P = -3904;      // the bits that must be set (0xFFFFF0C0)
    if (r.print) P |= 4 | 2048; if (r.modify) P |= 8; if (r.copy) P |= 16 | 512; if (r.annot) P |= 32 | 256; if (r.assemble) P |= 1024;
    doc.security = { user: r.user, owner: r.owner || r.user, method: r.method, perms: P, allow: { print: r.print, copy: r.copy, modify: r.modify, annot: r.annot, assemble: r.assemble } };
    doc.dirty = true; app.updateTabNames();
    D().toast(tr('Security is applied when you save'));
  };
  C.removeSecurity = async function (app) {
    const doc = app.doc();
    doc.security = { remove: true };
    doc.dirty = true; app.updateTabNames();
    D().toast(tr('The saved file will have no password or restrictions'));
  };
  C.digitalSign = function (app) {
    return D().alert(tr('Digital signatures with a certificate (PAdES) are not available yet. Use Sign (G) for a visible signature.'), tr('Digitally sign with certificate'));
  };

  // ================================================================ forms
  C.resetForm = async function (app) {
    const doc = app.doc();
    if (!(await D().confirm(tr('Clear every form field?')))) return;
    doc.pushUndo(tr('Reset form'), true);
    for (let i = 0; i < doc.pageCount; i++) for (const w of doc.page(i).getWidgets()) {
      try { const t = w.getFieldType(); if (t === 'text') w.setTextValue(''); else if ((t === 'checkbox' || t === 'radiobutton') && w.getValue() !== 'Off') w.toggle(); w.update(); } catch (e) { }
    }
    doc.changed('content');
  };
  C.exportForm = function (app) {
    const doc = app.doc(), out = {};
    for (let i = 0; i < doc.pageCount; i++) for (const w of doc.page(i).getWidgets()) { try { out[w.getName()] = w.getValue(); } catch (e) { } }
    GP.download(JSON.stringify(out, null, 2), GP.basename(doc.name) + '-form.json', 'application/json');
  };

  // ================================================================ arrange & CAD
  C.arrange = function (app, where) {
    const v = app.view(), doc = v.doc, sel = new Set(v.selection);
    if (!sel.size) return;
    doc.pushUndo(where === 'front' ? tr('Bring to front') : tr('Send to back'));
    doc.markups = doc.markups.map(l => { const a = l.filter(m => sel.has(m.id)), b = l.filter(m => !sel.has(m.id)); return where === 'front' ? b.concat(a) : a.concat(b); });
    doc.changed('markups');
  };
  C.align = function (app, how) {
    const v = app.view(), sel = v.selected().filter(m => !m.locked);
    if (sel.length < 2) return app.status(tr('Select two or more markups'));
    v.doc.pushUndo(tr('Align'));
    const boxes = sel.map(m => A().bbox(m)), all = boxes.reduce((a, b) => GP.rectUnion(a, b));
    if (how.startsWith('dist')) {
      const h = how === 'dist_h', idx = sel.map((m, k) => k).sort((a, b) => boxes[a][h ? 0 : 1] - boxes[b][h ? 0 : 1]);
      const span = h ? all[2] - all[0] : all[3] - all[1], sizes = boxes.reduce((s, b) => s + (h ? b[2] - b[0] : b[3] - b[1]), 0);
      const gap = (span - sizes) / (sel.length - 1);
      let pos = h ? all[0] : all[1];
      idx.forEach(k => { const b = boxes[k]; const d = pos - (h ? b[0] : b[1]); A().move(sel[k], h ? d : 0, h ? 0 : d); pos += (h ? b[2] - b[0] : b[3] - b[1]) + gap; });
    } else sel.forEach((m, k) => {
      const b = boxes[k];
      const dx = how === 'left' ? all[0] - b[0] : how === 'right' ? all[2] - b[2] : how === 'center' ? (all[0] + all[2]) / 2 - (b[0] + b[2]) / 2 : 0;
      const dy = how === 'top' ? all[1] - b[1] : how === 'bottom' ? all[3] - b[3] : how === 'middle' ? (all[1] + all[3]) / 2 - (b[1] + b[3]) / 2 : 0;
      A().move(m, dx, dy);
    });
    v.doc.updateMarkups(sel);
  };
  C.lock = function (app, on) {
    const v = app.view(), doc = v.doc;
    const list = on ? v.selected() : doc.allMarkups();
    if (!list.length) return;
    doc.pushUndo(on ? tr('Lock') : tr('Unlock'));
    list.forEach(m => { m.locked = on; });
    doc.updateMarkups(list);
  };
  /** Split pen / highlighter markups drawn as one (several strokes) into one markup per stroke. */
  C.splitInk = function (app) {
    const v = app.view(), doc = v.doc, sel = v.selected().filter(m => m.kind === 'ink' && !m.locked && m.strokes && m.strokes.length > 1);
    if (!sel.length) return app.status(tr('Select a pen or highlighter markup with more than one stroke'));
    if (doc._looking && doc._looking()) return;
    doc.pushUndo(tr('Split strokes'));
    const ids = [];
    for (const m of sel) {
      const list = doc.markups[m.page], at = list.indexOf(m), rest = m.strokes.slice(1);
      m.strokes = [m.strokes[0]]; m.modified = new Date().toISOString(); ids.push(m.id);
      const parts = rest.map(st => { const n = A().clone(m); n.id = GP.uid(); n.strokes = [st]; delete n.replies; ids.push(n.id); return n; });
      list.splice(at + 1, 0, ...parts);
      doc.changed('markups', m.page);
    }
    v.select(ids);
    app.status(tr('{n} separate strokes').replace('{n}', ids.length));
  };
  C.group = function (app, on) {
    const v = app.view(), sel = v.selected();
    if (!sel.length) return;
    v.doc.pushUndo(on ? tr('Group') : tr('Ungroup'));
    const gid = GP.uid();
    sel.forEach(m => { if (on) m.groupId = gid; else delete m.groupId; });
    v.doc.updateMarkups(sel);
  };
  C.cad = async function (app, op) {
    const v = app.view(), doc = v.doc, sel = v.selected().filter(m => !m.locked);
    if (!sel.length) return app.status(tr('Select the markups first'));
    const sc = doc.scale(sel[0].page), M = GP.measure, base = sc.unit === 'ft-in' ? 'ft' : sc.unit;
    const toPts = val => val * M.UNITS[base] / sc.f;
    const bb = sel.map(m => A().bbox(m)).reduce((a, b) => GP.rectUnion(a, b)), cx = (bb[0] + bb[2]) / 2, cy = (bb[1] + bb[3]) / 2;
    const xform = (m, fn) => {
      if (m.rect && !m.pts && !m.strokes && !m.quads) { const c = fn([(m.rect[0] + m.rect[2]) / 2, (m.rect[1] + m.rect[3]) / 2]); const w = m.rect[2] - m.rect[0], h = m.rect[3] - m.rect[1]; m.rect = [c[0] - w / 2, c[1] - h / 2, c[0] + w / 2, c[1] + h / 2]; }
      else A().mapPoints(m, fn);
    };
    if (op === 'mirror_h' || op === 'mirror_v') {
      doc.pushUndo(tr('Mirror'));
      sel.forEach(m => A().mapPoints(m, p => op === 'mirror_h' ? [2 * cx - p[0], p[1]] : [p[0], 2 * cy - p[1]]));
      return doc.updateMarkups(sel);
    }
    const fields = {
      move: [{ key: 'dx', label: tr('Right by ({u})').replace('{u}', base), type: 'number', value: 0, step: 'any' }, { key: 'dy', label: tr('Down by ({u})').replace('{u}', base), type: 'number', value: 0, step: 'any' }],
      copy: [{ key: 'dx', label: tr('Right by ({u})').replace('{u}', base), type: 'number', value: 10, step: 'any' }, { key: 'dy', label: tr('Down by ({u})').replace('{u}', base), type: 'number', value: 0, step: 'any' }],
      rotate: [{ key: 'a', label: tr('Angle (degrees, counter-clockwise)'), type: 'number', value: 90, step: 'any' }],
      scale: [{ key: 's', label: tr('Factor'), type: 'number', value: 2, step: 'any' }],
      array: [{ key: 'rows', label: tr('Rows'), type: 'number', value: 2, min: 1 }, { key: 'cols', label: tr('Columns'), type: 'number', value: 3, min: 1 }, { key: 'dx', label: tr('Column spacing ({u})').replace('{u}', base), type: 'number', value: 10, step: 'any' }, { key: 'dy', label: tr('Row spacing ({u})').replace('{u}', base), type: 'number', value: 10, step: 'any' }],
      offset: [{ key: 'd', label: tr('Distance ({u}; negative = other side)').replace('{u}', base), type: 'number', value: 1, step: 'any' }],
    }[op];
    const r = await D().form(app.actions['cad_' + op].label.replace('...', ''), fields);
    if (!r) return;
    doc.pushUndo(app.actions['cad_' + op].label.replace('...', ''));
    const newIds = [];
    const addCopy = (m, dx, dy) => { const c = A().move(A().clone(m), dx, dy); c.id = GP.uid(); doc.markups[c.page].push(c); newIds.push(c.id); return c; };
    if (op === 'move') sel.forEach(m => A().move(m, toPts(r.dx), toPts(r.dy)));
    if (op === 'copy') sel.forEach(m => addCopy(m, toPts(r.dx), toPts(r.dy)));
    if (op === 'rotate') { const a = -r.a * Math.PI / 180, c = Math.cos(a), s = Math.sin(a); sel.forEach(m => xform(m, p => [cx + (p[0] - cx) * c - (p[1] - cy) * s, cy + (p[0] - cx) * s + (p[1] - cy) * c])); }
    if (op === 'scale') sel.forEach(m => A().mapPoints(m, p => [cx + (p[0] - cx) * r.s, cy + (p[1] - cy) * r.s]));
    if (op === 'array') for (let i = 0; i < r.rows; i++) for (let j = 0; j < r.cols; j++) if (i || j) sel.forEach(m => addCopy(m, toPts(r.dx) * j, toPts(r.dy) * i));
    if (op === 'offset') sel.forEach(m => {
      if (!m.pts || m.pts.length < 2) return;
      const d = toPts(r.d), closed = ['polygon', 'm_area', 'm_perimeter', 'm_volume'].includes(m.kind), P = m.pts, n = P.length;
      const nrm = (a, b) => { const L = GP.dist(a, b) || 1; return [-(b[1] - a[1]) / L, (b[0] - a[0]) / L]; };
      const c = A().clone(m); c.id = GP.uid();
      c.pts = P.map((p, k) => {
        const prev = closed ? P[(k - 1 + n) % n] : P[Math.max(0, k - 1)], next = closed ? P[(k + 1) % n] : P[Math.min(n - 1, k + 1)];
        const n1 = k || closed ? nrm(prev, p) : nrm(p, next), n2 = k < n - 1 || closed ? nrm(p, next) : n1;
        let nx = n1[0] + n2[0], ny = n1[1] + n2[1]; const L = Math.hypot(nx, ny) || 1; nx /= L; ny /= L;
        const cosh = nx * n1[0] + ny * n1[1] || 1;
        return [p[0] + nx * d / cosh, p[1] + ny * d / cosh];
      });
      doc.markups[c.page].push(c); newIds.push(c.id);
    });
    doc.changed('markups');
    if (newIds.length) v.select(newIds);
  };

  // ================================================================ print
  C.print = app => GP.print.open(app);
  C.printOld = async function (app) {
    const doc = app.doc();
    const r = await D().form(tr('Print'), [
      { key: 'pages', label: tr('Pages (empty = all)'), value: '' }, { key: 'markups', label: tr('Print markups'), type: 'checkbox', value: true },
      { key: 'dpi', label: tr('Quality'), type: 'select', options: [['150', tr('Normal (150 dpi)')], ['300', tr('High (300 dpi)')], ['100', tr('Draft (100 dpi)')]], value: '150' },
    ], { ok: tr('Print') });
    if (!r) return;
    await D().busy(tr('Preparing pages...'), async (set) => {
      const copy = doc.renderCopy(r.markups), M = mp(), dpi = +r.dpi, pages = pagesOf(app, r.pages);
      const urls = [];
      for (const [k, i] of pages.entries()) {
        set(tr('Preparing page {n} of {m}...').replace('{n}', k + 1).replace('{m}', pages.length));
        await new Promise(res => setTimeout(res, 0));
        const page = copy.loadPage(i), b = page.getBounds();
        const pix = page.toPixmap(M.Matrix.scale(dpi / 72, dpi / 72), M.ColorSpace.DeviceRGB, false, true);
        urls.push({ url: URL.createObjectURL(new Blob([pix.asJPEG(92)], { type: 'image/jpeg' })), w: (b[2] - b[0]) / 72, h: (b[3] - b[1]) / 72 });
      }
      const f = document.createElement('iframe');
      f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
      document.body.appendChild(f);
      const d2 = f.contentDocument;
      d2.open();
      d2.write(`<!doctype html><html><head><style>@page{margin:0}body{margin:0}img{display:block;page-break-after:always;width:100%;height:auto}</style></head><body>${urls.map(u => `<img src="${u.url}">`).join('')}</body></html>`);
      d2.close();
      await new Promise(res => { let n = 0; const imgs = d2.images; if (!imgs.length) res(); for (const im of imgs) { if (im.complete) { if (++n === imgs.length) res(); } else im.onload = im.onerror = () => { if (++n === imgs.length) res(); }; } });
      f.contentWindow.focus(); f.contentWindow.print();
      setTimeout(() => { f.remove(); urls.forEach(u => URL.revokeObjectURL(u.url)); }, 60000);
    });
  };

  // ================================================================ export, compare, OCR
  C.exportAs = async function (app, fmt) {
    const r = await D().form(tr('Export to') + ' ' + (GP.exporter.FORMATS.find(f => f[0] === fmt) || ['', fmt])[1], [{ key: 'pages', label: tr('Pages (empty = all)'), value: '' }].concat(fmt === 'png' || fmt === 'jpg' ? [{ key: 'dpi', label: tr('Resolution (dpi)'), type: 'number', value: GP.settings.get('export_dpi', 150) }] : []), { ok: tr('Export') });
    if (!r) return;
    if (r.dpi) GP.settings.set('export_dpi', r.dpi);
    await D().busy(tr('Exporting...'), () => GP.exporter.run(app.doc(), fmt, pagesOf(app, r.pages)));
  };
  C.compare = app => GP.compare.run(app);
  C.ocr = app => GP.ocr.run(app);

  // ================================================================ preferences
  C.preferences = async function (app) {
    const S = GP.settings, M = GP.measure;
    const r = await D().form(tr('Preferences'), [
      { type: 'html', html: `<h4>${tr('General')}</h4>` },
      { key: 'author', label: tr('Your name (on markups and stamps)'), value: S.get('author', '') },
      { key: 'language', label: tr('Language'), type: 'select', options: [['auto', tr('Same as the system')], ['en', 'English'], ['es', 'Español']], value: S.get('language', 'auto') },
      { key: 'theme', label: tr('Theme'), type: 'select', options: [['system', tr('Match the system')], ['light', tr('Light')], ['dark', tr('Dark')]], value: S.get('theme', 'system') },
      { key: 'open_zoom', label: tr('Open documents at'), type: 'select', options: [['fitwidth', tr('Fit width')], ['fitpage', tr('Fit page')], ['1', '100%'], ['0.75', '75%'], ['1.5', '150%']], value: S.get('open_zoom', 'fitwidth') },
      { key: 'date_format', label: tr('Date format'), type: 'select', options: [['MM/DD/YYYY', 'MM/DD/YYYY'], ['DD/MM/YYYY', 'DD/MM/YYYY'], ['YYYY-MM-DD', 'YYYY-MM-DD'], ['DD.MM.YYYY', 'DD.MM.YYYY']], value: S.get('date_format', 'MM/DD/YYYY') },
      { type: 'html', html: `<h4>${tr('Mouse and scrolling')}</h4>` },
      { key: 'mouse_mode', label: tr('Mouse'), type: 'select', options: [['standard', tr('Standard (the wheel scrolls)')], ['hand', tr('Hand (drag the page)')], ['cad', tr('CAD (wheel zooms, hold wheel to pan)')]], value: app.mouseMode },
      { key: 'page_wheel', label: tr('Scroll one page per wheel step'), type: 'checkbox', value: app.pageWheel },
      { type: 'html', html: `<h4>${tr('Measuring')}</h4>` },
      { key: 'measure_unit', label: tr('Unit for pages without a scale'), type: 'select', options: Object.entries(M.UNIT_LABELS), value: M.DEFAULT_UNIT },
      ...C.precisionFields(),
      { key: 'snap_objects', label: tr('Snap to the drawing and markups'), type: 'checkbox', value: app.snapObjects },
      { type: 'html', html: `<h4>${tr('Cursor')}</h4><p class="hint">${tr('The crosshair that follows the pointer, the pickbox, and the size, thickness and color of the snap markers and selection handles.')}</p><button type="button" class="pf-xhair">${tr('Cursor and crosshair...')}</button>` },
    ], { wide: true, onOpen: el => { const b = el.querySelector('.pf-xhair'); if (b) b.onclick = () => GP.cursorFx.settings(app); } });
    if (!r) return;
    const langChanged = r.language !== S.get('language', 'auto');
    ['author', 'language', 'open_zoom', 'date_format', 'measure_unit'].forEach(k => S.set(k, r[k]));
    S.set('measure_fraction', +r.measure_fraction); S.set('measure_decimals', +r.measure_decimals);
    M.configure();
    app.applyTheme(r.theme); app.setMouse(r.mouse_mode);
    app.pageWheel = r.page_wheel; S.set('page_wheel', r.page_wheel);
    app.snapObjects = r.snap_objects; S.set('snap_objects', r.snap_objects);
    app.redrawAll(); app.updateStatus();
    if (langChanged) D().alert(tr('The new language is used from the next start.'));
  };
  C.editShortcuts = async function (app, filter) {
    const body = document.createElement('div');
    body.className = 'shortcuts no-enter';
    const ids = Object.keys(app.actions).filter(id => id !== 'esc');
    body.innerHTML = `<input class="sf" placeholder="${tr('Filter...')}"><div class="mk-table" style="max-height:55vh"><table>${ids.map(id => `<tr data-id="${id}"><td>${GP.esc(app.actions[id].label)}</td><td><input class="sk" value="${GP.esc(app.actions[id].shortcut || '')}" placeholder="${tr('press keys')}"></td></tr>`).join('')}</table></div><p class="hint">${tr('Click a box and press the keys. Backspace clears it.')}</p>`;
    body.querySelector('.sf').oninput = e => { const q = e.target.value.toLowerCase(); body.querySelectorAll('tr').forEach(r => { r.hidden = !r.textContent.toLowerCase().includes(q) && !r.querySelector('input').value.toLowerCase().includes(q); }); };
    if (filter) { const sf = body.querySelector('.sf'); sf.value = String(filter).replace(/\.\.\.$/, ''); sf.oninput({ target: sf }); }
    body.querySelectorAll('.sk').forEach(inp => inp.addEventListener('keydown', e => {
      e.preventDefault(); e.stopPropagation();
      if (['Control', 'Shift', 'Alt', 'Meta'].includes(e.key)) return;
      inp.value = e.key === 'Backspace' ? '' : app.keyName(e);
    }));
    const ok = await D().modal(tr('Keyboard shortcuts'), body, [{ label: tr('Reset all'), value: 'reset' }, { label: tr('Cancel'), value: null }, { label: tr('Save'), value: 'save', primary: true }], { wide: true });
    if (ok === 'reset') { GP.settings.set('shortcuts', {}); ids.forEach(id => { app.actions[id].shortcut = app.actions[id].defaultShortcut; }); }
    else if (ok === 'save') {
      const custom = {};
      body.querySelectorAll('tr').forEach(r => { const id = r.dataset.id, v = r.querySelector('input').value; app.actions[id].shortcut = v; if (v !== app.actions[id].defaultShortcut) custom[id] = v; });
      GP.settings.set('shortcuts', custom);
    } else return;
    app.buildMenus(); app.buildRibbon();
  };
  C.about = function () {
    return D().html(tr('About Guava PDF'), `<div class="about"><div style="display:flex;gap:12px;align-items:center">${GP.logoMark(54)}<div>${GP.wordmark()} <small>${GP.VERSION}</small><div class="hint">by A2Z Millwork</div></div></div>
      <p>${tr('PDF markup, measuring and editing for millwork, construction and engineering drawings.')}</p>
      <p class="hint">${tr('© 2020-2026 A2Z Millwork Design LLC. All rights reserved.')}</p>
      <p class="hint">${tr('Includes open-source components under permissive licenses, listed with their license texts in THIRD-PARTY-NOTICES.txt.')}</p></div>`);
  };
})();
