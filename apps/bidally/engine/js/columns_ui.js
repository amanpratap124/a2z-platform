/* Guava PDF - the columns of your own, as a person sets them up and uses them.
 *
 * Two windows. One to say what the columns are, which a firm does once and then leaves alone. One
 * to work: the costed takeoff, where the rates are typed and the numbers come out. The side panel
 * is too narrow for a table of eight columns, so it shows the quantity and the last column - the
 * one that is usually the money - and the full table opens beside it.
 */
(function () {
  'use strict';
  const GP = window.GP, tr = GP.tr;
  const U = GP.columnsUI = {};
  const C = () => GP.columns;
  const esc = s => GP.esc(String(s == null ? '' : s));

  // ---------------------------------------------------------------- setting the columns up
  U.manage = async function (app) {
    let set = JSON.parse(JSON.stringify(C().set()));
    const body = document.createElement('div');
    body.className = 'col-man';

    const draw = () => {
      const cols = C().of(set);
      const names = C().names(cols);
      body.innerHTML = `
        <div class="form">
          <label>${tr('This set is called')}</label><input data-set="name" value="${esc(set.name)}">
        </div>
        <p class="hint">${esc(tr('A formula refers to a column by its name. These are the names it can use:'))} <code>${esc(names.join('</code>, <code>')).replace(/&lt;\/code&gt;, &lt;code&gt;/g, '</code>, <code>')}</code></p>
        <table class="dir-tab col-tab">
          <tr><th>${tr('Column')}</th><th>${tr('Where it comes from')}</th><th>${tr('Figure or formula')}</th><th>${tr('Decimals')}</th><th>${tr('Total')}</th><th></th></tr>
          <tr class="col-fixed"><td><b>Qty</b></td><td>${tr('what was measured')}</td><td class="hint">${tr('off the drawing')}</td><td>2</td><td>${tr('yes')}</td><td></td></tr>
          ${(set.columns || []).map((c, i) => `<tr data-i="${i}">
            <td><input data-f="name" value="${esc(c.name)}"></td>
            <td><select data-f="kind">${C().KINDS().filter(k => k[0] !== 'measured').map(k => `<option value="${k[0]}" ${c.kind === k[0] ? 'selected' : ''}>${esc(k[1])}</option>`).join('')}</select></td>
            <td>${c.kind === 'formula'
          ? `<input data-f="formula" class="col-formula" value="${esc(c.formula || '')}" placeholder="Qty * Rate">`
          : (c.kind === 'rate'
            ? `<span class="hint">${esc(tr('typed per group, in the costed takeoff'))}</span>`
            : `<input data-f="value" type="number" step="any" value="${esc(c.value == null ? '' : c.value)}">`)}
              <div class="col-err" data-err="${i}"></div></td>
            <td><input data-f="decimals" type="number" min="0" max="6" step="1" value="${c.decimals == null ? 2 : c.decimals}" style="width:4em"></td>
            <td><input data-f="total" type="checkbox" ${c.total === 'sum' ? 'checked' : ''}></td>
            <td class="c"><button data-a="up" title="${tr('Move up')}">↑</button><button data-a="down" title="${tr('Move down')}">↓</button><button data-a="del" title="${tr('Remove')}">×</button></td>
          </tr>`).join('')}
        </table>
        <div class="dir-add">
          <button data-a="add_number">${tr('Add a figure')}</button>
          <button data-a="add_rate">${tr('Add a rate per group')}</button>
          <button data-a="add_formula">${tr('Add a formula')}</button>
        </div>
        <p class="hint">${esc(tr('A formula may use + - * / ^ and brackets, and the functions ROUND, SUM, MIN, MAX, ABS, AVG, COUNT and IF. For example'))} <code>ROUND(Qty * Rate, 2)</code> ${esc(tr('or'))} <code>IF(Qty &gt; 100, Qty * Rate * 0.9, Qty * Rate)</code></p>`;
      check();
    };

    /** Say what is wrong, as it is typed, next to the thing that is wrong. */
    const check = () => {
      const cols = C().of(set);
      let bad = false;
      (set.columns || []).forEach((c, i) => {
        const box = body.querySelector(`[data-err="${i}"]`);
        if (!box) return;
        let msg = C().nameProblem(c.name, set.columns, c);
        if (!msg && c.kind === 'formula') msg = C().checkFormula(c.formula, cols, cols.find(x => x.id === c.id));
        box.textContent = msg;
        box.hidden = !msg;
        if (msg) bad = true;
      });
      return !bad;
    };

    const read = () => {
      const nameEl = body.querySelector('[data-set="name"]');
      if (nameEl) set.name = nameEl.value.trim() || tr('My columns');
      body.querySelectorAll('tr[data-i]').forEach(tr2 => {
        const c = set.columns[+tr2.dataset.i];
        if (!c) return;
        tr2.querySelectorAll('[data-f]').forEach(el => {
          const f = el.dataset.f;
          if (f === 'total') c.total = el.checked ? 'sum' : 'none';
          else if (f === 'decimals') c.decimals = GP.clamp(parseInt(el.value, 10) || 0, 0, 6);
          else if (f === 'value') c.value = el.value === '' ? 0 : parseFloat(el.value);
          else c[f] = el.value;
        });
      });
    };

    body.addEventListener('input', () => { read(); check(); });
    body.addEventListener('change', e => { if (e.target.dataset.f === 'kind') { read(); draw(); } });
    body.addEventListener('click', e => {
      const b = e.target.closest('button[data-a]');
      if (!b) return;
      read();
      const row = b.closest('tr[data-i]');
      const i = row ? +row.dataset.i : -1;
      const a = b.dataset.a;
      if (a === 'up' && i > 0) set.columns.splice(i - 1, 0, set.columns.splice(i, 1)[0]);
      if (a === 'down' && i >= 0 && i < set.columns.length - 1) set.columns.splice(i + 1, 0, set.columns.splice(i, 1)[0]);
      if (a === 'del' && i >= 0) set.columns.splice(i, 1);
      if (a === 'add_number') set.columns.push({ id: C().newId(), name: tr('Figure'), kind: 'number', value: 0, decimals: 2, total: 'none' });
      if (a === 'add_rate') set.columns.push({ id: C().newId(), name: tr('Rate'), kind: 'rate', value: 0, decimals: 2, total: 'none' });
      if (a === 'add_formula') set.columns.push({ id: C().newId(), name: tr('Worked out'), kind: 'formula', formula: 'Qty', decimals: 2, total: 'sum' });
      draw();
    });

    draw();
    const ok = await GP.dialogs.modal(tr('Columns of your own'), body, [
      { label: tr('Keep'), value: 'ok', primary: true }, { label: tr('Cancel'), value: null },
    ]);
    if (ok !== 'ok') return null;
    read();
    if (!check()) {
      await GP.dialogs.alert(tr('Something in there cannot be read. The columns were not kept - the window said which ones.'), tr('Columns of your own'));
      return U.manage(app);
    }
    C().saveSet(set);
    C().useSet(set.id);
    app.refreshSide && app.refreshSide();
    return set;
  };

  // ---------------------------------------------------------------- the costed takeoff
  U.open = async function (app) {
    const doc = app.doc();
    if (!doc) return GP.dialogs.alert(tr('Open a drawing first.'), tr('Costed takeoff'));
    const v = app.view();
    let scope = GP.settings.get('takeoff_scope', 'page');
    const body = document.createElement('div');
    body.className = 'col-cost';

    const draw = () => {
      const page = scope === 'page' ? (v ? v.currentPage() : 0) : null;
      const t = C().table(doc, page);
      const rateCols = t.cols.filter(c => c.kind === 'rate');
      const errs = Object.values(t.errors || {});
      body.innerHTML = `
        <div class="tk-scope">
          <button data-scope="page" class="${scope === 'page' ? 'on' : ''}">${tr('This page')}</button>
          <button data-scope="doc" class="${scope === 'doc' ? 'on' : ''}">${tr('Whole drawing')}</button>
          <button data-a="columns" class="col-edit">${tr('Columns...')}</button>
        </div>
        ${!t.rows.length ? `<p class="hint">${esc(tr('Nothing measured or counted yet on this page.'))}</p>` : `
        <div class="mk-table"><table class="dir-tab col-tab">
          <tr><th>${tr('Group')}</th><th>${tr('Unit')}</th>${t.cols.map(c => `<th class="n">${esc(c.name)}</th>`).join('')}</tr>
          ${t.rows.map((r, i) => `<tr data-r="${i}">
            <td>${esc(r.group)}</td><td class="hint">${esc(r.unit)}</td>
            ${t.cols.map(c => {
          const val = r.values[c.id];
          if (c.kind === 'rate') return `<td class="n"><input class="col-rate" data-g="${esc(r.group)}" data-c="${c.id}" type="number" step="any" value="${val == null ? '' : val}"></td>`;
          const bad = t.errors[c.id];
          return `<td class="n${val == null ? ' col-bad' : ''}"${bad ? ` title="${esc(bad)}"` : ''}>${esc(C().show(val, c.decimals))}</td>`;
        }).join('')}
          </tr>`).join('')}
          <tr class="col-total"><td><b>${tr('Total')}</b></td><td></td>
            ${t.cols.map(c => `<td class="n">${c.total === 'sum' ? `<b>${esc(C().show(t.totals[c.id], c.decimals))}</b>` : ''}</td>`).join('')}
          </tr>
        </table></div>
        ${errs.length ? `<p class="col-err">${esc(tr('Some figures could not be worked out:'))} ${esc([...new Set(errs)].join(' · '))}</p>` : ''}
        ${rateCols.length ? `<p class="hint">${esc(tr('Type a rate against each group. Rates are kept with the drawing, so they go with the file to whoever prices it.'))}</p>` : ''}
        <div class="tk-foot">
          <button data-a="copy">${tr('Copy the table')}</button>
          <button data-a="csv">${tr('Save as a spreadsheet')}</button>
          <button data-a="data">${tr('Send out as data')}</button>
        </div>`}`;
    };

    body.addEventListener('click', async e => {
      const sb = e.target.closest('[data-scope]');
      if (sb) { scope = sb.dataset.scope; GP.settings.set('takeoff_scope', scope); return draw(); }
      const b = e.target.closest('button[data-a]');
      if (!b) return;
      if (b.dataset.a === 'columns') { await U.manage(app); return draw(); }
      const page = scope === 'page' ? (v ? v.currentPage() : 0) : null;
      const r = C().rows(doc, page);
      const base = (GP.exchange.project(doc).number ? GP.exchange.project(doc).number + ' - ' : '') + GP.basename(doc.name || 'takeoff');
      if (b.dataset.a === 'copy') {
        const text = r.all.map(x => x.join('\t')).join('\n');
        try { await navigator.clipboard.writeText(text); GP.dialogs.toast(tr('Copied, ready to paste into a spreadsheet.'), 4000); }
        catch (err) { GP.dialogs.toast(tr('This browser would not let Guava PDF copy. Save it as a spreadsheet instead.'), 6000); }
      }
      if (b.dataset.a === 'csv') GP.download(GP.reports.csv(r.all), base + ' - ' + tr('costed takeoff') + '.csv', 'text/csv');
      if (b.dataset.a === 'data') { await GP.exchange.save(GP.exchange.takeoff(doc, page == null ? null : [page]), doc, base + '.takeoff' + GP.exchange.EXT); GP.dialogs.toast(tr('Sent out, with your columns in it.'), 4000); }
    });
    // a rate typed is kept at once: it belongs to the job, not to this window
    body.addEventListener('change', e => {
      const el = e.target.closest('.col-rate');
      if (!el) return;
      C().setRate(doc, el.dataset.g, el.dataset.c, el.value === '' ? null : el.value);
      draw();
      app.refreshSide && app.refreshSide();
    });

    draw();
    await GP.dialogs.modal(tr('Costed takeoff'), body, [{ label: tr('Close'), value: null, primary: true }]);
  };
})();
