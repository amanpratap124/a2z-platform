/* The cursor on a drawing: a CAD-style crosshair that follows the pointer, with the pickbox at its
 * middle, and the size, thickness and color of the snap markers and selection handles.
 *
 * Everything here is how the drawing is shown, not what is in the file. */
(function () {
  'use strict';
  const GP = window.GP, tr = GP.tr;
  const C = GP.cursorFx = {};
  const KEY = 'cursor_fx';
  const DEF = {
    mode: 'tools',          // 'tools' (while a drawing tool is in hand), 'always', 'off'
    size: 60,               // the arms' length in pixels (full: right across the view)
    full: false,
    thick: 1,               // pixels
    color: '#1a73e8',
    pickbox: 8,             // the square at the middle, pixels (0: none)
    hideOS: true,           // hide the arrow while the crosshair is shown
    snapSize: 5, snapThick: 1.6, snapColor: '#e8710a',
    handleSize: 7, selColor: '#657326',
  };
  C.DEF = DEF;
  let cur = null;
  C.get = () => (cur || (cur = Object.assign({}, DEF, GP.settings.get(KEY, {}) || {})));
  C.set = function (o) {
    cur = Object.assign(C.get(), o);
    GP.settings.set(KEY, cur);
    GP.emit('cursor-fx', cur);
    C.refreshAll();
    return cur;
  };
  C.reset = () => C.set(Object.assign({}, DEF));

  // The tools whose whole job is a piece of words. These show the I-beam, the same cursor every
  // program uses for selecting text, so it is plain you are about to sweep across words rather than
  // draw something. A crosshair here - with the I-beam hidden under it - made Highlight look like a
  // drawing tool.
  const TEXT_CURSOR = new Set(['highlight', 'underline', 'strikeout', 'comment', 'edittext', 'addtext']);

  /** Is the crosshair shown right now, for this app's tool? */
  C.on = function (app) {
    const s = C.get();
    if (s.mode === 'off') return false;
    const t = app && app.tool;
    if (app && app.cad && app.cad.busy && app.cad.busy()) return true;
    // the I-beam wins over the crosshair, even when the crosshair is set to show always: Redact
    // works on words where there are words and on the drawing where there are none, so it switches
    // as the pointer moves (app.textCursor is set by the page under the pointer)
    if (TEXT_CURSOR.has(t) || (app && app.textCursor)) return false;
    if (s.mode === 'always') return true;
    return !!t && t !== 'select' && t !== 'hand';
  };

  // ---- the crosshair over a view ----
  const views = new Set();
  C.attach = function (view) {
    if (!view || view._xh) return;
    const doc = view.el.ownerDocument;
    const svg = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', 'gp-xhair');
    svg.innerHTML = '<line class="xh"/><line class="xv"/><rect class="xp" fill="none"/>';
    doc.body.appendChild(svg);
    const st = { svg, at: null, raf: 0 };
    view._xh = st;
    views.add(view);
    const paint = () => {
      st.raf = 0;
      const vis = view.el.clientWidth > 0 && view.el.clientHeight > 0;      // (a tab that is not the one showing)
      const s = C.get(), show = C.on(view.app) && st.at && !view._dead && vis;
      svg.style.display = show ? 'block' : 'none';
      view.el.classList.toggle('xhair-on', !!(show && s.hideOS));
      if (!show) return;
      const r = view.el.getBoundingClientRect();
      const w = Math.min(r.width, view.el.clientWidth), h = Math.min(r.height, view.el.clientHeight);
      Object.assign(svg.style, { left: r.left + 'px', top: r.top + 'px', width: w + 'px', height: h + 'px' });
      svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
      const x = st.at[0] - r.left, y = st.at[1] - r.top, arm = s.full ? Math.max(w, h) : Math.max(4, s.size);
      const L = svg.children;
      const set = (el, a) => { for (const k in a) el.setAttribute(k, a[k]); };
      set(L[0], { x1: Math.max(0, x - arm), y1: y, x2: Math.min(w, x + arm), y2: y, stroke: s.color, 'stroke-width': s.thick });
      set(L[1], { x1: x, y1: Math.max(0, y - arm), x2: x, y2: Math.min(h, y + arm), stroke: s.color, 'stroke-width': s.thick });
      const pb = +s.pickbox || 0;
      set(L[2], { x: x - pb / 2, y: y - pb / 2, width: pb, height: pb, stroke: pb ? s.color : 'none', 'stroke-width': s.thick, display: pb ? '' : 'none' });
    };
    st.paint = paint;
    const queue = () => { if (!st.raf) st.raf = (view.win || window).requestAnimationFrame(paint); };
    st.move = e => {
      const r = view.el.getBoundingClientRect();
      const inside = e.clientX >= r.left && e.clientY >= r.top && e.clientX - r.left < view.el.clientWidth && e.clientY - r.top < view.el.clientHeight;
      st.at = inside ? [e.clientX, e.clientY] : null;
      queue();
    };
    st.out = () => { st.at = null; queue(); };
    view.el.addEventListener('pointermove', st.move);
    view.el.addEventListener('pointerleave', st.out);
    view.el.addEventListener('pointerdown', st.move);
    doc.addEventListener('scroll', queue, true);
    st.queue = queue;
    queue();
  };
  C.detach = function (view) {
    const st = view && view._xh;
    if (!st) return;
    view.el.removeEventListener('pointermove', st.move);
    view.el.removeEventListener('pointerleave', st.out);
    view.el.removeEventListener('pointerdown', st.move);
    st.svg.remove();
    view.el.classList.remove('xhair-on');
    view._xh = null;
    views.delete(view);
  };
  C.refresh = view => { if (view && view._xh) view._xh.queue(); };
  C.refreshAll = () => { for (const v of [...views]) { if (v._dead) C.detach(v); else v._xh.queue(); } };

  // ---- the settings window ----
  const esc = s => GP.esc(String(s == null ? '' : s));
  C.settings = function (app) {
    const s0 = Object.assign({}, C.get());
    let s = Object.assign({}, s0);
    const body = document.createElement('div');
    body.className = 'xh-set';
    body.innerHTML = `
      <div class="xh-cols">
        <div class="xh-form">
          <h4>${esc(tr('Crosshair'))}</h4>
          <label>${esc(tr('Show it'))}<select data-k="mode">
            <option value="tools">${esc(tr('While a drawing or measuring tool is in hand'))}</option>
            <option value="always">${esc(tr('Always'))}</option>
            <option value="off">${esc(tr('Never (the arrow only)'))}</option></select></label>
          <label>${esc(tr('Size'))}<span class="xh-rng"><input type="range" data-k="size" min="10" max="400" step="2"><output data-v="size"></output></span></label>
          <label class="xh-chk"><input type="checkbox" data-k="full"> ${esc(tr('Right across the view (full screen)'))}</label>
          <label>${esc(tr('Thickness'))}<span class="xh-rng"><input type="range" data-k="thick" min="0.5" max="5" step="0.5"><output data-v="thick"></output></span></label>
          <label>${esc(tr('Color'))}<input type="color" data-k="color"></label>
          <label>${esc(tr('Pickbox (the square at the middle)'))}<span class="xh-rng"><input type="range" data-k="pickbox" min="0" max="30" step="1"><output data-v="pickbox"></output></span></label>
          <label class="xh-chk"><input type="checkbox" data-k="hideOS"> ${esc(tr('Hide the arrow while the crosshair is shown'))}</label>
          <h4>${esc(tr('Snap markers'))}</h4>
          <label>${esc(tr('Size'))}<span class="xh-rng"><input type="range" data-k="snapSize" min="2" max="20" step="1"><output data-v="snapSize"></output></span></label>
          <label>${esc(tr('Thickness'))}<span class="xh-rng"><input type="range" data-k="snapThick" min="0.5" max="5" step="0.1"><output data-v="snapThick"></output></span></label>
          <label>${esc(tr('Color'))}<input type="color" data-k="snapColor"></label>
          <h4>${esc(tr('Selection'))}</h4>
          <label>${esc(tr('Handle size'))}<span class="xh-rng"><input type="range" data-k="handleSize" min="4" max="18" step="1"><output data-v="handleSize"></output></span></label>
          <label>${esc(tr('Color'))}<input type="color" data-k="selColor"></label>
        </div>
        <div class="xh-prev"><svg viewBox="0 0 260 200" class="xh-pv"></svg><p class="hint">${esc(tr('The crosshair, a snap marker and a selected markup, at the sizes above.'))}</p></div>
      </div>`;
    const paint = () => {
      body.querySelectorAll('[data-k]').forEach(el => {
        const k = el.dataset.k;
        if (el.type === 'checkbox') el.checked = !!s[k]; else el.value = s[k];
        const o = body.querySelector(`[data-v="${k}"]`);
        if (o) o.textContent = /size|pickbox/i.test(k) ? (+s[k] ? s[k] + ' px' : tr('none')) : (+s[k]).toFixed(1) + ' px';
      });
      body.querySelector('[data-k="size"]').closest('label').style.opacity = s.full ? 0.5 : 1;
      const arm = s.full ? 130 : Math.min(130, s.size), pb = +s.pickbox || 0, x = 130, y = 100;
      const sq = s.handleSize;
      body.querySelector('.xh-pv').innerHTML =
        `<rect x="0" y="0" width="260" height="200" fill="var(--panel2)"/>
         <path d="M20 160H240M60 40V170" stroke="#9aa07a" stroke-width="1.2" fill="none"/>
         <rect x="34" y="52" width="56" height="40" fill="none" stroke="${esc(s.selColor)}" stroke-width="1" stroke-dasharray="3 2"/>
         ${[[34, 52], [90, 52], [34, 92], [90, 92]].map(([hx, hy]) => `<rect x="${hx - sq / 2}" y="${hy - sq / 2}" width="${sq}" height="${sq}" fill="#fff" stroke="${esc(s.selColor)}" stroke-width="1.2"/>`).join('')}
         <g stroke="${esc(s.snapColor)}" stroke-width="${s.snapThick}" fill="none"><rect x="${60 - s.snapSize}" y="${160 - s.snapSize}" width="${s.snapSize * 2}" height="${s.snapSize * 2}"/></g>
         <g stroke="${esc(s.color)}" stroke-width="${s.thick}"><line x1="${Math.max(0, x - arm)}" y1="${y}" x2="${Math.min(260, x + arm)}" y2="${y}"/><line x1="${x}" y1="${Math.max(0, y - arm)}" x2="${x}" y2="${Math.min(200, y + arm)}"/>${pb ? `<rect x="${x - pb / 2}" y="${y - pb / 2}" width="${pb}" height="${pb}" fill="none"/>` : ''}</g>`;
    };
    paint();
    const live = () => { C.set(s); };
    body.addEventListener('input', e => {
      const k = e.target.dataset.k; if (!k) return;
      s[k] = e.target.type === 'checkbox' ? e.target.checked : (e.target.type === 'range' ? +e.target.value : e.target.value);
      paint(); live();
    });
    return GP.dialogs.modal(tr('Cursor and crosshair'), body, [
      { label: tr('Reset'), keepOpen: true, value: () => { s = Object.assign({}, DEF); paint(); live(); } },
      { label: tr('Cancel'), value: () => { C.set(s0); return null; } },
      { label: tr('OK'), primary: true, value: () => { C.set(s); return true; } },
    ], { wide: true });
  };
})();
