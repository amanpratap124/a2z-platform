/* Export to Word, Excel, PowerPoint, AutoCAD DXF, images, text,
 * HTML and SVG. Text and drawing content come from the PDF engine (structured text, the page's own
 * vector paths); the Office files are written directly (Office Open XML in a zip). */
(function () {
  'use strict';
  const GP = window.GP, tr = GP.tr;
  const E = GP.exporter = {};

  // ---- minimal zip writer (stored, no compression; Office and Windows open it) ----
  const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  function crc32(d) { let c = 0xFFFFFFFF; for (let i = 0; i < d.length; i++) c = CRC[(c ^ d[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
  /** Whatever a maker handed back (Blob, Uint8Array, ArrayBuffer or string) as plain bytes.
   *  E.zip answers with a Blob, which suits a download but not writing a file or sending it to a
   *  script, so everything that is not a download goes through here first. */
  E.bytes = async function (data) {
    if (data == null) return new Uint8Array(0);
    if (data instanceof Uint8Array) return data;
    if (typeof Blob !== 'undefined' && data instanceof Blob) return new Uint8Array(await data.arrayBuffer());
    if (data instanceof ArrayBuffer) return new Uint8Array(data);
    if (typeof data === 'string') return new TextEncoder().encode(data);
    if (data.buffer) return new Uint8Array(data.buffer);
    return new TextEncoder().encode(String(data));
  };
  E.zip = function (files) {       // files: [{name, data: Uint8Array|string}]
    const enc = new TextEncoder(), parts = [], central = [];
    let off = 0;
    for (const f of files) {
      const data = typeof f.data === 'string' ? enc.encode(f.data) : f.data, name = enc.encode(f.name), crc = crc32(data);
      const h = new DataView(new ArrayBuffer(30));
      h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, 0, true);
      h.setUint32(14, crc, true); h.setUint32(18, data.length, true); h.setUint32(22, data.length, true); h.setUint16(26, name.length, true);
      parts.push(new Uint8Array(h.buffer), name, data);
      const c = new DataView(new ArrayBuffer(46));
      c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true);
      c.setUint32(16, crc, true); c.setUint32(20, data.length, true); c.setUint32(24, data.length, true); c.setUint16(28, name.length, true); c.setUint32(42, off, true);
      central.push(new Uint8Array(c.buffer), name);
      off += 30 + name.length + data.length;
    }
    const csize = central.reduce((s, a) => s + a.length, 0);
    const e = new DataView(new ArrayBuffer(22));
    e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, csize, true); e.setUint32(16, off, true);
    return new Blob([...parts, ...central, new Uint8Array(e.buffer)]);
  };
  const x = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');

  // ---- page content as text structure ----
  function blocks(doc, i) {
    try { return JSON.parse(doc.stext(i).asJSON()).blocks || []; } catch (e) { return []; }
  }
  /** A page as a picture. Big sheets are drawn at a lower resolution so one picture stays under
   *  MAX_PX pixels (a 48x36" sheet at 300 dpi would need 600 MB), and everything the PDF engine made is freed
   *  straight away: a whole set otherwise fills the memory and the app stops. */
  const MAX_PX = 40e6;
  E.safeDpi = function (page, dpi) {
    const b = page.getBounds(), w = (b[2] - b[0]) / 72, h = (b[3] - b[1]) / 72;
    return Math.min(dpi, Math.sqrt(MAX_PX / Math.max(1e-6, w * h)));
  };
  function pagePicture(mdocCopy, i, dpi, fmt) {
    const mp = GP.engine, page = mdocCopy.loadPage(i);
    let pix = null, buf = null;
    try {
      const d = E.safeDpi(page, dpi);
      pix = page.toPixmap(mp.Matrix.scale(d / 72, d / 72), mp.ColorSpace.DeviceRGB, false, true);
      buf = fmt === 'jpg' ? pix.asJPEG(90) : pix.asPNG();
      return buf.slice();
    } finally {
      try { pix && pix.destroy && pix.destroy(); } catch (e) { }
      try { page.destroy && page.destroy(); } catch (e) { }
    }
  }
  const pagePNG = (mdocCopy, i, dpi = 150) => pagePicture(mdocCopy, i, dpi, 'png');
  const breathe = () => new Promise(r => setTimeout(r));

  E.FORMATS = [
    ['docx', tr('Word document (.docx)')], ['xlsx', tr('Excel workbook (.xlsx)')], ['pptx', tr('PowerPoint (.pptx)')],
    ['dxf', tr('AutoCAD DXF (.dxf)')], ['png', tr('Images (.png, one per page)')], ['jpg', tr('Images (.jpg, one per page)')],
    ['txt', tr('Plain text (.txt)')], ['html', tr('Web page (.html)')], ['svg', tr('SVG drawings (.svg)')],
  ];

  E.run = async function (doc, fmt, pages) {
    const f = await E.toFile(doc, fmt, pages);
    if (f) GP.download(f.data, f.name, f.type);
  };

  /** Export to one file and return it as { name, data, type }, without downloading it. Used by the
   *  Export command and by batch processing. */
  E.toFile = async function (doc, fmt, pages, o = {}) {
    if (fmt === 'txt') return { name: GP.basename(doc.name) + '.txt', data: pages.map(i => doc.pageText(i)).join('\f\n'), type: 'text/plain' };
    const copy = doc.renderCopy(true);
    try { return await toFile(doc, copy, fmt, pages, o); }
    finally { try { copy.destroy && copy.destroy(); } catch (e) { } }
  };
  async function toFile(doc, copy, fmt, pages, o) {
    const base = GP.basename(doc.name);
    const dpi = o.dpi || GP.settings.get('export_dpi', 150);
    const step = o.progress || (() => { });
    if (fmt === 'png' || fmt === 'jpg') {
      const files = [];
      for (const [k, i] of pages.entries()) {
        step(k, pages.length);
        if (o.stopped && o.stopped()) break;
        files.push({ name: `${base}-${String(i + 1).padStart(3, '0')}.${fmt}`, data: pagePicture(copy, i, dpi, fmt) });
        await breathe();                          // let the window answer between pages
      }
      if (files.length === 1) return { name: files[0].name, data: files[0].data, type: fmt === 'png' ? 'image/png' : 'image/jpeg' };
      return { name: base + '-images.zip', data: E.zip(files), type: 'application/zip' };
    }
    if (fmt === 'html' || fmt === 'svg') {
      const mp = GP.engine, out = [];
      for (const [k, i] of pages.entries()) {
        step(k, pages.length);
        const page = copy.loadPage(i), buf = new mp.Buffer();
        const w = new mp.DocumentWriter(buf, fmt, fmt === 'svg' ? 'text=path' : '');
        const dev = w.beginPage(page.getBounds()); page.run(dev, mp.Matrix.identity); w.endPage(); w.close();
        out.push({ name: `${base}-${i + 1}.${fmt}`, data: buf.asUint8Array().slice() });
        try { buf.destroy && buf.destroy(); page.destroy && page.destroy(); } catch (e) { }
        await breathe();
      }
      if (fmt === 'html') {
        const dec = new TextDecoder();
        const html = '<!doctype html><meta charset="utf-8"><title>' + x(base) + '</title>' + out.map(oo => dec.decode(oo.data).replace(/<!DOCTYPE[^>]*>|<\/?html>|<\/?body>|<head>[\s\S]*?<\/head>/gi, '')).join('<hr>');
        return { name: base + '.html', data: html, type: 'text/html' };
      }
      return out.length === 1 ? { name: out[0].name, data: out[0].data, type: 'image/svg+xml' } : { name: base + '-svg.zip', data: E.zip(out), type: 'application/zip' };
    }
    if (fmt === 'docx') return { name: base + '.docx', data: docx(doc, pages), type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' };
    if (fmt === 'xlsx') return { name: base + '.xlsx', data: xlsx(doc, pages), type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' };
    if (fmt === 'pptx') return { name: base + '.pptx', data: pptx(doc, copy, pages), type: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' };
    if (fmt === 'dxf') return { name: base + '.dxf', data: dxf(doc, pages), type: 'application/dxf' };
    return null;
  }

  // ---- Word: paragraphs from the PDF engine's text blocks, with font size and bold/italic ----
  function docx(doc, pages) {
    let body = '';
    pages.forEach((i, k) => {
      for (const b of blocks(doc, i)) {
        if (b.type !== 'text') continue;
        const runs = [];
        for (const l of b.lines || []) {
          const f = l.font || {}, sz = Math.round((f.size || 11) * 2);
          runs.push(`<w:r><w:rPr>${f.weight === 'bold' ? '<w:b/>' : ''}${f.style === 'italic' ? '<w:i/>' : ''}<w:sz w:val="${sz}"/></w:rPr><w:t xml:space="preserve">${x(l.text)} </w:t></w:r>`);
        }
        if (runs.length) body += `<w:p>${runs.join('')}</w:p>`;
      }
      if (k < pages.length - 1) body += '<w:p><w:r><w:br w:type="page"/></w:r></w:p>';
    });
    const files = [
      { name: '[Content_Types].xml', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>' },
      { name: '_rels/.rels', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>' },
      { name: 'word/document.xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1080" w:right="1080" w:bottom="1080" w:left="1080"/></w:sectPr></w:body></w:document>` },
    ];
    return E.zip(files);
  }

  // ---- Excel: one sheet per page; each text line a row, split into cells at wide gaps ----
  function rowsOf(doc, i) {
    const items = [];
    for (const b of blocks(doc, i)) for (const l of b.lines || []) items.push({ x: l.bbox.x, y: l.bbox.y, w: l.bbox.w, h: l.bbox.h, t: l.text });
    items.sort((a, b) => a.y - b.y || a.x - b.x);
    const rows = [];
    for (const it of items) {
      const r = rows.find(r2 => Math.abs(r2.y - it.y) < it.h * 0.5);
      if (r) r.items.push(it); else rows.push({ y: it.y, items: [it] });
    }
    // columns: cluster the x positions
    const xs = [...new Set(items.map(it => Math.round(it.x / 12) * 12))].sort((a, b) => a - b);
    return rows.map(r => {
      r.items.sort((a, b) => a.x - b.x);
      const cells = [];
      for (const it of r.items) { const c = xs.indexOf(Math.round(it.x / 12) * 12); cells[c] = (cells[c] ? cells[c] + ' ' : '') + it.t; }
      return cells;
    });
  }
  function colName(n) { let s = ''; n++; while (n) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; }
  function sheetXml(rows) {
    let s = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>';
    rows.forEach((cells, r) => {
      s += `<row r="${r + 1}">`;
      cells.forEach((v, c) => {
        if (v == null || v === '') return;
        const ref = colName(c) + (r + 1), t = String(v).trim();
        if (/^-?[\d,]*\.?\d+$/.test(t) && t.replace(/,/g, '').length < 15) s += `<c r="${ref}"><v>${t.replace(/,/g, '')}</v></c>`;
        else s += `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${x(t)}</t></is></c>`;
      });
      s += '</row>';
    });
    return s + '</sheetData></worksheet>';
  }
  E.xlsxFromRows = function (sheets) {      // [{name, rows}]
    const files = [
      { name: '[Content_Types].xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${sheets.map((s, k) => `<Override PartName="/xl/worksheets/sheet${k + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>` },
      { name: '_rels/.rels', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>' },
      { name: 'xl/workbook.xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets.map((s, k) => `<sheet name="${x(s.name).slice(0, 31)}" sheetId="${k + 1}" r:id="rId${k + 1}"/>`).join('')}</sheets></workbook>` },
      { name: 'xl/_rels/workbook.xml.rels', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((s, k) => `<Relationship Id="rId${k + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${k + 1}.xml"/>`).join('')}</Relationships>` },
    ].concat(sheets.map((s, k) => ({ name: `xl/worksheets/sheet${k + 1}.xml`, data: sheetXml(s.rows) })));
    return E.zip(files);
  };
  function xlsx(doc, pages) { return E.xlsxFromRows(pages.map(i => ({ name: tr('Page') + ' ' + (i + 1), rows: rowsOf(doc, i) }))); }

  // ---- PowerPoint: one slide per page, the page as a picture ----
  function pptx(doc, copy, pages) {
    const b0 = doc.bounds(pages[0]), W = Math.round((b0[2] - b0[0]) * 12700), H = Math.round((b0[3] - b0[1]) * 12700);
    const files = [];
    const ct = ['<Default Extension="png" ContentType="image/png"/>'];
    const sld = [];
    pages.forEach((i, k) => {
      const n = k + 1;
      files.push({ name: `ppt/media/image${n}.png`, data: pagePNG(copy, i, 150).slice() });
      files.push({ name: `ppt/slides/slide${n}.xml`, data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/><p:pic><p:nvPicPr><p:cNvPr id="2" name="Page ${i + 1}"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="rId2"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${W}" cy="${H}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic></p:spTree></p:cSld></p:sld>` });
      files.push({ name: `ppt/slides/_rels/slide${n}.xml.rels`, data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/image${n}.png"/></Relationships>` });
      ct.push(`<Override PartName="/ppt/slides/slide${n}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>`);
      sld.push(`<p:sldId id="${255 + n}" r:id="rId${n + 1}"/>`);
    });
    const NS = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';
    const emptyTree = '<p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/></p:spTree></p:cSld>';
    files.push(
      { name: '[Content_Types].xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${ct.join('')}<Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/><Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/><Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/><Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/></Types>` },
      { name: '_rels/.rels', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/></Relationships>' },
      { name: 'ppt/presentation.xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:presentation ${NS}><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:sldIdLst>${sld.join('')}</p:sldIdLst><p:sldSz cx="${W}" cy="${H}"/><p:notesSz cx="${H}" cy="${W}"/></p:presentation>` },
      { name: 'ppt/_rels/presentation.xml.rels', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="slideMasters/slideMaster1.xml"/>${pages.map((p, k) => `<Relationship Id="rId${k + 2}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide${k + 1}.xml"/>`).join('')}<Relationship Id="rId${pages.length + 2}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="theme/theme1.xml"/></Relationships>` },
      { name: 'ppt/slideMasters/slideMaster1.xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:sldMaster ${NS}>${emptyTree}<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst></p:sldMaster>` },
      { name: 'ppt/slideMasters/_rels/slideMaster1.xml.rels', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="../theme/theme1.xml"/></Relationships>' },
      { name: 'ppt/slideLayouts/slideLayout1.xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:sldLayout ${NS} type="blank">${emptyTree}</p:sldLayout>` },
      { name: 'ppt/slideLayouts/_rels/slideLayout1.xml.rels', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="../slideMasters/slideMaster1.xml"/></Relationships>' },
      { name: 'ppt/theme/theme1.xml', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="Office"><a:themeElements><a:clrScheme name="Office"><a:dk1><a:srgbClr val="000000"/></a:dk1><a:lt1><a:srgbClr val="FFFFFF"/></a:lt1><a:dk2><a:srgbClr val="1F497D"/></a:dk2><a:lt2><a:srgbClr val="EEECE1"/></a:lt2><a:accent1><a:srgbClr val="4F81BD"/></a:accent1><a:accent2><a:srgbClr val="C0504D"/></a:accent2><a:accent3><a:srgbClr val="9BBB59"/></a:accent3><a:accent4><a:srgbClr val="8064A2"/></a:accent4><a:accent5><a:srgbClr val="4BACC6"/></a:accent5><a:accent6><a:srgbClr val="F79646"/></a:accent6><a:hlink><a:srgbClr val="0000FF"/></a:hlink><a:folHlink><a:srgbClr val="800080"/></a:folHlink></a:clrScheme><a:fontScheme name="Office"><a:majorFont><a:latin typeface="Calibri"/><a:ea typeface=""/><a:cs typeface=""/></a:majorFont><a:minorFont><a:latin typeface="Calibri"/><a:ea typeface=""/><a:cs typeface=""/></a:minorFont></a:fontScheme><a:fmtScheme name="Office"><a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:fillStyleLst><a:lnStyleLst><a:ln w="9525"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="25400"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="38100"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln></a:lnStyleLst><a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst><a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>' },
    );
    return E.zip(files);
  }

  // ---- AutoCAD DXF: the page's own lines and curves plus the markups, in real units when
  //      the page has a scale (else in points) ----
  function dxf(doc, pages) {
    let s = '0\nSECTION\n2\nHEADER\n9\n$ACADVER\n1\nAC1009\n0\nENDSEC\n0\nSECTION\n2\nTABLES\n0\nTABLE\n2\nLAYER\n70\n2\n0\nLAYER\n2\nDRAWING\n70\n0\n62\n7\n6\nCONTINUOUS\n0\nLAYER\n2\nMARKUPS\n70\n0\n62\n1\n6\nCONTINUOUS\n0\nENDTAB\n0\nENDSEC\n0\nSECTION\n2\nENTITIES\n';
    let yOff = 0;
    for (const i of pages) {
      const b = doc.bounds(i), sc = doc.scale(i);
      const k = sc.ok ? sc.f / (GP.measure.UNITS[sc.unit === 'ft-in' ? 'ft' : sc.unit]) : 1;
      const P = p => [(p[0] - b[0]) * k, (yOff + b[3] - p[1]) * k];
      const poly = (pts, closed, layer) => {
        s += `0\nPOLYLINE\n8\n${layer}\n66\n1\n70\n${closed ? 1 : 0}\n`;
        for (const p of pts) { const q = P(p); s += `0\nVERTEX\n8\n${layer}\n10\n${q[0].toFixed(4)}\n20\n${q[1].toFixed(4)}\n`; }
        s += `0\nSEQEND\n8\n${layer}\n`;
      };
      for (const v of doc.vectors(i)) poly(v.pts, v.closed, 'DRAWING');
      for (const bl of blocks(doc, i)) for (const l of bl.lines || []) {
        const q = P([l.x != null ? l.x : l.bbox.x, l.y != null ? l.y : l.bbox.y + l.bbox.h]);
        s += `0\nTEXT\n8\nDRAWING\n10\n${q[0].toFixed(4)}\n20\n${q[1].toFixed(4)}\n40\n${((l.font && l.font.size || 10) * k).toFixed(4)}\n1\n${String(l.text).replace(/\n/g, ' ')}\n`;
      }
      for (const m of doc.markups[i]) {
        const A2 = GP.annotations;
        if (m.strokes) m.strokes.forEach(st => poly(st, false, 'MARKUPS'));
        else if (m.kind === 'circle' || m.kind === 'ellipse') poly(GP.clouds.ellipseVerts(m.kind === 'circle' ? A2.circleRect(m) : m.rect, 72), true, 'MARKUPS');
        else if (m.pts) poly(A2.geomPoints(m), ['polygon', 'm_area', 'm_perimeter', 'm_volume'].includes(m.kind), 'MARKUPS');
        else if (m.rect) poly(GP.clouds.rectVerts(m.rect), true, 'MARKUPS');
        if (m.text && m.rect) { const q = P([m.rect[0] + 2, m.rect[1] + 12]); s += `0\nTEXT\n8\nMARKUPS\n10\n${q[0].toFixed(4)}\n20\n${q[1].toFixed(4)}\n40\n${(10 * k).toFixed(4)}\n1\n${m.text.replace(/\n/g, ' ')}\n`; }
      }
      yOff -= (b[3] - b[1]) + 36;
    }
    return s + '0\nENDSEC\n0\nEOF\n';
  }
})();
