/* Guava PDF - checking shop drawings before they go out.
 *
 * A set that leaves the office with a missing sheet reference, an untagged cabinet or no scale under
 * a view comes back as an RFI, and an RFI costs a week. The checks here are the ones a senior
 * drafter runs down by eye on every sheet before it is sent, written out so the computer runs them
 * instead and nobody has to remember the list.
 *
 * A checklist is data, not a paragraph somebody retypes. It is a list of rules the firm keeps,
 * edits and sends to another office, and each rule is one of two sorts:
 *
 *   automatic  Guava PDF can decide this on its own, from what is on the sheet: a sheet number in
 *              the title block, a scale noted, a detail tag that points at a sheet which is
 *              actually in the set, text too small to read when printed. These run on any computer
 *              with no key, no account and nothing switched on.
 *   read it    A rule that needs judgement, such as whether dimensions are to the face of finish.
 *              With an AI key these are read and answered; with no key they are reported as not
 *              checked, by name, rather than quietly passed.
 *
 * That split is the whole point. A check that silently passes because nothing ran is worse than no
 * check at all - it is a sheet going out with a tick against it - so an unchecked rule says so.
 *
 * The result is a `compliance` payload (see js/exchange.js and docs/EXCHANGE.md), which another
 * program can read, and which prints as a report to go in the job file.
 */
(function () {
  'use strict';
  const GP = window.GP, tr = GP.tr;
  const ST = GP.standards = {};
  const S = () => GP.settings;
  const KEY = 'standards_lists';

  // ---- the automatic checks ----
  /* Each one is given the document, a page, and what has already been read off that page, and
   * answers pass / fail / unknown with something a person can act on. They never guess: a check
   * that cannot tell says unknown, which is reported separately from a failure. */
  ST.CHECKS = {
    sheet_number: {
      label: () => tr('Every sheet has a number in the title block'),
      run: (ctx) => ctx.tags.number
        ? { ok: true, found: ctx.tags.number }
        : { ok: false, found: tr('no sheet number was found in the title block') },
    },
    sheet_title: {
      label: () => tr('Every sheet has a title'),
      run: (ctx) => ctx.tags.title
        ? { ok: true, found: ctx.tags.title }
        : { ok: false, found: tr('no sheet title was found') },
    },
    revision: {
      label: () => tr('Every sheet carries a revision'),
      run: (ctx) => ctx.tags.rev
        ? { ok: true, found: ctx.tags.rev }
        : { ok: false, found: tr('no revision was found in the title block') },
    },
    scale_set: {
      label: () => tr('Every sheet has its scale set in Guava PDF'),
      run: (ctx) => ctx.scale.ok
        ? { ok: true, found: ctx.scale.label }
        : { ok: false, found: tr('no scale is set, so nothing on this sheet can be measured') },
    },
    scale_noted: {
      label: () => tr('The scale is printed on the sheet'),
      run: (ctx) => {
        // the way scales are written on drawings: 1/4" = 1'-0", 3" = 1'-0", 1:50, NTS
        const re = /(\d+\s*\/\s*\d+|\d+(?:\.\d+)?)\s*"?\s*=\s*\d+\s*'|1\s*:\s*\d+|\bN\.?T\.?S\.?\b|\bNOT TO SCALE\b/i;
        const m = ctx.text.match(re);
        return m ? { ok: true, found: m[0].trim() } : { ok: false, found: tr('no printed scale was found on the sheet') };
      },
    },
    tags_resolve: {
      label: () => tr('Every detail and elevation tag points at a sheet that is in the set'),
      run: (ctx) => {
        if (!ctx.tags_found) return { ok: null, found: tr('the tags on this sheet were not read') };
        const bad = ctx.tags_found.filter(t => t.sheet && !t.target && t.target !== 0);
        if (!ctx.tags_found.length) return { ok: null, found: tr('no tags were found on this sheet') };
        return bad.length
          ? { ok: false, found: tr('{n} of {m} tags point at a sheet that is not in the set: {list}').replace('{n}', bad.length).replace('{m}', ctx.tags_found.length).replace('{list}', bad.slice(0, 6).map(t => t.sheet).join(', ')) }
          : { ok: true, found: tr('all {n} tags resolve').replace('{n}', ctx.tags_found.length) };
      },
    },
    text_legible: {
      label: () => tr('No text is too small to read when printed'),
      min: 0.07,            // of an inch at full size: about 1/16", the usual floor on a drawing
      run: (ctx, rule) => {
        if (!ctx.smallest) return { ok: null, found: tr('no text was found on this sheet to measure') };
        const floorIn = (rule && rule.min) || 0.07;
        const inches = ctx.smallest.size / 72;
        return inches + 1e-6 >= floorIn
          ? { ok: true, found: tr('the smallest text is {n} inch high').replace('{n}', inches.toFixed(3)) }
          : { ok: false, found: tr('the smallest text is {n} inch high, under the {m} inch floor: "{what}"').replace('{n}', inches.toFixed(3)).replace('{m}', floorIn.toFixed(3)).replace('{what}', ctx.smallest.text.slice(0, 40)) };
      },
    },
    spec_section: {
      label: () => tr('The specification section is named on the sheet'),
      run: (ctx, rule) => {
        const want = String((rule && rule.spec) || '').trim();
        if (want) {
          return ctx.text.toUpperCase().includes(want.toUpperCase())
            ? { ok: true, found: want }
            : { ok: false, found: tr('the sheet does not name section {s}').replace('{s}', want) };
        }
        const m = ctx.text.match(/\b(0?6\s?4\d{2}|0?6\s?2\d{2}|12\s?3\d{2})\b/);     // the millwork sections
        return m ? { ok: true, found: m[0] } : { ok: null, found: tr('no specification section was found; name the one to look for in the rule') };
      },
    },
    no_open_markups: {
      label: () => tr('No markup is still open on a sheet going out'),
      run: (ctx) => {
        const open = (ctx.markups || []).filter(m => !m.status || /open|for review|rework/i.test(m.status));
        return open.length
          ? { ok: false, found: tr('{n} markups are still open').replace('{n}', open.length) }
          : { ok: true, found: tr('nothing is left open') };
      },
    },
  };

  /** The checklist a firm starts with: the things that come back as RFIs most often. */
  ST.starter = () => ({
    id: 'awi-shop-drawings',
    name: tr('Shop drawings - before they go out'),
    about: tr('The run-through a senior drafter does on every sheet. Add your own office rules and the parts of the project specification you want looked for.'),
    rules: [
      { id: 'r1', check: 'sheet_number', severity: 'fail' },
      { id: 'r2', check: 'sheet_title', severity: 'warn' },
      { id: 'r3', check: 'revision', severity: 'warn' },
      { id: 'r4', check: 'scale_set', severity: 'fail' },
      { id: 'r5', check: 'scale_noted', severity: 'warn' },
      { id: 'r6', check: 'tags_resolve', severity: 'fail' },
      { id: 'r7', check: 'text_legible', severity: 'warn', min: 0.07 },
      { id: 'r8', check: 'spec_section', severity: 'warn', spec: '' },
      { id: 'r9', check: 'no_open_markups', severity: 'warn' },
      { id: 'a1', ask: tr('Dimensions are to the face of finish, not to framing.'), severity: 'fail' },
      { id: 'a2', ask: tr('Every cabinet carries a tag that matches the schedule.'), severity: 'fail' },
      { id: 'a3', ask: tr('Hardware is called out, with its finish.'), severity: 'warn' },
      { id: 'a4', ask: tr('Where a sheet has been revised, the change is clouded with its revision number.'), severity: 'warn' },
    ],
  });

  ST.lists = function () {
    let all = S().get(KEY, null);
    if (!Array.isArray(all) || !all.length) { all = [ST.starter()]; S().set(KEY, all); }
    return all;
  };
  ST.find = id => ST.lists().find(l => l.id === id) || ST.lists()[0];
  ST.save = function (list) {
    const all = ST.lists().filter(l => l.id !== list.id);
    all.push(list);
    S().set(KEY, all);
    return list;
  };
  ST.remove = id => S().set(KEY, ST.lists().filter(l => l.id !== id));

  /** Is the AI side available at all? The answer decides what the report can honestly say. */
  ST.aiReady = function () {
    try { const c = GP.ai && GP.ai.config && GP.ai.config(); return !!(c && c.key); } catch (e) { return false; }
  };

  // ---- reading a sheet, once, for every rule that needs it ----
  async function context(doc, i, shared) {
    const ctx = { page: i, text: '', tags: {}, scale: { ok: false, label: '' }, smallest: null, markups: [], tags_found: null };
    try { ctx.text = doc.pageText(i) || ''; } catch (e) { }
    try { ctx.tags = (GP.sets && GP.sets.readTags) ? GP.sets.readTags(doc, i, null, doc.name) : {}; } catch (e) { }
    try { ctx.scale = doc.scale(i); } catch (e) { }
    try { ctx.markups = (doc.markups[i] || []).slice(); } catch (e) { }
    // the smallest text on the sheet, for legibility
    try {
      const st = JSON.parse(doc.stext(i).asJSON());
      let best = null;
      for (const b of st.blocks || []) for (const l of b.lines || []) {
        const size = (l.font && l.font.size) || (l.bbox && l.bbox.h) || 0;
        if (size > 0.2 && String(l.text || '').trim() && (!best || size < best.size)) best = { size, text: String(l.text).trim() };
      }
      ctx.smallest = best;
    } catch (e) { }
    if (shared && Array.isArray(shared.tags)) ctx.tags_found = shared.tags.filter(t => t.page === i);
    return ctx;
  }

  /**
   * Run a checklist over a document. Returns a `compliance` payload.
   * @param {object} doc    the document
   * @param {object} opts   { list, pages, set, cloud, onProgress }
   */
  ST.run = async function (doc, opts = {}) {
    const list = opts.list || ST.find();
    const pages = opts.pages || Array.from({ length: doc.pageCount }, (_, i) => i);
    const X = GP.exchange;
    const auto = (list.rules || []).filter(r => r.check && ST.CHECKS[r.check]);
    const asks = (list.rules || []).filter(r => r.ask);
    const ai = ST.aiReady();
    const checks = [];
    const say = opts.onProgress || (() => { });

    // the detail and elevation tags across the whole set, read once
    let shared = {};
    if (auto.some(r => r.check === 'tags_resolve')) {
      say(tr('Reading the tags across the set...'));
      try {
        const names = [];
        for (let i = 0; i < doc.pageCount; i++) names.push((GP.sheetLinks.sheetNumber(doc, i) || {}).name || '');
        // find() answers { tags, sheets, missing }, or nothing at all when no page looks like a sheet
        const res = await GP.sheetLinks.find(doc, names, {}, () => { }, names);
        shared.tags = res && Array.isArray(res.tags) ? res.tags : null;
        shared.missing = (res && res.missing) || [];
      } catch (e) { shared.tags = null; }
    }

    for (const i of pages) {
      say(tr('Checking page {n} of {m}...').replace('{n}', i + 1).replace('{m}', doc.pageCount));
      await new Promise(r => setTimeout(r, 0));
      const ctx = await context(doc, i, shared);
      const sheet = X.sheetOf(doc, i) || ctx.tags.number || '';
      for (const r of auto) {
        const C = ST.CHECKS[r.check];
        let res;
        try { res = C.run(ctx, r) || {}; } catch (e) { res = { ok: null, found: String(e.message || e).slice(0, 200) }; }
        checks.push({
          rule: r.id, check: r.check, says: (r.label || C.label()),
          how: 'automatic', severity: r.severity || 'warn',
          page: i, sheet,
          result: res.ok === true ? 'pass' : (res.ok === false ? 'fail' : 'unknown'),
          found: String(res.found || '').slice(0, 400),
        });
      }
      for (const r of asks) {
        checks.push({
          rule: r.id, check: '', says: r.ask, how: 'read it',
          severity: r.severity || 'warn', page: i, sheet,
          result: 'not checked',
          found: ai ? tr('waiting to be read') : tr('this rule needs judgement, and no AI key is set on this computer, so nothing has looked at it'),
        });
      }
    }

    const tally = k => checks.filter(c => c.result === k).length;
    return Object.assign(X.envelope('compliance', doc), {
      list: { id: list.id, name: list.name, rules: (list.rules || []).length },
      checkedWith: { automatic: auto.length, judgement: asks.length, ai },
      summary: {
        pass: tally('pass'), fail: tally('fail'), unknown: tally('unknown'), notChecked: tally('not checked'),
        sheets: pages.length,
        // the one number a person wants: can this go out?
        clear: checks.every(c => c.result === 'pass' || c.severity === 'warn'),
      },
      checks,
    });
  };

  ST.rows = function (env) {
    const head = [tr('Sheet'), tr('Page'), tr('Rule'), tr('How'), tr('Result'), tr('Severity'), tr('What was found')];
    return [head].concat((env.checks || []).map(c => [c.sheet, c.page + 1, c.says, c.how, c.result, c.severity, c.found]));
  };

  /** Cloud what failed, on the sheet, so somebody opening the drawing sees it where it matters. */
  ST.cloudFailures = function (doc, env) {
    const fails = (env.checks || []).filter(c => c.result === 'fail');
    if (!fails.length) return 0;
    doc.pushUndo(tr('Mark what the check found'));
    const byPage = new Map();
    for (const c of fails) { const a = byPage.get(c.page) || []; a.push(c); byPage.set(c.page, a); }
    let made = 0;
    for (const [page, list] of byPage) {
      let b;
      try { b = doc.bounds(page); } catch (e) { continue; }
      const m = GP.annotations.create('callout', page, {
        rect: [b[0] + 24, b[1] + 24, b[0] + 320, b[1] + 24 + 16 * (list.length + 1)],
        pts: [[b[0] + 12, b[1] + 12]],
      });
      m.text = tr('Standard check') + ':\n' + list.map(c => '• ' + c.says + ' — ' + c.found).join('\n');
      m.author = tr('Standard check');
      m.status = tr('Open');
      m.props.stroke = '#c0392b';
      doc.markups[page].push(m);
      made++;
    }
    doc.changed('markups');
    return made;
  };
})();
