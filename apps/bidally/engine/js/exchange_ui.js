/* Guava PDF - Exchange, as a person uses it.
 *
 * The data shapes live in js/exchange.js; this is the two doors into them. Send out puts the job on
 * disk in whichever shape is wanted. Bring in reads one back, says what it is about to do, and does
 * it as a single step that can be taken back.
 *
 * The principle throughout: nothing here needs another program to be useful. Send a takeoff out and
 * you have a file you can open in Excel, email to an estimator or keep in the job folder. When
 * Bidally or Submittal Hub is ready it reads the same file, and nothing on this side changes.
 */
(function () {
  'use strict';
  const GP = window.GP, tr = GP.tr;
  const U = GP.exchangeUI = {};
  const X = () => GP.exchange;
  const esc = s => GP.esc(String(s == null ? '' : s));

  /** What can be sent out, in the order a job happens. */
  U.KINDS = () => [
    { kind: 'sheets', label: tr('Sheet list'), about: tr('Every sheet with its number, title, revision and discipline.') },
    { kind: 'markups', label: tr('Markups as data'), about: tr('Every markup with its geometry, text, author and status - so another program can read, total or draw them.') },
    { kind: 'takeoff', label: tr('Takeoff lines'), about: tr('Every measurement as a line with its raw value and unit, plus totals by type and group. What an estimate is built from.') },
    { kind: 'compliance', label: tr('Standards check'), about: tr('A run through your checklist, sheet by sheet: what passed, what failed, and what nothing has looked at.') },
    { kind: 'submittal', label: tr('Submittal package'), about: tr('The approved sheets, a transmittal and a manifest, as one zip to send on.') },
    { kind: 'field', label: tr('Take onto site'), about: tr('The set and its markups in one file, to work on with no connection and bring back afterwards.') },
  ];

  // ---------------------------------------------------------------- send out
  U.sendOut = async function (app, which) {
    const doc = app.doc();
    if (!doc) return GP.dialogs.alert(tr('Open a drawing first.'), tr('Send out'));
    const kinds = U.KINDS();
    const r = await GP.dialogs.form(tr('Send out'), [
      { key: 'kind', label: tr('What to send'), type: 'select', options: kinds.map(k => [k.kind, k.label]), value: which || 'takeoff' },
      { key: 'what', label: tr('Pages'), value: '', placeholder: tr('all of them, or 1-20') },
      { type: 'html', html: `<div class="xch-about hint">${esc(kinds[0].about)}</div>` },
      { key: 'also', label: tr('Alongside the data'), type: 'select', options: [['csv', tr('A spreadsheet as well (.csv)')], ['none', tr('Just the data')]], value: 'csv' },
      { type: 'html', html: `<p class="hint">${esc(tr('The data is plain JSON in one documented shape. Any program can read it, and the shape is written up in docs/EXCHANGE.md - so software can be built against it with Guava PDF installed nowhere.'))}</p>` },
    ], {
      onOpen: el => {
        const sel = el.querySelector('[name=kind]'), about = el.querySelector('.xch-about');
        const show = () => { const k = kinds.find(x => x.kind === sel.value); about.textContent = k ? k.about : ''; };
        sel.onchange = show; show();
      },
    });
    if (!r) return;
    const pages = U.pagesOf(r.what, doc.pageCount);
    try { await U.write(app, doc, r.kind, pages, r.also === 'csv'); }
    catch (e) { GP.dialogs.alert(String(e.message || e), tr('Send out')); }
  };

  /** "1-20", "5", "" -> a page list, or null for all of them. */
  U.pagesOf = function (text, n) {
    const t = String(text || '').trim();
    if (!t) return null;
    const out = new Set();
    for (const part of t.split(/[,;]+/)) {
      const m = part.trim().match(/^(\d+)\s*(?:[-–]\s*(\d+))?$/);
      if (!m) continue;
      const a = GP.clamp(+m[1] - 1, 0, n - 1), b = m[2] ? GP.clamp(+m[2] - 1, a, n - 1) : a;
      for (let i = a; i <= b; i++) out.add(i);
    }
    return out.size ? [...out].sort((x, y) => x - y) : null;
  };

  U.write = async function (app, doc, kind, pages, withCsv) {
    const Xx = X();
    const base = (Xx.project(doc).number ? Xx.project(doc).number + ' - ' : '') + GP.basename(doc.name || 'guava');

    if (kind === 'submittal') return U.submittal(app, doc, pages);
    if (kind === 'field') return U.field(app, doc);
    if (kind === 'compliance') return U.check(app, doc, pages);

    const env = kind === 'sheets' ? Xx.sheets(doc)
      : kind === 'markups' ? Xx.markups(doc, pages)
        : Xx.takeoff(doc, pages);
    const count = kind === 'sheets' ? env.sheets.length : (kind === 'markups' ? env.markups.length : env.lines.length);
    if (!count) {
      const none = kind === 'markups' ? tr('There are no markups on these pages to send.') : (kind === 'takeoff' ? tr('There are no measurements on these pages to send. Measure something first, and set the sheet scale so the numbers mean something.') : tr('There is nothing to send.'));
      return GP.dialogs.alert(none, tr('Send out'));
    }
    await Xx.save(env, doc, base + '.' + kind + Xx.EXT);
    if (withCsv) {
      const rows = kind === 'sheets' ? Xx.sheetRows(env) : (kind === 'markups' ? Xx.markupRows(env) : Xx.takeoffRows(env));
      GP.download(GP.reports.csv(rows), base + '.' + kind + '.csv', 'text/csv');
      if (kind === 'takeoff') GP.download(GP.reports.csv(Xx.totalRows(env)), base + '.totals.csv', 'text/csv');
    }
    GP.dialogs.toast(tr('{n} {what} sent out.').replace('{n}', count).replace('{what}', kind === 'sheets' ? tr('sheets') : (kind === 'markups' ? tr('markups') : tr('takeoff lines'))), 5000);
  };

  // ---------------------------------------------------------------- the standards check
  U.check = async function (app, doc, pages) {
    const ST = GP.standards;
    const lists = ST.lists();
    const r = await GP.dialogs.form(tr('Check against our standard'), [
      { key: 'list', label: tr('Checklist'), type: 'select', options: lists.map(l => [l.id, l.name]), value: lists[0].id },
      { key: 'cloud', label: tr('Mark what fails on the sheet'), type: 'checkbox', value: true },
      { type: 'html', html: `<p class="hint">${esc(ST.aiReady()
        ? tr('The rules Guava PDF can decide for itself run here and now. The ones that need judgement are read by AI.')
        : tr('The rules Guava PDF can decide for itself run here and now. The ones that need judgement need an AI key, and with none set they are reported as not checked rather than passed - a tick nothing earned is worse than no tick.'))}</p>` },
    ]);
    if (!r) return;
    const list = ST.find(r.list);
    let env;
    await GP.dialogs.busy(tr('Checking...'), async (set) => { env = await ST.run(doc, { list, pages, onProgress: set }); });
    const s = env.summary;
    if (r.cloud) env.marked = ST.cloudFailures(doc, env);
    const base = (X().project(doc).number ? X().project(doc).number + ' - ' : '') + GP.basename(doc.name || 'guava');
    await X().save(env, doc, base + '.compliance' + X().EXT);
    GP.download(GP.reports.csv(ST.rows(env)), base + '.compliance.csv', 'text/csv');
    const fails = env.checks.filter(c => c.result === 'fail');
    await GP.dialogs.html(tr('Standards check'), `
      <p><b>${esc(s.clear ? tr('Nothing serious is in the way.') : tr('{n} things need attention before this goes out.').replace('{n}', s.fail))}</b></p>
      <table class="dir-tab"><tr><th>${tr('Passed')}</th><th>${tr('Failed')}</th><th>${tr('Could not tell')}</th><th>${tr('Not checked')}</th></tr>
      <tr><td>${s.pass}</td><td>${s.fail}</td><td>${s.unknown}</td><td>${s.notChecked}</td></tr></table>
      ${fails.length ? `<h4>${tr('What failed')}</h4><div class="mk-table" style="max-height:34vh"><pre class="report">${esc(fails.map(c => (c.sheet || ('p' + (c.page + 1))) + '  ' + c.says + '\n        ' + c.found).join('\n'))}</pre></div>` : ''}
      ${s.notChecked ? `<p class="hint">${esc(tr('{n} rules need judgement and nothing has looked at them. They are listed in the file, so the report does not pretend they passed.').replace('{n}', s.notChecked))}</p>` : ''}
      <p class="hint">${esc(tr('The check is saved beside the drawing, as data and as a spreadsheet.'))}</p>`, { wide: true });
  };

  // ---------------------------------------------------------------- the packages
  U.submittal = async function (app, doc, pages) {
    const Xx = X();
    const sheets = Xx.sheets(doc).sheets.filter(s => !pages || pages.includes(s.page));
    const p = Xx.project(doc);
    const r = await GP.dialogs.form(tr('Submittal package'), [
      { key: 'number', label: tr('Transmittal number'), value: '' },
      { key: 'subject', label: tr('Subject'), value: [p.number, p.name, tr('millwork shop drawings')].filter(Boolean).join(' - ') },
      { key: 'to', label: tr('To'), value: p.client || '' },
      { key: 'from', label: tr('From'), value: (Xx.envelope('submittal', doc).by.org) || '' },
      { key: 'purpose', label: tr('For'), type: 'select', options: [['For approval', tr('Approval')], ['For record', tr('Record')], ['For construction', tr('Construction')]], value: 'For approval' },
      { key: 'spec', label: tr('Specification section'), value: '' },
      { key: 'note', label: tr('Note'), type: 'textarea', value: '' },
      { key: 'pdf', label: tr('Put the sheets in as a PDF'), type: 'checkbox', value: true },
      { type: 'html', html: `<p class="hint">${esc(tr('{n} sheets go in the package.').replace('{n}', sheets.length))}</p>` },
    ]);
    if (!r) return;
    const stamped = sheets.map(s => Object.assign({}, s, { approved: true, approvedBy: Xx.envelope('submittal', doc).by.user, approvedOn: new Date().toISOString(), pdf: r.pdf ? GP.basename(doc.name || 'set') + '.pdf' : '' }));
    const env = Xx.submittal(doc, stamped, r);
    let pdfs = [];
    if (r.pdf) {
      await GP.dialogs.busy(tr('Putting the package together...'), async () => {
        const bytes = await doc.toBytes();
        pdfs = [{ name: GP.basename(doc.name || 'set') + '.pdf', data: new Uint8Array(bytes) }];
      });
    }
    const zip = await Xx.submittalZip(doc, env, pdfs);
    const name = ((r.number ? r.number + ' - ' : '') + (p.number ? p.number + ' ' : '') + tr('submittal')) + '.zip';
    GP.download(zip, name, 'application/zip');
    GP.dialogs.toast(tr('Package ready: {n} sheets.').replace('{n}', stamped.length), 5000);
  };

  U.field = async function (app, doc) {
    const Xx = X();
    const r = await GP.dialogs.form(tr('Take onto site'), [
      { key: 'forWhat', label: tr('What for'), value: tr('Site measure') },
      { key: 'takenBy', label: tr('Taken by'), value: GP.author() },
      { key: 'pdf', label: tr('Put the drawing in as well'), type: 'checkbox', value: true },
      { type: 'html', html: `<p class="hint">${esc(tr('One file with the sheets, their scales and every markup. Work on it away from the office, then bring it back with Bring in.'))}</p>` },
    ]);
    if (!r) return;
    const env = Xx.field(doc, Object.assign({ pdf: r.pdf ? GP.basename(doc.name || 'set') + '.pdf' : '' }, r));
    let bytes = null;
    if (r.pdf) await GP.dialogs.busy(tr('Putting it together...'), async () => { bytes = new Uint8Array(await doc.toBytes()); });
    const zip = await Xx.fieldZip(doc, env, bytes);
    GP.download(zip, GP.basename(doc.name || 'set') + ' - ' + tr('site') + '.zip', 'application/zip');
    GP.dialogs.toast(tr('Ready to take out: {n} markups on {m} sheets.').replace('{n}', env.markups.length).replace('{m}', env.sheets.length), 5000);
  };

  // ---------------------------------------------------------------- bring in
  U.bringInFile = async function (app) {
    const doc = app.doc();
    if (!doc) return GP.dialogs.alert(tr('Open the drawing this belongs to first.'), tr('Bring in'));
    const list = await GP.pickFiles('.json,application/json');
    if (!list || !list.length) return;
    const bytes = await GP.readFile(list[0]);
    const r = X().read(new TextDecoder().decode(bytes));
    if (r.error) return GP.dialogs.alert(r.error, tr('Bring in'));
    return U.bringIn(app, doc, r.env, list[0].name);
  };

  /** Say what the file holds and what will happen, then do it in one step that can be undone. */
  U.bringIn = async function (app, doc, env, name) {
    const Xx = X();
    const kind = env.kind;
    const counts = {
      markups: (env.markups || []).length, lines: (env.lines || []).length,
      sheets: (env.sheets || []).length, checks: (env.checks || []).length,
    };
    const from = env.by || {}, p = env.project || {};
    const canBring = ['markups', 'takeoff', 'field'].includes(kind);
    const what = kind === 'markups' ? tr('{n} markups').replace('{n}', counts.markups)
      : kind === 'takeoff' ? tr('{n} takeoff lines').replace('{n}', counts.lines)
        : kind === 'field' ? tr('{n} markups from site').replace('{n}', counts.markups)
          : kind === 'sheets' ? tr('{n} sheets').replace('{n}', counts.sheets)
            : tr('{n} checks').replace('{n}', counts.checks);
    const r = await GP.dialogs.form(tr('Bring in'), [
      { type: 'html', html: `<div class="form">
        <label>${tr('The file holds')}</label><div><b>${esc(what)}</b> (${esc(kind)})</div>
        <label>${tr('From')}</label><div>${esc([from.user, from.org].filter(Boolean).join(' · ')) || '<i>' + tr('not said') + '</i>'}</div>
        <label>${tr('Project')}</label><div>${esc([p.number, p.name].filter(Boolean).join(' - ')) || '<i>' + tr('not said') + '</i>'}</div>
        <label>${tr('Made')}</label><div>${esc(String(env.made || '').slice(0, 16).replace('T', ' '))}</div>
        <label>${tr('Of')}</label><div>${esc((env.source || {}).file || '')}</div>
      </div>` },
      ...(canBring ? [{ key: 'shift', label: tr('Put it on page'), value: '1', placeholder: '1' }] : []),
      { type: 'html', html: `<p class="hint">${esc(canBring
        ? tr('It goes onto the drawing in front as one step, so Undo takes it straight back off.')
        : tr('This kind is a record rather than something to draw. Guava PDF will show you what is in it.'))}</p>` },
    ]);
    if (!r) return;

    if (kind === 'sheets') {
      const rows = Xx.sheetRows(env);
      return GP.dialogs.html(tr('Sheet list'), `<div class="mk-table" style="max-height:60vh"><pre class="report">${esc(rows.map(x => x.join('  |  ')).join('\n'))}</pre></div>`, { wide: true });
    }
    if (kind === 'compliance' || kind === 'revision' || kind === 'submittal') {
      const rows = kind === 'compliance' ? GP.standards.rows(env) : (kind === 'revision' ? Xx.revisionRows(env) : Xx.submittalRows(env));
      return GP.dialogs.html(tr('Bring in'), `<div class="mk-table" style="max-height:60vh"><pre class="report">${esc(rows.map(x => x.join('  |  ')).join('\n'))}</pre></div>`, { wide: true });
    }
    // the page it lands on: 1 means where it was written from, so the shift is the difference
    const onto = Math.max(1, parseInt(r.shift, 10) || 1) - 1;
    const first = kind === 'takeoff' ? ((env.lines[0] || {}).page || 0) : ((env.markups[0] || {}).page || 0);
    const shift = onto - first;
    const res = kind === 'takeoff' ? Xx.importTakeoff(doc, env, { pageShift: shift })
      : kind === 'field' ? Xx.importField(doc, env, { pageShift: shift })
        : Xx.importMarkups(doc, env, { pageShift: shift });
    if (res.added) app.view().gotoPage(Math.max(0, onto));
    const lines = [tr('{n} brought in.').replace('{n}', res.added)];
    if (res.skipped) lines.push(tr('{n} were left out: they name a page this drawing does not have, or a kind Guava PDF does not know.').replace('{n}', res.skipped));
    if (res.numbersOnly) lines.push(tr('{n} lines were numbers only, with nothing to draw on the sheet. They are in the file but not on the drawing.').replace('{n}', res.numbersOnly));
    if (res.takenBy) lines.push(tr('Taken out by {who} for {why}.').replace('{who}', res.takenBy).replace('{why}', res.forWhat || tr('site work')));
    GP.dialogs.toast(lines.join(' '), 8000);
  };

  // ---------------------------------------------------------------- the revision delta
  U.revision = async function (app) {
    const docs = app.docs.map((d, i) => [String(i), d.doc.name]);
    if (docs.length < 2) return GP.dialogs.alert(tr('Open both revisions first - the old one and the new one.'), tr('What changed'));
    const r = await GP.dialogs.form(tr('What changed, and what it costs'), [
      { key: 'was', label: tr('The old revision'), type: 'select', options: docs, value: docs[0][0] },
      { key: 'now', label: tr('The new revision'), type: 'select', options: docs, value: docs[1][0] },
      { type: 'html', html: `<p class="hint">${esc(tr('Guava PDF takes the quantities off both revisions and subtracts, so you see what moved and by how much. This is arithmetic, not guesswork, and needs no AI.'))}</p>` },
    ]);
    if (!r || r.was === r.now) return;
    const a = app.docs[+r.was].doc, b = app.docs[+r.now].doc;
    const Xx = X();
    const env = Xx.revision(Xx.takeoff(a), Xx.takeoff(b), { fromRev: '', toRev: '' });
    if (!env.estimate.length) return GP.dialogs.alert(tr('The quantities are the same on both revisions. Nothing has moved that Guava PDF can measure.'), tr('What changed'));
    const base = (Xx.project(b).number ? Xx.project(b).number + ' - ' : '') + tr('revision');
    await Xx.save(env, b, base + X().EXT);
    GP.download(GP.reports.csv(Xx.revisionRows(env)), base + '.csv', 'text/csv');
    const rows = env.estimate.map(e => `${(e.label || e.type).padEnd(12)} ${(e.group || '-').padEnd(18)} ${String(e.was).padStart(12)} ${String(e.now).padStart(12)} ${(e.delta > 0 ? '+' : '') + e.delta}  ${e.unit}`);
    await GP.dialogs.html(tr('What changed'), `
      <p>${esc(tr('{n} quantities moved between the two revisions.').replace('{n}', env.estimate.length))}</p>
      <div class="mk-table" style="max-height:50vh"><pre class="report">${esc([tr('Type').padEnd(12) + ' ' + tr('Group').padEnd(18) + ' ' + tr('Was').padStart(12) + ' ' + tr('Now').padStart(12) + ' ' + tr('Change')].concat(rows).join('\n'))}</pre></div>
      <p class="hint">${esc(tr('Saved beside the drawing, as data and as a spreadsheet. To see what moved on the sheets themselves, use Compare documents.'))}</p>`, { wide: true });
  };
})();
