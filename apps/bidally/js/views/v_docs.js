/* Documents: every file of a bid in folders, with versions, the sheet register, full-text search,
 * what the background AI found in each file, and Revisions (new issues of the drawings compared
 * sheet by sheet, takeoff carried across, estimate revised). */
(function () {
  'use strict';
  const BD = window.BD, UI = BD.ui, esc = BD.esc, ic = (n, s) => UI.icon(n, s);
  const V = BD.views = BD.views || {};
  const TL = t => BD.ai.TYPE_LABEL[t] || 'Document';

  /** Add files to a bid: each becomes a document (or a new version of one with the same name) and is read in the background. */
  V.addFiles = async function (bid, files, folder, opts = {}) {
    const busy = UI.busy('Adding ' + files.length + ' file' + (files.length === 1 ? '' : 's') + '...');
    const added = [];
    try {
      for (const f of files) {
        const bytes = f instanceof Blob ? await BD.readFile(f) : f.bytes;          // (a File has a bytes() method of its own)
        const name = f.name;
        const blobId = await BD.db.putBlob(bytes);
        let doc = opts.docId ? BD.db.get('docs', opts.docId) : BD.db.by('docs', 'bidId', bid.id).find(d => d.name.toLowerCase() === name.toLowerCase());
        const ver = { v: 1, blobId, name, size: bytes.length, uploadedAt: BD.nowIso(), by: BD.user(), note: opts.note || '' };
        if (doc) {
          ver.v = Math.max(...doc.versions.map(v => v.v)) + 1;
          doc.versions.push(ver); doc.current = ver.v;
          await BD.db.put('docs', doc);
          BD.log(bid.id, 'doc', `New version v${ver.v} of ${doc.name}`);
        } else {
          doc = await BD.db.put('docs', { bidId: bid.id, name, folder: folder || 'Other', autoFolder: !folder, versions: [ver], current: 1, tags: [] });
          BD.log(bid.id, 'doc', `Added ${name}`);
        }
        added.push(doc);
        await BD.ai.queue('ingest', { docId: doc.id, v: ver.v, bidId: bid.id }, 'Read ' + name);
      }
    } finally { busy.done(); }
    UI.toast(`${added.length} file${added.length === 1 ? '' : 's'} added. Reading ${added.length === 1 ? 'it' : 'them'} in the background...`, 'good');
    return added;
  };
  V.latest = d => d.versions.find(v => v.v === d.current) || d.versions[d.versions.length - 1];

  // ---------------------------------------------------------------- the Documents step
  V.tab_docs = function (el, bid, sub) {
    if (sub[0]) return V.docDetail(el, bid, sub);
    let folder = BD.settings.get('docs_folder', 'All');
    el.innerHTML = `<div class="page split"><aside class="folders"></aside><div class="docs-main">
      <div class="drop"><div>${ic('upload', 28)}<b>Drop drawings, specs, addenda, invitations, contracts or quotes here</b><small>Bidally reads each file, names the sheets, files it in the right folder and finds dates, spec sections and risks. New issues of drawings are compared sheet by sheet.</small></div><button class="btn primary" data-act="up">${ic('upload', 16)} Add files</button></div>
      <div class="docs-tools"><input class="filter-in" placeholder="Filter files..."><span class="sp"></span><span class="muted small reading"></span></div>
      <div class="docs-list"></div></div></div>`;
    const drop = el.querySelector('.drop');
    UI.dropZone(drop, fl => V.addFiles(bid, fl, folder === 'All' || folder === 'Sheets' ? null : folder));
    UI.dropZone(el.querySelector('.docs-main'), fl => V.addFiles(bid, fl, folder === 'All' || folder === 'Sheets' ? null : folder));
    UI.acts(el, { up: async () => { const fl = await BD.pickFiles('', true); if (fl.length) V.addFiles(bid, fl, folder === 'All' || folder === 'Sheets' ? null : folder); } });
    let q = '';
    el.querySelector('.filter-in').addEventListener('input', BD.debounce(e => { q = e.target.value.toLowerCase(); paint(); }, 120));
    const paint = () => {
      const docs = BD.db.by('docs', 'bidId', bid.id);
      const counts = BD.groupBy(docs, d => d.folder);
      const sheets = docs.reduce((n, d) => n + (V.latest(d).sheets || []).length, 0);
      el.querySelector('.folders').innerHTML = `<a class="${folder === 'All' ? 'on' : ''}" data-f="All">${ic('folder', 16)}<span>All files</span><small>${docs.length}</small></a>
        <a class="${folder === 'Sheets' ? 'on' : ''}" data-f="Sheets">${ic('layers', 16)}<span>Sheet register</span><small>${sheets}</small></a><hr>` +
        BD.ref.FOLDERS.map(f => `<a class="${folder === f ? 'on' : ''}" data-f="${esc(f)}">${ic('folder', 16)}<span>${esc(f)}</span><small>${(counts[f] || []).length || ''}</small></a>`).join('');
      el.querySelectorAll('.folders a').forEach(a => a.onclick = () => { folder = a.dataset.f; BD.settings.set('docs_folder', folder); paint(); });
      const reading = BD.db.all('jobs', j => j.kind === 'ingest' && j.bidId === bid.id && (j.status === 'queued' || j.status === 'running')).length;
      el.querySelector('.reading').innerHTML = reading ? `<span class="spin-s"></span> Reading ${reading} file${reading === 1 ? '' : 's'}...` : '';
      const list = el.querySelector('.docs-list');
      list.innerHTML = '';
      if (folder === 'Sheets') return list.appendChild(V.sheetRegister(bid, q));
      const rows = docs.filter(d => (folder === 'All' || d.folder === folder) && (!q || d.name.toLowerCase().includes(q))).sort((a, b) => BD.cmp(b.updatedAt, a.updatedAt));
      if (!rows.length) { list.innerHTML = docs.length ? '<p class="muted pad">No files here.</p>' : ''; return; }
      list.appendChild(UI.table([
        { key: 'name', label: 'Name', fmt: d => { const v = V.latest(d); return `<span class="fname">${ic(v.type === 'drawings' ? 'layers' : 'file', 16)}<b>${esc(d.name)}</b></span>${v.facts && v.facts.summary ? `<div class="muted small clamp">${esc(v.facts.summary)}</div>` : ''}`; } },
        { key: 'type', label: 'Type', fmt: d => { const v = V.latest(d); return v.analyzed ? UI.pill(TL(v.type), v.type === 'drawings' ? 'blue' : v.type === 'contract' ? 'amber' : v.type === 'addendum' ? 'violet' : 'grey') : '<span class="spin-s"></span> <small class="muted">reading</small>'; }, sort: d => V.latest(d).type || '' },
        { key: 'folder', label: 'Folder' },
        { key: 'ver', label: 'Version', fmt: d => `v${d.current}${d.versions.length > 1 ? ` <small class="muted">of ${d.versions.length}</small>` : ''}`, sort: d => d.current },
        { key: 'pages', label: 'Pages', num: true, fmt: d => V.latest(d).pages || '—', sort: d => V.latest(d).pages || 0 },
        { key: 'facts', label: 'Found', fmt: d => V.factChips(V.latest(d)) },
        { key: 'up', label: 'Updated', fmt: d => `<small>${esc(BD.fmt.ago(V.latest(d).uploadedAt))}<br><span class="muted">${esc(V.latest(d).by || '')}</span></small>`, sort: d => V.latest(d).uploadedAt },
        { key: 'x', label: '', fmt: d => `<button class="icon-btn" data-menu="${d.id}" title="More">${ic('more', 18)}</button>` },
      ], rows, { onRow: d => BD.go(`#/bid/${bid.id}/docs/${d.id}`) }));
      list.querySelectorAll('[data-menu]').forEach(b => b.onclick = e => { e.stopPropagation(); V.docMenu(b, bid, BD.db.get('docs', b.dataset.menu), paint); });
    };
    paint();
    const off = BD.on('data', s => { if (s === 'docs' || s === 'jobs') paintLater(); });
    const paintLater = BD.debounce(() => { if (document.body.contains(el)) paint(); }, 250);
    return () => off();
  };
  V.factChips = function (v) {
    const f = v.facts || {}, c = [];
    if ((v.sheets || []).length) c.push(`${v.sheets.length} sheets`);
    if (f.sections && f.sections.length) c.push(`${f.sections.length} spec sections`);
    if (f.dates && f.dates.bidDue) c.push('bid due date');
    if (f.risks && f.risks.length) c.push(`<span class="hot">${f.risks.filter(r => r.level === 'high').length} high risks</span>`);
    if (f.quote && f.quote.amount) c.push(BD.fmt.money(f.quote.amount, { cents: false }));
    if (f.coi && f.coi.expires) c.push('expires ' + BD.fmt.date(f.coi.expires));
    if (f.items && f.items.length) c.push(`${f.items.length} items`);
    if ((v.scales || []).some(Boolean)) c.push('scales read');
    return c.map(x => `<span class="chip">${x.startsWith('<') ? x : esc(x)}</span>`).join(' ');
  };
  V.docMenu = function (anchor, bid, d, after) {
    UI.menu(anchor, [
      { label: 'Open', icon: 'eye', fn: () => BD.go(`#/bid/${bid.id}/docs/${d.id}`) },
      V.latest(d).type === 'drawings' ? { label: 'Open in takeoff', icon: 'takeoff', fn: () => BD.go(`#/bid/${bid.id}/takeoff/${d.id}`) } : null,
      { label: 'Upload a new version...', icon: 'upload', fn: async () => { const fl = await BD.pickFiles('', false); if (fl[0]) await V.addFiles(bid, fl, d.folder, { docId: d.id }); } },
      { label: 'Download', icon: 'download', fn: async () => { const v = V.latest(d); BD.download(await BD.db.getBlob(v.blobId), v.name); } },
      { label: 'Move to folder...', icon: 'folder', fn: async () => { const r = await UI.form('Move to folder', [{ key: 'f', label: 'Folder', type: 'select', options: BD.ref.FOLDERS, value: d.folder }]); if (r) { d.folder = r.f; d.autoFolder = false; await BD.db.put('docs', d); after && after(); } } },
      { label: 'Rename...', icon: 'edit', fn: async () => { const r = await UI.form('Rename', [{ key: 'n', label: 'Name', value: d.name, required: true }]); if (r) { d.name = r.n; await BD.db.put('docs', d); after && after(); } } },
      { label: 'Read again', icon: 'ai', fn: () => BD.ai.queue('ingest', { docId: d.id, v: d.current, bidId: bid.id }, 'Read ' + d.name) },
      '-', { label: 'Delete', icon: 'trash', danger: true, fn: async () => { if (!await UI.confirm('Delete file', `Delete ${d.name} and all its versions?`, { ok: 'Delete', danger: true })) return; for (const v of d.versions) { await BD.db.delBlob(v.blobId); await BD.db.delBlob(v.takeoffBlob); } await BD.db.delWhere('measures', m => m.docId === d.id); await BD.db.del('docs', d.id); BD.log(bid.id, 'doc', 'Deleted ' + d.name); after && after(); } },
    ].filter(Boolean));
  };
  /** Every sheet of the bid, current and superseded. */
  V.sheetRegister = function (bid, q) {
    const rows = [];
    for (const d of BD.db.by('docs', 'bidId', bid.id)) for (const v of d.versions) for (const s of v.sheets || []) {
      if (q && !(s.number + ' ' + s.title).toLowerCase().includes(q)) continue;
      const n = BD.db.all('measures', m => m.docId === d.id && m.ver === v.v && m.page === s.page).length;
      rows.push({ d, v, s, n, num: s.number, cur: !s.superseded });
    }
    return UI.table([
      { key: 'num', label: 'Sheet', fmt: r => `<b>${esc(r.s.number)}</b>`, sort: r => r.s.number },
      { key: 'title', label: 'Title', fmt: r => esc(r.s.title), sort: r => r.s.title },
      { key: 'disc', label: 'Discipline', fmt: r => esc(r.s.discipline || ''), sort: r => r.s.discipline },
      { key: 'doc', label: 'Issued in', fmt: r => `${esc(r.d.name)} <small class="muted">v${r.v.v} · ${esc(BD.fmt.date(r.v.uploadedAt))}</small>`, sort: r => r.v.uploadedAt },
      { key: 'cur', label: 'Status', fmt: r => r.cur ? UI.pill('Current', 'green') : UI.pill('Superseded', 'muted'), sort: r => r.cur ? 0 : 1 },
      { key: 'n', label: 'Takeoff', num: true, fmt: r => r.n || '' },
    ], rows, { onRow: r => BD.go(`#/bid/${bid.id}/takeoff/${r.d.id}/${r.v.v}/${r.s.page}`), sortKey: 'num', empty: 'Sheets appear here once drawings have been read.' });
  };

  // ---------------------------------------------------------------- one document
  V.docDetail = async function (el, bid, sub) {
    const d = BD.db.get('docs', sub[0]);
    if (!d) { el.innerHTML = UI.empty('file', 'File not found', ''); return; }
    let ver = d.versions.find(v => v.v === +sub[1]) || V.latest(d);
    let page = +sub[2] || 0;
    el.innerHTML = `<div class="page doc-detail">
      <div class="dd-head"><a href="#/bid/${bid.id}/docs" class="back">${ic('back', 18)}</a><h2>${esc(d.name)}</h2>${UI.pill(TL(ver.type), 'blue')}<span class="sp"></span>
        ${ver.type === 'drawings' ? `<a class="btn primary" href="#/bid/${bid.id}/takeoff/${d.id}/${ver.v}/${page}">${ic('takeoff', 16)} Open in takeoff</a>` : ''}
        <button class="btn" data-act="newver">${ic('upload', 16)} New version</button><button class="btn" data-act="dl">${ic('download', 16)} Download</button><button class="icon-btn" data-act="more">${ic('more', 18)}</button></div>
      <div class="dd-body"><aside class="dd-vers"></aside><div class="dd-view"><div class="dd-pager"></div><div class="dd-page"><div class="spinner"></div></div></div><aside class="dd-facts"></aside></div></div>`;
    UI.acts(el, {
      newver: async () => { const fl = await BD.pickFiles('', false); if (fl[0]) { await V.addFiles(bid, fl, d.folder, { docId: d.id }); BD.go(`#/bid/${bid.id}/docs/${d.id}`); } },
      dl: async () => BD.download(await BD.db.getBlob(ver.blobId), ver.name),
      more: (b) => V.docMenu(b, bid, d, () => BD.go(`#/bid/${bid.id}/docs`)),
    });
    el.querySelector('.dd-vers').innerHTML = `<h4>Versions</h4>` + d.versions.slice().reverse().map(v => `<a href="#/bid/${bid.id}/docs/${d.id}/${v.v}" class="${v.v === ver.v ? 'on' : ''}"><b>v${v.v}${v.v === d.current ? ' · current' : ''}</b><small>${esc(BD.fmt.dateTime(v.uploadedAt))}<br>${esc(v.by || '')}${v.note ? ' · ' + esc(v.note) : ''}</small></a>`).join('')
      + `<h4>Search in this file</h4><input class="dd-find" placeholder="Words..."><div class="dd-hits"></div>`;
    // facts
    const f = ver.facts || {};
    const facts = [];
    if (!ver.analyzed) facts.push(`<p class="muted"><span class="spin-s"></span> Being read...</p>`);
    if (f.summary) facts.push(`<div class="fact"><h5>${ic('ai', 14)} Summary <small>${esc(f.aiBy || 'AI')}</small></h5><p>${esc(f.summary)}</p>${(f.keyFacts || []).length ? '<ul>' + f.keyFacts.map(x => `<li>${esc(x)}</li>`).join('') + '</ul>' : ''}${(f.scopeNotes || []).length ? '<h6>Scope notes</h6><ul>' + f.scopeNotes.map(x => `<li>${esc(x)}</li>`).join('') + '</ul>' : ''}</div>`);
    if (f.dates && Object.keys(f.dates).length) facts.push(`<div class="fact"><h5>Dates found</h5>${Object.entries(f.dates).map(([k, x]) => `<p><b>${esc({ bidDue: 'Bid due', jobWalk: 'Job walk', rfiDue: 'RFIs due', start: 'Start' }[k] || k)}:</b> ${esc(BD.fmt.dateTime(x.date))}<br><small class="muted">"${esc(x.excerpt)}"</small></p>`).join('')}<button class="btn sm" data-apply>Apply to bid</button></div>`);
    if ((ver.sheets || []).length) facts.push(`<div class="fact"><h5>Sheets (${ver.sheets.length})</h5><div class="sheet-list">${ver.sheets.map(s => `<a href="#/bid/${bid.id}/docs/${d.id}/${ver.v}/${s.page}" class="${s.page === page ? 'on' : ''}"><b>${esc(s.number)}</b> ${esc(s.title)}${s.superseded ? ' <small class="muted">superseded</small>' : ''}</a>`).join('')}</div></div>`);
    if (f.sections && f.sections.length) facts.push(`<div class="fact"><h5>Spec sections (${f.sections.length})</h5>${f.sections.map(s => `<a class="sec" href="#/bid/${bid.id}/docs/${d.id}/${ver.v}/${s.page}"><b>${esc(s.code)}</b> ${esc(s.title)}${BD.ai.tradeOfSection(s.code) ? `<small>${esc(BD.ai.tradeOfSection(s.code))}</small>` : ''}</a>`).join('')}</div>`);
    if (f.risks && f.risks.length) facts.push(`<div class="fact"><h5>${ic('warn', 14)} Contract review (${f.risks.length})</h5>${f.risks.map(r => `<div class="risk ${r.level}"><b>${esc(r.label)}</b> ${UI.pill(r.level, r.level === 'high' ? 'red' : r.level === 'medium' ? 'amber' : 'grey')}<p class="small">"${esc(r.excerpt)}" <a href="#/bid/${bid.id}/docs/${d.id}/${ver.v}/${r.page}">p.${r.page + 1}</a></p><p class="tip">${esc(r.tip)}</p></div>`).join('')}<p class="muted small">Rules-based reading to flag clauses for review; not legal advice.</p></div>`);
    if (f.quote) facts.push(`<div class="fact"><h5>Quote</h5><p><b>${BD.fmt.money(f.quote.amount)}</b>${f.quote.validity ? ` · valid ${esc(f.quote.validity)}` : ''}</p>${f.quote.exclusions.length ? '<h6>Exclusions</h6><ul>' + f.quote.exclusions.map(x => `<li>${esc(x)}</li>`).join('') + '</ul>' : ''}<button class="btn sm" data-toquote>Add to a bid package...</button></div>`);
    if (f.coi) facts.push(`<div class="fact"><h5>Insurance certificate</h5><p>${esc(f.coi.insured || '')}<br>Expires <b>${esc(BD.fmt.date(f.coi.expires))}</b><br>GL ${BD.fmt.k(f.coi.glEach)} / ${BD.fmt.k(f.coi.glAgg)} · Auto ${BD.fmt.k(f.coi.auto)}${f.coi.umbrella ? ' · Umbrella ' + BD.fmt.k(f.coi.umbrella) : ''}</p></div>`);
    if (f.items && f.items.length) facts.push(`<div class="fact"><h5>Addendum items</h5><ol class="small">${f.items.map(x => `<li>${esc(x.replace(/^\d+\.\s*/, ''))}</li>`).join('')}</ol></div>`);
    if (ver.analyzed && !facts.length) facts.push('<p class="muted small">Nothing special found in this file.</p>');
    el.querySelector('.dd-facts').innerHTML = facts.join('');
    const ap = el.querySelector('[data-apply]');
    if (ap) ap.onclick = async () => { bid.dates = bid.dates || {}; for (const [k, x] of Object.entries(f.dates)) bid.dates[k] = x.date; await BD.db.put('bids', bid); UI.toast('Dates applied', 'good'); BD.app.paintBidBar(); };
    const tq = el.querySelector('[data-toquote]');
    if (tq) tq.onclick = () => V.quoteFromDoc && V.quoteFromDoc(bid, d, ver);
    // page view
    const pv = el.querySelector('.dd-page'), pager = el.querySelector('.dd-pager');
    const n = ver.pages || 1;
    const show = async () => {
      const sh = (ver.sheets || []).find(s => s.page === page);
      pager.innerHTML = `<button class="icon-btn" data-p="-1" ${page <= 0 ? 'disabled' : ''}>${ic('back', 16)}</button><span>Page ${page + 1} of ${n}${sh ? ` · <b>${esc(sh.number)}</b> ${esc(sh.title)}` : ''}${ver.scales && ver.scales[page] ? ` · <small>${esc(ver.scales[page].label)}</small>` : ''}</span><button class="icon-btn" data-p="1" ${page >= n - 1 ? 'disabled' : ''}>${ic('chevron', 16)}</button>`;
      pager.querySelectorAll('[data-p]').forEach(b => b.onclick = () => { page = Math.max(0, Math.min(n - 1, page + +b.dataset.p)); show(); });
      const bytes = await BD.db.getBlob(ver.blobId);
      const isPdf = bytes && bytes[0] === 0x25;
      if (!isPdf) { pv.innerHTML = `<div class="empty">${ic('file', 34)}<p>No preview for this kind of file.</p></div>`; return; }
      try { const url = await BD.engine.thumb(bytes, page, Math.min(1600, Math.max(800, pv.clientWidth * devicePixelRatio))); pv.innerHTML = `<img src="${url}" alt="page ${page + 1}">`; }
      catch (e) { pv.innerHTML = `<p class="muted">Preview not available: ${esc(e.message)}</p>`; }
    };
    show();
    // find in file
    const fi = el.querySelector('.dd-find'), hits = el.querySelector('.dd-hits');
    fi.addEventListener('input', BD.debounce(async () => {
      const w = fi.value.trim().toLowerCase(); if (w.length < 2) { hits.innerHTML = ''; return; }
      const texts = await BD.db.getPages(d.id + '@' + ver.v, ver.pages || 0);
      const out = []; texts.forEach((t, i) => { const k = t.toLowerCase().indexOf(w); if (k >= 0) out.push({ i, s: t.slice(Math.max(0, k - 40), k + 80).replace(/\s+/g, ' ') }); });
      hits.innerHTML = out.length ? out.slice(0, 50).map(o => `<a data-pg="${o.i}"><b>p.${o.i + 1}</b> ${esc(o.s)}</a>`).join('') : '<p class="muted small">Not found.</p>';
      hits.querySelectorAll('a').forEach(a => a.onclick = () => { page = +a.dataset.pg; show(); });
    }, 200));
  };

  // ---------------------------------------------------------------- Revisions
  V.tab_revisions = function (el, bid, sub) {
    const revs = BD.db.by('revisions', 'bidId', bid.id).sort((a, b) => BD.cmp(b.at, a.at));
    if (sub[0]) return V.revDetail(el, bid, BD.db.get('revisions', sub[0]));
    const ests = BD.db.by('estimates', 'bidId', bid.id).sort((a, b) => b.version - a.version);
    el.innerHTML = `<div class="page"><div class="page-head"><div><h2>Revisions</h2><p class="muted">Upload a new issue of the drawings (an addendum, IFC or CD set) in Documents: every sheet it replaces is compared with the old one, changes are clouded, and the takeoff can be carried across. Estimate versions keep the price history.</p></div></div>
      <div class="cols"><div class="col-main"><section class="card"><div class="card-head"><h3>${ic('revision', 18)} Drawing issues</h3></div><div class="rev-list"></div></section></div>
      <div class="col-side"><section class="card"><div class="card-head"><h3>${ic('estimate', 18)} Estimate versions</h3></div><div class="ver-list"></div></section>
      <section class="card"><div class="card-head"><h3>${ic('proposal', 18)} Proposal versions</h3></div><div class="pv-list"></div></section></div></div></div>`;
    el.querySelector('.rev-list').innerHTML = revs.length ? revs.map(r => `<a class="rev-row" href="#/bid/${bid.id}/revisions/${r.id}"><span><b>${esc(r.name)}</b><small>${esc(BD.fmt.dateTime(r.at))}</small></span><span>${r.changes.length} sheets replaced · <b>${r.changedSheets}</b> changed · ${r.affected.length} conditions affected</span>${UI.pill(r.status === 'open' ? 'To review' : 'Reviewed', r.status === 'open' ? 'amber' : 'green')}</a>`).join('')
      : UI.empty('revision', 'No revised drawings yet', 'When a later issue of a sheet is uploaded, it shows up here with what changed.');
    el.querySelector('.ver-list').innerHTML = ests.length ? ests.map(e => { const t = BD.calc.estimate(e).total; return `<a class="mini-row" href="#/bid/${bid.id}/estimate/${e.id}"><span class="vnum">v${e.version}</span><span><b>${esc(e.name || 'Estimate')}</b><small>${esc(BD.fmt.dateTime(e.createdAt))} · ${esc(e.status || 'working')}</small></span><b>${BD.fmt.money(t, { cents: false })}</b></a>`; }).join('') + (ests.length > 1 ? `<button class="btn sm" data-act="cmp">${ic('compare', 14)} Compare versions</button>` : '') : '<p class="muted small">No estimate yet.</p>';
    const props = BD.db.by('proposals', 'bidId', bid.id).sort((a, b) => b.version - a.version);
    el.querySelector('.pv-list').innerHTML = props.length ? props.map(p => `<a class="mini-row" href="#/bid/${bid.id}/proposal/${p.id}"><span class="vnum">v${p.version}</span><span><b>${esc(p.title || 'Proposal')}</b><small>${esc(BD.fmt.dateTime(p.updatedAt))} · ${esc(p.status)}</small></span><b>${BD.fmt.money(p.snapshot && p.snapshot.total || 0, { cents: false })}</b></a>`).join('') : '<p class="muted small">No proposal yet.</p>';
    UI.acts(el, { cmp: () => V.compareEstimates && V.compareEstimates(bid) });
  };
  V.revDetail = async function (el, bid, rev) {
    if (!rev) { el.innerHTML = UI.empty('revision', 'Revision not found', ''); return; }
    const newDoc = BD.db.get('docs', rev.docId), newVer = newDoc && newDoc.versions.find(v => v.v === rev.v);
    const conds = rev.affected.map(id => BD.db.get('conditions', id)).filter(Boolean);
    el.innerHTML = `<div class="page"><div class="dd-head"><a href="#/bid/${bid.id}/revisions" class="back">${ic('back', 18)}</a><h2>${esc(rev.name)}</h2>${UI.pill(rev.status === 'open' ? 'To review' : 'Reviewed', rev.status === 'open' ? 'amber' : 'green')}<span class="sp"></span>
      <button class="btn" data-act="rename">${ic('edit', 16)} Rename</button><button class="btn" data-act="carry" ${rev.carried ? 'disabled' : ''}>${ic('takeoff', 16)} ${rev.carried ? 'Takeoff carried across' : 'Carry takeoff to new sheets'}</button><button class="btn" data-act="est">${ic('estimate', 16)} New estimate version</button><button class="btn primary" data-act="done">${ic('check', 16)} Mark reviewed</button></div>
      <p class="muted">${rev.changes.length} sheets replaced by ${esc(newDoc ? newDoc.name : '?')} · ${rev.changedSheets} with changes · ${rev.sameSheets} unchanged. ${conds.length ? 'Takeoff conditions measured on these sheets: ' + conds.map(c => `<b>${esc(c.name)}</b>`).join(', ') + '.' : ''}</p>
      <div class="rev-sheets"></div></div>`;
    const box = el.querySelector('.rev-sheets');
    for (const c of rev.changes.slice().sort((a, b) => b.changed - a.changed)) {
      const od = BD.db.get('docs', c.oldDocId), ov = od && od.versions.find(v => v.v === c.oldV);
      const card = UI.h(`<div class="rev-card ${c.changed ? 'changed' : ''}"><div class="rc-head"><b>${esc(c.number)}</b> ${esc(c.title || '')}<span class="sp"></span>${c.changed ? UI.pill(c.changed + ' change' + (c.changed === 1 ? '' : 's'), 'red') : UI.pill('No change', 'green')}<a class="btn sm" href="#/bid/${bid.id}/takeoff/${rev.docId}/${rev.v}/${c.newPage}">Open in takeoff</a></div>
        <div class="rc-imgs"><figure><figcaption>Before · ${esc(od ? od.name : '')} v${c.oldV}</figcaption><div class="ph"></div></figure><figure><figcaption>After · ${esc(newDoc ? newDoc.name : '')} v${rev.v}</figcaption><div class="ph new"></div></figure></div></div>`);
      box.appendChild(card);
      (async () => {
        try {
          const W = 560;
          const ob = ov && await BD.db.getBlob(ov.blobId), nb = newVer && await BD.db.getBlob(newVer.blobId);
          if (ob) card.querySelector('.ph').innerHTML = `<img src="${await BD.engine.thumb(ob, c.oldPage, W)}">`;
          if (nb) {
            const url = await BD.engine.thumb(nb, c.newPage, W);
            const sz = newVer.sizes && newVer.sizes[c.newPage] || { w: 1, h: 1 };
            const ph = card.querySelector('.ph.new');
            ph.innerHTML = `<img src="${url}"><svg viewBox="0 0 ${sz.w} ${sz.h}" preserveAspectRatio="none">${(c.rects || []).map(r => `<rect x="${r[0]}" y="${r[1]}" width="${r[2] - r[0]}" height="${r[3] - r[1]}"/>`).join('')}</svg>`;
          }
        } catch (e) { console.warn(e); }
      })();
    }
    UI.acts(el, {
      rename: async () => { const r = await UI.form('Rename revision', [{ key: 'n', label: 'Name', value: rev.name, required: true, help: 'e.g. Addendum 1, IFC set, Bulletin 3' }]); if (r) { rev.name = r.n; await BD.db.put('revisions', rev); V.revDetail(el, bid, rev); } },
      carry: async () => {
        const groups = BD.groupBy(rev.changes, c => c.oldDocId + '@' + c.oldV);
        let copied = 0, flagged = 0;
        const busy = UI.busy('Carrying takeoff across...');
        try {
          for (const [k, list] of Object.entries(groups)) {
            const [oid, ov] = k.split('@'); const od = BD.db.get('docs', oid), over = od && od.versions.find(v => v.v === +ov);
            if (!over) continue;
            const r = await BD.engine.carryTakeoff(od, over, newDoc, newVer, list.map(c => ({ oldPage: c.oldPage, newPage: c.newPage, rects: c.rects })));
            copied += r.copied; flagged += r.flagged;
          }
        } finally { busy.done(); }
        rev.carried = true; await BD.db.put('revisions', rev);
        BD.log(bid.id, 'revision', `Takeoff carried to ${rev.name}: ${copied} measurements, ${flagged} to check`);
        UI.toast(copied ? `${copied} measurements carried across; ${flagged} sit on changed areas and are marked "Check".` : 'There was no takeoff on the replaced sheets.', copied ? 'good' : '');
        V.revDetail(el, bid, rev);
      },
      est: async () => { if (V.newEstimateVersion) { const e = await V.newEstimateVersion(bid, rev.name); if (e) BD.go(`#/bid/${bid.id}/estimate/${e.id}`); } },
      done: async () => { rev.status = 'reviewed'; rev.reviewedBy = BD.user(); rev.reviewedAt = BD.nowIso(); await BD.db.put('revisions', rev); BD.go(`#/bid/${bid.id}/revisions`); },
    });
  };
})();
