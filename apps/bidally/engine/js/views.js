/* Drawings at their own scales on one sheet (viewports).
 *
 * A sheet often carries several drawings at different scales - a floor plan at 1/4" = 1'-0" and an
 * enlarged toilet plan at 1/2" = 1'-0" - each with its title and scale written under it. A measurement
 * has to use the scale of the drawing it is on, not the sheet's.
 *
 * Guava finds the drawings on a sheet by themselves: it reads each drawing title that has a scale with
 * it ("2  ENLARGED TOILET PLAN  SCALE: 1/2" = 1'-0""), gathers the line work into separate drawings
 * (lines that touch or nearly touch belong together; the sheet border, the title block and lines that
 * run across the sheet are left out), and gives each drawing the title written just below it. The
 * drawings found can be kept as viewports - a rectangle with a scale, saved in the PDF - and then
 * every measurement inside one uses its scale. The one-click room area uses them straight away.
 *
 * GP.views.at(doc, i, pt) the viewport a point is in (kept ones first, then found ones if asked);
 * doc.scaleAt(i, pt) and doc.scaleFor(m) (document.js) are what measurements use. */
(function () {
  'use strict';
  const GP = window.GP, tr = GP.tr;
  const D = () => GP.dialogs;
  const V = {};
  const KEY = 'GPViews';

  // ---------------------------------------------------------------- kept viewports
  /** The viewports kept in the PDF for page i: [{rect, f, unit, label, title}] */
  V.stored = function (doc, i) {
    try {
      const v = doc.page(i).getObject().get(KEY);
      if (v && v.isString()) { const a = JSON.parse(v.asString()); return Array.isArray(a) ? a : []; }
    } catch (e) { }
    return [];
  };
  V.store = function (doc, i, list) {
    doc.pushUndo(tr('Viewports'), true);
    const o = doc.page(i).getObject();
    if (list.length) o.put(KEY, doc.mdoc.newString(JSON.stringify(list.map(v => ({ rect: v.rect.map(n => Math.round(n * 100) / 100), f: v.f, unit: v.unit, label: v.label, title: v.title || '' })))));
    else { try { o.delete(KEY); } catch (e) { } }
    doc.changed('scale');
  };
  const inside = (r, p) => p[0] >= r[0] && p[0] <= r[2] && p[1] >= r[1] && p[1] <= r[3];
  const areaOf = r => (r[2] - r[0]) * (r[3] - r[1]);
  /** The viewport point p is in: the smallest kept one holding it; with {auto: true}, the drawings found
   *  on the sheet as well. {rect, f, unit, label, title, auto} or null. */
  V.at = function (doc, i, p, o = {}) {
    let list = V.stored(doc, i).map(v => Object.assign({ auto: false }, v));
    if (o.auto && !list.length) list = V.detect(doc, i);
    const hits = list.filter(v => inside(v.rect, p)).sort((a, b) => areaOf(a.rect) - areaOf(b.rect));
    return hits[0] || null;
  };
  V.scaleOf = v => ({ f: v.f, unit: v.unit, label: v.label, ok: true, view: v.title || '' });

  // ---------------------------------------------------------------- finding the drawings
  const cache = new Map();
  /** The drawings on a sheet that have their own scale written under them. */
  V.detect = function (doc, i) {
    const key = (doc._vsid || (doc._vsid = Math.random().toString(36).slice(2))) + ':' + i + ':' + (doc._cver || 0);
    if (cache.has(key)) return cache.get(key);
    let out = [];
    try { out = detect(doc, i); } catch (e) { console.warn('views', e); }
    if (cache.size > 20) cache.delete(cache.keys().next().value);
    cache.set(key, out);
    return out;
  };
  function textLines(doc, i) {
    const js = JSON.parse(doc.stext(i).asJSON()), out = [];
    for (const bl of js.blocks || []) for (const l of bl.lines || []) if (l.text && l.text.trim()) out.push({ text: l.text.trim(), r: [l.bbox.x, l.bbox.y, l.bbox.x + l.bbox.w, l.bbox.y + l.bbox.h] });
    return out;
  }
  function detect(doc, i) {
    const b = doc.bounds(i), W = b[2] - b[0], H = b[3] - b[1], M = GP.measure;
    const lines = textLines(doc, i);
    // 1. scale notes that belong to a drawing title: the title on the same line before the scale, or
    //    the line just above it
    const notes = [];
    for (const l of lines) {
      const s = GP.sheetScale.parse(l.text);
      if (!s || !s.ratio) continue;
      let title = l.text.replace(/SCALE\s*[:.]?.*$/i, '').replace(/^\s*\d+\s+/, '').trim();
      if (!/[A-Z]{3,}/i.test(title)) {
        const h = l.r[3] - l.r[1];
        const above = lines.filter(x => x !== l && x.r[3] <= l.r[1] + h * 0.3 && l.r[1] - x.r[3] < h * 2.6 && x.r[2] > l.r[0] - h * 2 && x.r[0] < l.r[2] + h * 2 && /[A-Z]{3,}/i.test(x.text) && !GP.sheetScale.parse(x.text))
          .sort((a, c) => c.r[3] - a.r[3]);
        title = above.length ? above[0].text.replace(/^\s*\d+\s+/, '').trim() : '';
        if (title) l.titleR = above[0].r;
      }
      if (!title || /^(DRAWING\s+|DWG\.?\s+|PLOT\s+)?SCALE$/i.test(title)) continue;      // a title block's "SCALE" box
      notes.push({ title, scale: s, r: l.titleR ? GP.rectUnion(l.r, l.titleR) : l.r });
    }
    if (!notes.length) return [];
    // 2. the line work, gathered into drawings: pieces whose boxes touch (within a gap) belong together.
    //    The border, the title block's frame and anything running most of the way across are left out.
    const g = GP.visualSearch._geometry(doc, i);
    const gap = Math.max(4, Math.min(W, H) * 0.012);
    const pcs = g.pieces.filter(p => !p.ch && p.w < W * 0.55 && p.h < H * 0.55);
    const parent = pcs.map((_, k) => k);
    const find = k => { while (parent[k] !== k) k = parent[k] = parent[parent[k]]; return k; };
    const cell = gap * 4, grid = new Map();
    pcs.forEach((p, k) => {
      for (let cy = Math.floor((p.y0 - gap) / cell); cy <= Math.floor((p.y1 + gap) / cell); cy++) for (let cx = Math.floor((p.x0 - gap) / cell); cx <= Math.floor((p.x1 + gap) / cell); cx++) {
        const key = cx + ',' + cy, list = grid.get(key);
        if (list) { for (const j of list) { const q = pcs[j]; if (p.x0 - gap <= q.x1 && q.x0 - gap <= p.x1 && p.y0 - gap <= q.y1 && q.y0 - gap <= p.y1) { const a = find(k), c = find(j); if (a !== c) parent[a] = c; } } list.push(k); }
        else grid.set(key, [k]);
      }
    });
    const groups = new Map();
    pcs.forEach((p, k) => {
      const r = find(k); let gr = groups.get(r);
      if (!gr) groups.set(r, gr = { r: [p.x0, p.y0, p.x1, p.y1], L: 0 });
      gr.r = [Math.min(gr.r[0], p.x0), Math.min(gr.r[1], p.y0), Math.max(gr.r[2], p.x1), Math.max(gr.r[3], p.y1)]; gr.L += p.L;
    });
    const drawings = [...groups.values()].filter(d => (d.r[2] - d.r[0]) > Math.min(W, H) * 0.04 && (d.r[3] - d.r[1]) > Math.min(W, H) * 0.04 && d.L > 40);
    // 3. each drawing goes with the title just below it (overlapping it sideways); titles are under drawings
    const byNote = new Map();
    for (const d of drawings) {
      let best = null, bd = Infinity;
      for (const n of notes) {
        const h = n.r[3] - n.r[1], below = n.r[1] - d.r[3];
        if (below < -h * 3 || below > Math.max(H * 0.12, h * 8)) continue;
        if (n.r[2] < d.r[0] - h * 4 || n.r[0] > d.r[2] + h * 4) continue;
        if (n.r[1] < d.r[1]) continue;                          // the title is under the drawing, not inside its top
        const dx = Math.max(0, d.r[0] - n.r[2], n.r[0] - d.r[2]);
        const cost = Math.abs(below) + dx * 2;
        if (cost < bd) { bd = cost; best = n; }
      }
      if (best) { if (!byNote.has(best)) byNote.set(best, []); byNote.get(best).push(d); }
    }
    const out = [];
    for (const [n, ds] of byNote) {
      let r = n.r.slice();
      for (const d of ds) r = GP.rectUnion(r, d.r);
      const pad = 6;
      out.push({ rect: [r[0] - pad, r[1] - pad, r[2] + pad, r[3] + pad], f: M.scaleFromPreset(n.scale.ratio), unit: n.scale.unit, label: n.scale.label, title: n.title, auto: true });
    }
    // two titles claiming overlapping drawings: the smaller wins its own part (kept as found; at() picks the smallest)
    return out;
  }

  // ---------------------------------------------------------------- the command
  V.open = async function (app) {
    const v = app.view(), doc = app.doc();
    if (!doc || !v) return;
    const i = v.currentPage(), page = doc.scale(i);
    const kept = V.stored(doc, i), found = V.detect(doc, i);
    const rows = kept.length ? kept.map(x => Object.assign({ keep: true }, x)) : found.map(x => Object.assign({ keep: true }, x));
    for (const f of found) if (kept.length && !kept.some(k => Math.abs(k.rect[0] - f.rect[0]) < 4 && Math.abs(k.rect[1] - f.rect[1]) < 4)) rows.push(Object.assign({ keep: false }, f));
    const presets = GP.measure.PRESETS.filter(p => p[1] !== 1);
    const body = document.createElement('div');
    body.innerHTML = `<p class="hint">${tr('A sheet with drawings at different scales: each drawing below has the scale written under its title. Measurements inside a kept drawing use its scale; everywhere else the sheet scale ({s}).').replace('{s}', GP.esc(page.label))}</p>
      ${rows.length ? `<table class="tbl vp-tbl"><thead><tr><th></th><th>${tr('Drawing')}</th><th>${tr('Scale')}</th><th></th></tr></thead><tbody>
      ${rows.map((r, k) => `<tr data-k="${k}"><td><input type="checkbox" data-keep ${r.keep ? 'checked' : ''}></td><td><input data-title value="${GP.esc(r.title || '')}"></td>
        <td><select data-scale>${presets.map(p => `<option value="${GP.esc(p[0])}" ${Math.abs(GP.measure.scaleFromPreset(p[1]) - r.f) < 1e-9 ? 'selected' : ''}>${GP.esc(p[0])}</option>`).join('')}</select></td>
        <td><button type="button" data-show>${tr('Show')}</button></td></tr>`).join('')}</tbody></table>`
        : `<p class="msg">${tr('No drawing on this sheet has its own scale written under its title. Everything on it uses the sheet scale.')}</p>`}`;
    body.onclick = e => {
      const s = e.target.closest('[data-show]'); if (!s) return;
      const r = rows[+s.closest('tr').dataset.k];
      v.showRect(i, r.rect);
    };
    const ok = await D().modal(tr('Drawings and their scales on this sheet'), body, [{ label: tr('Cancel'), value: null }, { label: tr('Keep the ticked ones'), value: true, primary: true }], { wide: true });
    if (!ok) return;
    const list = [];
    body.querySelectorAll('tbody tr').forEach(tr2 => {
      const r = rows[+tr2.dataset.k];
      if (!tr2.querySelector('[data-keep]').checked) return;
      const p = presets.find(x => x[0] === tr2.querySelector('[data-scale]').value);
      list.push({ rect: r.rect, f: GP.measure.scaleFromPreset(p[1]), unit: p[2], label: p[0], title: tr2.querySelector('[data-title]').value.trim() });
    });
    V.store(doc, i, list);
    app.allViews().forEach(x => x.doc === doc && x.pages.forEach(pg => x.drawMarkups(pg.i)));
    D().toast(list.length ? tr('{n} drawings with their own scale on this sheet').replace('{n}', list.length) : tr('The whole sheet uses the sheet scale'));
  };

  GP.views = V;
})();
