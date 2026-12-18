/* The markup model.
 *
 * Every markup is a small model:
 *   {id, kind, page, rect:[x0,y0,x1,y1], pts:[[x,y]..], strokes:[[[x,y]..]], quads:[[x0,y0,x1,y1]..],
 *    text, props:{...}, author, created, modified, status, locked}
 * in page coordinates (points, origin top-left, y down).
 * write() turns a model into a real PDF annotation with the PDF engine (so Acrobat and every viewer
 * sees it) and read() turns an annotation back into a model. The whole model is also kept
 * in the annotation (/GPJS) so a reopened file is edited exactly as it was made. */
(function () {
  'use strict';
  const GP = window.GP, tr = GP.tr;
  const A = GP.annotations = {};

  A.DEFAULTS = {
    highlight: { stroke: '#ffdc00', opacity: 1.0 },
    comment: { markup: 'highlight', stroke: '#ffdc00', opacity: 1.0 },
    underline: { stroke: '#00a000', opacity: 1.0 },
    strikeout: { stroke: '#e00000', opacity: 1.0 },
    squiggly: { stroke: '#e00000', opacity: 1.0 },
    note: { stroke: '#ffdc00', opacity: 1.0 },
    textbox: { font: 'Helvetica', text_color: '#000000', stroke: '#d00000', fill: null, width: 1.0, fontsize: 11, opacity: 1.0 },
    date: { font: 'Helvetica', text_color: '#000000', stroke: null, fill: null, width: 0, fontsize: 11, opacity: 1.0 },
    rect: { stroke: '#d00000', fill: null, width: 2.0, cloud: false, opacity: 1.0 },
    ellipse: { stroke: '#d00000', fill: null, width: 2.0, cloud: false, opacity: 1.0 },
    cloud: { stroke: '#d00000', fill: null, width: 1.5, cloud: true, opacity: 1.0 },
    circle: { stroke: '#d00000', fill: null, width: 2.0, cloud: false, opacity: 1.0 },
    mask: { stroke: null, fill: '#ffffff', width: 1.0, cloud: false, opacity: 1.0 },
    polygon: { stroke: '#d00000', fill: null, width: 2.0, cloud: false, opacity: 1.0 },
    polyline: { stroke: '#0050ff', width: 2.0, opacity: 1.0 },
    arc: { stroke: '#0050ff', width: 2.0, opacity: 1.0 },
    curve: { stroke: '#0050ff', width: 2.0, opacity: 1.0 },
    callout: { text_color: '#000000', stroke: '#d00000', fill: '#ffffd0', width: 1.0, fontsize: 11, head: 'open', opacity: 1.0, font: 'Helvetica' },
    m_length: { stroke: '#d00000', width: 1.0, fontsize: 9, opacity: 1.0 },
    m_poly: { stroke: '#d00000', width: 1.0, fontsize: 9, opacity: 1.0 , segs: false },
    m_area: { stroke: '#d00000', fill: null, width: 1.0, fontsize: 9, opacity: 1.0 , segs: false },
    m_angle: { stroke: '#d00000', width: 1.0, fontsize: 9, opacity: 1.0 },
    m_radius: { stroke: '#d00000', width: 1.0, fontsize: 9, opacity: 1.0 },
    m_perimeter: { stroke: '#d00000', fill: null, width: 1.0, fontsize: 9, opacity: 1.0 , segs: false },
    m_volume: { stroke: '#d00000', fill: null, width: 1.0, fontsize: 9, depth: 1.0, opacity: 1.0 , segs: false },
    m_count: { stroke: '#0050ff', fontsize: 9, group: 'Count 1', opacity: 1.0, shape: 'check', size: 5, label: '', showName: true, char: '', symd: '' },
    stamp: { label: tr('APPROVED'), stroke: '#c00000', name: true, date: true, opacity: 1.0 },
    line: { stroke: '#0050ff', width: 2.0, opacity: 1.0 },
    arrow: { stroke: '#d00000', width: 2.0, head: 'open', opacity: 1.0 },
    ink: { stroke: '#0050ff', width: 2.0, opacity: 1.0 },
    ink_hl: { stroke: '#ffdc00', width: 12.0, opacity: 0.45, hl: true },
    image: { opacity: 1.0 },
    redact: { stroke: '#ff0000', fill: '#000000' },
    placeholder: { for: 'initials', stroke: '#0050ff' },
    attach: { stroke: '#0050ff', icon: 'Paperclip', opacity: 1.0 },
    legend: { stroke: '#333333', fill: '#ffffff', width: 1.0, fontsize: 9, text_color: '#000000', title: tr('Legend'), scope: 'page', totals: true, texts: false, only: '', opacity: 1.0 },
    table: { stroke: '#333333', fill: '#ffffff', width: 1.0, fontsize: 8, text_color: '#000000', head_color: '#333333', head_fill: '#eeeeee',
      title: '', source: 'custom', scope: 'page', head: [], rows: [], cols: null, align: null, grid: true, grid_color: '#cccccc',
      zebra: true, zebra_fill: '#f2f2f2', wrap: true, max_lines: 3, filter_type: '', filter_text: '', empty: '', opacity: 1.0 },
  };
  A.LABELS = {
    addtext: tr('Add text'), edittext: tr('Edit text'), highlight: tr('Highlight'), comment: tr('Comment'),
    underline: tr('Underline'), strikeout: tr('Strikeout'), squiggly: tr('Squiggly'), note: tr('Sticky note'),
    textbox: tr('Text box'), date: tr('Date'), rect: tr('Rectangle'), ellipse: tr('Ellipse'), line: tr('Line'), arrow: tr('Arrow'),
    ink: tr('Pen'), ink_hl: tr('Highlighter'), polygon: tr('Polygon'), polyline: tr('Polyline'), arc: tr('Arc'), curve: tr('Curve'),
    callout: tr('Callout'), stamp: tr('Stamp'), cloud: tr('Cloud'), circle: tr('Circle'), mask: tr('Mask'),
    m_length: tr('Length'), m_poly: tr('Polylength'), m_area: tr('Area'), m_count: tr('Count'),
    m_angle: tr('Angle'), m_radius: tr('Radius'), m_perimeter: tr('Perimeter'), m_volume: tr('Volume'),
    image: tr('Image'), attach: tr('Attached file'), redact: tr('Redaction mark'), placeholder: tr('Signature placeholder'),
    legend: tr('Legend'), table: tr('Table'),
  };
  A.FONTS = { Helvetica: 'Helvetica, Arial, sans-serif', Times: '"Times New Roman", Times, serif', Courier: '"Courier New", Courier, monospace' };
  const MUPDF_FONT = { Helvetica: 'Helvetica', Times: 'Times-Roman', Courier: 'Courier' };
  const TEXT_KINDS = new Set(['highlight', 'underline', 'strikeout', 'squiggly', 'comment']);
  const RECT_KINDS = new Set(['textbox', 'date', 'rect', 'ellipse', 'cloud', 'mask', 'stamp', 'image', 'redact', 'placeholder', 'note', 'attach', 'legend', 'table']);
  const POINT_KINDS = new Set(['line', 'arrow', 'm_length', 'm_radius', 'curve', 'arc', 'polygon', 'polyline', 'm_poly', 'm_area', 'm_perimeter', 'm_volume', 'm_angle', 'm_count', 'circle']);
  A.TEXT_KINDS = TEXT_KINDS; A.RECT_KINDS = RECT_KINDS; A.POINT_KINDS = POINT_KINDS;
  A.isMeasure = k => /^m_/.test(k);

  // ---- per-tool styles (kept between sessions) ----
  A.style = function (kind) {
    const saved = GP.settings.get('style.' + kind, null) || {};
    return Object.assign({}, A.DEFAULTS[kind] || {}, saved);
  };
  /* A note on a 36 x 24 sheet has to be bigger than one on a letter page to read the same. Unless the
   * person has chosen a size of their own, the first text on a sheet is sized to the sheet. */
  A.fitFont = function (doc, page, kind) {
    const base = (A.DEFAULTS[kind] || {}).fontsize || 11;
    const saved = GP.settings.get('style.' + kind, null) || {};
    if (saved.fontsize) return saved.fontsize;                       // their own choice stands
    let w = 612;
    try { const b = doc.bounds(page || 0); w = (b[2] - b[0]) || 612; } catch (e) { }
    const f = Math.round(base * Math.sqrt(Math.max(1, w / 612)) * 2) / 2;
    return GP.clamp(f, base, 48);
  };
  A.saveStyle = function (kind, props) {
    const keep = {};
    for (const k of Object.keys(A.DEFAULTS[kind] || {})) if (k in props) keep[k] = props[k];
    GP.settings.set('style.' + kind, keep);
  };

  A.create = function (kind, page, geom) {
    const now = new Date().toISOString();
    return Object.assign({ id: GP.uid(), kind, page, rect: null, pts: null, strokes: null, quads: null, text: '', props: A.style(kind), author: GP.author(), created: now, modified: now, status: '', locked: false }, geom || {});
  };
  A.clone = m => JSON.parse(JSON.stringify(m));

  // ---- text metrics (the PDF engine's own font metrics, so the screen and the file wrap alike) ----
  const fontCache = {};
  A.textWidth = function (s, size, font = 'Helvetica') {
    const mp = GP.engine;
    if (!mp) return s.length * size * 0.5;
    const name = MUPDF_FONT[font] || font;
    const f = fontCache[name] || (fontCache[name] = new mp.Font(name));
    let w = 0;
    for (const ch of s) w += f.advanceGlyph(f.encodeCharacter(ch));
    return w * size;
  };
  A.wrap = function (text, size, maxW, font) {
    const out = [];
    for (const para of String(text || '').split('\n')) {
      const words = para.split(/(\s+)/);
      let line = '';
      for (const w of words) {
        const t = line + w;
        if (line && A.textWidth(t.trimEnd(), size, font) > maxW) { out.push(line.trimEnd()); line = w.trimStart(); }
        else line = t;
      }
      out.push(line);
    }
    return out;
  };

  /** The height a text box needs for the words in it, wrapped at its own width (page points).
   *  The same metrics the sheet is drawn with, so the box you type in and the box you end up with
   *  break their lines in the same places. */
  A.fitHeight = function (m) {
    const r = m.rect;
    if (!r) return 0;
    if (GP.rich && GP.rich.of(m)) return GP.rich.height(m);
    const p = m.props || {}, size = p.fontsize || 11;
    const lines = A.wrap(m.text || '', size, Math.max(10, (r[2] - r[0]) - 6), p.font);
    return lines.length * size * 1.2 + 6;
  };
  /** Grow a text box so none of its words are hidden. It never shrinks on its own - a box made
   *  smaller behind the person's back loses what they wrote; the handles are there to resize it. */
  A.fitBox = function (m) {
    if (!m.rect || !['textbox', 'callout'].includes(m.kind)) return false;
    const need = A.fitHeight(m);
    if (m.rect[3] - m.rect[1] >= need) return false;
    m.rect = [m.rect[0], m.rect[1], m.rect[2], m.rect[1] + need];
    return true;
  };

  // ---- geometry ----
  A.circleRect = m => { const [c, e] = m.pts; const r = GP.dist(c, e); return [c[0] - r, c[1] - r, c[0] + r, c[1] + r]; };
  A.allPoints = function (m) {
    if (m.kind === 'circle') { const r = A.circleRect(m); return [[r[0], r[1]], [r[2], r[3]]]; }
    if (m.kind === 'callout') return [[m.rect[0], m.rect[1]], [m.rect[2], m.rect[3]]].concat(m.pts || []);
    if (m.pts && m.pts.length) return m.pts;
    if (m.strokes) return [].concat(...m.strokes);
    if (m.quads) return [].concat(...m.quads.map(q => [[q[0], q[1]], [q[2], q[3]]]));
    if (m.rect) return [[m.rect[0], m.rect[1]], [m.rect[2], m.rect[3]]];
    return [[0, 0]];
  };
  /** What a count mark shows beside it: its own name (OUT-12), else the group's name, else nothing. */
  A.countName = m => (m.props.label ? String(m.props.label) : (m.props.showName === false ? '' : (m.props.group || '')));
  /** The marker of a count mark: a closed shape (filled lightly) and lines, at centre c, radius r.
   *  Shapes: check (circle with a tick), dot, circle, square, diamond, triangle, cross. */
  A.countMarker = function (shape, c, r, props) {
    const [x, y] = c, k = 0.5523 * r;
    // a symbol from the takeoff library: its own drawing travels with the markup in props.symd
    if (shape === 'char') return { fill: null, fillAlpha: 0, lines: [] };
    if (String(shape || '').startsWith('sym:') && GP.takeoff) {
      const d = (props && props.symd) || ((GP.takeoff.find(shape.slice(4)) || {}).d || '');
      if (d) return GP.takeoff.parse(d, c, r);
    }
    const circle = [['M', x + r, y], ['C', x + r, y + k, x + k, y + r, x, y + r], ['C', x - k, y + r, x - r, y + k, x - r, y], ['C', x - r, y - k, x - k, y - r, x, y - r], ['C', x + k, y - r, x + r, y - k, x + r, y], ['Z']];
    switch (shape) {
      case 'dot': return { fill: circle, fillAlpha: 1, lines: [] };
      case 'circle': return { fill: circle, fillAlpha: 0, lines: [] };
      case 'square': return { fill: [['M', x - r, y - r], ['L', x + r, y - r], ['L', x + r, y + r], ['L', x - r, y + r], ['Z']], fillAlpha: 0.35, lines: [] };
      case 'diamond': return { fill: [['M', x, y - r], ['L', x + r, y], ['L', x, y + r], ['L', x - r, y], ['Z']], fillAlpha: 0.35, lines: [] };
      case 'triangle': return { fill: [['M', x, y - r], ['L', x + r * 0.95, y + r * 0.7], ['L', x - r * 0.95, y + r * 0.7], ['Z']], fillAlpha: 0.35, lines: [] };
      case 'cross': return { fill: null, fillAlpha: 0, lines: [[['M', x - r, y - r], ['L', x + r, y + r]], [['M', x - r, y + r], ['L', x + r, y - r]]] };
      default: return { fill: circle, fillAlpha: 0.35, lines: [[['M', x - r * 0.6, y], ['L', x - r * 0.2, y + r * 0.5], ['L', x + r * 0.6, y - r * 0.5]]] };
    }
  };
  const pathD = segs => segs.map(sg => sg[0] + sg.slice(1).map(v => (+v).toFixed(2)).join(' ')).join(' ');
  A.bbox = function (m) {
    let b = GP.bboxOf((m.kind === 'arc' || m.kind === 'curve') && m.pts && m.pts.length >= 2 ? A.allPoints(m).concat(A.geomPoints(m)) : A.allPoints(m));     // (a curve can swing past its points)
    const w = (m.props && m.props.width) || 1;
    const pad = w / 2 + (m.props && m.props.cloud ? 4 * 2 + w : 0) + (A.isMeasure(m.kind) ? 2 : 0);
    b = [b[0] - pad, b[1] - pad, b[2] + pad, b[3] + pad];
    if (m.kind === 'm_radius' && m.pts && m.pts.length === 2) {      // the circle, all round
      const c = m.pts[0], r = GP.dist(m.pts[0], m.pts[1]) + pad;
      b = GP.rectUnion(b, [c[0] - r, c[1] - r, c[0] + r, c[1] + r]);
    }
    if (m.kind === 'm_count') {
      const r = (m.props.size || 5) * 1.5 + 1;
      b = [b[0] - r, b[1] - r, b[2] + r, b[3] + r];
      const name = A.countName(m);
      if (name) { const c = m.pts[0], fs = m.props.fontsize || 9, rr = m.props.size || 5; b = GP.rectUnion(b, [c[0] + rr + 2, c[1] - rr - 8, c[0] + rr + 5 + A.textWidth(name, fs), c[1] - rr - 7 + fs * 1.2]); }
    }
    return b;
  };
  /** Apply fn([x,y]) -> [x,y] to every coordinate of the model. */
  A.mapPoints = function (m, fn) {
    if (m.rect) { const a = fn([m.rect[0], m.rect[1]]), b = fn([m.rect[2], m.rect[3]]); m.rect = GP.normRect([a[0], a[1], b[0], b[1]]); }
    if (m.pts) m.pts = m.pts.map(fn);
    if (m.props && m.props.ext) m.props.ext = m.props.ext.map(fn);          // a dimension's extension line origins
    if (m.props && Array.isArray(m.props.holes)) m.props.holes = m.props.holes.map(h => h.map(fn));      // cutouts of an area
    if (m.strokes) m.strokes = m.strokes.map(s => s.map(fn));
    if (m.quads) m.quads = m.quads.map(q => { const a = fn([q[0], q[1]]), b = fn([q[2], q[3]]); return GP.normRect([a[0], a[1], b[0], b[1]]); });
    m.modified = new Date().toISOString();
    return m;
  };
  A.move = (m, dx, dy) => A.mapPoints(m, p => [p[0] + dx, p[1] + dy]);
  A.resize = function (m, from, to) {
    const sx = (to[2] - to[0]) / ((from[2] - from[0]) || 1), sy = (to[3] - to[1]) / ((from[3] - from[1]) || 1);
    return A.mapPoints(m, p => [to[0] + (p[0] - from[0]) * sx, to[1] + (p[1] - from[1]) * sy]);
  };

  // ---- hit testing (page points) ----
  A.hit = function (m, p, tol) {
    const k = m.kind;
    if (TEXT_KINDS.has(k)) return m.quads.some(q => GP.rectContains(q, p, tol));
    if (k === 'ink') return m.strokes.some(s => s.some((q, i) => i && GP.segDist(p, s[i - 1], q) <= tol + m.props.width));
    if (k === 'circle') { const r = GP.dist(m.pts[0], m.pts[1]), d = GP.dist(m.pts[0], p); return m.props.fill ? d <= r + tol : Math.abs(d - r) <= tol + 2; }
    if (k === 'm_count') return GP.dist(m.pts[0], p) <= 8 + tol;
    if (['polygon', 'm_area', 'm_perimeter', 'm_volume'].includes(k)) {
      if ((m.props.fill || m.props.hatch) && GP.pointInPoly(p, m.pts) && !(m.props.holes || []).some(h => GP.pointInPoly(p, h))) return true;
      if ((m.props.holes || []).some(h => { const c2 = h.concat([h[0]]); return c2.some((q, i) => i && GP.segDist(p, c2[i - 1], q) <= tol + 2); })) return true;
      if (A.isMeasure(k) && labelBox(m) && GP.rectContains(labelBox(m), p, tol)) return true;
      const c = m.pts.concat([m.pts[0]]);
      return c.some((q, i) => i && GP.segDist(p, c[i - 1], q) <= tol + 2);
    }
    if (m.pts && !m.rect) {
      if (A.isMeasure(k) && labelBox(m) && GP.rectContains(labelBox(m), p, tol)) return true;
      return m.pts.some((q, i) => i && GP.segDist(p, m.pts[i - 1], q) <= tol + (m.props.width || 1) + 1);
    }
    if (k === 'callout') return GP.rectContains(m.rect, p, tol) || GP.segDist(p, m.pts[0], calloutKnee(m)) <= tol + 2;
    if (m.rect) {
      if (k === 'rect' || k === 'ellipse' || k === 'cloud') {
        if (m.props.fill) return GP.rectContains(m.rect, p, tol);
        const r = m.rect, inner = [r[0] + tol + 3, r[1] + tol + 3, r[2] - tol - 3, r[3] - tol - 3];
        return GP.rectContains(r, p, tol + 3) && !(inner[0] < inner[2] && inner[1] < inner[3] && GP.rectContains(inner, p));
      }
      return GP.rectContains(m.rect, p, tol);
    }
    return false;
  };
  A.labelBoxes = {};
  function labelBox(m) { return A.labelBoxes[m.id]; }

  /** A dimension's extension lines: from a small gap off each measured point to a little past the
   *  dimension line. */
  function extLines(m) {
    const out = [];
    (m.props.ext || []).forEach((o, k) => {
      const e = m.pts[k]; if (!o || !e) return;
      const L = GP.dist(o, e); if (L < 0.5) return;
      const u = [(e[0] - o[0]) / L, (e[1] - o[1]) / L], gap = Math.min(2, L / 4);
      out.push([[o[0] + u[0] * gap, o[1] + u[1] * gap], [e[0] + u[0] * 3, e[1] + u[1] * 3]]);
    });
    return out;
  }
  A.extLines = extLines;
  // ---- callout leader: from the tip to the nearest side of the text box ----
  function calloutKnee(m) {
    const r = m.rect, t = m.pts[0];
    const cands = [[r[0], (r[1] + r[3]) / 2], [r[2], (r[1] + r[3]) / 2], [(r[0] + r[2]) / 2, r[1]], [(r[0] + r[2]) / 2, r[3]]];
    return cands.reduce((a, b) => GP.dist(a, t) <= GP.dist(b, t) ? a : b);
  }
  A.calloutKnee = calloutKnee;

  // ---- SVG on screen (page points; the page group is scaled by the zoom) ----
  const f2 = v => (+v).toFixed(2);
  const ptsAttr = pts => pts.map(p => f2(p[0]) + ',' + f2(p[1])).join(' ');
  /** Line styles (Bluebeam's line styles): the dash pattern for a width. */
  A.LINE_STYLES = { solid: null, dash: [3, 2], dot: [0.01, 2.2], dashdot: [6, 2, 0.01, 2], long: [10, 4], dashdotdot: [6, 2, 0.01, 2, 0.01, 2] };
  A.lineStyle = p => p.lstyle || (p.dash ? 'dash' : 'solid');
  A.dashFor = p => { const d = A.LINE_STYLES[A.lineStyle(p)]; return d ? d.map(x => +(x * Math.max(1, p.width || 1)).toFixed(3)) : null; };
  /** Line endings, start and end (an arrow's end is its head unless set). */
  A.ENDINGS = ['none', 'open', 'closed', 'circle', 'square', 'diamond', 'slash', 'butt', 'ropen', 'rclosed'];
  const PDF_ENDING = { none: 'None', open: 'OpenArrow', closed: 'ClosedArrow', circle: 'Circle', square: 'Square', diamond: 'Diamond', slash: 'Slash', butt: 'Butt', ropen: 'ROpenArrow', rclosed: 'RClosedArrow' };
  const FROM_PDF = Object.fromEntries(Object.entries(PDF_ENDING).map(([k, v]) => [v, k]));
  A.endsOf = m => {
    const p = m.props || {};
    return [p.start || 'none', p.end || (m.kind === 'arrow' ? (p.head === 'closed' ? 'closed' : 'open') : 'none')];
  };
  A.fromPdfEnding = n => FROM_PDF[n] || 'none';
  function strokeAttrs(p, extra = '') {
    const s = p.stroke ? `stroke="${p.stroke}" stroke-width="${p.width || 1}"` : 'stroke="none"';
    const da = A.dashFor(p), dash = da ? ` stroke-dasharray="${da.join(' ')}"` : '';
    return `${s}${dash} fill="${p.fill || 'none'}" opacity="${p.opacity == null ? 1 : p.opacity}" stroke-linejoin="round" stroke-linecap="round" ${extra}`;
  }
  /** A line ending at b, the line coming from a. */
  function ending(a, b, w, style, color) {
    if (!style || style === 'none') return '';
    if (style === 'open' || style === 'closed') return arrowHead(a, b, w, style, color);
    w = w || 1;
    const ang = Math.atan2(b[1] - a[1], b[0] - a[0]), c = Math.cos(ang), s = Math.sin(ang), L = Math.max(6, w * 4.5), r = Math.max(2.5, w * 2);
    const R = (dx, dy) => [b[0] + dx * c - dy * s, b[1] + dx * s + dy * c];
    if (style === 'circle') return `<circle cx="${f2(b[0])}" cy="${f2(b[1])}" r="${f2(r)}" fill="${color}" stroke="${color}" stroke-width="${w}"/>`;
    if (style === 'square') return `<polygon points="${ptsAttr([R(-r, -r), R(r, -r), R(r, r), R(-r, r)])}" fill="${color}" stroke="${color}" stroke-width="${w}"/>`;
    if (style === 'diamond') return `<polygon points="${ptsAttr([R(-r * 1.3, 0), R(0, -r * 1.3), R(r * 1.3, 0), R(0, r * 1.3)])}" fill="${color}" stroke="${color}" stroke-width="${w}"/>`;
    if (style === 'slash') return `<line x1="${f2(R(-r * 1.2, r * 1.2)[0])}" y1="${f2(R(-r * 1.2, r * 1.2)[1])}" x2="${f2(R(r * 1.2, -r * 1.2)[0])}" y2="${f2(R(r * 1.2, -r * 1.2)[1])}" stroke="${color}" stroke-width="${w * 1.4}" stroke-linecap="round"/>`;
    if (style === 'butt') return `<line x1="${f2(R(0, -r * 1.4)[0])}" y1="${f2(R(0, -r * 1.4)[1])}" x2="${f2(R(0, r * 1.4)[0])}" y2="${f2(R(0, r * 1.4)[1])}" stroke="${color}" stroke-width="${w}" stroke-linecap="round"/>`;
    if (style === 'ropen' || style === 'rclosed') return arrowHead(R(L, 0), b, w, style === 'rclosed' ? 'closed' : 'open', color);     // pointing back along the line
    return '';
  }
  A.endingSvg = ending;
  function arrowHead(a, b, w, style, color) {
    const ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
    const L = Math.max(6, w * 4.5), sp = Math.PI / 7;
    const p1 = [b[0] - L * Math.cos(ang - sp), b[1] - L * Math.sin(ang - sp)];
    const p2 = [b[0] - L * Math.cos(ang + sp), b[1] - L * Math.sin(ang + sp)];
    if (style === 'closed') return `<polygon points="${ptsAttr([p1, b, p2])}" fill="${color}" stroke="${color}" stroke-width="${w}"/>`;
    return `<polyline points="${ptsAttr([p1, b, p2])}" fill="none" stroke="${color}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
  }
  A.arcPoints = function (p0, p1, p2, n = 48) {
    // circle through three points
    const ax = p0[0], ay = p0[1], bx = p1[0], by = p1[1], cx = p2[0], cy = p2[1];
    const d = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by));
    if (Math.abs(d) < 1e-9) return [p0, p2];
    const ux = ((ax * ax + ay * ay) * (by - cy) + (bx * bx + by * by) * (cy - ay) + (cx * cx + cy * cy) * (ay - by)) / d;
    const uy = ((ax * ax + ay * ay) * (cx - bx) + (bx * bx + by * by) * (ax - cx) + (cx * cx + cy * cy) * (bx - ax)) / d;
    const r = Math.hypot(ax - ux, ay - uy);
    const a0 = Math.atan2(ay - uy, ax - ux), a1 = Math.atan2(by - uy, bx - ux), a2 = Math.atan2(cy - uy, cx - ux);
    const norm = x => { while (x < 0) x += 2 * Math.PI; return x % (2 * Math.PI); };
    let sweep = norm(a2 - a0);
    if (norm(a1 - a0) > sweep) sweep = sweep - 2 * Math.PI;
    const out = [];
    for (let i = 0; i <= n; i++) { const t = a0 + sweep * i / n; out.push([ux + r * Math.cos(t), uy + r * Math.sin(t)]); }
    return out;
  };
  A.curvePoints = function (a, b, c, n = 32) {
    // quadratic through a and b bending towards c (c is the curve's middle point)
    const ctrl = [2 * c[0] - (a[0] + b[0]) / 2, 2 * c[1] - (a[1] + b[1]) / 2];
    const out = [];
    for (let i = 0; i <= n; i++) {
      const t = i / n, u = 1 - t;
      out.push([u * u * a[0] + 2 * u * t * ctrl[0] + t * t * b[0], u * u * a[1] + 2 * u * t * ctrl[1] + t * t * b[1]]);
    }
    return out;
  };
  A.geomPoints = function (m) {      // the drawn path for curve kinds
    if (m.kind === 'arc' && m.pts.length >= 3) return A.arcPoints(m.pts[0], m.pts[1], m.pts[2]);
    if (m.kind === 'curve' && m.pts.length >= 3) return A.curvePoints(m.pts[0], m.pts[1], m.pts[2]);
    return m.pts;
  };

  function svgText(lines, x, y, size, color, font, anchor = 'start', lead = 1.2, extra = '') {
    return lines.map((t, i) => `<text x="${f2(x)}" y="${f2(y + size * 0.82 + i * size * lead)}" font-size="${size}" font-family='${A.FONTS[font] || A.FONTS.Helvetica}' fill="${color}" text-anchor="${anchor}" xml:space="preserve" ${extra}>${GP.esc(t)}</text>`).join('');
  }

  // ---- per-segment lengths: every leg of a polylength, perimeter, area or volume labelled
  const SEG_KINDS = new Set(['m_poly', 'm_area', 'm_perimeter', 'm_volume']);
  function segGeom(m, scale) {
    if (!m.props || !m.props.segs || !SEG_KINDS.has(m.kind) || !m.pts || m.pts.length < 2) return [];
    const segs = GP.measure.segments(m.kind, m.pts, scale, m.props);
    return segs.length >= 2 ? segs : [];
  }
  A.segGeom = segGeom;
  function segLabelsSvg(m, scale) {
    const size = Math.max(4, (m.props.fontsize || 9) * 0.85);
    let s = '';
    for (const sg of segGeom(m, scale)) {
      const dx = sg.b[0] - sg.a[0], dy = sg.b[1] - sg.a[1], L = Math.hypot(dx, dy) || 1;
      let ang = Math.atan2(dy, dx) * 180 / Math.PI;
      if (ang > 90) ang -= 180; else if (ang < -90) ang += 180;
      let nx = -dy / L, ny = dx / L;
      if (ny > 0) { nx = -nx; ny = -ny; }
      const x = sg.mid[0] + nx * size * 0.8, y = sg.mid[1] + ny * size * 0.8;
      const w = A.textWidth(sg.text, size);
      s += `<g transform="translate(${f2(x)},${f2(y)}) rotate(${f2(ang)})"><rect x="${f2(-w / 2 - 1)}" y="${f2(-size * 0.74)}" width="${f2(w + 2)}" height="${f2(size * 1.05)}" fill="#fff" fill-opacity="0.85"/><text x="0" y="${f2(size * 0.27)}" font-size="${f2(size)}" font-family='${A.FONTS.Helvetica}' fill="${m.props.stroke || '#000'}" text-anchor="middle">${GP.esc(sg.text)}</text></g>`;
    }
    return s;
  }

  /** Measurement label (screen): white backing + text, rotated along lines. */
  /** Where a measurement's reading sits. By default it rides on the measurement itself, turned to
   *  match it, the way a dimension reads. Drag it off and it becomes a callout: it stays where you
   *  put it, reads horizontally, and keeps a thin leader back to the thing it is measuring - so a
   *  reading over a busy part of the drawing can be moved into the white space beside it. The
   *  offset is kept with the markup, so it travels with the file and comes back on reopening. */
  A.labelPlace = function (m) {
    const base = labelAnchorDown(m.kind, m.pts);
    const o = (m.props || {}).loff;
    if (!o || (!o[0] && !o[1])) return { anchor: base.anchor, angle: base.angle, from: null };
    return { anchor: [base.anchor[0] + o[0], base.anchor[1] + o[1]], angle: 0, from: base.anchor };
  };
  /** The size of the reading, so it can be hit, dragged and drawn from one measurement. */
  A.labelSize = function (m, scale) {
    const txt = GP.measure.measureText(m.kind, m.pts, scale, m.props.group, m.props);
    if (!txt) return null;
    const size = m.props.fontsize || 9, lines = txt.split('\n'), lead = size * 1.2;
    return { txt, lines, size, lead, w: Math.max(...lines.map(t => A.textWidth(t, size))), h: lead * lines.length };
  };
  /** Where a leader meets the label's box: the point on the box's edge facing the measurement. */
  function leaderEnd(anchor, from, w, h) {
    const dx = from[0] - anchor[0], dy = from[1] - anchor[1];
    const hw = w / 2 + 2, hh = h / 2 + 1;
    if (!dx && !dy) return anchor;
    const t = Math.min(Math.abs(dx) > 1e-6 ? hw / Math.abs(dx) : Infinity, Math.abs(dy) > 1e-6 ? hh / Math.abs(dy) : Infinity);
    return [anchor[0] + dx * t, anchor[1] + dy * t];
  }
  A.leaderEnd = leaderEnd;

  function measureLabel(m, scale) {
    const L = A.labelSize(m, scale);
    if (!L) { delete A.labelBoxes[m.id]; return ''; }
    const { anchor, angle, from } = A.labelPlace(m);
    const { lines, size, lead, w, h } = L;
    // a reading that has been moved is upright, so its box is its own size; one still riding the
    // measurement turns with it, so the box has to hold it at any angle
    if (from) A.labelBoxes[m.id] = [anchor[0] - w / 2 - 2, anchor[1] - h / 2 - 1, anchor[0] + w / 2 + 2, anchor[1] + h / 2 + 1];
    else { const half = Math.max(w, h) / 2 + 2; A.labelBoxes[m.id] = [anchor[0] - half, anchor[1] - half, anchor[0] + half, anchor[1] + half]; }
    let s = '';
    if (from) {
      const e = leaderEnd(anchor, from, w, h), lw = Math.max(0.4, (m.props.width || 1) * 0.6);
      s += `<line x1="${f2(from[0])}" y1="${f2(from[1])}" x2="${f2(e[0])}" y2="${f2(e[1])}" stroke="${m.props.stroke || '#000'}" stroke-width="${f2(lw)}"/>`;
      s += `<circle cx="${f2(from[0])}" cy="${f2(from[1])}" r="${f2(Math.max(0.7, lw * 1.4))}" fill="${m.props.stroke || '#000'}"/>`;
    }
    s += `<g transform="translate(${f2(anchor[0])},${f2(anchor[1])}) rotate(${f2(angle)})">`;
    s += `<rect x="${f2(-w / 2 - 2)}" y="${f2(-h / 2 - 1)}" width="${f2(w + 4)}" height="${f2(h + 2)}" fill="#fff"${from ? ` stroke="${m.props.stroke || '#000'}" stroke-width="${f2(Math.max(0.3, (m.props.width || 1) * 0.5))}"` : ''}/>`;
    lines.forEach((t, i) => { s += `<text x="0" y="${f2(-h / 2 + size * 0.85 + i * lead)}" font-size="${size}" font-family='${A.FONTS.Helvetica}' fill="#000" text-anchor="middle">${GP.esc(t)}</text>`; });
    return s + '</g>';
  }
  /** label anchor in y-down page space (measure.labelAnchor is in y-up space). */
  function labelAnchorDown(kind, pts) {
    const up = pts.map(p => [p[0], -p[1]]);
    const r = GP.measure.labelAnchor(kind, up);
    return { anchor: [r.anchor[0], -r.anchor[1]], angle: -r.angle };
  }
  A.labelAnchorDown = labelAnchorDown;

  function noteIcon(r, color) {
    const x = r[0], y = r[1], w = r[2] - r[0], h = r[3] - r[1];
    return `<rect x="${x}" y="${y}" width="${w}" height="${h * 0.78}" rx="2" fill="${color}" stroke="#555" stroke-width="0.8"/>` +
      `<polygon points="${ptsAttr([[x + w * 0.25, y + h * 0.78], [x + w * 0.25, y + h], [x + w * 0.5, y + h * 0.78]])}" fill="${color}" stroke="#555" stroke-width="0.8"/>` +
      `<line x1="${x + 3}" y1="${y + h * 0.28}" x2="${x + w - 3}" y2="${y + h * 0.28}" stroke="#555" stroke-width="0.8"/>` +
      `<line x1="${x + 3}" y1="${y + h * 0.5}" x2="${x + w - 3}" y2="${y + h * 0.5}" stroke="#555" stroke-width="0.8"/>`;
  }

  /** SVG markup for a model. ctx: {scale: page scale}. */
  A.svg = function (m, ctx) {
    const p = m.props, k = m.kind, op = p.opacity == null ? 1 : p.opacity;
    let s = '';
    if (k === 'highlight' || (k === 'comment' && (p.markup || 'highlight') === 'highlight')) {
      s = m.quads.map(q => `<rect x="${f2(q[0])}" y="${f2(q[1])}" width="${f2(q[2] - q[0])}" height="${f2(q[3] - q[1])}" fill="${p.stroke}" opacity="${op}" style="mix-blend-mode:multiply"/>`).join('');      // (multiplied at full strength, as the saved file and every viewer draw it)
      if (k === 'comment') { const q = m.quads[0]; s += noteIcon([q[2] + 1, q[1] - 14, q[2] + 13, q[1] - 2], p.stroke); }
    } else if (k === 'underline' || k === 'strikeout' || k === 'squiggly') {
      s = m.quads.map(q => {
        const h = q[3] - q[1], y = k === 'strikeout' ? q[1] + h * 0.55 : q[3] - h * 0.07, w = Math.max(0.8, h * 0.07);
        if (k === 'squiggly') {      // the engine's zigzag: a step of a quarter of the height, 2% to 12% up from the foot
          const L = q[2] - q[0], n = Math.max(2, Math.round(L / (h / 4))), pts = [];
          for (let i = 0; i <= n; i++) pts.push([q[0] + L * i / n, q[3] - h * (i % 2 ? 0.12 : 0.02)]);
          return `<polyline points="${ptsAttr(pts)}" fill="none" stroke="${p.stroke}" stroke-width="${f2(h / 20)}" stroke-linejoin="miter" opacity="${op}"/>`;
        }
        return `<line x1="${f2(q[0])}" y1="${f2(y)}" x2="${f2(q[2])}" y2="${f2(y)}" stroke="${p.stroke}" stroke-width="${w}" opacity="${op}"/>`;
      }).join('');
    } else if (k === 'note') {
      s = `<g opacity="${op}">${noteIcon(m.rect, p.stroke)}</g>`;
    } else if (k === 'attach') {
      const r = m.rect;
      s = `<g opacity="${op}"><rect x="${r[0]}" y="${r[1]}" width="${r[2] - r[0]}" height="${r[3] - r[1]}" fill="#fff" stroke="${p.stroke}" rx="2"/><path d="M${r[0] + 6} ${r[1] + 13} l6 -6 a2.5 2.5 0 0 0 -3.5 -3.5 l-7 7 a4 4 0 0 0 5.6 5.6 l6 -6" fill="none" stroke="${p.stroke}" stroke-width="1.3"/></g>`;
    } else if (k === 'rect' || k === 'mask' || k === 'redact' || k === 'placeholder' || (k === 'cloud' && !p.cloud)) {
      const r = m.rect;
      if (k === 'redact') s = `<rect x="${r[0]}" y="${r[1]}" width="${r[2] - r[0]}" height="${r[3] - r[1]}" fill="${p.fill || '#000'}" fill-opacity="0.25" stroke="${p.stroke || '#f00'}" stroke-width="1.5"/>`;
      else if (k === 'placeholder') s = `<rect x="${r[0]}" y="${r[1]}" width="${r[2] - r[0]}" height="${r[3] - r[1]}" fill="#e8f0ff" fill-opacity="0.6" stroke="${p.stroke}" stroke-dasharray="4 3"/>` + svgText([p.for === 'signature' ? tr('Sign here') : tr('Initial here')], (r[0] + r[2]) / 2, (r[1] + r[3]) / 2 - 5, 9, p.stroke, 'Helvetica', 'middle');
      else if (p.cloud) s = `<path d="${GP.clouds.svgPath(GP.clouds.rectVerts(r), p.width)}" ${strokeAttrs(p)}/>`;
      else s = `<rect x="${f2(r[0])}" y="${f2(r[1])}" width="${f2(r[2] - r[0])}" height="${f2(r[3] - r[1])}" ${strokeAttrs(p)}/>`;
    } else if (k === 'cloud') {
      s = `<path d="${GP.clouds.svgPath(GP.clouds.rectVerts(m.rect), p.width)}" ${strokeAttrs(p)}/>`;
    } else if (k === 'ellipse') {
      const r = m.rect;
      if (p.cloud) s = `<path d="${GP.clouds.svgPath(GP.clouds.ellipseCloudVerts(r, p.width), p.width)}" ${strokeAttrs(p)}/>`;
      else s = `<ellipse cx="${f2((r[0] + r[2]) / 2)}" cy="${f2((r[1] + r[3]) / 2)}" rx="${f2((r[2] - r[0]) / 2)}" ry="${f2((r[3] - r[1]) / 2)}" ${strokeAttrs(p)}/>`;
    } else if (k === 'circle') {
      const r = A.circleRect(m);
      if (p.cloud) s = `<path d="${GP.clouds.svgPath(GP.clouds.ellipseCloudVerts(r, p.width), p.width)}" ${strokeAttrs(p)}/>`;
      else s = `<circle cx="${f2(m.pts[0][0])}" cy="${f2(m.pts[0][1])}" r="${f2(GP.dist(m.pts[0], m.pts[1]))}" ${strokeAttrs(p)}/>`;
    } else if (k === 'polygon' && GP.hatch && GP.hatch.isPattern(m)) {
      // a hatch pattern: its lines clipped to the area (and the boundary, if shown)
      const segs = GP.hatch.segments(m.pts, p.hatch);
      s = `<g opacity="${op}"><path d="${segs.map(g => `M${f2(g[0])} ${f2(g[1])}L${f2(g[2])} ${f2(g[3])}`).join('')}" stroke="${p.stroke}" stroke-width="${p.width || 0.5}" stroke-linecap="round" fill="none"/>` +
        `<polygon points="${ptsAttr(m.pts)}" fill="transparent" stroke="${p.edge ? p.stroke : 'none'}" stroke-width="${p.width || 0.5}"/></g>`;
    } else if (k === 'polygon') {
      if (p.cloud && m.pts.length >= 3) s = `<path d="${GP.clouds.svgPath(m.pts, p.width)}" ${strokeAttrs(p)}/>`;
      else s = `<polygon points="${ptsAttr(m.pts)}" ${strokeAttrs(p)}/>`;
    } else if (k === 'polyline' || k === 'arc' || k === 'curve' || k === 'line' || k === 'arrow') {
      const g = k === 'arrow' ? m.pts : A.geomPoints(m), [st, en] = A.endsOf(m), n = g.length;
      s = `<polyline points="${ptsAttr(g)}" ${strokeAttrs(Object.assign({}, p, { fill: null }))}/>`;
      if (n >= 2 && (st !== 'none' || en !== 'none')) s += `<g opacity="${op}">${ending(g[1], g[0], p.width || 1, st, p.stroke)}${ending(g[n - 2], g[n - 1], p.width || 1, en, p.stroke)}</g>`;
    } else if (k === 'ink') {
      if (p.hl) s = `<g style="mix-blend-mode:multiply">` + m.strokes.map(st => `<polyline points="${ptsAttr(st)}" ${strokeAttrs(Object.assign({}, p, { fill: null })).replace('stroke-linecap="round"', 'stroke-linecap="butt"')}/>`).join('') + '</g>';
      else s = m.strokes.map(st => `<polyline points="${ptsAttr(st)}" ${strokeAttrs(Object.assign({}, p, { fill: null }))}/>`).join('');
    } else if ((k === 'legend' && GP.legend) || (k === 'table' && GP.tables)) {
      s = `<g opacity="${op}">` + (k === 'table' ? GP.tables : GP.legend).layout(m).map(o => {
        if (o.t === 'rect') return `<rect x="${f2(o.r[0])}" y="${f2(o.r[1])}" width="${f2(o.r[2] - o.r[0])}" height="${f2(o.r[3] - o.r[1])}" fill="${o.fill || 'none'}" ${o.fo && o.fill ? `fill-opacity="${o.fo}"` : ''} stroke="${o.stroke || 'none'}" stroke-width="${o.w || 1}"/>`;
        if (o.t === 'line') return `<line x1="${f2(o.a[0])}" y1="${f2(o.a[1])}" x2="${f2(o.b[0])}" y2="${f2(o.b[1])}" stroke="${o.stroke}" stroke-width="${o.w || 1}"/>`;
        if (o.t === 'circle') return `<circle cx="${f2(o.c[0])}" cy="${f2(o.c[1])}" r="${f2(o.r)}" fill="${o.fill || 'none'}" stroke="${o.stroke}"/>`;
        if (o.t === 'path') return `<path d="${pathD(o.segs)}" fill="${o.fill || 'none'}" ${o.fill && o.fo != null ? `fill-opacity="${o.fo}"` : ''} stroke="${o.stroke}" stroke-width="${o.w || 1}" stroke-linecap="round" stroke-linejoin="round"/>`;
        return svgText([o.s], o.x, o.y, o.size, o.color, p.font || 'Helvetica', o.anchor || 'start');
      }).join('') + '</g>';
    } else if (k === 'textbox' || k === 'date') {
      const r = m.rect, size = p.fontsize || 11;
      s = `<rect x="${f2(r[0])}" y="${f2(r[1])}" width="${f2(r[2] - r[0])}" height="${f2(r[3] - r[1])}" ${strokeAttrs(Object.assign({}, p, { stroke: p.stroke && p.width ? p.stroke : null }))}/>`;
      if (GP.rich && GP.rich.of(m)) s += GP.rich.svg(m);
      else { const lines = A.wrap(m.text, size, (r[2] - r[0]) - 6, p.font); s += `<g opacity="${op}">${svgText(lines, r[0] + 3, r[1] + 2, size, p.text_color || '#000', p.font)}</g>`; }
    } else if (k === 'callout') {
      const r = m.rect, size = p.fontsize || 11, knee = calloutKnee(m);
      s = `<line x1="${f2(knee[0])}" y1="${f2(knee[1])}" x2="${f2(m.pts[0][0])}" y2="${f2(m.pts[0][1])}" ${strokeAttrs(p)}/>` +
        `<g opacity="${op}">${arrowHead(knee, m.pts[0], p.width || 1, p.head, p.stroke)}</g>` +
        `<rect x="${f2(r[0])}" y="${f2(r[1])}" width="${f2(r[2] - r[0])}" height="${f2(r[3] - r[1])}" ${strokeAttrs(p)}/>`;
      if (GP.rich && GP.rich.of(m)) s += GP.rich.svg(m);
      else s += `<g opacity="${op}">${svgText(A.wrap(m.text, size, (r[2] - r[0]) - 6, p.font), r[0] + 3, r[1] + 2, size, p.text_color || '#000', p.font)}</g>`;
    } else if (k === 'stamp' || k === 'image') {
      const r = m.rect;
      if (p.img) s = `<image href="${p.img}" x="${f2(r[0])}" y="${f2(r[1])}" width="${f2(r[2] - r[0])}" height="${f2(r[3] - r[1])}" preserveAspectRatio="none" opacity="${op}"/>`;
      else s = `<rect x="${r[0]}" y="${r[1]}" width="${r[2] - r[0]}" height="${r[3] - r[1]}" fill="none" stroke="#999" stroke-dasharray="3 2"/>`;
    } else if (k === 'm_count') {
      const c = m.pts[0], r = p.size || 5, mk = A.countMarker(p.shape, c, r, p), sw = Math.max(0.8, r * 0.24);
      s = '';
      if (mk.fill) s += `<path d="${pathD(mk.fill)}" fill="${p.stroke}" fill-opacity="${mk.fillAlpha}" stroke="${p.stroke}" stroke-width="${sw}" opacity="${op}"/>`;
      for (const l of mk.lines) s += `<path d="${pathD(l)}" fill="none" stroke="${p.stroke}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round" opacity="${op}"/>`;
      if (p.char) { const cs = r * 1.1; s += `<text x="${f2(c[0])}" y="${f2(c[1] + cs * 0.36)}" font-size="${f2(cs)}" font-family='${A.FONTS.Helvetica}' fill="${p.stroke}" text-anchor="middle" opacity="${op}">${GP.esc(p.char)}</text>`; }
      const name = A.countName(m);
      if (name) s += svgText([name], c[0] + r + 3, c[1] - r - 7, p.fontsize || 9, '#000', 'Helvetica');
    } else if (A.isMeasure(k)) {
      const pts = m.pts, sp = Object.assign({}, p);
      if (k === 'm_area' || k === 'm_perimeter' || k === 'm_volume') {
        const holes = GP.measure.holes(p);
        if (holes.length) {
          // cutouts: one path, holes left empty
          const d = [pts].concat(holes).map(r => 'M' + r.map(q => f2(q[0]) + ' ' + f2(q[1])).join('L') + 'Z').join('');
          s = `<path d="${d}" fill-rule="evenodd" ${strokeAttrs(sp)} ${p.fill ? `fill-opacity="0.3"` : ''}/>`;
        } else s = `<polygon points="${ptsAttr(pts)}" ${strokeAttrs(sp)} ${p.fill ? `fill-opacity="0.3"` : ''}/>`;
      } else if (k === 'm_radius') {
        const r = GP.dist(pts[0], pts[1]), a0 = p.dia ? [2 * pts[0][0] - pts[1][0], 2 * pts[0][1] - pts[1][1]] : pts[0];
        s = `<line x1="${f2(a0[0])}" y1="${f2(a0[1])}" x2="${pts[1][0]}" y2="${pts[1][1]}" ${strokeAttrs(sp)}/>` +
          `<circle cx="${pts[0][0]}" cy="${pts[0][1]}" r="${f2(r)}" fill="none" stroke="${p.stroke}" stroke-width="${Math.max(0.5, p.width)}" stroke-dasharray="${3 * Math.max(1, p.width)} ${2 * Math.max(1, p.width)}"/>`;
      } else {
        s = `<polyline points="${ptsAttr(pts)}" ${strokeAttrs(Object.assign(sp, { fill: null }))}/>`;
        if (k === 'm_length' && pts.length === 2 && p.ext) for (const [o, e] of extLines(m)) s += `<line x1="${o[0]}" y1="${o[1]}" x2="${e[0]}" y2="${e[1]}" stroke="${p.stroke}" stroke-width="${Math.max(0.5, p.width * 0.75)}"/>`;
        if (k === 'm_length' && pts.length === 2) {
          // end ticks, as dimension lines
          const [a, b] = pts, L = GP.dist(a, b) || 1, nx = -(b[1] - a[1]) / L * 4, ny = (b[0] - a[0]) / L * 4;
          s += `<line x1="${a[0] - nx}" y1="${a[1] - ny}" x2="${a[0] + nx}" y2="${a[1] + ny}" stroke="${p.stroke}" stroke-width="${p.width}"/>` +
            `<line x1="${b[0] - nx}" y1="${b[1] - ny}" x2="${b[0] + nx}" y2="${b[1] + ny}" stroke="${p.stroke}" stroke-width="${p.width}"/>`;
        }
      }
      const msc = ctx.scaleFor ? ctx.scaleFor(m) : ctx.scale;
      if (p.segs) s += segLabelsSvg(m, msc);
      s += measureLabel(m, msc);
    }
    return s;
  };

  // ---- writing to the PDF with the PDF engine --------------------------------------------------
  const rgb = h => (h ? GP.hexToRgb(h) : []);
  const WIN_ANSI = { 0x20AC: 0x80, 0x201A: 0x82, 0x0192: 0x83, 0x201E: 0x84, 0x2026: 0x85, 0x2020: 0x86, 0x2021: 0x87, 0x02C6: 0x88, 0x2030: 0x89, 0x0160: 0x8A, 0x2039: 0x8B, 0x0152: 0x8C, 0x017D: 0x8E,
    0x2018: 0x91, 0x2019: 0x92, 0x201C: 0x93, 0x201D: 0x94, 0x2022: 0x95, 0x2013: 0x96, 0x2014: 0x97, 0x02DC: 0x98, 0x2122: 0x99, 0x0161: 0x9A, 0x203A: 0x9B, 0x0153: 0x9C, 0x017E: 0x9E, 0x0178: 0x9F, 0x2212: 0x2D };
  function pdfStr(s) {
    let o = '(';
    for (const ch of String(s)) {
      let c = ch.charCodeAt(0);
      if (c > 255 && WIN_ANSI[c]) c = WIN_ANSI[c];      // the fonts are WinAnsi: the dash, ellipsis, quotes, bullet, euro ... are in it
      if (c > 127 && c < 256) { o += '\\' + c.toString(8).padStart(3, '0'); continue; }
      if (ch === '(' || ch === ')' || ch === '\\') o += '\\' + ch;
      else if (c < 32 || c > 255) o += c > 255 ? '?' : ' ';
      else o += String.fromCharCode(c);
    }
    return o + ')';
  }
  A.pdfStr = pdfStr;
  const n3 = v => (+v).toFixed(3);

  /** Content ops for a custom appearance; Y() maps page y (down) to appearance y (up). */
  function apOps(m, Y, scale) {
    const p = m.props, k = m.kind, ops = [];
    const col = h => GP.hexToRgb(h).map(n3).join(' ');
    const lw = p.width || 1;
    const P = q => `${n3(q[0])} ${n3(Y(q[1]))}`;
    if (k === 'ink') {           // (the highlighter)
      ops.push(`${col(p.stroke || '#ffdc00')} RG ${n3(lw)} w 0 J 1 j`);
      for (const st of m.strokes || []) if (st.length) ops.push(st.map((q, i) => `${P(q)} ${i ? 'l' : 'm'}`).join(' ') + (st.length === 1 ? ` ${n3(st[0][0] + 0.01)} ${n3(Y(st[0][1]))} l` : '') + ' S');
      return ops;
    }
    if (k === 'polygon' && GP.hatch && GP.hatch.isPattern(m)) {
      ops.push(`${col(p.stroke || '#000000')} RG ${n3(p.width || 0.5)} w 1 J 1 j`);
      for (const g of GP.hatch.segments(m.pts, p.hatch)) ops.push(`${P([g[0], g[1]])} m ${P([g[2], g[3]])} l`);
      ops.push('S');
      if (p.edge) { ops.push(m.pts.map((q, i) => `${P(q)} ${i ? 'l' : 'm'}`).join(' ') + ' h S'); }
      return ops;
    }
    const stroke = () => { if (p.stroke) ops.push(`${col(p.stroke)} RG ${n3(lw)} w 1 J 1 j`); };
    const textAt = (lines, x, yTop, size, color, fontKey, anchor) => {
      ops.push('BT', `/${fontKey} ${size} Tf`, `${col(color)} rg`);
      lines.forEach((t, i) => {
        const w = A.textWidth(t, size, fontKey === 'TiRo' ? 'Times' : fontKey === 'Cour' ? 'Courier' : 'Helvetica');
        const x0 = anchor === 'middle' ? x - w / 2 : anchor === 'end' ? x - w : x;
        ops.push(`1 0 0 1 ${n3(x0)} ${n3(Y(yTop + size * 0.82 + i * size * 1.2))} Tm ${pdfStr(t)} Tj`);
      });
      ops.push('ET');
    };
    const head = (a, b) => {
      const ang = Math.atan2(b[1] - a[1], b[0] - a[0]), L = Math.max(6, lw * 4.5), sp = Math.PI / 7;
      const p1 = [b[0] - L * Math.cos(ang - sp), b[1] - L * Math.sin(ang - sp)], p2 = [b[0] - L * Math.cos(ang + sp), b[1] - L * Math.sin(ang + sp)];
      if (p.head === 'closed') ops.push(`${col(p.stroke)} rg ${P(p1)} m ${P(b)} l ${P(p2)} l h B`);
      else ops.push(`${P(p1)} m ${P(b)} l ${P(p2)} l S`);
    };
    const fontKey = { Helvetica: 'Helv', Times: 'TiRo', Courier: 'Cour' }[p.font || 'Helvetica'] || 'Helv';
    if (k === 'comment') {       // a highlight (multiplied) with the note icon at its end, as on screen
      ops.push(`q /GSm gs ${col(p.stroke || '#ffdc00')} rg`);
      for (const q of m.quads) ops.push(`${P([q[0], q[3]])} ${n3(q[2] - q[0])} ${n3(q[3] - q[1])} re f`);
      ops.push('Q');
      const q = m.quads[0], x = q[2] + 1, y = q[1] - 14, w = 12, h = 12, bh = h * 0.78, rr = 2, c2 = 0.4477 * rr;
      const L = (a, b) => `${P([x + a, y + b])}`;
      ops.push(`${col(p.stroke || '#ffdc00')} rg 0.3333 G 0.8 w 1 j`);
      ops.push(`${L(rr, 0)} m ${L(w - rr, 0)} l ${L(w - c2, 0)} ${L(w, c2)} ${L(w, rr)} c ${L(w, bh - rr)} l ${L(w, bh - c2)} ${L(w - c2, bh)} ${L(w - rr, bh)} c ${L(rr, bh)} l ${L(c2, bh)} ${L(0, bh - c2)} ${L(0, bh - rr)} c ${L(0, rr)} l ${L(0, c2)} ${L(c2, 0)} ${L(rr, 0)} c h B`);
      ops.push(`${L(w * 0.25, bh)} m ${L(w * 0.25, h)} l ${L(w * 0.5, bh)} l h B`);
      ops.push(`${L(3, h * 0.28)} m ${L(w - 3, h * 0.28)} l ${L(3, h * 0.5)} m ${L(w - 3, h * 0.5)} l S`);
      return ops;
    }
    if (k === 'placeholder') {   // as on screen: a dashed, lightly filled box saying what goes in it
      const r = m.rect;
      ops.push(`q /GSp gs 0.9098 0.9412 1 rg ${P([r[0], r[3]])} ${n3(r[2] - r[0])} ${n3(r[3] - r[1])} re f Q`);
      ops.push(`${col(p.stroke || '#0050ff')} RG 1 w [4 3] 0 d ${P([r[0], r[3]])} ${n3(r[2] - r[0])} ${n3(r[3] - r[1])} re S [] 0 d`);
      textAt([p.for === 'signature' ? tr('Sign here') : tr('Initial here')], (r[0] + r[2]) / 2, (r[1] + r[3]) / 2 - 5, 9, p.stroke || '#0050ff', 'Helv', 'middle');
      return ops;
    }
    if (k === 'textbox' || k === 'date' || k === 'callout') {
      const r = m.rect, size = p.fontsize || 11;
      if (k === 'callout' && p.stroke) {
        const knee = calloutKnee(m);
        stroke(); ops.push(`${P(knee)} m ${P(m.pts[0])} l S`); head(knee, m.pts[0]);
      }
      if (p.fill) ops.push(`${col(p.fill)} rg ${n3(r[0])} ${n3(Y(r[3]))} ${n3(r[2] - r[0])} ${n3(r[3] - r[1])} re f`);
      if (p.stroke && lw) { stroke(); ops.push(`${n3(r[0])} ${n3(Y(r[3]))} ${n3(r[2] - r[0])} ${n3(r[3] - r[1])} re S`); }
      if (GP.rich && GP.rich.of(m)) ops.push(...GP.rich.ops(m, Y, n3, col, pdfStr));
      else textAt(A.wrap(m.text, size, (r[2] - r[0]) - 6, p.font), r[0] + 3, r[1] + 2, size, p.text_color || '#000000', fontKey);
      return ops;
    }
    if ((k === 'legend' && GP.legend) || (k === 'table' && GP.tables)) {
      for (const o of (k === 'table' ? GP.tables : GP.legend).layout(m)) {
        if (o.t === 'rect') {
          const rr = `${n3(o.r[0])} ${n3(Y(o.r[3]))} ${n3(o.r[2] - o.r[0])} ${n3(o.r[3] - o.r[1])} re`;
          if (o.fill) ops.push(o.fo ? `q /GSf gs ${col(o.fill)} rg ${rr} f Q` : `${col(o.fill)} rg ${rr} f`);
          if (o.stroke) ops.push(`${col(o.stroke)} RG ${n3(o.w || 1)} w ${rr} S`);
        } else if (o.t === 'line') ops.push(`${col(o.stroke)} RG ${n3(o.w || 1)} w ${P(o.a)} m ${P(o.b)} l S`);
        else if (o.t === 'circle') { const c = o.c, r = o.r, K = 0.5523 * r; ops.push(`${col(o.stroke)} RG ${col(o.fill || o.stroke)} rg ${P([c[0] + r, c[1]])} m ${P([c[0] + r, c[1] + K])} ${P([c[0] + K, c[1] + r])} ${P([c[0], c[1] + r])} c ${P([c[0] - K, c[1] + r])} ${P([c[0] - r, c[1] + K])} ${P([c[0] - r, c[1]])} c ${P([c[0] - r, c[1] - K])} ${P([c[0] - K, c[1] - r])} ${P([c[0], c[1] - r])} c ${P([c[0] + K, c[1] - r])} ${P([c[0] + r, c[1] - K])} ${P([c[0] + r, c[1]])} c ${o.fill ? 'B' : 'S'}`); }
        else if (o.t === 'path') {
          const pd = o.segs.map(sg => sg[0] === 'Z' ? 'h' : sg[0] === 'M' ? `${n3(sg[1])} ${n3(Y(sg[2]))} m` : sg[0] === 'L' ? `${n3(sg[1])} ${n3(Y(sg[2]))} l` : `${n3(sg[1])} ${n3(Y(sg[2]))} ${n3(sg[3])} ${n3(Y(sg[4]))} ${n3(sg[5])} ${n3(Y(sg[6]))} c`).join(' ');
          ops.push(`${col(o.stroke)} RG ${col(o.fill || o.stroke)} rg ${n3(o.w || 1)} w 1 J 1 j ${pd} ${o.fill ? 'B' : 'S'}`);
        }
        else textAt([o.s], o.x, o.y, o.size, o.color, fontKey, o.anchor === 'end' ? 'end' : o.anchor);
      }
      return ops;
    }
    if (k === 'm_count') {
      const c = m.pts[0], r = p.size || 5, mk = A.countMarker(p.shape, c, r, p), sw = Math.max(0.8, r * 0.24);
      ops.push(`${col(p.stroke)} RG ${col(p.stroke)} rg ${n3(sw)} w 1 J 1 j`);
      // page y runs up in the PDF: flip each point as it is written
      const pdfPath = segs => segs.map(sg => sg[0] === 'Z' ? 'h' : sg[0] === 'M' ? `${n3(sg[1])} ${n3(Y(sg[2]))} m` : sg[0] === 'L' ? `${n3(sg[1])} ${n3(Y(sg[2]))} l` : `${n3(sg[1])} ${n3(Y(sg[2]))} ${n3(sg[3])} ${n3(Y(sg[4]))} ${n3(sg[5])} ${n3(Y(sg[6]))} c`).join(' ');
      if (mk.fill) {
        if (mk.fillAlpha >= 1) ops.push(`${pdfPath(mk.fill)} B`);
        else { if (mk.fillAlpha > 0) ops.push(`q /GSc gs ${pdfPath(mk.fill)} f Q`); ops.push(`${pdfPath(mk.fill)} S`); }
      }
      for (const l of mk.lines) ops.push(`${pdfPath(l)} S`);
      if (p.char) { const cs = r * 1.1, cw = A.textWidth(p.char, cs); ops.push(`BT /Helv ${n3(cs)} Tf ${col(p.stroke)} rg 1 0 0 1 ${n3(c[0] - cw / 2)} ${n3(Y(c[1] + cs * 0.36))} Tm ${pdfStr(p.char)} Tj ET`); }
      const name = A.countName(m);
      if (name) textAt([name], c[0] + r + 3, c[1] - r - 7, p.fontsize || 9, '#000000', 'Helv');
      return ops;
    }
    // path kinds (measurements, arc, curve)
    stroke();
    const path = A.isMeasure(k) ? m.pts : A.geomPoints(m);
    const closed = ['m_area', 'm_perimeter', 'm_volume'].includes(k);
    if (path.length) {
      const holes = closed ? GP.measure.holes(p) : [];
      const sub = r => r.map((q, i) => `${P(q)} ${i ? 'l' : 'm'}`).join(' ') + ' h';
      ops.push(path.map((q, i) => `${P(q)} ${i ? 'l' : 'm'}`).join(' ') + (closed ? ' h' : ''));
      for (const h of holes) ops.push(sub(h));
      if (closed && p.fill) ops.push(`q /GSf gs ${col(p.fill)} rg ${[path].concat(holes).map(sub).join(' ')} f* Q`);
      ops.push('S');
    }
    if (k === 'm_length' && path.length === 2 && p.ext) for (const [o, e] of extLines(m)) ops.push(`${P(o)} m ${P(e)} l S`);
    if (k === 'm_length' && path.length === 2) {
      const [a, b] = path, L = GP.dist(a, b) || 1, nx = -(b[1] - a[1]) / L * 4, ny = (b[0] - a[0]) / L * 4;
      ops.push(`${P([a[0] - nx, a[1] - ny])} m ${P([a[0] + nx, a[1] + ny])} l ${P([b[0] - nx, b[1] - ny])} m ${P([b[0] + nx, b[1] + ny])} l S`);
    }
    if (k === 'm_radius' && path.length === 2) {
      if (p.dia) ops.push(`${P(path[0])} m ${P([2 * path[0][0] - path[1][0], 2 * path[0][1] - path[1][1]])} l S`);
      const r = GP.dist(path[0], path[1]), kk = 0.5523 * r, x = path[0][0], y = Y(path[0][1]);
      ops.push(`q [${n3(3 * Math.max(1, lw))} ${n3(2 * Math.max(1, lw))}] 0 d ${n3(x + r)} ${n3(y)} m ${n3(x + r)} ${n3(y + kk)} ${n3(x + kk)} ${n3(y + r)} ${n3(x)} ${n3(y + r)} c ${n3(x - kk)} ${n3(y + r)} ${n3(x - r)} ${n3(y + kk)} ${n3(x - r)} ${n3(y)} c ${n3(x - r)} ${n3(y - kk)} ${n3(x - kk)} ${n3(y - r)} ${n3(x)} ${n3(y - r)} c ${n3(x + kk)} ${n3(y - r)} ${n3(x + r)} ${n3(y - kk)} ${n3(x + r)} ${n3(y)} c S Q`);
    }
    if (A.isMeasure(k) && p.segs) {
      for (const sg of segGeom(m, scale)) {
        const size = Math.max(4, (p.fontsize || 9) * 0.85);
        const dx = sg.b[0] - sg.a[0], dy = -(sg.b[1] - sg.a[1]), L = Math.hypot(dx, dy) || 1;
        let ang = Math.atan2(dy, dx) * 180 / Math.PI;
        if (ang > 90) ang -= 180; else if (ang < -90) ang += 180;
        let nx = -dy / L, ny = dx / L;
        if (ny < 0) { nx = -nx; ny = -ny; }
        const cx = sg.mid[0] + nx * size * 0.8, cy = Y(sg.mid[1]) + ny * size * 0.8;
        const rad = ang * Math.PI / 180, ca = Math.cos(rad), sa = Math.sin(rad), w = A.textWidth(sg.text, size);
        ops.push(`q ${n3(ca)} ${n3(sa)} ${n3(-sa)} ${n3(ca)} ${n3(cx)} ${n3(cy)} cm 1 1 1 rg ${n3(-w / 2 - 1)} ${n3(-size * 0.3)} ${n3(w + 2)} ${n3(size * 1.05)} re f BT /Helv ${n3(size)} Tf ${col(p.stroke || '#000000')} rg 1 0 0 1 ${n3(-w / 2)} 0 Tm ${pdfStr(sg.text)} Tj ET Q`);
      }
    }
    if (A.isMeasure(k)) {
      const txt = GP.measure.measureText(k, m.pts, scale, p.group, p);
      if (txt) {
        const { anchor, angle, from } = A.labelPlace(m);
        const size = p.fontsize || 9, lines = txt.split('\n'), lead = size * 1.2;
        const w = Math.max(...lines.map(t => A.textWidth(t, size))), h = lead * lines.length;
        if (from) {        // a moved reading keeps its leader in the file too
          const e = leaderEnd(anchor, from, w, h), lw = Math.max(0.4, (p.width || 1) * 0.6);
          ops.push(`q ${col(p.stroke || '#000000')} RG ${n3(lw)} w ${n3(from[0])} ${n3(Y(from[1]))} m ${n3(e[0])} ${n3(Y(e[1]))} l S Q`);
        }
        const rad = -angle * Math.PI / 180, ca = Math.cos(rad), sa = Math.sin(rad);
        ops.push(`q ${n3(ca)} ${n3(sa)} ${n3(-sa)} ${n3(ca)} ${n3(anchor[0])} ${n3(Y(anchor[1]))} cm 1 1 1 rg ${n3(-w / 2 - 2)} ${n3(-h / 2 - 1)} ${n3(w + 4)} ${n3(h + 2)} re f BT /Helv ${size} Tf 0 0 0 rg`);
        let y = h / 2 - size;
        for (const t of lines) { const tw = A.textWidth(t, size); ops.push(`1 0 0 1 ${n3(-tw / 2)} ${n3(y + size * 0.15)} Tm ${pdfStr(t)} Tj`); y -= lead; }
        ops.push('ET Q');
      }
    }
    return ops;
  }

  const CUSTOM_AP = new Set(['comment', 'placeholder', 'textbox', 'date', 'callout', 'arc', 'curve', 'm_length', 'm_poly', 'm_area', 'm_angle', 'm_radius', 'm_perimeter', 'm_volume', 'm_count', 'legend', 'table']);
  const SUBTYPE = {
    highlight: 'Highlight', comment: 'Highlight', underline: 'Underline', strikeout: 'StrikeOut', squiggly: 'Squiggly',
    note: 'Text', textbox: 'FreeText', date: 'FreeText', callout: 'FreeText', rect: 'Square', cloud: 'Square', mask: 'Square',
    ellipse: 'Circle', circle: 'Circle', polygon: 'Polygon', polyline: 'PolyLine', arc: 'PolyLine', curve: 'PolyLine',
    line: 'Line', arrow: 'Line', ink: 'Ink', stamp: 'Stamp', image: 'Stamp', attach: 'FileAttachment',
    m_length: 'Line', m_radius: 'Line', m_poly: 'PolyLine', m_angle: 'PolyLine', m_area: 'Polygon', m_perimeter: 'Polygon',
    m_volume: 'Polygon', m_count: 'Circle', redact: 'Square', placeholder: 'Square', legend: 'Square', table: 'Square',
  };

  function dashes(a, p) {
    const d = A.dashFor(p);
    if (!d) return;
    a.setBorderStyle('Dashed');
    try { a.setBorderDashPattern(d.map(x => Math.max(0.01, x))); } catch (e) { }
  }
  /** Write a model into a page as a real annotation. ctx: {doc, page, scale, fonts, pageXf} */
  A.write = function (m, ctx) {
    const mp = GP.engine, page = ctx.page, doc = ctx.doc, p = m.props, k = m.kind;
    const a = page.createAnnotation(SUBTYPE[k] || 'Square');
    const quad = q => [q[0], q[1], q[2], q[1], q[0], q[3], q[2], q[3]];
    try {
      if (m.text) a.setContents(m.text);
      a.setAuthor(m.author || GP.author());
      a.setModificationDate(new Date(m.modified || Date.now()));
      if (p.opacity != null && p.opacity < 1) a.setOpacity(p.opacity);
      if (TEXT_KINDS.has(k)) { a.setColor(rgb(p.stroke)); a.setQuadPoints(m.quads.map(quad)); }
      else if (k === 'note') { a.setRect(m.rect); a.setColor(rgb(p.stroke)); a.setIcon('Comment'); }
      else if (['rect', 'cloud', 'mask', 'ellipse', 'circle', 'redact', 'placeholder'].includes(k)) {
        a.setRect(k === 'circle' ? A.circleRect(m) : m.rect);
        a.setColor(k === 'redact' ? [1, 0, 0] : k === 'placeholder' ? [0, 0.3, 1] : rgb(p.stroke));
        if (p.fill || k === 'redact') a.setInteriorColor(rgb(p.fill || '#000000'));
        a.setBorderWidth(p.stroke ? (p.width || 1) : 0);
        if (p.cloud || k === 'cloud') { a.setBorderEffect('Cloudy'); a.setBorderEffectIntensity(2); }
        dashes(a, p);
      } else if (k === 'legend' || k === 'table') {
        a.setRect(m.rect); a.setColor(rgb(p.stroke || '#333333')); a.setBorderWidth(p.width || 1);
      } else if (k === 'polygon' && GP.hatch && GP.hatch.isPattern(m)) {
        a.setVertices(m.pts); a.setColor(rgb(p.stroke)); a.setBorderWidth(p.width || 0.5);
      } else if (k === 'polygon' || k === 'polyline') {
        a.setVertices(m.pts); a.setColor(rgb(p.stroke)); a.setBorderWidth(p.width || 1);
        if (p.fill) a.setInteriorColor(rgb(p.fill));
        if (p.cloud) { a.setBorderEffect('Cloudy'); a.setBorderEffectIntensity(2); }
        dashes(a, p);
        if (k === 'polyline') { const [st, en] = A.endsOf(m); if (st !== 'none' || en !== 'none') a.setLineEndingStyles(PDF_ENDING[st] || 'None', PDF_ENDING[en] || 'None'); }
      } else if (k === 'line' || k === 'arrow') {
        a.setLine(m.pts[0], m.pts[1]); a.setColor(rgb(p.stroke)); a.setBorderWidth(p.width || 1);
        const [st, en] = A.endsOf(m);
        if (st !== 'none' || en !== 'none') a.setLineEndingStyles(PDF_ENDING[st] || 'None', PDF_ENDING[en] || 'None');
        dashes(a, p);
      } else if (k === 'ink') {
        a.setInkList(m.strokes); a.setColor(rgb(p.stroke)); a.setBorderWidth(p.width || 1);
      } else if (k === 'stamp' || k === 'image') {
        a.setRect(m.rect);
        if (k === 'image' && p.snap && GP.snapshot) { /* its appearance is set last, below (anything set after it would redraw it) */ }
        else if (p.img) a.setStampImage(new mp.Image(GP.dataURLtoBytes(p.img)));
      } else if (k === 'attach') {
        a.setRect(m.rect); a.setColor(rgb(p.stroke)); a.setIcon(p.icon || 'Paperclip');
        if (p.fileData) {
          const fs = doc.addEmbeddedFile(p.fileName || 'file', p.mime || 'application/octet-stream', GP.dataURLtoBytes(p.fileData), new Date(), new Date());
          a.setFileSpec(fs);
        }
      } else if (CUSTOM_AP.has(k)) {
        if (SUBTYPE[k] === 'Line') a.setLine(m.pts[0], m.pts[1]);
        else if (SUBTYPE[k] === 'PolyLine' || SUBTYPE[k] === 'Polygon') a.setVertices(k === 'arc' || k === 'curve' ? A.geomPoints(m) : m.pts);
        else if (SUBTYPE[k] === 'FreeText' || SUBTYPE[k] === 'Circle') a.setRect(k === 'm_count' ? A.bbox(m) : m.rect);
        if (SUBTYPE[k] === 'FreeText') a.setDefaultAppearance({ Helvetica: 'Helv', Times: 'TiRo', Courier: 'Cour' }[p.font || 'Helvetica'] || 'Helv', p.fontsize || 11, rgb(p.text_color || '#000000'));
        if (p.stroke) a.setColor(rgb(p.stroke));
        a.setBorderWidth(p.width || 1);
      }
      const obj = a.getObject();
      obj.put('NM', doc.newString(m.id));
      if (SUBTYPE[k] === 'FreeText' && GP.rich && GP.rich.of(m)) { try { obj.put('RC', doc.newString(GP.rich.toRC(m))); } catch (e) { } }
      if (ctx.hidden && ctx.hidden(m)) obj.put('F', 2);                 // on a layer that is turned off: hidden in every viewer
      if (m.subject) a.setSubject(m.subject);
      const store = A.clone(m);
      store.xf = ctx.pageXf;               // page transform when written (survives rotation)
      obj.put('GPJS', doc.newString(JSON.stringify(store)));
      const hlInk = k === 'ink' && p.hl;       // the highlighter: flat ends, multiplied, as drawn on screen
      if (CUSTOM_AP.has(k) || (GP.hatch && GP.hatch.isPattern(m)) || hlInk) {
        let bb = A.bbox(m);
        if (A.isMeasure(k) && m.kind !== 'm_count') {
          const lb = A.labelBoxes[m.id] || (A.svg(m, { scale: ctx.scaleFor ? ctx.scaleFor(m) : ctx.scale }), A.labelBoxes[m.id]);
          if (lb) bb = GP.rectUnion(bb, lb);
        }
        if (k === 'callout') bb = GP.rectUnion(bb, GP.bboxOf(m.pts.concat([[m.rect[0], m.rect[1]], [m.rect[2], m.rect[3]]])));
        if (k === 'comment' && m.quads && m.quads.length) { const q = m.quads[0]; bb = GP.rectUnion(bb, [q[2] + 1, q[1] - 14, q[2] + 13, q[1] - 2]); }
        const gw = Math.max(2, (p.width || 1) / 2 + 1); bb = [bb[0] - gw, bb[1] - gw, bb[2] + gw, bb[3] + gw];
        const Y = y => bb[1] + bb[3] - y;
        const res = { Font: ctx.fonts, ExtGState: { GSc: { ca: 0.35 }, GSf: { ca: 0.3 }, GSp: { ca: 0.6 }, GSm: { BM: 'Multiply' } } };
        if (p.opacity != null && p.opacity < 1) { res.ExtGState.GSo = { CA: p.opacity, ca: p.opacity }; }
        if (hlInk) res.ExtGState.GSo = Object.assign(res.ExtGState.GSo || {}, { BM: 'Multiply' });
        let ops = apOps(m, Y, ctx.scaleFor ? ctx.scaleFor(m) : ctx.scale);
        if (res.ExtGState.GSo) ops = ['/GSo gs'].concat(ops);
        a.setAppearance(null, null, mp.Matrix.identity, bb, doc.addObject(res), ops.join('\n'));
        // the PDF engine leaves /Rect out for lines and polylines: it must match the appearance box
        // exactly, or viewers stretch the appearance to fit
        const inv = mp.Matrix.invert(ctx.pageXf);
        const T = q => [q[0] * inv[0] + q[1] * inv[2] + inv[4], q[0] * inv[1] + q[1] * inv[3] + inv[5]];
        const cs = [T([bb[0], bb[1]]), T([bb[2], bb[3]])];
        obj.put('Rect', GP.normRect([cs[0][0], cs[0][1], cs[1][0], cs[1][1]]));
      } else if (k === 'image' && p.snap && GP.snapshot) {
        // a pasted snapshot: the sheet's own drawing as its appearance
        try { GP.snapshot.writeVector(m, a, ctx); } catch (e) { console.warn('snapshot', e); if (p.img) a.setStampImage(new mp.Image(GP.dataURLtoBytes(p.img))); a.update(); }
      } else {
        a.update();
      }
      if (m.replies && m.replies.length && GP.review) GP.review.writeReplies(m, a, ctx);
    } catch (e) { console.error('write', k, e); }
    return a;
  };

  // ---- reading annotations back -------------------------------------------------------
  const hex = c => (c && c.length >= 3 ? GP.rgbToHex(c) : (c && c.length === 1 ? GP.rgbToHex([c[0], c[0], c[0]]) : null));
  const IMPORT = new Set(['Square', 'Circle', 'Line', 'Polygon', 'PolyLine', 'Ink', 'Highlight', 'Underline', 'StrikeOut', 'Squiggly', 'Text', 'FreeText', 'Redact']);

  /** Model for an annotation, or null to leave it in the page untouched. */
  A.read = function (a, pageIndex, xfNow) {
    const obj = a.getObject();
    const stored = obj.get('GPJS');
    if (stored && !stored.isNull()) {
      try {
        const m = JSON.parse(stored.asString());
        if (m.xf && xfNow && m.xf.join() !== xfNow.join()) {
          // the page was rotated since: old page space -> PDF space -> new page space
          const inv = GP.engine.Matrix.invert(m.xf);
          A.mapPoints(m, q => {
            const x = q[0] * inv[0] + q[1] * inv[2] + inv[4], y = q[0] * inv[1] + q[1] * inv[3] + inv[5];
            return [x * xfNow[0] + y * xfNow[2] + xfNow[4], x * xfNow[1] + y * xfNow[3] + xfNow[5]];
          });
        }
        delete m.xf;
        m.page = pageIndex;
        return m;
      } catch (e) { /* fall through to a plain import */ }
    }
    const t = a.getType();
    if (!IMPORT.has(t)) return null;
    let kind = null;
    const geom = {};
    const props = {};
    try {
      const c = hex(a.getColor());
      if (t === 'Square') {
        const cloudy = a.hasBorderEffect() && a.getBorderEffect() === 'Cloudy';
        kind = cloudy ? 'cloud' : 'rect';
        geom.rect = a.getRect();
      } else if (t === 'Circle') { kind = 'ellipse'; geom.rect = a.getRect(); }
      else if (t === 'Redact') { kind = 'redact'; geom.rect = a.getRect(); }
      else if (t === 'Line') {
        const ends = a.getLineEndingStyles();
        kind = /Arrow/.test(ends.end + ends.start) ? 'arrow' : 'line';
        geom.pts = a.getLine();
        if (ends.start && /Arrow/.test(ends.start) && !/Arrow/.test(ends.end)) geom.pts.reverse();
        if (kind === 'arrow') props.head = /Closed/.test(ends.end + ends.start) ? 'closed' : 'open';
        // any other line endings, each end as drawn
        const se = geom.pts && ends.start && /Arrow/.test(ends.start) && !/Arrow/.test(ends.end) ? [ends.end, ends.start] : [ends.start, ends.end];
        if (se[0] && se[0] !== 'None') props.start = A.fromPdfEnding(se[0]);
        if (se[1] && se[1] !== 'None' && !(kind === 'arrow' && /^(Open|Closed)Arrow$/.test(se[1]))) props.end = A.fromPdfEnding(se[1]);
      } else if (t === 'Polygon' || t === 'PolyLine') {
        kind = t === 'Polygon' ? 'polygon' : 'polyline'; geom.pts = a.getVertices();
        if (t === 'PolyLine') { try { const e = a.getLineEndingStyles(); if (e.start && e.start !== 'None') props.start = A.fromPdfEnding(e.start); if (e.end && e.end !== 'None') props.end = A.fromPdfEnding(e.end); } catch (x) { } }
        if (t === 'Polygon' && a.hasBorderEffect() && a.getBorderEffect() === 'Cloudy') props.cloud = true;
      } else if (t === 'Ink') { kind = 'ink'; geom.strokes = a.getInkList(); }
      else if (['Highlight', 'Underline', 'StrikeOut', 'Squiggly'].includes(t)) {
        kind = { Highlight: 'highlight', Underline: 'underline', StrikeOut: 'strikeout', Squiggly: 'squiggly' }[t];
        geom.quads = a.getQuadPoints().map(q => GP.bboxOf([[q[0], q[1]], [q[2], q[3]], [q[4], q[5]], [q[6], q[7]]]));
        if (kind === 'highlight' && a.getContents()) kind = 'comment';
      } else if (t === 'Text') { kind = 'note'; const r = a.getRect(); geom.rect = [r[0], r[1], r[0] + 20, r[1] + 20]; }
      else if (t === 'FreeText') {
        kind = 'textbox'; geom.rect = a.getRect();
        try { const da = a.getDefaultAppearance(); props.fontsize = da.size || 11; props.text_color = hex(da.color) || '#000000'; props.font = /Ti/.test(da.font) ? 'Times' : /Co/.test(da.font) ? 'Courier' : 'Helvetica'; } catch (e) { }
        props.stroke = null; props.width = 0;
      }
      if (!kind) return null;
      if (c && kind !== 'textbox') props.stroke = c;
      if (a.hasInteriorColor && a.hasInteriorColor()) { const f = hex(a.getInteriorColor()); if (f) props.fill = f; }
      if (a.hasBorder && a.hasBorder()) props.width = a.getBorderWidth();
      const op = a.getOpacity(); if (op != null && op < 1) props.opacity = op;
    } catch (e) { console.warn('import', t, e); return null; }
    const m = A.create(kind, pageIndex, geom);
    Object.assign(m.props, props);
    m.text = a.getContents() || '';
    try { m.author = a.getAuthor() || ''; } catch (e) { }
    try { const d = a.getModificationDate(); if (d) m.modified = d.toISOString(); } catch (e) { }
    if (kind === 'textbox' && !m.rect) return null;
    // rich text from another PDF program (/RC): bold, italic, colors, sizes, alignment
    if (kind === 'textbox' && GP.rich) {
      try {
        const rc = a.getObject().get('RC');
        if (rc && !rc.isNull()) {
          const rich = GP.rich.fromRC(rc.isString() ? rc.asString() : rc.readStream().asString(), m.props.fontsize || 11);
          if (rich && GP.rich.formatted(rich)) { m.rich = rich; m.text = GP.rich.plain(rich); }
        }
      } catch (e) { }
    }
    return m;
  };
})();
