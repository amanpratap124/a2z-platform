/* Quantity Link: the estimate updates itself as the takeoff is drawn.
 *
 * Bluebeam does this by reaching into a running copy of Excel, which only works on Windows with
 * Excel open. Guava does it the way that survives a VDI session, a Mac, and a workbook that is
 * shut: it keeps a small takeoff workbook of its own up to date on disk, rewritten a moment after
 * every change to a measurement. Your estimate refers to it with an ordinary external reference,
 * and Excel pulls the new figures in when it opens, or on Data > Refresh All.
 *
 * Figures are found by name, not by cell position, so adding a count group never moves another
 * one: the "Cells" sheet is two columns, a name such as "Count: Outlets" or "Area: Kitchen" and its
 * value, so a formula like
 *     =VLOOKUP("Length: Base cabinet", '[Lakeline - takeoff.xlsx]Cells'!$A:$B, 2, FALSE)
 * keeps pointing at the right number however the takeoff grows. */
(function () {
  'use strict';
  const GP = window.GP, tr = GP.tr;
  const D = () => GP.dialogs;
  const Q = {};
  const KEY = 'qlinks';

  Q.links = () => GP.settings.get(KEY, []);
  const keyOf = doc => doc.path || doc.name;
  Q.linkFor = doc => Q.links().find(l => l.doc === keyOf(doc));

  /** Name -> value, for every total worth referring to. */
  Q.cells = function (doc) {
    const rows = GP.reports.measureRows(doc);
    const out = [];
    const add = (k, v, u) => out.push([k, v, u || '']);
    for (const t of GP.reports.measureTotals(rows)) add(t[0], t[2], t[3]);
    for (const t of GP.reports.spaceTotals(rows)) add(t[1] + ' in ' + t[0], t[3], t[4]);
    // each count group by name alone too, because that is how estimators think of them
    for (const r of rows.filter(r => r[6] === 'count' && r[3])) if (!out.some(o => o[0] === 'Count: ' + r[3])) add('Count: ' + r[3], rows.filter(x => x[6] === 'count' && x[3] === r[3]).length, '');
    out.sort((a, b) => String(a[0]).localeCompare(String(b[0])));
    return out;
  };
  /** The workbook Guava keeps: Cells (name, value, unit), Totals, By space, and every measurement. */
  Q.workbook = async function (doc) {
    const rows = GP.reports.measureRows(doc);
    const sheets = [
      { name: 'Cells', rows: [[tr('Name'), tr('Value'), tr('Unit')]].concat(Q.cells(doc)) },
      { name: tr('Totals'), rows: [GP.reports.TOTAL_HEAD()].concat(GP.reports.measureTotals(rows)) },
    ];
    const sp = GP.reports.spaceTotals(rows);
    if (sp.length) sheets.push({ name: tr('By space'), rows: [GP.reports.SPACE_HEAD()].concat(sp) });
    sheets.push({ name: tr('Measurements'), rows: [GP.reports.MEASURE_HEAD].concat(rows) });
    sheets.push({ name: tr('About'), rows: [[tr('Drawing'), doc.name || ''], [tr('Updated'), new Date().toLocaleString()], [tr('Kept up to date by'), 'Guava PDF'], [tr('Refer to figures on the Cells sheet by name, with VLOOKUP, so they stay right as the takeoff grows.'), '']] });
    return GP.exporter.bytes(GP.exporter.xlsxFromRows(sheets));
  };

  // ---------------------------------------------------------------- keeping it up to date
  const timers = new Map();
  let last = new Map();
  function schedule(doc) {
    const link = Q.linkFor(doc);
    if (!link || !link.on) return;
    clearTimeout(timers.get(doc));
    timers.set(doc, setTimeout(() => Q.write(doc, link).catch(() => { }), 1500));
  }
  Q.write = async function (doc, link) {
    link = link || Q.linkFor(doc);
    if (!link) return false;
    const bytes = await Q.workbook(doc);
    const sig = Q.cells(doc).map(c => c.join('=')).join('|');
    if (last.get(link.target) === sig && !link.force) return true;      // nothing changed in the figures
    if (!GP.host || !GP.host.saveFile) return false;
    const res = await GP.host.saveFile(bytes, link.target, link.target.split(/[\\/]/).pop());
    if (res && res.error) {
      // Excel holds an open workbook locked; say so once, try again on the next change
      if (GP.app && !link.warned) { GP.app.status(tr('The takeoff workbook is open in Excel, so it could not be updated. Close it there; Guava tries again on the next change.')); link.warned = true; }
      return false;
    }
    link.warned = false;
    last.set(link.target, sig);
    if (GP.app) GP.app.status(tr('Takeoff workbook updated: {f}').replace('{f}', link.target.split(/[\\/]/).pop()));
    return true;
  };
  GP.on('doc-changed', (doc, what) => { if (what === 'markups' || what === 'scale' || what === 'doc') schedule(doc); });

  // ---------------------------------------------------------------- the command
  Q.open = async function (app) {
    const doc = app.doc();
    if (!doc) return;
    const desktop = !!(GP.host && GP.host.saveFile);
    const link = Q.linkFor(doc);
    if (!desktop) {
      const ok = await D().confirm(tr('A live link needs the desktop app, which can keep a workbook on disk up to date. Here Guava can save the takeoff workbook once, in the same layout, for your estimate to refer to.'), tr('Quantity Link'), tr('Save the workbook'), tr('Cancel'));
      if (ok) GP.download(await Q.workbook(doc), (doc.name || 'drawing').replace(/\.pdf$/i, '') + ' - takeoff.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      return;
    }
    const cells = Q.cells(doc);
    const body = document.createElement('div');
    body.innerHTML = `<p class="hint">${tr('Guava keeps a takeoff workbook up to date on disk, a moment after every change. Your estimate refers to it, and Excel brings the new figures in when it opens or on Data > Refresh All.')}</p>
      ${link ? `<p class="msg">${tr('Linked to {f}').replace('{f}', '<b>' + GP.esc(link.target) + '</b>')} ${link.on ? '' : '<i>(' + tr('paused') + ')</i>'}</p>` : ''}
      <h4>${tr('What is in it now')} <i>(${cells.length})</i></h4>
      <div class="ql-cells"><table class="tbl"><thead><tr><th>${tr('Name')}</th><th>${tr('Value')}</th><th>${tr('Unit')}</th></tr></thead><tbody>
        ${cells.slice(0, 60).map(c => `<tr><td>${GP.esc(c[0])}</td><td>${GP.esc(String(c[1]))}</td><td>${GP.esc(c[2])}</td></tr>`).join('') || `<tr><td colspan="3"><i>${tr('No measurements yet')}</i></td></tr>`}
      </tbody></table></div>
      <h4>${tr('In your estimate')}</h4>
      <code class="ql-f">=VLOOKUP("${GP.esc((cells[0] || ['Count: Outlets'])[0])}", '[${GP.esc(link ? link.target.split(/[\\/]/).pop() : (doc.name || 'drawing').replace(/\.pdf$/i, '') + ' - takeoff.xlsx')}]Cells'!$A:$B, 2, FALSE)</code>
      <p class="hint">${tr('Copy that into a cell, change the name to the figure you want, and it follows the takeoff.')}</p>`;
    const r = await D().modal(tr('Quantity Link'), body, [
      ...(link ? [{ label: tr('Unlink'), value: 'unlink' }, { label: link.on ? tr('Pause') : tr('Resume'), value: 'toggle' }] : []),
      { label: tr('Close'), value: null },
      { label: link ? tr('Update now') : tr('Link to a workbook...'), value: link ? 'now' : 'link', primary: true },
    ], { wide: true });
    if (!r) return;
    const all = Q.links().filter(l => l.doc !== keyOf(doc));
    if (r === 'unlink') { GP.settings.set(KEY, all); return D().toast(tr('Unlinked; the workbook stays where it is')); }
    if (r === 'toggle') { link.on = !link.on; GP.settings.set(KEY, all.concat([link])); return D().toast(link.on ? tr('Updating again') : tr('Paused')); }
    if (r === 'now') { const ok = await Q.write(doc, Object.assign({}, link, { force: true })); return D().toast(ok ? tr('Takeoff workbook updated') : tr('It could not be written: is it open in Excel?')); }
    // a new link: choose where the workbook goes, write it once, keep it up to date from now on
    const bytes = await Q.workbook(doc);
    const target = await GP.host.saveFile(bytes, null, (doc.name || 'drawing').replace(/\.pdf$/i, '') + ' - takeoff.xlsx');
    if (!target || (target && target.error)) return;
    const nl = { doc: keyOf(doc), target, on: true, made: new Date().toISOString() };
    GP.settings.set(KEY, all.concat([nl]));
    last.set(target, Q.cells(doc).map(c => c.join('=')).join('|'));
    D().alert(tr('Linked. {f} is updated a moment after every change to a measurement on this drawing.').replace('{f}', target), tr('Quantity Link'));
  };

  GP.quantityLink = Q;
})();
