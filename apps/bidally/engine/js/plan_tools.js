/* Drawing-set tools:
 *  - Stitch sheets: put sheets (a large plan split over several sheets) side by side or one above
 *    the other on one new sheet, with their borders and title blocks trimmed off, as vectors.
 *  - Find changes: compare two versions of a drawing set and cloud every changed area on the new
 *    version, with a list of the changes per sheet.
 *  - Convert markups: a polygon, rectangle or cloud into an area measurement, a line or polyline
 *    into a length, and back - without drawing them again. */
(function () {
  'use strict';
  const GP = window.GP, tr = GP.tr;
  const PT = GP.planTools = {};
  const A = () => GP.annotations;

  /** Page numbers typed as "1-3, 5" -> 0-based indexes. */
  function pageList(text, n) {
    const out = [];
    for (const part of String(text || '').split(',')) {
      const m = part.trim().match(/^(\d+)(?:\s*-\s*(\d+))?$/);
      if (!m) continue;
      const a = +m[1], b = m[2] ? +m[2] : a;
      for (let k = Math.min(a, b); k <= Math.max(a, b); k++) if (k >= 1 && k <= n) out.push(k - 1);
    }
    return out;
  }
  PT.pageList = pageList;

  // ---- stitch ------------------------------------------------------------------------------------
  /** Build the stitched sheet in the document: returns the new page's index. o: {pages, dir
   *  ('h' | 'v'), trim: [left, top, right, bottom] in points, overlap (points)}. */
  PT.stitchInto = function (doc, o) {
    const md = doc.mdoc, mp = GP.engine;
    const parts = o.pages.map(i => {
      const page = md.loadPage(i), obj = page.getObject();
      let mb = page.getBounds ? null : null;
      const box = (obj.getInheritable ? obj.getInheritable('CropBox') : obj.get('CropBox'));
      const media = (obj.getInheritable ? obj.getInheritable('MediaBox') : obj.get('MediaBox'));
      const B = (box && !box.isNull() ? box : media);
      mb = [0, 1, 2, 3].map(k => B.get(k).asNumber());
      const rot = obj.getInheritable ? obj.getInheritable('Rotate') : obj.get('Rotate');
      if (rot && !rot.isNull() && rot.asNumber() % 360) throw new Error(tr('Page {n} is rotated: rotate it back (Pages > Rotate) before stitching.').replace('{n}', i + 1));
      // its drawing as one Form XObject (vectors, text and pictures stay as they are)
      const cont = obj.get('Contents');
      let bytes = '';
      const read = s => { try { return s.readStream().asString(); } catch (e) { return ''; } };
      if (cont.isArray()) for (let k = 0; k < cont.length; k++) bytes += read(cont.get(k)) + '\n'; else if (!cont.isNull()) bytes = read(cont);
      const res = obj.getInheritable ? obj.getInheritable('Resources') : obj.get('Resources');
      const x = md.addStream(bytes, { Type: 'XObject', Subtype: 'Form', BBox: mb, Resources: res });
      const [l, t, r, b] = o.trim;
      const crop = [mb[0] + l, mb[1] + b, mb[2] - r, mb[3] - t];         // PDF space (y up)
      if (crop[2] - crop[0] < 10 || crop[3] - crop[1] < 10) throw new Error(tr('Trimming leaves nothing of page {n}').replace('{n}', i + 1));
      return { i, x, crop, w: crop[2] - crop[0], h: crop[3] - crop[1] };
    });
    const H = o.dir === 'h' ? Math.max(...parts.map(p => p.h)) : parts.reduce((s, p) => s + p.h, 0) - o.overlap * (parts.length - 1);
    const W = o.dir === 'h' ? parts.reduce((s, p) => s + p.w, 0) - o.overlap * (parts.length - 1) : Math.max(...parts.map(p => p.w));
    const f = v => (+v).toFixed(3);
    let ops = '', xo = {}, pos = 0;
    parts.forEach((p, k) => {
      const name = 'GPS' + k; xo[name] = p.x;
      // where this sheet goes (left to right / top to bottom), then its trimmed area only
      const ox = o.dir === 'h' ? pos : 0, oy = o.dir === 'h' ? H - p.h : H - pos - p.h;
      ops += `q ${f(ox)} ${f(oy)} ${f(p.w)} ${f(p.h)} re W n 1 0 0 1 ${f(ox - p.crop[0])} ${f(oy - p.crop[1])} cm /${name} Do Q\n`;
      pos += (o.dir === 'h' ? p.w : p.h) - o.overlap;
    });
    const resources = md.addObject({ XObject: xo });
    const page = md.addPage([0, 0, W, H], 0, resources, ops);
    md.insertPage(-1, page);
    const n = md.countPages() - 1;
    // the same drawing scale as the first sheet
    try { const sc = md.loadPage(o.pages[0]).getObject().get(GP.measure.KEY); if (sc && !sc.isNull()) md.loadPage(n).getObject().put(GP.measure.KEY, md.newString(sc.asString())); } catch (e) { }
    return n;
  };
  PT.stitch = async function (app) {
    const v = app.view(), doc = v.doc, n = doc.pageCount;
    if (n < 2) return GP.dialogs.alert(tr('Stitching needs at least two pages.'));
    const c = v.currentPage();
    const r = await GP.dialogs.form(tr('Stitch sheets'), [
      { key: 'pages', label: tr('Pages, in order (e.g. 1-2 or 3, 1)'), value: `${c + 1}-${Math.min(n, c + 2)}` },
      { key: 'dir', label: tr('Arrange'), type: 'select', options: [['h', tr('Side by side (left to right)')], ['v', tr('One above the other (top to bottom)')]], value: 'h' },
      { type: 'html', html: `<h4>${tr('Trim from every sheet (inches of paper): borders, title blocks')}</h4>` },
      { key: 'left', label: tr('Left'), type: 'number', value: 0, min: 0, step: 0.125 },
      { key: 'top', label: tr('Top'), type: 'number', value: 0, min: 0, step: 0.125 },
      { key: 'right', label: tr('Right'), type: 'number', value: 0, min: 0, step: 0.125 },
      { key: 'bottom', label: tr('Bottom'), type: 'number', value: 0, min: 0, step: 0.125 },
      { key: 'overlap', label: tr('Overlap at the match lines (inches; 0 = butt together)'), type: 'number', value: 0, step: 0.125 },
      { type: 'html', html: `<p class="hint">${tr('The stitched sheet is added after the last page, as vector drawing at full quality, with the first sheet\'s scale. Markups stay on their own sheets.')}</p>` },
    ]);
    if (!r) return;
    const pages = pageList(r.pages, n);
    if (pages.length < 2) return GP.dialogs.alert(tr('List at least two pages.'));
    let k;
    try { k = doc.docOp(tr('Stitch sheets'), () => PT.stitchInto(doc, { pages, dir: r.dir, trim: [r.left, r.top, r.right, r.bottom].map(x => (+x || 0) * 72), overlap: (+r.overlap || 0) * 72 })); }
    catch (e) { return GP.dialogs.alert(String(e.message || e)); }
    v.gotoPage(k); v.fitPage && v.fitPage();
    app.status(tr('Stitched {n} sheets onto page {p}').replace('{n}', pages.length).replace('{p}', k + 1));
    return k;
  };

  // ---- find changes ---------------------------------------------------------------------------------
  /** Areas that differ between page ia of `a` and page ib of `b`, as rects in b's page points. */
  PT.diffRects = function (a, ia, b, ib, opts = {}) {
    const M = GP.engine, pa = a.renderCopy(false).loadPage(ia), pb = b.renderCopy(false).loadPage(ib);
    const bd = pb.getBounds(), W = bd[2] - bd[0], H = bd[3] - bd[1];
    const s = Math.min(2.5, Math.sqrt((opts.pixels || 6e6) / (W * H)));
    const w = Math.ceil(W * s), h = Math.ceil(H * s);
    const draw = page => { const pix = new M.Pixmap(M.ColorSpace.DeviceGray, [0, 0, w, h], false); pix.clear(255); const bb = page.getBounds(), dev = new M.DrawDevice(M.Matrix.identity, pix); page.run(dev, M.Matrix.concat(M.Matrix.translate(-bb[0], -bb[1]), M.Matrix.scale(w / (bb[2] - bb[0]), h / (bb[3] - bb[1])))); dev.close(); return pix.getPixels().slice(); };
    const ga = draw(pa), gb = draw(pb);
    // changed pixels, ignoring a one-pixel shift (anti-aliasing, rounding)
    const ch = new Uint8Array(w * h);
    const dark = (g, x, y) => x >= 0 && y >= 0 && x < w && y < h && g[y * w + x] < 160;
    let count = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const k = y * w + x, da = ga[k] < 160, db = gb[k] < 160;
      if (da === db) continue;
      const other = da ? gb : ga;
      let near = false;
      for (let dy = -1; dy <= 1 && !near; dy++) for (let dx = -1; dx <= 1 && !near; dx++) if (dark(other, x + dx, y + dy)) near = true;
      if (!near) { ch[k] = 1; count++; }
    }
    if (!count) return [];
    // group the changes: cells of the grid with changes, joined to their neighbours
    const C = Math.max(6, Math.round((opts.group || 18) * s)), gw = Math.ceil(w / C), gh = Math.ceil(h / C), cell = new Uint16Array(gw * gh);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (ch[y * w + x]) cell[((y / C) | 0) * gw + ((x / C) | 0)]++;
    const min = opts.min || 3, seen = new Uint8Array(gw * gh), rects = [];
    for (let k = 0; k < gw * gh; k++) {
      if (seen[k] || cell[k] < min) continue;
      let x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1, n = 0; const st = [k]; seen[k] = 1;
      while (st.length) {
        const q = st.pop(), cx = q % gw, cy = (q / gw) | 0; n += cell[q];
        x0 = Math.min(x0, cx); y0 = Math.min(y0, cy); x1 = Math.max(x1, cx); y1 = Math.max(y1, cy);
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const nx = cx + dx, ny = cy + dy, nk = ny * gw + nx; if (nx >= 0 && ny >= 0 && nx < gw && ny < gh && !seen[nk] && cell[nk] >= 1) { seen[nk] = 1; st.push(nk); } }
      }
      if (n < min * 2) continue;
      const pad = 4;
      rects.push([bd[0] + x0 * C / s - pad, bd[1] + y0 * C / s - pad, bd[0] + (x1 + 1) * C / s + pad, bd[1] + (y1 + 1) * C / s + pad].map(v => Math.round(v * 10) / 10));
    }
    return rects;
  };
  /** Cloud the changes between two versions: old a, new b (the clouds go on b). o: {match, color}. */
  PT.sheetId = (d, i) => { try { const l = d.page(i).getLabel(); if (l && l !== String(i + 1)) return l; } catch (e) { } try { const sn = GP.sheetLinks ? GP.sheetLinks.sheetNumber(d, i) : null; return sn ? sn.name : null; } catch (e) { return null; } };
  PT.cloudChanges = async function (a, b, o, set = () => { }) {
    const sheetId = PT.sheetId, pairs = [], used = new Set();
    for (let ib = 0; ib < b.pageCount; ib++) {
      let ia = -1;
      if (o.match === 'label') { const id = sheetId(b, ib); if (id) for (let k = 0; k < a.pageCount; k++) if (!used.has(k) && sheetId(a, k) === id) { ia = k; break; } }
      if (ia < 0 && ib < a.pageCount && !used.has(ib)) ia = ib;
      if (ia >= 0) { used.add(ia); pairs.push([ia, ib]); }
    }
    const report = [];
    let total = 0;
    b.pushUndo(tr('Find changes'));
    for (const [ia, ib] of pairs) {
      set(tr('Comparing page {n} of {m}...').replace('{n}', ib + 1).replace('{m}', b.pageCount));
      await new Promise(res => setTimeout(res, 0));
      const rects = PT.diffRects(a, ia, b, ib);
      for (const rc of rects) {
        const m = A().create('cloud', ib, { rect: rc });
        m.props.stroke = o.color || '#d00000'; m.subject = tr('Change'); m.text = tr('Changed since {name}').replace('{name}', a.name); m.status = '';
        b.markups[ib].push(m);
      }
      if (rects.length) { report.push([ib + 1, sheetId(b, ib) || '', rects.length]); total += rects.length; b.changed('markups', ib); }
    }
    return { total, report, pairs: pairs.length, added: Math.max(0, b.pageCount - pairs.length) };
  };
  /** Batch compare: several old documents against their new versions, each pair clouded, in one go. */
  PT.batchChanges = async function (app) {
    const open = app.docs.map(e => e.doc);
    if (open.length < 2) return GP.dialogs.alert(tr('Open the old and the new versions first (as tabs), then Batch compare pairs them up.'));
    const key = n => GP.basename(n).toLowerCase().replace(/[\s_.-]*(rev(ision)?|r|v|version)[\s_.-]*\d+[a-z]?$/i, '').replace(/[\s_.-]*(old|new|current|previous|prev|latest)$/i, '').replace(/[\s_.-]*\(\d+\)$/, '').replace(/[\s_.-]*\d{4}[-_.]?\d{2}[-_.]?\d{2}$/, '').trim();
    const opts = open.map((d, k) => [String(k), d.name]);
    // guess the pairs: same name without revision / date markers; the one opened first is the old one
    const guess = [];
    const taken = new Set();
    open.forEach((d, k) => { if (taken.has(k)) return; const j = open.findIndex((e, m) => m > k && !taken.has(m) && key(e.name) === key(d.name)); if (j > 0) { taken.add(k); taken.add(j); guess.push([k, j]); } });
    if (!guess.length && open.length % 2 === 0) for (let k = 0; k < open.length / 2; k++) guess.push([k, k + open.length / 2]);
    const fields = [{ type: 'html', html: `<p class="hint">${GP.esc(tr('Each pair is compared and its changes are clouded on the new version. Pairs were guessed from the file names; change them as needed (leave a pair "skip" to leave it out).'))}</p>` }];
    const n = Math.max(guess.length, 1) + 2;
    for (let k = 0; k < n; k++) {
      const g = guess[k] || [];
      fields.push({ key: 'o' + k, label: tr('Pair {n}: old').replace('{n}', k + 1), type: 'select', value: g.length ? String(g[0]) : '', options: [['', tr('(skip)')]].concat(opts) },
        { key: 'n' + k, label: tr('Pair {n}: new').replace('{n}', k + 1), type: 'select', value: g.length ? String(g[1]) : '', options: [['', tr('(skip)')]].concat(opts) });
    }
    fields.push({ key: 'match', label: tr('Match sheets'), type: 'select', options: [['label', tr('By sheet number (page label or title block), then by page')], ['page', tr('By page number')]], value: 'label' },
      { key: 'color', label: tr('Cloud color'), type: 'color', value: '#d00000' });
    const r = await GP.dialogs.form(tr('Batch compare'), fields, { wide: true });
    if (!r) return;
    const pairs = [];
    for (let k = 0; k < n; k++) if (r['o' + k] !== '' && r['n' + k] !== '' && r['o' + k] != null && r['o' + k] !== r['n' + k]) pairs.push([open[+r['o' + k]], open[+r['n' + k]]]);
    if (!pairs.length) return;
    const rows = [];
    await GP.dialogs.busy(tr('Comparing...'), async set => {
      for (const [a, b] of pairs) { const res = await PT.cloudChanges(a, b, r, t => set(b.name + ': ' + t)); rows.push([a.name, b.name, res.total, res.report.map(x => x[1] || tr('page {n}').replace('{n}', x[0])).join(', ')]); }
    });
    PT.lastBatch = rows;
    const html = `<div class="mk-table"><table><tr><th>${tr('Old')}</th><th>${tr('New')}</th><th>${tr('Changes')}</th><th>${tr('Sheets changed')}</th></tr>${rows.map(x => `<tr><td>${GP.esc(x[0])}</td><td>${GP.esc(x[1])}</td><td>${x[2]}</td><td>${GP.esc(x[3])}</td></tr>`).join('')}</table></div><p class="hint">${tr('The clouds (subject "Change") are on the new versions, in their tabs: review them, then save.')}</p>`;
    GP.dialogs.modal(tr('Batch compare'), html, [{ label: tr('OK'), value: true, primary: true }], { wide: true });
    return rows;
  };
  PT.changes = async function (app) {
    const open = app.docs;
    if (open.length < 2) return GP.dialogs.alert(tr('Open the old and the new version of the drawings first (two tabs).'));
    const cur = app.active;
    const opts = open.map((d, k) => [String(k), d.doc.name]);
    const r = await GP.dialogs.form(tr('Find changes (cloud them)'), [
      { key: 'old', label: tr('Old version'), type: 'select', options: opts, value: String(cur === 0 ? 1 : 0) },
      { key: 'new', label: tr('New version (the clouds go on this one)'), type: 'select', options: opts, value: String(cur) },
      { key: 'match', label: tr('Match sheets'), type: 'select', options: [['label', tr('By sheet number (page label or title block), then by page')], ['page', tr('By page number')]], value: 'label' },
      { key: 'color', label: tr('Cloud color'), type: 'color', value: '#d00000' },
    ]);
    if (!r || r.old === r.new) return;
    const a = open[+r.old].doc, b = open[+r.new].doc;
    let total = 0, report = [];
    await GP.dialogs.busy(tr('Finding changes...'), async set => { ({ total, report } = await PT.cloudChanges(a, b, r, set)); });
    const k = open.findIndex(d => d.doc === b); if (k !== app.active) app.activate(k);
    const html = total ? `<p>${tr('{n} changed areas clouded on "{name}".').replace('{n}', total).replace('{name}', GP.esc(b.name))}</p><div class="mk-table"><table><tr><th>${tr('Page')}</th><th>${tr('Sheet')}</th><th>${tr('Changes')}</th></tr>${report.map(x => `<tr><td>${x[0]}</td><td>${GP.esc(x[1])}</td><td>${x[2]}</td></tr>`).join('')}</table></div><p class="hint">${tr('Each cloud is a markup (subject "Change"): review them in the Markups list (F7), set their status, or ask the AI assistant to describe them.')}</p>`
      : `<p>${tr('No changes found between the two versions.')}</p>`;
    GP.dialogs.html(tr('Changes'), html);
    return { total, report };
  };

  // ---- convert markups -------------------------------------------------------------------------------
  const TARGETS = { m_area: tr('Area measurement'), m_perimeter: tr('Perimeter measurement'), m_length: tr('Length measurement'), m_poly: tr('Polylength measurement'), polygon: tr('Polygon'), polyline: tr('Polyline'), cloud: tr('Revision cloud') };
  PT.TARGETS = TARGETS;
  /** Points of a markup and whether it's closed (for converting). */
  function shape(m) {
    const P = GP.Cad.pathOf(m);
    if (!P) return null;
    if (m.kind === 'circle' || m.kind === 'ellipse') return { pts: P.pts.filter((q, k) => k % 3 === 0), closed: true };
    return P;
  }
  PT.convertable = (m, to) => { const s = shape(m); if (!s) return false; if (['m_area', 'm_perimeter', 'polygon', 'cloud'].includes(to)) return s.pts.length >= 3; return s.pts.length >= 2; };
  PT.convert = function (app, to, list) {
    const v = app.view(), doc = v.doc, sel = (list || v.selected()).filter(m => !m.locked && m.kind !== to && PT.convertable(m, to));
    if (!sel.length) { app.status(tr('Select markups that can become a {t}').replace('{t}', (TARGETS[to] || to).toLowerCase())); return 0; }
    doc.pushUndo(tr('Convert to {t}').replace('{t}', TARGETS[to] || to));
    const ids = [];
    for (const m of sel) {
      const s = shape(m);
      let pts = s.pts.map(q => q.slice()), kind = to;
      if (kind === 'm_length' && (pts.length > 2 || s.closed)) kind = 'm_poly';
      if ((kind === 'm_poly' || kind === 'polyline') && s.closed) pts = pts.concat([pts[0].slice()]);
      const n = A().create(kind === 'cloud' ? 'polygon' : kind, m.page, { pts });
      if (kind === 'cloud') Object.assign(n.props, { cloud: true, stroke: m.props.stroke || n.props.stroke });
      else if (!A().isMeasure(kind)) Object.assign(n.props, { stroke: m.props.stroke || n.props.stroke, width: m.props.width || n.props.width });
      Object.assign(n, { text: m.text, subject: m.subject, status: m.status, author: m.author });
      const list2 = doc.markups[m.page], k = list2.indexOf(m);
      list2.splice(k, 1, n);
      ids.push(n.id);
    }
    new Set(sel.map(m => m.page)).forEach(p => doc.changed('markups', p));
    v.select(ids);
    app.status(tr('{n} converted').replace('{n}', ids.length));
    return ids.length;
  };
})();
