/* Reading the drawing scale off the sheet's own text
 * (title blocks: 'SCALE: 1/4" = 1'-0"', '1" = 20'', '1:50', 'NTS'). */
(function () {
  'use strict';
  const GP = window.GP;
  const S = GP.sheetScale = {};
  const QUOTES = { '“': '"', '”': '"', '″': '"', '‘': "'", '’': "'", '′': "'", '–': '-', '—': '-', '−': '-' };
  const PAPER = String.raw`(?:(?:(\d+)\s*-?\s*)?(\d+)\s*\/\s*(\d+)|(\d+(?:\.\d+)?))`;
  const ARCH = new RegExp(PAPER + String.raw`\s*(?:"|in\b)\s*=\s*(\d+(?:\.\d+)?)\s*(?:'|ft\b)(?:\s*-?\s*(\d+)(?:\s+(\d+)\/(\d+))?\s*")?`, 'i');
  const METRIC = /(?<![\d:.])1\s*:\s*(\d{1,5})(?![\d:])/;
  const METRIC_OK = new Set([2, 5, 10, 20, 25, 50, 75, 100, 125, 150, 200, 250, 300, 400, 500, 1000, 1250, 2000, 2500, 5000, 10000]);
  const NTS = /\bN\.?\s?T\.?\s?S\b\.?|\bNOT\s+TO\s+SCALE\b/i;
  const SCALE_LABEL = /^\s*(?:DRAWING\s+|DWG\.?\s+|PLOT\s+)?SCALE\s*[:.]?\s*$/i;
  const HAS_SCALE_WORD = /\bSCALE\b/i;

  function label(ratio, unit, text) {
    const hit = GP.measure.PRESETS.find(p => Math.abs(p[1] - ratio) < 1e-6);
    return hit ? hit[0] : text.split(/\s+/).join(' ');
  }

  /** The scale in one line of text: {label, ratio, unit}; ratio null for "not to scale". */
  S.parse = function (text) {
    const t = String(text).replace(/[“”″‘’′–—−]/g, c => QUOTES[c]);
    let m = ARCH.exec(t);
    if (m) {
      const paper = m[2] ? (parseFloat(m[1] || 0) + parseInt(m[2]) / parseInt(m[3])) : parseFloat(m[4]);
      if (!(paper > 0)) return null;
      let real = parseFloat(m[5]) * 12;
      if (m[6]) { real += parseInt(m[6]); if (m[7]) real += parseInt(m[7]) / parseInt(m[8]); }
      const ratio = real / paper;
      const unit = (paper === 1 && !m[6] && parseFloat(m[5]) >= 10) ? 'ft' : 'ft-in';
      return { label: label(ratio, unit, m[0]), ratio, unit };
    }
    m = METRIC.exec(t);
    if (m) {
      const n = parseInt(m[1]);
      if (METRIC_OK.has(n) || HAS_SCALE_WORD.test(t)) {
        const unit = n <= 50 ? 'mm' : 'm';
        return { label: label(n, unit, `1:${n}`), ratio: n, unit };
      }
    }
    if (NTS.test(t)) return { label: 'not to scale', ratio: null, unit: '' };
    return null;
  };

  /** Every scale note on a pdf.js page: title block (lower right) first. */
  S.find = async function (pdfPage) {
    const tc = await pdfPage.getTextContent();
    const vp = pdfPage.getViewport({ scale: 1 });
    // group items into lines by their y
    const lines = [];
    for (const it of tc.items) {
      if (!it.str || !it.str.trim()) continue;
      const x = it.transform[4], y = it.transform[5];
      let ln = lines.find(l => Math.abs(l.y - y) < 2 && x - l.x1 < 30 && x >= l.x0 - 2);
      if (!ln) { ln = { y, x0: x, x1: x + it.width, text: '' }; lines.push(ln); }
      ln.text += (ln.text && x - ln.x1 > 1.5 ? ' ' : '') + it.str;
      ln.x1 = Math.max(ln.x1, x + it.width);
    }
    const found = [], seen = new Set();
    let prevLabel = false;
    for (const ln of lines) {
      const text = ln.text.trim();
      if (SCALE_LABEL.test(text)) { prevLabel = true; continue; }
      const hit = S.parse(text);
      const labeled = prevLabel || HAS_SCALE_WORD.test(text);
      prevLabel = false;
      if (!hit) continue;
      const [sx, sy] = vp.convertToViewportPoint(ln.x0, ln.y);
      const where = (sx > vp.width * 0.55 && sy > vp.height * 0.7) ? 'title block' : 'drawing';
      const key = hit.label + '|' + where;
      if (seen.has(key)) continue;
      seen.add(key);
      found.push(Object.assign({ where, text, labeled }, hit));
    }
    found.sort((a, b) => ((a.where !== 'title block') - (b.where !== 'title block')) || ((!a.labeled) - (!b.labeled)) || ((a.ratio === null) - (b.ratio === null)));
    return found;
  };
  S.sheetScale = async function (pdfPage) {
    const f = await S.find(pdfPage);
    if (!f.length) return null;
    const tb = f.filter(x => x.where === 'title block');
    return (tb.length ? tb : f)[0];
  };
})();
