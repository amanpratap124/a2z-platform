/* Calculations and checks on form fields.
 *
 * A quote form should add itself up and tell you when a price is missing, in Guava and in whatever
 * reader the customer opens it in. So a rule is written twice: once as Guava's own rule, which Guava
 * works out itself the moment a field is filled in, and once as the standard form script that Acrobat
 * and Foxit run. Formulas are read by a small parser - never by handing the text to the browser - so a
 * form from outside cannot run anything on this computer. */
(function () {
  'use strict';
  const GP = window.GP, tr = GP.tr;
  const D = () => GP.dialogs;
  const C = {};

  C.FORMATS = [['', () => tr('plain text')], ['number', () => tr('number')], ['currency', () => tr('money')], ['percent', () => tr('percentage')], ['date', () => tr('date')], ['integer', () => tr('whole number')]];
  C.KINDS = [['', () => tr('no calculation')], ['sum', () => tr('add up these fields')], ['product', () => tr('multiply these fields')], ['average', () => tr('average of these fields')], ['min', () => tr('smallest of these fields')], ['max', () => tr('largest of these fields')], ['formula', () => tr('this formula')]];

  // ---------------------------------------------------------------- the little expression reader
  /** Work out expr with values from vals. Throws on anything it does not understand. */
  /**
   * @param {string} expr
   * @param {object} vals
   * @param {object} [opt]  { strict } - with strict, a division by zero is an error rather than 0.
   *   Form fields stay forgiving, the way every other PDF reader is. A takeoff column asks for
   *   strict, because a cost quietly reading 0.00 where the sum did not work is a quote somebody
   *   would send.
   */
  C.evaluate = function (expr, vals, opt) {
    const strict = !!(opt && opt.strict);
    const src = String(expr || '');
    let at = 0;
    const ws = () => { while (at < src.length && /\s/.test(src[at])) at++; };
    const peek = () => { ws(); return src[at]; };
    const eat = ch => { ws(); if (src[at] !== ch) throw new Error(tr('Expected {c}').replace('{c}', ch)); at++; };
    const FN = {
      sum: a => a.reduce((s, v) => s + v, 0),
      avg: a => a.length ? a.reduce((s, v) => s + v, 0) / a.length : 0,
      min: a => a.length ? Math.min(...a) : 0,
      max: a => a.length ? Math.max(...a) : 0,
      round: a => Math.round(a[0] * Math.pow(10, a[1] || 0)) / Math.pow(10, a[1] || 0),
      abs: a => Math.abs(a[0]),
      count: a => a.filter(v => v !== 0).length,
      if: a => (a[0] ? a[1] : a[2]) || 0,
    };
    const value = () => {
      ws();
      if (peek() === '(') { eat('('); const v = sum(); eat(')'); return v; }
      if (peek() === '-') { at++; return -value(); }
      const n = /^\d+(\.\d+)?/.exec(src.slice(at));
      if (n) { at += n[0].length; return parseFloat(n[0]); }
      const id = /^[A-Za-z_][A-Za-z0-9_.\- ]*/.exec(src.slice(at));
      if (!id) throw new Error(tr('Cannot read the formula from here: {s}').replace('{s}', src.slice(at, at + 12)));
      let name = id[0];
      at += name.length;
      ws();
      if (src[at] === '(') {                                   // a function
        const fn = FN[name.trim().toLowerCase()];
        if (!fn) throw new Error(tr('{f} is not one of the functions').replace('{f}', name.trim()));
        eat('(');
        const args = [];
        if (peek() !== ')') { args.push(sum()); while (peek() === ',' || peek() === ';') { at++; args.push(sum()); } }
        eat(')');
        return fn(args);
      }
      name = name.trim();
      const v = vals[name];
      if (v === undefined) throw new Error(tr('There is no field called {n}').replace('{n}', name));
      return num(v);
    };
    const pow = () => { let v = value(); ws(); while (src[at] === '^') { at++; v = Math.pow(v, value()); ws(); } return v; };
    const mul = () => {
      let v = pow(); ws();
      while (src[at] === '*' || src[at] === '/' || src[at] === '%') {
        const op = src[at++]; const r = pow();
        if (!r && (op === '/' || op === '%')) {
          if (strict) throw new Error(tr('this divides by zero'));
          v = 0;                                  // as every other PDF reader answers it
        } else v = op === '*' ? v * r : op === '/' ? v / r : v % r;
        ws();
      }
      return v;
    };
    const sum = () => {
      let v = mul(); ws();
      while (src[at] === '+' || src[at] === '-' || (src[at] === '<' || src[at] === '>') ) {
        const op = src[at++];
        if (op === '<' || op === '>') { const eq = src[at] === '='; if (eq) at++; const r = mul(); v = (op === '<' ? (eq ? v <= r : v < r) : (eq ? v >= r : v > r)) ? 1 : 0; }
        else { const r = mul(); v = op === '+' ? v + r : v - r; }
        ws();
      }
      return v;
    };
    const out = sum();
    ws();
    if (at < src.length) throw new Error(tr('There is something extra at the end: {s}').replace('{s}', src.slice(at)));
    return out;
  };
  const num = v => { const n = parseFloat(String(v == null ? '' : v).replace(/[^0-9.eE+-]/g, '')); return isFinite(n) ? n : 0; };
  C.number = num;

  // ---------------------------------------------------------------- rules in the file
  const widgets = doc => {
    const out = [];
    for (let i = 0; i < doc.pageCount; i++) {
      try { for (const w of doc.page(i).getWidgets()) out.push({ page: i, w, name: w.getName() || '', type: w.getFieldType() }); } catch (e) { }
    }
    return out;
  };
  C.fields = widgets;

  C.ruleOf = function (w) {
    try { const v = w.getObject().get('GPRULE'); if (v && !v.isNull()) return JSON.parse(v.asString()); } catch (e) { }
    return null;
  };
  /** Every rule in the document, by field name. */
  C.rules = function (doc) {
    const out = {};
    for (const f of widgets(doc)) { const r = C.ruleOf(f.w); if (r) out[f.name] = r; }
    return out;
  };
  /** Save a rule on a field: Guava's own copy, plus the standard form script for other readers. */
  C.setRule = function (doc, name, rule) {
    const md = doc.mdoc;
    const f = widgets(doc).find(x => x.name === name);
    if (!f) return false;
    doc.docOp(tr('Form rules'), () => {
      const o = widgets(doc).find(x => x.name === name).w.getObject();
      if (!rule || (!rule.calc && !rule.format && !rule.required && rule.min == null && rule.max == null && !rule.pattern)) {
        o.delete('GPRULE'); o.delete('AA');
        if (rule && rule.required === false) o.put('Ff', (o.get('Ff') && !o.get('Ff').isNull() ? o.get('Ff').asNumber() : 0) & ~2);
        return;
      }
      o.put('GPRULE', md.newString(JSON.stringify(rule)));
      let ff = o.get('Ff') && !o.get('Ff').isNull() ? o.get('Ff').asNumber() : 0;
      ff = rule.required ? (ff | 2) : (ff & ~2);
      o.put('Ff', ff);
      const aa = md.newDictionary();
      if (rule.format) aa.put('F', md.addObject({ S: 'JavaScript', JS: formatJS(rule) }));
      if (rule.min != null || rule.max != null || rule.pattern) aa.put('V', md.addObject({ S: 'JavaScript', JS: validateJS(rule, name) }));
      if (rule.calc) aa.put('C', md.addObject({ S: 'JavaScript', JS: calcJS(rule) }));
      o.put('AA', aa);
      // calculation order, so other readers work the fields out in the right sequence
      if (rule.calc) {
        const af = md.getTrailer().get('Root').get('AcroForm');
        if (af && !af.isNull()) {
          let co = af.get('CO');
          if (!co || co.isNull()) { co = md.newArray(); af.put('CO', co); }
          let has = false;
          for (let i = 0; i < co.length; i++) { try { if (co.get(i).asIndirect() === o.asIndirect()) has = true; } catch (e) { } }
          if (!has) co.push(o);
        }
      }
    });
    return true;
  };
  const q = s => JSON.stringify(String(s == null ? '' : s));
  function formatJS(r) {
    if (r.format === 'currency') return `AFNumber_Format(2,0,0,0,"${(r.currency || '$')} ",true);`;
    if (r.format === 'percent') return 'AFPercent_Format(2,0);';
    if (r.format === 'number') return `AFNumber_Format(${r.decimals == null ? 2 : r.decimals},0,0,0,"",false);`;
    if (r.format === 'integer') return 'AFNumber_Format(0,0,0,0,"",false);';
    if (r.format === 'date') return `AFDate_FormatEx(${q(r.dateFormat || 'mm/dd/yyyy')});`;
    return '';
  }
  function validateJS(r, name) {
    const parts = [];
    if (r.min != null) parts.push(`if (v < ${+r.min}) { app.alert(${q(tr('{n} must be at least {v}').replace('{n}', name).replace('{v}', r.min))}); event.rc = false; }`);
    if (r.max != null) parts.push(`if (v > ${+r.max}) { app.alert(${q(tr('{n} must be no more than {v}').replace('{n}', name).replace('{v}', r.max))}); event.rc = false; }`);
    if (r.pattern) parts.push(`if (!/${String(r.pattern).replace(/\//g, '\\/')}/.test(event.value)) { app.alert(${q(tr('{n} is not in the right form').replace('{n}', name))}); event.rc = false; }`);
    return `var v = parseFloat(event.value) || 0;\n${parts.join('\n')}`;
  }
  function calcJS(r) {
    const names = (r.fields || []).map(n => q(n)).join(', ');
    if (r.calc === 'formula') return `event.value = ${jsFormula(r.formula || '0')};`;
    const op = { sum: 'SUM', product: 'PRD', average: 'AVG', min: 'MIN', max: 'MAX' }[r.calc];
    return `AFSimple_Calculate("${op}", new Array(${names}));`;
  }
  /** The formula, rewritten as the script other readers run. Field names become getField lookups. */
  function jsFormula(f) {
    return String(f).replace(/[A-Za-z_][A-Za-z0-9_.\- ]*(\s*\()?/g, (m, paren) => {
      if (paren) { const fn = m.replace(/\s*\($/, '').trim().toUpperCase(); return ({ SUM: 'Math.max', AVG: 'AFAvg', MIN: 'Math.min', MAX: 'Math.max', ROUND: 'util.round', ABS: 'Math.abs' }[fn] || fn) + '('; }
      return `(parseFloat(this.getField(${q(m.trim())}).value) || 0)`;
    });
  }

  // ---------------------------------------------------------------- working them out
  /** Work out every calculated field. Returns {changed:[{name, value}], errors:[]}. */
  C.recalc = function (doc) {
    const fs = widgets(doc);
    const vals = {};
    for (const f of fs) if (f.name) { try { vals[f.name] = f.w.getValue(); } catch (e) { vals[f.name] = ''; } }
    const calcs = fs.map(f => ({ f, r: C.ruleOf(f.w) })).filter(x => x.r && x.r.calc);
    if (!calcs.length) return { changed: [], errors: [] };
    const changed = [], errors = [];
    // simple fixed-point: a calculated field may feed another one
    for (let pass = 0; pass < Math.min(8, calcs.length + 1); pass++) {
      let any = false;
      for (const { f, r } of calcs) {
        let out;
        try {
          if (r.calc === 'formula') out = C.evaluate(r.formula, vals);
          else {
            const nums = (r.fields || []).map(n => num(vals[n]));
            out = r.calc === 'sum' ? nums.reduce((s, v) => s + v, 0)
              : r.calc === 'product' ? nums.reduce((s, v) => s * v, 1)
                : r.calc === 'average' ? (nums.length ? nums.reduce((s, v) => s + v, 0) / nums.length : 0)
                  : r.calc === 'min' ? (nums.length ? Math.min(...nums) : 0) : (nums.length ? Math.max(...nums) : 0);
          }
        } catch (e) { if (pass === 0) errors.push({ name: f.name, text: e.message }); continue; }
        const text = C.show(out, r);
        if (String(vals[f.name]) !== text) { vals[f.name] = text; any = true; }
      }
      if (!any) break;
    }
    const todo = calcs.filter(({ f }) => { try { return f.w.getValue() !== String(vals[f.name]); } catch (e) { return false; } });
    if (todo.length) {
      doc.pushUndo(tr('Work out the form'), true);
      for (const { f } of todo) {
        const text = String(vals[f.name]);
        try { f.w.setTextValue(text); f.w.update(); changed.push({ name: f.name, value: text }); } catch (e) { }
      }
      doc.dirty = true;
      doc.contentChanged([...new Set(todo.map(c => c.f.page))]);
    }
    return { changed, errors };
  };
  /** A number, written the way the field asks for. */
  C.show = function (v, r) {
    const d = r && r.decimals != null ? +r.decimals : 2;
    if (!isFinite(v)) return '';
    if (!r || !r.format || r.format === 'number') return v.toFixed(d);
    if (r.format === 'integer') return String(Math.round(v));
    if (r.format === 'currency') return (r.currency || '$') + ' ' + v.toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    if (r.format === 'percent') return (v * 100).toFixed(d) + '%';
    return v.toFixed(d);
  };

  /** Check the whole form. Returns [{name, page, text}]. */
  C.check = function (doc) {
    const out = [];
    for (const f of widgets(doc)) {
      const r = C.ruleOf(f.w);
      let v = '';
      try { v = f.w.getValue() || ''; } catch (e) { }
      if (!r) continue;
      if (r.required && !String(v).trim() && f.type !== 'checkbox') { out.push({ name: f.name, page: f.page, text: tr('is required but empty') }); continue; }
      if (!String(v).trim()) continue;
      if (['number', 'currency', 'percent', 'integer'].includes(r.format) && !/^[\s$£€]*-?[\d,]*\.?\d+\s*%?$/.test(String(v)))
        out.push({ name: f.name, page: f.page, text: tr('should be a number but says "{v}"').replace('{v}', v) });
      const n = num(v);
      if (r.min != null && n < +r.min) out.push({ name: f.name, page: f.page, text: tr('is {v}, below the smallest allowed ({m})').replace('{v}', v).replace('{m}', r.min) });
      if (r.max != null && n > +r.max) out.push({ name: f.name, page: f.page, text: tr('is {v}, above the largest allowed ({m})').replace('{v}', v).replace('{m}', r.max) });
      if (r.pattern) { let re = null; try { re = new RegExp(r.pattern); } catch (e) { } if (re && !re.test(String(v))) out.push({ name: f.name, page: f.page, text: tr('is not in the form {p}').replace('{p}', r.pattern) }); }
    }
    return out;
  };

  // ---------------------------------------------------------------- the commands
  C.open = async function (app) {
    const doc = app.doc();
    if (!doc) return;
    const fs = widgets(doc).filter(f => f.name);
    if (!fs.length) return D().alert(tr('This document has no form fields. Add some with the Form tools first.'), tr('Form rules'));
    let pick = fs[0].name;
    for (; ;) {
      const rules = C.rules(doc);
      const r = rules[pick] || {};
      const other = fs.filter(f => f.name !== pick).map(f => f.name);
      const o = await D().form(tr('Calculations and checks'), [
        { key: 'field', label: tr('Field'), type: 'select', options: fs.map(f => [f.name, f.name + '  (' + tr('page {n}').replace('{n}', f.page + 1) + ', ' + f.type + ')']), value: pick },
        { type: 'html', html: `<p class="hint">${tr('Pick a field, set its rule, then Apply. Guava works the rule out as the form is filled in, and writes it so Acrobat and Foxit do too.')}</p>` },
        { key: 'format', label: tr('Show the value as'), type: 'select', options: C.FORMATS.map(([v, l]) => [v, l()]), value: r.format || '' },
        { key: 'decimals', label: tr('Decimal places'), type: 'number', min: 0, max: 6, value: r.decimals == null ? 2 : r.decimals },
        { key: 'required', label: tr('Must be filled in'), type: 'checkbox', value: !!r.required },
        { key: 'min', label: tr('Smallest allowed (empty = no limit)'), value: r.min == null ? '' : r.min },
        { key: 'max', label: tr('Largest allowed (empty = no limit)'), value: r.max == null ? '' : r.max },
        { key: 'pattern', label: tr('Must match this pattern (optional)'), value: r.pattern || '', hint: tr('For example ^[0-9]{5}$ for a five-digit code') },
        { key: 'calc', label: tr('Work this field out'), type: 'select', options: C.KINDS.map(([v, l]) => [v, l()]), value: r.calc || '' },
        { key: 'fields', label: tr('Using these fields (one per line)'), type: 'textarea', value: (r.fields || []).join('\n'), hint: other.length ? tr('Available') + ': ' + other.slice(0, 12).join(', ') : '' },
        { key: 'formula', label: tr('Formula'), value: r.formula || '', hint: tr('For example  Qty * Price * (1 + TaxRate)  or  ROUND(SUM(A, B), 2)') },
      ], { ok: tr('Apply'), wide: true });
      if (!o) return;
      if (o.field !== pick) { pick = o.field; continue; }           // just switching fields
      const rule = {
        format: o.format || '', decimals: +o.decimals, required: !!o.required,
        min: String(o.min).trim() === '' ? null : +o.min,
        max: String(o.max).trim() === '' ? null : +o.max,
        pattern: String(o.pattern || '').trim(),
        calc: o.calc || '',
        fields: String(o.fields || '').split('\n').map(s => s.trim()).filter(Boolean),
        formula: String(o.formula || '').trim(),
      };
      if (rule.calc === 'formula') {
        const vals = {}; fs.forEach(f => vals[f.name] = 0);
        try { C.evaluate(rule.formula, vals); } catch (e) { await D().alert(tr('That formula cannot be read: {e}').replace('{e}', e.message), tr('Formula')); continue; }
      }
      if (rule.calc && rule.calc !== 'formula' && !rule.fields.length) { await D().alert(tr('List the fields to work it out from, one per line.')); continue; }
      const bad = rule.fields.filter(n => !fs.some(f => f.name === n));
      if (bad.length) { await D().alert(tr('No field is called: {n}').replace('{n}', bad.join(', ')), tr('Form rules')); continue; }
      C.setRule(doc, pick, rule);
      const rc = C.recalc(doc);
      app.allViews().forEach(v => v.rerender && v.rerender());
      D().toast(rc.changed.length ? tr('Saved; {n} fields worked out').replace('{n}', rc.changed.length) : tr('Rule saved'));
    }
  };

  C.checkCommand = async function (app) {
    const doc = app.doc();
    if (!doc) return;
    const rc = C.recalc(doc);
    const bad = C.check(doc);
    const rows = bad.map(b => `<tr><td>${GP.esc(b.name)}</td><td>${tr('page {n}').replace('{n}', b.page + 1)}</td><td>${GP.esc(b.text)}</td></tr>`).join('');
    const html = `${rc.changed.length ? `<p class="hint">${tr('{n} calculated fields brought up to date.').replace('{n}', rc.changed.length)}</p>` : ''}
      ${bad.length
        ? `<p class="msg"><b>${tr('{n} fields need attention.').replace('{n}', bad.length)}</b></p>
           <table class="tbl"><thead><tr><th>${tr('Field')}</th><th>${tr('Where')}</th><th>${tr('What')}</th></tr></thead><tbody>${rows}</tbody></table>`
        : `<p class="msg">${tr('Every field with a rule is filled in and within its limits.')}</p>`}
      ${rc.errors.length ? `<p class="hint">${tr('Formulas that could not be worked out')}: ${GP.esc(rc.errors.map(e => e.name + ' - ' + e.text).join('; '))}</p>` : ''}`;
    await D().html(tr('Check the form'), html, { wide: true });
  };

  GP.formCalc = C;
})();
