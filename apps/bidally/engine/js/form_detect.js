/* Turn a flat or scanned form into one you can fill in.
 *
 * A transmittal, a change order, a punch list, a shop-drawing cover sheet: somebody drew the boxes in
 * CAD or scanned a paper original, and nobody can type in it. This reads the page's own line work -
 * the same vector pipeline the room tool uses - finds the boxes, the ruled lines and the little
 * squares, works out what each one is called from the text printed next to it, and shows you the lot
 * for approval before a single field is made. Nothing is placed without being shown first, because a
 * form field in the wrong place is worse than no field at all. */
(function () {
  'use strict';
  const GP = window.GP, tr = GP.tr;
  const D = () => GP.dialogs;
  const F = {};

  const TOL = 1.6;                      // points: how far off straight a line may be
  const near = (a, b, t) => Math.abs(a - b) <= t;

  /** Horizontal and vertical runs on the page, each merged from the segments that line up. */
  function rules(doc, i) {
    const { segs } = GP.room.lineWork(doc, i);
    const H = [], V = [];
    for (const [x0, y0, x1, y1] of segs) {
      const dx = x1 - x0, dy = y1 - y0;
      if (Math.abs(dy) <= TOL && Math.abs(dx) > 6) H.push({ y: (y0 + y1) / 2, a: Math.min(x0, x1), b: Math.max(x0, x1) });
      else if (Math.abs(dx) <= TOL && Math.abs(dy) > 6) V.push({ x: (x0 + x1) / 2, a: Math.min(y0, y1), b: Math.max(y0, y1) });
    }
    return { H: merge(H, 'y', 2.5), V: merge(V, 'x', 2.5) };
  }
  /** Join collinear runs that touch or overlap, so a box edge drawn in five pieces is one line. */
  function merge(list, k, tol) {
    list.sort((p, q) => p[k] - q[k] || p.a - q.a);
    const out = [];
    for (const r of list) {
      const last = out[out.length - 1];
      if (last && near(last[k], r[k], tol) && r.a <= last.b + 3) { last.b = Math.max(last.b, r.b); last.a = Math.min(last.a, r.a); last[k] = (last[k] + r[k]) / 2; }
      else out.push(Object.assign({}, r));
    }
    return out;
  }

  /** Every word on the page with where it sits. */
  function words(doc, i) {
    const out = [];
    try {
      doc.stext(i).walk({
        onChar(c, origin, font, size, quad) {
          const b = GP.bboxOf([[quad[0], quad[1]], [quad[2], quad[3]], [quad[4], quad[5]], [quad[6], quad[7]]]);
          const x0 = b[0], y0 = b[1], x1 = b[2], y1 = b[3];
          const last = out[out.length - 1];
          if (c === ' ' || c === '\n' || c === '\t') { if (last) last.end = true; return; }
          if (last && !last.end && near(last.y0, y0, size * 0.5) && x0 - last.x1 < size * 0.6) {
            last.text += c; last.x1 = Math.max(last.x1, x1); last.y1 = Math.max(last.y1, y1);
          } else out.push({ text: c, x0, x1, y0, y1, size, end: false });
        },
      });
    } catch (e) { }
    return out.filter(w => w.text.trim());
  }
  /** Words joined into the label they make up, left to right on one line. */
  function labels(doc, i) {
    const ws = words(doc, i);
    const lines = [];
    for (const w of ws) {
      const l = lines.find(L => near(L.y0, w.y0, Math.max(2, w.size * 0.45)) && w.x0 - L.x1 < w.size * 1.6 && w.x0 >= L.x0);
      if (l) { l.text += ' ' + w.text; l.x1 = Math.max(l.x1, w.x1); l.y0 = Math.min(l.y0, w.y0); l.y1 = Math.max(l.y1, w.y1); }
      else lines.push({ text: w.text, x0: w.x0, x1: w.x1, y0: w.y0, y1: w.y1, size: w.size });
    }
    return lines;
  }

  /** What kind of field each shape looks like. [{kind, rect, name, why}] */
  F.find = function (doc, i, o = {}) {
    const { H, V } = rules(doc, i);
    const text = labels(doc, i);
    const found = [];
    const minW = o.minWidth || 36, maxH = o.maxHeight || 44, minH = 7;

    // ---- boxes: two horizontal lines with two verticals closing them
    for (let a = 0; a < H.length; a++) {
      for (let b = a + 1; b < H.length; b++) {
        const top = H[a], bot = H[b];
        const h = bot.y - top.y;
        if (h < minH || h > maxH) continue;
        const x0 = Math.max(top.a, bot.a), x1 = Math.min(top.b, bot.b);
        if (x1 - x0 < minW) continue;
        const left = V.find(v => near(v.x, x0, 3.5) && v.a <= top.y + 3 && v.b >= bot.y - 3);
        const right = V.find(v => near(v.x, x1, 3.5) && v.a <= top.y + 3 && v.b >= bot.y - 3);
        if (!left || !right) continue;
        found.push({ kind: 'f_text', rect: [x0, top.y, x1, bot.y], why: tr('a box') });
      }
    }
    // ---- little squares: a checkbox
    for (const v of V) {
      const h = v.b - v.a;
      if (h < 7 || h > 22) continue;
      const top = H.find(x => near(x.y, v.a, 3) && near(x.a, v.x, 4) && x.b - x.a >= h * 0.6 && x.b - x.a <= h * 1.8);
      if (!top) continue;
      const bot = H.find(x => near(x.y, v.b, 3) && near(x.a, v.x, 4));
      const right = V.find(x => near(x.x, top.b, 3.5) && near(x.a, v.a, 4));
      if (!bot || !right) continue;
      found.push({ kind: 'f_check', rect: [v.x, v.a, top.b, v.b], why: tr('a small square') });
    }
    // ---- ruled lines: a line to write on, with its label to the left
    for (const r of H) {
      if (r.b - r.a < minW) continue;
      if (found.some(f => f.kind === 'f_text' && near(f.rect[1], r.y, 4) || near(f.rect[3], r.y, 4))) continue;
      const above = H.find(x => x !== r && near(x.a, r.a, 10) && r.y - x.y > minH && r.y - x.y < maxH);
      if (above) continue;                                  // part of a box, handled already
      const lab = text.find(t => t.y1 > r.y - 16 && t.y0 < r.y + 4 && t.x1 <= r.a + 6 && r.a - t.x1 < 90);
      const over = text.find(t => t.y1 < r.y - 1 && t.y1 > r.y - 14 && t.x0 >= r.a - 6 && t.x1 <= r.b + 6);
      if (!lab && !over && !o.allLines) continue;           // a line with no label is probably a border
      const h = 13;
      found.push({ kind: 'f_text', rect: [r.a + 1, r.y - h, Math.min(r.b, r.a + 420), r.y - 1], why: tr('a ruled line') });
    }

    // ---- drop anything silly, and anything that already has a field over it
    const have = [];
    try { for (const w of doc.page(i).getWidgets()) { const r = w.getRect ? w.getRect() : null; if (r) have.push(r); } } catch (e) { }
    const out = [];
    for (const f of found) {
      const [x0, y0, x1, y1] = f.rect;
      if (x1 - x0 < (f.kind === 'f_check' ? 6 : minW) || y1 - y0 < 6) continue;
      if (have.some(r => overlap(r, f.rect) > 0.5)) continue;
      if (out.some(g => overlap(g.rect, f.rect) > 0.6)) continue;
      f.name = nameFor(f, text, i);
      out.push(f);
    }
    // the biggest boxes first makes the preview read in the order a person would fill it in
    out.sort((a, b) => (a.rect[1] - b.rect[1]) || (a.rect[0] - b.rect[0]));
    return dedupeNames(out);
  };
  function overlap(a, b) {
    const w = Math.min(a[2], b[2]) - Math.max(a[0], b[0]), h = Math.min(a[3], b[3]) - Math.max(a[1], b[1]);
    if (w <= 0 || h <= 0) return 0;
    const small = Math.min((a[2] - a[0]) * (a[3] - a[1]), (b[2] - b[0]) * (b[3] - b[1]));
    return small > 0 ? (w * h) / small : 0;
  }
  /** The printed words nearest the field: to its left first, then above it, then inside it. */
  function nameFor(f, text, page) {
    const [x0, y0, x1, y1] = f.rect, midY = (y0 + y1) / 2;
    const clean = s => String(s).replace(/[:：.…]+\s*$/, '').replace(/\s+/g, ' ').trim().slice(0, 48);
    const left = text.filter(t => t.x1 <= x0 + 4 && x0 - t.x1 < 120 && t.y1 > y0 - 3 && t.y0 < y1 + 3)
      .sort((a, b) => (x0 - a.x1) - (x0 - b.x1))[0];
    if (left && clean(left.text)) return clean(left.text);
    const over = text.filter(t => t.y1 <= y0 + 2 && y0 - t.y1 < 18 && t.x1 > x0 - 4 && t.x0 < x1 + 4)
      .sort((a, b) => (y0 - a.y1) - (y0 - b.y1))[0];
    if (over && clean(over.text)) return clean(over.text);
    const right = text.filter(t => t.x0 >= x1 - 2 && t.x0 - x1 < 60 && t.y1 > y0 - 3 && t.y0 < y1 + 3)
      .sort((a, b) => (a.x0 - x1) - (b.x0 - x1))[0];
    if (right && clean(right.text)) return clean(right.text);
    return tr('Field') + ' ' + (page + 1) + '-' + Math.round(y0);
  }
  function dedupeNames(list) {
    const seen = new Map();
    for (const f of list) {
      const base = f.name;
      const n = (seen.get(base) || 0) + 1;
      seen.set(base, n);
      if (n > 1) f.name = base + ' ' + n;
    }
    return list;
  }

  /** Make the fields. Returns how many were made. */
  F.create = async function (app, perPage) {
    const doc = app.doc(), v = app.view();
    let n = 0;
    for (const [i, list] of perPage) {
      for (const f of list) {
        try {
          await GP.forms.create(v, i, f.rect, f.kind, { name: f.name, multi: (f.rect[3] - f.rect[1]) > 28 });
          n++;
        } catch (e) { console.warn('field', e); }
      }
    }
    return n;
  };

  // ---------------------------------------------------------------- the command
  F.open = async function (app) {
    const doc = app.doc(), v = app.view();
    if (!doc) return;
    const o = await D().form(tr('Find the fields on this form'), [
      { type: 'html', html: `<p class="hint">${tr('Reads the boxes, ruled lines and tick boxes drawn on the page and works out what each one is called from the text beside it. Nothing is made until you have looked at the list.')}</p>` },
      { key: 'pages', label: tr('Pages (empty = this one)'), value: '' },
      { key: 'minWidth', label: tr('Ignore boxes narrower than this (points)'), type: 'number', min: 10, max: 300, value: 36 },
      { key: 'maxHeight', label: tr('Ignore boxes taller than this (points)'), type: 'number', min: 10, max: 200, value: 44 },
      { key: 'allLines', label: tr('Include ruled lines with no label next to them'), type: 'checkbox', value: false },
    ], { ok: tr('Find'), wide: true });
    if (!o) return;
    const pages = String(o.pages).trim() ? D().parseRange(o.pages, doc.pageCount) : [v ? v.currentPage() : 0];
    const perPage = await D().busy(tr('Reading the page...'), async () => {
      const m = new Map();
      for (const i of pages) {
        const list = F.find(doc, i, { minWidth: +o.minWidth, maxHeight: +o.maxHeight, allLines: !!o.allLines });
        if (list.length) m.set(i, list);
      }
      return m;
    });
    const total = [...perPage.values()].reduce((s, l) => s + l.length, 0);
    if (!total) return D().alert(tr('No boxes or ruled lines were found on those pages. If the form is a scan, run Tools > Recognise text first - the lines still have to be drawn lines, not part of a picture.'), tr('Find the fields'));

    const body = document.createElement('div');
    const draw = () => {
      body.innerHTML = `<p class="msg">${tr('{n} fields found on {p} pages. Untick anything that is not a field, and correct the names.').replace('{n}', total).replace('{p}', perPage.size)}</p>
        <div class="fd-list">${[...perPage].map(([i, list]) => `<div class="fd-p"><div class="fd-ph">${tr('Page {n}').replace('{n}', i + 1)}</div>
          ${list.map((f, k) => `<label class="fd-r"><input type="checkbox" ${f.off ? '' : 'checked'} data-i="${i}" data-k="${k}">
            <input type="text" class="fd-n" value="${GP.esc(f.name)}" data-i="${i}" data-k="${k}">
            <span class="fd-t">${f.kind === 'f_check' ? tr('tick box') : tr('text')}</span>
            <span class="fd-w">${Math.round(f.rect[2] - f.rect[0])} × ${Math.round(f.rect[3] - f.rect[1])} pt</span>
            <span class="fd-y">${GP.esc(f.why)}</span></label>`).join('')}</div>`).join('')}</div>`;
    };
    draw();
    body.onchange = e => {
      const t = e.target, i = +t.dataset.i, k = +t.dataset.k;
      if (!perPage.get(i) || !perPage.get(i)[k]) return;
      if (t.type === 'checkbox') perPage.get(i)[k].off = !t.checked;
      else perPage.get(i)[k].name = t.value;
    };
    const go = await D().modal(tr('Fields found'), body, [
      { label: tr('Cancel'), value: null },
      { label: tr('Make these fields'), value: true, primary: true },
    ], { wide: true });
    if (!go) return;
    const keep = new Map();
    for (const [i, list] of perPage) { const l = list.filter(f => !f.off); if (l.length) keep.set(i, l); }
    if (!keep.size) return;
    const n = await D().busy(tr('Making the fields...'), async () => F.create(app, keep));
    app.allViews().forEach(x => x.rerender && x.rerender());
    D().alert(tr('{n} fields made. Use Forms > Highlight form fields to see them, and Calculations and checks to add totals.').replace('{n}', n), tr('Find the fields'));
  };

  GP.formDetect = F;
})();
