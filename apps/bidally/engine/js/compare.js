/* Compare documents.
 *  - Overlay: the two versions laid over each other (old in red, new in blue, unchanged in
 *    gray), for drawings.
 *  - Text: word by word; what changed is clouded on a copy of the new version, with a list. */
(function () {
  'use strict';
  const GP = window.GP, tr = GP.tr;
  const CMP = GP.compare = {};

  async function pickDoc(app, label, exclude) {
    const open = app.docs.filter(d => d.doc !== exclude);
    const r = await GP.dialogs.form(label, [{ key: 'src', label: tr('Document'), type: 'select', options: open.map((d, k) => [String(app.docs.indexOf(d)), d.doc.name]).concat([['file', tr('A file...')]]), value: open.length ? String(app.docs.indexOf(open[0])) : 'file' }]);
    if (!r) return null;
    if (r.src === 'file') {
      const fl = await GP.pickFiles('.pdf,application/pdf');
      if (!fl.length) return null;
      return GP.GPDocument.create(await GP.readFile(fl[0]), fl[0].name);
    }
    return app.docs[+r.src].doc;
  }

  CMP.run = async function (app) {
    const r = await GP.dialogs.form(tr('Compare documents'), [
      { key: 'mode', label: tr('Compare'), type: 'select', options: [['overlay', tr('Laid over each other (drawings)')], ['text', tr('Word by word (text that reflows)')]], value: 'overlay' },
      { key: 'pages', label: tr('Pages'), value: '', placeholder: tr('all of them, or 1-20') },
      { type: 'html', html: `<p class="hint">${tr('Next you pick the old version, then the new one. On a very large set, doing it in parts - 1-20, then 21-40 - is kinder to a laptop.')}</p>` },
    ]);
    if (!r) return;
    const oldDoc = await pickDoc(app, tr('Old version'), null);
    if (!oldDoc) return;
    const newDoc = await pickDoc(app, tr('New version'), oldDoc);
    if (!newDoc) return;
    if (r.mode === 'overlay') return overlay(app, oldDoc, newDoc, r.pages);
    return text(app, oldDoc, newDoc);
  };

  /** "1-20", "5", "" (all of them) -> the pages to look at, counting from 0. */
  function rangeOf(text, n) {
    const t = String(text || '').trim();
    if (!t) return { from: 0, to: n - 1 };
    const m = t.match(/^(\d+)\s*(?:[-\u2013]\s*(\d+))?$/);
    if (!m) return { from: 0, to: n - 1 };
    const from = GP.clamp(+m[1] - 1, 0, n - 1);
    const to = m[2] ? GP.clamp(+m[2] - 1, from, n - 1) : from;
    return { from, to };
  }
  CMP.rangeOf = rangeOf;

  /* How big a page is drawn for the comparison.
   *
   * Two grey pictures of every page are drawn and compared pixel by pixel, and the PDF engine draws
   * them in its own memory, which is a fixed amount - nothing like the memory the rest of the
   * computer has. A full set of large sheets at three times their size runs that memory out, and
   * the engine can only say "malloc of N bytes failed". So the size is held to a budget, and no
   * single side is allowed to run away on a long thin sheet. At this size a line moving by a
   * sixteenth of an inch on an ARCH-D sheet still shows up plainly. */
  const BUDGET = 4.2e6;              // pixels in one picture of a page
  const MAX_SIDE = 2600;             // and no more than this along either edge
  function sizeFor(W, H) {
    let s = Math.min(2.5, Math.sqrt(BUDGET / Math.max(1, W * H)));
    s = Math.min(s, MAX_SIDE / Math.max(W, H));
    const w = Math.max(1, Math.ceil(W * s)), h = Math.max(1, Math.ceil(H * s));
    return { w, h, s };
  }
  const free = o => { try { o && o.destroy && o.destroy(); } catch (e) { } };
  /* Hand the engine back its own caches.
   *
   * Besides what this code asks for by name, the engine keeps caches of its own - decoded images,
   * fonts, shadings - in the same fixed pool of memory. Over a long set those fill up, and the next
   * page asks for memory that cannot be found. Emptying them between pages costs a little work on
   * the page after (anything still needed is simply read again) and keeps the memory flat, which is
   * the difference between a hundred sheets going through and stopping half way with
   * "realloc of N bytes failed". */
  const letGo = () => { try { const M = GP.engine; if (M && M.emptyStore) M.emptyStore(); else if (M && M.shrinkStore) M.shrinkStore(100); } catch (e) { } };

  /** The overlay comparison on two named documents. Exposed so it can be driven directly - by a
   *  batch job, or by the tests that keep an eye on how much memory a long set of sheets takes. */
  CMP.overlay = (app, a, b, pages) => overlay(app, a, b, pages);

  async function overlay(app, a, b, pages) {
    await GP.dialogs.busy(tr('Comparing...'), async (set) => {
      const M = GP.engine, n = Math.max(a.pageCount, b.pageCount);
      const { from, to } = rangeOf(pages, n), count = to - from + 1;
      const out = new M.PDFDocument();
      const ca = a.renderCopy(false), cb = b.renderCopy(false);
      // one canvas, reused: a fresh one per page leaves the old ones to be collected whenever the
      // browser feels like it, which on a long set is far too late
      const cv = document.createElement('canvas');
      const g2 = cv.getContext('2d', { willReadFrequently: true });
      let changed = 0;
      try {
        for (let i = from; i <= to; i++) {
          set(tr('Comparing page {n} of {m}...').replace('{n}', i + 1).replace('{m}', n));
          await new Promise(res => setTimeout(res, 0));
          let pa = null, pb = null, pxa = null, pxb = null, img = null, buf = null;
          try {
            pa = i < a.pageCount ? ca.loadPage(i) : null;
            pb = i < b.pageCount ? cb.loadPage(i) : null;
            const bd = (pb || pa).getBounds(), W = bd[2] - bd[0], H = bd[3] - bd[1];
            const { w, h } = sizeFor(W, H);
            const draw = page => {
              const pix = new M.Pixmap(M.ColorSpace.DeviceGray, [0, 0, w, h], false);
              pix.clear(255);
              if (page) {
                const bb = page.getBounds();
                const dev = new M.DrawDevice(M.Matrix.identity, pix);
                try { page.run(dev, M.Matrix.concat(M.Matrix.translate(-bb[0], -bb[1]), M.Matrix.scale(w / (bb[2] - bb[0]), h / (bb[3] - bb[1])))); }
                finally { dev.close(); free(dev); }
              }
              return pix;
            };
            // the pixels are a view into the engine's own memory, so copy them out before the next
            // drawing reuses it - and let the picture itself go as soon as the copy is taken
            pxa = draw(pa); const ga = pxa.getPixels().slice(); free(pxa); pxa = null;
            pxb = draw(pb); const gb = pxb.getPixels().slice(); free(pxb); pxb = null;
            if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
            const id = g2.createImageData(w, h), o = id.data;
            let diff = 0;
            for (let k = 0, j = 0; k < w * h; k++, j += 4) {
              const va = ga[k], vb = gb[k];
              o[j + 3] = 255;
              if (Math.abs(va - vb) < 40) { const g = 255 - (255 - Math.min(va, vb)) * 0.45; o[j] = o[j + 1] = o[j + 2] = g; }
              else if (va < vb) { o[j] = 230; o[j + 1] = va; o[j + 2] = va; diff++; }        // only in the old one: red
              else { o[j] = vb; o[j + 1] = vb * 0.6 + 60; o[j + 2] = 235; diff++; }          // only in the new one: blue
            }
            if (diff > w * h * 0.00002) changed++;
            g2.putImageData(id, 0, 0);
            const png = new Uint8Array(await (await new Promise(res => cv.toBlob(res, 'image/png'))).arrayBuffer());
            img = new M.Image(png);
            const res = out.addObject({ XObject: { Im0: out.addImage(img) } });
            out.insertPage(-1, out.addPage([0, 0, W, H], 0, res, `q ${W} 0 0 ${H} 0 0 cm /Im0 Do Q`));
          } catch (err) {
            // the engine's memory is a fixed amount, and it says so in its own words: turn that
            // into something a person can act on, naming the page it gave up on
            const m = String(err && err.message || err);
            if (/malloc|out of memory|allocat/i.test(m)) {
              throw new Error(tr('Guava PDF ran out of room comparing page {n}. Try it in parts: put {range} in Pages, then carry on from there.').replace('{n}', i + 1).replace('{range}', (from + 1) + '-' + Math.max(from + 1, i)));
            }
            throw err;
          } finally {
            free(pxa); free(pxb); free(img); free(buf); free(pa); free(pb);
            letGo();
          }
        }
        let bytes;
        const sb = out.saveToBuffer('compress');
        try { bytes = sb.asUint8Array().slice(); } finally { free(sb); }
        await app.openBytes(bytes, `${tr('Compare')} - ${GP.basename(a.name)} vs ${GP.basename(b.name)}.pdf`);
        GP.dialogs.toast(tr('{n} of {m} pages differ. Red: only in the old version; blue: only in the new one.').replace('{n}', changed).replace('{m}', count), 7000);
      } finally {
        // whatever happened, hand the engine its memory back - otherwise the next comparison in the
        // same sitting starts with less room than this one had
        cv.width = cv.height = 0;
        free(out); free(ca); free(cb);
        letGo();
      }
    });
  }

  function words(doc, i) {
    const out = [];
    let js;
    try { js = JSON.parse(doc.stext(i).asJSON()); } catch (e) { return out; }
    for (const b of js.blocks || []) for (const l of b.lines || []) {
      const t = String(l.text), parts = t.split(/(\s+)/);
      const per = l.bbox.w / Math.max(1, t.length);
      let x = l.bbox.x;
      for (const p of parts) {
        if (p.trim()) out.push({ w: p, r: [x, l.bbox.y, x + p.length * per, l.bbox.y + l.bbox.h] });
        x += p.length * per;
      }
    }
    return out;
  }
  /** Longest-common-subsequence diff of two word lists. */
  function diff(A, B) {
    const n = A.length, m = B.length;
    // The table below is one number per pair of words, so the memory it needs is the product of the
    // two word counts. At the old ceiling a dense pair of pages wanted a hundred megabytes in one
    // go, page after page; six million pairs is twenty-four, still far more words than any real
    // page carries, and a page beyond that is reported rather than attempted.
    if (n * m > 6e6) return null;
    const dp = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i][j] = A[i].w === B[j].w ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    const ops = [];
    let i = 0, j = 0;
    while (i < n && j < m) {
      if (A[i].w === B[j].w) { i++; j++; }
      else if (dp[i + 1][j] >= dp[i][j + 1]) ops.push({ t: 'del', a: A[i++] });
      else ops.push({ t: 'ins', b: B[j++] });
    }
    while (i < n) ops.push({ t: 'del', a: A[i++] });
    while (j < m) ops.push({ t: 'ins', b: B[j++] });
    return ops;
  }
  async function text(app, a, b) {
    const report = [];
    const bytes = b.toBytes();
    const nd = await app.openBytes(bytes, `${tr('Compare')} - ${GP.basename(b.name)}.pdf`);
    if (!nd) return;
    await GP.dialogs.busy(tr('Comparing...'), async (set) => {
      const n = Math.max(a.pageCount, nd.pageCount);
      for (let i = 0; i < Math.min(n, nd.pageCount); i++) {
        set(tr('Comparing page {n} of {m}...').replace('{n}', i + 1).replace('{m}', Math.min(n, nd.pageCount)));
        // a breath between pages: the progress gets on screen, and the browser has somewhere to
        // collect what the last page finished with
        await new Promise(res => setTimeout(res, 0));
        const wa = i < a.pageCount ? words(a, i) : [], wb = words(nd, i);
        const ops = diff(wa, wb);
        if (!ops) { report.push(`${tr('Page')} ${i + 1}: ${tr('too much text to compare')}`); continue; }
        // cloud runs of inserted words on the new version (grouped by line)
        const ins = ops.filter(o => o.t === 'ins').map(o => o.b.r);
        const groups = [];
        for (const r of ins) { const g = groups.find(g2 => Math.abs(g2[1] - r[1]) < 3 && r[0] - g2[2] < 20); if (g) { g[2] = Math.max(g[2], r[2]); g[3] = Math.max(g[3], r[3]); } else groups.push(r.slice()); }
        for (const g of groups) {
          const m = GP.annotations.create('cloud', i, { rect: [g[0] - 4, g[1] - 3, g[2] + 4, g[3] + 3] });
          m.text = tr('Changed'); m.author = tr('Compare');
          nd.markups[i].push(m);
        }
        const dels = ops.filter(o => o.t === 'del').map(o => o.a.w).join(' ');
        const adds = ops.filter(o => o.t === 'ins').map(o => o.b.w).join(' ');
        if (dels || adds) report.push(`${tr('Page')} ${i + 1}: ` + (dels ? `− ${dels.slice(0, 200)} ` : '') + (adds ? `+ ${adds.slice(0, 200)}` : ''));
        letGo();                   // the text of two pages, with every character placed, is a lot to hold
      }
      nd.changed('markups');
    });
    await GP.dialogs.html(tr('Compare documents'), `<p>${tr('Changes are clouded on the new version.')}</p><div class="mk-table" style="max-height:50vh"><pre class="report">${GP.esc(report.join('\n') || tr('No differences in the text.'))}</pre></div>`, { wide: true });
  }
})();
