/* What is in your hand.
 *
 * A tool stays in your hand until you let it go, which is what you want when you are drawing ten
 * clouds in a row - but only if you can see that it is there. The hint in the status bar went away
 * after a few seconds, so the next click came as a surprise: another box, another symbol.
 *
 * This is a small bar, under the drawing, that stays for as long as a tool is in hand: what it is,
 * what it is waiting for, what it will do after, and a way out. It is the same bar the Tool Chest
 * already used while placing a symbol, so there is one thing to learn, not two. */
(function () {
  'use strict';
  const GP = window.GP, tr = GP.tr;
  const H = GP.toolHint = {};
  let bar = null, last = '';

  H.off = () => GP.settings.get('tool_hint', true);
  H.setOff = v => { GP.settings.set('tool_hint', !!v); H.update(GP.app); };

  const QUIET = new Set(['select', 'hand']);

  /* How a tool is used, in three words: it is the difference between pressing once and dragging, and
   * it is the thing people guess wrong. Taken from the tool's own kind, so every tool has one. */
  H.how = function (t) {
    const S = GP.TOOL_SETS || {};
    if (!t || QUIET.has(t)) return '';
    if (S.TEXT_SEL && S.TEXT_SEL.has(t)) return tr('Drag across text in the PDF');
    if (S.RECT_DRAG && S.RECT_DRAG.has(t)) return tr('Drag a box on the drawing');
    if (S.POLY && S.POLY.has(t)) return tr('Click each point; double-click or Enter to finish');
    if (S.THREE && S.THREE.has(t)) return tr('Click three points');
    if (S.TWO_PT && S.TWO_PT.has(t)) return tr('Press at one end and drag to the other');
    if (S.CLICK && S.CLICK.has(t)) return tr('Click where it should go');
    if (t === 'ink' || t === 'pen') return tr('Draw with the mouse held down');
    if (/^count|^m_count|^takeoff_count/.test(t)) return tr('Click each one you are counting');
    return tr('Click or drag on the drawing');
  };
  /** The hover text for a tool button anywhere: what it is, then how it is used. */
  H.hover = function (t, base) {
    const how = H.how(t);
    return [base || '', how].filter(Boolean).join('\n');
  };

  /** The line under the tool's name: what it is waiting for. */
  function says(app, t) {
    const a = (GP.ALL_TOOLS || []).find(x => x[0] === t);
    return a ? a[3] : '';
  }
  H.update = function (app) {
    app = app || GP.app;
    if (!app || !app.root) return;
    const t = app.tool;
    const chest = GP.chest && GP.chest.active ? GP.chest.active.item : null;
    const show = H.off() && t && !QUIET.has(t) && !(GP.chest && GP.chest.placing && GP.chest.placing());
    if (!show) return H.hide();
    const name = chest ? chest.name : app.toolLabel(t);
    const note = says(app, t);
    const after = GP.customize && GP.customize.toolBehaviour ? (GP.customize.toolBehaviour(t) || {}) : {};
    const stays = after.after !== 'select';
    const key = [name, note, stays].join('|');
    if (bar && key === last) return;
    last = key;
    if (!bar) {
      bar = document.createElement('div');
      bar.className = 'bx-pickbar tool-hint';
      (app.root.ownerDocument || document).body.appendChild(bar);
    }
    bar.innerHTML = `<span class="th-ic">${GP.icon(GP.ribbon && GP.ribbon.toolIcon ? GP.ribbon.toolIcon(t) : 'pen', 15)}</span>`
      + `<span class="th-n">${GP.esc(name)}</span>`
      + (note ? `<span class="th-s">${GP.esc(note)}</span>` : '')
      + (H.how(t) ? `<span class="th-how">${GP.esc(H.how(t))}</span>` : '')
      + `<span class="th-after">${GP.esc(stays ? tr('stays in hand - draw as many as you like') : tr('one, then back to Select'))}</span>`
      + `<button type="button" class="th-done">${GP.esc(tr('Done (Esc)'))}</button>`;
    bar.querySelector('.th-done').onclick = () => { app.setTool('select'); if (GP.chest) GP.chest.stopPlacing(app); };
  };
  H.hide = function () { if (bar) { bar.remove(); bar = null; last = ''; } };
  GP.on('tool-changed', () => H.update());
})();
