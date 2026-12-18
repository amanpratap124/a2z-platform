/* Rich text in text boxes and callouts: bold, italic, underline, color and size for any part of
 * the text, and left / center / right alignment per paragraph.
 *
 * The text is kept as paragraphs of runs on the markup (m.rich = [{align, runs: [{t, b, i, u, c, s}]}]),
 * with the plain text in m.text as before (search, lists, exports). Text with no formatting keeps no
 * m.rich at all. The layout here is shared by the screen and the saved PDF (its appearance), and the
 * PDF also gets the standard rich text (/RC) so other PDF programs show the formatting too. */
(function () {
  'use strict';
  const GP = window.GP, tr = GP.tr;
  const RT = GP.rich = {};
  const A = () => GP.annotations;
  const FAMILY = { Helvetica: ['Helvetica', 'Helvetica-Bold', 'Helvetica-Oblique', 'Helvetica-BoldOblique'], Times: ['Times-Roman', 'Times-Bold', 'Times-Italic', 'Times-BoldItalic'], Courier: ['Courier', 'Courier-Bold', 'Courier-Oblique', 'Courier-BoldOblique'] };
  const KEY = { Helvetica: ['Helv', 'HeBo', 'HeOb', 'HeBO'], Times: ['TiRo', 'TiBo', 'TiIt', 'TiBI'], Courier: ['Cour', 'CoBo', 'CoOb', 'CoBO'] };
  RT.FONT_RES = { Helv: 'Helvetica', HeBo: 'Helvetica-Bold', HeOb: 'Helvetica-Oblique', HeBO: 'Helvetica-BoldOblique', TiRo: 'Times-Roman', TiBo: 'Times-Bold', TiIt: 'Times-Italic', TiBI: 'Times-BoldItalic', Cour: 'Courier', CoBo: 'Courier-Bold', CoOb: 'Courier-Oblique', CoBO: 'Courier-BoldOblique' };
  const ix = (b, i) => (b ? 1 : 0) + (i ? 2 : 0);
  RT.fontName = (fam, b, i) => (FAMILY[fam] || FAMILY.Helvetica)[ix(b, i)];
  RT.fontKey = (fam, b, i) => (KEY[fam] || KEY.Helvetica)[ix(b, i)];

  RT.plain = rich => (rich || []).map(p => p.runs.map(r => r.t).join('')).join('\n');
  /** The markup's rich text, if it has some that still matches its text. */
  RT.of = m => (m && m.rich && m.rich.length && RT.plain(m.rich) === (m.text || '') ? m.rich : null);
  RT.formatted = rich => !!rich && rich.some(p => (p.align && p.align !== 'left') || p.runs.some(r => r.b || r.i || r.u || r.c || r.s));

  /** Lines laid out in the box: [{y, h, segs: [{x, w, t, fam, b, i, u, size, color}]}] (page points). */
  RT.layout = function (m) {
    const p = m.props, r = m.rect, fam = p.font || 'Helvetica', base = p.fontsize || 11, col = p.text_color || '#000000';
    const maxW = Math.max(10, (r[2] - r[0]) - 6), out = [];
    let y = r[1] + 2;
    for (const para of RT.of(m) || []) {
      // words with their style, spaces kept
      const toks = [];
      for (const run of para.runs) for (const w of run.t.split(/(\s+)/)) if (w) toks.push({ t: w, b: !!run.b, i: !!run.i, u: !!run.u, size: run.s || base, color: run.c || col });
      const lines = [[]];
      let x = 0;
      const W = tk => A().textWidth(tk.t, tk.size, RT.fontName(fam, tk.b, tk.i));
      for (const tk of toks) {
        const w = W(tk);
        if (x > 0 && x + w > maxW && !/^\s+$/.test(tk.t)) { lines.push([]); x = 0; }
        if (x === 0 && /^\s+$/.test(tk.t) && lines[lines.length - 1].length === 0 && lines.length > 1) continue;      // no space at the start of a wrapped line
        lines[lines.length - 1].push(Object.assign({ w }, tk)); x += w;
      }
      for (const ln of lines) {
        // merge neighbours of the same style (fewer pieces to draw)
        const segs = [];
        for (const s of ln) { const l = segs[segs.length - 1]; if (l && l.b === s.b && l.i === s.i && l.u === s.u && l.size === s.size && l.color === s.color) { l.t += s.t; l.w += s.w; } else segs.push(Object.assign({}, s)); }
        while (segs.length && /^\s*$/.test(segs[segs.length - 1].t)) segs.pop();
        if (segs.length) { const l = segs[segs.length - 1]; const tt = l.t.replace(/\s+$/, ''); if (tt !== l.t) { l.t = tt; l.w = A().textWidth(tt, l.size, RT.fontName(fam, l.b, l.i)); } }
        const lw = segs.reduce((s, g) => s + g.w, 0), h = Math.max(base, ...segs.map(g => g.size)) * 1.2;
        let x0 = r[0] + 3;
        if (para.align === 'center') x0 = r[0] + 3 + (maxW - lw) / 2; else if (para.align === 'right') x0 = r[0] + 3 + maxW - lw;
        for (const g of segs) { g.x = x0; g.fam = fam; x0 += g.w; }
        out.push({ y, h, segs });
        y += h;
      }
    }
    return out;
  };
  RT.height = m => RT.layout(m).reduce((s, l) => s + l.h, 0) + 6;

  /** SVG for the text of a rich text box. */
  RT.svg = function (m) {
    const op = m.props.opacity == null ? 1 : m.props.opacity;
    let s = '';
    for (const ln of RT.layout(m)) for (const g of ln.segs) {
      const base = ln.y + Math.max(...ln.segs.map(x => x.size)) * 0.98;
      s += `<text x="${g.x.toFixed(2)}" y="${base.toFixed(2)}" font-size="${g.size}" font-family='${A().FONTS[g.fam] || A().FONTS.Helvetica}' font-weight="${g.b ? 700 : 400}" font-style="${g.i ? 'italic' : 'normal'}" fill="${g.color}" xml:space="preserve">${GP.esc(g.t)}</text>`;
      if (g.u) s += `<line x1="${g.x.toFixed(2)}" y1="${(base + g.size * 0.12).toFixed(2)}" x2="${(g.x + g.w).toFixed(2)}" y2="${(base + g.size * 0.12).toFixed(2)}" stroke="${g.color}" stroke-width="${Math.max(0.5, g.size * 0.06).toFixed(2)}"/>`;
    }
    return `<g opacity="${op}">${s}</g>`;
  };
  /** PDF drawing operators for the text (Y flips page y to the appearance's y). */
  RT.ops = function (m, Y, n3, col, pdfStr) {
    const ops = [];
    for (const ln of RT.layout(m)) {
      const base = ln.y + Math.max(...ln.segs.map(x => x.size)) * 0.98;
      for (const g of ln.segs) {
        ops.push('BT', `/${RT.fontKey(g.fam, g.b, g.i)} ${n3(g.size)} Tf`, `${col(g.color)} rg`, `1 0 0 1 ${n3(g.x)} ${n3(Y(base))} Tm ${pdfStr(g.t)} Tj`, 'ET');
        if (g.u) { const uy = Y(base + g.size * 0.12); ops.push(`${col(g.color)} RG ${n3(Math.max(0.5, g.size * 0.06))} w ${n3(g.x)} ${n3(uy)} m ${n3(g.x + g.w)} ${n3(uy)} l S`); }
      }
    }
    return ops;
  };

  // ---------------------------------------------------------------- PDF rich text (/RC)
  const xesc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  RT.toRC = function (m) {
    const rich = RT.of(m); if (!rich) return null;
    const p = m.props, fam = { Helvetica: 'Helvetica', Times: 'Times New Roman', Courier: 'Courier' }[p.font || 'Helvetica'];
    return `<?xml version="1.0"?><body xmlns="http://www.w3.org/1999/xhtml" xmlns:xfa="http://www.xfa.org/schema/xfa-data/1.0/" xfa:APIVersion="Acrobat:11.0.0" xfa:spec="2.0.2" style="font-size:${p.fontsize || 11}pt;font-family:${fam};color:${p.text_color || '#000000'}">` +
      rich.map(pa => `<p dir="ltr" style="text-align:${pa.align || 'left'}">` + pa.runs.map(r => {
        const st = [r.b ? 'font-weight:bold' : '', r.i ? 'font-style:italic' : '', r.u ? 'text-decoration:underline' : '', r.c ? 'color:' + r.c : '', r.s ? 'font-size:' + r.s + 'pt' : ''].filter(Boolean).join(';');
        return st ? `<span style="${st}">${xesc(r.t)}</span>` : xesc(r.t);
      }).join('') + '</p>').join('') + '</body>';
  };
  /** Rich text from a PDF's /RC (XHTML), as paragraphs of runs, or null. */
  RT.fromRC = function (xml, base) {
    try {
      const d = new DOMParser().parseFromString(String(xml).replace(/^<\?xml[^>]*>/, ''), 'text/html'), body = d.body;
      const out = [];
      const styleOf = (el, st) => {
        const s = Object.assign({}, st), css = (el.getAttribute && el.getAttribute('style')) || '', tag = (el.tagName || '').toLowerCase();
        if (tag === 'b' || tag === 'strong' || /font-weight\s*:\s*(bold|[6-9]00)/i.test(css)) s.b = true;
        if (tag === 'i' || tag === 'em' || /font-style\s*:\s*italic/i.test(css)) s.i = true;
        if (tag === 'u' || /text-decoration[^;]*underline/i.test(css)) s.u = true;
        const c = /(?:^|;)\s*color\s*:\s*([^;]+)/i.exec(css); if (c) s.c = GP.colorToHex ? GP.colorToHex(c[1].trim()) : c[1].trim();
        const z = /font-size\s*:\s*([\d.]+)pt/i.exec(css); if (z && +z[1] !== base) s.s = +z[1];
        return s;
      };
      const walk = (node, st, para) => {
        for (const ch of node.childNodes) {
          if (ch.nodeType === 3) { if (ch.nodeValue) para.runs.push(Object.assign({ t: ch.nodeValue.replace(/\n/g, ' ') }, st)); continue; }
          if (ch.nodeType !== 1) continue;
          const tag = ch.tagName.toLowerCase();
          if (tag === 'p' || tag === 'div') {
            if (para.runs.length) out.push(para);
            const al = /text-align\s*:\s*(left|center|right)/i.exec(ch.getAttribute('style') || '');
            const np = { align: al ? al[1].toLowerCase() : 'left', runs: [] };
            walk(ch, styleOf(ch, st), np);
            out.push(np);
            para = { align: 'left', runs: [] };
          } else if (tag === 'br') { out.push(para); para = { align: para.align, runs: [] }; }
          else walk(ch, styleOf(ch, st), para);
        }
        return para;
      };
      const last = walk(body, styleOf(body, {}), { align: 'left', runs: [] });
      if (last.runs.length) out.push(last);
      // body-level color and size are the defaults, not formatting
      const bs = styleOf(body, {});
      for (const pa of out) for (const r of pa.runs) { if (bs.c && r.c === bs.c) delete r.c; if (r.s === base) delete r.s; for (const k of ['b', 'i', 'u']) if (!r[k]) delete r[k]; }
      return out.length ? out : null;
    } catch (e) { return null; }
  };

  // ---------------------------------------------------------------- the editor
  const rgbHex = c => { const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(c || ''); return m ? '#' + [m[1], m[2], m[3]].map(x => (+x).toString(16).padStart(2, '0')).join('') : null; };
  /** A rich text editor over a text box: a contenteditable box with a small toolbar.
   *  Its .value is the plain text; .rich() the paragraphs (null when nothing is formatted). */
  RT.editor = function (m, z, place) {
    const p = m.props, base = p.fontsize || 11, fam = p.font || 'Helvetica', col = p.text_color || '#000000';
    const ed = document.createElement('div');
    ed.className = 'inline-editor rich-editor';
    ed.contentEditable = 'true';
    ed.spellcheck = true;
    Object.assign(ed.style, { fontSize: base * z + 'px', fontFamily: A().FONTS[fam], color: col, lineHeight: '1.2' });
    const span = (r) => {
      const s = document.createElement('span');
      if (r.b) s.style.fontWeight = '700';
      if (r.i) s.style.fontStyle = 'italic';
      if (r.u) s.style.textDecoration = 'underline';
      if (r.c) s.style.color = r.c;
      if (r.s) { s.dataset.size = r.s; s.style.fontSize = r.s * z + 'px'; }
      s.textContent = r.t;
      return s;
    };
    const rich = RT.of(m) || String(m.text || '').split('\n').map(t => ({ align: 'left', runs: [{ t }] }));
    for (const pa of rich) {
      const d = document.createElement('div');
      if (pa.align && pa.align !== 'left') d.style.textAlign = pa.align;
      for (const r of pa.runs) if (r.t) d.appendChild(span(r));
      if (!d.childNodes.length) d.appendChild(document.createElement('br'));
      ed.appendChild(d);
    }
    Object.defineProperty(ed, 'value', {
      get: () => RT.plain(read()),
      set: v => { ed.innerHTML = ''; String(v).split('\n').forEach(t => { const d = document.createElement('div'); d.textContent = t; if (!t) d.appendChild(document.createElement('br')); ed.appendChild(d); }); },
    });
    // read the editor back into paragraphs of runs
    const read = () => {
      const out = [];
      let para = { align: 'left', runs: [] };
      const styleOf = node => {
        const el = node.nodeType === 1 ? node : node.parentElement, cs = getComputedStyle(el), r = {};
        if (parseInt(cs.fontWeight, 10) >= 600) r.b = true;
        if (cs.fontStyle === 'italic' || cs.fontStyle === 'oblique') r.i = true;
        for (let a = el; a && a !== ed.parentNode; a = a.parentElement) { if (/underline/.test(getComputedStyle(a).textDecorationLine)) { r.u = true; break; } if (a === ed) break; }
        const c = rgbHex(cs.color); if (c && c.toLowerCase() !== col.toLowerCase()) r.c = c;
        const sz = el.closest('[data-size]'); if (sz && ed.contains(sz) && +sz.dataset.size !== base) r.s = +sz.dataset.size;
        return r;
      };
      const flush = () => { out.push(para); para = { align: 'left', runs: [] }; };
      const walk = (node, top) => {
        for (const ch of node.childNodes) {
          if (ch.nodeType === 3) { if (ch.nodeValue) { const t = ch.nodeValue.replace(/ /g, ' ').replace(/\n/g, ''); if (t) para.runs.push(Object.assign({ t }, styleOf(ch))); } continue; }
          if (ch.nodeType !== 1) continue;
          const tag = ch.tagName;
          if (tag === 'BR') { if (!(top && ch === ch.parentNode.lastChild && ch.parentNode !== ed)) flush(); continue; }
          if (tag === 'DIV' || tag === 'P') {
            if (para.runs.length) flush();
            para.align = ch.style.textAlign || 'left';
            walk(ch, true);
            flush();
            continue;
          }
          walk(ch, false);
        }
      };
      walk(ed, true);
      if (para.runs.length) flush();
      // a trailing <br> in a div makes an empty paragraph: drop duplicates of that
      for (const pa of out) {
        const merged = [];
        for (const r of pa.runs) { const l = merged[merged.length - 1]; if (l && l.b === r.b && l.i === r.i && l.u === r.u && l.c === r.c && l.s === r.s) l.t += r.t; else merged.push(Object.assign({}, r)); }
        pa.runs = merged.length ? merged : [{ t: '' }];
        if (pa.align === 'start' || !pa.align) pa.align = 'left';
      }
      while (out.length > 1 && RT.plain([out[out.length - 1]]) === '' && out.length > rich.length) out.pop();
      return out.length ? out : [{ align: 'left', runs: [{ t: '' }] }];
    };
    ed.rich = () => { const r = read(); return RT.formatted(r) ? r : null; };

    // the toolbar
    const bar = document.createElement('div');
    bar.className = 'rich-bar';
    bar.innerHTML = `<button type="button" data-c="bold" title="${GP.esc(tr('Bold'))} (Ctrl+B)"><b>B</b></button><button type="button" data-c="italic" title="${GP.esc(tr('Italic'))} (Ctrl+I)"><i>I</i></button><button type="button" data-c="underline" title="${GP.esc(tr('Underline'))} (Ctrl+U)"><u>U</u></button>
      <select data-c="size" title="${GP.esc(tr('Size of the selected text'))}"><option value="">${GP.esc(tr('Size'))}</option>${[6, 7, 8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 36, 48, 72].map(n => `<option value="${n}">${n}</option>`).join('')}</select>
      <input type="color" data-c="color" title="${GP.esc(tr('Color of the selected text'))}" value="${GP.esc(col)}">
      <span class="rb-sep"></span>${[['left', tr('Align left'), 'M2 3h12M2 7h8M2 11h12M2 15h8'], ['center', tr('Center'), 'M2 3h12M4 7h8M2 11h12M4 15h8'], ['right', tr('Align right'), 'M2 3h12M6 7h8M2 11h12M6 15h8']].map(([c, t, d]) => `<button type="button" data-c="${c}" title="${GP.esc(t)}"><svg width="14" height="16" viewBox="0 0 16 18" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="${d}"/></svg></button>`).join('')}`;
    let saved = null;
    const keep = () => { const s = getSelection(); if (s.rangeCount && ed.contains(s.anchorNode)) saved = s.getRangeAt(0).cloneRange(); };
    const restore = () => { if (!saved) return; const s = getSelection(); s.removeAllRanges(); s.addRange(saved); };
    document.addEventListener('selectionchange', keep);
    ed._cleanup = () => { document.removeEventListener('selectionchange', keep); bar.remove(); };
    const blocks = () => {
      const s = getSelection(); if (!s.rangeCount) return [];
      const r = s.getRangeAt(0), top = n => { while (n && n.parentNode !== ed) n = n.parentNode; return n; };
      const a = top(r.startContainer), b = top(r.endContainer), out = [];
      for (let n = a; n; n = n.nextSibling) { if (n.nodeType === 1) out.push(n); if (n === b) break; }
      return out;
    };
    const wrapSize = n => {
      const s = getSelection(); if (!s.rangeCount || s.isCollapsed) return;
      const r = s.getRangeAt(0), frag = r.extractContents(), sp = document.createElement('span');
      sp.dataset.size = n; sp.style.fontSize = n * z + 'px';
      frag.querySelectorAll && frag.querySelectorAll('[data-size]').forEach(x => { delete x.dataset.size; x.style.fontSize = ''; });
      sp.appendChild(frag); r.insertNode(sp);
      s.removeAllRanges(); const nr = document.createRange(); nr.selectNodeContents(sp); s.addRange(nr);
    };
    bar.addEventListener('mousedown', e => { if (e.target.tagName !== 'SELECT' && e.target.tagName !== 'INPUT') e.preventDefault(); ed._barBusy = true; });
    bar.addEventListener('click', e => {
      const b = e.target.closest('button[data-c]'); if (!b) return;
      restore(); ed.focus();
      const c = b.dataset.c;
      if (c === 'bold' || c === 'italic' || c === 'underline') { document.execCommand('styleWithCSS', false, true); document.execCommand(c); }
      else blocks().forEach(d => { d.style.textAlign = c === 'left' ? '' : c; });
      ed._barBusy = false;
    });
    bar.querySelector('[data-c=size]').onchange = e => { const n = +e.target.value; restore(); ed.focus(); if (n) wrapSize(n); e.target.value = ''; ed._barBusy = false; };
    bar.querySelector('[data-c=color]').onchange = e => { restore(); ed.focus(); document.execCommand('styleWithCSS', false, true); document.execCommand('foreColor', false, e.target.value); ed._barBusy = false; };
    ed.addEventListener('keydown', e => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && ['b', 'i', 'u'].includes(e.key.toLowerCase())) { e.preventDefault(); document.execCommand('styleWithCSS', false, true); document.execCommand({ b: 'bold', i: 'italic', u: 'underline' }[e.key.toLowerCase()]); }
    });
    // pasted text comes in plain
    ed.addEventListener('paste', e => { e.preventDefault(); const t = (e.clipboardData || window.clipboardData).getData('text/plain'); document.execCommand('insertText', false, t); });
    place(ed, bar);
    return ed;
  };
})();
