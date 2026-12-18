/* Spaces: name the rooms, and the takeoff totals itself room by room.
 *
 * A space is an area on the sheet with a name - Kitchen, Lobby, Unit 204 - and, if you like, a
 * parent - Level 2 - so spaces nest the way a building does. Every measurement whose middle falls
 * inside a space belongs to it: the takeoff report gets a Space column and a sheet of totals by
 * space, so "how much base cabinet in Unit 204" is a filter rather than an afternoon. Measurements
 * outside every space are totalled as "Not in a space", so nothing drops out unseen.
 *
 * A space is an ordinary area markup marked as a space, so it is drawn, selected, moved, saved and
 * shown in the markups list like any other, and other PDF readers see an area. The quickest way to
 * make one is the one-click room tool: click inside a room, then Make a space. */
(function () {
  'use strict';
  const GP = window.GP, tr = GP.tr;
  const D = () => GP.dialogs;
  const S = {};
  const SHAPES = new Set(['m_area', 'polygon', 'rect', 'cloud', 'm_perimeter', 'm_volume']);

  S.is = m => !!(m && m.props && m.props.space);
  S.list = doc => doc.allMarkups().filter(S.is);
  S.path = m => (m.props.spaceParent ? m.props.spaceParent + ' › ' : '') + m.props.space;

  const polyOf = m => {
    if (m.pts && m.pts.length >= 3) return m.pts;
    if (m.rect) { const [a, b, c, d] = m.rect; return [[a, b], [c, b], [c, d], [a, d]]; }
    return null;
  };
  const centre = m => {
    if (m.pts && m.pts.length) {
      if (m.pts.length >= 3 && GP.measure && GP.measure.area(m.pts) > 0) {
        // the centre of area, so an L-shaped room's middle is inside the L
        let cx = 0, cy = 0, a = 0;
        const P = m.pts;
        for (let i = 0; i < P.length; i++) {
          const [x0, y0] = P[i], [x1, y1] = P[(i + 1) % P.length], k = x0 * y1 - x1 * y0;
          a += k; cx += (x0 + x1) * k; cy += (y0 + y1) * k;
        }
        if (Math.abs(a) > 1e-6) return [cx / (3 * a), cy / (3 * a)];
      }
      return [m.pts.reduce((s, p) => s + p[0], 0) / m.pts.length, m.pts.reduce((s, p) => s + p[1], 0) / m.pts.length];
    }
    if (m.rect) return [(m.rect[0] + m.rect[2]) / 2, (m.rect[1] + m.rect[3]) / 2];
    return null;
  };
  const inside = (pt, poly) => {
    let c = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, yi] = poly[i], [xj, yj] = poly[j];
      if ((yi > pt[1]) !== (yj > pt[1]) && pt[0] < (xj - xi) * (pt[1] - yi) / (yj - yi) + xi) c = !c;
    }
    return c;
  };
  const areaOf = poly => Math.abs(GP.measure.area(poly));

  /** The space a markup belongs to: the smallest space on its page holding its middle. */
  S.at = function (doc, m) {
    const c = centre(m);
    if (!c) return null;
    let best = null, bestA = Infinity;
    for (const s of (doc.markups[m.page] || [])) {
      if (!S.is(s)) continue;
      if (s.id === m.id) return s;                     // a space belongs to itself
      const poly = polyOf(s);
      if (!poly || !inside(c, poly)) continue;
      const a = areaOf(poly);
      if (a < bestA) { best = s; bestA = a; }
    }
    return best;
  };
  S.nameAt = (doc, m) => { const s = S.at(doc, m); return s ? S.path(s) : ''; };

  /** Turn markups into spaces. */
  S.make = function (doc, marks, names, parent) {
    doc.pushUndo(tr('Make a space'));
    marks.forEach((m, k) => {
      const mm = doc.find(m.id) || m;
      // a plain shape becomes an area measurement, so its area is known and reported
      if (mm.kind !== 'm_area' && mm.kind !== 'm_volume' && mm.kind !== 'm_perimeter') {
        const poly = polyOf(mm);
        if (poly) { mm.kind = 'm_area'; mm.pts = poly; delete mm.rect; }
      }
      // a space is drawn green and dashed, so it reads as a region rather than a takeoff item
      mm.props = Object.assign({}, mm.props, { space: names[k], spaceParent: parent || '', stroke: '#2f7d32', fill: '#e3f0d8', opacity: 0.6, dash: true });
    });
    doc.changed('markups');
  };
  S.unmake = function (doc, m) {
    doc.pushUndo(tr('Remove the space'));
    const mm = doc.find(m.id) || m;
    const p = Object.assign({}, mm.props); delete p.space; delete p.spaceParent;
    mm.props = p;
    doc.changed('markups');
  };

  // ---------------------------------------------------------------- the commands
  S.makeCommand = async function (app) {
    const v = app.view(), doc = app.doc();
    if (!doc || !v) return;
    const sel = [...v.selection].map(id => doc.find(id)).filter(m => m && SHAPES.has(m.kind) && polyOf(m));
    if (!sel.length) return D().alert(tr('Select the outline of a room first: an area, a polygon, a rectangle or a cloud. The quickest way is the one-click room tool - click inside the room, then Make a space.'), tr('Make a space'));
    const parents = [...new Set(S.list(doc).map(s => s.props.spaceParent).filter(Boolean))];
    const o = await D().form(tr('Make a space'), [
      { key: 'name', label: sel.length > 1 ? tr('Name (each gets a number after it)') : tr('Name'), value: sel.length > 1 ? tr('Room') : (sel[0].text || tr('Room')) },
      { key: 'parent', label: tr('Inside (level, wing, unit - optional)'), value: parents[0] || '', hint: parents.length ? tr('Used already') + ': ' + parents.join(', ') : '' },
    ], { ok: tr('Make') });
    if (!o || !String(o.name).trim()) return;
    const base = String(o.name).trim();
    const names = sel.length > 1 ? sel.map((m, k) => base + ' ' + (k + 1)) : [base];
    S.make(doc, sel, names, String(o.parent || '').trim());
    D().toast(sel.length > 1 ? tr('{n} spaces made').replace('{n}', sel.length) : tr('Space made: {n}').replace('{n}', base));
  };

  /** Every space, with what is measured inside it. */
  S.open = async function (app) {
    const doc = app.doc();
    if (!doc) return;
    const all = S.list(doc);
    if (!all.length) return D().alert(tr('No spaces yet. Outline a room - the one-click room tool is quickest - then use Make a space.'), tr('Spaces'));
    const rows = GP.reports.measureRows(doc);
    const draw = () => {
      const list = S.list(doc).sort((a, b) => a.page - b.page || GP.sets.compare(S.path(a), S.path(b)));
      return `<p class="hint">${tr('Every measurement whose middle is inside a space belongs to it. The takeoff report totals them space by space.')}</p>
        <table class="tbl sp-tbl"><thead><tr><th>${tr('Space')}</th><th>${tr('Inside')}</th><th>${tr('Page')}</th><th>${tr('Area')}</th><th>${tr('Measurements in it')}</th><th></th></tr></thead><tbody>
        ${list.map(s => {
          const inIt = rows.filter(r => r[9] === S.path(s) && !(r[2] === GP.annotations.LABELS.m_area && r[7] === s.text)).length - 1;
          const sc = doc.scaleFor(s);
          return `<tr data-id="${s.id}"><td><input class="n" value="${GP.esc(s.props.space)}"></td><td><input class="p" value="${GP.esc(s.props.spaceParent || '')}"></td>
            <td>${s.page + 1}</td><td>${GP.esc(GP.measure.fmtArea(areaOf(polyOf(s)) * sc.f * sc.f, sc.unit))}</td><td>${Math.max(0, inIt)}</td>
            <td><button type="button" data-a="go">${tr('Show')}</button><button type="button" data-a="rm" title="${tr('Stop it being a space; the outline stays')}">×</button></td></tr>`;
        }).join('')}</tbody></table>`;
    };
    const body = document.createElement('div');
    body.innerHTML = draw();
    body.onclick = e => {
      const b = e.target.closest('button'); if (!b) return;
      const id = b.closest('tr').dataset.id, m = doc.find(id);
      if (b.dataset.a === 'go') { const v = app.view(); if (v) { v.gotoPage(m.page); v.select([m.id]); } }
      else if (b.dataset.a === 'rm') { S.unmake(doc, m); body.innerHTML = draw(); }
    };
    const ok = await D().modal(tr('Spaces'), body, [{ label: tr('Cancel'), value: null }, { label: tr('Save names'), value: true, primary: true }], { wide: true });
    if (!ok) return;
    doc.pushUndo(tr('Rename spaces'));
    body.querySelectorAll('tbody tr').forEach(row => {
      const m = doc.find(row.dataset.id);
      if (!m || !S.is(m)) return;
      m.props = Object.assign({}, m.props, { space: row.querySelector('.n').value.trim() || m.props.space, spaceParent: row.querySelector('.p').value.trim() });
    });
    doc.changed('markups');
  };

  GP.spaces = S;
})();
