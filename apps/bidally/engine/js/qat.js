/* Quick Access bar: a thin bar of the commands you use most, chosen by you.
 * - Add a command: right-click any toolbar button or menu item > Add to Quick Access bar, or use
 *   the bar's ⋯ button > Customize.
 * - Move the bar: drag it by its grip. Drop it near an edge of the window to dock it there (top,
 *   bottom, left or right) or anywhere else to leave it floating. It remembers where it was. */
(function () {
  'use strict';
  const GP = window.GP, tr = GP.tr;
  const DEFAULT = ['open', 'save', 'undo', 'redo', 'print', 'tool_select', 'tool_hand', 'tool_m_length', 'find', 'replace', 'split_v', 'popout'];
  const S = () => GP.settings;

  class QuickBar {
    /** cfg (for other bars built the same way, like the CAD toolbar): {key, defaults, name, cls,
     *  icons, pos, show}. Items may include '|' (a separator). */
    constructor(app, cfg = {}) {
      this.app = app;
      this.cfg = cfg;
      const K = this.K = cfg.key || 'qat';
      this.DEFAULT = cfg.defaults || DEFAULT;
      this.name = cfg.name || tr('Quick Access bar');
      this.items = S().get(K + '_items', this.DEFAULT).filter(id => id === '|' || app.actions[id]);
      this.pos = S().get(K + '_pos', cfg.pos || 'header');         // header | top | bottom | left | right | float
      this.at = S().get(K + '_at', { x: 300, y: 140 });
      this.shown = S().get(K + '_show', cfg.show != null ? cfg.show : true);
      this.el = document.createElement('div');
      this.el.className = 'qat';
      this.el.addEventListener('contextmenu', e => this._menu(e));
      this.build();
      this.place();
      if (cfg.key) return;                                    // (only the Quick Access bar collects commands)
      // right-click any toolbar button or menu command to add it
      document.addEventListener('contextmenu', e => {
        const t = e.target.closest('.ribbon [data-act], .rp-pop [data-act], .menubar [data-act]');
        if (!t || t.oncontextmenu) return;                     // (buttons with their own menu, like Stamp)
        const id = t.dataset.act, has = this.items.includes(id);
        e.preventDefault(); e.stopPropagation();
        // the full menu: settings of the command or tool, a shortcut, and the Quick Access bar
        if (GP.custom) return GP.custom.commandMenu(this.app, id, e.clientX, e.clientY);
        GP.dialogs.menu(e.clientX, e.clientY, [
          has ? { label: tr('Remove from Quick Access bar'), fn: () => this.remove(id) } : { label: tr('Add to Quick Access bar'), fn: () => this.add(id) },
          { label: tr('Customize Quick Access bar...'), fn: () => this.customize() },
        ]);
      }, true);
    }
    icons() {
      const app = this.app, own = this.cfg.icons || {};
      return new Proxy({}, { get: (_, id) => own[id] || (GP.ribbon ? GP.ribbon.iconFor(app, id) : null) });
    }
    build() {
      const app = this.app, el = this.el, ic = this.icons();
      el.innerHTML = `<span class="qgrip" title="${GP.esc(tr('Drag to move the {bar}').replace('{bar}', this.name))}"></span>`;
      if (this.cfg.label) el.insertAdjacentHTML('beforeend', `<span class="qlabel">${GP.esc(this.cfg.label)}</span>`);
      for (const id of this.items) {
        if (id === '|') { el.appendChild(Object.assign(document.createElement('span'), { className: 'qsep' })); continue; }
        const a = app.actions[id]; if (!a) continue;
        const b = document.createElement('button');
        b.className = 'qbtn'; b.dataset.act = id; b.dataset.q = id;
        b.title = (a.tip || a.label).replace(/\.\.\.$/, '') + (a.shortcut ? `  (${GP.keyLabel(a.shortcut)})` : '');
        const icon = ic[id] && GP.icon(ic[id], 16);
        b.innerHTML = icon && icon.startsWith('<svg') ? icon : `<span class="qtxt">${GP.esc((a.short || a.label).replace(/\.\.\.$/, '').slice(0, 12))}</span>`;
        b.onclick = () => app.run(id);
        el.appendChild(b);
      }
      const more = document.createElement('button');
      more.className = 'qmore'; more.title = tr('Customize {bar}...').replace('{bar}', this.name); more.textContent = '⋯';
      more.onclick = e => { const r = more.getBoundingClientRect(); this._menu({ preventDefault() { }, clientX: r.left, clientY: r.bottom, target: more }); };
      el.appendChild(more);
      this._grip(el.querySelector('.qgrip'));
      app.refreshChecks && app.refreshChecks();
    }
    /** Put the bar where it's docked (or floating). */
    place() {
      const app = this.app, r = app.root, el = this.el, p = this.pos;
      el.hidden = !this.shown;
      el.className = 'qat ' + (this.cfg.cls || '') + ' ' + (p === 'left' || p === 'right' ? 'vert' : 'horiz') + ' at-' + p + (p === 'header' ? ' in-header' : '');
      el.style.left = el.style.top = '';
      const ws = r.querySelector('.workspace'), sb = r.querySelector('.statusbar'), tb = r.querySelector('.tabbar');
      const slot = r.querySelector('.hdr-qat');
      if (p === 'header' && slot) slot.appendChild(el);
      else if (p === 'top' || p === 'header') r.insertBefore(el, tb);
      else if (p === 'bottom') r.insertBefore(el, sb);
      else if (p === 'left') ws.insertBefore(el, ws.firstChild);
      else if (p === 'right') ws.appendChild(el);
      else {
        r.appendChild(el);
        const W = r.clientWidth, H = r.clientHeight;
        el.style.left = GP.clamp(this.at.x, 0, Math.max(0, W - 120)) + 'px'; el.style.top = GP.clamp(this.at.y, 0, Math.max(0, H - 40)) + 'px';
      }
      app.allViews && app.allViews().forEach(v => v._schedule());
    }
    save() { const K = this.K; S().set(K + '_items', this.items); S().set(K + '_pos', this.pos); S().set(K + '_at', this.at); S().set(K + '_show', this.shown); }
    add(id) { if (!this.items.includes(id)) { this.items.push(id); this.save(); this.build(); GP.dialogs.toast(tr('Added to the {bar}').replace('{bar}', this.name)); } if (!this.shown) this.toggle(true); }
    remove(id) { this.items = this.items.filter(x => x !== id); this.save(); this.build(); }
    move(id, d) { const k = this.items.indexOf(id), j = k + d; if (k < 0 || j < 0 || j >= this.items.length) return; [this.items[k], this.items[j]] = [this.items[j], this.items[k]]; this.save(); this.build(); }
    dock(pos) { this.pos = pos; this.save(); this.place(); }
    toggle(on) { this.shown = on == null ? !this.shown : on; this.save(); this.place(); this.app.refreshChecks(); }
    _menu(e) {
      e.preventDefault();
      const b = e.target.closest && e.target.closest('[data-q]'), id = b && b.dataset.q;
      const items = [];
      if (id) items.push({ label: tr('Remove from {bar}').replace('{bar}', this.name), fn: () => this.remove(id) }, { label: tr('Move left / up'), fn: () => this.move(id, -1) }, { label: tr('Move right / down'), fn: () => this.move(id, 1) }, '-');
      items.push({ label: tr('Customize {bar}...').replace('{bar}', this.name), fn: () => this.customize() }, '-');
      for (const [p, l] of [].concat(this.cfg.key ? [] : [['header', tr('In the title bar')]], [['top', tr('Dock at the top')], ['bottom', tr('Dock at the bottom')], ['left', tr('Dock on the left')], ['right', tr('Dock on the right')], ['float', tr('Floating')]]))
        items.push({ label: (this.pos === p ? '✓ ' : '    ') + l, fn: () => this.dock(p) });
      items.push('-', { label: tr('Hide the {bar}').replace('{bar}', this.name), fn: () => this.toggle(false) });
      GP.dialogs.menu(e.clientX, e.clientY, items);
    }
    /** Drag by the grip: near an edge it docks there, elsewhere it floats. */
    _grip(g) {
      g.addEventListener('pointerdown', e => {
        e.preventDefault();
        const app = this.app, r = app.root, el = this.el, box = el.getBoundingClientRect(), rr = r.getBoundingClientRect();
        const dx = e.clientX - box.left, dy = e.clientY - box.top;
        let moved = false, where = this.pos;
        const hint = document.createElement('div'); hint.className = 'qat-dock-hint';
        const mv = ev => {
          if (!moved && Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) < 4) return;
          if (!moved) { moved = true; this.pos = 'float'; this.place(); el.classList.add('dragging'); r.appendChild(hint); }
          const x = ev.clientX - rr.left, y = ev.clientY - rr.top, ws = r.querySelector('.workspace').getBoundingClientRect();
          const E = 36;
          where = y - (ws.top - rr.top) < E && y > ws.top - rr.top - 60 ? 'top' : (ws.bottom - rr.top) - y < E ? 'bottom' : x < E ? 'left' : rr.width - x < E ? 'right' : 'float';
          hint.className = 'qat-dock-hint ' + (where === 'float' ? '' : 'show at-' + where);
          if (where !== 'float') { const wl = ws.left - rr.left, wt = ws.top - rr.top; Object.assign(hint.style, where === 'top' ? { left: wl + 'px', top: wt + 'px', width: ws.width + 'px', height: '30px' } : where === 'bottom' ? { left: wl + 'px', top: (ws.bottom - rr.top - 30) + 'px', width: ws.width + 'px', height: '30px' } : where === 'left' ? { left: wl + 'px', top: wt + 'px', width: '34px', height: ws.height + 'px' } : { left: (ws.right - rr.left - 34) + 'px', top: wt + 'px', width: '34px', height: ws.height + 'px' }); }
          this.at = { x: Math.round(ev.clientX - rr.left - dx), y: Math.round(ev.clientY - rr.top - dy) };
          el.style.left = GP.clamp(this.at.x, 0, rr.width - 60) + 'px'; el.style.top = GP.clamp(this.at.y, 0, rr.height - 30) + 'px';
        };
        const up = () => {
          window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up);
          hint.remove(); el.classList.remove('dragging');
          if (!moved) return;
          this.pos = where; this.save(); this.place();
        };
        window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up);
      });
    }
    /** Choose the commands: every command is listed (with a search box); ticked ones are on the
     *  bar, in the order shown on the right. */
    async customize() {
      const app = this.app, ic = this.icons();
      let list = this.items.slice();
      const all = Object.values(app.actions).filter(a => a.id !== 'esc' && a.label).sort((a, b) => a.label.localeCompare(b.label));
      const body = document.createElement('div');
      body.className = 'qat-custom';
      body.innerHTML = `<div class="qc-col"><input class="qc-q" placeholder="${tr('Search commands')}"><div class="qc-all"></div></div>
        <div class="qc-col"><div class="qc-h">${GP.esc(tr('On the {bar}').replace('{bar}', this.name))}</div><div class="qc-on"></div><div class="qc-btns"><button data-m="-1">↑ ${tr('Up')}</button><button data-m="1">↓ ${tr('Down')}</button><button data-m="x">✕ ${tr('Remove')}</button><button data-m="reset">${tr('Reset')}</button></div></div>`;
      let sel = null;
      const label = a => (ic[a.id] && GP.icon(ic[a.id], 14).startsWith('<svg') ? GP.icon(ic[a.id], 14) : '<span class="qc-noicon"></span>') + `<span>${GP.esc(a.label.replace(/\.\.\.$/, ''))}</span>`;
      const drawAll = () => {
        const q = body.querySelector('.qc-q').value.trim().toLowerCase();
        body.querySelector('.qc-all').innerHTML = all.filter(a => !q || a.label.toLowerCase().includes(q)).map(a => `<label class="qc-row"><input type="checkbox" data-id="${a.id}" ${list.includes(a.id) ? 'checked' : ''}>${label(a)}</label>`).join('');
      };
      const drawOn = () => { body.querySelector('.qc-on').innerHTML = list.map(id => id === '|' ? `<div class="qc-row qc-sep${id === sel ? ' sel' : ''}" data-id="|">―――</div>` : app.actions[id] ? `<div class="qc-row${id === sel ? ' sel' : ''}" data-id="${id}">${label(app.actions[id])}</div>` : '').join(''); };
      body.querySelector('.qc-q').oninput = drawAll;
      body.querySelector('.qc-all').onchange = e => { const id = e.target.dataset.id; if (!id) return; if (e.target.checked) { if (!list.includes(id)) list.push(id); } else list = list.filter(x => x !== id); drawOn(); };
      body.querySelector('.qc-on').onclick = e => { const r = e.target.closest('[data-id]'); if (r) { sel = r.dataset.id; drawOn(); } };
      body.querySelector('.qc-btns').onclick = e => {
        const m = e.target.closest('[data-m]'); if (!m) return;
        if (m.dataset.m === 'reset') { list = this.DEFAULT.filter(id => id === '|' || app.actions[id]); sel = null; }
        else if (!sel) return;
        else if (m.dataset.m === 'x') { list = list.filter(x => x !== sel); sel = null; }
        else { const k = list.indexOf(sel), j = k + +m.dataset.m; if (j >= 0 && j < list.length) [list[k], list[j]] = [list[j], list[k]]; }
        drawAll(); drawOn();
      };
      drawAll(); drawOn();
      const ok = await GP.dialogs.modal(tr('Customize {bar}').replace('{bar}', this.name), body, [{ label: tr('Cancel'), value: false }, { label: tr('OK'), value: true, primary: true }], { wide: true });
      if (!ok) return;
      this.items = list; this.save(); this.build();
      if (!this.shown) this.toggle(true);
    }
  }
  GP.QuickBar = QuickBar;
})();
