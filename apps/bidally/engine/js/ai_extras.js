/* Three things people ask a PDF program for every week: read this to me, say it in another
 * language, and make me an index of the set.
 *
 * Reading aloud uses the voices already on the computer, so it costs nothing and works with no
 * internet. Translating uses whichever AI service is set up, and never throws the original away: a
 * translated comment keeps the original underneath it, and a translated sheet comes back side by
 * side. The sheet index is read out of the title blocks first and only asks the AI about the sheets
 * it could not read, which keeps a 300-sheet set to one short request. */
(function () {
  'use strict';
  const GP = window.GP, tr = GP.tr;
  const D = () => GP.dialogs;

  // ================================================================ read aloud
  const R = GP.readAloud = {};
  R.can = () => typeof window.speechSynthesis !== 'undefined';
  let speaking = null;

  R.voices = () => { try { return window.speechSynthesis.getVoices() || []; } catch (e) { return []; } };
  R.stop = function () { try { window.speechSynthesis.cancel(); } catch (e) { } speaking = null; GP.emit && GP.emit('read-aloud', { on: false }); };
  R.pause = function () { try { const s = window.speechSynthesis; if (s.paused) s.resume(); else s.pause(); } catch (e) { } };
  R.speaking = () => !!speaking;

  /** Read text out. Returns a promise that settles when it stops. */
  R.speak = function (text, o = {}) {
    if (!R.can()) return Promise.reject(new Error(tr('This computer has no speech voices installed.')));
    R.stop();
    const parts = String(text).replace(/\s+/g, ' ').match(/[^.!?]{1,220}([.!?]+|$)/g) || [];
    if (!parts.length) return Promise.resolve();
    GP.emit && GP.emit('read-aloud', { on: true });
    return new Promise((resolve, reject) => {
      let k = 0;
      const next = () => {
        if (k >= parts.length) { speaking = null; GP.emit && GP.emit('read-aloud', { on: false }); return resolve(); }
        const u = new SpeechSynthesisUtterance(parts[k++]);
        if (o.voice) { const v = R.voices().find(x => x.name === o.voice); if (v) u.voice = v; }
        u.rate = o.rate || 1; u.pitch = o.pitch || 1;
        u.onend = next;
        u.onerror = e => { speaking = null; GP.emit && GP.emit('read-aloud', { on: false }); (e && e.error === 'interrupted') ? resolve() : reject(new Error(tr('The voice stopped: {e}').replace('{e}', (e && e.error) || '?'))); };
        speaking = u;
        window.speechSynthesis.speak(u);
      };
      next();
    });
  };

  /** What to read: the selected text, this sheet, the markups, or the whole document. */
  R.open = async function (app) {
    if (!R.can()) return D().alert(tr('This computer has no speech voices installed, so Guava cannot read aloud here.'), tr('Read aloud'));
    const doc = app.doc(), v = app.view();
    if (!doc) return;
    if (R.speaking()) { R.stop(); return D().toast(tr('Stopped reading')); }
    const sel = v && v.textSel && v.textSel.text ? v.textSel.text : '';
    const voices = R.voices();
    const o = await D().form(tr('Read aloud'), [
      {
        key: 'what', label: tr('Read'), type: 'select', value: sel ? 'sel' : 'page',
        options: [...(sel ? [['sel', tr('the text I selected')]] : []), ['page', tr('this sheet')], ['marks', tr('the markups on this sheet')], ['allmarks', tr('every markup in the document')], ['doc', tr('the whole document')]],
      },
      { key: 'voice', label: tr('Voice'), type: 'select', options: [['', tr('the usual voice')]].concat(voices.map(x => [x.name, x.name + ' (' + x.lang + ')'])), value: GP.settings.get('read_voice', '') },
      { key: 'rate', label: tr('Speed'), type: 'range', min: 0.6, max: 1.8, step: 0.1, value: +GP.settings.get('read_rate', 1) },
    ], { ok: tr('Read') });
    if (!o) return;
    GP.settings.set('read_voice', o.voice); GP.settings.set('read_rate', o.rate);
    const i = v ? v.currentPage() : 0;
    const marksOn = p => doc.markups[p].filter(m => (m.text || '').trim()).map(m => `${GP.annotations.LABELS[m.kind] || m.kind}, ${m.author}: ${m.text}`).join('. ');
    let text = '';
    if (o.what === 'sel') text = sel;
    else if (o.what === 'page') text = doc.pageText(i);
    else if (o.what === 'marks') text = marksOn(i) || tr('There are no markups on this sheet.');
    else if (o.what === 'allmarks') text = doc.markups.map((l, p) => l.length ? tr('Page {n}.').replace('{n}', p + 1) + ' ' + marksOn(p) : '').filter(Boolean).join(' ') || tr('There are no markups.');
    else text = Array.from({ length: doc.pageCount }, (_, p) => tr('Page {n}.').replace('{n}', p + 1) + ' ' + doc.pageText(p)).join(' ');
    if (!String(text).trim()) return D().alert(tr('There is no text to read there. A scanned sheet needs OCR first (Tools > Recognise text).'), tr('Read aloud'));
    app.status(tr('Reading aloud. Use the same command again to stop.'));
    R.speak(text, { voice: o.voice, rate: +o.rate }).catch(e => D().alert(e.message, tr('Read aloud')));
  };

  // ================================================================ translate
  const T = GP.translate = {};
  T.LANGS = [['Spanish', 'Español'], ['French', 'Français'], ['Hindi', 'हिन्दी'], ['Punjabi', 'ਪੰਜਾਬੀ'], ['Mandarin Chinese', '中文'], ['Vietnamese', 'Tiếng Việt'], ['Portuguese', 'Português'], ['German', 'Deutsch'], ['Arabic', 'العربية'], ['English', 'English']];

  /** Translate a list of strings. Returns an array the same length. */
  T.strings = async function (list, lang, onProgress) {
    const cfg = GP.ai.config();
    if (!cfg.key && cfg.provider !== 'custom') throw new Error(tr('Set up an AI service first: AI > AI settings.'));
    const out = new Array(list.length);
    const chunk = 40;
    for (let at = 0; at < list.length; at += chunk) {
      const part = list.slice(at, at + chunk);
      const system = `You translate construction and architectural millwork drawing notes into ${lang}. Keep every sheet number, dimension, part code, material name and abbreviation exactly as it is. Translate only words. Answer with a JSON array of strings, the same length and order as the input, and nothing else.`;
      const r = await GP.ai.ask(cfg, system, [{ role: 'user', text: JSON.stringify(part) }], null, { tools: false });
      let got = null;
      try { got = JSON.parse((r.text.match(/\[[\s\S]*\]/) || [r.text])[0]); } catch (e) { }
      if (!Array.isArray(got) || got.length !== part.length) throw new Error(tr('The AI service did not answer with a usable translation.'));
      got.forEach((s, k) => out[at + k] = String(s));
      if (onProgress) onProgress(Math.min(list.length, at + chunk), list.length);
    }
    return out;
  };

  T.open = async function (app) {
    const doc = app.doc(), v = app.view();
    if (!doc) return;
    const i = v ? v.currentPage() : 0;
    const o = await D().form(tr('Translate'), [
      { type: 'html', html: `<p class="hint">${tr('The original is never thrown away: a translated comment keeps the English under it, and a translated sheet comes back as a side-by-side file.')}</p>` },
      { key: 'what', label: tr('Translate'), type: 'select', value: 'marks', options: [['marks', tr('the markups on this sheet')], ['allmarks', tr('every markup in the document')], ['page', tr('the text of this sheet (into a side-by-side file)')]] },
      { key: 'lang', label: tr('Into'), type: 'select', options: T.LANGS.map(([en, own]) => [en, own + ' (' + en + ')']), value: 'Spanish' },
      { key: 'how', label: tr('For markups'), type: 'select', value: 'under', options: [['under', tr('add the translation under the original')], ['reply', tr('add it as a reply')], ['file', tr('put it in a side-by-side file only')]] },
    ], { ok: tr('Translate'), wide: true });
    if (!o) return;

    if (o.what === 'page') {
      const text = doc.pageText(i);
      if (!String(text).trim()) return D().alert(tr('There is no text on this sheet. A scan needs OCR first.'), tr('Translate'));
      const lines = text.split('\n').map(s => s.trim()).filter(Boolean);
      const got = await run(lines);
      if (!got) return;
      return side(tr('Sheet {n} in {l}').replace('{n}', i + 1).replace('{l}', o.lang), lines, got, o.lang);
    }
    const marks = (o.what === 'marks' ? doc.markups[i] : doc.allMarkups()).filter(m => (m.text || '').trim());
    if (!marks.length) return D().alert(tr('There are no markups with text to translate.'), tr('Translate'));
    const got = await run(marks.map(m => m.text));
    if (!got) return;
    if (o.how === 'file') return side(tr('Markups in {l}').replace('{l}', o.lang), marks.map(m => m.text), got, o.lang);
    doc.pushUndo(tr('Translate markups'));
    marks.forEach((m, k) => {
      if (o.how === 'reply') { m.replies = (m.replies || []).concat([{ author: tr('Translation ({l})').replace('{l}', o.lang), text: got[k], created: new Date().toISOString() }]); }
      else m.text = m.text + '\n' + got[k];
    });
    doc.changed('markups');
    D().toast(tr('{n} markups translated into {l}').replace('{n}', marks.length).replace('{l}', o.lang));

    async function run(list) {
      try { return await D().busy(tr('Translating...'), async () => T.strings(list, o.lang)); }
      catch (e) { D().alert(e.message, tr('Translate')); return null; }
    }
    function side(title, src, dst, lang) {
      const data = GP.reports.docx(title, [
        { p: (doc.name || '') + ' · ' + new Date().toLocaleString() },
        { head: [tr('Original'), lang], rows: src.map((s, k) => [s, dst[k]]) },
      ]);
      GP.download(data, (GP.basename ? GP.basename(doc.name) : 'document') + ' - ' + lang + '.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
      D().toast(tr('Side-by-side file saved'));
    }
  };

  // ================================================================ sheet index
  const X = GP.sheetIndex = {};
  // A sheet number in a title block: A2.1, M-101, E1.02a, SK-3...
  const NUMRE = /\b([A-Z]{1,3}\s?-?\s?\d{1,3}(?:\.\d{1,2})?[A-Za-z]?)\b/;

  /** Read sheet numbers and titles out of the title blocks. [{page, number, title, sure}]
   *  The number comes from the same position-aware finder the auto-linker uses: the sheet number is
   *  the big one in the title block, beside "SHEET NO.", not a "SEE A-401" in a note. The title is
   *  found on the page next to it: the most prominent line in the title block that is not a label,
   *  not the number, and not something printed on every sheet (the firm's name, the project). */
  X.read = function (doc) {
    const out = [];
    const pages = [...Array(doc.pageCount).keys()];
    const linesOf = new Map();
    for (const i of pages) { try { linesOf.set(i, GP.sheetLinks.lines(doc, i)); } catch (e) { linesOf.set(i, []); } }
    // text printed on most sheets is the title block's furniture, not a sheet's title
    const seen = new Map();
    for (const i of pages) for (const t of new Set(linesOf.get(i).map(l => norm(l.trim)))) seen.set(t, (seen.get(t) || 0) + 1);
    const common = t => doc.pageCount >= 3 && (seen.get(t) || 0) > doc.pageCount * 0.5;
    for (const i of pages) {
      const lines = linesOf.get(i);
      let sn = null;
      try { sn = GP.sheetLinks.sheetNumber(doc, i, lines); } catch (e) { }
      const number = sn ? sn.name : '';
      out.push({ page: i, number, title: number ? titleNear(doc, i, lines, sn, common) : '', sure: false });
      out[out.length - 1].sure = !!(out[out.length - 1].number && out[out.length - 1].title);
    }
    return out;
  };
  const norm = t => String(t || '').toUpperCase().replace(/\s+/g, ' ').trim();
  const LABEL = /^(SHEET( NO\.?| NUMBER| TITLE)?|DRAWING( NO\.?| TITLE)?|DWG\.? ?NO\.?|TITLE|SCALE\b.*|DATE\b.*|DRAWN( BY)?\b.*|CHECKED( BY)?\b.*|JOB( NO\.?)?\b.*|PROJECT( NO\.?)?\b.*|REV(ISION)?S?\b.*|ISSUED?( FOR)?\b.*|NOT FOR CONSTRUCTION|PRELIMINARY|FOR REVIEW|SEAL|N\.?T\.?S\.?|NORTH|KEY PLAN)$/;
  const FIRM = /\b(LLC|INC\.?|LTD\.?|CORP\.?|ARCHITECTS?|ENGINEERS?|ENGINEERING|ASSOCIATES|STUDIO|GROUP|MILLWORK DESIGN|DESIGN GROUP)\b/i;
  function titleNear(doc, i, lines, sn, common) {
    const b = doc.bounds(i), W = b[2] - b[0], H = b[3] - b[1];
    const r = sn.r;
    // the title block is on the right or along the bottom; without a position, look there
    const zone = r ? [r[0] - Math.max(W * 0.22, 150), r[1] - H * 0.45, r[2] + W * 0.2, r[3] + 40]
      : [b[0] + W * 0.6, b[1] + H * 0.55, b[2], b[3]];
    let best = null;
    for (const l of lines) {
      const t = l.trim, u = norm(t);
      if (!t || t.length < 4 || t.length > 70 || !/[A-Za-z]{3}/.test(t)) continue;
      if (u.replace(/\s+/g, '') === sn.name) continue;
      if (LABEL.test(u) || common(u)) continue;
      const c = [(l.r[0] + l.r[2]) / 2, (l.r[1] + l.r[3]) / 2];
      if (c[0] < zone[0] || c[0] > zone[2] || c[1] < zone[1] || c[1] > zone[3]) continue;
      if (/\b(SEE|REFER|TYP\.?|NOTE)\b/.test(u)) continue;             // a note, not a title
      let score = l.h;
      if (FIRM.test(t)) score *= 0.3;
      if (r) {
        const above = c[1] < r[1], d = Math.hypot(c[0] - (r[0] + r[2]) / 2, c[1] - (r[1] + r[3]) / 2);
        score *= (above ? 1.25 : 1) / (1 + d / 220);
      }
      if (!best || score > best.score) best = { t, score };
    }
    return best ? best.t.replace(/\s+/g, ' ') : '';
  }

  X.open = async function (app) {
    const doc = app.doc();
    if (!doc) return;
    let list = await D().busy(tr('Reading the title blocks...'), async () => X.read(doc));
    const missing = list.filter(s => !s.sure);
    const o = await D().form(tr('Sheet index and bookmarks'), [
      { type: 'html', html: `<p class="msg">${tr('{n} of {m} sheets name themselves clearly.').replace('{n}', list.length - missing.length).replace('{m}', list.length)}</p>` },
      ...(missing.length ? [{ key: 'ai', label: tr('Ask the AI about the {n} it could not read').replace('{n}', missing.length), type: 'checkbox', value: !!GP.ai.config().key }] : []),
      { key: 'marks', label: tr('Make a bookmark for every sheet'), type: 'checkbox', value: true },
      { key: 'replace', label: tr('Replace the bookmarks already there'), type: 'checkbox', value: true },
      { key: 'labels', label: tr('Use the sheet number as the page label'), type: 'checkbox', value: true },
      { key: 'sheet', label: tr('Add an index sheet at the front'), type: 'checkbox', value: false },
      { key: 'file', label: tr('Save the index as a Word file'), type: 'checkbox', value: false },
    ], { ok: tr('Build'), wide: true });
    if (!o) return;
    if (o.ai && missing.length) {
      try {
        const cfg = GP.ai.config();
        const asked = await D().busy(tr('Asking the AI...'), async () => {
          const payload = missing.map(s => ({ page: s.page + 1, text: String(doc.pageText(s.page) || '').slice(-1200) }));
          const system = 'You read architectural and millwork drawing title blocks. For each page you are given the tail of its text. Answer with a JSON array of {page, number, title}: number is the sheet number exactly as printed (e.g. A2.1, M-101), title is the sheet title in title case. Use "" when the page truly does not say. Answer with the JSON array only.';
          const r = await GP.ai.ask(cfg, system, [{ role: 'user', text: JSON.stringify(payload) }], null, { tools: false });
          return JSON.parse((r.text.match(/\[[\s\S]*\]/) || ['[]'])[0]);
        });
        for (const a of asked || []) { const s = list.find(x => x.page === (a.page - 1)); if (s) { s.number = a.number || s.number; s.title = a.title || s.title; s.sure = !!(s.number && s.title); } }
      } catch (e) { await D().alert(tr('The AI could not help with those: {e}').replace('{e}', e.message), tr('Sheet index')); }
    }
    const named = list.filter(s => s.number || s.title);
    if (!named.length) return D().alert(tr('No sheet numbers could be found. The sheets may be scans that need OCR first.'), tr('Sheet index'));
    const label = s => (s.number ? s.number + (s.title ? ' — ' + s.title : '') : s.title) || tr('Page {n}').replace('{n}', s.page + 1);

    if (o.marks) {
      doc.pushUndo(tr('Sheet bookmarks'), true);
      const md = doc.mdoc;
      try {
        if (o.replace !== false) { const it = md.outlineIterator(); while (it.item()) if (it.delete() !== 0) break; }
        const it = md.outlineIterator();
        while (it.item()) { if (it.next() !== 0) break; }
        for (const s of list) it.insert({ title: label(s), uri: md.formatLinkURI({ type: 'Fit', page: s.page }), open: false });
        doc.dirty = true;
      } catch (e) { await D().alert(tr('The bookmarks could not be written: {e}').replace('{e}', e.message), tr('Sheet index')); }
    }
    if (o.labels) doc.docOp(tr('Page labels'), md => { list.forEach(s => { if (s.number) try { md.setPageLabels(s.page, undefined, s.number, 1); } catch (e) { } }); });
    if (o.sheet) {
      const rows = named.map(s => [s.number || '', s.title || '', String(s.page + 1)]);
      doc.docOp(tr('Index sheet'), md => {
        const b = doc.bounds(0), w = b[2] - b[0], h = b[3] - b[1];
        const lines = [], left = 54;
        let y = 72;
        lines.push(text(left, y, 18, tr('Sheet index')), text(left, y + 22, 9, (doc.name || '') + '  ·  ' + new Date().toLocaleDateString()));
        y += 56;
        for (const r of rows) {
          if (y > h - 54) break;
          lines.push(text(left, y, 10, r[0]), text(left + 90, y, 10, r[1]), text(w - 90, y, 10, tr('page {n}').replace('{n}', r[2])));
          y += 16;
        }
        const res = md.addObject({ Font: { F1: md.addSimpleFont(new GP.engine.Font('Helvetica')) } });
        md.insertPage(0, md.addPage([0, 0, w, h], 0, res, lines.join('\n')));
        function text(x, yy, size, s) { return `BT /F1 ${size} Tf 1 0 0 1 ${x} ${h - yy} Tm (${String(s).replace(/([()\\])/g, '\\$1')}) Tj ET`; }
      });
    }
    if (o.file) {
      const data = GP.reports.docx(tr('Sheet index'), [
        { p: (doc.name || '') + ' · ' + new Date().toLocaleString() + ' · ' + tr('{n} sheets').replace('{n}', list.length) },
        { head: [tr('Sheet'), tr('Title'), tr('Page')], rows: named.map(s => [s.number || '', s.title || '', String(s.page + 1)]) },
      ]);
      GP.download(data, (GP.basename ? GP.basename(doc.name) : 'document') + ' - ' + tr('sheet index') + '.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
    }
    D().toast(tr('{n} sheets indexed').replace('{n}', named.length));
  };
})();
