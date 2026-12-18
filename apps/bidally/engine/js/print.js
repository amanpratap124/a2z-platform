/* Printing: paper size and orientation, Fit to paper / Actual size / a percentage / To scale (print a
 * 1/4" = 1'-0" sheet at 1/8" = 1'-0" on smaller paper), tiling a large sheet over several pieces of
 * paper with an overlap, margins, markups on or off, and presets (the form's own preset bar).
 * Batch print sends several open documents in one job.
 *
 * Each sheet is drawn as a picture at the quality asked (capped so huge sheets fit in memory) and laid
 * out on paper with CSS inches, so the browser's print dialog gets exactly the paper and the size. */
(function () {
  'use strict';
  const GP = window.GP, tr = GP.tr;
  const PR = GP.print = {};
  const D = () => GP.dialogs;

  PR.PAPERS = [
    ['page', tr('Same as the page'), 0, 0],
    ['letter', 'Letter (8.5 x 11 in)', 8.5, 11], ['legal', 'Legal (8.5 x 14 in)', 8.5, 14], ['tabloid', 'Tabloid / ANSI B (11 x 17 in)', 11, 17],
    ['ansic', 'ANSI C (17 x 22 in)', 17, 22], ['ansid', 'ANSI D (22 x 34 in)', 22, 34], ['ansie', 'ANSI E (34 x 44 in)', 34, 44],
    ['archa', 'ARCH A (9 x 12 in)', 9, 12], ['archb', 'ARCH B (12 x 18 in)', 12, 18], ['archc', 'ARCH C (18 x 24 in)', 18, 24], ['archd', 'ARCH D (24 x 36 in)', 24, 36], ['arche1', 'ARCH E1 (30 x 42 in)', 30, 42], ['arche', 'ARCH E (36 x 48 in)', 36, 48],
    ['a4', 'A4 (210 x 297 mm)', 8.268, 11.693], ['a3', 'A3 (297 x 420 mm)', 11.693, 16.535], ['a2', 'A2 (420 x 594 mm)', 16.535, 23.386], ['a1', 'A1 (594 x 841 mm)', 23.386, 33.110], ['a0', 'A0 (841 x 1189 mm)', 33.110, 46.811],
  ];
  const paperOf = id => PR.PAPERS.find(p => p[0] === id) || PR.PAPERS[1];

  /** The scale factor (paper inches per page inch) for a page, or {error}. */
  PR.factor = function (doc, i, o, area) {
    const b = doc.bounds(i), pw = (b[2] - b[0]) / 72, ph = (b[3] - b[1]) / 72;
    if (o.scaling === 'fit') return Math.min(area[0] / pw, area[1] / ph);
    if (o.scaling === 'percent') return Math.max(1, +o.percent || 100) / 100;
    if (o.scaling === 'scale') {
      const sc = doc.scale(i);
      if (!sc.ok) return { error: tr('Page {n} has no scale set: set its scale, or print at a percentage').replace('{n}', i + 1) };
      const pre = GP.measure.PRESETS.find(p => p[0] === o.scaleTo);
      if (!pre) return { error: tr('Choose the scale to print at') };
      return (sc.f / GP.measure.PT_M) / pre[1];
    }
    return 1;           // actual size
  };

  /** Lay out pages on paper: [{page, paper: [w, h], img: [left, top, w, h], clip: [x, y, w, h], label}] in inches. */
  PR.layout = function (doc, pages, o) {
    const out = [], m = Math.max(0, +o.margin || 0);
    for (const i of pages) {
      const b = doc.bounds(i), pw = (b[2] - b[0]) / 72, ph = (b[3] - b[1]) / 72;
      let P = paperOf(o.paper);
      let W = P[2] || pw, H = P[3] || ph;
      // orientation: as asked, or the one that suits the page
      const land = o.orient === 'landscape' || (o.orient !== 'portrait' && (P[0] === 'page' ? pw > ph : pw > ph));
      if (P[0] !== 'page' && (land ? W < H : W > H)) [W, H] = [H, W];
      const area = [Math.max(0.5, W - 2 * m), Math.max(0.5, H - 2 * m)];
      const f = PR.factor(doc, i, o, area);
      if (f && f.error) throw new Error(f.error);
      const ow = pw * f, oh = ph * f;
      if (o.tile && (ow > area[0] + 1e-6 || oh > area[1] + 1e-6)) {
        const ov = Math.max(0, Math.min(+o.overlap || 0, Math.min(area[0], area[1]) / 2));
        const nx = Math.max(1, Math.ceil((ow - ov) / (area[0] - ov) - 1e-9)), ny = Math.max(1, Math.ceil((oh - ov) / (area[1] - ov) - 1e-9));
        for (let r = 0; r < ny; r++) for (let c = 0; c < nx; c++) {
          out.push({ page: i, paper: [W, H], img: [m - c * (area[0] - ov), m - r * (area[1] - ov), ow, oh], clip: [m, m, area[0], area[1]], label: tr('Page {p}, tile {t} of {n} (row {r}, column {c})').replace('{p}', i + 1).replace('{t}', r * nx + c + 1).replace('{n}', nx * ny).replace('{r}', r + 1).replace('{c}', c + 1), tile: [r, c, ny, nx] });
        }
        continue;
      }
      // one piece of paper: centered in the printable area (cut off if bigger)
      out.push({ page: i, paper: [W, H], img: [m + (area[0] - ow) / 2, m + (area[1] - oh) / 2, ow, oh], clip: [m, m, area[0], area[1]], label: '', over: ow > area[0] + 0.01 || oh > area[1] + 0.01, f });
    }
    return out;
  };

  /** The print form. */
  PR.form = function (title, extra = []) {
    const S = GP.settings;
    return D().form(title, extra.concat([
      { key: 'pages', label: tr('Pages (empty = all)'), value: '' },
      { key: 'paper', label: tr('Paper'), type: 'select', value: S.get('print_paper', 'page'), options: PR.PAPERS.map(p => [p[0], p[1]]) },
      { key: 'orient', label: tr('Orientation'), type: 'select', value: 'auto', options: [['auto', tr('As the page')], ['portrait', tr('Portrait')], ['landscape', tr('Landscape')]] },
      { key: 'scaling', label: tr('Size'), type: 'select', value: 'fit', options: [['fit', tr('Fit to the paper')], ['actual', tr('Actual size (100%)')], ['percent', tr('A percentage')], ['scale', tr('To a drawing scale')]] },
      { key: 'percent', label: tr('Percentage'), type: 'number', value: 100, min: 1, max: 1000, step: 1 },
      { key: 'scaleTo', label: tr('Print at the scale'), type: 'select', value: '1/8" = 1\'-0"', options: GP.measure.PRESETS.slice(1).map(p => [p[0], p[0]]) },
      { key: 'tile', label: tr('Tile over several sheets of paper when it is bigger'), type: 'checkbox', value: false },
      { key: 'overlap', label: tr('Tile overlap (in)'), type: 'number', value: 0.5, min: 0, step: 0.125 },
      { key: 'margin', label: tr('Margin (in)'), type: 'number', value: 0.25, min: 0, step: 0.125 },
      { key: 'markups', label: tr('Print markups'), type: 'checkbox', value: true },
      { key: 'dpi', label: tr('Quality'), type: 'select', options: [['150', tr('Normal (150 dpi)')], ['300', tr('High (300 dpi)')], ['100', tr('Draft (100 dpi)')]], value: '150' },
      { type: 'html', html: `<p class="hint">${GP.esc(tr('To a drawing scale prints a sheet so a scale ruler reads it at the new scale (a 1/4" = 1\'-0" sheet at 1/8" = 1\'-0" comes out half size). In the print dialog, set the same paper and "Actual size" (no fitting). Save the settings you use as a preset with the bar at the top.'))}</p>` },
    ]), { ok: tr('Print'), wide: true, onOpen: el => {
      const show = () => {
        const v = k => el.querySelector(`[data-key="${k}"]`), row = k => v(k) && v(k).closest('.form-row');
        const sc = v('scaling').value;
        if (row('percent')) row('percent').hidden = sc !== 'percent';
        if (row('scaleTo')) row('scaleTo').hidden = sc !== 'scale';
        if (row('overlap')) row('overlap').hidden = !v('tile').checked;
      };
      el.addEventListener('change', show); show();
    } });
  };

  /** Build the print job (pictures laid out on paper) and open the print dialog. Returns the layout. */
  PR.run = async function (jobs, o, opts = {}) {
    const sheets = [];
    for (const j of jobs) for (const s of PR.layout(j.doc, j.pages, o)) sheets.push(Object.assign({ doc: j.doc }, s));
    if (!sheets.length) return [];
    if (opts.layoutOnly) return sheets;
    const M = GP.engine, urls = new Map();
    await D().busy(tr('Preparing pages...'), async set => {
      let k = 0;
      sheets.forEach(s => { s.doc._rid2 = s.doc._rid2 || Math.random(); });
      const seen = new Map();
      for (const s of sheets) {
        const key = s.doc._rid2 + ':' + s.page;
        if (seen.has(key)) { s.url = seen.get(key); continue; }
        set(tr('Preparing page {n} of {m}...').replace('{n}', ++k).replace('{m}', sheets.length));
        await new Promise(res => setTimeout(res, 0));
        const copy = s.doc._printCopy && s.doc._printCopy.markups === !!o.markups ? s.doc._printCopy.doc : (s.doc._printCopy = { markups: !!o.markups, doc: s.doc.renderCopy(!!o.markups) }).doc;
        const page = copy.loadPage(s.page), b = page.getBounds();
        // enough pixels for the printed size at the quality asked, within a memory cap
        let dpi = +o.dpi * Math.max(0.05, s.img[2] / ((b[2] - b[0]) / 72));
        const px = ((b[2] - b[0]) / 72 * dpi) * ((b[3] - b[1]) / 72 * dpi);
        if (px > 60e6) dpi *= Math.sqrt(60e6 / px);
        const pix = page.toPixmap(M.Matrix.scale(dpi / 72, dpi / 72), M.ColorSpace.DeviceRGB, false, true);
        const url = URL.createObjectURL(new Blob([pix.asJPEG(90)], { type: 'image/jpeg' }));
        try { pix.destroy(); page.destroy && page.destroy(); } catch (e) { }
        urls.set(key, url); seen.set(key, url); s.url = url;
      }
      for (const j of jobs) { try { j.doc._printCopy && j.doc._printCopy.doc.destroy && j.doc._printCopy.doc.destroy(); } catch (e) { } delete j.doc._printCopy; }
    });
    const P = sheets[0].paper, mixed = sheets.some(s => Math.abs(s.paper[0] - P[0]) > 0.01 || Math.abs(s.paper[1] - P[1]) > 0.01);
    const css = `@page{size:${P[0]}in ${P[1]}in;margin:0}html,body{margin:0;padding:0}.sheet{position:relative;overflow:hidden;page-break-after:always;break-after:page}.clip{position:absolute;overflow:hidden}.clip img{position:absolute;display:block}.lbl{position:absolute;left:0.1in;bottom:0.04in;font:7pt Arial,sans-serif;color:#555}` +
      (mixed ? sheets.map((s, n) => `@page p${n}{size:${s.paper[0]}in ${s.paper[1]}in;margin:0}.s${n}{page:p${n}}`).join('') : '');
    const html = sheets.map((s, n) => `<div class="sheet s${n}" style="width:${s.paper[0]}in;height:${s.paper[1]}in"><div class="clip" style="left:${s.clip[0]}in;top:${s.clip[1]}in;width:${s.clip[2]}in;height:${s.clip[3]}in"><img src="${s.url}" style="left:${(s.img[0] - s.clip[0]).toFixed(4)}in;top:${(s.img[1] - s.clip[1]).toFixed(4)}in;width:${s.img[2].toFixed(4)}in;height:${s.img[3].toFixed(4)}in"></div>${s.label ? `<div class="lbl">${GP.esc(s.label)}</div>` : ''}</div>`).join('');
    const f = document.createElement('iframe');
    f.className = 'gp-print-frame';
    f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
    document.body.appendChild(f);
    const d2 = f.contentDocument;
    d2.open(); d2.write(`<!doctype html><html><head><style>${css}</style></head><body>${html}</body></html>`); d2.close();
    await new Promise(res => { let n = 0; const imgs = d2.images; if (!imgs.length) res(); for (const im of imgs) { if (im.complete) { if (++n === imgs.length) res(); } else im.onload = im.onerror = () => { if (++n === imgs.length) res(); }; } });
    PR.lastFrame = f;
    if (!opts.noDialog) { f.contentWindow.focus(); f.contentWindow.print(); }
    setTimeout(() => { f.remove(); urls.forEach(u => URL.revokeObjectURL(u)); }, opts.keep || 60000);
    return sheets;
  };

  const pagesOf = (doc, spec) => D().parseRange(spec, doc.pageCount);
  PR.pagesOf = pagesOf;

  PR.open = async function (app) {
    const doc = app.doc(); if (!doc) return;
    const r = await PR.form(tr('Print'));
    if (!r) return;
    GP.settings.set('print_paper', r.paper);
    try { return await PR.run([{ doc, pages: pagesOf(doc, r.pages) }], r); }
    catch (e) { D().alert(String(e.message || e)); }
  };

  /** Batch print: several open documents in one print job. */
  PR.batch = async function (app) {
    const docs = app.docs.map(e => e.view ? e.view.doc : e.doc).filter(Boolean);
    if (!docs.length) return D().alert(tr('Open the documents to print first.'));
    const extra = [{ type: 'html', html: `<h4 class="cs-h">${GP.esc(tr('Documents'))}</h4>` }].concat(docs.map((d, k) => ({ key: 'd' + k, label: d.name + '  (' + tr('{n} pages').replace('{n}', d.pageCount) + ')', type: 'checkbox', value: true })));
    const r = await PR.form(tr('Batch print'), extra);
    if (!r) return;
    const jobs = docs.map((d, k) => r['d' + k] ? { doc: d, pages: pagesOf(d, r.pages) } : null).filter(Boolean);
    if (!jobs.length) return;
    try { return await PR.run(jobs, r); }
    catch (e) { D().alert(String(e.message || e)); }
  };
})();
