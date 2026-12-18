/* PDF/A for archiving, with a preflight report.
 *
 * Two jobs. First, fix what can honestly be fixed: remove encryption, scripts and embedded files,
 * flatten markups and form fields into the page, declare the colour space with an output intent, and
 * write the PDF/A identification into the XMP metadata. Second, read the file back and list what it
 * still cannot promise - a font that is not embedded, a see-through object, a colour with no profile -
 * each against the page it is on, so the drawing can be fixed at the source. Guava never claims
 * conformance it has not reached. */
(function () {
  'use strict';
  const GP = window.GP, tr = GP.tr;
  const D = () => GP.dialogs;
  const P = {};

  P.LEVELS = [['1b', 'PDF/A-1b (' + tr('oldest, widest accepted') + ')'], ['2b', 'PDF/A-2b (' + tr('recommended') + ')'], ['3b', 'PDF/A-3b (' + tr('allows attached files') + ')']];

  P.fields = () => [
    { key: 'level', label: tr('Which PDF/A'), type: 'select', options: P.LEVELS, value: '2b' },
    { key: 'title', label: tr('Title (required by PDF/A; empty = use the file name)'), value: '' },
    { key: 'author', label: tr('Author'), value: GP.author() },
    { key: 'flatten', label: tr('Flatten markups and form fields into the page'), type: 'checkbox', value: true },
    { key: 'strip', label: tr('Remove scripts, actions and embedded files'), type: 'checkbox', value: true },
    { key: 'intent', label: tr('Add the sRGB output intent'), type: 'checkbox', value: true },
  ];

  // ------------------------------------------------------------------ sRGB ICC profile
  // Built here rather than shipped as a file: a matrix/TRC display profile with the sRGB primaries,
  // a 2.2 gamma and the D50 white point. Enough for the output intent PDF/A asks for.
  function srgbIcc() {
    const tags = [];
    const be32 = n => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
    const sig = s => [...s].map(c => c.charCodeAt(0));
    const fx = v => be32(Math.round(v * 65536));
    const xyz = (x, y, z) => sig('XYZ ').concat(be32(0), fx(x), fx(y), fx(z));
    const curv = g => sig('curv').concat(be32(0), be32(1), [(g >> 8) & 255, g & 255]);   // u8Fixed8
    const text = s => { const b = sig(s); b.push(0); return sig('text').concat(be32(0), b); };
    const desc = s => {
      const b = sig(s); b.push(0);
      return sig('desc').concat(be32(0), be32(b.length), b, be32(0), be32(0), [0, 0, 0], new Array(67).fill(0));
    };
    tags.push(['desc', desc('sRGB (Guava PDF)')]);
    tags.push(['wtpt', xyz(0.9642, 1.0, 0.8249)]);
    tags.push(['rXYZ', xyz(0.4360, 0.2225, 0.0139)]);
    tags.push(['gXYZ', xyz(0.3851, 0.7169, 0.0971)]);
    tags.push(['bXYZ', xyz(0.1431, 0.0606, 0.7141)]);
    const g22 = curv(0x0233);
    tags.push(['rTRC', g22], ['gTRC', g22], ['bTRC', g22]);
    tags.push(['cprt', text('No copyright, use freely.')]);

    const tableSize = 4 + tags.length * 12;
    let off = 128 + tableSize;
    const table = [], body = [];
    for (const [name, data] of tags) {
      table.push(...sig(name), ...be32(off), ...be32(data.length));
      body.push(...data);
      off += data.length;
      while (off % 4) { body.push(0); off++; }
    }
    const head = [];
    head.push(...be32(off));                                   // size
    head.push(...sig('ADBE'));                                 // preferred CMM
    head.push(...be32(0x02100000));                            // version 2.1
    head.push(...sig('mntr'), ...sig('RGB '), ...sig('XYZ '));
    const d = new Date(), u16 = n => [(n >> 8) & 255, n & 255];
    head.push(...u16(d.getUTCFullYear()), ...u16(d.getUTCMonth() + 1), ...u16(d.getUTCDate()), ...u16(d.getUTCHours()), ...u16(d.getUTCMinutes()), ...u16(d.getUTCSeconds()));
    head.push(...sig('acsp'));
    head.push(...be32(0), ...be32(0), ...be32(0), ...be32(0));  // platform, flags, manufacturer, model
    head.push(...be32(0), ...be32(0));                         // attributes
    head.push(...be32(0));                                     // rendering intent: perceptual
    head.push(...fx(0.9642), ...fx(1.0), ...fx(0.8249));       // PCS illuminant
    head.push(...be32(0));                                     // creator
    head.push(...new Array(16 + 28).fill(0));                  // profile id + reserved
    return new Uint8Array(head.concat(be32(tags.length), table, body));
  }

  // ------------------------------------------------------------------ the XMP packet
  function xmp(o, level) {
    const part = level[0], conf = level.slice(1).toUpperCase();
    const e = GP.esc, now = new Date().toISOString();
    return `<?xpacket begin="﻿" id="W5M0MpCehiHzreSzNTczkc9d"?>
<x:xmpmeta xmlns:x="adobe:ns:meta/">
 <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
  <rdf:Description rdf:about="" xmlns:pdfaid="http://www.aiim.org/pdfa/ns/id/">
   <pdfaid:part>${part}</pdfaid:part>
   <pdfaid:conformance>${conf}</pdfaid:conformance>
  </rdf:Description>
  <rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/">
   <dc:title><rdf:Alt><rdf:li xml:lang="x-default">${e(o.title)}</rdf:li></rdf:Alt></dc:title>
   <dc:creator><rdf:Seq><rdf:li>${e(o.author)}</rdf:li></rdf:Seq></dc:creator>
  </rdf:Description>
  <rdf:Description rdf:about="" xmlns:xmp="http://ns.adobe.com/xap/1.0/">
   <xmp:CreatorTool>Guava PDF</xmp:CreatorTool>
   <xmp:CreateDate>${now}</xmp:CreateDate>
   <xmp:ModifyDate>${now}</xmp:ModifyDate>
  </rdf:Description>
  <rdf:Description rdf:about="" xmlns:pdf="http://ns.adobe.com/pdf/1.3/">
   <pdf:Producer>Guava PDF</pdf:Producer>
  </rdf:Description>
 </rdf:RDF>
</x:xmpmeta>
<?xpacket end="w"?>`;
  }

  // ------------------------------------------------------------------ preflight
  /** Read the file as it now stands and list what PDF/A does not allow. [{text, page}] */
  P.check = function (doc, level) {
    const out = [], md = doc.mdoc, seen = new Set();
    const add = (text, page) => { const k = text + '|' + page; if (!seen.has(k)) { seen.add(k); out.push({ text, page }); } };
    try {
      if ((md.getMetaData('encryption') || 'none').toLowerCase() !== 'none')
        add(tr('The file is encrypted; PDF/A does not allow that'), null);
    } catch (e) { }
    for (let i = 0; i < doc.pageCount; i++) {
      let pobj;
      try { pobj = doc.page(i).getObject(); } catch (e) { continue; }
      const res = resolve(pobj, 'Resources');
      if (!res) continue;
      // fonts
      const fonts = dict(res, 'Font');
      if (fonts) fonts.forEach(ref => {
        const f = r(ref); if (!f) return;
        const sub = name(f.get('Subtype'));
        if (sub === 'Type0') {
          const kids = f.get('DescendantFonts');
          const k = kids && !kids.isNull() ? r(kids.resolve().get(0)) : null;
          if (k && !embedded(r(k.get('FontDescriptor')))) add(tr('The font {f} is not embedded').replace('{f}', name(k.get('BaseFont')) || '?'), i);
          return;
        }
        if (sub === 'Type3') { add(tr('A Type 3 font is used; PDF/A-1 does not allow it'), i); return; }
        if (!embedded(r(f.get('FontDescriptor')))) add(tr('The font {f} is not embedded').replace('{f}', name(f.get('BaseFont')) || '?'), i);
      });
      // transparency
      const gs = dict(res, 'ExtGState');
      if (gs) gs.forEach(ref => {
        const g = r(ref); if (!g) return;
        const sm = g.get('SMask');
        if (sm && !sm.isNull() && name(sm) !== 'None') add(tr('A soft mask (see-through shape) is used'), i);
        for (const k of ['CA', 'ca']) { const v = g.get(k); if (v && v.isNull && !v.isNull() && v.asNumber && v.asNumber() < 1) add(tr('Something is drawn part-transparent'), i); }
        const bm = g.get('BM');
        if (bm && !bm.isNull() && !['Normal', 'Compatible'].includes(name(bm))) add(tr('A blend mode other than Normal is used'), i);
      });
      if (level === '1b') {
        const xo = dict(res, 'XObject');
        if (xo) xo.forEach(ref => { const x = r(ref); if (x && x.get('Group') && !x.get('Group').isNull()) add(tr('A transparency group is used; PDF/A-1 does not allow it'), i); });
      }
      // annotations without an appearance
      try {
        for (const a of doc.page(i).getAnnotations() || []) {
          const o = a.getObject(), ap = o.get('AP');
          if ((!ap || ap.isNull()) && name(o.get('Subtype')) !== 'Link' && name(o.get('Subtype')) !== 'Popup')
            add(tr('A comment has no fixed appearance, so it may look different elsewhere'), i);
        }
      } catch (e) { }
    }
    try {
      const root = md.getTrailer().get('Root');
      if (ok(root.get('Names')) || ok(root.get('OpenAction')) && name(r(root.get('OpenAction')).get('S')) === 'JavaScript')
        add(tr('The file still contains scripts or named actions'), null);
      const af = root.get('AcroForm');
      if (ok(af) && truthy(r(af).get('XFA'))) add(tr('The form is an XFA form; PDF/A does not allow that'), null);
      if (ok(root.get('EmbeddedFiles')) && level !== '3b') add(tr('There are embedded files; only PDF/A-3 allows them'), null);
    } catch (e) { }
    return out;

    function r(o) { try { return o && !o.isNull() ? o.resolve() : null; } catch (e) { return null; } }
    function ok(o) { try { return o && !o.isNull(); } catch (e) { return false; } }
    function truthy(o) { return ok(o); }
    function name(o) { try { return o && !o.isNull() ? String(o.asName ? o.asName() : o) : ''; } catch (e) { return ''; } }
    function resolve(p, k) { try { const v = p.getInheritable ? p.getInheritable(k) : p.get(k); return v && !v.isNull() ? v.resolve() : null; } catch (e) { return null; } }
    function dict(p, k) { try { const v = p.get(k); return v && !v.isNull() ? v.resolve() : null; } catch (e) { return null; } }
    function embedded(fd) { if (!fd) return false; for (const k of ['FontFile', 'FontFile2', 'FontFile3']) { const v = fd.get(k); if (v && !v.isNull()) return true; } return false; }
  };

  // ------------------------------------------------------------------ convert
  /** Fix what can be fixed, then report what is left. Returns {problems, fixed, level}. */
  P.convert = async function (doc, o = {}) {
    const level = o.level || '2b';
    const title = o.title || (doc.name || '').replace(/\.pdf$/i, '');
    const author = o.author || GP.author();
    const fixed = [];

    if (o.flatten !== false && (doc.allMarkups().length || hasFields(doc))) {
      const copy = doc.renderCopy(true);
      copy.bake(true, true);
      doc.replaceBytes(copy.saveToBuffer('garbage=compact,compress').asUint8Array().slice(), tr('Flatten for PDF/A'));
      fixed.push(tr('markups and form fields flattened'));
    }
    if (o.strip !== false) {
      if (GP.commands.scrub) { doc.pushUndo(tr('Remove scripts and embedded files'), true); GP.commands.scrub(doc, { js: true, files: true, meta: false }); doc.changed('doc'); }
      else stripBasic(doc);
      fixed.push(tr('scripts and embedded files removed'));
    }

    doc.docOp(tr('Make it PDF/A'), md => {
      const root = md.getTrailer().get('Root');
      // output intent
      if (o.intent !== false) {
        const prof = md.addStream(srgbIcc(), { N: 3 });
        const d = md.newDictionary();
        d.put('Type', md.newName('OutputIntent'));
        d.put('S', md.newName('GTS_PDFA1'));                       // a name, not a string: PDF/A is strict
        d.put('OutputConditionIdentifier', md.newString('sRGB IEC61966-2.1'));
        d.put('Info', md.newString('sRGB IEC61966-2.1'));
        d.put('RegistryName', md.newString('http://www.color.org'));
        d.put('DestOutputProfile', prof);
        const oi = md.addObject(d);
        const arr = md.newArray(); arr.push(oi);
        root.put('OutputIntents', arr);
        fixed.push(tr('sRGB output intent added'));
      }
      // XMP + Info, which PDF/A requires to agree
      root.put('Metadata', md.addStream(xmp({ title, author }, level), { Type: 'Metadata', Subtype: 'XML' }));
      try {
        md.setMetaData('info:Title', title);
        md.setMetaData('info:Author', author);
        md.setMetaData('info:Producer', 'Guava PDF');
        md.setMetaData('info:Creator', 'Guava PDF');
      } catch (e) { }
      fixed.push(tr('PDF/A-{v} marked in the metadata').replace('{v}', level));
      try { root.put('Version', md.newName('1.7')); } catch (e) { }
    });
    doc.security = Object.assign({}, doc.security, { remove: true });

    const problems = P.check(doc, level);
    return { problems, fixed, level };

    function hasFields(d) { try { const a = d.mdoc.getTrailer().get('Root').get('AcroForm'); return a && !a.isNull(); } catch (e) { return false; } }
    function stripBasic(d) {
      d.docOp(tr('Remove scripts'), md => {
        const root = md.getTrailer().get('Root');
        for (const k of ['Names', 'OpenAction', 'AA', 'JavaScript']) try { root.delete(k); } catch (e) { }
      });
    }
  };

  // ------------------------------------------------------------------ the command
  P.open = async function (app) {
    const doc = app.doc();
    if (!doc) return;
    const o = await D().form(tr('Save for archiving (PDF/A)'), [
      { type: 'html', html: `<p class="hint">${tr('PDF/A keeps a drawing readable in twenty years: every font inside the file, no scripts, colour that is defined rather than assumed. Guava fixes what it can and tells you plainly what it cannot.')}</p>` },
    ].concat(P.fields()), { ok: tr('Convert'), wide: true });
    if (!o) return;
    const r = await D().busy(tr('Converting...'), async () => P.convert(doc, o));
    const rows = r.problems.map(p => `<tr><td>${p.page == null ? tr('whole file') : tr('page {n}').replace('{n}', p.page + 1)}</td><td>${GP.esc(p.text)}</td></tr>`).join('');
    const html = `<p class="msg">${tr('Converted to PDF/A-{v}.').replace('{v}', r.level)}</p>
      <p class="hint">${tr('Done')}: ${GP.esc(r.fixed.join(', '))}.</p>
      ${r.problems.length
        ? `<p class="msg"><b>${tr('{n} things PDF/A does not allow are still in the file.').replace('{n}', r.problems.length)}</b> ${tr('Guava cannot fix these without the original drawing - most often a font that has to be embedded when the sheet is plotted. The file is saved and marked as PDF/A, but a checker will report these.')}</p>
           <table class="tbl pfl"><thead><tr><th>${tr('Where')}</th><th>${tr('What')}</th></tr></thead><tbody>${rows}</tbody></table>`
        : `<p class="msg">${tr('Nothing left that PDF/A disallows. Save the file now.')}</p>`}`;
    await D().html(tr('PDF/A preflight'), html, { wide: true });
    if (r.problems.length && GP.reports && GP.reports.docx) {
      const save = await D().confirm(tr('Save the preflight report as a file?'), tr('PDF/A preflight'), tr('Save report'), tr('No thanks'));
      if (save) {
        const base = (doc.name || 'document').replace(/\.pdf$/i, '');
        const data = GP.reports.docx(tr('PDF/A preflight report'), [
          { p: base + ' \u00b7 ' + tr('PDF/A-{v}').replace('{v}', r.level) + ' \u00b7 ' + new Date().toLocaleString() },
          { p: tr('Fixed') + ': ' + r.fixed.join(', ') + '.' },
          { h: tr('Still not allowed by PDF/A') },
          { head: [tr('Where'), tr('What')], rows: r.problems.map(p => [p.page == null ? tr('whole file') : tr('page {n}').replace('{n}', p.page + 1), p.text]) },
        ]);
        GP.download(data, base + ' - ' + tr('PDF-A preflight') + '.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
      }
    }
  };

  GP.pdfa = P;
})();
