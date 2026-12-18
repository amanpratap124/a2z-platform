/* Drawing sets: a folder of sheets worked on as one set, with revisions slipped in.
 *
 * This is how Bluebeam is actually used on a job, so it is the thing a drafter coming from Revu
 * misses first. A set is a list of PDF files and the sheets inside them, read once for their sheet
 * number, title and revision - from a box you draw round the title block, or from the title block
 * found on its own - and then sorted the way a drawing set is sorted (A0.1, A1.1, A1.2, A10.1, not
 * A1.1, A10.1, A1.2), grouped by discipline, and shown in the side panel.
 *
 * When a revision arrives it is "slip sheeted" in: matched to the sheet it replaces by sheet number,
 * the markups on the old sheet copied across if you want them, the old sheet stamped SUPERSEDED, and
 * the old revision kept behind the new one rather than deleted. Nothing is merged into one file:
 * every sheet stays the file it was, exactly as in Revu.
 *
 * On the desktop a set lives in a folder, and is saved as a small .guavaset file in that folder so
 * the next person who opens the folder gets the same set. In a browser the files are picked by hand
 * and held for this visit only - a browser cannot go back to a folder on its own. */
(function () {
  'use strict';
  const GP = window.GP, tr = GP.tr;
  const D = () => GP.dialogs;
  const S = {};
  const KEY = 'sets';

  // ---------------------------------------------------------------- reading sheet numbers
  /** Disciplines by sheet-number prefix, per the US National CAD Standard, plus the ones millwork
   *  shops use for shop drawings. Longest prefix wins. */
  S.DISCIPLINES = [
    ['FP', () => tr('Fire protection')], ['FA', () => tr('Fire alarm')], ['ID', () => tr('Interiors')], ['SD', () => tr('Shop drawings')],
    ['MW', () => tr('Millwork')], ['AW', () => tr('Architectural woodwork')], ['QE', () => tr('Equipment')],
    ['G', () => tr('General')], ['H', () => tr('Hazardous materials')], ['V', () => tr('Survey')], ['B', () => tr('Geotechnical')],
    ['W', () => tr('Civil works')], ['C', () => tr('Civil')], ['L', () => tr('Landscape')], ['S', () => tr('Structural')],
    ['A', () => tr('Architectural')], ['I', () => tr('Interiors')], ['Q', () => tr('Equipment')], ['F', () => tr('Fire protection')],
    ['P', () => tr('Plumbing')], ['D', () => tr('Process')], ['M', () => tr('Mechanical')], ['E', () => tr('Electrical')],
    ['T', () => tr('Telecommunications')], ['R', () => tr('Resource')], ['X', () => tr('Other')], ['Z', () => tr('Contractor')], ['O', () => tr('Operations')],
  ];
  S.discipline = function (number) {
    const m = /^([A-Z]{1,3})/i.exec(String(number || '').trim());
    if (!m) return tr('Other');
    const p = m[1].toUpperCase();
    for (let n = p.length; n > 0; n--) { const d = S.DISCIPLINES.find(x => x[0] === p.slice(0, n)); if (d) return d[1](); }
    return tr('Other');
  };
  /** Sort sheet numbers the way a drawing set is sorted: A0.1 < A1.1 < A1.2 < A2.1 < A10.1. */
  S.compare = function (a, b) {
    const parts = s => String(s || '').toUpperCase().match(/[A-Z]+|\d+|[^A-Z\d]+/g) || [];
    const pa = parts(a), pb = parts(b);
    for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
      const x = pa[i], y = pb[i];
      if (x === undefined) return -1;
      if (y === undefined) return 1;
      const nx = /^\d+$/.test(x), ny = /^\d+$/.test(y);
      if (nx && ny) { const d = +x - +y; if (d) return d; continue; }
      if (nx !== ny) return nx ? 1 : -1;
      if (x !== y) return x < y ? -1 : 1;
    }
    return 0;
  };
  /** A revision mark read from a tag or a file name: "3", "C", "Rev 2", "R04", "_r3". */
  S.revFromName = function (name) {
    const s = String(name || '').replace(/\.pdf$/i, '');
    const m = /(?:^|[\s._()\-\[])(?:rev(?:ision)?|r)[\s._\-#]*([0-9]{1,3}|[A-Z])(?=$|[\s._)\-\]])/i.exec(s);
    return m ? m[1].toUpperCase().replace(/^0+(?=\d)/, '') : '';
  };
  /** Which of two revisions is newer. Letters (pre-issue) come before numbers (issued). */
  S.revCompare = function (a, b) {
    a = String(a || ''); b = String(b || '');
    if (a === b) return 0;
    if (!a) return -1;
    if (!b) return 1;
    const na = /^\d+$/.test(a), nb = /^\d+$/.test(b);
    if (na && nb) return +a - +b;
    if (na !== nb) return na ? 1 : -1;
    return a < b ? -1 : 1;
  };

  /** The text inside a box on the page; the box is given as fractions of the page so one box works
   *  across a set whose title blocks sit in the same corner. */
  S.readRegion = function (doc, i, frac) {
    const b = doc.bounds(i), W = b[2] - b[0], H = b[3] - b[1];
    const r = [b[0] + frac[0] * W, b[1] + frac[1] * H, b[0] + frac[2] * W, b[1] + frac[3] * H];
    const lines = [];
    let cur = null;
    try {
      doc.stext(i).walk({
        beginLine() { cur = []; },
        onChar(c, origin, font, size, quad) {
          const q = GP.bboxOf([[quad[0], quad[1]], [quad[2], quad[3]], [quad[4], quad[5]], [quad[6], quad[7]]]);
          const cx = (q[0] + q[2]) / 2, cy = (q[1] + q[3]) / 2;
          if (cx >= r[0] && cx <= r[2] && cy >= r[1] && cy <= r[3]) cur.push({ c, size });
        },
        endLine() { if (cur && cur.length) lines.push({ text: cur.map(x => x.c).join('').replace(/\s+/g, ' ').trim(), size: Math.max(...cur.map(x => x.size)) }); cur = null; },
      });
    } catch (e) { }
    return lines.filter(l => l.text);
  };
  const NUM = /\b([A-Z]{1,3}\s?-?\s?\d{1,3}(?:\.\d{1,3})?[A-Za-z]?)\b/;
  /** Read one sheet's tags: from the regions if the set has them, otherwise from the title block. */
  S.readTags = function (doc, i, regions, fileName, guess) {
    const t = { number: '', title: '', rev: '' };
    if (regions && regions.number) {
      const ls = S.readRegion(doc, i, regions.number);
      // the biggest text in the box is the sheet number on almost every title block
      const big = ls.slice().sort((a, b) => b.size - a.size);
      for (const l of big) { const m = NUM.exec(l.text.toUpperCase()); if (m) { t.number = m[1].replace(/\s+/g, ''); break; } }
      if (!t.number && big[0]) t.number = big[0].text.slice(0, 16);
    }
    if (regions && regions.title) t.title = S.readRegion(doc, i, regions.title).map(l => l.text).join(' ').slice(0, 80);
    if (regions && regions.rev) {
      const txt = S.readRegion(doc, i, regions.rev).map(l => l.text).join(' ');
      const m = /(?:rev(?:ision)?\.?\s*)?([0-9]{1,3}|[A-Z])\s*$/i.exec(txt.trim());
      t.rev = m ? m[1].toUpperCase() : '';
    }
    if (!t.number || (!t.title && !(regions && regions.title))) {
      const g = guess || GP.sheetIndex.read(doc).find(x => x.page === i) || {};
      if (!t.number) t.number = g.number || '';
      if (!t.title) t.title = g.title || '';
    }
    if (!t.rev) t.rev = S.revFromName(fileName);
    return t;
  };

  // ---------------------------------------------------------------- the set itself
  let cur = null;           // the set open now
  const mem = new Map();    // file key -> bytes, for files picked in a browser (this visit only)

  S.current = () => cur;
  S.list = () => GP.settings.get(KEY, []);
  function remember(set) {
    const keep = Object.assign({}, set, { files: set.files.map(f => ({ key: f.key, name: f.name, rel: f.rel || null, added: f.added })) });
    const all = S.list().filter(s => s.id !== set.id);
    all.unshift(keep);
    GP.settings.set(KEY, all.slice(0, 20));
  }

  async function bytesOf(set, f) {
    if (set.folder && f.rel && GP.host && GP.host.projRead) return new Uint8Array(await GP.host.projRead(set.folder, f.rel));
    if (mem.has(f.key)) return mem.get(f.key);
    throw new Error(tr('{f} is not available: in a browser, files have to be picked again each visit').replace('{f}', f.name));
  }
  async function writeBack(set, f, bytes) {
    if (set.folder && f.rel && GP.host && GP.host.saveFile) {
      const sep = /\\/.test(set.folder) ? '\\' : '/';
      const res = await GP.host.saveFile(bytes, set.folder + sep + f.rel, f.name);
      if (res && res.error) throw new Error(res.error);
      return 'saved';
    }
    mem.set(f.key, bytes);
    return 'memory';
  }

  /** Read every sheet in the given files into the set. */
  async function readFiles(set, files, set_) {
    const sheets = [];
    let k = 0;
    for (const f of files) {
      set_ && set_(tr('Reading {f} ({n} of {m})...').replace('{f}', f.name).replace('{n}', ++k).replace('{m}', files.length));
      let doc;
      try { doc = GP.GPDocument.create(await bytesOf(set, f), f.name, null); }
      catch (e) { sheets.push({ id: f.key + '#0', file: f.key, page: 0, number: '', title: '', rev: '', error: e.message }); continue; }
      // the title-block guess reads every page once, so it is worked out once per file
      const guesses = (!set.regions || !set.regions.title) ? GP.sheetIndex.read(doc) : [];
      for (let i = 0; i < doc.pageCount; i++) {
        const t = S.readTags(doc, i, set.regions, f.name, guesses.find(x => x.page === i));
        sheets.push({
          id: f.key + '#' + i, file: f.key, page: i, number: t.number, title: t.title, rev: t.rev,
          discipline: S.discipline(t.number), current: true,
        });
      }
    }
    return sheets;
  }

  /** Work out which revision of each sheet is current; the others stack behind it. */
  S.stack = function (set) {
    const by = new Map();
    for (const s of set.sheets) {
      if (!s.number) { s.current = true; continue; }
      const k = s.number.toUpperCase();
      if (!by.has(k)) by.set(k, []);
      by.get(k).push(s);
    }
    const order = new Map(set.files.map((f, i) => [f.key, i]));
    for (const list of by.values()) {
      list.sort((a, b) => S.revCompare(a.rev, b.rev) || (order.get(a.file) - order.get(b.file)));
      list.forEach((s, i) => { s.current = i === list.length - 1; s.stackSize = list.length; });
    }
  };
  /** The sheets in the order the panel shows them. */
  S.ordered = function (set, opts = {}) {
    // stacked revisions sit behind the current sheet (its +n badge); greyed and crossed ones are listed
    const list = set.sheets.filter(s => opts.all || s.current || set.previous === 'grey' || set.previous === 'cross');
    const sort = set.sort || 'number';
    const fileOrder = new Map(set.files.map((f, i) => [f.key, i]));
    return list.slice().sort((a, b) => {
      if (sort === 'file') return (fileOrder.get(a.file) - fileOrder.get(b.file)) || a.page - b.page;
      if (!!a.number !== !!b.number) return a.number ? -1 : 1;
      return S.compare(a.number, b.number) || S.revCompare(b.rev, a.rev) || (fileOrder.get(a.file) - fileOrder.get(b.file)) || a.page - b.page;
    });
  };

  // ---------------------------------------------------------------- making a set
  S.create = async function (app) {
    const desktop = !!(GP.host && GP.host.projPick);
    const o = await D().form(tr('New drawing set'), [
      { key: 'name', label: tr('Name'), value: tr('Drawing set') },
      ...(desktop ? [{ key: 'from', label: tr('Sheets from'), type: 'select', options: [['folder', tr('a folder (and the folders inside it)')], ['open', tr('the documents open now')], ['pick', tr('files I pick')]], value: 'folder' }]
        : [{ key: 'from', label: tr('Sheets from'), type: 'select', options: [['open', tr('the documents open now')], ['pick', tr('files I pick')]], value: app.docs.length ? 'open' : 'pick' }]),
      { key: 'tags', label: tr('Read the sheet number from'), type: 'select', value: 'auto', options: [['auto', tr('the title block, found automatically')], ['box', tr('a box I draw round the title block')]] },
      { type: 'html', html: `<p class="hint">${desktop ? tr('The set is saved as a small .guavaset file in the folder, so anyone who opens the folder gets the same set.') : tr('In a browser the files are held for this visit only; the desktop app keeps the set with the folder.')}</p>` },
    ], { ok: tr('Next') });
    if (!o) return;
    const set = { id: 'set' + Date.now().toString(36), name: String(o.name || tr('Drawing set')).trim(), folder: null, files: [], sheets: [], regions: null, sort: 'number', previous: 'stack', made: new Date().toISOString() };
    if (o.from === 'folder') {
      const folder = await GP.host.projPick();
      if (!folder) return;
      const l = await GP.host.projList(folder);
      set.folder = folder;
      set.files = (l.files || []).map((f, i) => ({ key: 'f' + i, name: f.name, rel: f.rel, added: f.modified }));
      if (!set.files.length) return D().alert(tr('That folder has no PDFs in it.'), tr('New drawing set'));
    } else if (o.from === 'open') {
      if (!app.docs.length) return D().alert(tr('No documents are open.'), tr('New drawing set'));
      for (const [i, d] of app.docs.entries()) {
        const key = 'f' + i;
        set.files.push({ key, name: d.doc.name, rel: null, added: new Date().toISOString() });
        mem.set(key, d.doc.toBytes({ options: d.doc.saveOptions() }));
      }
    } else {
      const fl = await GP.pickFiles('application/pdf,.pdf', true);
      if (!fl.length) return;
      for (const [i, f] of [...fl].entries()) {
        const key = 'f' + i;
        set.files.push({ key, name: f.name, rel: null, added: new Date().toISOString() });
        mem.set(key, await GP.readFile(f));
      }
    }
    if (o.tags === 'box') {
      const regions = await S.pickRegions(app, set);
      if (regions) set.regions = regions;
    }
    set.sheets = await D().busy(tr('Reading the sheets...'), set_ => readFiles(set, set.files, set_));
    S.stack(set);
    cur = set;
    remember(set);
    await saveSetFile(set);
    S.show(app);
    const unread = set.sheets.filter(s => !s.number).length;
    D().toast(tr('{n} sheets in the set').replace('{n}', set.sheets.length) + (unread ? ' — ' + tr('{u} without a sheet number').replace('{u}', unread) : ''), 5000);
  };

  /** Ask for the boxes round the sheet number, title and revision, drawn on the first sheet. */
  S.pickRegions = async function (app, set) {
    const f = set.files[0];
    let doc;
    try { doc = GP.GPDocument.create(await bytesOf(set, f), f.name, null); } catch (e) { return null; }
    const b = doc.bounds(0), W = b[2] - b[0], H = b[3] - b[1];
    const scale = Math.min(760 / W, 520 / H);
    const pix = doc.page(0).toPixmap(GP.engine.Matrix.scale(scale, scale), GP.engine.ColorSpace.DeviceRGB, false, true);
    const url = URL.createObjectURL(new Blob([pix.asPNG()], { type: 'image/png' }));
    const body = document.createElement('div');
    body.innerHTML = `<p class="hint">${tr('Draw a box round each one on this sheet. The same boxes are read on every other sheet, so they should sit where the title block puts that text.')}</p>
      <div class="st-steps">${['number', 'title', 'rev'].map((k, i) => `<button type="button" data-k="${k}" class="${i ? '' : 'on'}">${[tr('Sheet number'), tr('Sheet title'), tr('Revision')][i]}<i></i></button>`).join('')}</div>
      <div class="st-pic"><img src="${url}" draggable="false"><div class="st-boxes"></div></div>
      <p class="st-read"></p>`;
    const regions = {};
    let which = 'number';
    const img = body.querySelector('img'), boxes = body.querySelector('.st-boxes'), read = body.querySelector('.st-read');
    const drawBoxes = () => {
      boxes.innerHTML = Object.entries(regions).map(([k, r]) => `<div class="st-box st-${k}" style="left:${r[0] * 100}%;top:${r[1] * 100}%;width:${(r[2] - r[0]) * 100}%;height:${(r[3] - r[1]) * 100}%"></div>`).join('');
      body.querySelectorAll('.st-steps button').forEach(bt => { bt.classList.toggle('on', bt.dataset.k === which); bt.querySelector('i').textContent = regions[bt.dataset.k] ? ' ✓' : ''; });
      if (regions[which]) read.textContent = tr('Reads: {t}').replace('{t}', S.readRegion(doc, 0, regions[which]).map(l => l.text).join(' / ') || tr('(nothing - draw it bigger)'));
      else read.textContent = '';
    };
    body.querySelector('.st-steps').onclick = e => { const bt = e.target.closest('button'); if (bt) { which = bt.dataset.k; drawBoxes(); } };
    const pic = body.querySelector('.st-pic');
    pic.onpointerdown = e => {
      e.preventDefault();
      const r0 = img.getBoundingClientRect();
      const fx = ev => GP.clamp((ev.clientX - r0.left) / r0.width, 0, 1), fy = ev => GP.clamp((ev.clientY - r0.top) / r0.height, 0, 1);
      const x0 = fx(e), y0 = fy(e);
      const mv = ev => { regions[which] = [Math.min(x0, fx(ev)), Math.min(y0, fy(ev)), Math.max(x0, fx(ev)), Math.max(y0, fy(ev))]; drawBoxes(); };
      const up = () => {
        window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up);
        const r = regions[which];
        if (r && (r[2] - r[0] < 0.005 || r[3] - r[1] < 0.005)) delete regions[which];
        // straight on to the next box, which is how people actually do this
        const next = ['number', 'title', 'rev'].find(k => !regions[k]);
        if (regions[which] && next) which = next;
        drawBoxes();
      };
      window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up);
    };
    const ok = await D().modal(tr('Where the title block says it'), body, [
      { label: tr('Find it for me instead'), value: null },
      { label: tr('Use these boxes'), value: true, primary: true },
    ], { wide: true });
    URL.revokeObjectURL(url);
    return ok && regions.number ? regions : null;
  };

  async function saveSetFile(set) {
    if (!set.folder || !GP.host || !GP.host.saveFile) return;
    const sep = /\\/.test(set.folder) ? '\\' : '/';
    const data = new TextEncoder().encode(JSON.stringify({ guavaSet: 1, name: set.name, regions: set.regions, sort: set.sort, previous: set.previous,
      files: set.files.map(f => ({ rel: f.rel, name: f.name, added: f.added })),
      sheets: set.sheets.map(s => ({ file: (set.files.find(f => f.key === s.file) || {}).rel, page: s.page, number: s.number, title: s.title, rev: s.rev, current: s.current })) }, null, 1));
    try { await GP.host.saveFile(data, set.folder + sep + (set.name.replace(/[\\/:*?"<>|]/g, ' ') || 'set') + '.guavaset', 'set.guavaset'); } catch (e) { }
  }

  /** Open a set saved earlier: re-read its folder, keep the tags already read, read anything new. */
  S.reopen = async function (app, saved) {
    const set = JSON.parse(JSON.stringify(saved));
    if (set.folder && GP.host && GP.host.projList) {
      const l = await GP.host.projList(set.folder);
      const known = new Map(set.files.map(f => [f.rel, f]));
      const files = (l.files || []).map((f, i) => known.get(f.rel) || { key: 'n' + Date.now().toString(36) + i, name: f.name, rel: f.rel, added: f.modified });
      const fresh = files.filter(f => !set.files.includes(f));
      set.files = files;
      const gone = new Set(set.files.map(f => f.key));
      set.sheets = (set.sheets || []).filter(s => gone.has(s.file));
      if (fresh.length) set.sheets = set.sheets.concat(await D().busy(tr('Reading new sheets...'), set_ => readFiles(set, fresh, set_)));
    } else if (!set.files.every(f => mem.has(f.key))) {
      return D().alert(tr('This set was made from files picked in a browser, which cannot be opened again on their own. Make the set again, or use the desktop app.'), tr('Drawing sets'));
    }
    S.stack(set);
    cur = set;
    remember(set);
    S.show(app);
  };

  // ---------------------------------------------------------------- slip sheeting
  /** Bring in newer revisions: match by sheet number, carry the markups, stamp the old ones. */
  S.addRevisions = async function (app) {
    const set = cur;
    if (!set) return D().alert(tr('Open or make a drawing set first.'), tr('Slip sheet revisions'));
    let incoming = [];
    if (set.folder && GP.host && GP.host.projList) {
      const choice = await D().form(tr('Slip sheet revisions'), [
        { key: 'from', label: tr('New revisions from'), type: 'select', value: 'folder', options: [['folder', tr('new files that have appeared in the set\'s folder')], ['pick', tr('files I pick')]] },
      ], { ok: tr('Next') });
      if (!choice) return;
      if (choice.from === 'folder') {
        const l = await GP.host.projList(set.folder);
        const known = new Set(set.files.map(f => f.rel));
        incoming = (l.files || []).filter(f => !known.has(f.rel)).map((f, i) => ({ key: 'r' + Date.now().toString(36) + i, name: f.name, rel: f.rel, added: f.modified }));
        if (!incoming.length) return D().alert(tr('No new files in the folder. Copy the revisions into it first, or pick them.'), tr('Slip sheet revisions'));
      }
    }
    if (!incoming.length) {
      const fl = await GP.pickFiles('application/pdf,.pdf', true);
      if (!fl.length) return;
      for (const [i, f] of [...fl].entries()) {
        const key = 'r' + Date.now().toString(36) + i;
        incoming.push({ key, name: f.name, rel: null, added: new Date().toISOString() });
        mem.set(key, await GP.readFile(f));
      }
    }
    const newSheets = await D().busy(tr('Reading the revisions...'), set_ => readFiles(set, incoming, set_));
    // pair each new sheet with the current sheet of the same number
    const pairs = [];
    for (const n of newSheets) {
      if (!n.number) { pairs.push({ add: n, old: null }); continue; }
      const old = set.sheets.find(s => s.current && s.number.toUpperCase() === n.number.toUpperCase());
      pairs.push({ add: n, old: old || null });
    }
    const name = key => (set.files.concat(incoming).find(f => f.key === key) || {}).name || '';
    const body = document.createElement('div');
    body.innerHTML = `<p class="msg">${tr('{n} sheets read. {m} replace a sheet already in the set; the rest are new sheets.').replace('{n}', newSheets.length).replace('{m}', pairs.filter(p => p.old).length)}</p>
      <table class="tbl st-pairs"><thead><tr><th></th><th>${tr('Sheet')}</th><th>${tr('Replaces')}</th><th>${tr('With')}</th></tr></thead><tbody>
      ${pairs.map((p, k) => `<tr><td><input type="checkbox" checked data-k="${k}"></td><td><b>${GP.esc(p.add.number || '—')}</b> ${GP.esc(p.add.title || '')}</td>
        <td>${p.old ? GP.esc(name(p.old.file)) + (p.old.rev ? ' · ' + tr('rev {r}').replace('{r}', GP.esc(p.old.rev)) : '') : '<i>' + tr('new sheet') + '</i>'}</td>
        <td>${GP.esc(name(p.add.file))}${p.add.rev ? ' · ' + tr('rev {r}').replace('{r}', GP.esc(p.add.rev)) : ''}</td></tr>`).join('')}
      </tbody></table>
      <div class="st-opts">
        <label><input type="checkbox" class="o-carry" checked> ${tr('Copy the markups from the old sheet onto the new one')}</label>
        <label><input type="checkbox" class="o-stamp" checked> ${tr('Stamp the old sheet SUPERSEDED (written into its file)')}</label>
      </div>`;
    const go = await D().modal(tr('Slip sheet revisions'), body, [{ label: tr('Cancel'), value: null }, { label: tr('Slip sheet'), value: true, primary: true }], { wide: true });
    if (!go) return;
    const keep = [...body.querySelectorAll('.st-pairs input:checked')].map(c => pairs[+c.dataset.k]);
    const carry = body.querySelector('.o-carry').checked, stamp = body.querySelector('.o-stamp').checked;
    const report = await D().busy(tr('Slip sheeting...'), set_ => S.slip(set, incoming, keep, { carry, stamp }, set_));
    S.stack(set);
    remember(set);
    await saveSetFile(set);
    S.show(app);
    D().alert(report.join('\n'), tr('Slip sheet revisions'));
  };

  /** The work itself, without dialogs, so batch processing and the tests can call it. */
  S.slip = async function (set, incoming, pairs, o = {}, set_ = () => { }) {
    const lines = [];
    const docs = new Map();
    const open = async key => {
      if (docs.has(key)) return docs.get(key);
      const f = set.files.concat(incoming).find(x => x.key === key);
      const d = GP.GPDocument.create(await bytesOf(set, f), f.name, null);
      docs.set(key, d);
      return d;
    };
    const touched = new Set();
    for (const f of incoming) if (pairs.some(p => p.add.file === f.key) && !set.files.some(x => x.key === f.key)) set.files.push(f);
    let carried = 0, stamped = 0;
    for (const p of pairs) {
      set.sheets.push(Object.assign({}, p.add, { current: true }));
      if (!p.old) continue;
      set_(tr('Sheet {n}...').replace('{n}', p.add.number));
      const from = await open(p.old.file), to = await open(p.add.file);
      if (o.carry) {
        const marks = (from.markups[p.old.page] || []).filter(m => m.kind !== 'redact');
        if (marks.length) {
          // scale if the new sheet is a different size: markups are kept where they were relative to the paper
          const a = from.bounds(p.old.page), b = to.bounds(p.add.page);
          const sx = (b[2] - b[0]) / (a[2] - a[0]), sy = (b[3] - b[1]) / (a[3] - a[1]);
          const mv = pt => [b[0] + (pt[0] - a[0]) * sx, b[1] + (pt[1] - a[1]) * sy];
          to.pushUndo(tr('Slip sheet'));
          for (const m of marks) {
            const c = JSON.parse(JSON.stringify(m));
            c.id = GP.uid ? GP.uid() : 'm' + Math.random().toString(36).slice(2);
            c.page = p.add.page;
            if (c.rect) { const q0 = mv([c.rect[0], c.rect[1]]), q1 = mv([c.rect[2], c.rect[3]]); c.rect = [q0[0], q0[1], q1[0], q1[1]]; }
            if (c.pts) c.pts = c.pts.map(mv);
            c.props = Object.assign({}, c.props, { slipFrom: (set.files.find(f => f.key === p.old.file) || {}).name + (p.old.rev ? ' rev ' + p.old.rev : '') });
            to.markups[p.add.page].push(c);
            carried++;
          }
          to.changed('markups');
          touched.add(p.add.file);
        }
      }
      if (o.stamp) {
        GP.background.watermark(from, [p.old.page], { text: tr('SUPERSEDED'), size: 72, opacity: 22, angle: 30, color: '#c00000' });
        touched.add(p.old.file);
        stamped++;
      }
      const s = set.sheets.find(x => x.id === p.old.id);
      if (s) s.current = false;
    }
    for (const key of touched) {
      const d = docs.get(key), f = set.files.concat(incoming).find(x => x.key === key);
      try {
        const where = await writeBack(set, f, d.toBytes({ options: d.saveOptions() }));
        if (where === 'memory') lines.push(tr('{f}: changed here; download it from the set panel to keep it').replace('{f}', f.name));
      } catch (e) { lines.push(tr('{f} could not be saved: {e}').replace('{f}', f.name).replace('{e}', e.message)); }
    }
    lines.unshift(tr('{n} sheets slipped in, {c} markups carried across, {s} old sheets stamped superseded.').replace('{n}', pairs.filter(p => p.old).length).replace('{c}', carried).replace('{s}', stamped)
      + (pairs.some(p => !p.old) ? ' ' + tr('{a} new sheets added.').replace('{a}', pairs.filter(p => !p.old).length) : ''));
    return lines;
  };

  // ---------------------------------------------------------------- opening a sheet
  S.go = async function (app, sheetId) {
    const set = cur;
    const s = set && set.sheets.find(x => x.id === sheetId);
    if (!s) return;
    const f = set.files.find(x => x.key === s.file);
    // already open? go to it
    const path = set.folder && f.rel ? set.folder + (/\\/.test(set.folder) ? '\\' : '/') + f.rel : null;
    let k = app.docs.findIndex(d => (path && d.doc.path === path) || (d.doc._setKey === f.key && d.doc._setId === set.id));
    if (k < 0) {
      let bytes;
      try { bytes = await bytesOf(set, f); } catch (e) { return D().alert(e.message, tr('Drawing sets')); }
      const doc = await app.openBytes(bytes, f.name, path);
      if (!doc) return;
      doc._setKey = f.key; doc._setId = set.id;
      k = app.docs.findIndex(d => d.doc === doc);
    } else app.activate(k);
    const v = app.view();
    if (v) v.gotoPage(s.page);
    S.mark(app);
  };
  /** Next and previous sheet in set order, across files. */
  S.step = function (app, dir) {
    if (!cur) return;
    const list = S.ordered(cur).filter(s => s.current);
    const v = app.view(), doc = app.doc();
    const at = doc ? list.findIndex(s => s.file === doc._setKey && s.page === (v ? v.currentPage() : 0)) : -1;
    const next = list[Math.max(0, Math.min(list.length - 1, at + dir))];
    if (next) S.go(app, next.id);
  };

  // ---------------------------------------------------------------- the panel
  S.panel = function (app, el) {
    el.innerHTML = '';
    el.className = 'side-body st-panel';
    const set = cur;
    if (!set) {
      const recent = S.list();
      el.innerHTML = `<div class="st-empty"><p>${tr('A drawing set opens a folder of sheets as one set, sorted by sheet number, with revisions slipped in behind the sheets they replace.')}</p>
        <button type="button" class="primary" data-a="new">${tr('New drawing set...')}</button>
        ${recent.length ? `<h4>${tr('Recent sets')}</h4>${recent.map(s => `<button type="button" class="st-recent" data-id="${s.id}"><b>${GP.esc(s.name)}</b><i>${tr('{n} sheets').replace('{n}', (s.sheets || []).filter(x => x.current).length)}${s.folder ? ' · ' + GP.esc(s.folder.split(/[\\/]/).pop()) : ''}</i></button>`).join('')}` : ''}</div>`;
      el.onclick = e => {
        const b = e.target.closest('button'); if (!b) return;
        if (b.dataset.a === 'new') S.create(app);
        else if (b.dataset.id) { const s = S.list().find(x => x.id === b.dataset.id); if (s) S.reopen(app, s); }
      };
      return;
    }
    const filter = (el._filter || '').toLowerCase();
    const shown = S.ordered(set).filter(s => !filter || [s.number, s.title, s.discipline].join(' ').toLowerCase().includes(filter));
    const groups = new Map();
    for (const s of shown) {
      if (!s.current && set.previous === 'hide') continue;
      const g = s.number ? s.discipline : tr('No sheet number');
      if (!groups.has(g)) groups.set(g, []);
      groups.get(g).push(s);
    }
    const fileName = key => (set.files.find(f => f.key === key) || {}).name || '';
    el.innerHTML = `<div class="st-head"><b title="${GP.esc(set.folder || '')}">${GP.esc(set.name)}</b>
        <span class="st-count">${tr('{n} sheets').replace('{n}', set.sheets.filter(s => s.current).length)}</span>
        <button type="button" data-a="menu" title="${tr('Set options')}">⋯</button></div>
      <div class="st-tools"><input type="search" class="st-find" placeholder="${tr('Find a sheet')}" value="${GP.esc(el._filter || '')}">
        <button type="button" data-a="prev" title="${tr('Previous sheet in the set')}">‹</button><button type="button" data-a="next" title="${tr('Next sheet in the set')}">›</button></div>
      <div class="st-list">${[...groups].map(([g, list]) => `<div class="st-g"><div class="st-gh">${GP.esc(g)} <i>${list.filter(s => s.current).length}</i></div>
        ${list.map(s => `<div class="st-s ${s.current ? '' : 'old ' + (set.previous || 'stack')}" data-id="${GP.esc(s.id)}" title="${GP.esc(fileName(s.file))} · ${tr('page {n}').replace('{n}', s.page + 1)}">
          <span class="st-n">${GP.esc(s.number || '—')}</span><span class="st-t">${GP.esc(s.title || fileName(s.file))}</span>
          ${s.rev ? `<span class="st-r">${tr('rev {r}').replace('{r}', GP.esc(s.rev))}</span>` : ''}
          ${s.current && s.stackSize > 1 ? `<span class="st-stack" title="${tr('{n} earlier revisions behind this one').replace('{n}', s.stackSize - 1)}">+${s.stackSize - 1}</span>` : ''}
        </div>`).join('')}</div>`).join('')}</div>`;
    const find = el.querySelector('.st-find');
    find.oninput = () => { el._filter = find.value; const pos = find.selectionStart; S.panel(app, el); const f2 = el.querySelector('.st-find'); f2.focus(); f2.setSelectionRange(pos, pos); };
    el.onclick = e => {
      const row = e.target.closest('.st-s');
      if (row) return S.go(app, row.dataset.id);
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.a === 'prev') S.step(app, -1);
      else if (b.dataset.a === 'next') S.step(app, 1);
      else if (b.dataset.a === 'menu') {
        const r = b.getBoundingClientRect();
        const ck = (on, label) => (on ? '\u2713 ' : '\u2003 ') + label;
        D().menu(r.left, r.bottom, [
          { label: tr('Slip sheet revisions...'), fn: () => S.addRevisions(app) },
          { label: tr('Edit sheet numbers and titles...'), fn: () => S.editTags(app) },
          { label: tr('Read the title blocks again...'), fn: () => S.retag(app) },
          '-',
          { label: ck(set.sort !== 'file', tr('Sort by sheet number')), fn: () => { set.sort = 'number'; remember(set); S.show(app); } },
          { label: ck(set.sort === 'file', tr('Sort by file')), fn: () => { set.sort = 'file'; remember(set); S.show(app); } },
          '-',
          { label: ck((set.previous || 'stack') === 'stack', tr('Earlier revisions: stacked behind')), fn: () => { set.previous = 'stack'; remember(set); S.show(app); } },
          { label: ck(set.previous === 'grey', tr('Earlier revisions: greyed out')), fn: () => { set.previous = 'grey'; remember(set); S.show(app); } },
          { label: ck(set.previous === 'cross', tr('Earlier revisions: crossed out')), fn: () => { set.previous = 'cross'; remember(set); S.show(app); } },
          { label: ck(set.previous === 'hide', tr('Earlier revisions: hidden')), fn: () => { set.previous = 'hide'; remember(set); S.show(app); } },
          '-',
          { label: tr('Drawing log (Word / Excel)...'), fn: () => S.log(app) },
          { label: tr('One PDF of the set...'), fn: () => S.combine(app) },
          { label: tr('Close the set'), fn: () => { cur = null; S.show(app); } },
        ]);
      }
    };
    S.mark(app);
  };
  /** Highlight the sheet being looked at. */
  S.mark = function (app) {
    const el = document.querySelector('.st-panel');
    if (!el || !cur) return;
    const doc = app.doc(), v = app.view();
    el.querySelectorAll('.st-s.on').forEach(x => x.classList.remove('on'));
    if (!doc) return;
    const s = cur.sheets.find(x => x.file === doc._setKey && x.page === (v ? v.currentPage() : 0));
    if (s) { const row = el.querySelector(`.st-s[data-id="${CSS.escape(s.id)}"]`); if (row) { row.classList.add('on'); row.scrollIntoView({ block: 'nearest' }); } }
  };
  S.show = function (app) { app.showLeft('sets'); };

  /** Correct what was read: a sheet number, a title or a revision, a column at a time if you like. */
  S.editTags = async function (app) {
    const set = cur;
    if (!set) return;
    const list = S.ordered(set, { all: true });
    const body = document.createElement('div');
    body.innerHTML = `<p class="hint">${tr('Correct anything read wrongly. Select several rows and type in the box above a column to set them all at once.')}</p>
      <table class="tbl st-edit"><thead><tr><th></th><th>${tr('Sheet')}</th><th>${tr('Title')}</th><th>${tr('Revision')}</th><th>${tr('File')}</th></tr></thead><tbody>
      ${list.map(s => `<tr data-id="${GP.esc(s.id)}"><td><input type="checkbox" class="pick"></td>
        <td><input class="n" value="${GP.esc(s.number)}"></td><td><input class="t" value="${GP.esc(s.title)}"></td><td><input class="r" value="${GP.esc(s.rev)}" size="4"></td>
        <td>${GP.esc((set.files.find(f => f.key === s.file) || {}).name || '')} · ${s.page + 1}</td></tr>`).join('')}</tbody></table>
      <div class="st-bulk">${tr('For the ticked rows')}: <input class="b-r" placeholder="${tr('revision')}" size="6"> <button type="button" data-a="bulk">${tr('Set')}</button></div>`;
    body.onclick = e => {
      if (e.target.dataset.a !== 'bulk') return;
      const v = body.querySelector('.b-r').value;
      body.querySelectorAll('tbody tr').forEach(tr2 => { if (tr2.querySelector('.pick').checked) tr2.querySelector('.r').value = v; });
    };
    const ok = await D().modal(tr('Sheet numbers and titles'), body, [{ label: tr('Cancel'), value: null }, { label: tr('Save'), value: true, primary: true }], { wide: true });
    if (!ok) return;
    body.querySelectorAll('tbody tr').forEach(row => {
      const s = set.sheets.find(x => x.id === row.dataset.id);
      if (!s) return;
      s.number = row.querySelector('.n').value.trim();
      s.title = row.querySelector('.t').value.trim();
      s.rev = row.querySelector('.r').value.trim().toUpperCase();
      s.discipline = S.discipline(s.number);
    });
    S.stack(set);
    remember(set);
    await saveSetFile(set);
    S.show(app);
  };
  S.retag = async function (app) {
    const set = cur;
    if (!set) return;
    const regions = await S.pickRegions(app, set);
    set.regions = regions || null;
    set.sheets = await D().busy(tr('Reading the sheets...'), set_ => readFiles(set, set.files, set_));
    S.stack(set);
    remember(set);
    await saveSetFile(set);
    S.show(app);
  };

  /** The drawing log: every sheet, its title, its current revision, and the revisions before it. */
  S.logRows = function (set) {
    const fileName = key => (set.files.find(f => f.key === key) || {}).name || '';
    const rows = [];
    for (const s of S.ordered(set, { all: true }).filter(x => x.current)) {
      const older = set.sheets.filter(x => !x.current && x.number && x.number.toUpperCase() === (s.number || '').toUpperCase()).sort((a, b) => S.revCompare(a.rev, b.rev));
      rows.push([s.number, s.title, s.discipline || '', s.rev, older.map(x => x.rev ? tr('rev {r}').replace('{r}', x.rev) : fileName(x.file)).join(', '), fileName(s.file), String(s.page + 1)]);
    }
    return rows;
  };
  S.LOG_HEAD = () => [tr('Sheet'), tr('Title'), tr('Discipline'), tr('Revision'), tr('Earlier revisions'), tr('File'), tr('Page')];
  S.log = async function (app) {
    const set = cur;
    if (!set) return;
    const o = await D().form(tr('Drawing log'), [{ key: 'fmt', label: tr('Format'), type: 'select', options: [['xlsx', 'Excel'], ['docx', 'Word'], ['csv', 'CSV']], value: 'xlsx' }], { ok: tr('Save') });
    if (!o) return;
    const rows = S.logRows(set), head = S.LOG_HEAD();
    const base = set.name + ' - ' + tr('drawing log');
    if (o.fmt === 'csv') return GP.download(GP.reports.csv([head].concat(rows)), base + '.csv', 'text/csv');
    if (o.fmt === 'docx') return GP.download(GP.reports.docx(set.name, [{ p: tr('Drawing log') + ' · ' + new Date().toLocaleDateString() + ' · ' + tr('{n} sheets').replace('{n}', rows.length) }, { head, rows }]), base + '.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
    GP.download(GP.exporter.xlsxFromRows([{ name: tr('Drawing log'), rows: [head].concat(rows) }]), base + '.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  };

  /** One PDF of the set in set order: the current revisions, or every revision. For printing, or
   *  for sending. Each sheet keeps its markups; bookmarks are the sheet numbers and titles. */
  S.combine = async function (app) {
    const set = cur;
    if (!set) return;
    const o = await D().form(tr('One PDF of the set'), [
      { key: 'which', label: tr('Which sheets'), type: 'select', value: 'latest', options: [['latest', tr('the current revisions')], ['all', tr('every revision')], ['previous', tr('only the earlier revisions')]] },
      { key: 'open', label: tr('Open it when it is made'), type: 'checkbox', value: true },
    ], { ok: tr('Make it') });
    if (!o) return;
    const list = S.ordered(set, { all: true }).filter(s => o.which === 'all' || (o.which === 'latest' ? s.current : !s.current));
    if (!list.length) return D().alert(tr('There are no sheets of that kind in the set.'), tr('One PDF of the set'));
    const bytes = await D().busy(tr('Putting the set together...'), async set_ => {
      const out = new GP.engine.PDFDocument();
      const docs = new Map();
      for (const [k, s] of list.entries()) {
        set_(tr('Sheet {n} of {m}...').replace('{n}', k + 1).replace('{m}', list.length));
        if (!docs.has(s.file)) {
          const f = set.files.find(x => x.key === s.file);
          const d = GP.GPDocument.create(await bytesOf(set, f), f.name, null);
          const copy = d.renderCopy(true); copy.bake(true, true);     // the markups go in as part of the sheet
          docs.set(s.file, copy);
        }
        out.graftPage(-1, docs.get(s.file), s.page);
      }
      // bookmarks: one per sheet
      try {
        const it = out.outlineIterator();
        list.forEach((s, k) => it.insert({ title: (s.number || '—') + (s.title ? ' — ' + s.title : '') + (!s.current ? ' (' + tr('rev {r}').replace('{r}', s.rev || '?') + ')' : ''), uri: out.formatLinkURI({ type: 'Fit', page: k }), open: false }));
      } catch (e) { }
      return out.saveToBuffer('garbage=compact,compress').asUint8Array().slice();
    });
    const name = set.name + (o.which === 'latest' ? '' : o.which === 'all' ? ' - ' + tr('all revisions') : ' - ' + tr('earlier revisions')) + '.pdf';
    if (o.open) await app.openBytes(bytes, name);
    else GP.download(bytes, name, 'application/pdf');
  };

  // tests and the headless engine reach the internals through these
  S._readFiles = readFiles;
  S._use = set => { cur = set; };
  S._mem = mem;

  GP.sets = S;
  // the left panel's Set tab
  GP.panels.sets = (app, el) => S.panel(app, el);
  // keep the panel's highlight on the sheet being looked at
  GP.on('page-changed', () => { if (GP.app && cur) S.mark(GP.app); });
})();
