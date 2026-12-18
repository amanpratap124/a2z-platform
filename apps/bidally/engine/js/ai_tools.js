/* What an AI can do in Guava PDF. One list of tools serves both the built-in AI assistant and AI
 * apps connected over MCP (Claude Desktop, Claude Code, ChatGPT, Gemini, Copilot, AnythingLLM...).
 *
 * Pages are numbered from 1. Positions on a page are in PDF points from its top-left corner
 * (72 points = 1 inch of paper), the same as a page picture from get_page_image at 72 dpi, so an AI
 * can look at the picture and point at things on it. */
(function () {
  'use strict';
  const GP = window.GP, tr = GP.tr;
  const T = GP.aiTools = {};
  const A = () => GP.annotations;

  function docOf(args) {
    const app = GP.app, list = app.docs;
    if (!list.length) throw new Error('No document is open in Guava PDF. Open a PDF first (or use open_document).');
    if (args && args.document != null && args.document !== '') {
      const k = typeof args.document === 'number' ? args.document - 1 : list.findIndex(d => d.doc.name === args.document || String(list.indexOf(d) + 1) === String(args.document));
      if (!list[k]) throw new Error('No open document "' + args.document + '". Use list_documents.');
      return list[k];
    }
    return app.cur() || list[app.active] || list[0];
  }
  function pageOf(entry, args, req = true) {
    const n = args && args.page;
    if (n == null) { if (req) return entry.view.currentPage(); return null; }
    const i = Math.round(n) - 1;
    if (!(i >= 0 && i < entry.doc.pageCount)) throw new Error(`Page ${n} doesn't exist: the document has ${entry.doc.pageCount} pages.`);
    return i;
  }
  const r2 = v => Math.round(v * 100) / 100;
  const pt = q => [r2(q[0]), r2(q[1])];
  function describe(m, doc) {
    const o = { id: m.id, page: m.page + 1, type: m.kind, label: A().LABELS[m.kind] || m.kind };
    if (m.subject) o.subject = m.subject;
    if (m.text) o.text = m.text;
    if (m.author) o.author = m.author;
    if (m.status) o.status = m.status;
    if (m.props.stroke) o.color = m.props.stroke;
    if (m.props.custom) o.fields = m.props.custom;
    if (m.pts) o.points = m.pts.map(pt);
    if (m.rect) o.rect = m.rect.map(r2);
    if (A().isMeasure(m.kind)) {
      o.measurement = GP.measure.measureText(m.kind, m.pts, doc.scaleFor(m), m.props.group, m.props).replace(/\n/g, '; ');
      const [v, u] = GP.measure.rawValues(m.kind, m.pts, doc.scaleFor(m), m.props); o.value = +v.toFixed(4); o.unit = u;
    }
    return o;
  }
  function b64(bytes) { let s = ''; const C = 0x8000; for (let k = 0; k < bytes.length; k += C) s += String.fromCharCode.apply(null, bytes.subarray(k, k + C)); return btoa(s); }
  const COLORS = { red: '#d00000', blue: '#0050ff', green: '#00a000', orange: '#e8710a', yellow: '#ffdc00', purple: '#8e24aa', black: '#000000', magenta: '#d81b60' };
  const color = c => !c ? null : COLORS[String(c).toLowerCase()] || (/^#[0-9a-f]{6}$/i.test(c) ? c : null);

  const KINDS = ['cloud', 'rect', 'ellipse', 'line', 'arrow', 'polyline', 'polygon', 'textbox', 'callout', 'note', 'highlight_area', 'm_length', 'm_poly', 'm_area', 'm_perimeter', 'm_count'];
  T.list = [
    {
      name: 'list_documents', description: 'The PDF documents open in Guava PDF: number, name, page count, which one is active.',
      input_schema: { type: 'object', properties: {} },
      run() { const app = GP.app; return app.docs.map((d, k) => ({ document: k + 1, name: d.doc.name, pages: d.doc.pageCount, active: k === app.active, unsaved_changes: !!d.doc.dirty })); },
    },
    {
      name: 'get_document_info', description: 'Pages of a document with their size, drawing scale and how many markups each has.',
      input_schema: { type: 'object', properties: { document: { type: ['integer', 'string'], description: 'Document number or name (default: the active one)' } } },
      run(a) {
        const e = docOf(a), d = e.doc, pages = [];
        for (let i = 0; i < d.pageCount; i++) { const b = d.bounds(i), s = d.scale(i); let label = ''; try { label = d.page(i).getLabel() || ''; } catch (err) { } pages.push({ page: i + 1, label, width_pt: r2(b[2] - b[0]), height_pt: r2(b[3] - b[1]), scale: s.ok ? s.label : 'not set', unit: s.unit, markups: (d.markups[i] || []).length }); }
        return { name: d.name, pages: d.pageCount, current_page: e.view.currentPage() + 1, page_list: pages };
      },
    },
    {
      name: 'get_page_text', description: 'All the text on a page (titles, notes, dimensions, tags...).',
      input_schema: { type: 'object', properties: { page: { type: 'integer', description: 'Page number (default: the current page)' }, document: { type: ['integer', 'string'] } } },
      run(a) { const e = docOf(a), i = pageOf(e, a); return { page: i + 1, text: e.doc.pageText(i) }; },
    },
    {
      name: 'search_text', description: 'Find words in a document: each match with its page and position.',
      input_schema: { type: 'object', properties: { query: { type: 'string' }, document: { type: ['integer', 'string'] }, max: { type: 'integer', description: 'At most this many matches (default 100)' } }, required: ['query'] },
      run(a) {
        const e = docOf(a), d = e.doc, out = [], max = a.max || 100;
        for (let i = 0; i < d.pageCount && out.length < max; i++) {
          let hits = [];
          try { hits = d.page(i).search(a.query); } catch (err) { }
          for (const quads of hits) { const r = GP.bboxOf(quads.flatMap(Q => [[Q[0], Q[1]], [Q[2], Q[3]], [Q[4], Q[5]], [Q[6], Q[7]]])); out.push({ page: i + 1, rect: r.map(r2) }); if (out.length >= max) break; }
        }
        return { query: a.query, matches: out.length, results: out };
      },
    },
    {
      name: 'get_page_image', description: 'A picture of a page (PNG) with its markups, to look at the drawing. At 72 dpi one pixel is one point, so positions on the picture can be used directly in add_markup.',
      input_schema: { type: 'object', properties: { page: { type: 'integer' }, document: { type: ['integer', 'string'] }, dpi: { type: 'integer', description: '36 to 150 (default 72)' }, region: { type: 'array', items: { type: 'number' }, description: 'Optional [x0, y0, x1, y1] in points: only this part of the page' } } },
      run(a) {
        const e = docOf(a), i = pageOf(e, a), mp = GP.engine, dpi = GP.clamp(a.dpi || 72, 36, 150);
        const copy = e.doc.renderCopy(true), page = copy.loadPage(i);
        let s = dpi / 72; const b = page.getBounds();
        const big = Math.max(b[2] - b[0], b[3] - b[1]) * s; if (big > 2400 && !a.region) s *= 2400 / big;
        let m = mp.Matrix.scale(s, s);
        let pix = page.toPixmap(m, mp.ColorSpace.DeviceRGB, false, true);
        if (a.region && a.region.length === 4) {
          const r = a.region, w = Math.ceil((r[2] - r[0]) * s), h = Math.ceil((r[3] - r[1]) * s);
          const box = [Math.floor(r[0] * s), Math.floor(r[1] * s), Math.floor(r[0] * s) + w, Math.floor(r[1] * s) + h];
          pix = new mp.Pixmap(mp.ColorSpace.DeviceRGB, box, false); pix.clear(255);
          const dev = new mp.DrawDevice(mp.Matrix.identity, pix); page.run(dev, m); dev.close();
        }
        const png = pix.asPNG().slice();
        return { _image: { mime: 'image/png', data: b64(png) }, page: i + 1, pixels_per_point: r2(s), note: s === 1 ? 'One pixel = one point.' : `Divide pixel positions by ${r2(s)} to get points.` };
      },
    },
    {
      name: 'list_markups', description: 'Markups (comments, clouds, measurements...) in a document, with their text, color, status and measured values.',
      input_schema: { type: 'object', properties: { document: { type: ['integer', 'string'] }, page: { type: 'integer', description: 'Only this page' }, type: { type: 'string', description: 'Only this type (cloud, textbox, m_length, m_area, m_count...)' } } },
      run(a) { const e = docOf(a), i = pageOf(e, a, false); return e.doc.allMarkups().filter(m => (i == null || m.page === i) && (!a.type || m.kind === a.type)).map(m => describe(m, e.doc)); },
    },
    {
      name: 'add_markup', description: 'Add a markup. Types: ' + KINDS.join(', ') + '. Clouds, rectangles, ellipses, text boxes and highlight_area take rect [x0,y0,x1,y1]; lines, arrows, polylines, polygons, m_length and m_area take points [[x,y],...]; callout takes points [[tip]] and rect (its text box); note takes points [[x,y]]; m_count takes points [[x,y],...] - one point per thing counted, all in one group.\nA count can wear a symbol from the construction and millwork library (list_count_symbols) and a letter: symbol "door", char "W1", group "Doors". Positions in points from the top-left of the page.',
      input_schema: { type: 'object', properties: { type: { type: 'string', enum: KINDS }, page: { type: 'integer' }, document: { type: ['integer', 'string'] }, rect: { type: 'array', items: { type: 'number' } }, points: { type: 'array', items: { type: 'array', items: { type: 'number' } } }, text: { type: 'string', description: 'Its text or comment' }, subject: { type: 'string' }, color: { type: 'string', description: 'red, blue, green, orange, yellow, purple, black or #rrggbb' }, status: { type: 'string' }, fields: { type: 'object', description: 'Custom columns: {name: value}' },
        group: { type: 'string', description: 'For m_count: the count group this belongs to' }, symbol: { type: 'string', description: 'For m_count: a symbol id from list_count_symbols, or a basic marker (check, dot, circle, square, diamond, triangle, cross)' }, char: { type: 'string', description: 'For m_count: a letter or short code drawn in the marker' }, size: { type: 'number', description: 'For m_count: how big the marker is, in points' },
        fontsize: { type: 'number' }, fill: { type: 'string' }, width: { type: 'number' }, layer: { type: 'string' } }, required: ['type'] },
      run(a) {
        const e = docOf(a), i = pageOf(e, a), d = e.doc, b = d.bounds(i);
        let kind = a.type, geom = {};
        const R = a.rect && a.rect.length === 4 ? GP.normRect(a.rect) : null, P = Array.isArray(a.points) ? a.points.filter(q => Array.isArray(q) && q.length >= 2).map(q => [+q[0], +q[1]]) : null;
        if (kind === 'highlight_area') { kind = 'rect'; }
        if (['cloud', 'rect', 'ellipse', 'textbox'].includes(kind)) { if (!R) throw new Error(kind + ' needs rect [x0,y0,x1,y1]'); geom.rect = R; }
        else if (kind === 'callout') { if (!P || !P.length) throw new Error('callout needs points [[x,y]] (the tip)'); const q = P[0]; geom.pts = [q]; geom.rect = R || [q[0] + 30, q[1] - 60, q[0] + 190, q[1] - 20]; }
        else if (kind === 'note' || kind === 'm_count') { if (!P || !P.length) throw new Error(kind + ' needs points [[x,y]]'); if (kind === 'note') geom.rect = [P[0][0], P[0][1], P[0][0] + 20, P[0][1] + 20]; else geom.pts = P; }
        else { const need = ['polygon', 'm_area'].includes(kind) ? 3 : 2; if (!P || P.length < need) throw new Error(`${kind} needs at least ${need} points`); geom.pts = ['line', 'arrow', 'm_length'].includes(kind) ? P.slice(0, 2) : P; }
        const inside = q => q[0] >= b[0] - 1 && q[1] >= b[1] - 1 && q[0] <= b[2] + 1 && q[1] <= b[3] + 1;
        if ((geom.pts && !geom.pts.every(inside)) || (geom.rect && !inside([geom.rect[0], geom.rect[1]]) && !inside([geom.rect[2], geom.rect[3]]))) throw new Error(`Off the page: the page is ${r2(b[2] - b[0])} x ${r2(b[3] - b[1])} points`);
        const m = A().create(kind, i, geom);
        if (a.text) m.text = String(a.text);
        if (a.subject) m.subject = String(a.subject);
        if (a.status) m.status = String(a.status);
        const c = color(a.color); if (c) m.props.stroke = c;
        if (a.type === 'highlight_area') Object.assign(m.props, { fill: c || '#ffdc00', stroke: null, opacity: 0.35 });
        if (a.fields && typeof a.fields === 'object') m.props.custom = Object.assign({}, a.fields);
        if (a.fill != null) m.props.fill = a.fill === '' || a.fill === 'none' ? null : (color(a.fill) || a.fill);
        if (a.width != null) m.props.width = +a.width;
        if (a.fontsize != null) m.props.fontsize = +a.fontsize;
        if (a.layer) m.layer = String(a.layer);
        if (kind === 'm_count') {
          if (a.group) m.props.group = String(a.group);
          if (a.char) m.props.char = String(a.char).slice(0, 4);
          if (a.size != null) m.props.size = GP.clamp(+a.size, 2, 24);
          if (a.symbol) {
            const id = String(a.symbol).replace(/^sym:/, '');
            const basic = GP.takeoff ? GP.takeoff.BASIC().map(x => x[0]) : [];
            if (basic.includes(id) || id === 'char') m.props.shape = id;
            else if (GP.takeoff && GP.takeoff.find(id)) { m.props.shape = 'sym:' + id; m.props.symd = GP.takeoff.symdFor('sym:' + id); if (a.size == null) m.props.size = Math.max(m.props.size || 5, 9); }
            else throw new Error(`No count symbol "${a.symbol}". Use list_count_symbols to see them.`);
          }
        }
        m.author = GP.author() ? GP.author() + ' (AI)' : 'AI assistant';
        if (kind === 'textbox' && m.text) { const size = m.props.fontsize || 11, lines = A().wrap(m.text, size, m.rect[2] - m.rect[0] - 6, m.props.font); m.rect[3] = Math.max(m.rect[3], m.rect[1] + lines.length * size * 1.2 + 6); }
        d.addMarkup(m, tr('AI: add {kind}').replace('{kind}', A().LABELS[kind] || kind));
        return describe(m, d);
      },
    },
    {
      name: 'update_markup', description: 'Change a markup: its text, subject, color, status or custom fields.',
      input_schema: { type: 'object', properties: { id: { type: 'string' }, document: { type: ['integer', 'string'] }, text: { type: 'string' }, subject: { type: 'string' }, color: { type: 'string' }, status: { type: 'string' }, fields: { type: 'object' } }, required: ['id'] },
      run(a) {
        const e = docOf(a), m = e.doc.find(a.id);
        if (!m) throw new Error('No markup ' + a.id);
        e.doc.pushUndo(tr('AI: change markup'));
        if (a.text != null) m.text = String(a.text);
        if (a.subject != null) m.subject = String(a.subject);
        if (a.status != null) m.status = String(a.status);
        const c = color(a.color); if (c) m.props.stroke = c;
        if (a.fields && typeof a.fields === 'object') m.props.custom = Object.assign({}, m.props.custom || {}, a.fields);
        m.modified = new Date().toISOString();
        e.doc.updateMarkups([m]);
        return describe(m, e.doc);
      },
    },
    {
      name: 'delete_markups', description: 'Delete markups by id.',
      input_schema: { type: 'object', properties: { ids: { type: 'array', items: { type: 'string' } }, document: { type: ['integer', 'string'] } }, required: ['ids'] },
      run(a) { const e = docOf(a), have = (a.ids || []).filter(id => e.doc.find(id)); e.doc.removeMarkups(have, tr('AI: delete markups')); return { deleted: have.length }; },
    },
    {
      name: 'measure_room', description: 'Measure the room (any enclosed area) around a point, as the one-click Room area tool: adds an area markup and returns the area, perimeter and linear feet. Set the page scale first if it is not set.',
      input_schema: { type: 'object', properties: { page: { type: 'integer' }, document: { type: ['integer', 'string'] }, x: { type: 'number' }, y: { type: 'number' }, name: { type: 'string', description: 'Room name, kept as the markup text' } }, required: ['x', 'y'] },
      async run(a) {
        const e = docOf(a), i = pageOf(e, a);
        const res = await GP.room.detect(e.view, i, [a.x, a.y]);
        if (!res.ok) throw new Error(res.message);
        const m = A().create('m_area', i, { pts: res.pts }); m.props.room = true; m.props.fill = GP.settings.get('room_fill', '#7f9330'); m.subject = tr('Room');
        if (a.name) m.text = String(a.name);
        e.doc.addMarkup(m, tr('Room area'));
        const sc = e.doc.scale(i), [area, au] = GP.measure.rawValues('m_area', m.pts, sc, m.props), [per, pu] = GP.measure.rawValues('m_perimeter', m.pts, sc, m.props);
        return Object.assign(describe(m, e.doc), { area: +area.toFixed(2), area_unit: au, perimeter: +per.toFixed(2), perimeter_unit: pu, scale: sc.ok ? sc.label : 'not set (paper size)' });
      },
    },
    {
      name: 'get_measurements', description: 'Every measurement (lengths, areas, counts, volumes) with values, and totals by type.',
      input_schema: { type: 'object', properties: { document: { type: ['integer', 'string'] } } },
      run(a) {
        const e = docOf(a), list = e.doc.allMarkups().filter(m => A().isMeasure(m.kind)).map(m => describe(m, e.doc)), tot = {};
        for (const m of list) { const k = m.label + (m.type === 'm_count' ? ': ' + (e.doc.find(m.id).props.group || '') : '') + ' (' + m.unit + ')'; tot[k] = tot[k] || { items: 0, total: 0 }; tot[k].items++; tot[k].total = +(tot[k].total + m.value).toFixed(4); }
        return { measurements: list, totals: tot };
      },
    },
    {
      name: 'set_scale', description: 'Set the drawing scale of pages, e.g. 1/4" = 1\'-0" (ratio 48, unit ft-in), 1/8" = 1\'-0" (96), 1" = 20\' (240, ft), 1:50 (50, mm).',
      input_schema: { type: 'object', properties: { document: { type: ['integer', 'string'] }, pages: { type: 'array', items: { type: 'integer' }, description: 'Page numbers (default: all)' }, ratio: { type: 'number', description: 'Real size / paper size' }, unit: { type: 'string', enum: Object.keys(GP.measure.UNITS) }, label: { type: 'string' } }, required: ['ratio', 'unit'] },
      run(a) {
        const e = docOf(a), d = e.doc, pages = (a.pages && a.pages.length ? a.pages.map(n => n - 1) : [...Array(d.pageCount).keys()]).filter(i => i >= 0 && i < d.pageCount);
        if (!(a.ratio > 0)) throw new Error('ratio must be more than 0');
        d.setScale(pages, GP.measure.scaleFromPreset(a.ratio), a.unit, a.label || `1:${a.ratio}`);
        GP.app.updateStatus(); GP.app.redrawAll();
        return { pages: pages.map(i => i + 1), scale: a.label || `1:${a.ratio}`, unit: a.unit };
      },
    },
    {
      name: 'go_to_page', description: 'Show a page in Guava PDF (and optionally zoom to an area of it).',
      input_schema: { type: 'object', properties: { page: { type: 'integer' }, document: { type: ['integer', 'string'] }, rect: { type: 'array', items: { type: 'number' } } }, required: ['page'] },
      run(a) {
        const e = docOf(a), i = pageOf(e, a), app = GP.app, k = app.docs.indexOf(e);
        if (k !== app.active) app.activate(k);
        const v = app.docs[k].view;
        if (a.rect && a.rect.length === 4) v.showRect(i, GP.normRect(a.rect)); else v.gotoPage(i);
        return { shown: i + 1 };
      },
    },
    {
      name: 'save_document', description: 'Save the document (in place in the desktop app; as a download in the browser).',
      input_schema: { type: 'object', properties: { document: { type: ['integer', 'string'] } } },
      async run(a) {
        const e = docOf(a), app = GP.app, k = app.docs.indexOf(e);
        if (k !== app.active) app.activate(k);
        const ok = await app.save(false);
        return { saved: !!ok, name: e.doc.name };
      },
    },
  ];
  T.byName = name => T.list.find(t => t.name === name);
  /** The helpers the rest of the tools share (ai_actions.js adds the tools that drive the app). */
  T.h = { docOf, pageOf, describe, color, r2, b64, COLORS, KINDS };

  /** Run a tool: {ok, result} or {ok:false, error}. */
  T.call = async function (name, args) {
    const t = T.byName(name);
    if (!t) return { ok: false, error: 'Unknown tool ' + name };
    if (!GP.app) return { ok: false, error: 'Guava PDF is starting; try again in a moment.' };
    try { return { ok: true, result: await t.run(args || {}) }; }
    catch (e) { return { ok: false, error: String(e && e.message || e) }; }
  };
  /** The same, as MCP content: [{type:'text'}|{type:'image'}], isError. */
  T.callMcp = async function (name, args) {
    const r = await T.call(name, args);
    if (!r.ok) return { content: [{ type: 'text', text: r.error }], isError: true };
    const res = r.result, content = [];
    if (res && res._image) { content.push({ type: 'image', data: res._image.data, mimeType: res._image.mime }); const rest = Object.assign({}, res); delete rest._image; content.push({ type: 'text', text: JSON.stringify(rest) }); }
    else content.push({ type: 'text', text: typeof res === 'string' ? res : JSON.stringify(res, null, 1) });
    GP.emit && GP.emit('ai-tool', name, args);
    return { content, isError: false };
  };
  /** Tool definitions for MCP tools/list. */
  T.mcpList = () => T.list.map(t => ({ name: t.name, description: t.description, inputSchema: t.input_schema }));
})();
