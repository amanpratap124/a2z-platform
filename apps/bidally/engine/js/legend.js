/* Legends: a table on the sheet that lists the markups in use (one row per subject and color) with a
 * sample of each, how many there are and, for measurements, their total. It keeps itself up to date
 * as markups are added, changed or deleted.
 *
 * The rows are worked out here and kept in the legend's props (props.rows), so the screen and the
 * saved PDF draw the same thing; layout() turns them into simple shapes both renderers draw. */
(function () {
  'use strict';
  const GP = window.GP, tr = GP.tr;
  const L = GP.legend = {};
  const AREA = new Set(['m_area', 'm_volume', 'm_perimeter', 'polygon', 'rect', 'cloud', 'ellipse', 'circle', 'mask', 'redact']);
  const TEXTY = new Set(['textbox', 'callout', 'date', 'note', 'comment', 'highlight', 'underline', 'strikeout', 'squiggly', 'stamp', 'image', 'attach', 'placeholder']);

  /** The legend's rows: [{key, label, kind, stroke, fill, count, total}] */
  L.rows = function (doc, m) {
    const p = m.props, scope = p.scope || 'page';
    const list = scope === 'document' ? doc.allMarkups() : (doc.markups[m.page] || []);
    const only = p.only ? String(p.only).split(',').map(s => s.trim().toLowerCase()).filter(Boolean) : null;
    const groups = new Map();
    for (const x of list) {
      if (x.kind === 'legend' || x === m) continue;
      if (doc.layerOff && doc.layerOff(x)) continue;
      if (!p.texts && TEXTY.has(x.kind)) continue;
      const label = (x.subject || (x.kind === 'm_count' ? x.props.group : '') || GP.annotations.LABELS[x.kind] || x.kind).trim();
      if (only && !only.includes(label.toLowerCase())) continue;
      const stroke = x.props.stroke || '#000000', key = label + '|' + stroke + '|' + (x.kind === 'm_count' ? 'c' : AREA.has(x.kind) ? 'a' : 'l');
      let g = groups.get(key);
      if (!g) groups.set(key, g = { key, label, kind: x.kind, stroke, fill: x.props.fill || null, count: 0, sums: {}, shape: x.props.shape || 'check', char: x.props.char || '', symd: x.props.symd || '' });
      g.count += x.kind === 'm_count' && x.pts ? x.pts.length : 1;
      if (GP.annotations.isMeasure(x.kind) && x.kind !== 'm_count' && x.kind !== 'm_angle') {
        try {
          const r = GP.measure.rawValues(x.kind, x.pts, doc.scaleFor(x), x.props);
          if (r && isFinite(r[0])) g.sums[r[1]] = (g.sums[r[1]] || 0) + r[0];
        } catch (e) { }
      }
    }
    const out = [...groups.values()].map(g => ({ key: g.key, label: g.label, kind: g.kind, stroke: g.stroke, fill: g.fill, count: g.count, shape: g.shape, char: g.char, symd: g.symd,
      total: Object.entries(g.sums).map(([u, v]) => (Math.round(v * 100) / 100).toLocaleString(undefined, { maximumFractionDigits: 2 }) + ' ' + u).join(', ') }));
    out.sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true }));
    return out;
  };

  const rowH = p => (p.fontsize || 9) * 1.9;
  /** The height the legend needs for its rows. */
  L.height = m => rowH(m.props) * ((m.props.rows || []).length + 1) + (m.props.rows && m.props.rows.length ? 0 : rowH(m.props)) + 4;

  /** Shapes to draw: [{t:'rect'|'line'|'circle'|'text', ...}] in page points (y down). */
  L.layout = function (m) {
    const p = m.props, r = m.rect, fs = p.fontsize || 9, h = rowH(p), rows = p.rows || [], out = [];
    const x0 = r[0], y0 = r[1], x1 = r[2], W = x1 - x0;
    const totals = p.totals !== false, cntX = x1 - (totals ? Math.max(70, W * 0.32) : 0) - 8, totX = x1 - 6;
    out.push({ t: 'rect', r: [r[0], r[1], r[2], r[3]], stroke: p.stroke || '#333333', fill: p.fill || null, w: p.width || 1 });
    out.push({ t: 'text', x: x0 + 6, y: y0 + (h - fs * 1.15) / 2, size: fs * 1.15, color: p.text_color || '#000000', s: p.title || tr('Legend') });
    if (totals || true) out.push({ t: 'text', x: cntX, y: y0 + (h - fs) / 2 + 1, size: fs * 0.85, color: '#666666', s: tr('Qty'), anchor: 'end' });
    if (totals) out.push({ t: 'text', x: totX, y: y0 + (h - fs) / 2 + 1, size: fs * 0.85, color: '#666666', s: tr('Total'), anchor: 'end' });
    out.push({ t: 'line', a: [x0, y0 + h], b: [x1, y0 + h], stroke: p.stroke || '#333333', w: 0.5 });
    if (!rows.length) out.push({ t: 'text', x: x0 + 6, y: y0 + h + (h - fs) / 2, size: fs, color: '#888888', s: tr('No markups on this page yet') });
    rows.forEach((row, k) => {
      const y = y0 + h * (k + 1), cy = y + h / 2, sx = x0 + 6, sw = Math.min(22, h * 1.3);
      if (row.kind === 'm_count') {
        // the group's own count symbol, drawn as it is on the sheet
        const rr = Math.min(5.5, h / 2.6), c = [sx + sw / 2, cy];
        const mk = GP.annotations.countMarker(row.shape || 'check', c, rr, { symd: row.symd });
        if (mk.fill) out.push({ t: 'path', segs: mk.fill, stroke: row.stroke, fill: row.stroke, fo: mk.fillAlpha, w: Math.max(0.6, rr * 0.22) });
        for (const l of mk.lines) out.push({ t: 'path', segs: l, stroke: row.stroke, fill: null, w: Math.max(0.6, rr * 0.22) });
        if (!mk.fill && !mk.lines.length && !row.char) out.push({ t: 'circle', c, r: Math.min(4, h / 3), stroke: row.stroke, fill: row.stroke });
        if (row.char) out.push({ t: 'text', x: c[0], y: c[1] - rr * 0.78, size: rr * 1.1, color: row.stroke, s: row.char, anchor: 'middle' });
      }
      else if (AREA.has(row.kind)) out.push({ t: 'rect', r: [sx, cy - h * 0.28, sx + sw, cy + h * 0.28], stroke: row.stroke, fill: row.fill, w: 1, fo: 0.35 });
      else if (TEXTY.has(row.kind)) out.push({ t: 'rect', r: [sx, cy - h * 0.28, sx + sw, cy + h * 0.28], stroke: row.stroke, fill: row.kind === 'highlight' ? row.stroke : null, w: 0.8, fo: 0.45 });
      else out.push({ t: 'line', a: [sx, cy], b: [sx + sw, cy], stroke: row.stroke, w: 1.6 });
      const lx = sx + sw + 6, maxW = cntX - 24 - lx;
      let s = row.label;
      while (s.length > 3 && GP.annotations.textWidth(s, fs) > maxW) s = s.slice(0, -2);
      if (s !== row.label) s = s.replace(/.$/, '…');
      out.push({ t: 'text', x: lx, y: cy - fs * 0.6, size: fs, color: p.text_color || '#000000', s });
      out.push({ t: 'text', x: cntX, y: cy - fs * 0.6, size: fs, color: p.text_color || '#000000', s: String(row.count), anchor: 'end' });
      if (totals && row.total) out.push({ t: 'text', x: totX, y: cy - fs * 0.6, size: fs, color: p.text_color || '#000000', s: row.total, anchor: 'end' });
    });
    return out;
  };

  /** Bring every legend in the document up to date (its rows and its height). */
  L.refresh = function (doc, pages) {
    if (!doc || !doc.markups || L._busy) return false;
    let changed = new Set();
    const legends = [];
    for (let i = 0; i < doc.markups.length; i++) for (const m of doc.markups[i] || []) if (m.kind === 'legend') legends.push(m);
    if (!legends.length) return false;
    L._busy = true;
    try {
      for (const m of legends) {
        if (pages && m.props.scope !== 'document' && !pages.has(m.page)) continue;
        const rows = L.rows(doc, m), before = JSON.stringify(m.props.rows || []);
        if (JSON.stringify(rows) === before) continue;
        m.props.rows = rows;
        m.rect[3] = m.rect[1] + L.height(m);
        changed.add(m.page);
      }
      changed.forEach(i => doc.changed('markups', i));
    } finally { L._busy = false; }
    return changed.size > 0;
  };

  GP.on('doc-changed', (doc, what, page) => {
    if (what !== 'markups' && what !== 'scale' && what !== 'layers') return;
    if (L._t) clearTimeout(L._t);
    L._pending = L._pending || new Set();
    L._doc = doc;
    L._t = setTimeout(() => { L._t = null; L.refresh(L._doc); }, 30);
  });
  GP.on('markup-adding', (doc, m) => {
    if (m.kind !== 'legend') return;
    m.props.rows = L.rows(doc, m);
    m.rect[3] = m.rect[1] + L.height(m);
  });
})();
