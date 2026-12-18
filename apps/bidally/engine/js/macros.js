/* Record what you did, and do it again to the next hundred drawings.
 *
 * Bluebeam sells a scripting language for this, in its top tier, and somebody has to learn it. Here
 * you press Record, carry out the job once on a real drawing - answering the dialogs as you normally
 * would - and press Stop. Guava has written down each command and the answers you gave, so it can
 * play the whole thing back: on this drawing, on every drawing open, or on a folder, from the menu or
 * from the command line. Nothing is invented: a step is only recorded if a command actually ran. */
(function () {
  'use strict';
  const GP = window.GP, tr = GP.tr;
  const D = () => GP.dialogs;
  const M = {};
  const KEY = 'macros';

  // Commands that make no sense to replay: they are about looking, not changing.
  const SKIP = /^(zoom|fit|actual|next_page|prev_page|first_page|last_page|goto_page|sidebar|bookmarks|layers|props|markups|chest|split|popout|night|theme|ws_|workspace|ribbon|labels|collapse|qat|mouse_|free_pan|page_wheel|arrow_pages|undo|redo|find|replace|manual|about|prefs|shortcuts|restore|macro)/;

  M.list = () => GP.settings.get(KEY, []);
  M.find = name => M.list().find(m => m.name === name || m.id === name);
  M.save = m => {
    const all = M.list().filter(x => x.id !== m.id);
    all.push(m);
    GP.settings.set(KEY, all);
    return m;
  };
  M.remove = id => GP.settings.set(KEY, M.list().filter(m => m.id !== id));

  // ---------------------------------------------------------------- recording
  let rec = null;        // { steps: [], answers: [] }
  M.recording = () => !!rec;

  /** Start writing down the commands that run, and the answers given to their dialogs. */
  M.start = function (app) {
    if (rec) return;
    rec = { steps: [], keep: {} };
    const Dg = GP.dialogs;
    // every dialog that returns a value the command depends on gets wrapped, so the answer is kept
    for (const fn of ['form', 'modal', 'confirm', 'prompt']) {
      rec.keep[fn] = Dg[fn];
      Dg[fn] = async function (...args) {
        // only the outermost dialog is an answer: a prompt is built from a form, and playing back
        // feeds the prompt itself
        const top = !rec.depth; rec.depth = (rec.depth || 0) + 1;
        let out;
        try { out = await rec.keep[fn].apply(Dg, args); } finally { rec && (rec.depth--); }
        if (top && rec && rec.current) rec.current.answers.push(answer(fn, args, out));
        return out;
      };
    }
    // app.run does not hand back the command's promise, so recording calls the command itself and
    // waits for it: that is the only way to know when its dialogs have finished
    rec.keep.run = app.run;
    app.run = function (id) {
      if (!rec || SKIP.test(id)) return rec.keep.run.call(app, id);
      const act = app.actions[id];
      if (!act) return;
      const step = { id, answers: [] };
      rec.current = step;
      let r;
      try { r = act.fn(); } catch (e) { app.error(e); }
      const finish = () => { rec && (rec.current = null); if (rec) rec.steps.push(step); app.refreshChecks(); };
      if (r && r.then) r.then(finish, e => { finish(); app.error(e); });
      else finish();
      // app.run has always returned nothing: handing back a promise here would hang anything that
      // waits for it, so the command is followed internally instead
    };
    app.status(tr('Recording. Do the job once, then Tools > Stop recording.'));
    GP.emit && GP.emit('macro-record', { on: true });
  };

  /** Stop, and hand back what was recorded. */
  M.stop = function (app) {
    if (!rec) return null;
    const Dg = GP.dialogs;
    for (const fn of ['form', 'modal', 'confirm', 'prompt']) Dg[fn] = rec.keep[fn];
    app.run = rec.keep.run;
    const steps = rec.steps.filter(s => s.answers.length || !/_dialog$/.test(s.id));
    rec = null;
    GP.emit && GP.emit('macro-record', { on: false });
    return steps;
  };
  /** One recorded answer. A form keeps its fields too, so the answers can be changed later without
   *  doing the job again (batch steps show them as a form). */
  function answer(fn, args, out) {
    const a = { fn, value: plain(out) };
    if (fn === 'form') {
      a.title = typeof args[0] === 'string' ? args[0] : '';
      a.fields = (args[1] || []).filter(f => f && f.key && f.type !== 'file').map(f => plain({ key: f.key, label: f.label, type: f.type || 'text', options: f.options, min: f.min, max: f.max, step: f.step, unit: f.unit, rows: f.rows }));
    } else if (fn === 'confirm' || fn === 'prompt') a.title = typeof args[0] === 'string' ? args[0] : '';
    else if (fn === 'modal') a.title = typeof args[0] === 'string' ? args[0] : '';
    return a;
  }
  M.answer = answer;
  // only values that survive being written to a settings file are kept
  function plain(v) {
    if (v == null || typeof v === 'boolean' || typeof v === 'number' || typeof v === 'string') return v;
    if (Array.isArray(v)) return v.map(plain);
    if (typeof v === 'function' || (typeof Node !== 'undefined' && v instanceof Node)) return null;
    if (typeof v === 'object') { const o = {}; for (const k of Object.keys(v)) { const p = plain(v[k]); if (p !== null || v[k] === null) o[k] = p; } return o; }
    return null;
  }

  // ---------------------------------------------------------------- one command, for a batch step
  /** Run one command on a copy of the drawing being looked at (or a blank sheet), answering its
   *  dialogs as usual, and hand back the answers given. Nothing changes on the real drawing. */
  M.capture = async function (app, id) {
    const act = app.actions[id];
    if (!act) throw new Error(tr('No such command: {c}').replace('{c}', id));
    return M.captureWith(app, act.label, () => act.fn());
  };
  /** The same for any piece of work: fn(app, view, copy) runs on the copy, its dialogs answered by hand. */
  M.captureWith = async function (app, label, fn) {
    const src = app.doc(), v = app.view();
    const page = v ? v.currentPage() : 0;
    let copy;
    if (src) copy = GP.GPDocument.create(src.toBytes({ options: src.saveOptions() }), src.name, src.password || null);
    else {
      const d = new GP.engine.PDFDocument(); d.insertPage(-1, d.addPage([0, 0, 1224, 792], 0, {}, ''));
      copy = GP.GPDocument.create(d.saveToBuffer('').asUint8Array().slice(), tr('Blank sheet') + '.pdf');
    }
    copy.name = tr('Trying out {c}').replace('{c}', String(label || '').replace(/\.\.\.$/, '')) + ' - ' + copy.name;
    const Dg = GP.dialogs, keep = {}, answers = [];
    let depth = 0;
    for (const k of ['form', 'modal', 'confirm', 'prompt']) {
      keep[k] = Dg[k];
      Dg[k] = async function (...args) {
        const top = !depth; depth++;
        let out;
        try { out = await keep[k].apply(Dg, args); } finally { depth--; }
        if (top) answers.push(answer(k, args, out));
        return out;
      };
    }
    const was = app.active;
    app.addDoc(copy);
    try {
      const nv = app.view();
      if (nv && page) { try { nv.gotoPage(Math.min(page, copy.pageCount - 1)); } catch (e) { } }
      const r = fn(app, app.view(), copy);
      if (r && r.then) await r;
    } finally {
      for (const k of ['form', 'modal', 'confirm', 'prompt']) Dg[k] = keep[k];
      app.detachDoc(copy);
      try { copy.close && copy.close(); } catch (e) { }
      if (was >= 0 && was < app.docs.length) app.activate(was);
    }
    return answers;
  };
  /** Commands that make sense in a batch, grouped by the menu they are on. Drawing tools are listed
   *  apart: they need a place on the page, so a batch adds what they drew instead. */
  const NOT_IN_BATCH = /^(new|open|save|save_as|print|close|prefs|copy|cut|paste|duplicate|select_all|delete_annot|edit_here|find_next|find_prev|layout_|grid|grid_settings|snap_|osnap|cad_trim_mode|cad_grips|ortho|polar|otrack|dyn|prev_view|next_view|thin_lines|hl_fields|show_markups|attachments|settings_|bring_front|send_back|align_|lock|unlock_all|group|ungroup|cmd_|cad_bar|cmdline|cad_help|setup_|ai_panel|ai_settings|ai_connect|studio_|project_|palette|license|esc|batch|macros|macro_record|next_markup|prev_markup|next_field|prev_field|set_panel|set_next|set_prev|spaces|qat_custom|workspace_)/;
  M.commands = function (app) {
    const where = new Map();
    const walk = (items, path) => {
      for (const it of items || []) {
        if (typeof it === 'string') { if (it !== '-' && !where.has(it)) where.set(it, path); }
        else if (Array.isArray(it) && typeof it[0] === 'string' && Array.isArray(it[1])) walk(it[1], path);
      }
    };
    try { for (const [title, items] of app.menus()) walk(items, title); } catch (e) { }
    const out = [];
    for (const id of Object.keys(app.actions)) {
      const a = app.actions[id];
      if (!a || typeof a.fn !== 'function') continue;
      const tool = !!a.tool;
      if (!tool && (SKIP.test(id) || NOT_IN_BATCH.test(id))) continue;
      out.push({ id, label: String(a.label || id).replace(/\.\.\.$/, ''), group: tool ? tr('Drawing tools') : (where.get(id) || tr('Other')), tool, toolName: a.tool || null });
    }
    return out.sort((a, b) => a.group.localeCompare(b.group) || a.label.localeCompare(b.label));
  };

  /** While a command plays back unattended: anything that would wait for a person outside Guava's
   *  own dialogs (a file picker, the browser's confirm box) answers at once instead of waiting
   *  forever behind the progress window. Returns a function that puts them back. */
  M.guard = function () {
    const keep = { pick: GP.pickFiles, open: GP.host && GP.host.openFiles, confirm: window.confirm, prompt: window.prompt, alert: window.alert };
    const no = () => Promise.reject(new Error(tr('This step asks for a file to be chosen by hand, which cannot be done while running unattended.')));
    GP.pickFiles = no;
    if (GP.host && GP.host.openFiles) GP.host.openFiles = no;
    window.confirm = () => false; window.prompt = () => null; window.alert = () => { };
    return () => {
      GP.pickFiles = keep.pick;
      if (GP.host && keep.open) GP.host.openFiles = keep.open;
      window.confirm = keep.confirm; window.prompt = keep.prompt; window.alert = keep.alert;
    };
  };
  /** Wait for p, but give up after ms: a step that waits for something no one will answer must not
   *  hold up the whole batch. Windows it opened meanwhile are closed. */
  M.watch = function (p, ms, what) {
    const before = new Set(document.querySelectorAll('.modal-back'));
    let t;
    return Promise.race([p, new Promise((_, rej) => { t = setTimeout(() => {
      document.querySelectorAll('.modal-back').forEach(m => { if (!before.has(m)) { const x = m.querySelector('.x'); if (x) x.click(); else m.remove(); } });
      rej(new Error(tr('{w} did not finish within {s} seconds: it may be waiting for a choice that cannot be made while running unattended.').replace('{w}', what || tr('This step')).replace('{s}', Math.round(ms / 1000))));
    }, ms); })]).finally(() => clearTimeout(t));
  };
  /** Run fn with the dialogs answering themselves from a list of recorded answers (in order); any
   *  dialog not answered is cancelled. Messages and progress are kept quiet unless {quiet: false}. */
  M.withAnswers = async function (answers, fn, opts = {}) {
    const Dg = GP.dialogs, keep = {}, queue = JSON.parse(JSON.stringify(answers || []));
    for (const k of ['form', 'modal', 'confirm', 'prompt']) { keep[k] = Dg[k]; Dg[k] = async () => { const a = queue.shift(); return a ? a.value : null; }; }
    const keepBusy = Dg.busy, keepToast = Dg.toast, keepAlert = Dg.alert;
    if (opts.quiet !== false) { Dg.busy = async (msg, f) => f(() => { }); Dg.toast = () => { }; Dg.alert = async () => true; }
    const unguard = M.guard();
    try { return await M.watch(Promise.resolve().then(fn), opts.timeout || 180000, opts.what); }
    finally {
      unguard();
      for (const k of ['form', 'modal', 'confirm', 'prompt']) Dg[k] = keep[k];
      Dg.busy = keepBusy; Dg.toast = keepToast; Dg.alert = keepAlert;
    }
  };

  // ---------------------------------------------------------------- playing back
  /** Run a macro. With {doc} it works on that document; otherwise on the one being looked at. */
  M.play = async function (m, opts = {}) {
    const app = opts.app || GP.app;
    const Dg = GP.dialogs;
    const keep = {};
    let done = 0;
    const skipped = [];
    // the dialogs answer themselves from the recording; anything not recorded is cancelled, so a
    // command that asks something new stops instead of guessing
    for (const fn of ['form', 'modal', 'confirm', 'prompt']) keep[fn] = Dg[fn];
    const queue = [];
    for (const fn of ['form', 'modal', 'confirm', 'prompt']) {
      Dg[fn] = async function () {
        const a = queue.shift();
        if (!a) return null;
        return a.value;
      };
    }
    const keepBusy = Dg.busy, keepToast = Dg.toast, keepAlert = Dg.alert;
    if (opts.quiet !== false) {
      Dg.busy = async (msg, fn) => fn(() => { });
      Dg.toast = () => { };
      Dg.alert = async () => true;
    }
    // play against a particular drawing by making its tab the active one, and put it back after
    let was = null;
    if (opts.doc && app && app.docs && app.doc() !== opts.doc) {
      const k = app.docs.findIndex(d => d.doc === opts.doc);
      if (k >= 0) { was = app.active; app.activate(k); }
    }
    try {
      for (const step of m.steps || []) {
        const act = app.actions[step.id];
        if (!act) { skipped.push(step.id + ' (' + tr('no such command in this version') + ')'); continue; }

        queue.length = 0;
        for (const a of step.answers) queue.push(a);
        const unguard = opts.quiet !== false ? M.guard() : () => { };
        try { await M.watch(Promise.resolve().then(() => act.fn()), opts.timeout || 180000, act.label); done++; }
        catch (e) { skipped.push(step.id + ' (' + (e && e.message || e) + ')'); }
        finally { unguard(); }
      }
    } finally {
      for (const fn of ['form', 'modal', 'confirm', 'prompt']) Dg[fn] = keep[fn];
      Dg.busy = keepBusy; Dg.toast = keepToast; Dg.alert = keepAlert;
      if (was != null && app.activate) app.activate(was);
    }
    return { done, skipped };
  };

  // ---------------------------------------------------------------- the commands
  M.toggleRecord = async function (app) {
    if (!M.recording()) {
      const ok = await D().confirm(
        tr('Carry out the job once on this drawing, answering the dialogs as you normally would. Guava writes down each command and your answers, then you can replay the whole thing on other drawings.'),
        tr('Record a macro'), tr('Start recording'), tr('Cancel'));
      if (!ok) return;
      return M.start(app);
    }
    const steps = M.stop(app);
    if (!steps || !steps.length) return D().alert(tr('Nothing was recorded. Commands that only change what you are looking at are left out.'), tr('Record a macro'));
    const names = steps.map(s => (app.actions[s.id] && app.actions[s.id].label) || s.id);
    const o = await D().form(tr('Save the macro'), [
      { type: 'html', html: `<p class="msg">${tr('{n} steps recorded:').replace('{n}', steps.length)}</p><ol class="mc-steps">${names.map(n => '<li>' + GP.esc(n) + '</li>').join('')}</ol>` },
      { key: 'name', label: tr('Name'), value: tr('My macro') },
    ], { ok: tr('Save') });
    if (!o || !String(o.name).trim()) return;
    M.save({ id: 'm' + Date.now().toString(36), name: String(o.name).trim(), steps, made: new Date().toISOString() });
    ensureActions(app);
    D().toast(tr('Macro saved: {n}').replace('{n}', o.name));
  };

  M.open = async function (app) {
    const list = M.list();
    if (!list.length) return D().alert(tr('No macros yet. Use Tools > Record a macro, do the job once, and save it.'), tr('Macros'));
    const body = document.createElement('div');
    const draw = () => {
      body.innerHTML = `<p class="hint">${tr('A macro replays the commands you recorded, with the answers you gave.')}</p>
        ${M.list().map(m => `<div class="mc-r" data-id="${m.id}"><div class="mc-n"><b>${GP.esc(m.name)}</b>
          <i>${tr('{n} steps').replace('{n}', (m.steps || []).length)} · ${new Date(m.made).toLocaleDateString()}</i></div>
          <div class="mc-b"><button data-a="play">${tr('Run on this drawing')}</button><button data-a="all">${tr('All open')}</button>
          <button data-a="batch">${tr('A folder...')}</button><button data-a="del">${tr('Delete')}</button></div></div>`).join('')}`;
    };
    draw();
    body.onclick = async e => {
      const b = e.target.closest('button'); if (!b) return;
      const id = b.closest('.mc-r').dataset.id, m = M.find(id);
      if (!m) return;
      if (b.dataset.a === 'del') { if (await D().confirm(tr('Delete the macro "{n}"?').replace('{n}', m.name), tr('Macros'), tr('Delete'))) { M.remove(id); ensureActions(app); draw(); } return; }
      if (b.dataset.a === 'batch') { closeAll(); return GP.batch.open(app, { macro: m }); }
      const docs = b.dataset.a === 'all' ? app.docs.map(d => d.doc) : [app.doc()];
      if (!docs.length || !docs[0]) return D().alert(tr('Open a drawing first.'));
      closeAll();
      const out = [];
      for (const doc of docs) {
        const r = await M.play(m, { app, doc, quiet: true });
        out.push(doc.name + ': ' + tr('{n} steps').replace('{n}', r.done) + (r.skipped.length ? ' — ' + tr('{n} skipped').replace('{n}', r.skipped.length) : ''));
      }
      D().alert(out.join('\n'), tr('Macro: {n}').replace('{n}', m.name));
    };
    await D().modal(tr('Macros'), body, [{ label: tr('Close'), value: true, primary: true }], { wide: true });
    function closeAll() { document.querySelectorAll('.modal-back').forEach(x => { const b = x.querySelector('.x'); if (b) b.click(); }); }
  };

  /** One command per saved macro, so a macro can go on the ribbon, a menu or a shortcut. */
  function ensureActions(app) {
    if (!app) return;
    for (const id of Object.keys(app.actions)) if (/^macro_/.test(id) && !M.find(id.slice(6))) delete app.actions[id];
    for (const m of M.list()) {
      app.actions['macro_' + m.id] = {
        label: tr('Macro: {n}').replace('{n}', m.name), short: m.name,
        tip: tr('Replays {n} recorded steps').replace('{n}', (m.steps || []).length),
        fn: () => M.play(m, { app, quiet: true }).then(r => GP.dialogs.toast(tr('{n} steps run').replace('{n}', r.done))),
      };
    }
    if (app.buildMenus) app.buildMenus();
  }
  M.ensureActions = ensureActions;

  GP.macros = M;
})();
