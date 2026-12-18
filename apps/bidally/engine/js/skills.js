/* Skills: jobs you teach the assistant once and then ask for by name.
 *
 * A skill is a short set of instructions in your own words - "check this sheet against our millwork
 * standard", "draft an RFI from the markup I picked", "count the casework and give me totals" - with
 * the questions it should ask first, what it should look at, and where it shows up. Once saved it is
 * a button in the AI panel, a tool in the Tool Chest and a command of the app, so it can have a
 * keyboard shortcut, sit on the Quick Access bar or the ribbon, and be replayed by a macro.
 *
 * The assistant can also read the list itself and pick the skill that fits what you asked for, and
 * it can write a new skill after doing a job ("save that as a skill"). */
(function () {
  'use strict';
  const GP = window.GP, tr = GP.tr;
  const K = GP.skills = {};
  const S = () => GP.settings;
  const D = () => GP.dialogs;
  const KEY = 'ai_skills';
  const esc = GP.esc;

  K.ICONS = () => [['ai', tr('Assistant')], ['cloud', tr('Cloud')], ['m_area', tr('Area')], ['m_count', tr('Count')], ['takeoff', tr('Takeoff')],
    ['table', tr('Table')], ['symbols', tr('Symbols')], ['list', tr('List')], ['search', tr('Search')], ['check', tr('Tick')],
    ['new', tr('Document')], ['note', tr('Note')], ['layers', tr('Layers')], ['compare', tr('Compare')], ['print', tr('Print')]];

  // ---------------------------------------------------------------- what a skill looks like
  const blank = () => ({
    id: '', name: '', icon: 'ai', about: '', when: '', steps: '',
    inputs: [], scope: 'page', look: true, text: true, marks: false,
    chest: true, builtin: false,
  });
  K.blank = blank;

  /** The skills Guava comes with. They are ordinary skills once saved: change or delete any of them. */
  function standard() {
    const S1 = (id, name, icon, about, when, steps, extra) => Object.assign(blank(), { id, name, icon, about, when, steps, builtin: true }, extra || {});
    return [
      S1('review', tr('Review this sheet'), 'cloud',
        tr('Looks the sheet over and clouds every issue it finds'),
        tr('the person asks for a review, a check, or what is wrong with a sheet'),
        tr(`Review page {{page}} of this drawing for issues: missing or conflicting dimensions, unclear or contradictory notes, missing references or tags, scope gaps and coordination problems.
For each issue, add a red cloud around it with a short comment as its text and the subject "AI Review".
Then list the issues you found, shortest first, and say which you are least sure about.`)),
      S1('summary', tr('Summarise the document'), 'new',
        tr('What this document is and what is on its sheets'),
        tr('the person asks what a document is, or for a summary or an overview'),
        tr('Summarise this document: what it is, the sheets it contains, and the key information on them. Give me a short list of sheets with one line each.'),
        { look: false, scope: 'document' }),
      S1('rooms', tr('Rooms and areas'), 'm_area',
        tr('Measures every room on the sheet and gives a table'),
        tr('the person asks for room areas, square footage, or to measure the rooms'),
        tr(`Find the rooms on page {{page}}. For each room name you can see, measure it with measure_room at a point inside it, named after the room.
Then give me a table of rooms with their area and perimeter, and the total.`)),
      S1('tags', tr('Tags and references'), 'search',
        tr('Lists the detail, section and elevation tags and where they point'),
        tr('the person asks about tags, callouts, references or where a detail points'),
        tr('List the detail, section and elevation tags and the sheet references on page {{page}}, and say where each one points. Flag any that point at a sheet which is not in this document.')),
      S1('mktable', tr('Table of markups on the sheet'), 'table',
        tr('Puts a markup schedule on the drawing itself'),
        tr('the person asks for a table, schedule or list of the markups drawn on the sheet'),
        tr('Put a table of the markups on page {{page}} onto that sheet, in a free corner where it covers nothing important. Use add_table with source "markups" so it keeps itself up to date, titled "Markup schedule".'),
        { look: true, text: false }),
      S1('millwork', tr('Take off the millwork'), 'takeoff',
        tr('Counts the casework on the sheet with the right symbols and totals it'),
        tr('the person asks for a millwork, casework or cabinet takeoff, or to count the millwork'),
        tr(`Look at page {{page}} and take off the millwork on it.
For each kind of item you can see - base cabinets, wall cabinets, tall units, countertops, doors, drawers, pulls, panels - pick the right symbol with list_count_symbols and count them with add_markup type m_count, one count group per kind.
Measure any runs of casework with m_length, named after what they are.
Then give me the totals with get_takeoff, and say what you could not tell apart.`)),
      S1('rfi', tr('Draft an RFI from the markup'), 'note',
        tr('Turns the markup you picked into a short, properly worded RFI'),
        tr('the person asks for an RFI, a question to the architect, or a clarification request'),
        tr(`Look at the markup the person has selected (get_state tells you what is selected) and the part of the sheet around it.
Write a short RFI about it: a one-line subject, what is shown on the drawing, what is unclear or in conflict, and the specific question being asked. Quote sheet numbers, detail tags and dimensions exactly as they are printed.
Put the RFI in the markup's own comment with update_markup, and give me the text as well.
Keep it to the point: a project manager should be able to send it without rewriting it.`),
        { scope: 'selection', marks: true }),
      S1('standard', tr('Check against our standard'), 'check',
        tr('Checks a sheet against the standard you describe'),
        tr('the person asks to check a sheet against a standard, a checklist or an office requirement'),
        tr(`Check page {{page}} of this drawing against this standard:

{{standard}}

Work point by point. For each point, say whether the sheet meets it, and when it does not, cloud the place in red with a short comment and the subject "Standard check".
Finish with a list: what passed, what failed, and what you could not tell from the sheet.`),
        { inputs: [{ key: 'standard', label: tr('The standard to check against'), type: 'textarea', value: tr('Every elevation has a sheet reference.\nEvery cabinet is tagged.\nDimensions are to the face of finish.\nThe scale is noted under each view.') }] }),
    ];
  }
  K.standard = standard;

  // ---------------------------------------------------------------- the store
  K.list = function () {
    let all = S().get(KEY, null);
    if (!Array.isArray(all)) { all = standard(); S().set(KEY, all); }
    return all.map(s => Object.assign(blank(), s));
  };
  K.find = id => K.list().find(s => s.id === id || s.name === id) || null;
  K.save = function (sk) {
    const all = K.list().filter(s => s.id !== sk.id);
    if (!sk.id) sk.id = newId(sk.name);
    all.push(Object.assign(blank(), sk));
    S().set(KEY, all);
    K.changed();
    return sk;
  };
  K.remove = function (id) { S().set(KEY, K.list().filter(s => s.id !== id)); K.changed(); };
  K.reorder = function (ids) {
    const by = new Map(K.list().map(s => [s.id, s]));
    S().set(KEY, ids.map(i => by.get(i)).filter(Boolean).concat(K.list().filter(s => !ids.includes(s.id))));
    K.changed();
  };
  K.reset = function () { S().remove(KEY); K.changed(); };
  function newId(name) {
    const base = 'sk_' + (String(name || 'skill').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'skill').slice(0, 24);
    const taken = new Set(K.list().map(s => s.id));
    if (!taken.has(base)) return base;
    for (let i = 2; ; i++) if (!taken.has(base + i)) return base + i;
  }
  K.newId = newId;

  /** Everything that shows skills is brought up to date. */
  K.changed = function () {
    const app = GP.app;
    if (!app) return;
    K.ensureActions(app);
    K.syncChest();
    if (app.assistant && app.assistant.paintSkills) app.assistant.paintSkills();
    if (GP.chest && GP.chest.refresh) GP.chest.refresh();
  };

  // ---------------------------------------------------------------- running one
  /** The message the assistant is given: the steps, what it is working on, and where to start. */
  K.prompt = function (sk, values, app) {
    const a = app || GP.app, d = a && a.doc(), v = a && a.view();
    const page = v ? v.currentPage() + 1 : 1;
    const sel = v ? v.selected() : [];
    let steps = String(sk.steps || '');
    const fill = { page: String(page), document: d ? d.name : '', pages: d ? String(d.pageCount) : '' };
    for (const inp of sk.inputs || []) fill[inp.key] = values && values[inp.key] != null ? String(values[inp.key]) : String(inp.value == null ? '' : inp.value);
    steps = steps.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (m0, k) => (fill[k] != null ? fill[k] : m0));

    const where = [];
    if (d) {
      if (sk.scope === 'document') where.push(tr('The whole document "{n}" ({p} sheets).').replace('{n}', d.name).replace('{p}', d.pageCount));
      else if (sk.scope === 'selection') where.push(sel.length
        ? tr('What is selected right now: {n} markups ({ids}).').replace('{n}', sel.length).replace('{ids}', sel.slice(0, 8).map(m => m.id).join(', '))
        : tr('Nothing is selected: say so and ask the person to pick a markup first.'));
      else where.push(tr('Page {p} of "{n}".').replace('{p}', page).replace('{n}', d.name));
      const sc = d.scale(v ? v.currentPage() : 0);
      where.push(tr('Scale of that page: {s}.').replace('{s}', sc.ok ? sc.label : tr('not set')));
    }
    const start = [];
    if (sk.look) start.push(tr('look at it with get_page_image'));
    if (sk.text) start.push(tr('read it with get_page_text'));
    if (sk.marks) start.push(tr('see what is marked up with list_markups'));
    if (sk.commands) start.push(tr('you may also run these commands of the app: {c}').replace('{c}', sk.commands));

    return `${tr('Skill')}: ${sk.name}\n\n${steps.trim()}\n\n` +
      (where.length ? where.join(' ') + '\n' : '') +
      (start.length ? tr('Start by: {s}.').replace('{s}', start.join('; ')) + '\n' : '') +
      tr('Carry it out now, then tell me shortly what you did.');
  };

  /** Ask the skill's questions (if it has any) and then set the assistant going. */
  K.run = async function (app, which, values) {
    const sk = typeof which === 'string' ? K.find(which) : which;
    if (!sk) return null;
    let vals = values || null;
    if (!vals && (sk.inputs || []).length) {
      vals = await D().form(sk.name, (sk.inputs || []).map(i => ({
        key: i.key, label: i.label || i.key, type: i.type || 'text', value: i.value,
        options: i.type === 'select' ? String(i.options || '').split(',').map(s => s.trim()).filter(Boolean) : undefined,
        rows: i.type === 'textarea' ? 5 : undefined,
      })), { wide: true, ok: tr('Run'), noCustom: true });
      if (!vals) return null;
    }
    app.showRight('ai');
    const text = K.prompt(sk, vals, app);
    await new Promise(r => setTimeout(r, 0));
    if (!app.assistant) return null;
    app.assistant.lastSkill = sk.id;
    app.assistant.send(text, { skill: sk.name });
    return sk;
  };

  // ---------------------------------------------------------------- one command per skill
  K.mine = new Set();            // the command ids this made, so nothing else is tidied away
  K.ensureActions = function (app) {
    const want = new Set();
    for (const sk of K.list()) {
      const id = 'skill_' + sk.id, a = app.actions[id];
      want.add(id); K.mine.add(id);
      const label = tr('Skill: {n}').replace('{n}', sk.name);
      if (a) { a.label = label; a.tip = sk.about || sk.when || ''; a.short = sk.name; continue; }
      app.act(id, label, () => K.run(app, sk.id), '', { short: sk.name, tip: sk.about || sk.when || '', icon: sk.icon || 'ai', skill: sk.id, noDoc: true });
    }
    for (const id of [...K.mine]) if (!want.has(id)) { delete app.actions[id]; K.mine.delete(id); }
    if (GP.ribbon && GP.ribbon.ICON) for (const sk of K.list()) GP.ribbon.ICON['skill_' + sk.id] = sk.icon || 'ai';
  };

  // ---------------------------------------------------------------- a set in the Tool Chest
  K.syncChest = function () {
    if (!GP.chest || !GP.chest.sets) return;
    const want = K.list().filter(s => s.chest !== false);
    const sets = GP.chest.sets();
    const k = sets.findIndex(s => s.id === 'skills');
    if (!want.length) { if (k >= 0) { sets.splice(k, 1); GP.chest.save(sets); } return; }
    const set = { id: 'skills', title: tr('AI Skills'), icon: 'ai', skills: true,
      items: want.map(s => ({ id: 'skill:' + s.id, type: 'skill', kind: 'skill', skill: s.id, name: s.name, comment: s.about || '', label: '', layer: '', icon: s.icon || 'ai' })) };
    if (k >= 0) { if (JSON.stringify(sets[k]) === JSON.stringify(set)) return; sets[k] = set; }
    else sets.splice(Math.min(2, sets.length), 0, set);
    GP.chest.save(sets);
  };

  // ---------------------------------------------------------------- writing one
  const TYPES = () => [['text', tr('a line of text')], ['textarea', tr('several lines')], ['number', tr('a number')], ['select', tr('a choice from a list')], ['checkbox', tr('yes or no')]];

  /** Make or change a skill. Resolves the saved skill, or null. */
  K.editor = async function (app, start) {
    const sk = Object.assign(blank(), start || {});
    const box = document.createElement('div');
    box.className = 'sk-edit';
    const inputRows = () => (sk.inputs || []).map((i, k) => `<div class="sk-q" data-q="${k}">
        <input class="sk-qk" placeholder="${esc(tr('name'))}" value="${esc(i.key || '')}" title="${esc(tr('The name to use in the instructions, as {{name}}'))}">
        <input class="sk-ql" placeholder="${esc(tr('What to ask'))}" value="${esc(i.label || '')}">
        <select class="sk-qt">${TYPES().map(([v, l]) => `<option value="${v}"${(i.type || 'text') === v ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select>
        <input class="sk-qv" placeholder="${esc(i.type === 'select' ? tr('the choices, separated by commas') : tr('the usual answer'))}" value="${esc(i.type === 'select' ? (i.options || '') : (i.value == null ? '' : i.value))}">
        <button type="button" class="sk-qx" title="${esc(tr('Remove'))}">×</button>
      </div>`).join('');
    const paint = () => {
      box.innerHTML = `
      <div class="sk-row"><label>${esc(tr('Name'))}</label><input class="sk-name" value="${esc(sk.name)}" placeholder="${esc(tr('Check the elevations'))}"></div>
      <div class="sk-row"><label>${esc(tr('Picture'))}</label><select class="sk-icon">${K.ICONS().map(([v, l]) => `<option value="${v}"${sk.icon === v ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select></div>
      <div class="sk-row"><label>${esc(tr('What it does'))}</label><input class="sk-about" value="${esc(sk.about)}" placeholder="${esc(tr('One line, shown when you hover over it'))}"></div>
      <div class="sk-row"><label>${esc(tr('Use it when'))}</label><input class="sk-when" value="${esc(sk.when)}" placeholder="${esc(tr('the person asks to check the elevations'))}"></div>
      <p class="hint">${esc(tr('"Use it when" is how the assistant picks the right skill by itself when you ask for something in your own words.'))}</p>
      <div class="sk-row tall"><label>${esc(tr('What it should do'))}</label><textarea class="sk-steps" rows="9" placeholder="${esc(tr('Write it as you would tell a new drafter. One instruction per line is easiest to follow.'))}">${esc(sk.steps)}</textarea></div>
      <p class="hint">${esc(tr('Put {{page}} where the sheet number should go, {{document}} for the file name, and {{your question}} for anything you ask for below.'))}</p>
      <h5>${esc(tr('Ask me first'))}</h5>
      <div class="sk-qs">${inputRows() || `<p class="hint">${esc(tr('Nothing is asked: the skill runs straight away.'))}</p>`}</div>
      <button type="button" class="sk-add">${esc(tr('Add a question'))}</button>
      <h5>${esc(tr('What it works on'))}</h5>
      <div class="sk-row"><label>${esc(tr('Works on'))}</label><select class="sk-scope">${[['page', tr('the sheet on screen')], ['document', tr('the whole document')], ['selection', tr('what is selected')]].map(([v, l]) => `<option value="${v}"${sk.scope === v ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select></div>
      <label class="sk-ck"><input type="checkbox" class="sk-look"${sk.look ? ' checked' : ''}> ${esc(tr('Look at the sheet (sends a picture of it)'))}</label>
      <label class="sk-ck"><input type="checkbox" class="sk-text"${sk.text ? ' checked' : ''}> ${esc(tr('Read the text of the sheet'))}</label>
      <label class="sk-ck"><input type="checkbox" class="sk-marks"${sk.marks ? ' checked' : ''}> ${esc(tr('Look at the markups already there'))}</label>
      <label class="sk-ck"><input type="checkbox" class="sk-chest"${sk.chest !== false ? ' checked' : ''}> ${esc(tr('Show it in the Tool Chest'))}</label>
      <p class="hint">${esc(tr('Every skill is also a command of the app, so you can give it a keyboard shortcut, put it on the Quick Access bar or the ribbon, and replay it with a macro.'))}</p>`;
    };
    const read = () => {
      const g = c => box.querySelector(c);
      sk.name = g('.sk-name').value.trim(); sk.icon = g('.sk-icon').value; sk.about = g('.sk-about').value.trim();
      sk.when = g('.sk-when').value.trim(); sk.steps = g('.sk-steps').value;
      sk.scope = g('.sk-scope').value;
      sk.look = g('.sk-look').checked; sk.text = g('.sk-text').checked; sk.marks = g('.sk-marks').checked; sk.chest = g('.sk-chest').checked;
      sk.inputs = [...box.querySelectorAll('.sk-q')].map(r => {
        const t = r.querySelector('.sk-qt').value, v = r.querySelector('.sk-qv').value;
        const o = { key: r.querySelector('.sk-qk').value.trim().replace(/[^a-zA-Z0-9_]/g, '_'), label: r.querySelector('.sk-ql').value.trim(), type: t };
        if (t === 'select') o.options = v; else o.value = t === 'checkbox' ? /^(1|true|yes|on)$/i.test(v) : v;
        return o;
      }).filter(i => i.key);
    };
    paint();
    box.addEventListener('click', e => {
      if (e.target.closest('.sk-add')) { read(); sk.inputs.push({ key: '', label: '', type: 'text', value: '' }); paint(); }
      const x = e.target.closest('.sk-qx');
      if (x) { read(); sk.inputs.splice(+x.closest('.sk-q').dataset.q, 1); paint(); }
    });
    box.addEventListener('change', e => { if (e.target.classList.contains('sk-qt')) { read(); paint(); } });
    const r = await D().modal(start && start.id ? tr('Change a skill') : tr('New skill'), box, [
      { label: tr('Cancel'), value: null },
      { label: tr('Save skill'), primary: true, keepOpen: true, value: () => {
        read();
        if (!sk.name) { D().toast(tr('Give the skill a name.')); return undefined; }
        if (!sk.steps.trim()) { D().toast(tr('Say what the skill should do.')); return undefined; }
        return sk;
      } },
    ], { wide: true, cls: 'sk-modal' });
    if (!r) return null;
    K.save(r);
    D().toast(tr('Skill saved: {n}').replace('{n}', r.name));
    return r;
  };

  // ---------------------------------------------------------------- the library
  K.manage = async function (app) {
    for (;;) {
      const all = K.list();
      const box = document.createElement('div');
      box.className = 'sk-lib';
      box.innerHTML = (all.length ? `<div class="sk-list">` + all.map((s, k) => `<div class="sk-item" data-id="${esc(s.id)}">
          <span class="sk-ic">${GP.icon(s.icon || 'ai', 20)}</span>
          <span class="sk-txt"><b>${esc(s.name)}</b><small>${esc(s.about || s.when || '')}</small></span>
          <span class="sk-acts">
            <button type="button" data-do="run" title="${esc(tr('Run it now'))}">${esc(tr('Run'))}</button>
            <button type="button" data-do="edit" title="${esc(tr('Change it'))}">${esc(tr('Edit'))}</button>
            <button type="button" data-do="copy" title="${esc(tr('Make a copy'))}">${esc(tr('Copy'))}</button>
            <button type="button" data-do="up" title="${esc(tr('Move up'))}"${k ? '' : ' disabled'}>↑</button>
            <button type="button" data-do="out" title="${esc(tr('Save it to a file to share'))}">${esc(tr('Share'))}</button>
            <button type="button" data-do="del" title="${esc(tr('Delete'))}">${esc(tr('Delete'))}</button>
          </span></div>`).join('') + '</div>'
        : `<p class="hint">${esc(tr('No skills yet. Make one, or bring back the ones Guava comes with.'))}</p>`) +
        `<div class="sk-libfoot">
          <button type="button" data-do="new">${esc(tr('New skill...'))}</button>
          <button type="button" data-do="in">${esc(tr('Open a skill file...'))}</button>
          <button type="button" data-do="outall">${esc(tr('Save them all to a file...'))}</button>
          <button type="button" data-do="std">${esc(tr('Bring back the built-in skills'))}</button>
        </div>
        <p class="hint">${esc(tr('A skill is a button in the AI panel, a tool in the Tool Chest and a command of the app. Share one as a file and anyone on the team can open it here.'))}</p>`;
      let act = null;
      await D().modal(tr('AI Skills'), box, [{ label: tr('Close'), value: true, primary: true }], { wide: true, cls: 'sk-modal', onOpen: (el, close) => {
        el.addEventListener('click', e => {
          const b = e.target.closest('[data-do]');
          if (!b) return;
          const it = b.closest('[data-id]');
          act = { do: b.dataset.do, id: it ? it.dataset.id : '' };
          close(true);
        });
      } });
      if (!act) return;
      const sk = act.id ? K.find(act.id) : null;
      if (act.do === 'new') { await K.editor(app); continue; }
      if (act.do === 'edit' && sk) { await K.editor(app, sk); continue; }
      if (act.do === 'copy' && sk) { const c = Object.assign({}, sk, { id: '', builtin: false, name: tr('{n} (copy)').replace('{n}', sk.name) }); await K.editor(app, c); continue; }
      if (act.do === 'run' && sk) { K.run(app, sk.id); return; }
      if (act.do === 'up' && sk) { const ids = K.list().map(s => s.id), i = ids.indexOf(sk.id); if (i > 0) { [ids[i - 1], ids[i]] = [ids[i], ids[i - 1]]; K.reorder(ids); } continue; }
      if (act.do === 'out' && sk) { K.exportSkills([sk]); continue; }
      if (act.do === 'outall') { K.exportSkills(K.list()); continue; }
      if (act.do === 'del' && sk) {
        if (await D().confirm(tr('Delete the skill "{n}"?').replace('{n}', sk.name), tr('Delete skill'), tr('Delete'))) K.remove(sk.id);
        continue;
      }
      if (act.do === 'in') { await K.importSkills(); continue; }
      if (act.do === 'std') {
        const have = new Set(K.list().map(s => s.id));
        const add = standard().filter(s => !have.has(s.id));
        if (!add.length) { D().toast(tr('They are all there already.')); continue; }
        S().set(KEY, K.list().concat(add)); K.changed();
        D().toast(tr('{n} skills brought back').replace('{n}', add.length));
        continue;
      }
    }
  };

  // ---------------------------------------------------------------- sharing
  K.exportSkills = function (list) {
    const data = { kind: 'guava-skills', version: 1, made: new Date().toISOString(), skills: list.map(s => Object.assign({}, s, { builtin: false })) };
    const name = (list.length === 1 ? list[0].name.replace(/[^\w -]+/g, '') : tr('AI skills')) + '.guavaskill';
    GP.download(new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' }), name, 'application/json');
    D().toast(tr('Saved: {n}').replace('{n}', name));
  };
  K.importSkills = async function (file) {
    let f = file;
    if (!f) {
      f = await new Promise(res => {
        const inp = document.createElement('input');
        inp.type = 'file'; inp.accept = '.guavaskill,.json,application/json';
        inp.onchange = () => res(inp.files && inp.files[0]);
        inp.click();
      });
    }
    if (!f) return 0;
    let data;
    try { data = JSON.parse(await f.text()); } catch (e) { await D().alert(tr('That file is not a skill file.'), tr('Open a skill file')); return 0; }
    const list = Array.isArray(data) ? data : (data && data.skills) || (data && data.name && data.steps ? [data] : null);
    if (!Array.isArray(list) || !list.length) { await D().alert(tr('That file holds no skills.'), tr('Open a skill file')); return 0; }
    const have = K.list(), byName = new Map(have.map(s => [s.name, s]));
    let added = 0, replaced = 0;
    for (const raw of list) {
      const sk = Object.assign(blank(), raw, { builtin: false });
      if (!sk.name || !sk.steps) continue;
      const clash = byName.get(sk.name);
      if (clash) {
        const what = await D().modal(tr('Open a skill file'), `<p class="msg">${esc(tr('You already have a skill called "{n}".').replace('{n}', sk.name))}</p>`,
          [{ label: tr('Skip it'), value: 'skip' }, { label: tr('Keep both'), value: 'both' }, { label: tr('Replace mine'), value: 'replace', primary: true }]);
        if (!what || what === 'skip') continue;
        if (what === 'replace') { sk.id = clash.id; replaced++; } else { sk.id = ''; sk.name = tr('{n} (copy)').replace('{n}', sk.name); added++; }
      } else { sk.id = ''; added++; }
      K.save(sk);
    }
    D().toast(tr('{a} skills added, {r} replaced').replace('{a}', added).replace('{r}', replaced));
    return added + replaced;
  };
})();
