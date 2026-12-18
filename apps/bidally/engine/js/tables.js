/* Tables on the sheet: a real table drawn on the drawing, with a title, headings and rows.
 *
 * A table can hold rows you type (or the AI writes), or it can be live: told to show the markups,
 * the measurements, the counts or the segment lengths, it fills itself in and keeps itself up to
 * date as the drawing is marked up - the way a legend does. It is drawn with the same simple shapes
 * as a legend, so the screen, the printer and the saved PDF all show the same table. */
(function () {
  'use strict';
  const GP = window.GP, tr = GP.tr;
  const T = GP.tables = {};
  const A = () => GP.annotations;

  T.SOURCES = () => [
    ['custom', tr('Rows I give it')],
    ['markups', tr('Markups (comments, clouds, measurements...)')],
    ['measurements', tr('Measurements, one row each')],
    ['totals', tr('Measurement totals by type')],
    ['counts', tr('Count groups and how many of each')],
    ['segments', tr('Segment lengths, leg by leg')],
    ['spaces', tr('Totals by space')],
    ['sheets', tr('The sheets in this document')],
  ];

  const esc = s => String(s == null ? '' : s);
  const num = n => (Math.round(n * 100) / 100).toLocaleString(undefined, { maximumFractionDigits: 2 });

  /** The head and rows a live table should show right now. */
  T.build = function (doc, m) {
    const p = m.props, src = p.source || 'custom';
    if (src === 'custom') return { head: p.head || [], rows: (p.rows || []).map(r => r.map(esc)) };
    const pages = p.scope === 'document' ? null : [m.page];
    const keep = r => {
      if (p.filter_type && !String(p.filter_type).toLowerCase().split(',').map(s => s.trim()).filter(Boolean).some(t => String(r[2]).toLowerCase().includes(t))) return false;
      if (p.filter_text && !r.join(' ').toLowerCase().includes(String(p.filter_text).toLowerCase())) return false;
      return true;
    };
    const R = GP.reports;
    if (src === 'markups') {
      const head = R.COMMENT_HEAD.slice(0, 8), rows = R.commentRows(doc, pages).filter(keep).map(r => r.slice(0, 8).map(esc));
      return { head, rows };
    }
    if (src === 'measurements') {
      const head = [tr('Page'), tr('Type'), tr('Group'), tr('Measurement'), tr('Comment')];
      return { head, rows: R.measureRows(doc, pages).filter(keep).map(r => [r[1], r[2], r[3], r[4], r[7]].map(esc)) };
    }
    if (src === 'totals') {
      const head = R.TOTAL_HEAD();
      return { head, rows: R.measureTotals(R.measureRows(doc, pages)).map(r => r.map(esc)) };
    }
    if (src === 'spaces') {
      const head = R.SPACE_HEAD();
      return { head, rows: R.spaceTotals(R.measureRows(doc, pages)).map(r => r.map(esc)) };
    }
    if (src === 'counts') {
      const head = [tr('Count group'), tr('Quantity')];
      const g = GP.takeoff ? GP.takeoff.countGroups(doc, pages ? m.page : null) : [];
      return { head, rows: g.map(x => [x.group, String(x.n)]) };
    }
    if (src === 'segments') {
      const head = [tr('Measurement'), tr('Leg'), tr('Length')], rows = [];
      const KIND = ['m_poly', 'm_area', 'm_perimeter', 'm_volume'];
      for (const x of doc.allMarkups()) {
        if (!KIND.includes(x.kind) || (pages && !pages.includes(x.page))) continue;
        const sc = doc.scaleFor(x), name = (A().LABELS[x.kind] || x.kind) + (x.props.group ? ' — ' + x.props.group : '');
        for (const sg of GP.measure.segments(x.kind, x.pts, sc, x.props)) rows.push([name, String(sg.i), sg.text]);
      }
      return { head, rows };
    }
    if (src === 'sheets') {
      const head = [tr('Sheet'), tr('Title'), tr('Page')], rows = [];
      const list = GP.sheetIndex ? GP.sheetIndex.read(doc) : [];
      list.forEach(s => rows.push([s.number || '', s.title || '', String(s.page + 1)]));
      return { head, rows };
    }
    return { head: p.head || [], rows: (p.rows || []).map(r => r.map(esc)) };
  };

  // ---------------------------------------------------------------- layout
  const fsOf = p => p.fontsize || 8;
  const padX = p => Math.max(3, fsOf(p) * 0.5);
  const lineH = p => fsOf(p) * 1.32;
  const rowPad = p => Math.max(2, fsOf(p) * 0.3);

  /** Column widths in points, from props.cols (fractions) or worked out from the content. */
  function widths(m, head, rows) {
    const p = m.props, W = Math.max(40, m.rect[2] - m.rect[0]), n = Math.max(1, head.length || (rows[0] || []).length);
    const inner = W - 2 * padX(p);
    let fr = Array.isArray(p.cols) && p.cols.length === n ? p.cols.map(x => Math.max(0.02, +x || 0)) : null;
    if (!fr) {
      const want = new Array(n).fill(0);
      const fs = fsOf(p);
      head.forEach((h, k) => { if (k < n) want[k] = Math.max(want[k], A().textWidth(esc(h), fs) + 8); });
      for (const r of rows.slice(0, 200)) for (let k = 0; k < n; k++) want[k] = Math.max(want[k], Math.min(A().textWidth(esc(r[k]), fs) + 8, inner * 0.55));
      const tot = want.reduce((a, b) => a + b, 0) || 1;
      fr = want.map(w => w / tot);
    }
    const sum = fr.reduce((a, b) => a + b, 0) || 1;
    return fr.map(f => (f / sum) * inner);
  }

  /** Cell text, wrapped to the column or cut short with an ellipsis. */
  function cellLines(p, s, w) {
    const fs = fsOf(p), room = w - 2 * padX(p);
    s = esc(s).replace(/\s*\n\s*/g, ' ');
    if (p.wrap === false) {
      if (A().textWidth(s, fs) <= room) return [s];
      let t = s;
      while (t.length > 2 && A().textWidth(t + '…', fs) > room) t = t.slice(0, -1);
      return [t + '…'];
    }
    const lines = A().wrap(s, fs, room, p.font) || [''];
    const max = Math.max(1, Math.round(p.max_lines || 3));
    if (lines.length <= max) return lines;
    const cut = lines.slice(0, max);
    cut[max - 1] = cut[max - 1].replace(/\s*\S*$/, '') + '…';
    return cut;
  }

  /** Every row's height, the title and heading rows included. */
  function metrics(m) {
    // drawn from what is stored on the markup: refresh() is what reads the drawing, not every frame
    const p = m.props, head = p.head || [], rows = p.rows || [];
    const w = widths(m, head, rows), lh = lineH(p), pad = rowPad(p);
    const titleH = p.title ? fsOf(p) * 1.9 : 0;
    const headH = head.length ? lh + 2 * pad : 0;
    const rowH = rows.map(r => Math.max(1, ...w.map((cw, k) => cellLines(p, r[k], cw).length)) * lh + 2 * pad);
    return { head, rows, w, lh, pad, titleH, headH, rowH };
  }
  T.metrics = metrics;

  /** How tall the table needs to be for what it holds. */
  T.height = function (m) {
    const q = metrics(m);
    return Math.max(24, q.titleH + q.headH + q.rowH.reduce((a, b) => a + b, 0) + 2);
  };

  /** Shapes to draw, the same kinds a legend uses: rect, line, text. */
  T.layout = function (m) {
    const p = m.props, r = m.rect, out = [], fs = fsOf(p), px = padX(p);
    const q = metrics(m), x0 = r[0], y0 = r[1], x1 = r[2];
    const grid = p.grid !== false, textCol = p.text_color || '#000000';
    out.push({ t: 'rect', r: [r[0], r[1], r[2], r[3]], stroke: p.stroke || '#333333', fill: p.fill || null, w: p.width || 1 });
    let y = y0;
    if (p.title) {
      out.push({ t: 'text', x: x0 + px, y: y + (q.titleH - fs * 1.15) / 2, size: fs * 1.15, color: textCol, s: p.title });
      y += q.titleH;
      out.push({ t: 'line', a: [x0, y], b: [x1, y], stroke: p.stroke || '#333333', w: 0.7 });
    }
    const colX = []; { let x = x0 + px; for (const cw of q.w) { colX.push(x); x += cw; } }
    const align = k => (Array.isArray(p.align) && p.align[k]) || 'left';
    const put = (s, k, yy) => {
      const a = align(k), cw = q.w[k];
      if (a === 'right') return { t: 'text', x: colX[k] + cw - px, y: yy, size: fs, color: textCol, s, anchor: 'end' };
      if (a === 'center') return { t: 'text', x: colX[k] + cw / 2, y: yy, size: fs, color: textCol, s, anchor: 'middle' };
      return { t: 'text', x: colX[k], y: yy, size: fs, color: textCol, s };
    };
    if (q.head.length) {
      if (p.head_fill) out.push({ t: 'rect', r: [x0, y, x1, y + q.headH], stroke: null, fill: p.head_fill, w: 0 });
      q.head.forEach((h, k) => { if (k < q.w.length) out.push(Object.assign(put(esc(h), k, y + q.pad), { color: p.head_color || '#333333' })); });
      y += q.headH;
      out.push({ t: 'line', a: [x0, y], b: [x1, y], stroke: p.stroke || '#333333', w: 0.7 });
    }
    if (!q.rows.length) out.push({ t: 'text', x: x0 + px, y: y + q.pad, size: fs, color: '#888888', s: p.empty || tr('Nothing to show yet') });
    q.rows.forEach((row, i) => {
      const h = q.rowH[i];
      if (p.zebra !== false && i % 2 === 1) out.push({ t: 'rect', r: [x0, y, x1, y + h], stroke: null, fill: p.zebra_fill || '#f2f2f2', w: 0 });
      for (let k = 0; k < q.w.length; k++) cellLines(p, row[k], q.w[k]).forEach((ln, li) => out.push(put(ln, k, y + q.pad + li * q.lh)));
      y += h;
      if (grid && i < q.rows.length - 1) out.push({ t: 'line', a: [x0, y], b: [x1, y], stroke: p.grid_color || '#cccccc', w: 0.4 });
    });
    if (grid) for (let k = 1; k < q.w.length; k++) out.push({ t: 'line', a: [colX[k] - px / 2, y0 + q.titleH], b: [colX[k] - px / 2, Math.min(r[3], y)], stroke: p.grid_color || '#cccccc', w: 0.4 });
    return out;
  };

  /** Fill in every live table from the drawing, and give every table the height its rows need
   *  (a table made wider or narrower needs a different height for the same rows). */
  T.refresh = function (doc, pages) {
    if (!doc || !doc.markups || T._busy) return false;
    const list = [];
    for (let i = 0; i < doc.markups.length; i++) for (const m of doc.markups[i] || []) if (m.kind === 'table') list.push(m);
    if (!list.length) return false;
    const changed = new Set();
    T._busy = true;
    try {
      for (const m of list) {
        const live = (m.props.source || 'custom') !== 'custom';
        if (live && !(pages && m.props.scope !== 'document' && !pages.has(m.page))) {
          const data = T.build(doc, m), before = JSON.stringify([m.props.head || [], m.props.rows || []]);
          if (JSON.stringify([data.head, data.rows]) !== before) { m.props.head = data.head; m.props.rows = data.rows; changed.add(m.page); }
        }
        const want = m.rect[1] + T.height(m);
        if (Math.abs(m.rect[3] - want) > 0.5) { m.rect[3] = want; changed.add(m.page); }
      }
      changed.forEach(i => doc.changed('markups', i));
    } finally { T._busy = false; }
    return changed.size > 0;
  };

  /** Make a table markup. o: {page, rect, title, source, scope, head, rows, cols, align, fontsize...} */
  T.make = function (doc, o = {}) {
    const i = o.page != null ? o.page : 0, b = doc.bounds(i);
    const w = Math.min(o.width || 320, (b[2] - b[0]) * 0.92);
    const x = o.rect ? o.rect[0] : b[0] + 36, y = o.rect ? o.rect[1] : b[1] + 36;
    const m = A().create('table', i, { rect: [x, y, o.rect ? Math.max(o.rect[2], x + 80) : x + w, y + 60] });
    const p = m.props;
    for (const k of ['title', 'source', 'scope', 'head', 'rows', 'cols', 'align', 'fontsize', 'stroke', 'fill', 'head_fill', 'zebra', 'grid', 'wrap', 'max_lines', 'filter_type', 'filter_text', 'empty'])
      if (o[k] != null) p[k] = o[k];
    if ((p.source || 'custom') !== 'custom') { const d = T.build(doc, m); p.head = d.head; p.rows = d.rows; }
    m.rect[3] = m.rect[1] + T.height(m);
    const bot = b[3] - 18;
    if (m.rect[3] > bot) m.rect[1] = Math.max(b[1] + 12, m.rect[1] - (m.rect[3] - bot)), m.rect[3] = m.rect[1] + T.height(m);
    return m;
  };

  // ---------------------------------------------------------------- the command
  T.insert = async function (app, page, rect) {
    const doc = app.doc(), v = app.view();
    if (!doc) return null;
    const at = page != null ? page : (v ? v.currentPage() : 0);
    const r = await GP.dialogs.form(tr('Table on the sheet'), [
      { key: 'source', label: tr('What it shows'), type: 'select', options: T.SOURCES(), value: 'markups' },
      { key: 'title', label: tr('Title'), value: tr('Markups') },
      { key: 'scope', label: tr('From'), type: 'select', options: [['page', tr('this sheet')], ['document', tr('the whole document')]], value: 'page' },
      { key: 'filter_type', label: tr('Only these types'), value: '', hint: tr('Leave empty for all. Otherwise a few words, separated by commas: cloud, area, count') },
      { key: 'width', label: tr('Width'), type: 'number', min: 80, max: 2000, step: 10, value: rect ? Math.round(rect[2] - rect[0]) : 360, unit: 'pt' },
      { key: 'fontsize', label: tr('Text size'), type: 'number', min: 4, max: 24, step: 0.5, value: 8, unit: 'pt' },
      { key: 'wrap', label: tr('Wrap long text onto more lines'), type: 'checkbox', value: true },
      { key: 'zebra', label: tr('Shade every other row'), type: 'checkbox', value: true },
      { type: 'html', html: `<p class="hint">${GP.esc(tr('A table that shows markups, measurements or counts keeps itself up to date as you mark up the drawing. Drag its left or right edge to make it wider; it grows downwards by itself.'))}</p>` },
    ], { wide: true, ok: tr('Place the table') });
    if (!r) { if (app.tool === 'table') app.setTool('select'); return null; }
    const m = T.make(doc, Object.assign({ page: at, rect: rect ? [rect[0], rect[1], rect[2], rect[1] + 60] : null }, r, { title: String(r.title || '').trim() }));
    doc.addMarkup(m, tr('Table'));
    if (app.tool !== 'select') app.setTool('select');
    v.select([m.id]); v.showRect(at, m.rect);
    app.status(tr('Table placed: drag it to move it, drag an edge to change its width'));
    return m;
  };

  GP.on('doc-changed', (doc, what) => {
    if (what !== 'markups' && what !== 'scale' && what !== 'layers') return;
    if (T._t) clearTimeout(T._t);
    T._doc = doc;
    T._t = setTimeout(() => { T._t = null; T.refresh(T._doc); }, 40);
  });
  GP.on('markup-adding', (doc, m) => {
    if (m.kind !== 'table' || (m.props.source || 'custom') === 'custom') return;
    const d = T.build(doc, m);
    m.props.head = d.head; m.props.rows = d.rows;
    m.rect[3] = m.rect[1] + T.height(m);
  });
})();
