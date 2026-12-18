/* A web page as a sheet.
 *
 * Useful for the things that only live on a website: a manufacturer's spec page, a code section, a
 * supplier's cut sheet, a shipping confirmation. The desktop app loads the page in a window of its
 * own and prints it, so the text stays text, links stay links and the sheet can be marked up like any
 * other. In a browser Guava cannot reach another site, and says so rather than failing quietly. */
(function () {
  'use strict';
  const GP = window.GP, tr = GP.tr;
  const D = () => GP.dialogs;
  const W = {};

  W.can = () => !!(GP.host && GP.host.webToPdf);

  W.fields = () => [
    { key: 'url', label: tr('Web address'), value: '', hint: 'https://...' },
    { key: 'pageSize', label: tr('Sheet size'), type: 'select', options: [['Letter', 'Letter'], ['Legal', 'Legal'], ['Tabloid', 'Tabloid 11 × 17'], ['A4', 'A4'], ['A3', 'A3']], value: 'Letter' },
    { key: 'landscape', label: tr('Landscape'), type: 'checkbox', value: false },
    { key: 'widthPx', label: tr('Window width in pixels (narrower = the phone layout)'), type: 'number', min: 480, max: 2400, step: 20, value: 1200 },
    { key: 'background', label: tr('Include background colours and pictures'), type: 'checkbox', value: true },
    { key: 'margins', label: tr('Margins'), type: 'select', options: [['default', tr('normal')], ['none', tr('none (edge to edge)')]], value: 'default' },
    { key: 'wait', label: tr('Wait this many seconds for the page to settle'), type: 'number', min: 0, max: 15, value: 2 },
    { key: 'where', label: tr('Put it'), type: 'select', options: [['new', tr('in a document of its own')], ['end', tr('at the end of this document')], ['after', tr('after the page being looked at')]], value: 'new' },
  ];

  /** Fetch and convert. Returns {bytes, title} or throws. */
  W.capture = async function (o) {
    if (!W.can()) throw new Error(tr('Capturing a web page needs the Guava PDF desktop app: a browser is not allowed to read another website.'));
    let url = String(o.url || '').trim();
    if (!url) throw new Error(tr('Type a web address.'));
    if (!/^https?:\/\//i.test(url)) url = 'https://' + url;
    const r = await GP.host.webToPdf(url, o);
    if (!r || r.error) throw new Error(r && r.error ? r.error : tr('The page could not be loaded.'));
    if (!r.bytes || !r.bytes.length) throw new Error(tr('The page came back empty.'));
    return r;
  };

  W.open = async function (app) {
    const hasDoc = !!app.doc();
    const fields = W.fields().filter(f => f.key !== 'where' || hasDoc);
    if (!W.can()) fields.unshift({ type: 'html', html: `<p class="msg">${tr('This works in the Guava PDF desktop app. A web browser is not allowed to read another website, so Guava cannot do it here.')}</p>` });
    const o = await D().form(tr('A web page as a sheet'), fields, { ok: tr('Capture'), wide: true });
    if (!o) return;
    let r;
    try { r = await D().busy(tr('Loading the page...'), async () => W.capture(o)); }
    catch (e) { return D().alert(e.message, tr('A web page as a sheet')); }
    const name = ((r.title || hostOf(o.url)) || 'web page').replace(/[\\/:*?"<>|]/g, ' ').trim().slice(0, 80) + '.pdf';
    if (!hasDoc || o.where === 'new') return app.openBytes(r.bytes, name);
    const doc = app.doc(), v = app.view();
    const at = o.where === 'end' ? doc.pageCount : (v ? v.currentPage() + 1 : doc.pageCount);
    const src = GP.engine.Document.openDocument(r.bytes, 'application/pdf').asPDF();
    doc.docOp(tr('Add a web page'), md => { for (let k = 0; k < src.countPages(); k++) md.graftPage(at + k, src, k); });
    if (v) v.gotoPage(Math.min(at, doc.pageCount - 1));
    D().toast(tr('{n} pages added from the web page').replace('{n}', src.countPages()));
  };
  const hostOf = u => { try { return new URL(/^https?:/i.test(u) ? u : 'https://' + u).hostname.replace(/^www\./, ''); } catch (e) { return ''; } };

  GP.web = W;
})();
