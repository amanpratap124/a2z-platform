/* Watermarks, headers
 * and footers with page numbers and Bates numbers, backgrounds, Add text and Edit text.
 * What's added is written into the page's own content with the PDF engine, marked with a comment
 * line so Remove watermarks / Remove background can find it again. */
(function () {
  'use strict';
  const GP = window.GP, tr = GP.tr;
  const n3 = v => (+v).toFixed(3);
  const col = h => GP.hexToRgb(h).map(n3).join(' ');
  const FONT_RES = { Helvetica: 'GPHelv', 'Helvetica-Bold': 'GPHelvB', Times: 'GPTiRo', Courier: 'GPCour' };
  const W = (s, size, font) => GP.annotations.textWidth(s, size, font === 'Helvetica-Bold' ? 'Helvetica-Bold' : font);

  /** Text ops in page space (y down) for a page: converts to PDF user space with the page's
   *  transform so rotated pages work. */
  function pageToPdf(doc, i) {
    const xf = doc.pageXf(i), inv = GP.engine.Matrix.invert(xf);
    return inv;
  }
  function textOps(doc, i, x, y, text, size, font, color, angle = 0, opacity = 1, hscale = 100, invisible = false) {
    // (x, y) = baseline start in page space; angle in degrees counter-clockwise as seen
    const inv = pageToPdf(doc, i);
    const r = angle * Math.PI / 180;
    // direction of text as seen (y down): (cos, -sin); convert through inv (linear part)
    const dx = Math.cos(r), dy = -Math.sin(r);                  // baseline direction as seen (y down)
    const a = dx * inv[0] + dy * inv[2], b = dx * inv[1] + dy * inv[3];
    const ox = x * inv[0] + y * inv[2] + inv[4], oy = x * inv[1] + y * inv[3] + inv[5];
    const upx = -Math.sin(r) * inv[0] - Math.cos(r) * inv[2], upy = -Math.sin(r) * inv[1] - Math.cos(r) * inv[3];
    const ga = Math.round(GP.clamp(opacity, 0.1, 0.9) * 10) * 10;
    return `${opacity < 1 ? `/GPa${ga} gs ` : ''}BT ${invisible ? '3 Tr ' : ''}${hscale !== 100 ? n3(hscale) + ' Tz ' : ''}/${FONT_RES[font] || 'GPHelv'} ${n3(size)} Tf ${col(color)} rg ${n3(a)} ${n3(b)} ${n3(upx)} ${n3(upy)} ${n3(ox)} ${n3(oy)} Tm ${GP.annotations.pdfStr(text)} Tj ET`;
  }

  const TE = GP.textEdit = {};
  /** Content ops writing one line of text at a baseline point in page space (any rotation). */
  TE.ops = textOps;
  TE.writeText = function (doc, i, p, text, size, font, color, label) {
    doc.docOp(label || tr('Add text'), () => {
      const lines = String(text).split('\n');
      let ops = '';
      lines.forEach((t, k) => { ops += textOps(doc, i, p[0], p[1] + size * 0.85 + k * size * 1.2, t, size, font, color) + '\n'; });
      doc.addContent(i, ops, { tag: 'GPTX' });
    });
  };
  /** Replace a line of the page's text: its old glyphs are removed (the PDF engine redaction of text
   *  only, nothing else in the area is touched) and the new text is written in its place. */
  TE.replaceLine = function (doc, i, line, text, size, font, color) {
    doc.docOp(tr('Edit text'), md => {
      const page = doc.page(i);
      const r = line.rect;
      const red = page.createAnnotation('Redact');
      red.setRect([r[0], r[1] + (r[3] - r[1]) * 0.15, r[2], r[3] - (r[3] - r[1]) * 0.15]);
      page.applyRedactions(false, 0, 0, 0);
      const base = line.y != null ? line.y : r[3] - (r[3] - r[1]) * 0.2;
      const x = line.x != null ? line.x : r[0];
      if (text) doc.addContent(i, textOps(doc, i, x, base, text, size, font, color), { tag: 'GPTX' });
    });
  };

  const BG = GP.background = {};
  /** Watermark: text (or image) across each page, at an angle, behind or over the content. */
  BG.watermark = function (doc, pages, o) {
    doc.docOp(tr('Watermark'), () => {
      for (const i of pages) {
        const b = doc.bounds(i), cx = (b[0] + b[2]) / 2, cy = (b[1] + b[3]) / 2;
        const size = o.size || 72, w = W(o.text, size, 'Helvetica-Bold');
        const r = (o.angle || 0) * Math.PI / 180;
        const x = cx - Math.cos(r) * w / 2 + Math.sin(r) * size * 0.35, y = cy + Math.sin(r) * w / 2 + Math.cos(r) * size * 0.35;
        const ops = textOps(doc, i, x, y, o.text, size, 'Helvetica-Bold', o.color || '#c00000', o.angle || 0, o.opacity == null ? 0.3 : o.opacity);
        doc.addContent(i, ops, { tag: 'GPWM', prepend: !!o.behind });
      }
    });
  };
  BG.removeWatermarks = function (doc, pages) {
    let n = 0;
    doc.docOp(tr('Remove watermarks'), () => { for (const i of pages) n += doc.removeTagged(i, 'GPWM'); });
    return n;
  };
  /** Background: a color under the page content. */
  BG.background = function (doc, pages, color) {
    doc.docOp(tr('Background'), () => {
      for (const i of pages) {
        const inv = pageToPdf(doc, i), b = doc.bounds(i);
        const pts = [[b[0], b[1]], [b[2], b[3]]].map(p => [p[0] * inv[0] + p[1] * inv[2] + inv[4], p[0] * inv[1] + p[1] * inv[3] + inv[5]]);
        const r = GP.normRect([pts[0][0], pts[0][1], pts[1][0], pts[1][1]]);
        doc.addContent(i, `${col(color)} rg ${n3(r[0])} ${n3(r[1])} ${n3(r[2] - r[0])} ${n3(r[3] - r[1])} re f`, { tag: 'GPBG', prepend: true, fonts: false });
      }
    });
  };
  BG.removeBackground = function (doc, pages) {
    let n = 0;
    doc.docOp(tr('Remove background'), () => { for (const i of pages) n += doc.removeTagged(i, 'GPBG'); });
    return n;
  };
  /** Header & footer: six slots (left/center/right, top/bottom) with tokens
   *  <<page>> <<pages>> <<date>> <<file>> <<bates>>. */
  BG.headerFooter = function (doc, pages, o) {
    const total = doc.pageCount;
    let bates = o.batesStart || 1;
    doc.docOp(tr('Header & footer'), () => {
      for (const i of pages) {
        const b = doc.bounds(i), size = o.size || 10, m = o.margin || 24;
        const batesNo = (o.batesPrefix || '') + String(bates).padStart(o.batesDigits || 6, '0') + (o.batesSuffix || '');
        const fill = s => String(s || '').replace(/<<page>>/gi, String(i + 1 + (o.startOffset || 0))).replace(/<<pages>>/gi, String(total))
          .replace(/<<date>>/gi, GP.today()).replace(/<<file>>/gi, GP.basename(doc.name)).replace(/<<bates>>/gi, batesNo);
        let ops = '';
        const slots = [['tl', b[0] + m, b[1] + m + size, 'l'], ['tc', (b[0] + b[2]) / 2, b[1] + m + size, 'c'], ['tr', b[2] - m, b[1] + m + size, 'r'],
          ['bl', b[0] + m, b[3] - m, 'l'], ['bc', (b[0] + b[2]) / 2, b[3] - m, 'c'], ['br', b[2] - m, b[3] - m, 'r']];
        for (const [k, x, y, al] of slots) {
          const t = fill(o[k]);
          if (!t) continue;
          const w = W(t, size, 'Helvetica');
          const x0 = al === 'l' ? x : al === 'c' ? x - w / 2 : x - w;
          ops += textOps(doc, i, x0, y, t, size, 'Helvetica', o.color || '#000000') + '\n';
        }
        if (ops) doc.addContent(i, ops, { tag: 'GPHF' });
        bates++;
      }
    });
  };
  BG.removeHeaderFooter = function (doc, pages) {
    let n = 0;
    doc.docOp(tr('Remove header & footer'), () => { for (const i of pages) n += doc.removeTagged(i, 'GPHF'); });
    return n;
  };
})();
