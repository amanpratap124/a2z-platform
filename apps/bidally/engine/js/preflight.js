/* Preflight: will this sheet come out of the plotter the way it looks on screen?
 *
 * Foxit checks against the print industry's standards (PDF/X and friends). Those matter for a press,
 * but a millwork shop's real questions are different: is every font inside the file, is a scan sharp
 * enough to plot at full size, is a line so thin the plotter will drop it, is the sheet the size it
 * claims to be, is anything hanging off the edge, is there a colour the printer has to guess at. So
 * there are profiles for both: PDF/X-4 and PDF/X-1a by the book, and "Plot a drawing set" and
 * "Issue to a customer" by what actually goes wrong. Every problem names the page it is on, and
 * nothing is reported as a problem unless it is one - warnings say so. */
(function () {
  'use strict';
  const GP = window.GP, tr = GP.tr;
  const D = () => GP.dialogs;
  const F = {};

  F.PROFILES = [
    {
      id: 'plot', name: () => tr('Plot a drawing set'),
      about: () => tr('What goes wrong on a plotter: fonts that are not in the file, scans too coarse to print, lines too thin to come out, sheets that are not the size they claim, work outside the printable area.'),
      checks: ['fonts', 'imagedpi', 'hairlines', 'sheetsize', 'outside', 'annots', 'layers', 'encrypted'],
      options: { minDpi: 200, minLine: 0.1 },
    },
    {
      id: 'issue', name: () => tr('Issue to a customer'),
      about: () => tr('Everything in the plot check, plus the things that embarrass you after the file has left: comments still on the sheet, redactions never applied, metadata that names the wrong job, an empty title.'),
      checks: ['fonts', 'imagedpi', 'hairlines', 'sheetsize', 'markups', 'redactions', 'metadata', 'js', 'encrypted'],
      options: { minDpi: 150, minLine: 0.1 },
    },
    {
      id: 'pdfx4', name: () => 'PDF/X-4',
      about: () => tr('The print industry standard most presses ask for today: fonts embedded, an output intent, no transparency trouble, a trim box, no scripts.'),
      checks: ['fonts', 'outputintent', 'trimbox', 'rgb', 'js', 'encrypted', 'imagedpi', 'spotnames'],
      options: { minDpi: 225, minLine: 0.05 },
    },
    {
      id: 'pdfx1a', name: () => 'PDF/X-1a',
      about: () => tr('The older press standard: CMYK or spot colour only, no transparency at all, no layers, fonts embedded, an output intent and a trim box.'),
      checks: ['fonts', 'outputintent', 'trimbox', 'rgb', 'transparency', 'layers', 'js', 'encrypted', 'imagedpi'],
      options: { minDpi: 225, minLine: 0.05 },
    },
    {
      id: 'archive', name: () => tr('Keep as a record (PDF/A-2b)'),
      about: () => tr('Hands over to the PDF/A check, which also converts.'),
      checks: ['pdfa'], options: {},
    },
  ];
  const profile = id => F.PROFILES.find(p => p.id === id || p.id === String(id).replace(/^pdfa-?/, 'archive')) || F.PROFILES[0];

  // ---------------------------------------------------------------- the checks
  // Each one is given the document and the options, and adds {page, text, severity, fix} entries.
  // severity: 'problem' (it will go wrong), 'warn' (look at it), 'note' (worth knowing).
  const CHECKS = {
    encrypted(doc, o, add) {
      try { if ((doc.mdoc.getMetaData('encryption') || 'none').toLowerCase() !== 'none') add(null, tr('The file is encrypted, so some plotters and printers will refuse it'), 'warn'); } catch (e) { }
    },
    fonts(doc, o, add) {
      for (const p of GP.pdfa.check(doc, '2b')) if (/not embedded|Type 3/.test(p.text)) add(p.page, p.text, 'problem', tr('Plot the sheet again with the font embedded, or replace that text'));
    },
    imagedpi(doc, o, add) {
      const min = o.minDpi || 200;
      for (let i = 0; i < doc.pageCount; i++) {
        for (const g of placedImages(doc, i)) {
          if (!g.wPt || !g.hPt) continue;
          const dpi = Math.min(g.w / (g.wPt / 72), g.h / (g.hPt / 72));
          if (!isFinite(dpi) || dpi <= 0) continue;
          if (dpi < min * 0.6) add(i, tr('A picture is only {d} dpi where it is placed; under {m} dpi it looks coarse when plotted').replace('{d}', Math.round(dpi)).replace('{m}', min), 'problem', tr('Rescan or re-export that picture at a higher resolution'));
          else if (dpi < min) add(i, tr('A picture is {d} dpi where it is placed, below the {m} dpi this check asks for').replace('{d}', Math.round(dpi)).replace('{m}', min), 'warn');
        }
      }
    },
    hairlines(doc, o, add) {
      const min = o.minLine == null ? 0.1 : +o.minLine;        // points
      for (let i = 0; i < doc.pageCount; i++) {
        const w = thinnestLine(doc, i);
        if (w == null) continue;
        if (w === 0) add(i, tr('A line is set to zero width; every device draws that differently, and some drop it'), 'problem', tr('Give those lines a real width, 0.18 pt or more'));
        else if (w < min) add(i, tr('The thinnest line on the sheet is {w} pt, below {m} pt; a plotter may not put it down').replace('{w}', +w.toFixed(3)).replace('{m}', min), 'warn');
      }
    },
    sheetsize(doc, o, add) {
      const sizes = new Map();
      for (let i = 0; i < doc.pageCount; i++) {
        const b = doc.bounds(i), w = round(b[2] - b[0]), h = round(b[3] - b[1]);
        const key = Math.min(w, h) + 'x' + Math.max(w, h);
        sizes.set(key, (sizes.get(key) || 0) + 1);
      }
      if (sizes.size > 1) {
        const list = [...sizes].sort((a, b) => b[1] - a[1]);
        add(null, tr('The set has {n} different sheet sizes ({s}); a plotter set to one of them will scale or clip the rest').replace('{n}', sizes.size).replace('{s}', list.map(([k, n]) => inches(k) + ' ×' + n).join(', ')), 'warn');
      }
      for (let i = 0; i < doc.pageCount; i++) {
        const b = doc.bounds(i), mb = mediaOf(doc, i);
        if (!mb) continue;
        if (Math.abs((b[2] - b[0]) - (mb[2] - mb[0])) > 1 || Math.abs((b[3] - b[1]) - (mb[3] - mb[1])) > 1)
          add(i, tr('The sheet is cropped to {c} but the paper behind it is {m}; what is outside the crop is still in the file').replace('{c}', inchPair(b)).replace('{m}', inchPair(mb)), 'note');
      }
    },
    outside(doc, o, add) {
      const margin = o.margin == null ? 6 : +o.margin;         // points a plotter cannot reach
      for (let i = 0; i < doc.pageCount; i++) {
        const b = doc.bounds(i);
        const marks = doc.markups[i] || [];
        for (const m of marks) {
          const r = m.rect || (m.pts && GP.bboxOf(m.pts));
          if (!r) continue;
          if (r[0] < b[0] + margin || r[1] < b[1] + margin || r[2] > b[2] - margin || r[3] > b[3] - margin) {
            add(i, tr('A markup reaches the very edge of the sheet; most plotters cannot print the last few millimetres'), 'warn');
            break;
          }
        }
      }
    },
    markups(doc, o, add) {
      const n = doc.allMarkups().filter(m => m.kind !== 'redact').length;
      if (n) add(null, tr('{n} markups are still on the drawing; flatten them or take them off before the file goes out').replace('{n}', n), 'warn', tr('Review > Flatten markups, or Delete all markups'));
    },
    redactions(doc, o, add) {
      const r = doc.allMarkups().filter(m => m.kind === 'redact');
      if (r.length) add(r[0].page, tr('{n} redaction marks have been drawn but never applied, so what is under them is still in the file').replace('{n}', r.length), 'problem', tr('Protect > Apply redactions'));
    },
    metadata(doc, o, add) {
      try {
        const t = doc.mdoc.getMetaData('info:Title') || '';
        if (!t.trim()) add(null, tr('The document has no title; some systems file it by the title rather than the file name'), 'note');
        const a = doc.mdoc.getMetaData('info:Author') || '';
        if (!a.trim()) add(null, tr('The document has no author'), 'note');
      } catch (e) { }
    },
    js(doc, o, add) {
      for (const p of GP.pdfa.check(doc, '2b')) if (/scripts|XFA/.test(p.text)) add(p.page, p.text, 'problem', tr('Protect > Sanitize document'));
    },
    layers(doc, o, add) {
      try {
        const oc = doc.mdoc.getTrailer().get('Root').get('OCProperties');
        if (oc && !oc.isNull()) add(null, tr('The drawing has layers; whether a layer prints depends on the reader, so flatten before issuing'), 'warn');
      } catch (e) { }
    },
    annots(doc, o, add) {
      for (let i = 0; i < doc.pageCount; i++) {
        try {
          for (const a of doc.page(i).getAnnotations() || []) {
            const ob = a.getObject(), f = ob.get('F');
            const flags = f && !f.isNull() ? f.asNumber() : 0;
            if (!(flags & 4)) { add(i, tr('A comment is not marked as printing, so it will not come out on the plot'), 'note'); break; }
          }
        } catch (e) { }
      }
    },
    outputintent(doc, o, add) {
      try {
        const oi = doc.mdoc.getTrailer().get('Root').get('OutputIntents');
        if (!oi || oi.isNull() || !oi.resolve().length) add(null, tr('There is no output intent, so the printer has to guess what the colours mean'), 'problem', tr('Document > Save for archiving (PDF/A) adds the sRGB output intent'));
      } catch (e) { add(null, tr('There is no output intent'), 'problem'); }
    },
    trimbox(doc, o, add) {
      for (let i = 0; i < doc.pageCount; i++) {
        const p = box(doc, i, 'TrimBox') || box(doc, i, 'ArtBox');
        if (!p) { add(i, tr('The page has no trim box, which PDF/X requires'), 'problem'); continue; }
        const m = mediaOf(doc, i);
        if (m && (p[0] < m[0] - 0.01 || p[1] < m[1] - 0.01 || p[2] > m[2] + 0.01 || p[3] > m[3] + 0.01)) add(i, tr('The trim box reaches outside the paper'), 'problem');
      }
    },
    rgb(doc, o, add) {
      for (let i = 0; i < doc.pageCount; i++) {
        const cs = colourSpaces(doc, i);
        if (cs.has('DeviceRGB') || cs.has('CalRGB')) add(i, tr('The sheet uses RGB colour; a press works in CMYK and will convert it, which shifts the colour'), 'warn');
      }
    },
    transparency(doc, o, add) {
      for (const p of GP.pdfa.check(doc, '1b')) if (/transparen|soft mask|blend/i.test(p.text)) add(p.page, p.text, 'problem', tr('Flatten the sheet: Document > Flatten'));
    },
    spotnames(doc, o, add) {
      for (let i = 0; i < doc.pageCount; i++) for (const n of separations(doc, i))
        if (/^(All|None)$/.test(n)) add(i, tr('A separation called "{n}" is used, which prints on every plate').replace('{n}', n), 'warn');
    },
    pdfa(doc, o, add) {
      for (const p of GP.pdfa.check(doc, '2b')) add(p.page, p.text, 'problem');
    },
  };

  // ---------------------------------------------------------------- reading the page
  const round = n => Math.round(n * 10) / 10;
  const inches = key => key.split('x').map(v => (v / 72).toFixed(1)).join('" × ') + '"';
  const inchPair = b => ((b[2] - b[0]) / 72).toFixed(1) + '" × ' + ((b[3] - b[1]) / 72).toFixed(1) + '"';
  const nm = ob => { try { return ob && !ob.isNull() ? String(ob.asName ? ob.asName() : ob).replace(/^\//, '') : ''; } catch (e) { return ''; } };
  function box(doc, i, which) {
    try {
      const v = doc.page(i).getObject().getInheritable(which);
      if (!v || v.isNull()) return null;
      const a = v.resolve();
      const r = [a.get(0).asNumber(), a.get(1).asNumber(), a.get(2).asNumber(), a.get(3).asNumber()];
      return [Math.min(r[0], r[2]), Math.min(r[1], r[3]), Math.max(r[0], r[2]), Math.max(r[1], r[3])];
    } catch (e) { return null; }
  }
  const mediaOf = (doc, i) => box(doc, i, 'MediaBox');

  /** Every picture on the page with its pixel size and the size it is drawn at, read from the
   *  content stream's own transformation matrix. */
  function placedImages(doc, i) {
    const out = [];
    let res, content = '';
    try {
      const p = doc.page(i).getObject();
      res = p.getInheritable('Resources').resolve();
      content = doc.pageContent ? doc.pageContent(i) : readContent(doc, i);
    } catch (e) { return out; }
    let xo; try { xo = res.get('XObject').resolve(); } catch (e) { return out; }
    if (!xo || xo.isNull()) return out;
    const px = {};
    xo.forEach((ref, key) => {
      try {
        const x = ref.resolve();
        if (nm(x.get('Subtype')) !== 'Image') return;
        px[key] = { w: x.get('Width').asNumber(), h: x.get('Height').asNumber() };
      } catch (e) { }
    });
    if (!Object.keys(px).length) return out;
    // walk the content stream keeping the matrix, so a picture's drawn size is known
    const stack = [], re = /q|Q|([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s+cm|\/([^\s/]+)\s+Do/g;
    let cur = [1, 0, 0, 1, 0, 0], m;
    const mul = (a, b) => [a[0] * b[0] + a[1] * b[2], a[0] * b[1] + a[1] * b[3], a[2] * b[0] + a[3] * b[2], a[2] * b[1] + a[3] * b[3], a[4] * b[0] + a[5] * b[2] + b[4], a[4] * b[1] + a[5] * b[3] + b[5]];
    while ((m = re.exec(content))) {
      if (m[0] === 'q') stack.push(cur.slice());
      else if (m[0] === 'Q') cur = stack.pop() || [1, 0, 0, 1, 0, 0];
      else if (m[7]) { const g = px[m[7]]; if (g) out.push({ w: g.w, h: g.h, wPt: Math.hypot(cur[0], cur[1]), hPt: Math.hypot(cur[2], cur[3]) }); }
      else cur = mul([+m[1], +m[2], +m[3], +m[4], +m[5], +m[6]], cur);
    }
    return out;
  }
  function readContent(doc, i) {
    try {
      const p = doc.page(i).getObject(), c = p.get('Contents');
      if (!c || c.isNull()) return '';
      const parts = [];
      if (c.isArray && c.isArray()) { const a = c.resolve(); for (let k = 0; k < a.length; k++) parts.push(a.get(k).readStream().asString()); }
      else parts.push(c.readStream().asString());
      return parts.join('\n');
    } catch (e) { return ''; }
  }
  /** The thinnest stroke width set anywhere on the page (in page points). */
  function thinnestLine(doc, i) {
    const c = readContent(doc, i);
    if (!c) return null;
    let min = null, m;
    const re = /([-\d.]+)\s+w\b/g;
    while ((m = re.exec(c))) { const v = Math.abs(+m[1]); if (!isFinite(v)) continue; if (min == null || v < min) min = v; }
    return min;
  }
  function colourSpaces(doc, i) {
    const set = new Set(), c = readContent(doc, i);
    if (/\b(rg|RG)\b/.test(c)) set.add('DeviceRGB');
    if (/\b(k|K)\b/.test(c)) set.add('DeviceCMYK');
    if (/\b(g|G)\b/.test(c)) set.add('DeviceGray');
    try {
      const res = doc.page(i).getObject().getInheritable('Resources').resolve();
      const cs = res.get('ColorSpace');
      if (cs && !cs.isNull()) cs.resolve().forEach(ref => { const v = ref.isIndirect && ref.isIndirect() ? ref.resolve() : ref; set.add(nm(v.isArray && v.isArray() ? v.get(0) : v)); });
    } catch (e) { }
    return set;
  }
  function separations(doc, i) {
    const out = [];
    try {
      const res = doc.page(i).getObject().getInheritable('Resources').resolve();
      const cs = res.get('ColorSpace');
      if (!cs || cs.isNull()) return out;
      cs.resolve().forEach(ref => {
        const v = ref.isIndirect && ref.isIndirect() ? ref.resolve() : ref;
        if (v.isArray && v.isArray() && nm(v.get(0)) === 'Separation') out.push(nm(v.get(1)));
      });
    } catch (e) { }
    return out;
  }

  /** Run a profile. Returns [{page, text, severity, fix}] with page counted from 0, null = whole file. */
  F.check = function (doc, profileId, opts) {
    const prof = profile(profileId);
    const o = Object.assign({}, prof.options, opts || {});
    const out = [], seen = new Set();
    const add = (page, text, severity, fix) => {
      const k = page + '|' + text;
      if (seen.has(k)) return;
      seen.add(k);
      out.push({ page, text, severity: severity || 'problem', fix: fix || '' });
    };
    for (const id of prof.checks) { try { CHECKS[id](doc, o, add); } catch (e) { add(null, tr('The {c} check could not finish: {e}').replace('{c}', id).replace('{e}', e.message), 'note'); } }
    const rank = { problem: 0, warn: 1, note: 2 };
    return out.sort((a, b) => rank[a.severity] - rank[b.severity] || (a.page == null ? -1 : b.page == null ? 1 : a.page - b.page));
  };
  F.CHECKS = CHECKS;

  // ---------------------------------------------------------------- the command
  F.open = async function (app) {
    const doc = app.doc();
    if (!doc) return;
    const o = await D().form(tr('Preflight: check before plotting or issuing'), [
      { key: 'profile', label: tr('Check against'), type: 'select', options: F.PROFILES.map(p => [p.id, p.name()]), value: GP.settings.get('preflight_profile', 'plot') },
      { key: 'minDpi', label: tr('Pictures should be at least this many dpi where they sit'), type: 'number', min: 50, max: 1200, step: 25, value: +GP.settings.get('preflight_dpi', 200) },
      { key: 'minLine', label: tr('Lines should be at least this many points thick'), type: 'number', min: 0, max: 2, step: 0.01, value: +GP.settings.get('preflight_line', 0.1) },
      { type: 'html', html: `<p class="hint">${tr('Nothing is changed: this reads the drawing and tells you what will go wrong.')}</p>` },
    ], { ok: tr('Check'), wide: true });
    if (!o) return;
    GP.settings.set('preflight_profile', o.profile);
    GP.settings.set('preflight_dpi', +o.minDpi);
    GP.settings.set('preflight_line', +o.minLine);
    if (o.profile === 'archive') return GP.pdfa.open(app);
    const list = await D().busy(tr('Reading the drawing...'), async () => F.check(doc, o.profile, { minDpi: +o.minDpi, minLine: +o.minLine }));
    const prof = profile(o.profile);
    const by = s => list.filter(x => x.severity === s);
    const label = { problem: tr('Will go wrong'), warn: tr('Worth a look'), note: tr('Worth knowing') };
    const rows = s => by(s).map(x => `<tr><td>${x.page == null ? tr('whole file') : tr('page {n}').replace('{n}', x.page + 1)}</td><td>${GP.esc(x.text)}</td><td class="pf-fix">${GP.esc(x.fix)}</td></tr>`).join('');
    const body = document.createElement('div');
    body.innerHTML = `<p class="hint">${GP.esc(prof.about())}</p>
      <p class="msg">${by('problem').length
        ? '<b>' + tr('{n} things will go wrong.').replace('{n}', by('problem').length) + '</b>'
        : '<b>' + tr('Nothing found that will go wrong.') + '</b>'}
        ${by('warn').length ? ' ' + tr('{n} worth a look.').replace('{n}', by('warn').length) : ''}</p>
      ${['problem', 'warn', 'note'].filter(s => by(s).length).map(s => `<h4>${label[s]}</h4>
        <table class="tbl"><thead><tr><th>${tr('Where')}</th><th>${tr('What')}</th><th>${tr('What to do')}</th></tr></thead><tbody>${rows(s)}</tbody></table>`).join('')}`;
    const save = await D().modal(tr('Preflight'), body, [
      { label: tr('Close'), value: null },
      ...(list.length ? [{ label: tr('Save as a report'), value: true, primary: true }] : []),
    ], { wide: true });
    if (!save) return;
    const base = (doc.name || 'document').replace(/\.pdf$/i, '');
    const data = GP.reports.docx(tr('Preflight report'), [
      { p: base + ' · ' + prof.name() + ' · ' + new Date().toLocaleString() },
      ...['problem', 'warn', 'note'].filter(s => by(s).length).map(s => ({
        h: label[s],
        head: [tr('Where'), tr('What'), tr('What to do')],
        rows: by(s).map(x => [x.page == null ? tr('whole file') : String(x.page + 1), x.text, x.fix]),
      })),
    ]);
    GP.download(data, base + ' - ' + tr('preflight') + '.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
  };

  GP.preflight = F;
})();
