/* Modal dialogs (forms built from a field list), messages,
 * context menus and toasts. */
(function () {
  'use strict';
  const GP = window.GP, tr = GP.tr;
  const D = GP.dialogs = {};
  /** The window dialogs open in: the one being worked in (the main window, or a page window
   *  dragged out to another screen). */
  const UI = () => { try { const d = GP.uiDoc && GP.uiDoc(); if (d && d.defaultView && !d.defaultView.closed) return d; } catch (e) { } return document; };

  function modal(title, body, buttons, opts = {}) {
    return new Promise(resolve => {
      const doc = UI();
      const back = doc.createElement('div');
      back.className = 'modal-back';
      const box = doc.createElement('div');
      box.className = 'modal' + (opts.wide ? ' wide' : '') + (opts.cls ? ' ' + opts.cls : '');
      box.setAttribute('role', 'dialog');
      box.innerHTML = `<div class="modal-title">${GP.esc(title)}<button class="x" title="${tr('Close')}">×</button></div><div class="modal-body"></div><div class="modal-buttons"></div>`;
      const bodyEl = box.querySelector('.modal-body');
      if (typeof body === 'string') bodyEl.innerHTML = body; else if (body) bodyEl.appendChild(body);
      const btns = box.querySelector('.modal-buttons');
      const close = v => { back.remove(); doc.removeEventListener('keydown', key, true); resolve(v); };
      (buttons || [{ label: tr('OK'), value: true, primary: true }]).forEach(b => {
        const el = doc.createElement('button');
        el.textContent = b.label;
        if (b.primary) el.className = 'primary';
        el.onclick = () => { const v = typeof b.value === 'function' ? b.value(bodyEl) : b.value; if (v === undefined && b.keepOpen) return; close(v); };
        btns.appendChild(el);
      });
      box.querySelector('.x').onclick = () => close(null);
      // drag the window by its title bar, to see the drawing underneath; double-click puts it back
      const head = box.querySelector('.modal-title');
      let dx = 0, dy = 0;
      head.addEventListener('pointerdown', e => {
        if (e.button !== 0 || e.target.closest('.x')) return;
        e.preventDefault();
        const r0 = box.getBoundingClientRect(), left0 = r0.left - dx, top0 = r0.top - dy, sx = e.clientX - dx, sy = e.clientY - dy;
        const win = doc.defaultView || window;
        head.setPointerCapture(e.pointerId);
        head.classList.add('dragging');
        const move = ev => {
          // keep the title bar on the screen
          dx = GP.clamp(ev.clientX - sx, 60 - left0 - r0.width, win.innerWidth - 60 - left0);
          dy = GP.clamp(ev.clientY - sy, -top0, win.innerHeight - 40 - top0);
          box.style.transform = `translate(${dx}px, ${dy}px)`;
        };
        const up = () => { head.removeEventListener('pointermove', move); head.removeEventListener('pointerup', up); head.removeEventListener('pointercancel', up); head.classList.remove('dragging'); };
        head.addEventListener('pointermove', move); head.addEventListener('pointerup', up); head.addEventListener('pointercancel', up);
      });
      head.addEventListener('dblclick', e => { if (e.target.closest('.x')) return; dx = dy = 0; box.style.transform = ''; });
      const key = e => {
        // only the dialog on top answers the keyboard (a dialog opened from another one sits above it)
        if ([...doc.querySelectorAll('.modal-back')].pop() !== back) return;
        if (e.key === 'Escape') { e.stopPropagation(); close(null); }
        if (e.key === 'Enter' && e.target.tagName !== 'TEXTAREA' && !e.target.closest('.no-enter')) { const p = btns.querySelector('.primary'); if (p) { e.preventDefault(); e.stopPropagation(); p.click(); } }
      };
      doc.addEventListener('keydown', key, true);
      back.appendChild(box);
      doc.body.appendChild(back);
      if (D.auto) autoAnswer(title, box, bodyEl, btns);
      if (opts.onOpen) opts.onOpen(bodyEl, close);
      const f = bodyEl.querySelector('input:not([type=hidden]),select,textarea');
      if (f) f.focus();
      if (f) setTimeout(() => { f.focus(); if (f.select) try { f.select(); } catch (e) { } }, 30);
    });
  }
  // ---- answering dialogs for a command run by something other than a person -------------------
  /** While D.auto is set (see D.autoRun), a dialog that opens is filled in and accepted by itself
   *  instead of waiting for the person. This is what lets the AI assistant and macros run any
   *  command of the app, settings and all, rather than only the few with their own tools. */
  D.auto = null;
  const LIMIT = 24;
  function autoAnswer(title, box, bodyEl, btns) {
    const A = D.auto;
    setTimeout(() => {
      if (!D.auto || D.auto !== A || !box.isConnected) return;
      if (A.log.length >= LIMIT) return;                 // a command asking endlessly is left alone
      let ans = A.queue.length ? A.queue.shift() : {};
      const entry = { dialog: title, asked: {}, applied: {}, answered: 'ok' };
      bodyEl.querySelectorAll('[data-key]').forEach(el => {
        const lab = bodyEl.querySelector(`label[for="${el.id}"]`);
        entry.asked[el.dataset.key] = (lab ? lab.textContent : el.dataset.key) + (el.tagName === 'SELECT' ? ': ' + [...el.options].map(o => o.value).join('|') : '');
      });
      if (ans === null || (ans && ans._cancel)) { entry.answered = 'cancel'; A.log.push(entry); box.querySelector('.x').click(); return; }
      if (ans === true || typeof ans !== 'object') ans = {};
      for (const [k, v] of Object.entries(ans)) {
        if (k.startsWith('_')) continue;
        const el = bodyEl.querySelector(`[data-key="${CSS.escape(k)}"]`);
        if (!el) { entry.applied[k] = '(no such field)'; continue; }
        if (el.type === 'checkbox') el.checked = !!v && v !== 'false' && v !== 'no';
        else el.value = v == null ? '' : String(v);
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
        entry.applied[k] = el.type === 'checkbox' ? el.checked : el.value;
      }
      const all = [...btns.querySelectorAll('button')];
      let b = null;
      if (ans._button) b = all.find(x => x.textContent.trim().toLowerCase() === String(ans._button).trim().toLowerCase()) || all.find(x => x.textContent.toLowerCase().includes(String(ans._button).toLowerCase()));
      if (!b) b = btns.querySelector('.primary') || all[all.length - 1];
      entry.answered = b ? b.textContent.trim() : 'closed';
      A.log.push(entry);
      if (b) b.click(); else box.querySelector('.x').click();
    }, 0);
  }
  /** Run fn with dialogs answered automatically. answers: a list used in order, one per dialog -
   *  {field: value, ...} to fill it in and accept, null to cancel it, {} or nothing for its
   *  defaults, {_button:'Delete'} to press another button. Returns {value, log}. */
  D.autoRun = async function (answers, fn) {
    const prev = D.auto;
    D.auto = { queue: Array.isArray(answers) ? answers.slice() : (answers ? [answers] : []), log: [] };
    const mine = D.auto;
    try { const value = await fn(); return { value, log: mine.log }; }
    finally { D.auto = prev; }
  };
  D.automatic = () => !!D.auto;

  D.modal = modal;
  D.alert = (msg, title = 'Guava PDF') => modal(title, `<p class="msg">${GP.esc(msg).replace(/\n/g, '<br>')}</p>`);
  D.html = (title, html, opts) => modal(title, html, [{ label: tr('Close'), value: true, primary: true }], opts);
  D.confirm = (msg, title = 'Guava PDF', yes = tr('OK'), no = tr('Cancel')) =>
    modal(title, `<p class="msg">${GP.esc(msg).replace(/\n/g, '<br>')}</p>`, [{ label: no, value: false }, { label: yes, value: true, primary: true }]);
  D.prompt = async (msg, value = '', title = 'Guava PDF', type = 'text') => {
    const r = await D.form(title, [{ key: 'v', label: msg, value, type }], { noCustom: true });
    return r ? r.v : null;
  };

  /** fields: [{key, label, type: text|number|select|checkbox|textarea|color|radio|password|file|html|range, value, options:[[v,label]], min, max, step, hint}] */
  D.form = function (title, fields, opts = {}) {
    const wrap = document.createElement('div');
    wrap.className = 'form';
    for (const f of fields) {
      const row = document.createElement('div');
      row.className = 'form-row' + (f.type === 'checkbox' ? ' check' : '') + (f.full ? ' full' : '');
      if (f.type === 'html') { row.innerHTML = f.html; wrap.appendChild(row); continue; }
      const id = 'f_' + f.key + '_' + Math.random().toString(36).slice(2, 6);
      let input;
      if (f.type === 'select') {
        input = document.createElement('select');
        for (const o of f.options) { const op = document.createElement('option'); const [v, l] = Array.isArray(o) ? o : [o, o]; op.value = v; op.textContent = l; if (String(v) === String(f.value)) op.selected = true; input.appendChild(op); }
      } else if (f.type === 'textarea') { input = document.createElement('textarea'); input.value = f.value || ''; input.rows = f.rows || 4; }
      else {
        input = document.createElement('input');
        input.type = f.type || 'text';
        // limits first: a slider rounds its value to the step it has when the value is set
        ['min', 'max', 'step', 'placeholder', 'accept'].forEach(a => { if (f[a] != null) input.setAttribute(a, f[a]); });
        if (f.type === 'checkbox') input.checked = !!f.value;
        else if (f.type !== 'file') input.value = f.value == null ? '' : f.value;
        if (f.type === 'file' && f.multiple) input.multiple = true;
      }
      input.id = id; input.dataset.key = f.key;
      const lab = document.createElement('label');
      lab.htmlFor = id; lab.textContent = f.label || '';
      if (f.type === 'checkbox') row.append(input, lab);
      else if (f.type === 'range') {
        // a slider shows its value beside it
        const out = document.createElement('span'); out.className = 'range-val'; out.textContent = input.value + (f.unit || '');
        input.addEventListener('input', () => { out.textContent = input.value + (f.unit || ''); });
        const box = document.createElement('div'); box.className = 'range-box'; box.append(input, out);
        row.append(lab, box);
      } else row.append(lab, input);
      if (f.hint) { const h = document.createElement('div'); h.className = 'hint'; h.textContent = f.hint; row.appendChild(h); }
      if (f.onChange) input.addEventListener('input', () => f.onChange(input, wrap));
      wrap.appendChild(row);
    }
    const collect = body => {
      const out = {};
      body.querySelectorAll('[data-key]').forEach(el => {
        const k = el.dataset.key;
        if (el.type === 'checkbox') out[k] = el.checked;
        else if (el.type === 'number' || el.type === 'range') out[k] = el.value === '' ? null : parseFloat(el.value);
        else if (el.type === 'file') out[k] = Array.from(el.files || []);
        else out[k] = el.value;
      });
      return out;
    };
    return modal(title, wrap, [{ label: tr('Cancel'), value: null }, { label: opts.ok || tr('OK'), value: collect, primary: true }], opts);
  };

  // ---- context menu ----
  D.menu = function (x, y, items) {
    const doc = UI(), win = doc.defaultView;
    doc.querySelectorAll('.ctx-menu').forEach(m => m.remove());
    const m = doc.createElement('div');
    m.className = 'ctx-menu';
    for (const it of items) {
      if (it === '-') { m.appendChild(Object.assign(doc.createElement('div'), { className: 'sep' })); continue; }
      const el = doc.createElement('div');
      el.className = 'item' + (it.disabled ? ' disabled' : '');
      el.innerHTML = `<span>${GP.esc(it.label)}</span><span class="sc">${GP.esc(it.shortcut || '')}</span>`;
      if (!it.disabled) el.onclick = () => { m.remove(); it.fn(); };
      m.appendChild(el);
    }
    doc.body.appendChild(m);
    const r = m.getBoundingClientRect();
    m.style.left = Math.min(x, win.innerWidth - r.width - 4) + 'px';
    m.style.top = Math.min(y, win.innerHeight - r.height - 4) + 'px';
    setTimeout(() => doc.addEventListener('pointerdown', function off(e) { if (!m.contains(e.target)) { m.remove(); doc.removeEventListener('pointerdown', off); } }), 0);
  };

  D.toast = function (msg, ms = 2600) {
    const t = document.createElement('div');
    t.className = 'toast';
    t.textContent = msg;
    const others = UI().querySelectorAll('.toast:not(.out)').length;          // stack them, don't overlap
    if (others) t.style.transform = `translateX(-50%) translateY(${-others * 46}px)`;
    UI().body.appendChild(t);
    setTimeout(() => t.classList.add('out'), ms);
    setTimeout(() => t.remove(), ms + 400);
  };
  /** Busy overlay while something slow runs. */
  D.busy = async function (msg, fn, opts = {}) {
    const b = document.createElement('div');
    b.className = 'busy';
    b.innerHTML = `<div class="busy-box"><div class="spinner"></div><span>${GP.esc(msg)}</span>${opts.stop ? `<button type="button" class="busy-stop">${GP.tr('Stop')}</button>` : ''}</div>`;
    if (opts.stop) b.querySelector('.busy-stop').onclick = e => { e.target.disabled = true; e.target.textContent = GP.tr('Stopping...'); opts.stop(); };
    UI().body.appendChild(b);
    await new Promise(r => setTimeout(r, 30));
    try { return await fn(t => { b.querySelector('span').textContent = t; }); }
    finally { b.remove(); }
  };
  /** Let the person drag a box on the drawing, with any open dialogs out of the way. msg is shown in a
   *  bar with a Cancel button; tool is the box tool to drag with (its own action is not run).
   *  Resolves {page, r, pb, doc} (pb: the page's bounds) or null. */
  D.pickRegion = function (app, msg, tool) {
    if (D.auto) {
      const a = D.auto.queue.length ? D.auto.queue.shift() : null;
      const r = a && (a._region || a.region);
      D.auto.log.push({ dialog: msg, answered: r ? 'region ' + r.join(', ') : 'cancel (no region given)' });
      if (!r || r.length !== 4) return Promise.resolve(null);
      const v = app.view(), i = (a.page != null ? a.page - 1 : (v ? v.currentPage() : 0));
      return Promise.resolve({ page: i, r: GP.normRect(r.map(Number)), pb: app.doc().bounds(i), doc: app.doc() });
    }
    return new Promise(resolve => {
      const backs = [...document.querySelectorAll('.modal-back')];
      backs.forEach(b => { b.style.display = 'none'; });
      const was = app.tool, keepFinish = app.finishBox, own = Object.prototype.hasOwnProperty.call(app, 'finishBox');
      const box = (GP.TOOL_SETS && GP.TOOL_SETS.RECT_DRAG && GP.TOOL_SETS.RECT_DRAG.has(tool)) ? tool : 'erasecontent';
      const bar = document.createElement('div');
      bar.className = 'bx-pickbar';
      bar.innerHTML = `<span>${GP.esc(msg)}</span><button type="button" data-v="0">${GP.esc(tr('Cancel'))}</button>`;
      document.body.appendChild(bar);
      const done = v => {
        if (own) app.finishBox = keepFinish; else delete app.finishBox;
        bar.remove(); backs.forEach(x => { x.style.display = ''; });
        try { app.setTool(was || 'select'); } catch (e) { }
        resolve(v);
      };
      // the box is only written down: the tool itself is not run on this drawing
      app.finishBox = function (view, t, i, r, small) {
        if (small) return;
        done({ page: i, r: r.map(x => Math.round(x * 100) / 100), pb: view.doc.bounds(i), doc: view.doc });
      };
      bar.onclick = e => { if (e.target.closest('button')) done(null); };
      try { app.setTool(box); } catch (e) { }
    });
  };
  /** How far to move something drawn on a sheet with bounds sb so it keeps its place on a sheet with
   *  bounds pb: the same distance from a corner (br, bl, tr, tl), from the middle (c), or 'same'. */
  D.anchorShift = function (pb, sb, a) {
    let dx = 0, dy = 0;
    if (a === 'br' || a === 'tr') dx = pb[2] - sb[2]; else if (a === 'c') dx = (pb[0] + pb[2] - sb[0] - sb[2]) / 2; else if (a !== 'same') dx = pb[0] - sb[0];
    if (a === 'br' || a === 'bl') dy = pb[3] - sb[3]; else if (a === 'c') dy = (pb[1] + pb[3] - sb[1] - sb[3]) / 2; else if (a !== 'same') dy = pb[1] - sb[1];
    return [dx, dy];
  };
  /** Parse "1-3, 5, 8-" into page indexes (0-based). */
  D.parseRange = function (s, n) {
    s = String(s || '').trim();
    if (!s || /^all$/i.test(s)) return [...Array(n).keys()];
    const out = new Set();
    for (const part of s.split(',')) {
      const m = part.trim().match(/^(\d*)\s*-\s*(\d*)$/);
      if (m) { const a = m[1] ? +m[1] : 1, b = m[2] ? +m[2] : n; for (let k = a; k <= b; k++) if (k >= 1 && k <= n) out.add(k - 1); }
      else if (/^\d+$/.test(part.trim())) { const k = +part.trim(); if (k >= 1 && k <= n) out.add(k - 1); }
    }
    return [...out].sort((a, b) => a - b);
  };
})();
