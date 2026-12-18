/* Form filling and form design.
 * Fields are real PDF form fields handled by the PDF engine: filling one sets its value and the PDF engine
 * redraws its appearance; the design tools add new AcroForm fields. */
(function () {
  'use strict';
  const GP = window.GP, tr = GP.tr;
  const F = GP.forms = {};

  /** Fill in the field clicked (Select or Hand tool). */
  F.activate = function (view, i, w) {
    const doc = view.doc;
    try { if (w.isReadOnly()) { view.app.status(tr('This field is read-only')); return; } } catch (e) { }
    const ft = w.getFieldType();
    const done = () => {
      try { w.update(); } catch (e) { } try { doc.page(i).update(); } catch (e) { }
      doc.dirty = true; doc.contentChanged([i]); view.rerender([i]);
      if (GP.formCalc) { const rc = GP.formCalc.recalc(doc); if (rc.changed.length) { view.rerender(); view.app.status(tr('{n} fields worked out').replace('{n}', rc.changed.length)); } }
    };
    if (ft === 'checkbox' || ft === 'radiobutton') { doc.pushUndo(tr('Fill in form'), true); w.toggle(); done(); return; }
    if (ft === 'signature') { view.app.signField(view, i, w.getBounds()); return; }
    const pg = view.pages[i], r = w.getBounds(), b = doc.bounds(i), z = view.zoom;
    let ed;
    if (ft === 'combobox' || ft === 'listbox') {
      ed = document.createElement('select');
      for (const o of w.getOptions()) { const op = document.createElement('option'); op.value = op.textContent = o; ed.appendChild(op); }
      ed.value = w.getValue();
    } else {
      ed = document.createElement(w.isMultiline() ? 'textarea' : 'input');
      if (w.isPassword && w.isPassword()) ed.type = 'password';
      ed.value = w.getValue() || '';
      const ml = w.getMaxLen && w.getMaxLen(); if (ml > 0) ed.maxLength = ml;
    }
    ed.className = 'inline-editor form-editor';
    Object.assign(ed.style, { left: (r[0] - b[0]) * z + 'px', top: (r[1] - b[1]) * z + 'px', width: (r[2] - r[0]) * z + 'px', height: (r[3] - r[1]) * z + 'px', fontSize: Math.max(10, (r[3] - r[1]) * z * 0.6) + 'px' });
    pg.div.appendChild(ed);
    view.app.inlineEditor = ed;
    setTimeout(() => ed.focus(), 0);
    let finished = false;
    const commit = ok => {
      if (finished) return; finished = true;
      ed.remove(); view.app.inlineEditor = null;
      if (!ok || ed.value === w.getValue()) return;
      doc.pushUndo(tr('Fill in form'), true);
      if (ft === 'combobox' || ft === 'listbox') w.setChoiceValue(ed.value); else w.setTextValue(ed.value);
      done();
    };
    ed.addEventListener('blur', () => commit(true));
    ed.addEventListener('change', () => { if (ed.tagName === 'SELECT') commit(true); });
    ed.addEventListener('keydown', e => {
      e.stopPropagation();
      if (e.key === 'Escape') commit(false);
      if (e.key === 'Enter' && ed.tagName === 'INPUT') commit(true);
      if (e.key === 'Tab') { e.preventDefault(); commit(true); F.nextField(view, i, w, e.shiftKey ? -1 : 1); }
    });
  };
  /** Tab / Shift+Tab: the next field in page order. */
  F.nextField = function (view, i, w, dir) {
    const all = [];
    for (let k = 0; k < view.doc.pageCount; k++) { try { view.doc.page(k).getWidgets().forEach(x => all.push({ page: k, w: x })); } catch (e) { } }
    if (!all.length) return;
    let at = w ? all.findIndex(x => x.page === i && x.w.getObject().asIndirect() === w.getObject().asIndirect()) : -1;
    const nx = all[(at + dir + all.length) % all.length];
    view.showRect(nx.page, nx.w.getBounds(), false);
    setTimeout(() => F.activate(view, nx.page, nx.w), 50);
  };

  /** Add a new form field (design tools). kind: f_text f_check f_radio f_combo f_sign f_initials */
  F.create = async function (view, i, rect, kind, preset) {
    const doc = view.doc, md = doc.mdoc;
    const base = { f_text: 'Text', f_check: 'Check', f_radio: 'Option', f_combo: 'Dropdown', f_sign: 'Signature', f_initials: 'Initials' }[kind];
    const count = (() => { let n = 0; for (let k = 0; k < doc.pageCount; k++) try { n += doc.page(k).getWidgets().length; } catch (e) { } return n; })();
    const fields = [{ key: 'name', label: tr('Field name'), value: base + (count + 1) }];
    if (kind === 'f_radio') fields.push({ key: 'group', label: tr('Group name (options with the same group: pick one)'), value: 'Group1' });
    if (kind === 'f_combo') fields.push({ key: 'choices', label: tr('Choices (one per line)'), type: 'textarea', value: 'Yes\nNo' });
    if (kind === 'f_text') fields.push({ key: 'multi', label: tr('Multiple lines'), type: 'checkbox', value: false });
    // preset: used when fields are made in bulk (automatic form recognition), so nothing is asked
    const v = preset ? Object.assign({ name: base + (count + 1), group: 'Group1', choices: 'Yes\nNo', multi: false }, preset)
      : await GP.dialogs.form(tr('New form field'), fields);
    if (!v) return;
    if (kind === 'f_check' || kind === 'f_radio') { const s = Math.max(12, Math.min(rect[2] - rect[0], rect[3] - rect[1]) || 14); rect = [rect[0], rect[1], rect[0] + s, rect[1] + s]; }
    if ((rect[2] - rect[0]) < 8) rect = [rect[0], rect[1], rect[0] + 150, rect[1] + 20];
    doc.docOp(tr('Add form field'), () => {
      const page = doc.page(i);
      const w = page.createAnnotation('Widget');
      w.setRect(rect);
      const o = w.getObject();
      const name = kind === 'f_radio' ? v.group : v.name;
      o.put('T', md.newString(name));
      o.put('F', 4);
      o.put('DA', md.newString('/Helv 0 Tf 0 g'));
      const mk = md.newDictionary(); mk.put('BC', [0.4, 0.4, 0.4]); mk.put('BG', [1, 1, 1]);
      o.put('MK', mk);
      if (kind === 'f_text' || kind === 'f_sign' || kind === 'f_initials') {
        o.put('FT', md.newName(kind === 'f_sign' ? 'Sig' : 'Tx'));
        if (v.multi) o.put('Ff', 4096);
        if (kind === 'f_initials') o.put('TU', md.newString(tr('Initials')));
      } else if (kind === 'f_check' || kind === 'f_radio') {
        o.put('FT', md.newName('Btn'));
        if (kind === 'f_radio') o.put('Ff', 49152);
        const on = kind === 'f_radio' ? (v.name || 'Choice').replace(/\s+/g, '') : 'Yes';
        const ap = md.newDictionary(), n = md.newDictionary(), d = md.newDictionary();
        const s = Math.min(rect[2] - rect[0], rect[3] - rect[1]);
        const onAp = md.addStream(kind === 'f_radio' ? `0 g ${s / 2} ${s / 2} m ${s / 2 + s * 0.25} ${s / 2} l h q 1 0 0 1 ${s / 2} ${s / 2} cm ${s * 0.25} 0 m ${s * 0.25} ${s * 0.14} ${s * 0.14} ${s * 0.25} 0 ${s * 0.25} c ${-s * 0.14} ${s * 0.25} ${-s * 0.25} ${s * 0.14} ${-s * 0.25} 0 c ${-s * 0.25} ${-s * 0.14} ${-s * 0.14} ${-s * 0.25} 0 ${-s * 0.25} c ${s * 0.14} ${-s * 0.25} ${s * 0.25} ${-s * 0.14} ${s * 0.25} 0 c f Q` : `0 g 1.5 w ${s * 0.2} ${s * 0.5} m ${s * 0.42} ${s * 0.25} l ${s * 0.8} ${s * 0.78} l S`, { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, s, s] });
        const offAp = md.addStream('', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, s, s] });
        n.put(on, onAp); n.put('Off', offAp); d.put(on, offAp); d.put('Off', offAp);
        ap.put('N', n); ap.put('D', d);
        o.put('AP', ap);
        o.put('AS', md.newName('Off'));
        o.put('V', md.newName('Off'));
      } else if (kind === 'f_combo') {
        o.put('FT', md.newName('Ch'));
        o.put('Ff', 131072);
        const opt = md.newArray();
        (v.choices || '').split('\n').map(s => s.trim()).filter(Boolean).forEach(c => opt.push(md.newString(c)));
        o.put('Opt', opt);
      }
      // register in the AcroForm
      const root = md.getTrailer().get('Root');
      let af = root.get('AcroForm');
      if (!af || af.isNull()) { af = md.addObject({ Fields: [] }); root.put('AcroForm', af); }
      let flds = af.get('Fields');
      if (!flds || flds.isNull()) { flds = md.newArray(); af.put('Fields', flds); }
      flds.push(o);
      let dr = af.get('DR');
      if (!dr || dr.isNull()) { dr = md.newDictionary(); af.put('DR', dr); }
      let fd = dr.get('Font');
      if (!fd || fd.isNull()) { fd = md.newDictionary(); dr.put('Font', fd); }
      if (fd.get('Helv').isNull()) fd.put('Helv', md.addSimpleFont(new GP.engine.Font('Helvetica')));
      if (af.get('DA').isNull()) af.put('DA', md.newString('/Helv 0 Tf 0 g'));
      af.put('NeedAppearances', true);
      try { w.update(); } catch (e) { }
    });
  };
  /** Highlight form fields toggle helper. */
  F.count = function (doc) { let n = 0; for (let k = 0; k < doc.pageCount; k++) try { n += doc.page(k).getWidgets().length; } catch (e) { } return n; };
})();
