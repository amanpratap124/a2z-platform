/* Guava PDF - core utilities, settings and event bus. A2Z Millwork internal software. */
(function () {
  'use strict';
  const GP = window.GP = window.GP || {};
  GP.VERSION = '1.0.0';
  // the desktop shell (Electron, electron/preload.js) gives native file dialogs and saving in place
  GP.host = window.gpHost || null;

  // ---- settings (kept in localStorage) ----
  const PREFIX = 'guava.';
  GP.settings = {
    get(key, def) {
      try {
        const v = localStorage.getItem(PREFIX + key);
        return v === null ? def : JSON.parse(v);
      } catch (e) { return def; }
    },
    set(key, val) {
      try { localStorage.setItem(PREFIX + key, JSON.stringify(val)); } catch (e) { /* private mode */ }
    },
    remove(key) { try { localStorage.removeItem(PREFIX + key); } catch (e) { } },
  };

  // ---- event bus ----
  const listeners = {};
  GP.on = (ev, fn) => { (listeners[ev] = listeners[ev] || []).push(fn); };
  GP.off = (ev, fn) => { if (listeners[ev]) listeners[ev] = listeners[ev].filter(f => f !== fn); };
  GP.emit = (ev, ...args) => { (listeners[ev] || []).forEach(fn => { try { fn(...args); } catch (e) { console.error(e); } }); };

  // ---- helpers ----
  GP.uid = () => 'gp' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  GP.clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  GP.esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  GP.dist = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);
  GP.hexToRgb = hex => {
    if (!hex) return null;
    const h = hex.replace('#', '');
    const n = parseInt(h.length === 3 ? h.split('').map(c => c + c).join('') : h, 16);
    return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
  };
  GP.rgbToHex = rgb => {
    if (!rgb || rgb.length < 3) return null;
    return '#' + rgb.slice(0, 3).map(v => Math.round(GP.clamp(v, 0, 1) * 255).toString(16).padStart(2, '0')).join('');
  };
  GP.bboxOf = pts => {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const p of pts) { x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]); }
    return [x0, y0, x1, y1];
  };
  GP.normRect = r => [Math.min(r[0], r[2]), Math.min(r[1], r[3]), Math.max(r[0], r[2]), Math.max(r[1], r[3])];
  GP.rectUnion = (a, b) => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])];
  GP.rectContains = (r, p, pad = 0) => p[0] >= r[0] - pad && p[0] <= r[2] + pad && p[1] >= r[1] - pad && p[1] <= r[3] + pad;
  GP.rectsIntersect = (a, b) => a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3];
  GP.segDist = (p, a, b) => {
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const L = dx * dx + dy * dy;
    let t = L ? ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L : 0;
    t = GP.clamp(t, 0, 1);
    return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
  };
  GP.pointInPoly = (p, pts) => {
    let inside = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const [xi, yi] = pts[i], [xj, yj] = pts[j];
      if (((yi > p[1]) !== (yj > p[1])) && (p[0] < (xj - xi) * (p[1] - yi) / (yj - yi) + xi)) inside = !inside;
    }
    return inside;
  };
  GP.download = (data, name, type = 'application/octet-stream') => {
    const blob = data instanceof Blob ? data : new Blob([data], { type });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
  };
  /** The SVG filters that make lines heavier (gp-lwp1..3) or thinner (gp-lwm1..2) on screen: dark
   *  lines on a light sheet spread (erode keeps the darkest neighbour) or shrink (dilate). */
  GP.lineWeightFilters = function (doc = document) {
    if (doc.getElementById('gp-lw-defs')) return;
    const r = { p1: 0.6, p2: 1.1, p3: 1.7, m1: 0.45, m2: 0.8 };
    const svg = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.id = 'gp-lw-defs'; svg.setAttribute('width', '0'); svg.setAttribute('height', '0'); svg.style.position = 'absolute';
    svg.innerHTML = Object.entries(r).map(([k, v]) => `<filter id="gp-lw${k}" x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB"><feMorphology operator="${k[0] === 'p' ? 'erode' : 'dilate'}" radius="${v}"/></filter>`).join('');
    doc.body.appendChild(svg);
  };
  GP.pickFiles = (accept, multiple = false) => new Promise(resolve => {
    const inp = document.createElement('input');
    inp.type = 'file';
    inp.accept = accept || '';
    inp.multiple = multiple;
    inp.style.display = 'none';
    document.body.appendChild(inp);
    inp.onchange = () => { resolve(Array.from(inp.files || [])); inp.remove(); };
    inp.addEventListener('cancel', () => { resolve([]); inp.remove(); });          // closed without choosing: nothing, rather than waiting forever
    inp.click();
  });
  GP.readFile = file => new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(new Uint8Array(r.result));
    r.onerror = rej;
    r.readAsArrayBuffer(file);
  });
  GP.readDataURL = file => new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(r.result);
    r.onerror = rej;
    r.readAsDataURL(file);
  });
  GP.dataURLtoBytes = url => {
    const b = atob(url.split(',')[1]);
    const out = new Uint8Array(b.length);
    for (let i = 0; i < b.length; i++) out[i] = b.charCodeAt(i);
    return out;
  };
  GP.loadScript = src => new Promise((res, rej) => {
    if (document.querySelector(`script[data-src="${src}"]`)) return res();
    const s = document.createElement('script');
    s.src = src; s.dataset.src = src;
    s.onload = res; s.onerror = () => rej(new Error('Could not load ' + src + ' (needs an internet connection)'));
    document.head.appendChild(s);
  });
  GP.today = () => {
    const fmt = GP.settings.get('date_format', 'MM/DD/YYYY');
    const d = new Date();
    const p = n => String(n).padStart(2, '0');
    return fmt.replace('YYYY', d.getFullYear()).replace('MM', p(d.getMonth() + 1)).replace('DD', p(d.getDate()));
  };
  GP.pdfDate = (d = new Date()) => {
    const p = n => String(n).padStart(2, '0');
    return `D:${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
  };
  GP.author = () => GP.settings.get('author', '') || 'User';
  GP.debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
  GP.basename = n => String(n || '').replace(/\.pdf$/i, '');
})();
