/* Recognize text (OCR) in scanned pages.
 * Tesseract.js (bundled in vendor/ocr, with English, so it works offline) recognizes the words and they're
 * written into the page as invisible text over the picture, so the page can be searched,
 * selected and copied. (Tesseract.js downloads its engine and language data the first time,
 * so the first OCR needs an internet connection.) */
(function () {
  'use strict';
  const GP = window.GP, tr = GP.tr;
  const O = GP.ocr = {};
  const base = new URL('vendor/ocr/', location.href).href;
  const TESS = base + 'tesseract.min.js';

  O.run = async function (app) {
    const doc = app.doc();
    const r = await GP.dialogs.form(tr('Recognize text (OCR)'), [
      { key: 'pages', label: tr('Pages (empty = all)'), value: '' },
      { key: 'lang', label: tr('Language'), type: 'select', options: [['eng', 'English'], ['spa', 'Español'], ['eng+spa', 'English + Español'], ['fra', 'Français'], ['deu', 'Deutsch'], ['hin', 'Hindi']], value: GP.language() === 'es' ? 'spa' : 'eng' },
      { key: 'skip', label: tr('Skip pages that already have text'), type: 'checkbox', value: true },
      { type: 'html', html: `<p class="hint">${tr('English works offline. Other languages are downloaded the first time they are used.')}</p>` },
    ], { ok: tr('Recognize') });
    if (!r) return;
    const pages = GP.dialogs.parseRange(r.pages, doc.pageCount).filter(i => !r.skip || doc.pageText(i).trim().length < 20);
    if (!pages.length) return GP.dialogs.alert(tr('Those pages already have text.'));
    let n;
    try { n = await GP.dialogs.busy(tr('Starting OCR...'), set => O.pages(doc, pages, r.lang, set)); }
    catch (e) { return GP.dialogs.alert(String(e.message || e), tr('OCR')); }
    const sus = O.suspect();
    if (!sus.length) return GP.dialogs.toast(tr('Recognized {n} words. The pages can now be searched and copied.').replace('{n}', n), 5000);
    const look = await GP.dialogs.confirm(
      tr('Recognized {n} words. The engine was unsure of {s} of them - mostly handwriting, stamps and small dimensions. Look over those now?').replace('{n}', n).replace('{s}', sus.length),
      tr('Recognize text (OCR)'), tr('Review {s} words').replace('{s}', sus.length), tr('Not now'));
    if (look) return O.review(app, sus);
  };

  /** The words the engine was unsure of, each over the page where it sits, so they can be corrected
   *  or thrown out. No other PDF program offers this: the confidence is normally discarded. */
  O.review = async function (app, list) {
    const doc = app.doc(), v = app.view();
    list = (list || O.suspect()).slice().sort((a, b) => a.page - b.page || a.rect[1] - b.rect[1] || a.rect[0] - b.rect[0]);
    if (!list.length) return GP.dialogs.alert(tr('There is nothing to review: either OCR has not run in this session, or the engine was sure of every word.'), tr('Review the OCR'));
    const body = document.createElement('div');
    const draw = () => {
      const left = list.filter(x => !x.done);
      body.innerHTML = `<p class="msg">${tr('{n} words the engine was unsure of. Correct one and the text behind the page is corrected with it.').replace('{n}', left.length)}</p>
        <div class="oc-list">${list.map((x, k) => x.done ? '' : `<div class="oc-r" data-k="${k}">
          <input type="text" class="oc-t" value="${GP.esc(x.text)}">
          <span class="oc-c" title="${tr('how sure the engine was')}">${x.confidence}%</span>
          <span class="oc-p">${tr('page {n}').replace('{n}', x.page + 1)}</span>
          <button data-a="show">${tr('Show me')}</button>
          <button data-a="keep">${tr('Keep')}</button>
          <button data-a="drop">${tr('Delete the word')}</button>
        </div>`).join('')}</div>`;
    };
    draw();
    body.onclick = async e => {
      const b = e.target.closest('button'); if (!b) return;
      const row = b.closest('.oc-r'), x = list[+row.dataset.k];
      const typed = row.querySelector('.oc-t').value;
      if (b.dataset.a === 'show') { if (v) { v.gotoPage(x.page); v.centreOn && v.centreOn(x.page, [(x.rect[0] + x.rect[2]) / 2, (x.rect[1] + x.rect[3]) / 2]); } return; }
      if (b.dataset.a === 'keep') x.done = true;
      else if (b.dataset.a === 'drop') { O.replaceWord(doc, x, ''); x.done = true; }
      if (b.dataset.a === 'keep' && typed.trim() && typed !== x.text) O.replaceWord(doc, x, typed.trim());
      draw();
      if (!list.some(y => !y.done)) { GP.dialogs.toast(tr('OCR review finished')); document.querySelectorAll('.modal-back .x').forEach(z => z.click()); }
    };
    await GP.dialogs.modal(tr('Review the words OCR was unsure of'), body, [{ label: tr('Close'), value: true, primary: true }], { wide: true });
  };

  /** Swap one OCR word for another in the invisible text layer, leaving the picture alone. */
  O.replaceWord = function (doc, hit, text) {
    try {
      doc.pushUndo(tr('Correct the recognized text'), true);
      // the OCR layer is its own tagged content stream, so it is rewritten whole
      const old = doc.taggedContent(hit.page, 'GPOCR');
      if (old == null) return false;
      const esc = s => String(s).replace(/([()\\])/g, '\\$1');
      const re = new RegExp('\\(' + esc(hit.text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\)\\s*Tj', 'g');
      let hit2 = false;
      const next = old.replace(re, () => { hit2 = true; return text ? '(' + esc(text) + ') Tj' : '() Tj'; });
      if (!hit2) return false;
      doc.setTaggedContent(hit.page, 'GPOCR', next);
      doc.changed('content');
      return true;
    } catch (e) { console.warn('ocr fix', e); return false; }
  };

  /** Recognize the given pages and write the words into them. Returns how many words were added.
   *  Used by the OCR command and by batch processing. */
  O.pages = async function (doc, pages, lang, set = () => { }) {
    let worker;
    const results = [], suspect = [];
    try {
      {
        // the engine and language data come from the internet the first time: don't wait forever
        const limit = (pr, ms) => Promise.race([pr, new Promise((_, rej) => setTimeout(() => rej(new Error(tr('Could not start the OCR engine. It needs an internet connection the first time it is used.'))), ms))]);
        await limit(GP.loadScript(TESS), 30000);
        // English is built in; other languages are downloaded the first time (needs internet)
        const local = lang === 'eng';
        worker = await limit(window.Tesseract.createWorker(lang, 1, Object.assign({ workerPath: base + 'worker.min.js', corePath: base, workerBlobURL: false }, local ? { langPath: base + 'lang', gzip: true } : {})), local ? 60000 : 120000);
        const M = GP.engine, dpi = 300, s = dpi / 72;
        for (const [k, i] of pages.entries()) {
          set(tr('Recognizing page {n} of {m}...').replace('{n}', k + 1).replace('{m}', pages.length));
          const page = doc.page(i), b = page.getBounds();
          const pix = page.toPixmap(M.Matrix.scale(s, s), M.ColorSpace.DeviceRGB, false, false);
          const blob = new Blob([pix.asPNG()], { type: 'image/png' });
          const { data } = await limit(worker.recognize(blob), 180000);
          const words = (data.words || []).filter(w => w.text && w.text.trim());
          // under 30 the guess is worthless; between 30 and the suspect line it goes in but is
          // flagged, so somebody can look over what the engine was unsure of
          results.push({ i, b, s, words: words.filter(w => w.confidence > 30) });
          for (const w of words) if (w.confidence > 30 && w.confidence < (O.SUSPECT = O.SUSPECT || 80)) {
            const bb = w.bbox;
            suspect.push({ page: i, text: w.text.trim(), confidence: Math.round(w.confidence),
              rect: [b[0] + bb.x0 / s, b[1] + bb.y0 / s, b[0] + bb.x1 / s, b[1] + bb.y1 / s] });
          }
        }
      }
    } finally { if (worker) worker.terminate(); }
    let n = 0;
    doc.docOp(tr('Recognize text (OCR)'), () => {
      for (const res of results) {
        const inv = GP.engine.Matrix.invert(doc.pageXf(res.i));
        let ops = '';
        for (const w of res.words) {
          const bb = w.bbox, x0 = res.b[0] + bb.x0 / res.s, x1 = res.b[0] + bb.x1 / res.s, y0 = res.b[1] + bb.y0 / res.s, y1 = res.b[1] + bb.y1 / res.s;
          const size = Math.max(1, (y1 - y0) * 0.9), text = w.text.trim();
          const tw = GP.annotations.textWidth(text, size) || 1, hs = Math.max(10, Math.min(1000, (x1 - x0) / tw * 100));
          const bx = x0, by = y1 - (y1 - y0) * 0.18;
          ops += GP.textEdit.ops(doc, res.i, bx, by, text, size, 'Helvetica', '#000000', 0, 1, hs, true) + '\n';
          n++;
        }
        doc.addContent(res.i, ops, { tag: 'GPOCR' });
      }
    });
    O.lastSuspect = { doc: doc.name, words: suspect };
    return n;
  };
  /** The words the engine was unsure about, from the last run. */
  O.suspect = () => (O.lastSuspect && O.lastSuspect.words) || [];
})();
