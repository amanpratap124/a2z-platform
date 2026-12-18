/* Flatten and Unflatten.
 * Flattening draws the markups into the page itself. Guava keeps the markups with the page (and marks
 * the drawing it added), so Unflatten can take that drawing out again and give the markups back,
 * editable, as Bluebeam's Unflatten does for its own flattened markups. */
(function () {
  'use strict';
  const GP = window.GP, tr = GP.tr;
  const F = GP.flat = {};
  const TAG = '%GPFLAT';
  const streams = obj => { const c = obj.get('Contents'); if (!c || c.isNull()) return []; const r = c.resolve(); if (r.isArray()) { const o = []; for (let k = 0; k < r.length; k++) o.push(r.get(k)); return o; } return [c]; };
  const num = s => { try { return s.asIndirect(); } catch (e) { return 0; } };
  const text = s => { try { return s.readStream().asString(); } catch (e) { return ''; } };

  /** Flatten the document's markups into its pages (form fields too, if asked). keep: remember them for Unflatten. */
  F.flatten = function (doc, o = {}) {
    const keep = o.keep !== false, n = doc.allMarkups().length;
    const copy = doc.renderCopy(true);
    const before = [];
    for (let i = 0; i < copy.countPages(); i++) before.push(new Set(streams(copy.loadPage(i).getObject()).map(num)));
    copy.bake(true, !!o.forms);
    if (keep) {
      for (let i = 0; i < copy.countPages(); i++) {
        const list = doc.markups[i] || [];
        if (!list.length) continue;
        const pobj = copy.loadPage(i).getObject();
        // mark the drawing the flattening added, so it can be taken out again
        for (const s of streams(pobj)) if (!before[i].has(num(s))) { const t = text(s); if (!t.startsWith(TAG)) s.writeStream(TAG + '\n' + t); }
        const prev = (() => { try { const g = pobj.get('GPFlat'); return g && !g.isNull() ? JSON.parse(g.asString()) : null; } catch (e) { return null; } })();
        const data = { v: 1, xf: Array.from(copy.loadPage(i).getTransform()), markups: (prev ? prev.markups : []).concat(list.map(m => GP.annotations.clone(m))), date: new Date().toISOString() };
        pobj.put('GPFlat', copy.newString(JSON.stringify(data)));
      }
    }
    doc.replaceBytes(copy.saveToBuffer('').asUint8Array().slice(), tr('Flatten'));
    return n;
  };

  /** Pages with markups that can be given back. */
  F.flattenedPages = function (doc) {
    const out = [];
    for (let i = 0; i < doc.pageCount; i++) { try { const g = doc.page(i).getObject().get('GPFlat'); if (g && !g.isNull()) out.push(i); } catch (e) { } }
    return out;
  };

  /** Take the flattened drawing out of the pages and give the markups back. Returns how many came back. */
  F.unflatten = function (doc, pages) {
    const list = (pages || F.flattenedPages(doc)).filter(i => F.flattenedPages(doc).includes(i));
    if (!list.length) return 0;
    const restore = [];
    doc.docOp(tr('Unflatten'), () => {
      const md = doc.mdoc;
      for (const i of list) {
        const page = doc.page(i), pobj = page.getObject();
        let data = null;
        try { data = JSON.parse(pobj.get('GPFlat').asString()); } catch (e) { continue; }
        const keepS = streams(pobj).filter(s => !text(s).startsWith(TAG));
        const arr = md.newArray(); keepS.forEach(s => arr.push(s));
        pobj.put('Contents', arr);
        pobj.delete('GPFlat');
        restore.push({ i, data, xfNow: Array.from(page.getTransform()) });
      }
    });
    // the markups, where they were (the page may have been turned since)
    let back = 0;
    for (const { i, data, xfNow } of restore) {
      const inv = GP.engine.Matrix.invert(data.xf || xfNow);
      const T = q => { const x = q[0] * inv[0] + q[1] * inv[2] + inv[4], y = q[0] * inv[1] + q[1] * inv[3] + inv[5]; return [x * xfNow[0] + y * xfNow[2] + xfNow[4], x * xfNow[1] + y * xfNow[3] + xfNow[5]]; };
      const same = !data.xf || data.xf.every((v, k) => Math.abs(v - xfNow[k]) < 1e-6);
      for (const m0 of data.markups || []) {
        const m = GP.annotations.clone(m0);
        m.page = i;
        if (!same) GP.annotations.mapPoints(m, T);
        if (doc.find(m.id)) m.id = GP.uid();
        doc.markups[i].push(m);
        back++;
      }
    }
    list.forEach(i => doc.changed('markups', i));
    return back;
  };

  F.unflattenCommand = async function (app) {
    const doc = app.doc(); if (!doc) return;
    const pages = F.flattenedPages(doc);
    if (!pages.length) { GP.dialogs.alert(tr('Nothing here was flattened by Guava PDF, so there are no markups to give back. (Markups flattened by other programs are part of the drawing.)')); return 0; }
    const n = F.unflatten(doc);
    app.status(tr('{n} markups are editable again (pages {p})').replace('{n}', n).replace('{p}', pages.map(i => i + 1).join(', ')));
    return n;
  };
})();
