/* Studio live: seeing each other work.
 *
 * In a session, markups already appear for everyone as they are made. This is the rest of being in
 * the same room: everyone's pointer moving on the sheet with their name beside it, who is on which
 * page, what each person has picked, and a way to follow somebody so your view goes where theirs
 * goes. It also keeps two people from dragging the same markup at once - while someone is moving or
 * reshaping one, it is held for them, and the others are told who has it.
 *
 * None of this is kept: it is where people are right now, passed straight between them, never
 * written into the drawing, the saved PDF or the session record. */
(function () {
  'use strict';
  const GP = window.GP, tr = GP.tr;
  const LV = GP.studioLive = {};
  const S = () => GP.settings;
  const NS = 'http://www.w3.org/2000/svg';
  const link = () => GP.studio && GP.studio.link;

  LV.on = () => S().get('studio_cursors', true);
  LV.setOn = function (v) {
    S().set('studio_cursors', !!v);
    if (v) LV.tell(); else LV.post(null);
    LV.paintAll(); GP.studio.refresh();
  };
  LV.showViews = () => S().get('studio_views', false);
  LV.setShowViews = v => { S().set('studio_views', !!v); LV.paintAll(); GP.studio.refresh(); };

  /** Everyone else in the session who is doing something, as {who, name, color, p}. */
  LV.others = function () {
    const L = link();
    if (!L || !L.presence) return [];
    const by = new Map((L.members || []).map(m => [m.id, m]));
    const out = [];
    for (const [id, p] of L.presence) {
      if (!p || id === L.member.id) continue;
      const m = by.get(id) || {};
      out.push({ who: id, name: m.name || tr('Someone'), color: m.color || '#8a8f98', p });
    }
    return out;
  };
  /** Who is holding that markup right now, if anybody. */
  LV.lockedBy = function (markupId) {
    for (const o of LV.others()) if (o.p.editing && o.p.editing.indexOf(markupId) >= 0) return o;
    return null;
  };
  /** Everything anybody else is dragging right now, as id -> their name. */
  LV.held = function () {
    const out = new Map();
    for (const o of LV.others()) for (const id of (o.p.editing || [])) out.set(id, o.name);
    return out;
  };
  /** Refuse an edit somebody else is in the middle of. True when the markups are free. */
  LV.mayEdit = function (app, markups) {
    if (!link()) return true;
    const held = LV.held();
    if (!held.size) return true;
    for (const m of (markups || [])) {
      const who = held.get(m.id);
      if (who) { app.status(tr('{who} is working on that markup - it is held until they let go').replace('{who}', who)); return false; }
    }
    return true;
  };

  // ---------------------------------------------------------------- telling the others where I am
  let sendT = 0, pending = null, pending_set = false, lastJSON = '';
  LV.post = function (p) {
    const L = link();
    if (!L || L.ended || L.closed) return;
    const j = JSON.stringify(p);
    if (j === lastJSON) return;
    pending = p; pending_set = true;
    if (sendT) return;
    sendT = setTimeout(() => {
      sendT = 0;
      if (!pending_set) return;
      const q = pending; pending = null; pending_set = false;
      lastJSON = JSON.stringify(q);
      L.post('/presence', { p: q }).catch(() => { lastJSON = ''; });
    }, 70);
  };
  /** What I am doing, for the others: page, pointer, what is on screen, what I have picked. */
  LV.mine = function () {
    const app = GP.app, L = link();
    if (!app || !L || !LV.on()) return null;
    const v = app.view();
    if (!v) return null;
    const n = L.docs.indexOf(v.doc);
    if (n < 0) return null;
    const i = v.currentPage(), pg = v.pages[i];
    const p = { doc: n, page: i, tool: app.tool || 'select' };
    if (LV.at && LV.at.page === i) p.pt = [Math.round(LV.at.pt[0] * 10) / 10, Math.round(LV.at.pt[1] * 10) / 10];
    if (pg) {
      const a = v.viewToPage(pg, v.el.scrollLeft, v.el.scrollTop);
      const b = v.viewToPage(pg, v.el.scrollLeft + v.el.clientWidth, v.el.scrollTop + v.el.clientHeight);
      p.view = [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])].map(x => Math.round(x));
    }
    // the ids straight from the selection: with thousands picked, looking each markup up here would
    // cost more than the message is worth
    if (v.selection && v.selection.size) { const ids = []; for (const id of v.selection) { if (ids.length >= 60) break; ids.push(id); } p.sel = ids; }
    if (LV.editing && LV.editing.length) p.editing = LV.editing.slice(0, 60);
    return p;
  };
  LV.tell = () => { const p = LV.mine(); if (p) LV.post(p); };
  /** Hold the markups being dragged, so nobody else moves them at the same time. */
  LV.holding = function (ids) {
    if (!link()) return;
    LV.editing = ids && ids.length ? ids.slice() : null;
    LV.tell();
  };

  // ---------------------------------------------------------------- following along
  LV.attach = function (app) {
    if (LV._on) return;
    LV._on = true;
    LV.at = null; LV.editing = null; LV.follow = null; lastJSON = '';
    LV._move = e => {
      const v = app.view(); if (!v) return;
      const r = v.el.getBoundingClientRect();
      const x = e.clientX - r.left, y = e.clientY - r.top;
      const inside = x >= 0 && y >= 0 && x < v.el.clientWidth && y < v.el.clientHeight;
      const at = inside ? v.pageAtClient(x, y) : null;
      LV.at = at && at.page === v.currentPage() ? at : null;
      LV.tell();
    };
    LV._out = () => { LV.at = null; LV.tell(); };
    LV._paged = () => { LV.tell(); LV.paintAll(); };
    LV._sel = () => { LV.tell(); LV.paintAll(); };
    LV._doc = () => LV.paintAll();          // their selection outlines follow the markups themselves
    LV._scrolled = () => {
      LV.paintAll();
      if (LV._st) return;
      LV._st = setTimeout(() => { LV._st = 0; LV.tell(); }, 250);
    };
    document.addEventListener('pointermove', LV._move, true);
    document.addEventListener('pointerleave', LV._out, true);
    document.addEventListener('scroll', LV.paintAll, true);
    GP.on('page-changed', LV._paged);
    GP.on('zoom-changed', LV._paged);
    GP.on('selection-changed', LV._sel);
    GP.on('doc-changed', LV._doc);
    GP.on('view-scrolled', LV._scrolled);
    LV.tell();
  };
  LV.detach = function () {
    if (!LV._on) return;
    LV._on = false;
    document.removeEventListener('pointermove', LV._move, true);
    document.removeEventListener('pointerleave', LV._out, true);
    document.removeEventListener('scroll', LV.paintAll, true);
    GP.off('page-changed', LV._paged);
    GP.off('zoom-changed', LV._paged);
    GP.off('selection-changed', LV._sel);
    GP.off('doc-changed', LV._doc);
    GP.off('view-scrolled', LV._scrolled);
    LV.at = null; LV.editing = null; LV.follow = null; lastJSON = '';
    clearTimeout(sendT); sendT = 0; pending = null; pending_set = false;
    (GP.app ? GP.app.allViews() : []).forEach(v => { if (v._live) { v._live.svg.remove(); v._live = null; } });
  };
  /** A presence message from the server. */
  LV.got = function (L, who, p) {
    L.presence = L.presence || new Map();
    if (p) L.presence.set(who, p); else L.presence.delete(who);
    if (LV.follow === who) { if (p) LV.followNow(p); else LV.stopFollow(); }
    LV.paintAll();
    GP.studio.refresh(true);
  };

  // ---------------------------------------------------------------- drawing them on the sheet
  function layer(v) {
    if (v._live && v._live.svg.isConnected) return v._live;
    const svg = (v.el.ownerDocument || document).createElementNS(NS, 'svg');
    svg.setAttribute('class', 'gp-live');
    (v.el.ownerDocument || document).body.appendChild(svg);
    v._live = { svg, raf: 0 };
    return v._live;
  }
  LV.paintAll = function () {
    const app = GP.app; if (!app) return;
    for (const v of app.allViews()) LV.paint(v);
  };
  LV.paint = function (v) {
    if (!v) return;
    if (!link() || !LV.on() || v._dead) { if (v._live) v._live.svg.style.display = 'none'; return; }
    const lay = layer(v);
    if (lay.raf) return;
    lay.raf = (v.win || window).requestAnimationFrame(() => { lay.raf = 0; draw(v, lay); });
  };
  function draw(v, lay) {
    const L = link(), svg = lay.svg;
    if (!L || v._dead) { svg.style.display = 'none'; return; }
    const n = L.docs.indexOf(v.doc);
    const vis = v.el.clientWidth > 0 && v.el.clientHeight > 0;
    const list = (n < 0 || !vis) ? [] : LV.others().filter(o => o.p.doc === n && o.p.page != null);
    const r = v.el.getBoundingClientRect();
    const w = Math.min(r.width, v.el.clientWidth), h = Math.min(r.height, v.el.clientHeight);
    Object.assign(svg.style, { left: r.left + 'px', top: r.top + 'px', width: w + 'px', height: h + 'px', display: list.length ? 'block' : 'none' });
    svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
    if (!list.length) { svg.innerHTML = ''; return; }
    const esc = GP.esc;
    let out = '';
    for (const o of list) {
      const pg = v.pages[o.p.page];
      if (!pg || (v.single && pg.i !== v.cur)) continue;
      const toView = q => { const s = v.pageToView(pg, q); return [s[0] - v.el.scrollLeft, s[1] - v.el.scrollTop]; };
      for (const id of (o.p.sel || [])) {                                   // what they have picked
        const m = v.doc.find(id); if (!m || m.page !== o.p.page) continue;
        const b = GP.annotations.bbox(m), a = toView([b[0], b[1]]), c = toView([b[2], b[3]]);
        const held = (o.p.editing || []).indexOf(id) >= 0;
        out += `<rect class="lv-sel${held ? ' held' : ''}" x="${Math.min(a[0], c[0]).toFixed(1)}" y="${Math.min(a[1], c[1]).toFixed(1)}" width="${Math.abs(c[0] - a[0]).toFixed(1)}" height="${Math.abs(c[1] - a[1]).toFixed(1)}" stroke="${esc(o.color)}"/>`;
      }
      if (LV.showViews() && o.p.view) {                                     // where they are looking
        const a = toView([o.p.view[0], o.p.view[1]]), c = toView([o.p.view[2], o.p.view[3]]);
        out += `<rect class="lv-view" x="${Math.min(a[0], c[0]).toFixed(1)}" y="${Math.min(a[1], c[1]).toFixed(1)}" width="${Math.abs(c[0] - a[0]).toFixed(1)}" height="${Math.abs(c[1] - a[1]).toFixed(1)}" stroke="${esc(o.color)}"/>`;
      }
      if (o.p.pt) {                                                         // their pointer, named
        const q = toView(o.p.pt);
        if (q[0] > -40 && q[1] > -40 && q[0] < w + 40 && q[1] < h + 40) {
          const tw = Math.max(26, Math.round(GP.annotations.textWidth(o.name, 10)) + 12);
          out += `<g class="lv-cur" transform="translate(${q[0].toFixed(1)},${q[1].toFixed(1)})">`
            + `<path d="M0 0L0 15L4.2 11.2L7 17.4L10 16L7.2 9.9L12.6 9.6Z" fill="${esc(o.color)}" stroke="#fff" stroke-width="1.1"/>`
            + `<rect x="12" y="13" rx="3" width="${tw}" height="15" fill="${esc(o.color)}"/>`
            + `<text x="${12 + tw / 2}" y="24" text-anchor="middle" fill="#fff" font-size="10">${esc(o.name)}</text></g>`;
        }
      }
    }
    svg.innerHTML = out;
  }

  // ---------------------------------------------------------------- following somebody
  LV.followWho = function (who) {
    const L = link(); if (!L) return;
    if (LV.follow === who) return LV.stopFollow();
    LV.follow = who;
    const o = LV.others().find(x => x.who === who);
    GP.app.status(o ? tr('Following {who}. Scroll or click to stop.').replace('{who}', o.name) : tr('Waiting for them to move...'));
    if (o) LV.followNow(o.p);
    if (!LV._fh) {
      LV._fh = () => { if (!LV._moving) LV.stopFollow(); };
      GP.app.allViews().forEach(v => { v.el.addEventListener('wheel', LV._fh, { passive: true }); v.el.addEventListener('pointerdown', LV._fh); });
    }
    GP.studio.refresh();
  };
  /** Pick somebody to follow from a list. */
  LV.followPick = async function (app) {
    if (!link()) return GP.dialogs.alert(tr('Start or join a session first.'), tr('Follow someone'));
    const list = LV.others();
    if (!list.length) return app.status(tr('Nobody else is on a sheet right now'));
    if (LV.follow) return LV.stopFollow();
    const r = await GP.dialogs.form(tr('Follow someone'), [
      { key: 'who', label: tr('Whose view to follow'), type: 'select', options: list.map(o => [o.who, o.name + ' \u00b7 ' + tr('page {n}').replace('{n}', (o.p.page || 0) + 1)]), value: list[0].who },
      { type: 'html', html: `<p class="hint">${GP.esc(tr('Your view goes where theirs goes. Scroll or click anywhere to stop.'))}</p>` },
    ], { noCustom: true, ok: tr('Follow') });
    if (r) LV.followWho(r.who);
  };
  LV.stopFollow = function () {
    if (!LV.follow) return;
    LV.follow = null;
    GP.app.status(tr('Stopped following'));
    GP.studio.refresh();
  };
  /** Put my view where theirs is. */
  LV.followNow = function (p) {
    const L = link(), app = GP.app;
    if (!L || !app || !p) return;
    const d = L.docs[p.doc]; if (!d) return;
    const k = app.docs.findIndex(x => x.doc === d);
    if (k >= 0 && k !== app.active) app.activate(k);
    const v = app.view(); if (!v || v.doc !== d) return;
    LV._moving = true;
    try {
      if (v.currentPage() !== p.page) v.gotoPage(p.page);
      const pg = v.pages[p.page];
      if (pg && p.view) {
        const want = p.view[2] - p.view[0];
        if (want > 1) {
          const z = GP.clamp(v.el.clientWidth / want, 0.05, 20);
          if (Math.abs(z / v.zoom - 1) > 0.08) v.setZoom(z);
        }
        const a = v.pageToView(v.pages[p.page], [p.view[0], p.view[1]]);
        v.el.scrollLeft = a[0]; v.el.scrollTop = a[1];
      }
    } finally { setTimeout(() => { LV._moving = false; }, 80); }
  };

  // ---------------------------------------------------------------- another sheet, mid-session
  const b64 = bytes => { let s = ''; const C = 0x8000; for (let k = 0; k < bytes.length; k += C) s += String.fromCharCode.apply(null, bytes.subarray(k, k + C)); return btoa(s); };
  LV.addDocs = async function (app) {
    const L = link();
    if (!L) return GP.dialogs.alert(tr('Start or join a session first.'), tr('Add a document to the session'));
    if (L.ended) return GP.dialogs.alert(tr('This session has ended.'), tr('Add a document to the session'));
    const spare = app.docs.map((d, k) => [k, d.doc]).filter(e => L.docs.indexOf(e[1]) < 0);
    if (!spare.length) return GP.dialogs.alert(tr('Everything open here is already in the session. Open another PDF first, then add it.'), tr('Add a document to the session'));
    const r = await GP.dialogs.form(tr('Add a document to the session'), [
      { key: 'which', label: tr('Document'), type: 'select', options: spare.map(e => [String(e[0]), e[1].name]), value: String(spare[0][0]) },
      { type: 'html', html: `<p class="hint">${GP.esc(tr('Everyone in the session gets a copy, and from then on the markups on it are shared like the rest.'))}</p>` },
    ], { noCustom: true, ok: tr('Add it') });
    if (!r) return;
    const d = app.docs[+r.which].doc;
    let res;
    try {
      res = await GP.dialogs.busy(tr('Sending {n}...').replace('{n}', d.name), () => L.post('/adddocs', { docs: [{ name: d.name, data: b64(d.toBytes()) }] }));
    } catch (e) {
      const why = /too big|413/i.test(String(e.message)) ? tr('The document is larger than this Studio server accepts.') : e.message;
      return GP.dialogs.alert(tr('Could not add it: {e}').replace('{e}', why), tr('Add a document to the session'));
    }
    const n = res && res.added && res.added.length ? res.added[0].n : -1;
    if (n >= 0) { L.attach(d, n); app.status(tr('{n} is in the session now').replace('{n}', d.name)); }
    GP.studio.refresh();
  };
  /** Somebody else added one: open it quietly so its markups are shared here too. */
  LV.gotDocs = async function (L, ev) {
    const app = GP.app;
    if (!app || !ev.added || !ev.added.length) return;
    if (ev.byId && ev.byId === L.member.id) return;             // mine: it is already here, waiting on the reply

    for (const a of ev.added) {
      if (L.docs[a.n]) continue;
      try {
        const bytes = new Uint8Array(await (await fetch(L.url('/docs/' + a.n))).arrayBuffer());
        const was = app.active;
        await app.openBytes(bytes, a.name);
        L.attach(app.doc(), a.n);
        if (was >= 0 && app.docs[was]) app.activate(was);
        GP.dialogs.toast(tr('{who} added {name} to the session').replace('{who}', ev.by || tr('Someone')).replace('{name}', a.name));
      } catch (e) { GP.dialogs.toast(tr('Could not open {name}: {e}').replace('{name}', a.name).replace('{e}', e.message)); }
    }
    GP.studio.refresh();
  };
})();
