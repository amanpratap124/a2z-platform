/* Spelling, on this computer, with the trade's own words in it.
 *
 * Two halves. While you type in a markup, a text box or a form field, the spelling underline is the
 * one Windows and macOS already draw, and a right-click offers their suggestions - that costs nothing
 * and needs no dictionary of ours. The second half is the review pass: check every comment and every
 * piece of text in the drawing at once, which no built-in checker will do. That uses the English
 * word list shipped in vendor/dict (SCOWL/Hunspell, redistributable, notice in en-LICENSE.txt), plus
 * a list of millwork and construction words so "casework", "toekick" and "AWI" are not flagged, plus
 * anything you add yourself. Sheet numbers, dimensions, part codes and anything in capitals are left
 * alone, because a checker that cries wolf gets turned off. */
(function () {
  'use strict';
  const GP = window.GP, tr = GP.tr;
  const D = () => GP.dialogs;
  const S = {};

  // Words the trade uses that a general dictionary does not have. Written here rather than
  // downloaded, so the list can be argued with.
  S.TRADE = `casework toekick toekicks kickplate scribe scribes scribed backsplash backsplashes
    millwork casegood casegoods laminate laminates melamine thermofoil veneer veneers crossbanding
    substrate substrates plywood MDF HDF particleboard blockboard edgebanding edgebanded
    dado rabbet rabbets mortise tenon biscuit dowel dowels euroscrew confirmat
    reveal reveals shadowline nosing bullnose ogee cove chamfer chamfered mitre miter mitred mitered
    stile stiles rail rails muntin mullion apron plinth valance pelmet
    countertop countertops worktop worktops splashback undermount overmount farmhouse
    quartz corian wilsonart formica nevamar pionite arborite richelieu blum hafele grass salice
    hettich knape vogt rev shelf lazy susan tandembox legrabox blumotion servo aventos
    hinge hinges euro overlay inset frameless faceframe
    drawerbox drawerboxes undermount slide slides runner runners softclose
    adjustable shelf shelves shelving standard standards pilaster pilasters
    casing jamb jambs mull transom sidelight threshold
    AWI AWMAC WI QCP ANSI BHMA NEMA ASTM NFPA ADA
    submittal submittals RFI RFIs ASI RFP addendum addenda
    elevation elevations plan section detail isometric axonometric
    takeoff takeoffs quantities LF SF SY EA CY
    shopdrawing shopdrawings asbuilt asbuilts redline redlines backcheck
    GC subcontractor subcontractors prefinished unfinished prefab prefabricated
    ADA millworker fabricator installer
    CNC nested nesting toolpath kerf spoilboard vacuum pod
    PVC ABS acrylic solidsurface stainless powdercoat anodized
    fireretardant classA classB NAUF NAF CARB TSCA Greenguard FSC
    HPL LPL TFL`.split(/\s+/).filter(Boolean);

  let WORDS = null, loading = null;
  const own = () => new Set((GP.settings.get('spell_words', []) || []).map(w => String(w).toLowerCase()));

  /** Load the word list once. */
  S.load = function () {
    if (WORDS) return Promise.resolve(WORDS);
    if (loading) return loading;
    loading = fetch('vendor/dict/en.dic')
      .then(r => { if (!r.ok) throw new Error('dictionary not found'); return r.text(); })
      .then(text => {
        const set = new Set();
        // a Hunspell .dic line is "word/FLAGS"; the flags describe affixes, which are handled by
        // stemming below rather than by expanding every form here
        for (const line of text.split('\n')) {
          const w = line.split('/')[0].trim();
          if (!w || /^\d+$/.test(w)) continue;
          set.add(w.toLowerCase());
        }
        for (const w of S.TRADE) set.add(w.toLowerCase());
        WORDS = set;
        return set;
      })
      .catch(e => { WORDS = new Set(S.TRADE.map(w => w.toLowerCase())); WORDS.tiny = true; return WORDS; });
    return loading;
  };
  S.size = () => (WORDS ? WORDS.size : 0);
  S.ready = () => !!WORDS;

  // ---------------------------------------------------------------- is it a word?
  const SKIP = [
    /\d/,                                   // anything with a digit: sheet numbers, sizes, codes
    /^[A-Z0-9&().,'/-]+$/,                  // all capitals: abbreviations and part codes
    /[_@/\\#]/,                             // paths, emails, codes
    /^[^A-Za-z]*$/,                         // punctuation and symbols
    /^(\w)\1+$/i,                           // aaaa
  ];
  /** Words that are not worth checking on a drawing. */
  S.ignorable = w => w.length < 3 || SKIP.some(re => re.test(w));

  /** Every form of the word worth looking up, so plurals and tenses are not reported as errors. */
  function forms(w) {
    const l = w.toLowerCase().replace(/^['"(\[]+|['")\].,;:!?]+$/g, '');
    const out = [l];
    const add = x => { if (x && x.length > 1) out.push(x); };
    if (/'s$/.test(l)) add(l.slice(0, -2));
    if (/s'$/.test(l)) add(l.slice(0, -2));
    if (/ies$/.test(l)) add(l.slice(0, -3) + 'y');
    if (/(ses|xes|zes|ches|shes)$/.test(l)) add(l.slice(0, -2));
    if (/s$/.test(l)) add(l.slice(0, -1));
    if (/ed$/.test(l)) { add(l.slice(0, -1)); add(l.slice(0, -2)); add(l.slice(0, -2) + 'e'); }
    if (/ing$/.test(l)) { add(l.slice(0, -3)); add(l.slice(0, -3) + 'e'); }
    if (/(er|est)$/.test(l)) { add(l.replace(/(er|est)$/, '')); add(l.replace(/(er|est)$/, 'e')); }
    if (/ly$/.test(l)) { add(l.slice(0, -2)); add(l.slice(0, -2) + 'e'); }
    if (/(ied|ies)$/.test(l)) add(l.slice(0, -3) + 'y');
    if (/([bcdfghjklmnpqrstvwxz])\1(ed|ing|er|est)$/.test(l)) add(l.replace(/([bcdfghjklmnpqrstvwxz])\1(ed|ing|er|est)$/, '$1'));
    if (/-/.test(l)) l.split('-').forEach(add);        // hyphenated: each half must be a word
    return out;
  }
  /** Is this word spelled correctly, as far as we can tell? */
  S.ok = function (w) {
    if (!WORDS) return true;
    if (S.ignorable(w)) return true;
    const mine = own();
    const f = forms(w);
    if (/-/.test(w)) {
      const parts = w.toLowerCase().split('-').filter(p => p.length > 2);
      if (parts.length > 1 && parts.every(p => WORDS.has(p) || mine.has(p))) return true;
    }
    return f.some(x => WORDS.has(x) || mine.has(x));
  };
  /** Words close to this one, by one edit. Enough to fix a typo, not a thesaurus. */
  S.suggest = function (w, max = 6) {
    if (!WORDS) return [];
    const l = w.toLowerCase().replace(/[^a-z'-]/g, '');
    if (!l) return [];
    const out = new Set();
    const AZ = 'abcdefghijklmnopqrstuvwxyz';
    const push = x => { if ((WORDS.has(x) || own().has(x)) && x !== l) out.add(x); };
    for (let i = 0; i < l.length; i++) push(l.slice(0, i) + l.slice(i + 1));                   // delete
    for (let i = 0; i < l.length - 1; i++) push(l.slice(0, i) + l[i + 1] + l[i] + l.slice(i + 2)); // swap
    for (let i = 0; i < l.length; i++) for (const c of AZ) push(l.slice(0, i) + c + l.slice(i + 1)); // replace
    for (let i = 0; i <= l.length; i++) for (const c of AZ) push(l.slice(0, i) + c + l.slice(i));    // insert
    const cap = /^[A-Z]/.test(w);
    return [...out].slice(0, max).map(x => cap ? x[0].toUpperCase() + x.slice(1) : x);
  };
  S.add = function (w) {
    const list = GP.settings.get('spell_words', []) || [];
    const l = String(w).toLowerCase();
    if (!list.includes(l)) { list.push(l); GP.settings.set('spell_words', list); }
  };

  // ---------------------------------------------------------------- the review pass
  /** Check markups, page text, or both. [{where, page, id, word, context, suggest}] */
  S.check = async function (doc, o = {}) {
    await S.load();
    const out = [];
    const seen = new Set();
    const scan = (text, where, page, id) => {
      for (const m of String(text || '').matchAll(/[A-Za-z][A-Za-z'’-]{2,}/g)) {
        const w = m[0].replace(/[’]/g, "'");
        if (S.ok(w)) continue;
        const key = where + '|' + page + '|' + id + '|' + w;
        if (seen.has(key)) continue;
        seen.add(key);
        const at = m.index;
        out.push({
          where, page, id, word: w,
          context: String(text).slice(Math.max(0, at - 26), at + w.length + 26).replace(/\s+/g, ' ').trim(),
          suggest: S.suggest(w),
        });
      }
    };
    if (o.markups !== false) {
      for (const m of doc.allMarkups()) {
        scan(m.text, 'markup', m.page, m.id);
        for (const r of m.replies || []) scan(r.text, 'reply', m.page, m.id);
      }
    }
    if (o.text) for (let i = 0; i < doc.pageCount; i++) scan(doc.pageText(i), 'page', i, '');
    return out;
  };

  // ---------------------------------------------------------------- the commands
  S.open = async function (app) {
    const doc = app.doc();
    if (!doc) return;
    const o = await D().form(tr('Check spelling'), [
      { key: 'markups', label: tr('Check the comments and markups'), type: 'checkbox', value: true },
      { key: 'text', label: tr('Check the text on the sheets as well'), type: 'checkbox', value: false, hint: tr('Drawings are full of codes and abbreviations, so expect more to look at') },
      { type: 'html', html: `<p class="hint">${tr('Runs on this computer against an English word list with the millwork trade\'s own words added. Sheet numbers, dimensions and anything in capitals are left alone.')}</p>` },
    ], { ok: tr('Check') });
    if (!o) return;
    const list = await D().busy(tr('Checking...'), async () => S.check(doc, o));
    if (!list.length) return D().alert(tr('No misspellings found.'), tr('Check spelling'));
    const body = document.createElement('div');
    const draw = () => {
      body.innerHTML = `<p class="msg">${tr('{n} words to look at.').replace('{n}', list.filter(x => !x.done).length)}</p>
        <div class="sp-list">${list.map((x, k) => x.done ? '' : `<div class="sp-r" data-k="${k}">
          <div class="sp-w"><b>${GP.esc(x.word)}</b> <i>${x.where === 'page' ? tr('on page {n}').replace('{n}', x.page + 1) : tr('in a comment on page {n}').replace('{n}', x.page + 1)}</i></div>
          <div class="sp-c">${GP.esc(x.context)}</div>
          <div class="sp-a">${x.suggest.map(sg => `<button data-a="fix" data-w="${GP.esc(sg)}">${GP.esc(sg)}</button>`).join('')}
            ${x.where === 'page' ? '' : `<button data-a="goto">${tr('Show me')}</button>`}
            <button data-a="learn">${tr('Add to dictionary')}</button><button data-a="skip">${tr('Ignore')}</button></div>
        </div>`).join('')}</div>`;
    };
    draw();
    body.onclick = async e => {
      const b = e.target.closest('button'); if (!b) return;
      const row = b.closest('.sp-r'), x = list[+row.dataset.k];
      if (b.dataset.a === 'learn') { S.add(x.word); list.forEach(y => { if (y.word.toLowerCase() === x.word.toLowerCase()) y.done = true; }); }
      else if (b.dataset.a === 'skip') x.done = true;
      else if (b.dataset.a === 'goto') { const v = app.view(); if (v) { v.gotoPage(x.page); v.select([x.id]); } }
      else if (b.dataset.a === 'fix') {
        const w = b.dataset.w;
        if (x.where === 'page') { await D().alert(tr('Text on the sheet is corrected with the text tool: use Edit this text on that page.'), tr('Check spelling')); return; }
        const m = doc.find(x.id);
        if (m) {
          doc.pushUndo(tr('Correct spelling'));
          const re = new RegExp('\\b' + x.word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b');
          if (x.where === 'reply') { for (const r of m.replies || []) if (re.test(r.text)) { r.text = r.text.replace(re, w); break; } }
          else m.text = String(m.text || '').replace(re, w);
          doc.changed('markups');
        }
        x.done = true;
      }
      draw();
      if (!list.some(y => !y.done)) { D().toast(tr('All done')); document.querySelectorAll('.modal-back .x').forEach(z => z.click()); }
    };
    await D().modal(tr('Check spelling'), body, [{ label: tr('Close'), value: true, primary: true }], { wide: true });
  };

  /** Hand a comment to the AI to tidy up, with the original kept until you accept it. */
  S.rewrite = async function (app) {
    const doc = app.doc(), v = app.view();
    if (!doc) return;
    const sel = v ? [...v.selection].map(id => doc.find(id)).filter(m => m && (m.text || '').trim()) : [];
    const marks = sel.length ? sel : doc.allMarkups().filter(m => (m.text || '').trim());
    if (!marks.length) return D().alert(tr('Select a comment with some text in it, or add one first.'), tr('Tidy up the wording'));
    const o = await D().form(tr('Tidy up the wording'), [
      { type: 'html', html: `<p class="hint">${sel.length ? tr('{n} selected comments.').replace('{n}', sel.length) : tr('Every comment in the document ({n}).').replace('{n}', marks.length)} ${tr('You see each change before it is kept.')}</p>` },
      {
        key: 'how', label: tr('What to do'), type: 'select', value: 'fix', options: [
          ['fix', tr('fix spelling and grammar only')],
          ['clear', tr('make it clearer, same meaning')],
          ['short', tr('make it shorter')],
          ['formal', tr('make it suitable for a customer')],
        ],
      },
    ], { ok: tr('Rewrite') });
    if (!o) return;
    const cfg = GP.ai.config();
    if (!cfg.key && cfg.provider !== 'custom') return D().alert(tr('Set up an AI service first: AI > AI settings.'), tr('Tidy up the wording'));
    const want = {
      fix: 'Correct spelling, grammar and punctuation. Change nothing else: not the wording, not the order, not the tone.',
      clear: 'Rewrite each note so a fabricator reads it once and knows what to do. Keep the meaning exactly.',
      short: 'Make each note as short as it can be without losing anything.',
      formal: 'Rewrite each note so it can go to a customer: polite, plain, no shorthand.',
    }[o.how];
    const system = `You edit markup notes on millwork shop drawings. ${want} Leave every sheet number, dimension, part code, material name and abbreviation exactly as it is. Answer with a JSON array of strings, the same length and order as the input, and nothing else.`;
    let got;
    try {
      got = await D().busy(tr('Asking the AI...'), async () => {
        const r = await GP.ai.ask(cfg, system, [{ role: 'user', text: JSON.stringify(marks.map(m => m.text)) }], null, { tools: false });
        const a = JSON.parse((r.text.match(/\[[\s\S]*\]/) || ['[]'])[0]);
        if (!Array.isArray(a) || a.length !== marks.length) throw new Error(tr('The AI service did not answer with a usable rewrite.'));
        return a;
      });
    } catch (e) { return D().alert(e.message, tr('Tidy up the wording')); }
    const changed = marks.map((m, k) => ({ m, from: m.text, to: String(got[k]) })).filter(x => x.from.trim() !== x.to.trim());
    if (!changed.length) return D().alert(tr('Nothing needed changing.'), tr('Tidy up the wording'));
    const body = document.createElement('div');
    body.innerHTML = `<p class="msg">${tr('{n} of {m} comments would change. Untick any you want left alone.').replace('{n}', changed.length).replace('{m}', marks.length)}</p>
      <div class="sp-list">${changed.map((x, k) => `<label class="sp-d"><input type="checkbox" checked data-k="${k}">
        <span><s>${GP.esc(x.from)}</s><br><b>${GP.esc(x.to)}</b>
        <i>${tr('page {n}').replace('{n}', x.m.page + 1)}</i></span></label>`).join('')}</div>`;
    const ok = await D().modal(tr('Tidy up the wording'), body, [
      { label: tr('Cancel'), value: null }, { label: tr('Apply'), value: true, primary: true },
    ], { wide: true });
    if (!ok) return;
    const keep = [...body.querySelectorAll('input:checked')].map(c => changed[+c.dataset.k]);
    if (!keep.length) return;
    doc.pushUndo(tr('Tidy up the wording'));
    keep.forEach(x => { x.m.text = x.to; });
    doc.changed('markups');
    D().toast(tr('{n} comments rewritten').replace('{n}', keep.length));
  };

  GP.spell = S;
})();
