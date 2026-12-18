/* Guava PDF inside Bidally.
 *
 * Bidally (the estimating platform) loads this copy of Guava PDF in a frame and uses it as its PDF
 * engine: for takeoff on screen, and out of sight for reading drawings, specs and quotes. This file
 * is the only addition to Guava PDF for that, and it does nothing when Guava PDF runs on its own.
 *
 *  - It runs before every other script, so the desktop shell's services (device ID, AI requests
 *    without browser limits, file saving) reach Guava through Bidally's window. Opening files from
 *    the operating system stays with Bidally, so a PDF double-clicked in Explorer is not opened twice.
 *  - It marks the page (html.gp-embed) so the frame shows only what takeoff needs: no title bar
 *    menus, no tab strip, no welcome page - Bidally provides those around it.
 *  - It starts Guava in its "Measure and takeoff" workspace.
 * The licence is the one the person signed in to Bidally with (the same signed key), so Guava's own
 * check passes without a second sign-in. */
(function () {
  'use strict';
  let parentBD = null;
  try { parentBD = window.parent && window.parent !== window && window.parent.BD ? window.parent.BD : null; } catch (e) { parentBD = null; }
  if (!parentBD) return;
  window.GP_EMBED = { host: parentBD, mode: new URLSearchParams(location.search).get('embed') || 'takeoff' };
  try {
    const ph = window.parent.gpHost;
    if (ph && !window.gpHost) {
      const keep = ['deviceId', 'deviceName', 'aiFetch', 'fetchBytes', 'saveFile', 'secretProtect', 'secretUnprotect', 'isDesktop', 'platform', 'studioHost', 'studioInfo', 'studioScan', 'studioStop'];
      const h = {};
      for (const k of keep) if (k in ph) h[k] = typeof ph[k] === 'function' ? ph[k].bind(ph) : ph[k];
      window.gpHost = h;
    }
  } catch (e) { /* no desktop shell: browser */ }
  try {
    localStorage.setItem('guava.workspace', JSON.stringify('takeoff'));
    localStorage.setItem('guava.ribbon_mode', JSON.stringify('ribbon'));
  } catch (e) { }
  document.documentElement.classList.add('gp-embed');
  const css = document.createElement('style');
  css.textContent = `
    html.gp-embed .menubar, html.gp-embed .tabbar, html.gp-embed .welcome { display: none !important; }
  `;
  document.head.appendChild(css);
})();
