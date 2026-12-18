/* Review tools for markups:
 *  - Status sets: lists of statuses (each with a color) of your own, one in use at a time; every
 *    change of a markup's status is kept in its history (who, when).
 *  - Check marks: a private tick per markup (the Markups list's first column), to work through a list.
 *  - Replies: a conversation under a markup. Saved in the PDF as standard reply notes (IRT), so
 *    Acrobat and Bluebeam show them as replies; replies in PDFs from them are read back as replies.
 *  - Formula columns: custom columns worked out from the measurement and the other columns
 *    (Area * 4.5, [Unit cost] * Count ...). */
(function () {
  'use strict';
  const GP = window.GP, tr = GP.tr, S = GP.settings;
  const R = GP.review = {};
  const esc = s => GP.esc(String(s == null ? '' : s));
  const D = () => GP.dialogs;

  // ---------------------------------------------------------------- status sets
  const BUILTIN = () => [{ name: tr('Review'), statuses: [{ name: tr('Accepted'), color: '#2e7d32' }, { name: tr('Rejected'), color: '#c62828' }, { name: tr('Cancelled'), color: '#757575' }, { name: tr('Completed'), color: '#1565c0' }, { name: tr('None'), color: '#9e9e9e' }] }];
  R.sets = () => { const l = S.get('status_sets', null); return Array.isArray(l) && l.length ? l : BUILTIN(); };
  R.currentSet = () => { const l = R.sets(), n = S.get('status_set', ''); return l.find(s => s.name === n) || l[0]; };
  R.statuses = () => R.currentSet().statuses.map(s => s.name);
  R.colorOf = name => { for (const set of R.sets()) { const s = set.statuses.find(x => x.name === name); if (s) return s.color; } return null; };
  if (GP.panels) Object.defineProperty(GP.panels, 'STATUSES', { configurable: true, get: () => R.statuses() });

  /** Set the status of markups, keeping who changed it and when. */
  R.setStatus = function (doc, list, status, label) {
    list = list.filter(m => !m.locked);
    if (!list.length) return;
    doc.pushUndo(label || tr('Set status'));
    const now = new Date().toISOString(), who = GP.author();
    for (const m of list) {
      if ((m.status || '') === (status || '')) continue;
      m.status = status;
      m.statusLog = (m.statusLog || []).concat([{ status: status || '', author: who, date: now, set: R.currentSet().name }]);
      m.modified = now;
    }
    doc.updateMarkups(list);
  };

  R.manageSets = function (app) {
    let sets = JSON.parse(JSON.stringify(R.sets())), cur = Math.max(0, sets.findIndex(s => s.name === R.currentSet().name));
    const body = document.createElement('div'); body.className = 'ss-mgr';
    const paint = () => {
      const s = sets[cur];
      body.innerHTML = `<div class="ss-top"><label>${esc(tr('Status set'))} <select class="ss-pick">${sets.map((x, k) => `<option value="${k}" ${k === cur ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label>
        <button type="button" class="ss-new">${esc(tr('New set'))}</button><button type="button" class="ss-del" ${sets.length < 2 ? 'disabled' : ''}>${esc(tr('Delete set'))}</button></div>
        <div class="form-row"><label>${esc(tr('Name'))}</label><input class="ss-name" value="${esc(s.name)}"></div>
        <table class="ss-t"><thead><tr><th>${esc(tr('Status'))}</th><th>${esc(tr('Color'))}</th><th></th></tr></thead><tbody>` +
        s.statuses.map((x, k) => `<tr data-k="${k}"><td><input data-f="name" value="${esc(x.name)}"></td><td><input type="color" data-f="color" value="${esc(x.color || '#9e9e9e')}"></td><td><button type="button" class="ss-up" title="${esc(tr('Move up'))}">↑</button><button type="button" class="ss-x" title="${esc(tr('Delete'))}">✕</button></td></tr>`).join('') +
        `</tbody></table><button type="button" class="ss-add">${esc(tr('Add status'))}</button>
        <p class="hint">${esc(tr('The set in use gives the statuses offered for markups. Markups keep the status they have when you change sets.'))}</p>`;
    };
    paint();
    body.addEventListener('input', e => {
      const s = sets[cur];
      if (e.target.classList.contains('ss-name')) { s.name = e.target.value; return; }
      const row = e.target.closest('tr[data-k]'); if (!row) return;
      s.statuses[+row.dataset.k][e.target.dataset.f] = e.target.value;
    });
    body.addEventListener('change', e => { if (e.target.classList.contains('ss-pick')) { cur = +e.target.value; paint(); } });
    body.addEventListener('click', e => {
      const s = sets[cur], row = e.target.closest('tr[data-k]');
      if (e.target.classList.contains('ss-new')) { sets.push({ name: tr('Status set {n}').replace('{n}', sets.length + 1), statuses: [{ name: tr('Open'), color: '#c62828' }, { name: tr('In progress'), color: '#ef6c00' }, { name: tr('Closed'), color: '#2e7d32' }] }); cur = sets.length - 1; paint(); }
      else if (e.target.classList.contains('ss-del') && sets.length > 1) { sets.splice(cur, 1); cur = 0; paint(); }
      else if (e.target.classList.contains('ss-add')) { s.statuses.push({ name: tr('Status {n}').replace('{n}', s.statuses.length + 1), color: '#607d8b' }); paint(); }
      else if (row && e.target.classList.contains('ss-x')) { s.statuses.splice(+row.dataset.k, 1); paint(); }
      else if (row && e.target.classList.contains('ss-up') && +row.dataset.k > 0) { const k = +row.dataset.k; [s.statuses[k - 1], s.statuses[k]] = [s.statuses[k], s.statuses[k - 1]]; paint(); }
    });
    return D().modal(tr('Status sets'), body, [
      { label: tr('Cancel'), value: false },
      { label: tr('Use this set'), primary: true, value: () => {
        sets = sets.filter(s => s.name && s.name.trim()).map(s => ({ name: s.name.trim(), statuses: s.statuses.filter(x => x.name && x.name.trim()).map(x => ({ name: x.name.trim(), color: x.color || '#9e9e9e' })) }));
        S.set('status_sets', sets);
        S.set('status_set', (sets[cur] || sets[0]).name);
        app.refreshSide && app.refreshSide();
        if (app.markupsList && app.markupsList.refresh) app.markupsList.refresh();
        D().toast(tr('Status set in use: {s}').replace('{s}', (sets[cur] || sets[0]).name));
        return true;
      } },
    ], { wide: true });
  };

  // ---------------------------------------------------------------- check marks
  R.setChecked = function (doc, list, on) {
    if (!list.length) return;
    doc.pushUndo(on ? tr('Check') : tr('Uncheck'));
    list.forEach(m => { if (on) m.checked = true; else delete m.checked; });
    doc.updateMarkups(list);
  };

  // ---------------------------------------------------------------- replies
  R.addReply = function (doc, m, text) {
    text = String(text || '').trim();
    if (!text) return null;
    doc.pushUndo(tr('Reply'));
    const r = { id: GP.uid(), author: GP.author(), date: new Date().toISOString(), text };
    m.replies = (m.replies || []).concat([r]);
    m.modified = r.date;
    doc.updateMarkups([m]);
    return r;
  };
  R.removeReply = function (doc, m, id) {
    if (!m.replies) return;
    doc.pushUndo(tr('Delete reply'));
    m.replies = m.replies.filter(r => r.id !== id);
    if (!m.replies.length) delete m.replies;
    doc.updateMarkups([m]);
  };
  /** The replies (and the status history) under a markup, for the Properties panel. */
  R.thread = function (app, doc, m) {
    const box = document.createElement('div'); box.className = 'rv-thread';
    const when = d => { try { return new Date(d).toLocaleString(undefined, { dateStyle: 'short', timeStyle: 'short' }); } catch (e) { return d; } };
    const paint = () => {
      const reps = m.replies || [], log = m.statusLog || [];
      box.innerHTML = `<div class="rv-h">${esc(tr('Replies'))}${reps.length ? ' <span class="rv-n">' + reps.length + '</span>' : ''}</div>` +
        reps.map(r => `<div class="rv-r" data-id="${esc(r.id)}"><div class="rv-meta"><b>${esc(r.author)}</b> <span>${esc(when(r.date))}</span><button type="button" class="rv-x" title="${esc(tr('Delete reply'))}">✕</button></div><div class="rv-t">${esc(r.text)}</div></div>`).join('') +
        `<div class="rv-add"><textarea class="rv-in" rows="2" placeholder="${esc(tr('Write a reply...'))}"></textarea><button type="button" class="rv-send">${esc(tr('Reply'))}</button></div>` +
        (log.length ? `<details class="rv-log"><summary>${esc(tr('Status history'))} (${log.length})</summary>${log.slice().reverse().map(l => `<div><b>${esc(l.status || '—')}</b> ${esc(l.author)} <span>${esc(when(l.date))}</span></div>`).join('')}</details>` : '');
    };
    paint();
    box.addEventListener('click', e => {
      if (e.target.classList.contains('rv-send')) { const t = box.querySelector('.rv-in').value; if (R.addReply(doc, m, t)) paint(); }
      else if (e.target.classList.contains('rv-x')) { R.removeReply(doc, m, e.target.closest('[data-id]').dataset.id); paint(); }
    });
    box.addEventListener('keydown', e => { if (e.target.classList.contains('rv-in') && e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); box.querySelector('.rv-send').click(); } e.stopPropagation(); });
    return box;
  };

  /** Write a markup's replies into the PDF page as reply notes of its annotation. */
  R.writeReplies = function (m, annot, ctx) {
    if (!m.replies || !m.replies.length) return;
    const parent = annot.getObject(), r = GP.annotations.bbox(m), at = [r[0], r[1], r[0] + 18, r[1] + 18];
    for (const rep of m.replies) {
      try {
        const a = ctx.page.createAnnotation('Text');
        a.setRect(at); a.setContents(rep.text); a.setAuthor(rep.author || '');
        try { a.setModificationDate(new Date(rep.date)); } catch (e) { }
        const o = a.getObject();
        o.put('IRT', parent); o.put('RT', ctx.doc.newName('R'));
        o.put('NM', ctx.doc.newString(rep.id));
        o.put('GPReply', true);
        o.put('F', 32 | 4);          // NoView + Print off: shown as a reply in comment lists, not on the page
        if (m.status) { /* (the parent carries the status) */ }
      } catch (e) { console.warn('reply', e); }
    }
  };

  /** Reading a PDF: reply notes are taken off the page and put under the markups they answer.
   *  Called by the document with the page's annotations and the markups read from them. */
  R.readReplies = function (annots, pairs) {
    const byObj = new Map();
    for (const [a, m] of pairs) { try { byObj.set(a.getObject().asIndirect(), m); } catch (e) { } }
    const taken = [];
    for (const a of annots) {
      try {
        const o = a.getObject(), irt = o.get('IRT');
        if (!irt || irt.isNull()) continue;
        const rt = o.get('RT');
        if (rt && !rt.isNull() && rt.asName && rt.asName() === 'Group') continue;
        const m = byObj.get(irt.asIndirect());
        if (!m) continue;
        const id = (() => { const n = o.get('NM'); return n && !n.isNull() ? n.asString() : GP.uid(); })();
        if (!(m.replies || []).some(r => r.id === id)) {
          let date = '';
          try { date = a.getModificationDate().toISOString(); } catch (e) { }
          m.replies = (m.replies || []).concat([{ id, author: a.getAuthor() || '', date, text: a.getContents() || '' }]);
        }
        taken.push(a);
      } catch (e) { }
    }
    return taken;
  };

  // ---------------------------------------------------------------- formula columns
  /** The values a formula can use for a markup: the measurement and the other columns. */
  R.vars = function (doc, m) {
    const v = { count: m.kind === 'm_count' && m.pts ? m.pts.length : 1, length: 0, area: 0, volume: 0, perimeter: 0, value: 0, depth: 0, plan: 0, rise: 0, height: 0, wall_area: 0, slope: 0, page: m.page + 1 };
    try {
      if (GP.annotations.isMeasure(m.kind) && m.kind !== 'm_count') {
        const sc = doc.scaleFor(m), raw = GP.measure.rawValues(m.kind, m.pts, sc, m.props);
        if (raw) {
          v.value = raw[0];
          if (m.kind === 'm_area') v.area = raw[0];
          else if (m.kind === 'm_volume') v.volume = raw[0];
          else if (m.kind === 'm_perimeter') v.perimeter = v.length = raw[0];
          else if (m.kind !== 'm_angle') v.length = raw[0];
          if (m.kind === 'm_area' || m.kind === 'm_volume') { const p = GP.measure.rawValues('m_perimeter', m.pts, sc, m.props); if (p) v.perimeter = p[0]; }
          if (m.kind === 'm_volume') { const a = GP.measure.rawValues('m_area', m.pts, sc, m.props); if (a) v.area = a[0]; v.depth = v.area ? v.volume / v.area : 0; }
          if (m.kind === 'm_length' || m.kind === 'm_poly') {
            const L = GP.measure.lengthInfo(m.pts, sc, m.props), U = GP.measure.UNITS[sc.unit === 'ft-in' ? 'ft' : sc.unit];
            v.plan = L.plan / U; v.rise = L.rise / U; v.height = L.height / U; v.wall_area = L.wall / (U * U); v.slope = L.plan ? Math.abs(L.rise) / L.plan * 100 : 0;
          }
        }
      }
    } catch (e) { }
    const cols = GP.panels.columns(), custom = (m.props && m.props.custom) || {};
    for (const c of cols) if (c.type !== 'formula') { const x = parseFloat(custom[c.name]); v[norm(c.name)] = isFinite(x) ? x : 0; }
    return v;
  };
  const norm = s => String(s).trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
  R.norm = norm;
  const FN = { round: (x, d = 0) => { const f = Math.pow(10, d); return Math.round(x * f) / f; }, ceil: Math.ceil, floor: Math.floor, abs: Math.abs, min: Math.min, max: Math.max, sqrt: Math.sqrt, if: (c, a, b) => (c ? a : b) };

  /** Parse a formula once: returns a function of the variables, or throws with a message. */
  R.compile = function (src) {
    const s = String(src || '');
    let i = 0;
    const ws = () => { while (i < s.length && /\s/.test(s[i])) i++; };
    const peek = () => { ws(); return s[i]; };
    const fail = m => { throw new Error(m + ' (' + tr('at {n}').replace('{n}', i + 1) + ')'); };
    function primary() {
      const c = peek();
      if (c === '(') { i++; const e = cmp(); if (peek() !== ')') fail(tr('missing )')); i++; return e; }
      if (c === '-') { i++; const e = primary(); return v => -e(v); }
      if (c === '+') { i++; return primary(); }
      if (c === '[') { const j = s.indexOf(']', i); if (j < 0) fail(tr('missing ]')); const n = norm(s.slice(i + 1, j)); i = j + 1; return v => (n in v ? v[n] : NaN); }
      const num = /^(\d+(\.\d*)?|\.\d+)(e[+-]?\d+)?/i.exec(s.slice(i));
      if (num) { i += num[0].length; const x = parseFloat(num[0]); return () => x; }
      const id = /^[A-Za-z_][A-Za-z0-9_]*/.exec(s.slice(i));
      if (id) {
        i += id[0].length;
        const name = id[0].toLowerCase();
        if (peek() === '(') {
          i++;
          const f = FN[name]; if (!f) fail(tr('unknown function {f}').replace('{f}', id[0]));
          const args = [];
          if (peek() !== ')') { for (;;) { args.push(cmp()); if (peek() === ',') { i++; continue; } break; } }
          if (peek() !== ')') fail(tr('missing )')); i++;
          return v => f(...args.map(a => a(v)));
        }
        return v => (name in v ? v[name] : NaN);
      }
      fail(c == null ? tr('the formula ends too soon') : tr('unexpected "{c}"').replace('{c}', c));
    }
    function pow() { const a = primary(); if (peek() === '^') { i++; const b = pow(); return v => Math.pow(a(v), b(v)); } return a; }
    function mul() { let a = pow(); for (;;) { const c = peek(); if (c === '*' || c === '/' || c === '%') { i++; const b = pow(), x = a; a = c === '*' ? v => x(v) * b(v) : c === '/' ? v => x(v) / b(v) : v => x(v) % b(v); } else return a; } }
    function add() { let a = mul(); for (;;) { const c = peek(); if (c === '+' || c === '-') { i++; const b = mul(), x = a; a = c === '+' ? v => x(v) + b(v) : v => x(v) - b(v); } else return a; } }
    function cmp() {
      const a = add(); ws();
      const op = /^(>=|<=|==|!=|>|<)/.exec(s.slice(i));
      if (!op) return a;
      i += op[0].length; const b = add();
      return { '>': v => +(a(v) > b(v)), '<': v => +(a(v) < b(v)), '>=': v => +(a(v) >= b(v)), '<=': v => +(a(v) <= b(v)), '==': v => +(a(v) === b(v)), '!=': v => +(a(v) !== b(v)) }[op[0]];
    }
    const e = cmp();
    ws(); if (i < s.length) fail(tr('unexpected "{c}"').replace('{c}', s[i]));
    return e;
  };
  const cache = new Map();
  R.evaluate = function (formula, doc, m) {
    let f = cache.get(formula);
    if (!f) { try { f = R.compile(formula); } catch (e) { f = { error: e.message }; } cache.set(formula, f); }
    if (f.error) return { error: f.error };
    const x = f(R.vars(doc, m));
    return { value: isFinite(x) ? Math.round(x * 1e6) / 1e6 : NaN };
  };
  /** A custom column's value for a markup (a formula worked out). */
  R.cell = function (doc, m, c) {
    if (c.type === 'formula') {
      const r = R.evaluate(c.formula || '', doc, m);
      if (r.error) return '#' + tr('error');
      if (!isFinite(r.value)) return '';
      return c.decimals != null && c.decimals !== '' ? +r.value.toFixed(+c.decimals) : r.value;
    }
    const v = ((m.props && m.props.custom) || {})[c.name];
    return v == null ? '' : v;
  };
})();
