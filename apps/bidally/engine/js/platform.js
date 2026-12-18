/* Platform details: macOS and Windows.
 * - On a Mac, Cmd does what Ctrl does, and shortcuts are shown the Mac way (⇧⌘S, not Ctrl+Shift+S).
 * - In the Mac app, the window's own title bar is the app's dark bar (the traffic lights sit at its
 *   left); it can be dragged to move the window, and the menu bar at the top of the screen sends the
 *   editing keys here: in a text box they edit the text, elsewhere they act on the drawing. */
(function () {
  'use strict';
  const GP = window.GP;
  const host = GP.host;
  GP.isMac = !!(host && host.platform === 'darwin') || /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
  const SYM = { Ctrl: '⌘', Shift: '⇧', Alt: '⌥' };
  const NAMES = { Left: '←', Right: '→', Up: '↑', Down: '↓', Delete: '⌫', Escape: 'Esc', Enter: '↩', PageUp: 'Page Up', PageDown: 'Page Down', Space: 'Space' };
  /** A shortcut as it should read here ("Ctrl+Shift+S" -> "⇧⌘S" on a Mac). */
  GP.keyLabel = s => {
    if (!s) return '';
    if (!GP.isMac) return s;
    return String(s).split(',').map(one => {
      const parts = one.trim().split('+'), key = parts.pop() || '+';
      const order = ['Ctrl', 'Alt', 'Shift'].filter(m => parts.includes(m)).sort((a, b) => ['Alt', 'Shift', 'Ctrl'].indexOf(a) - ['Alt', 'Shift', 'Ctrl'].indexOf(b));
      return order.map(m => SYM[m]).join('') + (NAMES[key] || key);
    }).join(', ');
  };
  const root = document.documentElement;
  if (GP.isMac) root.classList.add('mac');
  if (host && host.platform === 'darwin') {
    root.classList.add('mac-frame');
    host.onFullscreen && host.onFullscreen(on => root.classList.toggle('mac-full', !!on));
    host.onMenuKey && host.onMenuKey(k => GP.menuKey(k));
  }
  /** An editing key from the Mac menu bar: in a text box it edits the text, elsewhere it runs the
   *  app's command of that name (undo, copy, paste, select all, open, save...). */
  GP.menuKey = k => {
      const el = document.activeElement, tag = (el && el.tagName || '').toLowerCase();
      const typing = el && (tag === 'textarea' || el.isContentEditable || (tag === 'input' && !/^(checkbox|radio|button|range|color|file)$/.test(el.type)));
      const nativeCmd = { undo: 'undo', redo: 'redo', cut: 'cut', copy: 'copy', paste: 'paste', select_all: 'selectAll' }[k];
      if (typing && nativeCmd) { if (host && host.nativeEdit) host.nativeEdit(nativeCmd); else document.execCommand(nativeCmd); return; }
      const app = GP.app; if (!app) return;
      if (document.querySelector('.modal-back') && nativeCmd) return;
      if (app.actions[k]) app.run(k);
  };
})();
