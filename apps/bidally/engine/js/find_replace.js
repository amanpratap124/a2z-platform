/* Find and replace (Edit > Replace text, Ctrl+H).
 * A panel that stays open, as in Word: Find next / Find previous / Replace / Replace all, with
 * Match case and Whole words. Matches are found in the page's text lines. To replace, the rest
 * text run the match is in is removed (the PDF engine text redaction) and written again with
 * the new words, in the run's own size, color and font family, starting exactly where the old
 * text started - so nothing is left as a gap or written over the next words, and the line
 * still reads (and searches) as one line afterwards. */
(function () {
  'use strict';
  const GP = window.GP, tr = GP.tr;
  const FR = GP.findReplace = {};
  const hex = c => '#' + (Array.isArray(c) ? c : [0, 0, 0]).slice(0, 3).map(v => Math.round(GP.clamp(v <= 1 ? v * 255 : v, 0, 255)).toString(16).padStart(2, '0')).join('');
  const quadBox = q => GP.bboxOf([[q[0], q[1]], [q[2], q[3]], [q[4], q[5]], [q[6], q[7]]]);
  FR.fontFamily = function (name) {
    name = String(name || '');
    if (/courier|mono|consol|typewriter/i.test(name)) return 'Courier';
    if (/times|serif(?!.*sans)|roman|georgia|garamond|minion|cambria/i.test(name) && !/sans/i.test(name)) return 'Times';
    if (/bold|black|heavy|semibold|demi/i.test(name)) return 'Helvetica-Bold';
    return 'Helvetica';
  };

  /** A page's text as runs: pieces of a line with no wide gap inside (a wide gap starts a new run). */
  FR.runs = function (doc, i) {
    const runs = [];
    let line = null;
    const flush = () => {
      if (!line || !line.chars.length) return;
      let run = null;
      for (const ch of line.chars) {
        if (run) {
          const prev = run.chars[run.chars.length - 1];
          const along = (ch.origin[0] - prev.origin[0]) * line.dir[0] + (ch.origin[1] - prev.origin[1]) * line.dir[1];
          const prevAdv = (prev.box[2] - prev.box[0]) * Math.abs(line.dir[0]) + (prev.box[3] - prev.box[1]) * Math.abs(line.dir[1]);
          if (along - prevAdv > Math.max(prev.size, ch.size) * 1.6 || along < -prev.size) { runs.push(run); run = null; }
        }
        if (!run) run = { page: i, dir: line.dir, chars: [] };
        run.chars.push(ch);
      }
      if (run) runs.push(run);
    };
    doc.stext(i).walk({
      beginLine(bbox, wmode, dir) { line = { dir: dir && (dir[0] || dir[1]) ? [dir[0], dir[1]] : [1, 0], chars: [] }; },
      onChar(c, origin, font, size, quad, color) {
        let fname = ''; try { fname = font.getName(); } catch (e) { }
        line.chars.push({ c, origin: [origin[0], origin[1]], size, box: quadBox(quad), font: fname, color });
      },
      endLine() { flush(); line = null; },
    });
    for (const r of runs) r.text = r.chars.map(c => c.c).join('');
    return runs;
  };
  const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  FR.regex = function (find, o = {}) {
    let src = esc(find).replace(/\s+/g, '\\s+');
    if (o.wholeWord) src = '(?<![\\p{L}\\p{N}_])' + src + '(?![\\p{L}\\p{N}_])';
    return new RegExp(src, 'gu' + (o.matchCase ? '' : 'i'));
  };
  /** All matches on the given pages: [{page, run, start, end, r}] in reading order. */
  FR.scan = function (doc, pages, find, o = {}) {
    const out = [];
    if (!find) return out;
    const re = FR.regex(find, o);
    for (const i of pages) {
      for (const run of FR.runs(doc, i)) {
        re.lastIndex = 0;
        let m;
        while ((m = re.exec(run.text))) {
          if (!m[0].length) { re.lastIndex++; continue; }
          const cs = run.chars.slice(m.index, m.index + m[0].length);
          out.push({ page: i, run, start: m.index, end: m.index + m[0].length, text: m[0], r: GP.bboxOf(cs.flatMap(c => [[c.box[0], c.box[1]], [c.box[2], c.box[3]]])) });
        }
      }
    }
    return out;
  };
  /** Write runs again with new text: [{run, text}] on page i (call inside doc.docOp). The old
   *  glyphs are removed with a thin band through the middle of each character, so the lines
   *  above and below are never touched; the new text starts where the old run started, in its
   *  size, color, font family and direction. */
  FR.rewrite = function (doc, i, list) {
    const page = doc.page(i);
    let ops = '';
    for (const { run, text: t } of list) {
      const first = run.chars[Math.max(0, run.chars.findIndex(c => c.c.trim()))];
      const text = String(t).replace(/\s+$/, '').replace(/^\s+/, '');
      for (const c of run.chars) {
        const b = c.box, vert = Math.abs(run.dir[1]) > Math.abs(run.dir[0]);
        const iw = (b[2] - b[0]) * (vert ? 0.3 : 0.15), ih = (b[3] - b[1]) * (vert ? 0.15 : 0.3);
        page.createAnnotation('Redact').setRect([b[0] + iw, b[1] + ih, b[2] - iw, b[3] - ih]);
      }
      const angle = -Math.atan2(run.dir[1], run.dir[0]) * 180 / Math.PI;
      if (text) ops += GP.textEdit.ops(doc, i, first.origin[0], first.origin[1], text, first.size, FR.fontFamily(first.font), hex(first.color), Math.round(angle * 100) / 100) + '\n';
    }
    page.applyRedactions(false, 0, 0, 0);
    if (ops) doc.addContent(i, ops, { tag: 'GPTX' });
  };
  /** The run of text under a point (page space), or null. */
  FR.runAt = function (runs, p, pad = 1) {
    return runs.find(r => r.chars.some(c => GP.rectContains(c.box, p, pad))) || runs.find(r => GP.rectContains(FR.box(r), p, pad)) || null;
  };
  FR.box = run => run._box || (run._box = GP.bboxOf(run.chars.flatMap(c => [[c.box[0], c.box[1]], [c.box[2], c.box[3]]])));
  FR.style = function (run) {
    const first = run.chars[Math.max(0, run.chars.findIndex(c => c.c.trim()))];
    return { size: first.size, font: FR.fontFamily(first.font), color: hex(first.color), vertical: Math.abs(run.dir[1]) > Math.abs(run.dir[0]) };
  };
  /** Replace matches (from scan): each run they're in is written again once. */
  FR.replace = function (doc, matches, rep, label) {
    if (!matches.length) return 0;
    let n = 0;
    doc.docOp(label || tr('Replace text'), () => {
      const byPage = new Map();
      for (const m of matches) { if (!byPage.has(m.page)) byPage.set(m.page, new Map()); const runs = byPage.get(m.page); if (!runs.has(m.run)) runs.set(m.run, []); runs.get(m.run).push(m); }
      for (const [i, runs] of byPage) {
        const list = [];
        for (const [run, ms] of runs) {
          ms.sort((a, b) => a.start - b.start);
          let text = '', k = 0;
          for (const m of ms) { if (m.start < k) continue; text += run.text.slice(k, m.start) + rep; k = m.end; n++; }
          list.push({ run, text: text + run.text.slice(k) });
        }
        FR.rewrite(doc, i, list);
      }
    });
    return n;
  };

  // ---------------------------------------------------------------- the panel
  FR.open = function (app, mode = 'replace') {
    const doc = app.doc();
    if (!doc) return;
    let el = app.root.querySelector('.fr-panel');
    if (!el) {
      el = document.createElement('div');
      el.className = 'fr-panel';
      el.innerHTML = `<div class="fr-head"><b class="fr-title"></b><button class="x" title="${tr('Close')} (Esc)">×</button></div>
        <label>${tr('Find')}<input data-k="find" type="text" placeholder="${tr('Words to find')}"></label>
        <label class="fr-rep">${tr('Replace with')}<input data-k="rep" type="text"></label>
        <div class="fr-opts"><label class="ck"><input data-k="case" type="checkbox"> ${tr('Match case')}</label><label class="ck"><input data-k="word" type="checkbox"> ${tr('Whole words')}</label>
        <select data-k="scope"><option value="all">${tr('All pages')}</option><option value="page">${tr('This page')}</option></select></div>
        <div class="fr-btns"><button data-a="prev" title="Shift+Enter">${tr('Previous')}</button><button data-a="next" class="primary" title="Enter">${tr('Find next')}</button><button data-a="one" class="fr-rep">${tr('Replace')}</button><button data-a="all" class="fr-rep">${tr('Replace all')}</button></div>
        <button class="fr-more link" data-a="mode"></button>
        <div class="fr-status"></div>`;
      app.root.appendChild(el);
      const q = k => el.querySelector(`[data-k="${k}"]`);
      el.addEventListener('keydown', e => {
        e.stopPropagation();
        if (e.key === 'Escape') FR.close(app);
        if (e.key === 'Enter') { e.preventDefault(); e.target === q('rep') && !e.shiftKey ? FR.step(app, 'one') : FR.step(app, e.shiftKey ? 'prev' : 'next'); }
      });
      el.querySelector('.x').onclick = () => FR.close(app);
      el.querySelectorAll('[data-a]').forEach(b => { b.onclick = () => b.dataset.a === 'mode' ? FR.mode(app, el.classList.contains('fr-find') ? 'replace' : 'find') : FR.step(app, b.dataset.a); });
      ['find', 'case', 'word', 'scope'].forEach(k => q(k).addEventListener(k === 'find' ? 'input' : 'change', () => { FR.state = null; FR.highlight(app); }));
      // drag the panel by its title
      el.querySelector('.fr-head').addEventListener('pointerdown', e => {
        if (e.target.closest('button')) return;
        const r = el.getBoundingClientRect(), dx = e.clientX - r.left, dy = e.clientY - r.top;
        const mv = ev => { el.style.left = Math.max(0, ev.clientX - dx) + 'px'; el.style.top = Math.max(0, ev.clientY - dy) + 'px'; el.style.right = 'auto'; };
        const up = () => { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); };
        window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up);
      });
    }
    el.hidden = false;
    FR.mode(app, mode);
    const f = el.querySelector('[data-k="find"]');
    const sel = app.view() && app.view().tools.copySelectedText && app.view().tools.copySelectedText();
    if (sel && sel.trim() && sel.length < 80) f.value = sel.trim();
    else if (!f.value && app.searchBox.value) f.value = app.searchBox.value;
    f.focus(); f.select();
    FR.state = null;
    FR.highlight(app);
  };
  /** Find only, or find and replace (the panel shows the Replace row and buttons). */
  FR.mode = function (app, mode) {
    const el = app.root.querySelector('.fr-panel');
    const find = mode === 'find';
    el.classList.toggle('fr-find', find);
    el.querySelector('.fr-title').textContent = find ? tr('Find') : tr('Find and replace');
    el.querySelector('.fr-more').textContent = find ? tr('Replace...') + ' (Ctrl+H)' : tr('Hide replace');
  };
  FR.close = function (app) {
    const el = app.root.querySelector('.fr-panel');
    if (el) el.hidden = true;
    FR.state = null;
    app.clearSearch();
    app.view() && app.view().el.focus();
  };
  FR.values = function (app) {
    const el = app.root.querySelector('.fr-panel'), q = k => el.querySelector(`[data-k="${k}"]`);
    return { find: q('find').value, rep: q('rep').value, o: { matchCase: q('case').checked, wholeWord: q('word').checked }, scope: q('scope').value };
  };
  FR.status = function (app, msg) { const el = app.root.querySelector('.fr-panel .fr-status'); if (el) el.textContent = msg; };
  /** Find the matches again and show them highlighted (the current one in orange). */
  FR.highlight = function (app, keepFrom) {
    const v = app.view(), doc = app.doc(), val = FR.values(app);
    if (!doc || !val.find) { app.clearSearch(); FR.status(app, ''); FR.state = null; return; }
    const pages = val.scope === 'page' ? [v.currentPage()] : [...Array(doc.pageCount).keys()];
    let hits;
    try { hits = FR.scan(doc, pages, val.find, val.o); } catch (e) { hits = []; }
    FR.state = { doc, key: JSON.stringify([val.find, val.o, val.scope]), hits, k: -1 };
    if (keepFrom) {               // continue from where the last replace was
      const k = hits.findIndex(h => h.page > keepFrom.page || (h.page === keepFrom.page && (h.r[1] > keepFrom.r[3] - 1 || (Math.abs(h.r[1] - keepFrom.r[1]) < 2 && h.r[0] >= keepFrom.r[0] - 0.5))));
      FR.state.k = k < 0 ? (hits.length ? 0 : -1) : k;
    }
    app.searchHits = { doc, hits: hits.map((h, j) => ({ page: h.page, r: h.r, current: j === FR.state.k })), k: FR.state.k };
    app.redrawAll();
    FR.status(app, hits.length ? (FR.state.k >= 0 ? `${FR.state.k + 1} ${tr('of')} ${hits.length}` : tr('{n} matches').replace('{n}', hits.length)) : tr('No matches'));
    return FR.state;
  };
  FR.show = function (app) {
    const s = FR.state, h = s.hits[s.k];
    app.searchHits = { doc: s.doc, hits: s.hits.map((x, j) => ({ page: x.page, r: x.r, current: j === s.k })), k: s.k };
    app.view().showRect(h.page, h.r, false);
    app.redrawAll();
    FR.status(app, `${s.k + 1} ${tr('of')} ${s.hits.length}`);
  };
  FR.step = function (app, what) {
    const val = FR.values(app), doc = app.doc();
    if (!doc || !val.find) return;
    let s = FR.state;
    if (!s || s.doc !== doc || s.key !== JSON.stringify([val.find, val.o, val.scope])) s = FR.highlight(app);
    if (!s.hits.length) return;
    if (what === 'all') {
      const n = FR.replace(doc, s.hits, val.rep, tr('Replace all'));
      FR.state = null; app.clearSearch();
      FR.status(app, tr('Replaced {n}').replace('{n}', n));
      GP.dialogs.toast(tr('Replaced {n}').replace('{n}', n));
      return n;
    }
    if (what === 'one') {
      if (s.k < 0) { s.k = 0; FR.show(app); return; }          // first show the match, then replace it
      const h = s.hits[s.k];
      FR.replace(doc, [h], val.rep);
      const st = FR.highlight(app, h);
      if (st.k >= 0) FR.show(app); else FR.status(app, tr('Replaced. No more matches.'));
      return 1;
    }
    s.k = what === 'prev' ? (s.k <= 0 ? s.hits.length - 1 : s.k - 1) : (s.k + 1) % s.hits.length;
    FR.show(app);
  };
})();
