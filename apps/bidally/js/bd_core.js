/* Bidally - core: namespace, helpers, formatting, settings, events and the router.
 * Bidally is A2Z Millwork's estimating platform: bid management, takeoff, estimating, documents,
 * proposals, revisions and vendors, with the Guava PDF engine underneath for every PDF. */
(function () {
  'use strict';
  const BD = window.BD = window.BD || {};
  BD.VERSION = '1.0.0';
  BD.NAME = 'Bidally';
  BD.host = window.gpHost || null;              // desktop shell (Electron preload), when there is one

  // ---------------------------------------------------------------- helpers
  BD.esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  BD.uid = (p = 'x') => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  BD.clone = o => JSON.parse(JSON.stringify(o));
  BD.num = v => { if (typeof v === 'number') return isFinite(v) ? v : 0; const n = parseFloat(String(v == null ? '' : v).replace(/[$,\s]/g, '')); return isFinite(n) ? n : 0; };
  BD.round = (v, d = 2) => { const f = Math.pow(10, d); return Math.round((+v || 0) * f) / f; };
  BD.sum = (arr, fn = x => x) => arr.reduce((t, x) => t + (+fn(x) || 0), 0);
  BD.groupBy = (arr, fn) => arr.reduce((m, x) => { const k = fn(x); (m[k] = m[k] || []).push(x); return m; }, {});
  BD.debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
  BD.sleep = ms => new Promise(r => setTimeout(r, ms));
  BD.nowIso = () => new Date().toISOString();
  BD.todayIso = () => new Date().toISOString().slice(0, 10);
  BD.cmp = (a, b) => String(a == null ? '' : a).localeCompare(String(b == null ? '' : b), undefined, { numeric: true, sensitivity: 'base' });

  // ---------------------------------------------------------------- formatting
  const cur = () => BD.settings.get('currency', 'USD');
  BD.fmt = {
    money(v, opts = {}) {
      const n = +v || 0;
      try { return n.toLocaleString(undefined, { style: 'currency', currency: cur(), minimumFractionDigits: opts.cents === false ? 0 : 2, maximumFractionDigits: opts.cents === false ? 0 : 2 }); }
      catch (e) { return '$' + n.toFixed(2); }
    },
    k(v) { const n = +v || 0, a = Math.abs(n); return (n < 0 ? '-' : '') + (a >= 1e6 ? '$' + (a / 1e6).toFixed(a >= 1e7 ? 1 : 2) + 'M' : a >= 1e3 ? '$' + (a / 1e3).toFixed(a >= 1e5 ? 0 : 1) + 'K' : '$' + a.toFixed(0)); },
    num(v, d = 2) { const n = +v || 0; return n.toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: d }); },
    pct(v, d = 1) { return (+v || 0).toFixed(d).replace(/\.0+$/, '') + '%'; },
    date(iso) { if (!iso) return ''; const d = new Date(iso.length <= 10 ? iso + 'T00:00:00' : iso); return isNaN(d) ? String(iso) : d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }); },
    dateTime(iso) { if (!iso) return ''; const d = new Date(iso); return isNaN(d) ? String(iso) : d.toLocaleString(undefined, { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }); },
    ago(iso) {
      if (!iso) return ''; const s = (Date.now() - new Date(iso).getTime()) / 1000;
      if (s < 60) return 'just now'; if (s < 3600) return Math.floor(s / 60) + ' min ago'; if (s < 86400) return Math.floor(s / 3600) + ' h ago';
      if (s < 86400 * 30) return Math.floor(s / 86400) + ' d ago'; return BD.fmt.date(iso);
    },
    bytes(n) { n = +n || 0; return n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : n > 1024 ? Math.round(n / 1024) + ' KB' : n + ' B'; },
  };
  /** Whole days from today to a date (negative: past). */
  BD.daysUntil = iso => {
    if (!iso) return null;
    const d = new Date(iso.length <= 10 ? iso + 'T23:59:00' : iso);
    if (isNaN(d)) return null;
    const t0 = new Date(); t0.setHours(0, 0, 0, 0);
    const d0 = new Date(d); d0.setHours(0, 0, 0, 0);
    return Math.round((d0 - t0) / 86400000);
  };
  BD.dueLabel = iso => {
    const n = BD.daysUntil(iso);
    if (n == null) return '';
    if (n < 0) return Math.abs(n) + 'd overdue';
    if (n === 0) return 'Due today';
    if (n === 1) return 'Due tomorrow';
    return 'Due in ' + n + 'd';
  };

  // ---------------------------------------------------------------- settings
  const PREFIX = 'bidally.';
  BD.settings = {
    get(k, def) { try { const v = localStorage.getItem(PREFIX + k); return v === null ? def : JSON.parse(v); } catch (e) { return def; } },
    set(k, v) { try { localStorage.setItem(PREFIX + k, JSON.stringify(v)); } catch (e) { } BD.emit('settings', k, v); },
  };

  // ---------------------------------------------------------------- events
  const L = {};
  BD.on = (ev, fn) => { (L[ev] = L[ev] || []).push(fn); return () => BD.off(ev, fn); };
  BD.off = (ev, fn) => { if (L[ev]) L[ev] = L[ev].filter(f => f !== fn); };
  BD.emit = (ev, ...a) => { (L[ev] || []).slice().forEach(fn => { try { fn(...a); } catch (e) { console.error(ev, e); } }); };

  // ---------------------------------------------------------------- bytes
  BD.b64 = u8 => { let s = ''; const CH = 0x8000; for (let i = 0; i < u8.length; i += CH) s += String.fromCharCode.apply(null, u8.subarray(i, i + CH)); return btoa(s); };
  BD.unb64 = s => { const b = atob(s); const u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; };
  BD.readFile = f => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(new Uint8Array(r.result)); r.onerror = rej; r.readAsArrayBuffer(f); });
  BD.download = (data, name, type = 'application/octet-stream') => {
    if (BD.host && BD.host.saveFile && !(data instanceof Blob)) {
      const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data;
      return BD.host.saveFile(bytes, null, name).catch(() => null);
    }
    const blob = data instanceof Blob ? data : new Blob([data], { type });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
  };
  BD.pickFiles = (accept, multiple = true) => new Promise(resolve => {
    const inp = document.createElement('input'); inp.type = 'file'; inp.accept = accept || ''; inp.multiple = multiple; inp.style.display = 'none';
    document.body.appendChild(inp);
    inp.onchange = () => { resolve(Array.from(inp.files || [])); inp.remove(); };
    inp.addEventListener('cancel', () => { resolve([]); inp.remove(); });
    inp.click();
  });
  BD.csv = rows => rows.map(r => r.map(c => { const s = String(c == null ? '' : c); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }).join(',')).join('\r\n');
  BD.parseCsv = text => {
    const rows = []; let row = [], f = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) { if (c === '"' && text[i + 1] === '"') { f += '"'; i++; } else if (c === '"') q = false; else f += c; }
      else if (c === '"' && f === '') q = true;          // a quote opens a quoted field only at its start (5/8" stays text)
      else if (c === ',') { row.push(f); f = ''; }
      else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(f); rows.push(row); row = []; f = ''; }
      else f += c;
    }
    if (f !== '' || row.length) { row.push(f); rows.push(row); }
    return rows.filter(r => r.some(c => String(c).trim() !== ''));
  };

  // ---------------------------------------------------------------- the router (#/path/parts)
  BD.routes = {};
  BD.route = (name, fn) => { BD.routes[name] = fn; };
  BD.go = (hash) => { if (location.hash === hash) BD.emit('route'); else location.hash = hash; };
  BD.currentRoute = () => {
    const parts = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean).map(decodeURIComponent);
    return { parts, name: parts[0] || 'home' };
  };
  window.addEventListener('hashchange', () => BD.emit('route'));

  BD.user = () => (BD.license && BD.license.name) || BD.settings.get('user_name', 'Estimator');
})();
