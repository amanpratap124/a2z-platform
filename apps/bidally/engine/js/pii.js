/* Find personal information on a drawing and mark it for redaction.
 *
 * Runs on this computer, with patterns rather than an AI service: nothing leaves the office and there
 * is no credit to spend. Everything found is marked for review first, so a sheet number that happens
 * to look like an account number can be thrown out before anything is removed. The AI assistant can
 * be asked for a second opinion when a document is unusual. */
(function () {
  'use strict';
  const GP = window.GP, tr = GP.tr;
  const D = () => GP.dialogs;
  const P = {};

  // Each kind: a pattern, and a check that throws out the obvious false matches.
  P.KINDS = [
    { id: 'email', label: () => tr('Email addresses'), on: true, re: /[\w.+-]+@[\w-]+\.[\w.-]{2,}/g },
    { id: 'phone', label: () => tr('Phone numbers'), on: true, re: /(?:\+?1[\s.-]?)?\(?\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}\b/g },
    { id: 'ssn', label: () => tr('Social security numbers'), on: true, re: /\b\d{3}-\d{2}-\d{4}\b/g },
    { id: 'card', label: () => tr('Card numbers'), on: true, re: /\b(?:\d[ -]?){13,19}\b/g, ok: s => luhn(s.replace(/\D/g, '')) },
    // a word like "Account" or "License" followed by the number itself: the number has to carry a
    // digit, so the word that follows the keyword ("License no.") is not taken for the number
    { id: 'account', label: () => tr('Bank account and routing numbers'), on: false, re: /\b(?:acct|account|a\/c|routing|aba|iban)\b[.:#\s]{1,4}([A-Za-z0-9-]{6,26})\b/gi, ok: s => hasDigit(s) },
    { id: 'licence', label: () => tr('Licence and registration numbers'), on: false, re: /\b(?:lic(?:ense|ence)?|reg(?:istration)?|permit)\b[.:#\s]{1,4}([A-Za-z0-9-]{4,20})\b/gi, ok: s => hasDigit(s) },
    { id: 'address', label: () => tr('Street addresses'), on: false, re: /\b\d{1,6}\s+(?:[NSEW]\.?\s+)?[A-Z][A-Za-z.'-]+(?:\s+[A-Z][A-Za-z.'-]+){0,3}\s+(?:St|Street|Ave|Avenue|Rd|Road|Blvd|Boulevard|Dr|Drive|Ln|Lane|Ct|Court|Way|Pkwy|Parkway|Ste|Suite|Unit)\b\.?/g },
    { id: 'dob', label: () => tr('Dates of birth'), on: false, re: /\b(?:d\.?o\.?b\.?|born|date of birth)[.:\s]{0,4}((?:\d{1,2}[\/.-]\d{1,2}[\/.-]\d{2,4})|(?:[A-Z][a-z]{2,8}\s+\d{1,2},?\s+\d{4}))/gi },
  ];
  const hasDigit = s => /\d/.test(s) && /[A-Za-z0-9]/.test(s);
  function luhn(d) {
    if (d.length < 13 || d.length > 19) return false;
    let sum = 0, alt = false;
    for (let i = d.length - 1; i >= 0; i--) { let n = +d[i]; if (alt) { n *= 2; if (n > 9) n -= 9; } sum += n; alt = !alt; }
    return sum % 10 === 0;
  }

  P.fields = () => P.KINDS.map(k => ({ key: k.id, label: k.label(), type: 'checkbox', value: k.on }))
    .concat([
      { key: 'words', label: tr('Also these words or phrases (one per line)'), type: 'textarea', value: '' },
      { key: 'apply', label: tr('Redact straight away, without reviewing'), type: 'checkbox', value: false },
    ]);

  /** Everything found: [{ page, rect, text, kind }]. */
  P.scan = function (doc, o, pages) {
    const want = P.KINDS.filter(k => o[k.id]);
    const words = String(o.words || '').split('\n').map(s => s.trim()).filter(Boolean);
    const hits = [];
    const list = pages || [...Array(doc.pageCount).keys()];
    for (const i of list) {
      const text = doc.pageText(i);
      if (!text) continue;
      const found = new Set();
      for (const k of want) {
        k.re.lastIndex = 0;
        let m;
        while ((m = k.re.exec(text))) {
          const s = (m[1] || m[0]).trim();
          if (!s || s.length < 4) continue;
          if (k.ok && !k.ok(s)) continue;
          found.add(k.id + '\u0000' + s);
        }
      }
      for (const w of words) if (text.toLowerCase().includes(w.toLowerCase())) found.add('word\u0000' + w);
      // turn each distinct string into the places it sits on the page
      const page = doc.page(i);
      for (const f of found) {
        const [kind, s] = f.split('\u0000');
        let res = [];
        try { res = page.search(s) || []; } catch (e) { }
        for (const q of res) for (const Q of q)
          hits.push({ page: i, rect: GP.bboxOf([[Q[0], Q[1]], [Q[2], Q[3]], [Q[4], Q[5]], [Q[6], Q[7]]]), text: s, kind });
      }
    }
    return hits;
  };
  /** Put a redaction mark over every hit. */
  P.mark = function (doc, hits) {
    if (!hits.length) return 0;
    doc.pushUndo(tr('Mark personal information'));
    for (const h of hits) {
      const m = GP.annotations.create('redact', h.page, { rect: h.rect });
      m.text = h.text;
      m.props = Object.assign(m.props || {}, { pii: kindLabel(h.kind) });
      doc.markups[h.page].push(m);
    }
    doc.changed('markups');
    return hits.length;
  };
  const kindLabel = id => { const k = P.KINDS.find(x => x.id === id); return k ? k.label() : tr('words you listed'); };

  // ---------------------------------------------------------------- the command
  P.open = async function (app) {
    const doc = app.doc();
    if (!doc) return;
    const o = await D().form(tr('Find personal information'), [
      { type: 'html', html: `<p class="hint">${tr('Looks over the text of every page on this computer - nothing is sent anywhere - and marks what it finds for you to review.')}</p>` },
    ].concat(P.fields()), { ok: tr('Search'), wide: true });
    if (!o) return;
    if (!P.KINDS.some(k => o[k.id]) && !String(o.words || '').trim()) return D().alert(tr('Choose at least one thing to look for.'));
    const hits = await D().busy(tr('Reading the pages...'), async () => P.scan(doc, o));
    if (!hits.length) return D().alert(tr('Nothing of that kind was found in this document.'), tr('Find personal information'));

    // group for review
    const byKind = new Map();
    for (const h of hits) { const g = byKind.get(h.kind) || []; g.push(h); byKind.set(h.kind, g); }
    const html = `<p class="msg">${tr('Found {n} on {p} pages. Untick anything that is not personal information.').replace('{n}', hits.length).replace('{p}', new Set(hits.map(h => h.page)).size)}</p>
      <div class="pii-list">${[...byKind].map(([kind, g]) => `
        <div class="pii-g"><div class="pii-gh"><label><input type="checkbox" class="pii-all" data-kind="${kind}" checked> <b>${GP.esc(kindLabel(kind))}</b> <i>(${g.length})</i></label></div>
        ${[...new Set(g.map(h => h.text))].map(t => `<label class="pii-i"><input type="checkbox" class="pii-one" data-kind="${kind}" data-text="${GP.esc(t)}" checked> <span>${GP.esc(t)}</span> <i>${g.filter(h => h.text === t).length}×</i></label>`).join('')}</div>`).join('')}</div>`;
    const body = document.createElement('div'); body.innerHTML = html;
    body.querySelectorAll('.pii-all').forEach(a => a.onchange = () => body.querySelectorAll(`.pii-one[data-kind="${a.dataset.kind}"]`).forEach(c => { c.checked = a.checked; }));
    const what = await D().modal(tr('Review before redacting'), body, [
      { label: tr('Cancel'), value: null },
      { label: tr('Mark for redaction'), value: () => 'mark' },
      { label: tr('Redact now'), value: () => 'apply', primary: true },
    ], { wide: true });
    if (!what) return;
    const keep = new Set([...body.querySelectorAll('.pii-one')].filter(c => c.checked).map(c => c.dataset.kind + '\u0000' + c.dataset.text));
    const chosen = hits.filter(h => keep.has(h.kind + '\u0000' + h.text));
    if (!chosen.length) return D().toast(tr('Nothing was chosen'));
    P.mark(doc, chosen);
    if (what === 'apply') {
      GP.commands.applyRedactionsTo(doc, doc.allMarkups().filter(m => m.kind === 'redact'));
      return D().alert(tr('{n} removed for good. Check the result before sharing, then save.').replace('{n}', chosen.length), tr('Find personal information'));
    }
    D().alert(tr('{n} marked. Look them over, then use Apply redactions to remove them for good.').replace('{n}', chosen.length), tr('Find personal information'));
  };

  GP.pii = P;
})();
