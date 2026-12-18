/* Sequences: numbering that goes up by itself as markups are drawn (P-01, P-02, ... or A1, A2 ...).
 * A sequence is picked per tool (Tool settings > Number with) and fills the new markup's text, or
 * its label for a count; "Renumber selected" numbers markups already drawn, in order.
 *
 * Sequences are kept in the settings: [{id, name, prefix, start, step, digits, suffix, next}]. */
(function () {
  'use strict';
  const GP = window.GP, tr = GP.tr, S = GP.settings;
  const Q = GP.seq = {};
  const KEY = 'sequences';
  const esc = s => GP.esc(String(s == null ? '' : s));
  const D = () => GP.dialogs;

  Q.list = () => { const l = S.get(KEY, null); return Array.isArray(l) ? l : [{ id: 'default', name: tr('Numbers'), prefix: '', start: 1, step: 1, digits: 1, suffix: '', next: 1 }]; };
  Q.save = l => S.set(KEY, l);
  Q.get = id => Q.list().find(s => s.id === id) || null;
  /** The text for a value of a sequence. */
  Q.format = (s, n) => {
    const v = Math.round(n * 1000) / 1000, neg = v < 0, body = String(Math.abs(v)).split('.');
    body[0] = body[0].padStart(Math.max(1, s.digits || 1), '0');
    return (s.prefix || '') + (neg ? '-' : '') + body.join('.') + (s.suffix || '');
  };
  Q.peek = id => { const s = Q.get(id); return s ? Q.format(s, s.next == null ? s.start : s.next) : ''; };
  /** Take the next value of a sequence (and move it on). */
  Q.take = function (id) {
    const l = Q.list(), s = l.find(x => x.id === id);
    if (!s) return null;
    const n = s.next == null ? +s.start || 0 : +s.next;
    s.next = n + (+s.step || 1);
    Q.save(l);
    return Q.format(s, n);
  };
  /** Where a number goes on a markup of this kind. */
  Q.put = function (m, text) {
    if (m.kind === 'm_count') m.props.label = text;
    else if (['textbox', 'callout', 'note', 'date', 'comment'].includes(m.kind)) m.text = m.text ? text + ' ' + m.text : text;
    else if (m.kind === 'stamp') m.label = text;
    else m.label = text;
    if (m.kind !== 'm_count' && !['textbox', 'callout', 'note', 'date', 'comment'].includes(m.kind) && !m.text) m.text = text;
  };
  Q.applyTo = function (m, id) { const t = Q.take(id); if (t != null) Q.put(m, t); return t; };

  /** Number the selected markups in order (top to bottom, then left to right, or in the order picked). */
  Q.renumber = async function (app) {
    const v = app.view(), sel = v ? v.selected() : [];
    if (!sel.length) { app.status(tr('Select the markups to number first')); return; }
    const l = Q.list();
    const r = await D().form(tr('Renumber selected'), [
      { key: 'seq', label: tr('Sequence'), type: 'select', value: l[0].id, options: l.map(s => [s.id, s.name + '  (' + Q.format(s, s.start) + ', ' + Q.format(s, (+s.start) + (+s.step || 1)) + ' ...)']) },
      { key: 'from', label: tr('Start at'), type: 'select', value: 'start', options: [['start', tr('The start of the sequence')], ['next', tr('Where the sequence is now')]] },
      { key: 'order', label: tr('Order'), type: 'select', value: 'rows', options: [['rows', tr('Across, then down (rows)')], ['cols', tr('Down, then across (columns)')], ['made', tr('In the order they were drawn')]] },
    ], { noCustom: true });
    if (!r) return;
    return Q.number(app, sel, r.seq, r.from, r.order);
  };
  Q.number = function (app, list, id, from = 'start', order = 'rows') {
    const v = app.view(), doc = v.doc, ls = Q.list(), s = ls.find(x => x.id === id);
    if (!s) return 0;
    const c = m => { const b = GP.annotations.bbox(m); return [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2]; };
    const rowTol = 12;
    const sorted = list.slice().sort((a, b) => {
      if (a.page !== b.page) return a.page - b.page;
      if (order === 'made') return String(a.created).localeCompare(String(b.created));
      const A = c(a), B = c(b);
      if (order === 'cols') return Math.abs(A[0] - B[0]) > rowTol ? A[0] - B[0] : A[1] - B[1];
      return Math.abs(A[1] - B[1]) > rowTol ? A[1] - B[1] : A[0] - B[0];
    });
    doc.pushUndo(tr('Renumber'));
    let n = from === 'next' && s.next != null ? +s.next : +s.start;
    for (const m of sorted) {
      const t = Q.format(s, n); n += (+s.step || 1);
      if (m.kind === 'm_count') m.props.label = t;
      else if (['textbox', 'callout', 'note', 'date', 'comment'].includes(m.kind)) m.text = t;
      else { m.label = t; m.text = t; }
      m.modified = new Date().toISOString();
    }
    s.next = n; Q.save(ls);
    doc.updateMarkups(sorted);
    app.status(tr('{n} markups numbered').replace('{n}', sorted.length));
    return sorted.length;
  };

  /** The sequences manager. */
  Q.manage = function (app) {
    let l = JSON.parse(JSON.stringify(Q.list()));
    const body = document.createElement('div'); body.className = 'seq-mgr';
    const paint = () => {
      body.innerHTML = `<p class="hint">${esc(tr('Pick a sequence for a tool in its Tool settings (Number with); each markup drawn with it takes the next number.'))}</p>
        <table class="seq-t"><thead><tr><th>${esc(tr('Name'))}</th><th>${esc(tr('Prefix'))}</th><th>${esc(tr('Start'))}</th><th>${esc(tr('Step'))}</th><th>${esc(tr('Digits'))}</th><th>${esc(tr('Suffix'))}</th><th>${esc(tr('Next'))}</th><th></th></tr></thead><tbody>` +
        l.map((s, k) => `<tr data-k="${k}"><td><input data-f="name" value="${esc(s.name)}"></td><td><input data-f="prefix" value="${esc(s.prefix)}" size="5"></td><td><input data-f="start" type="number" value="${esc(s.start)}" style="width:60px"></td><td><input data-f="step" type="number" value="${esc(s.step)}" style="width:50px"></td><td><input data-f="digits" type="number" min="1" max="8" value="${esc(s.digits)}" style="width:45px"></td><td><input data-f="suffix" value="${esc(s.suffix)}" size="4"></td><td class="seq-next">${esc(Q.format(s, s.next == null ? s.start : s.next))}</td><td><button type="button" class="seq-reset" title="${esc(tr('Start again from the start number'))}">↺</button><button type="button" class="seq-del" title="${esc(tr('Delete'))}">✕</button></td></tr>`).join('') +
        `</tbody></table><button type="button" class="seq-add">${esc(tr('New sequence'))}</button>`;
    };
    paint();
    body.addEventListener('input', e => {
      const tr0 = e.target.closest('tr[data-k]'); if (!tr0) return;
      const s = l[+tr0.dataset.k], f = e.target.dataset.f;
      s[f] = ['start', 'step', 'digits'].includes(f) ? +e.target.value : e.target.value;
      if (f === 'start') s.next = null;
      tr0.querySelector('.seq-next').textContent = Q.format(s, s.next == null ? s.start : s.next);
    });
    body.addEventListener('click', e => {
      const tr0 = e.target.closest('tr[data-k]');
      if (e.target.classList.contains('seq-add')) { l.push({ id: GP.uid(), name: tr('Sequence {n}').replace('{n}', l.length + 1), prefix: 'P-', start: 1, step: 1, digits: 2, suffix: '', next: null }); paint(); }
      else if (tr0 && e.target.classList.contains('seq-del')) { l.splice(+tr0.dataset.k, 1); paint(); }
      else if (tr0 && e.target.classList.contains('seq-reset')) { l[+tr0.dataset.k].next = null; paint(); }
    });
    return D().modal(tr('Sequences'), body, [
      { label: tr('Cancel'), value: false },
      { label: tr('Save'), primary: true, value: () => { Q.save(l.filter(s => s.name)); D().toast(tr('Sequences saved')); return true; } },
    ]);
  };
})();
