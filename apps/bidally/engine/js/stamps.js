/* Text stamps drawn as images (bold label in
 * a double border, with name and date), a library of custom image stamps, fill-in stamps,
 * and the user's saved signature and initials (drawn, typed or scanned). */
(function () {
  'use strict';
  const GP = window.GP, tr = GP.tr;
  const S = GP.stamps = {};
  S.PRESETS = [tr('APPROVED'), tr('APPROVED AS NOTED'), tr('REVIEWED'), tr('REVISE AND RESUBMIT'),
    tr('REJECTED'), tr('NOT APPROVED'), tr('DRAFT'), tr('FINAL'), tr('FOR CONSTRUCTION'),
    tr('NOT FOR CONSTRUCTION'), tr('FOR INFORMATION ONLY'), tr('RECEIVED'),
    tr('CONFIDENTIAL'), tr('VOID'), tr('COMPLETED')];
  S.IMAGE_PREFIX = 'image:';
  S.FORM_PREFIX = 'form:';
  S.FORM_PRESETS = [S.FORM_PREFIX + tr('PO #|Date ordered'), S.FORM_PREFIX + tr('Req #|Date submitted')];
  S.formFields = label => label.startsWith(S.FORM_PREFIX) ? label.slice(S.FORM_PREFIX.length).split('|').map(s => s.trim()).filter(Boolean) : null;
  S.isDateField = n => n.toLowerCase().startsWith('date') || n.toLowerCase().startsWith(tr('Date').toLowerCase());
  const SCALE = 4;

  S.detailLine = (author, withName = true, withDate = true) => [withName ? author : '', withDate ? GP.today() : ''].filter(Boolean).join('  ·  ');

  /** Text stamp -> {img: PNG data URL, w, h} in points. */
  S.render = function (label, color = '#c00000', detail = '', values = null) {
    const c = document.createElement('canvas'), g = c.getContext('2d');
    const big = `bold ${22 * SCALE}px Arial, Helvetica, sans-serif`, small = `${10 * SCALE}px Arial, Helvetica, sans-serif`;
    const fields = S.formFields(label);
    let lines;
    if (fields) lines = fields.map((f, i) => `${f}: ${(values && values[i]) || '________'}`);
    g.font = big;
    const title = fields ? '' : label;
    let w = title ? g.measureText(title).width : 0;
    g.font = small;
    if (detail) w = Math.max(w, g.measureText(detail).width);
    if (lines) { g.font = `bold ${13 * SCALE}px Arial`; lines.forEach(l => { w = Math.max(w, g.measureText(l).width); }); }
    const pad = 10 * SCALE;
    w += 2 * pad;
    let h = (title ? 26 * SCALE : 0) + (detail ? 13 * SCALE : 0) + (lines ? lines.length * 17 * SCALE : 0) + 1.2 * pad;
    c.width = Math.ceil(w); c.height = Math.ceil(h);
    g.strokeStyle = color; g.fillStyle = color;
    g.lineWidth = 2.5 * SCALE;
    roundRect(g, SCALE * 1.5, SCALE * 1.5, w - SCALE * 3, h - SCALE * 3, 6 * SCALE); g.stroke();
    g.lineWidth = 1 * SCALE;
    roundRect(g, SCALE * 4.5, SCALE * 4.5, w - SCALE * 9, h - SCALE * 9, 4 * SCALE); g.stroke();
    g.textAlign = 'center'; g.textBaseline = 'top';
    let y = 0.6 * pad;
    if (title) { g.font = big; g.fillText(title, w / 2, y); y += 26 * SCALE; }
    if (lines) { g.font = `bold ${13 * SCALE}px Arial`; g.textAlign = 'left'; lines.forEach(l => { g.fillText(l, pad, y); y += 17 * SCALE; }); g.textAlign = 'center'; }
    if (detail) { g.font = small; g.fillText(detail, w / 2, y); }
    return { img: c.toDataURL('image/png'), w: w / SCALE, h: h / SCALE };
  };
  function roundRect(g, x, y, w, h, r) {
    g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
    g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
  }

  // ---- custom image stamps (kept in settings, as the app-data folder did) ----
  S.library = () => GP.settings.get('stamp_library', []);
  S.addToLibrary = (name, dataURL) => { const l = S.library().filter(s => s.name !== name); l.push({ name, img: dataURL }); GP.settings.set('stamp_library', l); };
  S.removeFromLibrary = name => GP.settings.set('stamp_library', S.library().filter(s => s.name !== name));
  S.imageSize = url => new Promise(res => { const im = new Image(); im.onload = () => res([im.naturalWidth, im.naturalHeight]); im.onerror = () => res([200, 100]); im.src = url; });

  // ---- signatures ----
  const SIG = GP.signatures = {};
  SIG.get = which => GP.settings.get('sig.' + which, null);
  SIG.set = (which, url) => GP.settings.set('sig.' + which, url);
  /** Trim transparent margins and return PNG data URL. */
  SIG.trim = function (canvas) {
    const g = canvas.getContext('2d'), d = g.getImageData(0, 0, canvas.width, canvas.height).data;
    let x0 = canvas.width, y0 = canvas.height, x1 = 0, y1 = 0;
    for (let y = 0; y < canvas.height; y++) for (let x = 0; x < canvas.width; x++) {
      if (d[(y * canvas.width + x) * 4 + 3] > 10) { if (x < x0) x0 = x; if (y < y0) y0 = y; if (x > x1) x1 = x; if (y > y1) y1 = y; }
    }
    if (x1 < x0) return null;
    const pad = 4, o = document.createElement('canvas');
    o.width = x1 - x0 + 2 * pad; o.height = y1 - y0 + 2 * pad;
    o.getContext('2d').drawImage(canvas, x0 - pad, y0 - pad, o.width, o.height, 0, 0, o.width, o.height);
    return o.toDataURL('image/png');
  };
  /** Make white paper transparent in a scanned signature. */
  SIG.cleanScan = url => new Promise(res => {
    const im = new Image();
    im.onload = () => {
      const c = document.createElement('canvas'); c.width = im.naturalWidth; c.height = im.naturalHeight;
      const g = c.getContext('2d'); g.drawImage(im, 0, 0);
      const id = g.getImageData(0, 0, c.width, c.height), d = id.data;
      for (let i = 0; i < d.length; i += 4) { const l = (d[i] + d[i + 1] + d[i + 2]) / 3; if (l > 200) d[i + 3] = 0; else d[i + 3] = Math.min(255, (255 - l) * 1.6); }
      g.putImageData(id, 0, 0);
      res(SIG.trim(c) || url);
    };
    im.src = url;
  });
})();
