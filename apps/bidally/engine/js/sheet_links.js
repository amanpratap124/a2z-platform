/* Auto-link drawing tags (Pages > Auto-link sheet tags).
 * 1. Reads each sheet's number from its title block (the biggest sheet-number-looking text in
 *    the right-hand or bottom strip, preferring text next to a "SHEET NO." label).
 * 2. Finds where each drawing is titled on its sheet: a tag bubble with its title next to it
 *    ("5" + "BASE CABINET DETAIL", "2" + "EAST ELEVATION") or a title like "SECTION B".
 * 3. Links every tag that points at a sheet to that sheet, and straight to the drawing on it
 *    when the tag names one: detail and section bubbles (5 over A-501), elevation markers
 *    (1-4 around A-401), and notes such as "SEE 2/A-401" or "DETAIL 4 ON A-501".
 * Links made here are marked (/GPSL) so running it again replaces them.
 *
 * The window shows each page's sheet number and sheet name (read from the title block, or from a box
 * you drag around them on one sheet - the same place is read on every sheet), lets you choose which
 * kinds of tag to link (elevations, plans, sections, details, notes), look only for tags pointing at
 * certain sheets or only inside a part of the sheet, and lists every tag found - its page, the sheet
 * and page it goes to, and the drawing on it - before anything is linked. */
(function () {
  'use strict';
  const GP = window.GP, tr = GP.tr;
  const SHEET = '[A-Z]{1,3}[-.]?\\d{1,3}(?:[.-]\\d{1,3})?[A-Z]?';
  const SHEET_RE = new RegExp('^' + SHEET + '$');
  const SHEET_G = new RegExp('(?<![A-Z0-9.\\-])(' + SHEET + ')(?![A-Z0-9]|[.\\-]\\d)', 'g');
  const ID = '(?:[A-Z]?\\d{1,3}[A-Z]?|[A-Z]{1,2})';
  const ID_RE = new RegExp('^' + ID + '$');
  const KIND = '(?:DETAIL|DET|ELEVATION|ELEV|SECTION|SECT|SEC|PLAN|VIEW)(?:\\.?\\s*#\\s*|\\.\\s*|\\s+)';   // the word, then a space, '.' or '#'
  const BEFORE_INLINE = new RegExp('(?:^|[^A-Z0-9])(' + ID + ')\\s*/\\s*$');                       // 5/A-301
  const BEFORE_WORDS = new RegExp(KIND + '(' + ID + ')\\s*(?:/|ON|@|AT|SEE)?\\s*(?:SHEET|SHT\\.?|DWG\\.?)?\\s*$');  // DETAIL 4 ON A-501
  const TITLE_WORDS = /ELEVATION|ELEV\b|SECTION|DETAIL|PLAN\b|VIEW|SCHEDULE|AXON|ISOMETRIC|PROFILE|ENLARGED|SCALE/i;
  const TITLE_INLINE = new RegExp('^(?:[A-Z]+\\s+){0,2}' + KIND + '(' + ID + ')\\b');      // SECTION B, INTERIOR ELEVATION 3
  const SHEET_LABEL = /SHEET\s*(NO|NUMBER|#)|^SHEET:?$|DWG\.?\s*(NO|#)|DRAWING\s*(NO|NUMBER|#)|PAGE\s*NO/i;
  const norm = s => String(s).toUpperCase().replace(/[\s.\-]/g, '');

  const S = GP.sheetLinks = {};

  // ---------------------------------------------------------------- kinds of tag
  S.KINDS = () => [['elevation', tr('Elevations')], ['plan', tr('Plans')], ['section', tr('Sections')], ['detail', tr('Details')], ['sheet', tr('Notes and sheet references')]];
  const KIND_OF = [[/ELEVATION|ELEV\b|ELEV\.|INT\.?\s*ELEV/, 'elevation'], [/SECTION|SECT\b|SECT\.|\bSEC\b|\bSEC\./, 'section'], [/PLAN\b|PLANS\b|\bRCP\b|CEILING/, 'plan'], [/DETAIL|\bDET\b|\bDET\./, 'detail']];
  function kindWord(text) {
    // the kind word nearest the end (closest to the tag)
    let best = null, at = -1;
    for (const [re, k] of KIND_OF) { const g = new RegExp(re.source, 'g'); let m; while ((m = g.exec(text))) if (m.index > at) { at = m.index; best = k; } }
    return best;
  }
  S.kindWord = kindWord;
  /** What kind of drawing a tag points at: the word written with the tag, else the title of the drawing
   *  it points at, else an elevation marker's shape, else the name of the sheet it goes to. */
  S.kindOf = function (tag, title, sheetName) {
    if (tag.word) return tag.word;
    const t = title && kindWord(String(title).toUpperCase());
    if (t) return t;
    if (tag.multi) return 'elevation';
    if (!tag.id) return 'sheet';
    return kindWord(String(sheetName || '').toUpperCase()) || 'detail';
  };

  // ---------------------------------------------------------------- reading a part of the sheet
  /** The text inside a box, top to bottom then left to right. */
  S.textIn = function (lines, r) {
    return lines.filter(l => { const x = cx(l.r), y = cy(l.r); return x >= r[0] && x <= r[2] && y >= r[1] && y <= r[3]; })
      .sort((a, b) => (Math.abs(a.r[1] - b.r[1]) < Math.min(a.h, b.h) * 0.5 ? a.r[0] - b.r[0] : a.r[1] - b.r[1]))
      .map(l => l.trim).filter(Boolean).join(' ');
  };
  /** A region drawn on one sheet, moved to page i (kept the same distance from the corner `anchor`). */
  S.regionOn = function (doc, i, reg, anchor) {
    const [dx, dy] = GP.dialogs.anchorShift(doc.bounds(i), reg.pb || doc.bounds(i), anchor || 'br');
    return [reg.r[0] + dx, reg.r[1] + dy, reg.r[2] + dx, reg.r[3] + dy];
  };
  /** The sheet number written in a region: the first sheet-number-looking word, else all its text. */
  S.numberIn = function (lines, r) {
    const t = S.textIn(lines, r).toUpperCase();
    SHEET_G.lastIndex = 0;
    const m = SHEET_G.exec(t.replace(/(SHEET|DWG|DRAWING)\s*(NO\.?|NUMBER|#)?\s*[:.]?/g, ' '));
    return m ? m[1].replace(/\s+/g, '') : t.replace(/^(SHEET|DWG|DRAWING)\s*(NO\.?|NUMBER|#)?\s*[:.]?\s*/, '').trim();
  };
  S.nameIn = function (lines, r) {
    return S.textIn(lines, r).replace(/^(SHEET|DRAWING|DWG\.?)?\s*(TITLE|NAME)\s*[:.]?\s*/i, '').trim();
  };

  /** The sheet's name in its title block ("INTERIOR ELEVATIONS"), or ''. */
  const NAME_WORDS = /PLAN|ELEVATION|SECTION|DETAIL|SCHEDULE|COVER|NOTES|INDEX|CEILING|\bRCP\b|FINISH|LAYOUT|SITE|ROOF|FOUNDATION|FRAMING|DEMOLITION|TITLE SHEET|AXON|ISOMETRIC|LEGEND|SPECIFICATION/i;
  const NAME_LABEL = /^(SHEET|DRAWING|DWG\.?)\s*(TITLE|NAME)\s*[:.]?$|^TITLE\s*[:.]?$/i;
  S.sheetName = function (doc, i, lines, num) {
    const b = doc.bounds(i), W = b[2] - b[0], H = b[3] - b[1];
    lines = lines || S.lines(doc, i);
    num = num === undefined ? S.sheetNumber(doc, i, lines) : num;
    const inBlock = l => { const x = (cx(l.r) - b[0]) / W, y = (cy(l.r) - b[1]) / H; return x >= 0.8 || y >= 0.8; };
    const skip = l => !l.trim || l.trim.length < 3 || SHEET_LABEL.test(l.trim) || /SCALE|DATE|DRAWN|CHECKED|PROJECT\s*(NO|#)|JOB\s*(NO|#)|REV/i.test(l.trim) || (num && num.r && GP.rectsIntersect(l.r, num.r)) || SHEET_RE.test(l.trim.toUpperCase().replace(/\s+/g, ''));
    // a "SHEET TITLE" label: the text just below or after it
    for (const L of lines) {
      if (!NAME_LABEL.test(L.trim) || !inBlock(L)) continue;
      const after = lines.filter(t => t !== L && !skip(t) && t.r[1] >= L.r[1] - L.h * 0.3 && t.r[1] - L.r[3] < 4 * L.h && t.r[0] < L.r[2] + 20 * L.h && t.r[2] > L.r[0] - 4 * L.h)
        .sort((a, c) => (a.r[1] - c.r[1]) || (a.r[0] - c.r[0]));
      if (after.length) return after[0].trim;
    }
    const cand = lines.filter(l => inBlock(l) && !skip(l) && NAME_WORDS.test(l.trim));
    if (!cand.length) return '';
    const nr = num && num.r;
    cand.sort((a, c) => (nr ? Math.hypot(cx(a.r) - cx(nr), cy(a.r) - cy(nr)) - Math.hypot(cx(c.r) - cx(nr), cy(c.r) - cy(nr)) : c.h - a.h));
    return cand[0].trim;
  };

  /** Text lines of a page, each with its characters' boxes. Kept per page until the page's content
   *  changes, so reading the sheets, finding the tags and linking read each page once. */
  // (kept on the document as _slLines; document.js drops it, or a page of it, when content changes)
  const linesCache = { get: doc => doc._slLines, set: (doc, v) => { doc._slLines = v; } };
  S.lines = function (doc, i) {
    let c = linesCache.get(doc);
    const ver = doc._cver || 0;
    if (!c || c.ver !== ver) linesCache.set(doc, c = { ver, pages: new Map() });
    let out = c.pages.get(i);
    if (!out) { out = readLines(doc, i); c.pages.set(i, out); }
    return out;
  };
  /** Read many pages at once: the spare renderers each read some (in parallel, off the main thread);
   *  any page they could not read is read here. set(text) reports progress. */
  S.readAll = async function (doc, pages, set = () => { }) {
    let c = linesCache.get(doc);
    const ver = doc._cver || 0;
    if (!c || c.ver !== ver) linesCache.set(doc, c = { ver, pages: new Map() });
    const todo = pages.filter(i => !c.pages.has(i));
    let done = pages.length - todo.length;
    const tick = () => set(tr('Reading page {n} of {m}...').replace('{n}', Math.min(done + 1, pages.length)).replace('{m}', pages.length));
    if (todo.length > 1 && GP.renderer && GP.renderer.ok && doc._wver !== -1) {
      await Promise.all(todo.map(i => GP.renderer.chars(doc, i).then(m => {
        if (c.pages.has(i)) return;
        if (!m || !m.texts || (doc._cver || 0) !== ver) return;
        const out = [], b = m.boxes;
        let at = 0;
        for (let k = 0; k < m.texts.length; k++) {
          const text = m.texts[k], n = m.counts[k], boxes = new Array(n);
          let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
          for (let j = 0; j < n; j++, at += 4) {
            const bx = [b[at], b[at + 1], b[at + 2], b[at + 3]]; boxes[j] = bx;
            if (bx[0] < x0) x0 = bx[0]; if (bx[1] < y0) y0 = bx[1]; if (bx[2] > x1) x1 = bx[2]; if (bx[3] > y1) y1 = bx[3];
          }
          const w = x1 - x0, hh = y1 - y0;
          out.push({ text, up: text.toUpperCase(), r: [x0, y0, x1, y1], h: Math.max(1, text.trim().length > 1 && hh > 2 * w ? w : hh), boxes, trim: text.trim() });
        }
        c.pages.set(i, out);
        done++; if (done % 4 === 0) tick();
      }, () => { })));
    }
    for (const i of pages) {
      if (c.pages.has(i)) continue;
      c.pages.set(i, readLines(doc, i));
      done++;
      if (done % 5 === 0) { tick(); await new Promise(r => setTimeout(r)); }
    }
  };
  function readLines(doc, i) {
    const out = [];
    let chars = null, boxes = null, x0, y0, x1, y1;
    doc.stext(i).walk({
      beginLine() { chars = []; boxes = []; x0 = y0 = Infinity; x1 = y1 = -Infinity; },
      onChar(ch, origin, font, size, q) {
        // the character's box straight from its corners (no arrays made for each point)
        const a = Math.min(q[0], q[2], q[4], q[6]), b = Math.min(q[1], q[3], q[5], q[7]), c2 = Math.max(q[0], q[2], q[4], q[6]), d = Math.max(q[1], q[3], q[5], q[7]);
        chars.push(ch); boxes.push([a, b, c2, d]);
        if (a < x0) x0 = a; if (b < y0) y0 = b; if (c2 > x1) x1 = c2; if (d > y1) y1 = d;
      },
      endLine() {
        if (!chars || !chars.length) return;
        const text = chars.join('');
        const r = [x0, y0, x1, y1];
        const w = x1 - x0, hh = y1 - y0;
        const h = Math.max(1, text.trim().length > 1 && hh > 2 * w ? w : hh);     // vertical text: its width
        out.push({ text, up: text.toUpperCase(), r, h, boxes, trim: text.trim() });
        chars = null;
      },
    });
    return out;
  }
  const sub = (line, a, b) => {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let k = a; k < b && k < line.boxes.length; k++) { const x = line.boxes[k]; if (x[0] < x0) x0 = x[0]; if (x[1] < y0) y0 = x[1]; if (x[2] > x1) x1 = x[2]; if (x[3] > y1) y1 = x[3]; }
    return [x0, y0, x1, y1];
  };
  const cx = r => (r[0] + r[2]) / 2, cy = r => (r[1] + r[3]) / 2;
  const pad = (r, p) => [r[0] - p, r[1] - p, r[2] + p, r[3] + p];
  const union = (a, b) => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])];

  /** The sheet number in a page's title block: { name, r } or null. */
  S.sheetNumber = function (doc, i, lines) {
    const b = doc.bounds(i), W = b[2] - b[0], H = b[3] - b[1];
    lines = lines || S.lines(doc, i);
    const labels = lines.filter(l => SHEET_LABEL.test(l.trim));
    let best = null;
    for (const l of lines) {
      let name = null, r = l.r;
      const t = l.trim.toUpperCase().replace(/\s+/g, '');
      if (SHEET_RE.test(t) && /[A-Z]/.test(t)) name = l.trim.toUpperCase().replace(/\s+/g, '');
      else {
        const m = l.up.match(new RegExp('(?:SHEET|DWG\\.?|DRAWING)\\s*(?:NO\\.?|NUMBER|#)?\\s*[:.]?\\s*(' + SHEET + ')\\s*$'));
        if (m) { name = m[1]; const k = l.up.lastIndexOf(m[1]); r = sub(l, k, k + m[1].length); }
      }
      if (!name) continue;
      const x = (cx(r) - b[0]) / W, y = (cy(r) - b[1]) / H;
      if (x < 0.8 && y < 0.8) continue;                    // title blocks are on the right or at the bottom
      let score = r[3] - r[1];
      if (labels.some(L => L !== l && Math.hypot(cx(L.r) - cx(r), cy(L.r) - cy(r)) < 8 * Math.max(L.h, 6))) score *= 3;
      if (labels.includes(l)) score *= 3;
      if (x > 0.6 && y > 0.6) score *= 1.5;
      if (!best || score > best.score) best = { name, r, score };
    }
    if (!best) {
      try { const lab = doc.page(i).getLabel(); if (lab && SHEET_RE.test(lab.toUpperCase())) return { name: lab.toUpperCase(), r: null }; } catch (e) { }
      return null;
    }
    return { name: best.name, r: best.r };
  };

  /** Where each drawing is titled on a page: { id: rect }. */
  S.titles = function (doc, i, lines, sheetKeys) {
    const info = S.titleInfo(doc, i, lines, sheetKeys), out = {};
    for (const k of Object.keys(info)) out[k] = info[k].r;
    return out;
  };
  /** The same with each drawing's title: { id: { r, text } }. */
  S.titleInfo = function (doc, i, lines, sheetKeys) {
    const out = {}, hasSheet = l => { SHEET_G.lastIndex = 0; let m; while ((m = SHEET_G.exec(l.up))) if (sheetKeys.has(norm(m[1]))) return true; return false; };
    // a title written out: "SECTION B", "INTERIOR ELEVATION 3"
    for (const l of lines) {
      const m = l.up.trim().match(TITLE_INLINE);
      if (m && !hasSheet(l) && !(m[1] in out)) out[m[1]] = { r: l.r, text: l.trim };
    }
    // a tag bubble with the drawing's title to its right (only lines with a title word can be one,
    // looked up by height band so big sheets stay quick)
    const BAND = 24, bands = new Map();
    for (let k = 0; k < lines.length; k++) {
      const t = lines[k];
      if (!TITLE_WORDS.test(t.text)) continue;
      t._k = k;
      for (let k = Math.floor(t.r[1] / BAND); k <= Math.floor(t.r[3] / BAND); k++) { let l = bands.get(k); if (!l) bands.set(k, l = []); l.push(t); }
    }
    for (const L of lines) {
      if (!ID_RE.test(L.trim.toUpperCase()) || sheetKeys.has(norm(L.trim))) continue;
      const id = L.trim.toUpperCase(), h = L.h;
      const near = new Set();
      for (let k = Math.floor((L.r[1] - 2.5 * h) / BAND); k <= Math.floor((L.r[3] + 2.5 * h) / BAND); k++) for (const t of bands.get(k) || []) near.add(t);
      if (!near.size) continue;
      const T = [...near].sort((a, b) => a._k - b._k).find(t => t !== L && t.r[0] > L.r[2] && t.r[0] - L.r[2] < 8 * h &&
        t.r[3] > L.r[1] - 2.5 * h && t.r[1] < L.r[3] + 2.5 * h && TITLE_WORDS.test(t.text) && !hasSheet(t) && !ID_RE.test(t.trim.toUpperCase()));
      if (T) out[id] = { r: union(L.r, T.r), text: T.trim };
    }
    return out;
  };

  /** Tags on a page that point at known sheets. */
  S.tags = function (lines, sheetKeys) {
    const out = [];
    const ids = lines.filter(l => ID_RE.test(l.trim.toUpperCase()) && !sheetKeys.has(norm(l.trim)));
    for (const l of lines) {
      SHEET_G.lastIndex = 0;
      let m;
      while ((m = SHEET_G.exec(l.up))) {
        const key = norm(m[1]);
        if (!sheetKeys.has(key)) continue;
        const a = m.index, z = a + m[1].length, r = sub(l, a, z), h = Math.max(4, Math.min(r[3] - r[1], 40));
        const before = l.up.slice(0, a);
        const mi = before.match(BEFORE_INLINE) || before.match(BEFORE_WORDS);
        const word = kindWord(before);
        if (mi) {                                                    // 5/A-301, DETAIL 4 ON A-501
          const k = before.lastIndexOf(mi[1]);
          out.push({ key, r: sub(l, k, z), id: mi[1], word, note: l.trim.length > (z - k) + 2, text: l.trim });
          continue;
        }
        if (l.trim.length !== m[1].length) { out.push({ key, r, word, note: true, text: l.trim }); continue; }   // a sheet named in a note
        // a bubble or marker: tag letters / numbers right next to the sheet number
        const near = ids.filter(L => L !== l && L.h > 0.5 * h && L.h < 4 * h && (
          (Math.abs(cx(L.r) - cx(r)) < Math.max(r[2] - r[0], 2 * h) * 0.75 && (L.r[3] <= r[1] + 0.3 * h ? r[1] - L.r[3] < 2.5 * h : L.r[1] >= r[3] - 0.3 * h && L.r[1] - r[3] < 2.5 * h)) ||
          (Math.abs(cy(L.r) - cy(r)) < 1.2 * h && (L.r[0] >= r[2] ? L.r[0] - r[2] < 3 * h : r[0] - L.r[2] < 3 * h && L.r[2] <= r[0]))));
        if (near.length === 1) out.push({ key, r: union(near[0].r, r), id: near[0].trim.toUpperCase(), text: near[0].trim + '/' + l.trim });
        else {
          // a marker with several numbers round one sheet number is an elevation marker
          out.push({ key, r, multi: near.length > 1, text: l.trim });
          for (const L of near) out.push({ key, r: pad(L.r, 1), id: L.trim.toUpperCase(), multi: true, text: L.trim + '/' + l.trim });
        }
      }
    }
    return out;
  };

  /** Remove the links this command made before. */
  S.removeOld = function (doc) {
    let n = 0;
    for (let i = 0; i < doc.pageCount; i++) {
      const annots = doc.page(i).getObject().get('Annots');
      if (!annots || annots.isNull()) continue;
      const A = annots.resolve();
      for (let k = A.length - 1; k >= 0; k--) { const o = A.get(k).resolve(); if (o.isDictionary() && o.get('GPSL') && !o.get('GPSL').isNull()) { A.delete(k); n++; } }
    }
    return n;
  };
  function addLink(doc, i, r, dest) {
    const page = doc.page(i);
    page.createLink(r, doc.mdoc.formatLinkURI(dest));
    const A = page.getObject().get('Annots').resolve();
    for (let k = A.length - 1; k >= 0; k--) { const o = A.get(k).resolve(); if (o.isDictionary() && o.get('Subtype').toString() === '/Link') { o.put('GPSL', true); break; } }
  }

  /** Every tag on every page that points at one of the sheets, with what it goes to - nothing is linked.
   *  names[i] / titles[i]: page i's sheet number ('' when it is not a sheet) and sheet name.
   *  o: { kinds: ['elevation',...] (empty = all), look: 'A-4*, A-501, ELEVATION' (sheet numbers, sheet
   *  names or tag text; empty = all), regions: [{page, r, pb}] (only tags inside, empty = the whole
   *  sheet), details } */
  S.find = async function (doc, names, o = {}, set = () => { }, sheetNames = []) {
    const found = names.map(n => String(n || '').trim().toUpperCase());
    const sheetOf = new Map();
    found.forEach((n, i) => { if (n && !sheetOf.has(norm(n))) sheetOf.set(norm(n), i); });
    if (!sheetOf.size) return null;
    const keys = new Set(sheetOf.keys());
    const kinds = o.kinds && o.kinds.length ? new Set(o.kinds) : null;
    const words = String(o.look || '').split(/[,;]+/).map(w => w.trim().toUpperCase()).filter(Boolean);
    const wild = w => new RegExp('^' + w.replace(/[\s.\-]/g, '').replace(/[|\\{}()[\]^$+?]/g, '\\$&').replace(/\*/g, '.*') + '$');
    const pass = (key, tagText, name) => !words.length || words.some(w => (/\*/.test(w) ? wild(w).test(key) : norm(w) === key) || (name && String(name).toUpperCase().includes(w)) || String(tagText || '').toUpperCase().replace(/\s+/g, '').includes(w.replace(/\s+/g, '')));
    const lines = [], titles = [];
    await S.readAll(doc, [...Array(doc.pageCount).keys()], set);
    for (let i = 0; i < doc.pageCount; i++) {
      if (i % 20 === 0) { set(tr('Finding tags... page {n} of {m}').replace('{n}', i + 1).replace('{m}', doc.pageCount)); await new Promise(r => setTimeout(r)); }
      lines[i] = S.lines(doc, i);
      titles[i] = S.titleInfo(doc, i, lines[i], keys);
    }
    const out = [], missing = new Set();
    for (let i = 0; i < doc.pageCount; i++) {
      const own = found[i] ? S.sheetNumber(doc, i, lines[i]) : null;
      const areas = (o.regions || []).map(g => S.regionOn(doc, i, g, o.anchor || 'same'));
      const done = [];
      for (const tag of S.tags(lines[i], keys)) {
        const t = sheetOf.get(tag.key);
        if (own && own.r && t === i && GP.rectsIntersect(own.r, tag.r)) continue;           // the title block itself
        if (done.some(r => GP.rectsIntersect(r, tag.r) && Math.abs(r[0] - tag.r[0]) < 1 && Math.abs(r[1] - tag.r[1]) < 1)) continue;
        const ti = tag.id && titles[t] ? titles[t][tag.id] : null;
        const at = ti ? ti.r : null;
        if (t === i && (!at || GP.rectsIntersect(pad(at, 2), tag.r))) continue;          // a drawing's own title
        done.push(tag.r);
        if (areas.length && !areas.some(a => GP.rectContains(a, [cx(tag.r), cy(tag.r)]))) continue;
        const kind = S.kindOf(tag, ti && ti.text, sheetNames[t]);
        if (kinds && !kinds.has(kind)) continue;
        if (!pass(tag.key, (tag.id ? tag.id + '/' : '') + found[t] + ' ' + (tag.text || ''), sheetNames[t])) continue;
        if (tag.id && o.details !== false && !at) missing.add(tag.id + '/' + found[t]);
        out.push({ page: i, r: tag.r, id: tag.id || '', sheet: found[t], target: t, at, title: ti ? ti.text : '', kind, sheetName: sheetNames[t] || '', text: tag.text || '' });
      }
    }
    return { tags: out, sheets: sheetOf.size, missing: [...missing] };
  };

  /** Link the tags found (all of them, or `tags` - a list from S.find). Used by the command and by
   *  batch processing: `names[i]` is the sheet number of page i ('' for a page that is not a sheet). */
  S.apply = async function (doc, names, res = {}, set = () => { }, tags = null, sheetNames = []) {
    let list = tags, sheets = 0, missing = [];
    if (!list) {
      const f = await S.find(doc, names, res, set, sheetNames);
      if (!f) return null;
      list = f.tags; sheets = f.sheets; missing = f.missing;
    } else sheets = new Set(names.filter(Boolean).map(norm)).size;
    let made = 0, toDrawing = 0, removed = 0;
    doc.pushUndo(tr('Auto-link sheet tags'), true);
    if (res.replace) removed = S.removeOld(doc);
    for (const [k, tg] of list.entries()) {
      if (k && k % 300 === 0) { set(tr('Linking {n} of {m}...').replace('{n}', k).replace('{m}', list.length)); await new Promise(r => setTimeout(r)); }
      const box = pad(tg.r, 1.5), at = res.details !== false ? tg.at : null;
      if (at) { addLink(doc, tg.page, box, { type: 'FitR', page: tg.target, x: at[0], y: at[1], width: at[2] - at[0], height: at[3] - at[1] }); toDrawing++; }
      else addLink(doc, tg.page, box, { type: 'Fit', page: tg.target });
      made++;
    }
    doc.contentChanged();
    return { made, toDrawing, removed, sheets, missing };
  };

  // ---------------------------------------------------------------- the window
  S.run = async function (app) {
    const doc = app.doc();
    if (!doc) return;
    const D = GP.dialogs, esc = GP.esc;
    const lines = [];
    let nums = [], names = [];
    await D.busy(tr('Reading sheet numbers...'), async (set) => {
      await S.readAll(doc, [...Array(doc.pageCount).keys()], set);
      for (let i = 0; i < doc.pageCount; i++) {
        lines[i] = S.lines(doc, i);
        const s = S.sheetNumber(doc, i, lines[i]);
        nums.push(s ? s.name : '');
        names.push(S.sheetName(doc, i, lines[i], s));
      }
    });
    const saved = GP.settings.get('sheet_links', {});
    const st = {
      kinds: saved.kinds || S.KINDS().map(k => k[0]), look: '', regions: [], numReg: null, nameReg: null,
      details: saved.details !== false, replace: saved.replace !== false, found: null,
    };
    const body = document.createElement('div');
    body.className = 'sl';
    body.innerHTML = `
      <div class="sl-cols">
        <div class="sl-left">
          <h4>${esc(tr('Sheets'))}</h4>
          <p class="hint">${esc(tr('The sheet number and name read from each title block. Change any that are wrong; leave the number empty for pages that are not sheets.'))}</p>
          <div class="sl-readbtns">
            <button type="button" data-pick="num">${esc(tr('Read the number from a box...'))}</button>
            <button type="button" data-pick="name">${esc(tr('Read the name from a box...'))}</button>
          </div>
          <div class="mk-table sl-sheets"></div>
        </div>
        <div class="sl-right">
          <h4>${esc(tr('Tags to link'))}</h4>
          <div class="sl-kinds">${S.KINDS().map(([k, l]) => `<label class="sl-kind"><input type="checkbox" data-kind="${k}" ${st.kinds.includes(k) ? 'checked' : ''}><span>${esc(l)}</span></label>`).join('')}</div>
          <div class="form-row"><label for="sl-look">${esc(tr('Look for'))}</label><input type="text" id="sl-look" class="sl-look" placeholder="${esc(tr('A-4*, A-501, ELEVATION (empty = every sheet)'))}"></div>
          <div class="sl-area"><span class="sl-area-t"></span>
            <button type="button" data-pick="area">${esc(tr('Only inside a box...'))}</button>
            <button type="button" class="sl-area-clear" hidden>${esc(tr('Whole sheet'))}</button></div>
          <label class="sl-opt"><input type="checkbox" class="sl-details" ${st.details ? 'checked' : ''}><span>${esc(tr('Go straight to the drawing (detail, section, elevation) on the sheet when it can be found'))}</span></label>
          <label class="sl-opt"><input type="checkbox" class="sl-replace" ${st.replace ? 'checked' : ''}><span>${esc(tr('Replace the links this command made before'))}</span></label>
          <div class="sl-findrow"><button type="button" class="sl-find primary">${esc(tr('Find the tags'))}</button> <span class="sl-count hint"></span></div>
          <div class="mk-table sl-found"></div>
        </div>
      </div>`;
    const sheetsEl = body.querySelector('.sl-sheets'), foundEl = body.querySelector('.sl-found'), countEl = body.querySelector('.sl-count');
    const paintSheets = () => {
      sheetsEl.innerHTML = `<table><thead><tr><th>${esc(tr('Page'))}</th><th>${esc(tr('Sheet no.'))}</th><th>${esc(tr('Sheet name'))}</th></tr></thead><tbody>` +
        nums.map((n, i) => `<tr><td>${i + 1}</td><td><input type="text" class="sl-num" data-i="${i}" value="${esc(n)}"></td><td><input type="text" class="sl-name" data-i="${i}" value="${esc(names[i] || '')}"></td></tr>`).join('') + '</tbody></table>';
    };
    const readSheets = () => {
      sheetsEl.querySelectorAll('.sl-num').forEach(el => { nums[+el.dataset.i] = el.value.trim().toUpperCase(); });
      sheetsEl.querySelectorAll('.sl-name').forEach(el => { names[+el.dataset.i] = el.value.trim(); });
    };
    const paintArea = () => {
      body.querySelector('.sl-area-t').textContent = st.regions.length ? tr('Only inside {n} boxes').replace('{n}', st.regions.length) : tr('Looking over the whole sheet');
      body.querySelector('.sl-area-clear').hidden = !st.regions.length;
    };
    const KL = Object.fromEntries(S.KINDS());
    const paintFound = () => {
      if (!st.found) { foundEl.innerHTML = ''; countEl.textContent = ''; return; }
      const f = st.found.tags;
      countEl.textContent = tr('{n} tags found').replace('{n}', f.length);
      if (!f.length) { foundEl.innerHTML = `<p class="hint">${esc(tr('No tags match. Tick more kinds, clear "Look for", or check the sheet numbers.'))}</p>`; return; }
      foundEl.innerHTML = `<table><thead><tr><th><input type="checkbox" class="sl-all" checked title="${esc(tr('Tick all'))}"></th><th>${esc(tr('On page'))}</th><th>${esc(tr('Tag'))}</th><th>${esc(tr('Kind'))}</th><th>${esc(tr('Goes to'))}</th><th>${esc(tr('Drawing'))}</th><th></th></tr></thead><tbody>` +
        f.map((t, k) => `<tr data-k="${k}"><td><input type="checkbox" class="sl-tick" ${t.off ? '' : 'checked'}></td><td>${t.page + 1}${nums[t.page] ? ' · ' + esc(nums[t.page]) : ''}</td><td>${esc(t.id ? t.id + '/' + t.sheet : t.sheet)}</td><td>${esc(KL[t.kind] || t.kind)}</td>
          <td>${esc(t.sheet)} ${t.sheetName ? '- ' + esc(t.sheetName) : ''} <span class="hint">(${esc(tr('page {n}').replace('{n}', t.target + 1))})</span></td><td>${t.at ? esc(t.title || tr('found')) : (t.id ? `<span class="hint">${esc(tr('not found'))}</span>` : '')}</td>
          <td><button type="button" class="sl-show" title="${esc(tr('Show it'))}">${esc(tr('Show'))}</button></td></tr>`).join('') + '</tbody></table>';
    };
    const options = () => ({
      kinds: [...body.querySelectorAll('[data-kind]:checked')].map(x => x.dataset.kind),
      look: body.querySelector('.sl-look').value, regions: st.regions, anchor: 'same',
      details: body.querySelector('.sl-details').checked, replace: body.querySelector('.sl-replace').checked,
    });
    const find = async () => {
      readSheets();
      const o = options();
      st.found = await D.busy(tr('Finding tags...'), set => S.find(doc, nums, o, set, names));
      if (!st.found) st.found = { tags: [], sheets: 0, missing: [] };
      paintFound();
    };
    // re-read every sheet from the box drawn on one of them
    const fromBox = (which, reg) => {
      for (let i = 0; i < doc.pageCount; i++) {
        const r = S.regionOn(doc, i, reg, 'br');
        if (which === 'num') nums[i] = S.numberIn(lines[i], r).toUpperCase();
        else names[i] = S.nameIn(lines[i], r);
      }
    };
    body.addEventListener('input', e => { if (e.target.closest('.sl-sheets, .sl-look') || e.target.dataset.kind) { st.found = null; paintFound(); } });
    body.addEventListener('change', e => { if (e.target.dataset.kind) { st.found = null; paintFound(); } });
    body.onclick = async e => {
      const pk = e.target.closest('[data-pick]');
      if (pk) {
        readSheets();
        const w = pk.dataset.pick;
        const msg = w === 'num' ? tr('Drag a box around the sheet number in a title block. The same place is read on every sheet.')
          : w === 'name' ? tr('Drag a box around the sheet name in a title block. The same place is read on every sheet.')
          : tr('Drag a box around the part of the sheet to look for tags in (the drawing area). The same place is used on every sheet.');
        const g = await D.pickRegion(app, msg, 'capture');
        if (!g || g.doc !== doc) return;
        if (w === 'area') { st.regions.push(g); paintArea(); }
        else { fromBox(w, g); paintSheets(); }
        st.found = null; paintFound();
        return;
      }
      if (e.target.closest('.sl-area-clear')) { st.regions = []; paintArea(); st.found = null; paintFound(); return; }
      if (e.target.closest('.sl-find')) return find();
      if (e.target.classList.contains('sl-all')) { foundEl.querySelectorAll('.sl-tick').forEach(c => { c.checked = e.target.checked; }); return; }
      const sh = e.target.closest('.sl-show');
      if (sh) { const t = st.found.tags[+sh.closest('tr').dataset.k]; const v = app.view(); if (v && v.showRect) v.showRect(t.page, pad(t.r, 40)); }
    };
    body.addEventListener('change', e => { if (e.target.classList.contains('sl-tick')) st.found.tags[+e.target.closest('tr').dataset.k].off = !e.target.checked; });
    paintSheets(); paintArea();
    const ok = await D.modal(tr('Auto-link sheet tags'), body, [
      { label: tr('Cancel'), value: null },
      { label: tr('Link'), value: true, primary: true },
    ], { wide: true, cls: 'sheetlinks-form' });
    if (!ok) return;
    readSheets();
    const o = options();
    GP.settings.set('sheet_links', { kinds: o.kinds, details: o.details, replace: o.replace });
    if (!nums.some(Boolean)) { D.alert(tr('No sheet numbers: type them in, or read them from a box around the sheet number.')); return; }
    if (!st.found) await find();
    const out = await S.apply(doc, nums, o, () => { }, st.found.tags.filter(t => !t.off), names);
    if (!out) return;
    out.missing = st.found.missing;
    const { made, toDrawing, removed, sheets, missing } = out;
    app.showLinks = true;
    app.redrawAll && app.redrawAll();
    let msg = tr('Linked {n} tags to {s} sheets ({d} straight to the drawing).').replace('{n}', made).replace('{s}', sheets).replace('{d}', toDrawing);
    if (removed) msg += ' ' + tr('Replaced {n} links made before.').replace('{n}', removed);
    if (missing.length) msg += '\n\n' + tr('These tags go to their sheet, but the drawing was not found on it: {list}').replace('{list}', missing.slice(0, 20).join(', '));
    D.alert(msg, tr('Auto-link sheet tags'));
    return out;
  };
})();
