/* Bidally - interface kit: dialogs, forms, toasts, menus, tables, drop zones and icons. */
(function () {
  'use strict';
  const BD = window.BD, esc = BD.esc;
  const UI = BD.ui = {};

  // ---------------------------------------------------------------- icons (one line set, 24 px grid)
  const P = {
    home: 'M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z',
    bids: 'M4 5h16v4H4zM4 11h10v4H4zM4 17h7v3H4z',
    docs: 'M6 3h8l4 4v14H6zM14 3v4h4M9 12h6M9 16h6',
    takeoff: 'M4 20L20 4M4 20h5M4 20v-5M14 4h6v6',
    estimate: 'M5 3h14v18H5zM8 7h8M8 11h2M12 11h2M16 11h0M8 15h2M12 15h2M8 18h8',
    proposal: 'M6 3h12v18H6zM9 8h6M9 12h6M9 16h3',
    vendors: 'M8 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM2 20c0-3 3-5 6-5s6 2 6 5M17 11a2.5 2.5 0 1 0 0-5M16 15c3 0 6 2 6 5',
    library: 'M4 4h4v16H4zM10 4h4v16h-4zM16 5l4 1-3 14-4-1z',
    settings: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.6 1.6 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.6 1.6 0 0 0-2.6 1.1V21a2 2 0 1 1-4 0v-.1A1.6 1.6 0 0 0 7.6 19.4l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1A1.6 1.6 0 0 0 3.6 14H3a2 2 0 1 1 0-4h.1A1.6 1.6 0 0 0 4.6 7.6l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1A1.6 1.6 0 0 0 10 3.6V3a2 2 0 1 1 4 0v.1a1.6 1.6 0 0 0 2.6 1.1l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1A1.6 1.6 0 0 0 20.4 10H21a2 2 0 1 1 0 4h-.1a1.6 1.6 0 0 0-1.5 1z',
    plus: 'M12 5v14M5 12h14', search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM21 21l-5-5', close: 'M6 6l12 12M18 6L6 18',
    upload: 'M12 16V4M7 9l5-5 5 5M4 20h16', download: 'M12 4v12M7 11l5 5 5-5M4 20h16', ai: 'M12 3l1.8 4.6L18 9l-4.2 1.4L12 15l-1.8-4.6L6 9l4.2-1.4zM18 15l.8 2.2L21 18l-2.2.8L18 21l-.8-2.2L15 18l2.2-.8z',
    check: 'M5 12l5 5L20 7', warn: 'M12 3l10 18H2zM12 10v5M12 18v.5', clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3 2',
    calendar: 'M4 6h16v15H4zM4 10h16M8 3v5M16 3v5', folder: 'M3 6h6l2 2h10v12H3z', file: 'M6 3h8l4 4v14H6zM14 3v4h4',
    revision: 'M4 12a8 8 0 0 1 14-5.3M20 12a8 8 0 0 1-14 5.3M18 3v4h-4M6 21v-4h4', compare: 'M4 5h7v14H4zM13 5h7v14h-7M7.5 9v6M16.5 9v6',
    linear: 'M4 18L18 4M4 18l2-6M4 18l6-2', area: 'M4 6l8-3 8 5-2 11-12 1z', count: 'M7 7h.01M17 7h.01M7 17h.01M17 17h.01M12 12h.01', volume: 'M4 8l8-4 8 4v8l-8 4-8-4zM4 8l8 4 8-4M12 12v8', each: 'M5 5h14v14H5z',
    trash: 'M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14', edit: 'M4 20h4L19 9l-4-4L4 16zM14 6l4 4', copy: 'M8 8h12v12H8zM4 16V4h12',
    mail: 'M3 5h18v14H3zM3 6l9 7 9-7', lock: 'M6 11h12v10H6zM8 11V7a4 4 0 0 1 8 0v4', unlock: 'M6 11h12v10H6zM8 11V7a4 4 0 0 1 7.5-2',
    shield: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z', chart: 'M4 20V10M10 20V4M16 20v-7M22 20H2', list: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01',
    board: 'M3 4h5v16H3zM10 4h5v10h-5zM17 4h4v13h-4z', play: 'M7 4l13 8-13 8z', eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
    star: 'M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.5 2.9 1-6.1L3.2 9.5l6.1-.9z', send: 'M3 11l18-8-8 18-2-8z', link: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1',
    apps: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z', chat: 'M4 5h16v11H9l-5 4zM8 9h8M8 12h5', cloud: 'M7 18a4 4 0 0 1-.6-8A6 6 0 0 1 18 9a4.5 4.5 0 0 1-.5 9zM12 11v5M9.5 13.5L12 11l2.5 2.5',
    ledger: 'M5 3h12a2 2 0 0 1 2 2v16H7a2 2 0 0 1-2-2zM5 17a2 2 0 0 1 2-2h12M9 7h6M9 10h4', plug: 'M9 2v5M15 2v5M6 7h12v4a6 6 0 0 1-12 0zM12 17v5',
    chevron: 'M9 6l6 6-6 6', back: 'M15 6l-6 6 6 6', more: 'M5 12h.01M12 12h.01M19 12h.01', filter: 'M3 5h18l-7 8v6l-4 2v-8z', layers: 'M12 3l9 5-9 5-9-5zM3 13l9 5 9-5', info: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 11v6M12 7.5v.5',
  };
  UI.icon = (name, size = 18, cls = '') => `<svg class="ic ${cls}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${P[name] || P.file}"/></svg>`;

  // ---------------------------------------------------------------- DOM
  UI.h = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };
  UI.qs = (root, sel) => root.querySelector(sel);
  UI.qsa = (root, sel) => Array.from(root.querySelectorAll(sel));
  /** Click handlers by data-act="name" inside root: UI.acts(root, {name(el, ev) {...}}) */
  UI.acts = (root, map) => {
    // one listener per element; a later call replaces the handlers (screens re-use #main and the bid header)
    root._acts = map;
    if (root._actsOn) return;
    root._actsOn = true;
    root.addEventListener('click', ev => {
      const el = ev.target.closest('[data-act]');
      if (!el || !root.contains(el)) return;
      const fn = root._acts && root._acts[el.dataset.act];
      if (fn) { ev.preventDefault(); fn(el, ev); }
    });
  };
  UI.pill = (text, tone = '') => `<span class="pill ${tone}">${esc(text)}</span>`;
  UI.empty = (icon, title, text, actions = '') => `<div class="empty">${UI.icon(icon, 34)}<h3>${esc(title)}</h3><p>${esc(text)}</p>${actions}</div>`;

  // ---------------------------------------------------------------- toasts
  UI.toast = (msg, tone = '', ms = 3200) => {
    let box = document.getElementById('toasts');
    if (!box) { box = document.createElement('div'); box.id = 'toasts'; document.body.appendChild(box); }
    const t = UI.h(`<div class="toast ${tone}">${esc(msg)}</div>`);
    box.appendChild(t);
    setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 400); }, ms);
  };

  // ---------------------------------------------------------------- modal dialogs
  UI.modal = ({ title, body, wide, actions = [], onClose, cls = '' }) => {
    const back = UI.h(`<div class="modal-back"><div class="modal ${wide ? 'wide' : ''} ${cls}" role="dialog" aria-label="${esc(title)}">
      <div class="modal-head"><h2>${esc(title)}</h2><button class="icon-btn" data-x title="Close">${UI.icon('close', 18)}</button></div>
      <div class="modal-body"></div><div class="modal-foot"></div></div></div>`);
    const bodyEl = back.querySelector('.modal-body');
    if (typeof body === 'string') bodyEl.innerHTML = body; else if (body) bodyEl.appendChild(body);
    const foot = back.querySelector('.modal-foot');
    const close = (v) => { back.remove(); document.removeEventListener('keydown', key); onClose && onClose(v); };
    actions.forEach(a => {
      const b = UI.h(`<button class="btn ${a.primary ? 'primary' : ''} ${a.danger ? 'danger' : ''}">${esc(a.label)}</button>`);
      b.onclick = async () => { if (a.fn) { const r = await a.fn(bodyEl, b); if (r === false) return; } close(a.value); };
      foot.appendChild(b);
    });
    if (!actions.length) foot.remove();
    back.querySelector('[data-x]').onclick = () => close(null);
    back.addEventListener('mousedown', e => { if (e.target === back) close(null); });
    const key = e => { if (e.key === 'Escape') close(null); };
    document.addEventListener('keydown', key);
    document.body.appendChild(back);
    setTimeout(() => { if (bodyEl.contains(document.activeElement)) return; const f = bodyEl.querySelector('input:not([type=hidden]):not([readonly]),select,textarea'); if (f) f.focus(); }, 30);
    return { el: back, body: bodyEl, close };
  };
  UI.confirm = (title, text, { ok = 'OK', danger = false } = {}) => new Promise(res => {
    UI.modal({ title, body: `<p>${esc(text)}</p>`, actions: [{ label: 'Cancel', value: false }, { label: ok, primary: !danger, danger, value: true }], onClose: v => res(!!v) });
  });

  /** A form in a dialog. fields: [{key,label,type,value,options,required,placeholder,help,full,step}] -> values or null. */
  UI.form = (title, fields, { ok = 'Save', wide = false, intro = '' } = {}) => new Promise(res => {
    const body = UI.h(`<form class="form grid2" autocomplete="off">${intro ? `<p class="intro full">${esc(intro)}</p>` : ''}${fields.map(UI.field).join('')}</form>`);
    body.addEventListener('submit', e => e.preventDefault());
    let done = false;
    UI.modal({
      title, body, wide,
      actions: [{ label: 'Cancel', value: null }, {
        label: ok, primary: true, fn: (b) => {
          const v = UI.formValues(b, fields);
          const miss = fields.find(f => f.required && (v[f.key] === '' || v[f.key] == null));
          if (miss) { UI.toast(miss.label + ' is required', 'warn'); const el = b.querySelector(`[name="${miss.key}"]`); el && el.focus(); return false; }
          done = true; res(v);
        },
      }],
      onClose: () => { if (!done) res(null); },
    });
  });
  UI.field = f => {
    const id = 'f_' + f.key, v = f.value == null ? '' : f.value, req = f.required ? ' <i class="req">*</i>' : '';
    const lab = `<label for="${id}">${esc(f.label)}${req}</label>`;
    const help = f.help ? `<small>${esc(f.help)}</small>` : '';
    const cls = 'fld' + (f.full || f.type === 'textarea' ? ' full' : '');
    if (f.type === 'select') return `<div class="${cls}">${lab}<select id="${id}" name="${f.key}">${f.options.map(o => { const [val, txt] = Array.isArray(o) ? o : [o, o]; return `<option value="${esc(val)}"${String(val) === String(v) ? ' selected' : ''}>${esc(txt)}</option>`; }).join('')}</select>${help}</div>`;
    if (f.type === 'textarea') return `<div class="${cls}">${lab}<textarea id="${id}" name="${f.key}" rows="${f.rows || 4}" placeholder="${esc(f.placeholder || '')}">${esc(v)}</textarea>${help}</div>`;
    if (f.type === 'checkbox') return `<div class="${cls} chk"><label><input type="checkbox" id="${id}" name="${f.key}"${v ? ' checked' : ''}> ${esc(f.label)}</label>${help}</div>`;
    if (f.type === 'checks') return `<div class="${cls} full">${lab}<div class="checks">${f.options.map(o => { const [val, txt] = Array.isArray(o) ? o : [o, o]; return `<label><input type="checkbox" name="${f.key}" value="${esc(val)}"${(v || []).includes(val) ? ' checked' : ''}> ${esc(txt)}</label>`; }).join('')}</div>${help}</div>`;
    if (f.type === 'color') return `<div class="${cls}">${lab}<input type="color" id="${id}" name="${f.key}" value="${esc(v || '#d00000')}">${help}</div>`;
    return `<div class="${cls}">${lab}<input id="${id}" name="${f.key}" type="${f.type || 'text'}" value="${esc(v)}" placeholder="${esc(f.placeholder || '')}"${f.step ? ` step="${f.step}"` : ''}${f.list ? ` list="${id}_l"` : ''}>${f.list ? `<datalist id="${id}_l">${f.list.map(o => `<option value="${esc(o)}">`).join('')}</datalist>` : ''}${help}</div>`;
  };
  UI.formValues = (root, fields) => {
    const v = {};
    for (const f of fields) {
      if (f.type === 'checks') { v[f.key] = UI.qsa(root, `[name="${f.key}"]:checked`).map(x => x.value); continue; }
      const el = root.querySelector(`[name="${f.key}"]`);
      if (!el) continue;
      if (f.type === 'checkbox') v[f.key] = el.checked;
      else if (f.type === 'number') v[f.key] = el.value === '' ? '' : +el.value;
      else v[f.key] = el.value.trim();
    }
    return v;
  };

  // ---------------------------------------------------------------- menus
  UI.menu = (anchor, items) => {
    UI.closeMenus();
    const m = UI.h(`<div class="menu" role="menu"></div>`);
    items.forEach(it => {
      if (it === '-') { m.appendChild(UI.h('<hr>')); return; }
      const b = UI.h(`<button role="menuitem" class="${it.danger ? 'danger' : ''}"${it.disabled ? ' disabled' : ''}>${it.icon ? UI.icon(it.icon, 16) : ''}<span>${esc(it.label)}</span></button>`);
      b.onclick = () => { UI.closeMenus(); it.fn && it.fn(); };
      m.appendChild(b);
    });
    document.body.appendChild(m);
    const r = anchor.getBoundingClientRect();
    m.style.left = Math.min(r.left, innerWidth - m.offsetWidth - 8) + 'px';
    m.style.top = (r.bottom + 4 + m.offsetHeight > innerHeight ? r.top - m.offsetHeight - 4 : r.bottom + 4) + 'px';
    setTimeout(() => document.addEventListener('mousedown', UI._menuAway = e => { if (!m.contains(e.target)) UI.closeMenus(); }), 0);
  };
  UI.closeMenus = () => { document.querySelectorAll('.menu').forEach(m => m.remove()); if (UI._menuAway) document.removeEventListener('mousedown', UI._menuAway); };

  // ---------------------------------------------------------------- tables
  /** A sortable table. cols: [{key,label,fmt(row)->html,num,width,sort(row)->value}], rows, opts {onRow(row,ev), empty, rowClass(row)} */
  UI.table = (cols, rows, opts = {}) => {
    const st = { key: opts.sortKey || null, dir: opts.sortDir || 1 };
    const wrap = UI.h(`<div class="tbl-wrap"><table class="tbl ${opts.cls || ''}"><thead></thead><tbody></tbody></table></div>`);
    const paint = () => {
      let list = rows.slice();
      if (st.key) { const c = cols.find(x => x.key === st.key); const g = c.sort || (r => r[c.key]); list.sort((a, b) => { const va = g(a), vb = g(b); return (typeof va === 'number' && typeof vb === 'number' ? va - vb : BD.cmp(va, vb)) * st.dir; }); }
      wrap.querySelector('thead').innerHTML = '<tr>' + cols.map(c => `<th data-k="${c.key}" class="${c.num ? 'num' : ''} ${st.key === c.key ? 'sorted' : ''}"${c.width ? ` style="width:${c.width}"` : ''}>${esc(c.label)}${st.key === c.key ? (st.dir > 0 ? ' ▲' : ' ▼') : ''}</th>`).join('') + '</tr>';
      const tb = wrap.querySelector('tbody');
      tb.innerHTML = list.length ? list.map((r, i) => `<tr data-i="${rows.indexOf(r)}" class="${opts.onRow ? 'click' : ''} ${opts.rowClass ? opts.rowClass(r) : ''}">` + cols.map(c => `<td class="${c.num ? 'num' : ''}">${c.fmt ? c.fmt(r) : esc(r[c.key])}</td>`).join('') + '</tr>').join('')
        : `<tr><td colspan="${cols.length}" class="none">${esc(opts.empty || 'Nothing here yet.')}</td></tr>`;
    };
    wrap.querySelector('thead').addEventListener('click', e => { const th = e.target.closest('th'); if (!th) return; const k = th.dataset.k; if (st.key === k) st.dir = -st.dir; else { st.key = k; st.dir = 1; } paint(); });
    if (opts.onRow) wrap.querySelector('tbody').addEventListener('click', e => { if (e.target.closest('button,a,input,select')) return; const tr = e.target.closest('tr[data-i]'); if (tr) opts.onRow(rows[+tr.dataset.i], e); });
    paint();
    wrap.repaint = (newRows) => { if (newRows) rows = newRows; paint(); };
    return wrap;
  };

  // ---------------------------------------------------------------- drop zones
  UI.dropZone = (el, onFiles) => {
    el.addEventListener('dragover', e => { e.preventDefault(); el.classList.add('drag'); });
    el.addEventListener('dragleave', e => { if (!el.contains(e.relatedTarget)) el.classList.remove('drag'); });
    el.addEventListener('drop', e => { e.preventDefault(); el.classList.remove('drag'); const fl = Array.from(e.dataTransfer.files || []); if (fl.length) onFiles(fl); });
  };

  /** A busy overlay with progress text: const b = UI.busy('Reading...'); b.set('...'); b.done(); */
  UI.busy = (text) => {
    const el = UI.h(`<div class="busy"><div class="spinner"></div><span>${esc(text)}</span></div>`);
    document.body.appendChild(el);
    return { set: t => { el.querySelector('span').textContent = t; }, done: () => el.remove() };
  };
})();
