/* Reports: the markups and the takeoff as a document people outside the drawing office can read.
 *
 * A review log in Word is what a general contractor asks for with a submittal; a takeoff in Excel is
 * what an estimator wants. Both come out of the same markups, so one command makes either, over one
 * sheet, the whole drawing or every drawing open, and the measurements carry their values and groups
 * rather than appearing as "a measurement". Your own markup columns come through too. */
(function () {
  'use strict';
  const GP = window.GP, tr = GP.tr;
  const D = () => GP.dialogs;
  const A = () => GP.annotations;
  const R = {};

  const x = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const sheetOf = (doc, i) => { try { const s = GP.sheetLinks.sheetNumber(doc, i); return s ? s.name : ''; } catch (e) { return ''; } };

  R.COMMENT_HEAD = [tr('Sheet'), tr('Page'), tr('Type'), tr('Comment'), tr('Measurement'), tr('Author'), tr('Date'), tr('Status'), tr('Layer')];
  R.MEASURE_HEAD = [tr('Sheet'), tr('Page'), tr('Type'), tr('Group'), tr('Measurement'), tr('Value'), tr('Unit'), tr('Comment'), tr('Scale'), tr('Space')];
  R.TOTAL_HEAD = () => [tr('Type'), tr('Items'), tr('Total'), tr('Unit')];
  R.SPACE_HEAD = () => [tr('Space'), tr('Type'), tr('Items'), tr('Total'), tr('Unit')];

  /** One row per markup, for a review log. */
  R.commentRows = function (doc, pages) {
    const cols = GP.panels.columns();
    const out = [];
    for (const m of doc.allMarkups()) {
      if (pages && !pages.includes(m.page)) continue;
      if (m.kind === 'table' || m.kind === 'legend') continue;        // a table does not list itself
      const meas = A().isMeasure(m.kind) ? GP.measure.measureText(m.kind, m.pts, doc.scaleFor(m), m.props.group, m.props).replace(/\n/g, '; ') : '';
      out.push([
        sheetOf(doc, m.page), m.page + 1, A().LABELS[m.kind] || m.kind,
        m.text || m.props.selected_text || m.props.label || '', meas,
        m.author || '', (m.modified || m.created || '').slice(0, 10), m.status || '', m.layer || '',
      ].concat(cols.map(c => { const v = (m.props.custom || {})[c.name]; return v == null ? '' : v; })));
    }
    out.sort((a, b) => (a[1] - b[1]) || String(a[2]).localeCompare(String(b[2])));
    return out;
  };
  /** One row per measurement, plus the totals by type and group. */
  R.measureRows = function (doc, pages) {
    const M = GP.measure, out = [];
    for (const m of doc.allMarkups()) {
      if (!A().isMeasure(m.kind)) continue;
      if (pages && !pages.includes(m.page)) continue;
      const sc = doc.scaleFor(m);
      const [val, unit] = M.rawValues(m.kind, m.pts, sc, m.props);
      out.push([
        sheetOf(doc, m.page), m.page + 1, A().LABELS[m.kind] || m.kind, m.props.group || '',
        M.measureText(m.kind, m.pts, sc, m.props.group, m.props).replace(/\n/g, '; '),
        +(+val).toFixed(4), unit, m.text || '', sc.label || '',
        GP.spaces ? GP.spaces.nameAt(doc, m) : '',
      ]);
    }
    out.sort((a, b) => (a[1] - b[1]) || String(a[2]).localeCompare(String(b[2])));
    return out;
  };
  /** Totals: [type + group, items, total, unit]. */
  R.measureTotals = function (rows) {
    const g = new Map();
    for (const r of rows) {
      const key = r[2] + (r[3] ? ': ' + r[3] : '') + '|' + r[6];
      const t = g.get(key) || { label: r[2] + (r[3] ? ': ' + r[3] : ''), unit: r[6], total: 0, n: 0 };
      t.total += +r[5] || 0; t.n++; g.set(key, t);
    }
    return [...g.values()].map(t => [t.label, t.n, t.unit === 'count' ? t.n : +t.total.toFixed(3), t.unit === 'count' ? '' : t.unit]);
  };
  /** Totals by space: [space, type + group, items, total, unit]. Measurements outside every space
   *  are totalled as "Not in a space", so nothing quietly drops out of the takeoff. */
  R.spaceTotals = function (rows) {
    if (!rows.some(r => r[9])) return [];
    const g = new Map();
    for (const r of rows) {
      const sp = r[9] || tr('Not in a space');
      const key = sp + '|' + r[2] + (r[3] ? ': ' + r[3] : '') + '|' + r[6];
      const t = g.get(key) || { sp, label: r[2] + (r[3] ? ': ' + r[3] : ''), unit: r[6], total: 0, n: 0 };
      t.total += +r[5] || 0; t.n++; g.set(key, t);
    }
    return [...g.values()].sort((a, b) => GP.sets ? GP.sets.compare(a.sp, b.sp) : a.sp.localeCompare(b.sp))
      .map(t => [t.sp, t.label, t.n, t.unit === 'count' ? t.n : +t.total.toFixed(3), t.unit === 'count' ? '' : t.unit]);
  };
  R.csv = rows => rows.map(r => r.map(c => {
    const s = String(c == null ? '' : c);
    return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }).join(',')).join('\r\n');

  // ---------------------------------------------------------------- Word
  /** A Word document from headings and tables: [{ h: 'Heading' } | { p: 'text' } | { rows, head }] */
  R.docx = function (title, blocks) {
    const P = (t, style) => `<w:p>${style ? `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>` : ''}<w:r><w:t xml:space="preserve">${x(t)}</w:t></w:r></w:p>`;
    const cell = (t, bold, w) => `<w:tc><w:tcPr><w:tcW w:w="${w}" w:type="dxa"/>${bold ? '<w:shd w:val="clear" w:fill="EDF1DC"/>' : ''}</w:tcPr><w:p><w:pPr><w:spacing w:before="20" w:after="20"/></w:pPr><w:r><w:rPr>${bold ? '<w:b/>' : ''}<w:sz w:val="18"/></w:rPr><w:t xml:space="preserve">${x(t)}</w:t></w:r></w:p></w:tc>`;
    let body = `<w:p><w:pPr><w:pStyle w:val="Title"/></w:pPr><w:r><w:rPr><w:b/><w:sz w:val="36"/></w:rPr><w:t xml:space="preserve">${x(title)}</w:t></w:r></w:p>`;
    for (const b of blocks) {
      // a block may carry a heading and a table together, so each part is written in turn
      if (b.h) body += `<w:p><w:pPr><w:spacing w:before="240" w:after="80"/></w:pPr><w:r><w:rPr><w:b/><w:sz w:val="26"/></w:rPr><w:t xml:space="preserve">${x(b.h)}</w:t></w:r></w:p>`;
      if (b.p) body += P(b.p);
      if (b.rows) {
        const n = (b.head || b.rows[0] || []).length || 1;
        const w = Math.floor(14400 / n);
        const widths = `<w:tblGrid>${Array(n).fill(`<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid>`;
        const head = b.head ? `<w:tr><w:trPr><w:tblHeader/></w:trPr>${b.head.map(h => cell(h, true, w)).join('')}</w:tr>` : '';
        const rows = b.rows.map(r => `<w:tr>${Array.from({ length: n }, (_, k) => cell(r[k], false, w)).join('')}</w:tr>`).join('');
        body += `<w:tbl><w:tblPr><w:tblW w:w="14400" w:type="dxa"/><w:tblBorders>${['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map(e => `<w:${e} w:val="single" w:sz="4" w:color="C9D39C"/>`).join('')}</w:tblBorders></w:tblPr>${widths}${head}${rows}</w:tbl><w:p/>`;
      }
    }
    const files = [
      { name: '[Content_Types].xml', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>' },
      { name: '_rels/.rels', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>' },
      { name: 'word/document.xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}<w:sectPr><w:pgSz w:w="15840" w:h="12240" w:orient="landscape"/><w:pgMar w:top="720" w:right="720" w:bottom="720" w:left="720"/></w:sectPr></w:body></w:document>` },
    ];
    return GP.exporter.zip(files);
  };

  /** One log file, Word or Excel, from a header row plus rows. Used by batch processing. */
  R.logFile = function (base, rowsWithHead, fmt, subtitle) {
    const head = rowsWithHead[0], rows = rowsWithHead.slice(1);
    if (fmt === 'xlsx') return {
      name: base + ' - ' + tr('review log') + '.xlsx',
      data: GP.exporter.xlsxFromRows([{ name: tr('Review log'), rows: rowsWithHead }]),
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    };
    return {
      name: base + ' - ' + tr('review log') + '.docx',
      data: R.docx(tr('Markup review log'), [
        { p: (subtitle || base) + ' · ' + GP.today() + ' · ' + tr('{n} markups').replace('{n}', rows.length) },
        { head, rows },
      ]),
      type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    };
  };

  // ---------------------------------------------------------------- the command
  R.open = async function (app) {
    const doc = app.doc();
    if (!doc) return;
    const many = app.docs.length > 1;
    const r = await D().form(tr('Review log and takeoff report'), [
      { key: 'what', label: tr('Include'), type: 'select', value: 'both', options: [
        ['both', tr('Markups and measurements')], ['comments', tr('Markups only')], ['measures', tr('Measurements only')],
      ] },
      { key: 'scope', label: tr('From'), type: 'select', value: 'doc', options: [
        ['page', tr('This sheet')], ['doc', tr('This document')],
      ].concat(many ? [['open', tr('Every document open ({n})').replace('{n}', app.docs.length)]] : []) },
      { key: 'fmt', label: tr('As'), type: 'select', value: 'docx', options: [
        ['docx', tr('Word document (.docx)')], ['xlsx', tr('Excel workbook (.xlsx)')], ['csv', tr('CSV (one table)')],
      ] },
      { key: 'totals', label: tr('Totals by type and group'), type: 'checkbox', value: true },
      { key: 'costed', label: tr('Your own columns, with the rates'), type: 'checkbox', value: true },
      { type: 'html', html: `<p class="hint">${tr('Measurements come through with their value, unit, group and the sheet scale, and your own markup columns are included.')}</p>` },
    ], { ok: tr('Make the report'), wide: true });
    if (!r) return;

    const docs = r.scope === 'open' ? app.docs.map(d => d.doc) : [doc];
    const pages = r.scope === 'page' ? [app.view().currentPage()] : null;
    const wantC = r.what !== 'measures', wantM = r.what !== 'comments';
    const multi = docs.length > 1;
    let cRows = [], mRows = [];
    for (const d of docs) {
      const pre = multi ? [d.name] : [];
      if (wantC) cRows = cRows.concat(R.commentRows(d, pages).map(x2 => pre.concat(x2)));
      if (wantM) mRows = mRows.concat(R.measureRows(d, pages).map(x2 => pre.concat(x2)));
    }
    if (!cRows.length && !mRows.length) return D().alert(tr('There is nothing to report: no markups or measurements in that range.'));
    const cHead = (multi ? [tr('File')] : []).concat(R.COMMENT_HEAD, GP.panels.columns().map(c => c.name));
    const mHead = (multi ? [tr('File')] : []).concat(R.MEASURE_HEAD);
    const totals = wantM && r.totals ? R.measureTotals(mRows.map(row => multi ? row.slice(1) : row)) : [];
    /* The firm's own columns go in as their own table: the quantity, the waste, the rate and the
     * money, with the rates the drawing was priced at. One document at a time - rates belong to a
     * job, so adding up two jobs' columns would be nonsense. */
    let costed = null;
    if (wantM && r.costed && !multi) {
      try { const c = GP.columns.rows(doc, pages ? pages[0] : null); if (c.table.cols.length > 1 && c.body.length) costed = c; }
      catch (e) { costed = null; }
    }
    const base = GP.basename(multi ? tr('Drawings') : doc.name);
    const title = r.what === 'measures' ? tr('Takeoff report') : r.what === 'comments' ? tr('Markup review log') : tr('Review log and takeoff');
    const sub = (multi ? tr('{n} drawings').replace('{n}', docs.length) : doc.name) + ' · ' + GP.today()
      + (r.scope === 'page' ? ' · ' + tr('Page {n}').replace('{n}', pages[0] + 1) : '');

    if (r.fmt === 'csv') {
      const rows = wantC && cRows.length ? [cHead].concat(cRows) : [mHead].concat(mRows);
      // one table per file in CSV, so the costed one goes beside it rather than jumbled in
      if (costed) GP.download(R.csv(costed.all), base + ' - ' + tr('costed takeoff') + '.csv', 'text/csv');
      return GP.download(R.csv(rows), base + ' - ' + title + '.csv', 'text/csv');
    }
    if (r.fmt === 'xlsx') {
      const sheets = [];
      if (totals.length) sheets.push({ name: tr('Totals'), rows: [[tr('Type'), tr('Items'), tr('Total'), tr('Unit')]].concat(totals) });
      const bySpace = wantM && r.totals ? R.spaceTotals(mRows.map(row => multi ? row.slice(1) : row)) : [];
      if (bySpace.length) sheets.push({ name: tr('By space'), rows: [R.SPACE_HEAD()].concat(bySpace) });
      if (wantC && cRows.length) sheets.push({ name: tr('Markups'), rows: [cHead].concat(cRows) });
      if (wantM && mRows.length) sheets.push({ name: tr('Measurements'), rows: [mHead].concat(mRows) });
      if (costed) sheets.push({ name: tr('Costed'), rows: costed.all });
      return GP.download(GP.exporter.xlsxFromRows(sheets), base + ' - ' + title + '.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    }
    const blocks = [{ p: sub }];
    if (totals.length) blocks.push({ h: tr('Totals'), head: [tr('Type'), tr('Items'), tr('Total'), tr('Unit')], rows: totals });
    const bySpaceW = wantM && r.totals ? R.spaceTotals(mRows.map(row => multi ? row.slice(1) : row)) : [];
    if (bySpaceW.length) blocks.push({ h: tr('By space'), head: R.SPACE_HEAD(), rows: bySpaceW });
    if (wantC && cRows.length) blocks.push({ h: tr('Markups') + ' (' + cRows.length + ')', head: cHead, rows: cRows });
    if (costed) blocks.push({ h: tr('Costed takeoff'), head: costed.head, rows: costed.body.concat([costed.foot]) });
    if (wantM && mRows.length) blocks.push({ h: tr('Measurements') + ' (' + mRows.length + ')', head: mHead, rows: mRows });
    GP.download(R.docx(title, blocks), base + ' - ' + title + '.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
  };

  GP.reports = R;
})();
