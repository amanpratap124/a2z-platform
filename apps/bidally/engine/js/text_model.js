/* The page's own text, line by line and character by character, with each line's font,
 * size, colour and direction. Used by Find, Find & Replace, Edit text and text selection.
 * Rewriting part of a line keeps what comes before the change exactly as it was: only the
 * characters from the first change to the end of the line are removed and written again, in
 * the closest standard font (bold, serif and monospaced kept), size, colour and direction. */
(function () {
  'use strict';
  const GP = window.GP, tr = GP.tr;
  const T = GP.textModel = {};
  const cache = new WeakMap();
  const hex = c => '#' + c.map(v => Math.round(v * 255).toString(16).padStart(2, '0')).join('');

  /** Lines of page i: { text, chars:[{c, r, o}], rect, dir, angle, size, font, color }. */
  T.lines = function (doc, i) {
    const st = doc.stext(i);
    let out = cache.get(st);
    if (out) return out;
    out = [];
    let cur = null;
    st.walk({
      beginLine(bbox, wmode, dir) { cur = { chars: [], dir: dir || [1, 0] }; },
      onChar(c, origin, font, size, quad, color) {
        if (!cur.font) {
          let name = '';
          try { name = font.getName(); } catch (e) { }
          cur.font = { name, bold: /bold|black|heavy|semibold|demi/i.test(name) || safe(() => font.isBold()), italic: /italic|oblique/i.test(name) || safe(() => font.isItalic()), serif: safe(() => font.isSerif()) || /times|serif|roman|georgia|garamond/i.test(name), mono: safe(() => font.isMono()) || /cour|mono|consol/i.test(name) };
          cur.size = size; cur.color = hex(color || [0, 0, 0]);
        }
        cur.chars.push({ c, o: origin, r: GP.bboxOf([[quad[0], quad[1]], [quad[2], quad[3]], [quad[4], quad[5]], [quad[6], quad[7]]]) });
      },
      endLine() {
        if (cur && cur.chars.length) {
          cur.text = cur.chars.map(ch => ch.c).join('');
          cur.rect = GP.bboxOf(cur.chars.flatMap(ch => [[ch.r[0], ch.r[1]], [ch.r[2], ch.r[3]]]));
          cur.angle = Math.round(Math.atan2(-cur.dir[1], cur.dir[0]) * 180 / Math.PI * 100) / 100;
          cur.page = i;
          out.push(cur);
        }
        cur = null;
      },
    });
    cache.set(st, out);
    return out;
  };
  function safe(f) { try { return !!f(); } catch (e) { return false; } }

  /** The standard font closest to a line's font. */
  T.family = function (line) {
    const f = line.font || {};
    if (f.mono) return 'Courier';
    if (f.serif) return 'Times';
    return f.bold ? 'Helvetica-Bold' : 'Helvetica';
  };
  const charsBox = (line, a, b) => GP.bboxOf(line.chars.slice(a, b).flatMap(ch => [[ch.r[0], ch.r[1]], [ch.r[2], ch.r[3]]]));

  /** The line and character under a page point (or nearest on that line). */
  T.hit = function (doc, i, p, pad = 1.5) {
    for (const line of T.lines(doc, i)) {
      if (!GP.rectContains(line.rect, p, pad)) continue;
      let best = 0, bd = Infinity;
      line.chars.forEach((ch, k) => { const d = Math.hypot((ch.r[0] + ch.r[2]) / 2 - p[0], (ch.r[1] + ch.r[3]) / 2 - p[1]); if (d < bd) { bd = d; best = k; } });
      return { line, k: best };
    }
    return null;
  };
  /** The word around character k of a line: [from, to). */
  T.wordAt = function (line, k) {
    const isW = c => /[\p{L}\p{N}_'\-./]/u.test(c);
    if (!isW(line.text[k] || ' ')) return [k, k + 1];
    let a = k, b = k + 1;
    while (a > 0 && isW(line.text[a - 1])) a--;
    while (b < line.text.length && isW(line.text[b])) b++;
    // trailing punctuation is not part of the word
    while (b > a + 1 && /[.\-/]/.test(line.text[b - 1])) b--;
    return [a, b];
  };
  T.box = charsBox;

  /** Matches of a query in the document: [{page, line, from, to, r}]. */
  T.find = function (doc, q, { matchCase = false, wholeWord = false, pages } = {}) {
    if (!q) return [];
    const esc = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
    const re = new RegExp(wholeWord ? `(?<![\\p{L}\\p{N}_])${esc}(?![\\p{L}\\p{N}_])` : esc, 'gu' + (matchCase ? '' : 'i'));
    const out = [];
    for (const i of pages || [...Array(doc.pageCount).keys()]) {
      for (const line of T.lines(doc, i)) {
        re.lastIndex = 0;
        let m;
        while ((m = re.exec(line.text))) {
          if (!m[0].length) { re.lastIndex++; continue; }
          out.push({ page: i, line, from: m.index, to: m.index + m[0].length, r: charsBox(line, m.index, m.index + m[0].length) });
        }
      }
    }
    out.re = re;
    return out;
  };

  /** Remove characters [a, end) of a line from the page and write `text` in their place
   *  (call inside doc.docOp). */
  T.rewriteTail = function (doc, i, line, a, text, opts = {}) {
    const page = doc.page(i);
    const ch = line.chars[a] || line.chars[line.chars.length - 1];
    if (a < line.chars.length) {
      const r = charsBox(line, a, line.chars.length);
      const across = Math.abs(line.dir[0]) >= Math.abs(line.dir[1]);
      // shrink across the line so neighbouring lines are not touched, and start just inside
      // the first removed character so the one before it stays
      const h = across ? r[3] - r[1] : r[2] - r[0];
      const red = page.createAnnotation('Redact');
      if (across) red.setRect(line.dir[0] >= 0 ? [ch.r[0] + 0.15 * (ch.r[2] - ch.r[0]), r[1] + h * 0.25, r[2] + 0.5, r[3] - h * 0.25] : [r[0] - 0.5, r[1] + h * 0.25, ch.r[2] - 0.15 * (ch.r[2] - ch.r[0]), r[3] - h * 0.25]);
      else red.setRect(line.dir[1] >= 0 ? [r[0] + h * 0.25, ch.r[1] + 0.15 * (ch.r[3] - ch.r[1]), r[2] - h * 0.25, r[3] + 0.5] : [r[0] + h * 0.25, r[1] - 0.5, r[2] - h * 0.25, ch.r[3] - 0.15 * (ch.r[3] - ch.r[1])]);
      page.applyRedactions(false, 0, 0, 0);
    }
    if (!text) return;
    const o = a < line.chars.length ? ch.o : advance(line);
    doc.addContent(i, GP.textEdit.ops(doc, i, o[0], o[1], text, opts.size || line.size, opts.font || T.family(line), opts.color || line.color, line.angle), { tag: 'GPTX' });
  };
  function advance(line) {           // the point just after the last character
    const ch = line.chars[line.chars.length - 1], w = Math.hypot(ch.r[2] - ch.r[0], 0);
    return [ch.o[0] + line.dir[0] * (ch.r[2] - ch.r[0]), ch.o[1] + line.dir[1] * (ch.r[3] - ch.r[1])];
  }
  /** Replace a whole line's text (Edit text). */
  T.replaceLine = function (doc, i, line, text, opts) {
    doc.docOp(tr('Edit text'), () => T.rewriteTail(doc, i, line, 0, text, opts));
  };

  /** Replace matches. `hits` from T.find (all on their lines' current state). Each changed line
   *  is rewritten once from its first match. Returns how many were replaced. */
  T.replace = function (doc, hits, rep, label) {
    if (!hits.length) return 0;
    const byLine = new Map();
    for (const h of hits) { if (!byLine.has(h.line)) byLine.set(h.line, []); byLine.get(h.line).push(h); }
    let n = 0;
    doc.docOp(label || tr('Replace text'), () => {
      for (const [line, hs] of byLine) {
        hs.sort((a, b) => a.from - b.from);
        let s = '', at = hs[0].from;
        for (const h of hs) { s += line.text.slice(at, h.from) + rep; at = h.to; n++; }
        s += line.text.slice(at);
        T.rewriteTail(doc, line.page, line, hs[0].from, s.replace(/\s+$/, ''));
      }
    });
    return n;
  };
})();
