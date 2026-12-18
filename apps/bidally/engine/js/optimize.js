/* Where the megabytes are, and how to get rid of them.
 *
 * A 400 MB set is usually 390 MB of scanned pictures and 10 MB of drawing. Guava says which, before
 * it changes anything: a breakdown by pictures, fonts, drawing content, attached files, markups and
 * the rest, the ten heaviest pages, and the ten heaviest pictures with their real pixel size. Then it
 * shrinks only what was ticked and reports the size before and after, measured rather than promised. */
(function () {
  'use strict';
  const GP = window.GP, tr = GP.tr;
  const D = () => GP.dialogs;
  const O = {};

  const CATS = [
    ['image', () => tr('Pictures and scans')],
    ['font', () => tr('Fonts')],
    ['content', () => tr('Drawing content')],
    ['file', () => tr('Attached files')],
    ['markup', () => tr('Markups and comments')],
    ['meta', () => tr('Metadata and structure')],
    ['other', () => tr('Everything else')],
  ];
  const kb = n => n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB';
  O.size = kb;

  /** What is taking up the room. Reads lengths from the file, so it is quick even on a big set. */
  O.audit = function (doc) {
    const md = doc.mdoc;
    const tag = new Map();                       // object number -> category
    const imgs = [], pageBytes = new Array(doc.pageCount).fill(0);
    const num = o => { try { return o && o.isIndirect && o.isIndirect() ? o.asIndirect() : 0; } catch (e) { return 0; } };
    const rs = o => { try { return o && !o.isNull() ? o.resolve() : null; } catch (e) { return null; } };
    // isStream must be asked of the reference, not of the dictionary it resolves to
    const len = n => {
      try {
        const ref = md.newIndirect(n);
        if (!ref || !ref.isStream()) return 0;
        const L = ref.resolve().get('Length');
        return L && !L.isNull() ? L.asNumber() : 0;
      } catch (e) { return 0; }
    };
    const put = (n, c) => { if (n && !tag.has(n)) tag.set(n, c); };

    for (let i = 0; i < doc.pageCount; i++) {
      let pobj; try { pobj = doc.page(i).getObject(); } catch (e) { continue; }
      const cont = pobj.get('Contents');
      if (cont && !cont.isNull()) {
        if (cont.isArray && cont.isArray()) { const a = cont.resolve(); for (let k = 0; k < a.length; k++) put(num(a.get(k)), 'content'); }
        else put(num(cont), 'content');
      }
      const res = (() => { try { const v = pobj.getInheritable ? pobj.getInheritable('Resources') : pobj.get('Resources'); return rs(v); } catch (e) { return null; } })();
      if (res) {
        const xo = rs(res.get('XObject'));
        if (xo) xo.forEach((ref, key) => {
          const n = num(ref), x = rs(ref);
          if (!x) return;
          const sub = nm(x.get('Subtype'));
          if (sub === 'Image') {
            put(n, 'image');
            if (!imgs.some(g => g.num === n)) imgs.push({
              num: n, page: i, bytes: len(n),
              w: numOf(x.get('Width')), h: numOf(x.get('Height')),
              alpha: ok(x.get('SMask')) || ok(x.get('Mask')) || !!ok(x.get('ImageMask')),
              filter: filterOf(x),
              key,
            });
          } else if (sub === 'Form') { put(n, 'content'); walkForm(x); }
        });
        const fonts = rs(res.get('Font'));
        if (fonts) fonts.forEach(ref => fontFiles(rs(ref)));
      }
      // annotation appearances belong to whoever made them
      try { for (const a of doc.page(i).getAnnotations() || []) { const ap = rs(a.getObject().get('AP')); if (ap) ap.forEach(v => put(num(v), 'markup')); } } catch (e) { }
    }
    try {
      const root = md.getTrailer().get('Root');
      put(num(root.get('Metadata')), 'meta');
      const sm = rs(root.get('StructTreeRoot')); if (sm) put(num(root.get('StructTreeRoot')), 'meta');
      const ef = rs(root.get('Names'));
      if (ef) { const l = rs(ef.get('EmbeddedFiles')); if (l) walkNames(l); }
    } catch (e) { }

    // every remaining stream is "other"
    const cats = {}; CATS.forEach(([id]) => cats[id] = { bytes: 0, count: 0 });
    const n = md.countObjects();
    for (let i = 1; i < n; i++) {
      const b = len(i);
      if (!b) continue;
      const c = tag.get(i) || 'other';
      cats[c].bytes += b; cats[c].count++;
    }
    // markups Guava holds in memory, not yet in the file
    const mk = doc.allMarkups().length;
    if (mk) { cats.markup.bytes += JSON.stringify(doc.markups).length; cats.markup.count += mk; }

    for (const g of imgs) if (pageBytes[g.page] != null) pageBytes[g.page] += g.bytes;
    let total = 0; try { total = md.saveToBuffer('').asUint8Array().length; } catch (e) { total = Object.values(cats).reduce((s, c) => s + c.bytes, 0); }
    const streamed = Object.values(cats).reduce((s, c) => s + c.bytes, 0);
    imgs.sort((a, b) => b.bytes - a.bytes);
    return {
      total, streamed,
      cats: CATS.map(([id, label]) => ({ id, label: label(), bytes: cats[id].bytes, count: cats[id].count })).filter(c => c.bytes),
      images: imgs.slice(0, 10), imageCount: imgs.length,
      pages: pageBytes.map((b, i) => ({ page: i, bytes: b })).filter(p => p.bytes).sort((a, b) => b.bytes - a.bytes).slice(0, 10),
      biggest: imgs[0] || null,
    };

    function walkForm(x) { const r2 = rs(x.get('Resources')); if (!r2) return; const xo = rs(r2.get('XObject')); if (xo) xo.forEach(ref => { const y = rs(ref); if (y && nm(y.get('Subtype')) === 'Image') put(num(ref), 'image'); }); const f = rs(r2.get('Font')); if (f) f.forEach(ref => fontFiles(rs(ref))); }
    function fontFiles(f) {
      if (!f) return;
      const one = fd => { if (!fd) return; for (const k of ['FontFile', 'FontFile2', 'FontFile3']) put(num(fd.get(k)), 'font'); };
      one(rs(f.get('FontDescriptor')));
      const kids = rs(f.get('DescendantFonts'));
      if (kids) for (let i = 0; i < kids.length; i++) one(rs(rs(kids.get(i)) && rs(kids.get(i)).get('FontDescriptor')));
      put(num(f.get('ToUnicode')), 'font');
    }
    function walkNames(l) {
      const names = rs(l.get('Names'));
      if (names) for (let i = 1; i < names.length; i += 2) { const spec = rs(names.get(i)); const ef2 = spec && rs(spec.get('EF')); if (ef2) ef2.forEach(v => put(num(v), 'file')); }
      const kids = rs(l.get('Kids'));
      if (kids) for (let i = 0; i < kids.length; i++) { const k = rs(kids.get(i)); if (k) walkNames(k); }
    }
    function nm(o) { try { return o && !o.isNull() ? String(o.asName ? o.asName() : o).replace(/^\//, '') : ''; } catch (e) { return ''; } }
    // /Filter may be one name or a list of them (an image can be deflated and then DCT encoded)
    function filterOf(x) {
      try {
        const f = x.get('Filter');
        if (!f || f.isNull()) return '';
        const v = f.isIndirect && f.isIndirect() ? f.resolve() : f;
        if (v.isArray && v.isArray()) { const out = []; for (let k = 0; k < v.length; k++) out.push(nm(v.get(k))); return out.filter(Boolean).join('+'); }
        return nm(v);
      } catch (e) { return ''; }
    }
    function ok(o) { try { return o && !o.isNull(); } catch (e) { return false; } }
    function numOf(o) { try { return o && !o.isNull() ? o.asNumber() : 0; } catch (e) { return 0; } }
  };

  // ---------------------------------------------------------------- shrinking
  O.fields = (a) => [
    { key: 'clean', label: tr('Clean up and compress everything'), type: 'checkbox', value: true },
    { key: 'dedupe', label: tr('Join up pictures and fonts that appear more than once'), type: 'checkbox', value: true },
    { key: 'fonts', label: tr('Compress fonts'), type: 'checkbox', value: true },
    {
      key: 'shrink', label: tr('Shrink pictures bigger than'), type: 'select',
      options: [['0', tr('do not shrink pictures')], ['4000', tr('4000 pixels across (for plotting at full size)')], ['2400', tr('2400 pixels across (for printing)')], ['1600', tr('1600 pixels across (for reading on screen)')]],
      value: a && a.biggest && a.biggest.w > 2400 ? '2400' : '0',
    },
    { key: 'quality', label: tr('Picture quality (higher = bigger file)'), type: 'range', min: 40, max: 95, step: 5, value: 80 },
    { key: 'flatten', label: tr('Flatten markups into the page'), type: 'checkbox', value: false },
    { key: 'files', label: tr('Remove attached files'), type: 'checkbox', value: false },
    { key: 'meta', label: tr('Remove metadata'), type: 'checkbox', value: false },
  ];

  /** Shrink in place. Returns {before, after, notes:[]}. */
  O.run = function (doc, o) {
    const before = (() => { try { return doc.mdoc.saveToBuffer('').asUint8Array().length; } catch (e) { return 0; } })();
    const notes = [];
    if (o.flatten && doc.allMarkups().length) {
      const copy = doc.renderCopy(true); copy.bake(true, true);
      doc.replaceBytes(copy.saveToBuffer('garbage=compact,compress').asUint8Array().slice(), tr('Flatten'));
      notes.push(tr('markups flattened'));
    }
    const cap = +o.shrink || 0;
    if (cap) {
      const r = O.shrinkImages(doc, cap, +o.quality || 80);
      notes.push(r.done ? tr('{n} pictures shrunk, {s} saved').replace('{n}', r.done).replace('{s}', kb(r.saved)) : tr('no picture was big enough to shrink'));
      if (r.skipped) notes.push(tr('{n} left alone (see-through or not a photo)').replace('{n}', r.skipped));
    }
    if (o.files || o.meta) {
      doc.pushUndo(tr('Make the file smaller'), true);
      GP.commands.scrub(doc, { files: !!o.files, meta: !!o.meta, js: false });
      doc.changed('doc');
    }
    const opts = ['garbage=' + (o.dedupe ? 'deduplicate' : 'compact'), 'compress'];
    if (o.clean) opts.push('clean', 'sanitize', 'compress-images');
    if (o.fonts) opts.push('compress-fonts');
    const bytes = doc.toBytes({ options: doc.saveOptions(null, opts) });
    doc.replaceBytes(bytes, tr('Make the file smaller'));
    const after = bytes.length;
    return { before, after, notes };
  };

  /** Re-encode pictures wider or taller than cap pixels. Engine only: no canvas, so it works headless. */
  O.shrinkImages = function (doc, cap, quality) {
    const md = doc.mdoc, mp = GP.engine;
    let done = 0, skipped = 0, saved = 0;
    const seen = new Map();
    doc.docOp(tr('Shrink pictures'), () => {
      for (let i = 0; i < doc.pageCount; i++) {
        let res; try { const p = doc.page(i).getObject(); res = (p.getInheritable ? p.getInheritable('Resources') : p.get('Resources')).resolve(); } catch (e) { continue; }
        let xo; try { xo = res.get('XObject'); } catch (e) { continue; }
        if (!xo || xo.isNull()) continue;
        xo = xo.resolve();
        const todo = [];
        xo.forEach((ref, key) => {
          let x; try { x = ref.resolve(); } catch (e) { return; }
          const sub = (() => { try { const v = x.get('Subtype'); return v && !v.isNull() ? (v.asName ? v.asName() : String(v)) : ''; } catch (e) { return ''; } })();
          if (sub !== 'Image') return;
          const w = x.get('Width').asNumber(), h = x.get('Height').asNumber();
          if (Math.max(w, h) <= cap) return;
          for (const k of ['SMask', 'Mask', 'ImageMask', 'Decode']) { const v = x.get(k); if (v && !v.isNull()) { skipped++; return; } }
          todo.push({ key, ref, w, h });
        });
        for (const t of todo) {
          const id = (() => { try { return t.ref.asIndirect(); } catch (e) { return 0; } })();
          if (id && seen.has(id)) { xo.put(t.key, seen.get(id)); continue; }
          try {
            const before = (() => { const L = t.ref.resolve().get('Length'); return L && !L.isNull() ? L.asNumber() : 0; })();
            const img = md.loadImage(t.ref);
            let pix = img.toPixmap();
            const sc = cap / Math.max(t.w, t.h);
            const nw = Math.max(1, Math.round(t.w * sc)), nh = Math.max(1, Math.round(t.h * sc));
            const small = pix.warp([[0, 0], [pix.getWidth(), 0], [pix.getWidth(), pix.getHeight()], [0, pix.getHeight()]], nw, nh);
            const jpg = small.asJPEG(quality, false);
            const ni = new mp.Image(jpg);
            const nref = md.addImage(ni);
            xo.put(t.key, nref);
            if (id) seen.set(id, nref);
            const after = (() => { const L = nref.resolve().get('Length'); return L && !L.isNull() ? L.asNumber() : 0; })();
            saved += Math.max(0, before - after);
            done++;
          } catch (e) { skipped++; }
        }
      }
    });
    return { done, skipped, saved };
  };

  // ---------------------------------------------------------------- the command
  O.open = async function (app) {
    const doc = app.doc();
    if (!doc) return;
    const a = await D().busy(tr('Measuring...'), async () => O.audit(doc));
    const top = Math.max(1, ...a.cats.map(c => c.bytes));
    const bars = a.cats.map(c => `<div class="oz-row"><span class="oz-l">${GP.esc(c.label)}</span>
      <span class="oz-bar"><i style="width:${Math.round(c.bytes / top * 100)}%"></i></span>
      <span class="oz-n">${kb(c.bytes)}</span><span class="oz-c">${c.count ? tr('{n} items').replace('{n}', c.count) : ''}</span></div>`).join('');
    const imgRows = a.images.map(g => `<tr><td>${tr('page {n}').replace('{n}', g.page + 1)}</td><td>${g.w} × ${g.h}</td><td>${kb(g.bytes)}</td><td>${g.alpha ? tr('see-through') : (/DCT|JPX/.test(g.filter) ? tr('photo (JPEG)') : tr('lossless'))}</td></tr>`).join('');
    const pageRows = a.pages.map(p => `<tr><td>${tr('page {n}').replace('{n}', p.page + 1)}</td><td>${kb(p.bytes)}</td></tr>`).join('');
    const body = document.createElement('div');
    body.innerHTML = `<div class="oz">
      <p class="msg"><b>${kb(a.total)}</b> ${tr('in all')}${a.imageCount ? ' · ' + tr('{n} pictures').replace('{n}', a.imageCount) : ''}</p>
      <div class="oz-bars">${bars}</div>
      ${imgRows ? `<h4>${tr('The heaviest pictures')}</h4><table class="tbl"><thead><tr><th>${tr('Where')}</th><th>${tr('Pixels')}</th><th>${tr('Size')}</th><th>${tr('Kind')}</th></tr></thead><tbody>${imgRows}</tbody></table>` : ''}
      ${pageRows ? `<h4>${tr('The heaviest pages')}</h4><table class="tbl"><thead><tr><th>${tr('Page')}</th><th>${tr('Pictures on it')}</th></tr></thead><tbody>${pageRows}</tbody></table>` : ''}
      <p class="hint">${tr('Sizes are the compressed sizes inside the file, so they add up to roughly the file size.')}</p></div>`;
    const go = await D().modal(tr('File size'), body, [
      { label: tr('Close'), value: null },
      { label: tr('Make it smaller...'), value: true, primary: true },
    ], { wide: true });
    if (!go) return;

    const o = await D().form(tr('Make the file smaller'), O.fields(a), { ok: tr('Shrink'), wide: true });
    if (!o) return;
    const r = await D().busy(tr('Shrinking...'), async () => O.run(doc, o));
    const pct = r.before ? Math.round((1 - r.after / r.before) * 100) : 0;
    D().alert(tr('{b} became {a} ({p}% smaller).').replace('{b}', kb(r.before)).replace('{a}', kb(r.after)).replace('{p}', pct)
      + (r.notes.length ? '\n' + r.notes.join('; ') : '')
      + '\n' + tr('Check a few sheets, then save. Undo puts it back if it went too far.'), tr('File size'));
  };

  GP.optimize = O;
})();
