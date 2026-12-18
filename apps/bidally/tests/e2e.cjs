// Bidally - end-to-end tests. Drives the app in Chromium through its screens with a real bid
// package (tests/fixtures, made by make_fixtures.py): sign-in, bids, documents read by the engine,
// takeoff measured with real mouse clicks on the drawings in the Guava engine, the estimate, vendors and
// compliance, bid packages and leveling, the proposal, revisions, search, AI (service answers
// simulated), persistence and backup.
//
// Run:  python3 tests/make_fixtures.py && python3 -m http.server 8790   (in the app folder)
//       node tests/e2e.cjs            -> tests/output/TEST-REPORT.md, screenshots in tests/output/
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const tk = require('./testkey.cjs');
const BASE = process.env.BD_URL || 'http://localhost:8790/';
const FIX = path.join(__dirname, 'fixtures'), OUT = path.join(__dirname, 'output');
fs.mkdirSync(OUT, { recursive: true });
const results = [];
let p, ctx, browser, errs = [], shots = 0;
const ev = (fn, a) => p.evaluate(fn, a);
const sleep = ms => p.waitForTimeout(ms);
function assert(c, m) { if (!c) throw new Error(m); }
const near = (a, b, tol, m) => assert(Math.abs(a - b) <= tol, `${m}: got ${a}, expected ${b} ± ${tol}`);
async function waitFor(fn, arg, ms = 20000, what) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { try { if (await p.evaluate(fn, arg)) return true; } catch (e) { } await sleep(120); }
  throw new Error('timed out waiting for ' + (what || fn.toString().slice(0, 100)));
}
async function shot(name) { const f = `${String(++shots).padStart(2, '0')}-${name}.png`; await p.screenshot({ path: path.join(OUT, f) }); return f; }
async function test(area, name, fn) {
  if (process.env.BD_ONLY && !new RegExp(process.env.BD_ONLY).test(area + ' ' + name)) return;
  const t0 = Date.now(), e0 = errs.length;
  try {
    const d = await fn();
    const ne = errs.slice(e0); if (ne.length) throw new Error('page error: ' + ne.join(' | '));
    results.push({ area, name, ok: true, detail: d == null ? '' : String(d), ms: Date.now() - t0 });
  } catch (e) {
    results.push({ area, name, ok: false, detail: String(e.message || e).split('\n')[0].slice(0, 400), ms: Date.now() - t0 });
    if (process.env.BD_STACK) console.log('\n' + (e.stack || e));
    try { await p.screenshot({ path: path.join(OUT, 'FAIL-' + results.length + '.png') }); } catch (e2) { }
    await ev(() => { document.querySelectorAll('.modal-back,.menu,.drawer').forEach(m => m.remove()); }).catch(() => { });
  }
  process.stdout.write(results[results.length - 1].ok ? '.' : 'F');
}
const fixture = n => ({ name: n, b64: fs.readFileSync(path.join(FIX, n)).toString('base64') });
/** Add files to the bid the way the Documents step does (bytes in, read in the background). */
async function addFiles(bidId, names, folder = null, docId = null) {
  return ev(async ([bidId, files, folder, docId]) => {
    const bid = BD.db.get('bids', bidId);
    const list = files.map(f => ({ name: f.name, bytes: BD.unb64(f.b64) }));
    const docs = await BD.views.addFiles(bid, list, folder, docId ? { docId } : {});
    return docs.map(d => d.id);
  }, [bidId, names.map(fixture), folder, docId]);
}
const jobsIdle = () => waitFor(() => !BD.db.all('jobs', j => j.status === 'queued' || j.status === 'running').length, null, 60000, 'background jobs');
const engineFrame = () => p.frames().find(f => /engine\/index\.html/.test(f.url()));
/** Screen point of a page point (PDF points, top-left origin) on the drawing open in the engine. */
async function pt(page, x, y) {
  const fr = engineFrame();
  const [cx, cy] = await fr.evaluate(([i, x, y]) => {
    const v = GP.app.view(), pg = v.pages[i], b = v.doc.bounds(i);
    let r = pg.div.getBoundingClientRect();
    let cx = r.left + (x - b[0]) * v.zoom, cy = r.top + (y - b[1]) * v.zoom;
    const vr = v.el.getBoundingClientRect();
    if (cy < vr.top + 30 || cy > vr.bottom - 30 || cx < vr.left + 10 || cx > vr.right - 10) {
      v.el.scrollTop += cy - (vr.top + vr.height / 2); v.el.scrollLeft += cx - (vr.left + vr.width / 2);
      r = pg.div.getBoundingClientRect(); cx = r.left + (x - b[0]) * v.zoom; cy = r.top + (y - b[1]) * v.zoom;
    }
    return [cx, cy];
  }, [page, x, y]);
  const fb = await p.locator('iframe.engine-frame').boundingBox();
  return [fb.x + cx, fb.y + cy];
}
async function clickAt(page, x, y, opts) { const [a, b] = await pt(page, x, y); await p.mouse.click(a, b, opts); await sleep(140); }
const H = 1728, S = 18, OX = 288, OY = 360;               // the CD set's sheets: 36x24, 1/4" = 1'-0", plan origin
const X = f => OX + f * S, Y = f => H - (OY + f * S);     // plan feet -> page points (top-left origin)

(async () => {
  browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  ctx = await browser.newContext({ viewport: { width: 1500, height: 940 }, acceptDownloads: true });
  const cfg = await tk.configScript(); const lic = await tk.issue();
  await ctx.route('**/license_config.js', r => r.fulfill({ contentType: 'text/javascript', body: cfg }));
  // the AI service, simulated: answers in the shape each request asks for
  let aiCalls = [];
  await ctx.route('https://api.anthropic.com/**', async r => {
    const body = JSON.parse(r.request().postData() || '{}'); aiCalls.push(body);
    const q = (body.messages || []).map(m => typeof m.content === 'string' ? m.content : JSON.stringify(m.content)).join('\n').toLowerCase();
    let text = 'Hello estimator.';
    if (q.includes('"summary"')) text = '```json\n{"summary":"Invitation from Keystone Builders for the Riverside Medical TI; bids due December 10.","keyFacts":["Bids due Dec 10, 2026 2:00 PM","Job walk Dec 2"],"scopeNotes":["Bonds may be required"]}\n```';
    else if (q.includes('"inclusions"')) text = '{"inclusions":["Metal stud partitions with 5/8\\" gypsum board, Level 4 finish","Acoustical ceilings 2x2","Plastic laminate casework and countertops"],"exclusions":["Permits and fees","Painting"],"clarifications":["Price valid 30 days"]}';
    else if (q.includes('question:')) text = 'Bids are due December 10, 2026 at 2:00 PM (ITB - Riverside Medical.pdf, page 1).';
    await r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ content: [{ type: 'text', text }] }) });
  });
  p = await ctx.newPage();
  p.on('pageerror', e => { errs.push(e.message); if (process.env.BD_STACK) console.log('\nPAGEERROR', e.stack); });
  p.on('dialog', d => d.dismiss().catch(() => { }));
  let bidId;

  // ================================================================ sign-in
  await test('Licence', 'Without a licence the sign-in screen is shown', async () => {
    await p.goto(BASE + 'index.html');
    await p.waitForSelector('.gate form', { timeout: 20000 });
    return 'device ' + await p.locator('.gate b').first().innerText();
  });
  await test('Licence', 'A wrong key is refused; the Guava licence signs in', async () => {
    await p.fill('input[name=email]', lic.payload.email); await p.fill('textarea[name=key]', 'GPL1.garbage.key');
    await p.click('.gate button.primary'); await sleep(300);
    assert((await p.locator('.gate-err').innerText()).length > 5, 'no error shown');
    await p.fill('textarea[name=key]', lic.key); await p.click('.gate button.primary');
    await p.waitForSelector('.shell', { timeout: 20000 });
    await waitFor(() => BD.engine.GP && BD.engine.GP.app, null, 90000, 'engine');
    return 'engine started';
  });
  await test('Licence', 'The licence is remembered across a restart; the engine signs in with it too', async () => {
    await p.reload(); await p.waitForSelector('.shell', { timeout: 20000 });
    await waitFor(() => BD.engine.GP && BD.engine.GP.app, null, 90000, 'engine after reload');
    return ev(() => BD.engine.GP.license.current.email);
  });
  await test('Home', 'Home shows KPIs, calendar, suggestions, compliance and activity', async () => {
    for (const s of ['.kpis .kpi', '.cal .cal-d', '.sugg-list', '.comp-list', '.act-list']) assert(await p.locator(s).count(), 'missing ' + s);
    await shot('home-empty');
    return ev(() => BD.db.all('library').length + ' cost library items seeded');
  });

  // ================================================================ bids
  await test('Bids', 'New bid form creates a numbered bid with a checklist', async () => {
    await p.click('.topbar [data-act="newbid"]');
    await p.fill('#f_name', 'Riverside Medical Office TI');
    await p.fill('#f_company', 'Keystone Builders Inc.'); await p.fill('#f_contact', 'Dana Ruiz'); await p.fill('#f_email', 'dana@keystone.example');
    await p.fill('#f_location', 'Austin, TX');
    await p.selectOption('#f_sector', 'Healthcare');
    for (const t of ['Millwork & Casework', 'Drywall & Framing', 'Acoustical Ceilings']) { const cb = p.locator(`input[name="trades"][value="${t}"]`); if (!(await cb.isChecked())) await cb.check(); }
    await p.click('.modal-foot .btn.primary');
    await p.waitForSelector('.bidhead h1');
    bidId = await ev(() => BD.currentRoute().parts[1]);
    const b = await ev(id => BD.db.get('bids', id), bidId);
    assert(/^B-\d{4}-\d{3}$/.test(b.number), 'number ' + b.number);
    assert(b.checklist.length >= 10, 'checklist');
    return b.number + ', ' + b.trades.length + ' trades, ' + b.checklist.length + ' checklist items';
  });
  await test('Bids', 'Overview: health check, go/no-go scoring, checklist, notes', async () => {
    assert(await p.locator('.hc .hc-row').count(), 'health');
    await p.locator('.stars[data-id="client"] button[data-n="4"]').click(); await sleep(150);
    await p.locator('.stars[data-id="fit"] button[data-n="5"]').click(); await sleep(150);
    await p.locator('.stars[data-id="margin"] button[data-n="3"]').click(); await sleep(150);
    const g = await ev(id => BD.calc.gonogo(BD.db.get('bids', id).gonogo), bidId);
    await p.locator('.checklist input').first().check(); await sleep(150);
    await p.fill('.note-in input', 'Called Dana: drawings coming Monday'); await p.click('.note-in button'); await sleep(200);
    assert((await p.locator('.act-list').innerText()).includes('drawings coming Monday'), 'note');
    return `go/no-go ${g.total} (${g.decision})`;
  });

  // ================================================================ documents (read by the engine)
  await test('Documents', 'Upload through the Documents step (file picker) and the background AI reads it', async () => {
    await p.click('.steps a[href$="/docs"]'); await p.waitForSelector('.drop');
    const [fc] = await Promise.all([p.waitForEvent('filechooser'), p.click('.drop [data-act="up"]')]);
    await fc.setFiles(path.join(FIX, 'ITB - Riverside Medical.pdf'));
    await waitFor(id => { const d = BD.db.by('docs', 'bidId', id)[0]; return d && d.versions[0].analyzed; }, bidId, 60000, 'the file read');
    await jobsIdle();
    const jf = await ev(() => BD.db.all('jobs', j => j.status === 'failed').map(j => j.label + ': ' + j.error));
    assert(!jf.length, 'failed jobs ' + jf.join('; '));
    const d = await ev(id => BD.db.by('docs', 'bidId', id)[0], bidId);
    assert(d.versions[0].type === 'itb', 'type ' + d.versions[0].type);
    assert(d.folder === 'Bid forms', 'folder ' + d.folder);
    return `${d.name}: ${d.versions[0].type} -> ${d.folder}`;
  });
  await test('Documents', 'Dates found in the invitation are offered and applied in one click', async () => {
    const s = await ev(id => BD.db.all('jobs', j => j.kind === 'suggestion' && j.bidId === id && /Dates/.test(j.title))[0], bidId);
    assert(s && s.action.dates.bidDue === '2026-12-10T14:00', 'due ' + JSON.stringify(s && s.action));
    assert(s.action.dates.jobWalk === '2026-12-02T10:00', 'walk');
    assert(s.action.dates.rfiDue === '2026-12-04T17:00', 'rfi ' + s.action.dates.rfiDue);
    await ev(async s => BD.app.applySuggestion(BD.db.get('jobs', s.id)), s);
    const b = await ev(id => BD.db.get('bids', id), bidId);
    assert(b.dates.bidDue === '2026-12-10T14:00', 'applied');
    return s.text;
  });
  await test('Documents', 'Drawings, specs and the contract are read, sorted and filed', async () => {
    await addFiles(bidId, ['Riverside CD Set.pdf', 'Project Manual - Specs.pdf', 'Subcontract Agreement.pdf']);
    await jobsIdle();
    const docs = await ev(id => BD.db.by('docs', 'bidId', id).map(d => ({ n: d.name, f: d.folder, v: d.versions[0] })), bidId);
    const set = docs.find(d => /CD Set/.test(d.n)), spec = docs.find(d => /Specs/.test(d.n)), con = docs.find(d => /Subcontract/.test(d.n));
    assert(set.v.type === 'drawings' && set.f === 'Drawings', 'drawings ' + set.v.type);
    assert(set.v.sheets.map(s => s.number).join() === 'A-101,A-201,A-501', 'sheets ' + set.v.sheets.map(s => s.number));
    assert(set.v.scales[0] && /1\/4/.test(set.v.scales[0].label), 'scale ' + JSON.stringify(set.v.scales[0]));
    assert(spec.v.type === 'specs' && spec.v.facts.sections.length === 4, 'spec sections ' + (spec.v.facts.sections || []).length);
    assert(con.v.type === 'contract' && con.v.facts.risks.filter(r => r.level === 'high').length >= 4, 'risks ' + (con.v.facts.risks || []).map(r => r.id));
    return `sheets ${set.v.sheets.map(s => s.number + ' ' + s.title).join(', ')}; scale ${set.v.scales[0].label}; ${spec.v.facts.sections.map(s => s.code).join(', ')}; ${con.v.facts.risks.length} contract risks`;
  });
  await test('Documents', 'Folders, sheet register and the document view with facts and page preview', async () => {
    await p.goto(BASE + `index.html#/bid/${bidId}/docs`); await p.waitForSelector('.docs-list table');
    await p.locator('.folders a[data-f="Sheets"]').click(); await sleep(200);
    const rows = await p.locator('.docs-list tbody tr').count();
    assert(rows === 3, 'register rows ' + rows);
    await p.locator('.folders a[data-f="All"]').click(); await sleep(200);
    await shot('documents');
    const did = await ev(id => BD.db.by('docs', 'bidId', id).find(d => /Subcontract/.test(d.name)).id, bidId);
    await p.goto(BASE + `index.html#/bid/${bidId}/docs/${did}`); await p.waitForSelector('.dd-page img', { timeout: 15000 });
    assert(await p.locator('.risk.high').count() >= 4, 'risk cards');
    await p.fill('.dd-find', 'liquidated'); await sleep(500);
    assert((await p.locator('.dd-hits a').count()) >= 1, 'find in file');
    await shot('contract-review');
    return (await p.locator('.risk').count()) + ' clauses flagged with tips';
  });
  await test('Documents', 'Spec sections become trade suggestions; applying them adds trades', async () => {
    const s = await ev(id => BD.db.all('jobs', j => j.kind === 'suggestion' && j.bidId === id && /spec sections/.test(j.title))[0], bidId);
    assert(s, 'no suggestion');
    await ev(async s => BD.app.applySuggestion(BD.db.get('jobs', s.id)), s);
    const t = await ev(id => BD.db.get('bids', id).trades, bidId);
    assert(t.includes('Flooring'), 'flooring from 09 65 13: ' + t);
    return t.join(', ');
  });

  // ================================================================ takeoff in the Guava engine
  await test('Takeoff', 'The drawing opens in the engine with the scale already set from the title block', async () => {
    await p.goto(BASE + `index.html#/bid/${bidId}/takeoff`);
    await waitFor(() => BD.engine.session && BD.engine.GP.app.docs.length, null, 30000, 'takeoff session');
    await sleep(800);
    const sc = await engineFrame().evaluate(() => { const d = GP.app.doc(); return [0, 1, 2].map(i => d.scale(i)).map(s => s.ok ? s.label : 'none'); });
    assert(/1\/4/.test(sc[0]), 'scale ' + sc);
    const vis = await p.locator('#engine-host').evaluate(e => !e.classList.contains('off'));
    assert(vis, 'engine not shown');
    return 'scales ' + sc.join(' | ');
  });
  await test('Takeoff', 'Conditions from templates and the spec suggestions, priced from the library', async () => {
    await p.click('[data-act="tpl"]');
    for (const [t, n] of [['Drywall & Framing', 0], ['Acoustical Ceilings', 0], ['Millwork & Casework', 0], ['Doors, Frames & Hardware', 0]]) await p.locator(`.tpl-pick input[data-t="${t}"][data-i="${n}"]`).check();
    await p.click('.modal-foot .btn.primary'); await sleep(400);
    const cs = await ev(id => BD.db.by('conditions', 'bidId', id).map(c => [c.name, c.type, c.priceWith]), bidId);
    assert(cs.length === 4 && cs.every(c => c[2]), 'conditions ' + JSON.stringify(cs));
    assert(await p.locator('.cond-sugg .chip').count() >= 1, 'spec suggestions');
    return cs.map(c => c[0]).join('; ');
  });
  const cond = name => ev(([id, n]) => BD.db.by('conditions', 'bidId', id).find(c => c.name.startsWith(n)), [bidId, name]);
  const pick = async name => { const c = await cond(name); await p.locator(`.cond[data-id="${c.id}"]`).click(); await sleep(250); return c; };
  await test('Takeoff', 'Linear: a partition measured with polylength clicks (22 LF, 220 SF of wall at 10 ft)', async () => {
    const c = await pick('Partition A');
    assert(await engineFrame().evaluate(() => GP.app.tool) === 'm_poly', 'tool');
    await clickAt(0, X(0), Y(10)); await clickAt(0, X(12), Y(10));
    const [a, b] = await pt(0, X(12), Y(0)); await p.mouse.click(a, b); await sleep(60); await p.mouse.dblclick(a, b); await sleep(600);
    await waitFor(id => BD.calc.condQty(BD.db.get('conditions', id)).qty > 0, c.id, 8000, 'quantity');
    const q = await ev(id => BD.calc.condQty(BD.db.get('conditions', id)), c.id);
    near(q.qty, 22, 0.3, 'LF'); near(q.wall, 220, 3, 'wall SF');
    return `${q.qty.toFixed(2)} LF, ${q.wall} SF wall`;
  });
  await test('Takeoff', 'Area: four corners of the conference room (160 SF) and one-click room on the office (120 SF)', async () => {
    const c = await pick('ACT ceiling');
    for (const [x, y] of [[12.5, 10], [28.5, 10], [28.5, 0], [12.5, 0]]) await clickAt(0, X(x), Y(y));
    await clickAt(0, X(12.5), Y(10)); await sleep(500);
    let q = await ev(id => BD.calc.condQty(BD.db.get('conditions', id)), c.id);
    near(q.qty, 160, 2, 'area');
    await p.locator('.cond-tools [data-tool="m_room"]').click(); await sleep(200);
    await clickAt(0, X(6), Y(4)); await sleep(1500);
    await waitFor(id => BD.calc.condQty(BD.db.get('conditions', id)).qty > 200, c.id, 10000, 'room area');
    q = await ev(id => BD.calc.condQty(BD.db.get('conditions', id)), c.id);
    near(q.qty, 280, 3, 'area with room');
    return `${q.qty.toFixed(1)} SF from ${q.items} measurements`;
  });
  await test('Takeoff', 'Count: three door openings; linear casework run', async () => {
    const d = await pick('Door opening');
    for (const [x, y] of [[6, 0.2], [20, 0.2], [34, 0.2]]) await clickAt(0, X(x), Y(y));
    await sleep(500);
    const qd = await ev(id => BD.calc.condQty(BD.db.get('conditions', id)), d.id);
    assert(qd.qty === 3, 'count ' + qd.qty);
    const c = await pick('Base cabinets');
    await clickAt(0, X(0.5), Y(8)); const [a, b] = await pt(0, X(8.5), Y(8)); await p.mouse.click(a, b); await sleep(60); await p.mouse.dblclick(a, b); await sleep(600);
    const qc = await ev(id => BD.calc.condQty(BD.db.get('conditions', id)), c.id);
    near(qc.qty, 8, 0.3, 'casework LF');
    await p.keyboard.press('Escape');
    await shot('takeoff');
    return `doors ${qd.qty} EA, casework ${qc.qty.toFixed(2)} LF`;
  });
  await test('Takeoff', 'Properties panel: a condition\'s colour, line thickness, style and opacity restyle all its measurements', async () => {
    const c = await pick('Partition A');
    await p.waitForSelector('.pp-sec[data-sec="cond"]');
    await p.fill('[data-sec="cond"] input.mini[data-c="width"]', '6'); await p.press('[data-sec="cond"] input.mini[data-c="width"]', 'Tab'); await sleep(300);
    await p.selectOption('[data-sec="cond"] select[data-c="lstyle"]', 'dash'); await sleep(200);
    await p.locator('[data-sec="cond"] .swb[data-v="#1971c2"]').click(); await sleep(400);
    const r = await engineFrame().evaluate(id => GP.app.doc().allMarkups().filter(m => (m.props.custom || {}).bd_cond === id).map(m => [m.props.width, m.props.lstyle, m.props.stroke]), c.id);
    const rec = await ev(id => BD.db.get('conditions', id), c.id);
    assert(r.length && r.every(x => x[0] === 6 && x[1] === 'dash' && x[2] === '#1971c2'), JSON.stringify(r));
    assert(rec.width === 6 && rec.lstyle === 'dash' && rec.color === '#1971c2', JSON.stringify(rec));
    const tool = await engineFrame().evaluate(() => GP.annotations.style('m_poly'));
    assert(tool.width === 6 && tool.stroke === '#1971c2', 'tool style ' + JSON.stringify(tool));
    return `${r.length} measurement(s) now 6 pt dashed blue; the tool draws the same`;
  });
  await test('Takeoff', 'Properties panel: selected markups on the drawing (thickness slider, preset, opacity, condition)', async () => {
    await p.click('.cond-tools [data-act="drop"]').catch(() => { }); await p.keyboard.press('Escape');
    const ids = await engineFrame().evaluate(() => { const v = GP.app.view(); const ms = v.doc.allMarkups().filter(m => m.kind === 'm_area'); v.select(ms.map(m => m.id)); return ms.map(m => m.id); });
    await p.waitForSelector('.pp-sec[data-sec="sel"]');
    assert(/2 markups selected/.test(await p.locator('[data-sec="sel"] h5').innerText()), 'selection header');
    assert(/280|279|281/.test(await p.locator('[data-sec="sel"]').innerText()), 'measured total shown');
    await p.evaluate(() => { const r = document.querySelector('[data-sec="sel"] input[type=range][data-m="width"]'); r.dispatchEvent(new Event('pointerdown')); r.value = '4.5'; r.dispatchEvent(new Event('input', { bubbles: true })); r.dispatchEvent(new Event('change', { bubbles: true })); });
    await sleep(300);
    let w = await engineFrame().evaluate(ids => ids.map(id => GP.app.doc().find(id).props.width), ids);
    assert(w.every(x => x === 4.5), 'slider ' + w);
    await p.locator('[data-sec="sel"] .presets [data-v="3"]').click(); await sleep(200);
    await p.evaluate(() => { const r = document.querySelector('[data-sec="sel"] input[type=range][data-m="opacity"]'); r.value = '70'; r.dispatchEvent(new Event('input', { bubbles: true })); r.dispatchEvent(new Event('change', { bubbles: true })); });
    await sleep(300);
    const pr = await engineFrame().evaluate(ids => ids.map(id => { const m = GP.app.doc().find(id); return [m.props.width, m.props.opacity]; }), ids);
    assert(pr.every(x => x[0] === 3 && Math.abs(x[1] - 0.7) < 0.001), JSON.stringify(pr));
    // undo puts the look back in one step per change
    await engineFrame().evaluate(() => GP.app.view().undo()); await sleep(200);
    const u = await engineFrame().evaluate(ids => GP.app.doc().find(ids[0]).props.opacity, ids);
    assert(u !== 0.7, 'undo ' + u);
    await shot('properties-panel');
    return `2 areas: 4.5 pt by slider, 3 pt preset, 70% opacity; undo works`;
  });
  await test('Takeoff', 'Properties panel: changing the sheet scale re-measures the takeoff', async () => {
    const c = await cond('Partition A');
    const before = await ev(id => BD.calc.condQty(BD.db.get('conditions', id)).qty, c.id);
    await engineFrame().evaluate(() => GP.app.view().select([]));
    await p.waitForSelector('.sheet-sec select[data-s="preset"]');
    await p.selectOption('.sheet-sec select[data-s="preset"]', `1/8" = 1'-0"`);
    await waitFor(([id, b]) => Math.abs(BD.calc.condQty(BD.db.get('conditions', id)).qty - b * 2) < 0.5, [c.id, before], 8000, 'requantify');
    const after = await ev(id => BD.calc.condQty(BD.db.get('conditions', id)).qty, c.id);
    await p.selectOption('.sheet-sec select[data-s="preset"]', `1/4" = 1'-0"`);
    await waitFor(([id, b]) => Math.abs(BD.calc.condQty(BD.db.get('conditions', id)).qty - b) < 0.5, [c.id, before], 8000, 'back to 1/4');
    return `1/4" -> 1/8": ${before.toFixed(1)} LF -> ${after.toFixed(1)} LF, and back`;
  });
  await test('Takeoff', 'Every measurement is tagged with its condition and coloured; the takeoff is saved inside the PDF', async () => {
    await sleep(3000);
    const r = await ev(async id => {
      const d = BD.db.by('docs', 'bidId', id).find(x => /CD Set/.test(x.name)), v = d.versions[0];
      const GP = BD.engine.GP, doc = GP.GPDocument.create(BD.engine.wrap(await BD.db.getBlob(v.takeoffBlob)), 'x.pdf');
      const ms = doc.allMarkups().filter(m => /^m_/.test(m.kind));
      return { n: ms.length, tagged: ms.filter(m => m.props.custom && m.props.custom.bd_cond).length, groups: [...new Set(ms.map(m => m.props.group))], colors: [...new Set(ms.map(m => m.props.stroke))].length };
    }, bidId);
    assert(r.n >= 7 && r.tagged === r.n, JSON.stringify(r));
    return `${r.n} measurements written into the PDF, groups: ${r.groups.join(', ')}`;
  });
  await test('Takeoff', 'Quantities by sheet (CSV and Excel)', async () => {
    await p.click('[data-act="summary"]'); await p.waitForSelector('.modal .tbl');
    const [dl] = await Promise.all([p.waitForEvent('download'), p.click('.modal-foot button:has-text("Excel")')]);
    const f = path.join(OUT, 'takeoff.xlsx'); await dl.saveAs(f);
    assert(fs.readFileSync(f).slice(0, 2).toString() === 'PK', 'xlsx');
    await p.click('.modal-foot button:has-text("Close")');
    return 'takeoff.xlsx ' + fs.statSync(f).size + ' bytes';
  });

  // ================================================================ estimate
  await test('Estimate', 'Start the estimate: conditions become linked lines priced from items and assemblies', async () => {
    await p.click('.steps a[href$="/estimate"]'); await p.waitForSelector('[data-act="start"]');
    await p.click('[data-act="start"]'); await p.waitForSelector('.egrid');
    const r = await ev(id => { const e = BD.ai.currentEstimate(id); const x = BD.calc.estimate(e); const stud = x.lines.find(y => y.l.code === '09-2216-01'); const gwb = x.lines.find(y => y.l.code === '09-2900-01'); return { n: e.lines.length, linked: e.lines.filter(l => l.link).length, stud: stud && [stud.qty, stud.total], gwb: gwb && gwb.qty, total: x.total }; }, bidId);
    assert(r.n >= 12 && r.linked === r.n, JSON.stringify(r));
    near(r.stud[0], 220, 3, 'stud SF');
    near(r.gwb, 440, 6, 'GWB SF both sides');
    const exp = r.stud[0] * 1.05 * (1.10 + 0.025 * 68);
    near(r.stud[1], exp, 0.05, 'stud line total');
    await shot('estimate');
    return `${r.n} linked lines, studs ${r.stud[0].toFixed(1)} SF = $${r.stud[1].toFixed(2)}, total $${r.total.toFixed(2)}`;
  });
  await test('Estimate', 'Editing costs and markups re-prices live; alternates priced with the same markups', async () => {
    const before = await ev(id => BD.calc.estimate(BD.ai.currentEstimate(id)).total, bidId);
    await p.fill('.est-sum input[data-m="profitPct"]', '15'); await p.press('.est-sum input[data-m="profitPct"]', 'Tab'); await sleep(600);
    const after = await ev(id => BD.calc.estimate(BD.ai.currentEstimate(id)).total, bidId);
    assert(after > before, 'profit');
    const shown = await p.locator('.sum-total b').innerText();
    assert(shown.replace(/[^\d.]/g, '').startsWith(String(Math.round(after * 100) / 100).split('.')[0]), 'shown ' + shown);
    await ev(async id => { const e = BD.ai.currentEstimate(id); e.alternates = [{ id: 'alt1', name: 'Alt 1 - Quartz tops', type: 'add' }]; e.lines.push({ id: 'lq', group: '06', desc: 'Quartz countertop upgrade', unit: 'SF', qty: 20, sub: 92, alt: 'alt1' }); await BD.db.put('estimates', e); }, bidId);
    const alt = await ev(id => BD.calc.estimate(BD.ai.currentEstimate(id)).alts[0], bidId);
    assert(alt.sell > 1840, 'alt ' + alt.sell);
    return `total ${before.toFixed(0)} -> ${after.toFixed(0)}; alternate ${alt.sell.toFixed(0)}`;
  });
  await test('Estimate', 'Lines from the cost library picker; Excel export', async () => {
    await p.goto(BASE + `index.html#/bid/${bidId}/estimate`); await p.waitForSelector('.egrid');
    await p.click('[data-act="addlib"]'); await p.fill('.lp-q', 'final cleaning'); await sleep(300);
    await p.locator('.lp-list input').first().check(); await p.fill('.lp-qty', '2400');
    await p.click('.modal-foot .btn.primary'); await sleep(500);
    const ok = await ev(id => BD.ai.currentEstimate(id).lines.some(l => l.code === '01-7400-01' && l.qty === 2400), bidId);
    assert(ok, 'library line');
    const [dl] = await Promise.all([p.waitForEvent('download'), p.click('[data-act="xlsx"]')]);
    const f = path.join(OUT, 'estimate.xlsx'); await dl.saveAs(f);
    assert(fs.readFileSync(f).slice(0, 2).toString() === 'PK', 'xlsx');
    return 'estimate.xlsx ' + fs.statSync(f).size + ' bytes (Estimate, Summary, By division)';
  });

  await test('Estimate', 'Formulation: a countertop taken off as its top surface also prices its edges and backsplash', async () => {
    // takeoff: an 8'-0" x 2'-1" (25") quartz top measured as an area
    await p.goto(BASE + `index.html#/bid/${bidId}/takeoff`);
    await waitFor(() => BD.engine.session && BD.engine.GP.app.docs.length, null, 30000, 'takeoff session'); await sleep(600);
    await p.click('[data-act="tpl"]'); await p.locator('.tpl-pick input[data-t="Millwork & Casework"][data-i="3"]').check();
    await p.click('.modal-foot .btn.primary'); await sleep(400);
    const c = await pick('Quartz countertop');
    assert(Math.abs(c.depth - 25 / 12) < 0.01, 'template depth ' + c.depth);
    const d = 25 / 12;
    await engineFrame().evaluate(() => GP.app.view().setZoom(1.5)); await sleep(300);   // a 25" depth is small at page-fit zoom
    for (const [x, y] of [[40, 20], [48, 20], [48, 20 + d], [40, 20 + d]]) await clickAt(0, X(x), Y(y));
    await clickAt(0, X(40), Y(20)); await sleep(600);
    await waitFor(id => BD.calc.condQty(BD.db.get('conditions', id)).qty > 0, c.id, 10000, 'countertop area');
    const q = await ev(id => BD.calc.condQty(BD.db.get('conditions', id)), c.id);
    near(q.qty, 8 * d, 0.4, 'top SF');
    await engineFrame().evaluate(() => GP.app.view().fitPage()); await p.keyboard.press('Escape');
    // estimate: the line priced from the takeoff, then a formula on it
    await p.goto(BASE + `index.html#/bid/${bidId}/estimate`); await p.waitForSelector('.egrid');
    await p.click('[data-act="addcond"]'); await sleep(500);
    const lid = await ev(([id, cid]) => BD.ai.currentEstimate(id).lines.find(l => l.link && l.link.condId === cid).id, [bidId, c.id]);
    await p.click(`.egrid [data-fx="${lid}"]`); await p.waitForSelector('.fx-in');
    const vars = await ev(([id, lid]) => BD.calc.lineVars(BD.ai.currentEstimate(id).lines.find(l => l.id === lid)), [bidId, lid]);
    near(vars.L, 8, 0.25, 'run length L = A / D'); near(vars.P, 2 * (8 + d), 0.5, 'perimeter');
    await p.fill('.fx-in', 'Q * 1.10'); await sleep(700);
    const shown = await p.locator('.fx-result .fx-eq b').innerText();
    near(+shown.replace(/,/g, ''), q.qty * 1.1, 0.01, 'live result');
    let r = await ev(([id, lid]) => { const e = BD.ai.currentEstimate(id); const x = BD.calc.estimate(e).lines.find(y => y.l.id === lid); return { f: x.l.formula, qty: x.qty, total: x.total }; }, [bidId, lid]);
    assert(r.f === 'Q * 1.10', 'formula saved: ' + r.f);
    near(r.qty, q.qty * 1.1, 0.01, 'priced qty'); near(r.total, q.qty * 1.1 * 92, 0.05, 'top total ($92/SF)');
    assert(await p.locator(`.egrid tr[data-id="${lid}"] .fx.set`).count() === 1, 'fx badge');
    // an error is shown and not saved
    await p.fill('.fx-in', 'L * 4" +'); await sleep(500);
    assert(/ends too early/.test(await p.locator('.fx-err').innerText()), 'error message');
    assert(await ev(([id, lid]) => BD.ai.currentEstimate(id).lines.find(l => l.id === lid).formula, [bidId, lid]) === 'Q * 1.10', 'bad formula not saved');
    await p.fill('.fx-in', 'Q * 1.10'); await sleep(500);
    // edges and backsplash as their own lines from the same takeoff, priced from the library
    const lib = await ev(() => Object.fromEntries(BD.db.all('library', x => /^06-6100-0[56]$/.test(x.code)).map(x => [x.code, x.id])));
    for (const [pre, code] of [['4', '06-6100-05'], ['6', '06-6100-06']]) {
      await p.click(`.egrid [data-fx="${lid}"]`); await p.waitForSelector('.fx-comp');
      await p.selectOption('.fx-comp [data-cp="pre"]', pre); await p.selectOption('.fx-comp [data-cp="item"]', lib[code]);
      await p.click('.fx-comp [data-cp="add"]'); await sleep(600);
    }
    r = await ev(([id, cid]) => { const e = BD.ai.currentEstimate(id); return BD.calc.estimate(e).lines.filter(y => y.l.link && y.l.link.condId === cid).map(y => ({ code: y.l.code, f: y.l.formula, unit: y.l.unit, qty: y.qty, total: y.total })); }, [bidId, c.id]);
    const edge = r.find(x => x.code === '06-6100-05'), bs = r.find(x => x.code === '06-6100-06');
    assert(edge && edge.f === 'L + 2 * D * N' && edge.unit === 'LF', JSON.stringify(r));
    near(edge.qty, vars.L + 2 * d * vars.N, 0.01, 'edge LF'); near(edge.total, (vars.L + 2 * d) * 24, 0.05, 'edge total ($24/LF)');
    assert(bs && bs.f === 'L * 4"' && bs.unit === 'SF', JSON.stringify(r));
    near(bs.qty, vars.L * 4 / 12, 0.01, 'backsplash SF'); near(bs.total, vars.L * 4 / 12 * 88, 0.05, 'backsplash total ($88/SF)');
    await shot('estimate-formulation');
    // the quantities follow the takeoff: a second top doubles every line
    const before = r.reduce((a, x) => a + x.total, 0);
    const ms = await ev(async cid => { const list = BD.db.by('measures', 'condId', cid).filter(x => !x.superseded); for (const m of list) await BD.db.put('measures', Object.assign({}, m, { id: m.id + '_copy' })); return list.map(m => [m.value, m.unit, m.perim]); }, c.id);
    const after = await ev(([id, cid]) => BD.calc.estimate(BD.ai.currentEstimate(id)).lines.filter(y => y.l.link && y.l.link.condId === cid).reduce((a, y) => a + y.total, 0), [bidId, c.id]);
    near(after, before * 2, 0.5, 'follows takeoff ' + JSON.stringify(ms));
    await ev(async cid => { for (const m of BD.db.by('measures', 'condId', cid).filter(x => /_copy$/.test(x.id))) await BD.db.del('measures', m.id); }, c.id);
    // back to the summary for the next steps
    await p.click('.side-tabs [data-tab="sum"]'); await p.waitForSelector('.sum-total');
    return `top ${q.qty.toFixed(2)} SF x 1.10 = ${(q.qty * 1.1).toFixed(2)} SF; edge ${edge.qty.toFixed(2)} LF = $${edge.total.toFixed(2)}; backsplash ${bs.qty.toFixed(2)} SF = $${bs.total.toFixed(2)}`;
  });

  // ================================================================ vendors and compliance
  let vSummit, vCap;
  await test('Vendors', 'New vendors; an insurance certificate is read (expiry, limits) and scored', async () => {
    await p.goto(BASE + 'index.html#/vendors'); await p.waitForSelector('[data-act="new"]');
    await p.click('[data-act="new"]');
    await p.fill('#f_company', 'Summit Drywall & Acoustics'); await p.fill('#f_name', 'Lee Park'); await p.fill('#f_email', 'lee@summit.example'); await p.fill('#f_region', 'Austin');
    await p.locator('input[name="trades"][value="Drywall & Framing"]').check(); await p.locator('input[name="trades"][value="Acoustical Ceilings"]').check();
    await p.locator('input[name="diversity"][value="WBE"]').check();
    await p.click('.modal-foot .btn.primary'); await p.waitForSelector('.reqs');
    vSummit = await ev(() => BD.currentRoute().parts[1]);
    const [fc] = await Promise.all([p.waitForEvent('filechooser'), p.click('[data-act="adddoc"]')]);
    await fc.setFiles(path.join(FIX, 'COI - Summit Drywall.pdf'));
    await p.waitForSelector('.modal #f_expires', { timeout: 15000 });
    const exp = await p.inputValue('#f_expires'), lim = await p.inputValue('#f_limit');
    assert(exp === '2027-01-15', 'expiry ' + exp); assert(+lim === 1000000, 'limit ' + lim);
    await p.click('.modal-foot .btn.primary'); await sleep(600);
    const c = await ev(id => BD.calc.compliance(BD.db.get('vendors', id)), vSummit);
    assert(c.items.find(i => i.req.type === 'coi_gl').ok && c.items.find(i => i.req.type === 'coi_auto').ok && c.items.find(i => i.req.type === 'coi_wc').ok, 'coi items');
    assert(c.status === 'non-compliant' && c.score === 60, c.status + ' ' + c.score);
    await shot('vendor-compliance');
    return `expires ${exp}, GL ${lim}; compliance ${c.score}% (W-9 and safety missing)`;
  });
  await test('Vendors', 'Prequalification form adds the EMR record; compliance score goes up', async () => {
    await p.goto(BASE + `index.html#/vendor/${vSummit}`); await p.waitForSelector('[data-act="pq"]');
    await p.click('[data-act="pq"]'); await p.waitForSelector('#f_emr');
    await p.fill('#f_years', '14'); await p.fill('#f_bondSingle', '2500000'); await p.fill('#f_emr', '0.86'); await p.fill('#f_approvedLimit', '750000');
    await p.click('.modal-foot .btn.primary');
    await waitFor(id => BD.calc.compliance(BD.db.get('vendors', id)).score === 80, vSummit, 10000, 'compliance after prequal').catch(() => { });
    const c = await ev(id => BD.calc.compliance(BD.db.get('vendors', id)), vSummit);
    assert(c.score === 80 && c.items.find(i => i.req.type === 'safety').ok, c.score);
    return `EMR 0.86 recorded; compliance ${c.score}% (W-9 still missing)`;
  });
  await test('Vendors', 'A second vendor with full documents; certificate expiring soon shows on Home; CSV import', async () => {
    await ev(async () => {
      const v = await BD.db.put('vendors', { company: 'Capital Interiors', trades: ['Drywall & Framing'], contacts: [{ name: 'Sam Ortiz', email: 'sam@capital.example' }], region: 'Austin' });
      for (const [type, extra] of [['coi_gl', { limit: 2000000 }], ['coi_auto', { limit: 1000000 }], ['coi_wc', {}], ['w9', {}], ['safety', { emr: 0.82 }]]) await BD.db.put('compliance', Object.assign({ vendorId: v.id, type, issued: '2026-01-01', expires: type === 'coi_gl' ? new Date(Date.now() + 12 * 86400000).toISOString().slice(0, 10) : '2027-06-30' }, extra));
    });
    vCap = await ev(() => BD.db.all('vendors').find(v => v.company === 'Capital Interiors').id);
    const c = await ev(id => BD.calc.compliance(BD.db.get('vendors', id)), vCap);
    assert(c.score === 100 && c.status === 'expiring', c.status);
    await p.goto(BASE + 'index.html#/home'); await p.waitForSelector('.comp-list');
    assert((await p.locator('.comp-list').innerText()).includes('Capital Interiors'), 'alert on home');
    await p.goto(BASE + 'index.html#/vendors'); await p.waitForSelector('.v-list table');
    const [fc] = await Promise.all([p.waitForEvent('filechooser'), p.click('[data-act="imp"]')]);
    await fc.setFiles(path.join(FIX, 'vendors.csv')); await sleep(800);
    const hc = await ev(() => BD.db.all('vendors').find(v => v.company === 'Hill Country Ceilings'));
    assert(hc && hc.trades.length === 2 && hc.contacts[0].email === 'ray@hcc.example', JSON.stringify(hc));
    await shot('vendors');
    return `Capital Interiors ${c.score}% (GL expiring in 12 days, on Home); 2 vendors imported from CSV`;
  });

  // ================================================================ bid packages and leveling
  let pkgId;
  await test('Subs & quotes', 'Packages from the bid trades; invite with compliance shown', async () => {
    await p.goto(BASE + `index.html#/bid/${bidId}/packages`); await p.waitForSelector('[data-act="fromtrades"]');
    await p.click('[data-act="fromtrades"]'); await p.waitForSelector('.pk-card');
    pkgId = await ev(id => BD.db.by('packages', 'bidId', id).find(p => p.trade === 'Drywall & Framing').id, bidId);
    await p.goto(BASE + `index.html#/bid/${bidId}/packages/${pkgId}`); await p.waitForSelector('[data-act="invite"]');
    await p.click('[data-act="invite"]'); await p.waitForSelector('.inv-pick');
    await p.click('.modal-foot .btn.primary'); await sleep(300);
    if (await p.locator('.modal-foot button:has-text("Invite anyway")').count()) await p.click('.modal-foot button:has-text("Invite anyway")');
    await sleep(500);
    const inv = await ev(id => BD.db.get('packages', id).invites.map(i => BD.db.get('vendors', i.vendorId).company), pkgId);
    const n = inv.length;
    assert(inv.includes('Summit Drywall & Acoustics') && inv.includes('Capital Interiors'), 'invites ' + inv);
    return `${await ev(id => BD.db.by('packages', 'bidId', id).length, bidId)} packages; ${n} invited (non-compliant warned)`;
  });
  await test('Subs & quotes', 'A quote PDF is read (total, exclusions) into the package; a second quote by hand', async () => {
    const [qd] = await addFiles(bidId, ['Quote - Summit Drywall.pdf']); await jobsIdle();
    const f = await ev(id => BD.db.get('docs', id).versions[0].facts.quote, qd);
    assert(f.amount === 48750, 'amount ' + f.amount); assert(f.exclusions.includes('Painting'), 'excl ' + f.exclusions);
    await ev(async ([bidId, pkgId, qd, vS, vC]) => {
      const p = BD.db.get('packages', pkgId), f = BD.db.get('docs', qd).versions[0].facts.quote;
      p.quotes.push({ id: 'q1', vendorId: vS, amount: f.amount, exclusions: f.exclusions, scope: { 0: 'included', 1: 'excluded', 2: 'included', 3: 'included' }, adjustments: [], docId: qd });
      p.quotes.push({ id: 'q2', vendorId: vC, amount: 51200, exclusions: [], scope: { 0: 'included', 1: 'included', 2: 'included', 3: 'included' }, adjustments: [] });
      p.scope[1].plug = 3900;
      await BD.db.put('packages', p);
    }, [bidId, pkgId, qd, vSummit, vCap]);
    return `$${f.amount} with ${f.exclusions.length} exclusions read`;
  });
  await test('Subs & quotes', 'Leveling adds plugs for excluded scope; the selected quote is carried into the estimate', async () => {
    await p.goto(BASE + `index.html#/bid/${bidId}/packages/${pkgId}`); await ev(() => BD.app.render()); await p.waitForSelector('.lvl-tbl');
    const lv = await ev(id => BD.calc.leveling(BD.db.get('packages', id)).map(x => [x.q.id, x.leveled]), pkgId);
    assert(lv[0][0] === 'q2' && lv[0][1] === 51200 && lv[1][1] === 52650, JSON.stringify(lv));
    await p.locator('[data-pick="q2"]').click(); await sleep(600);
    const line = await ev(id => BD.ai.currentEstimate(id).lines.find(l => l.pkgId), bidId);
    assert(line && line.sub === 51200, 'line ' + JSON.stringify(line));
    await shot('leveling');
    return `Summit $48,750 + $3,900 plug = $52,650; Capital $51,200 is low and carried: "${line.desc}"`;
  });

  // ================================================================ proposal
  await test('Proposal', 'Built from the estimate: scope written by rules, sub exclusions carried, three themes', async () => {
    await p.goto(BASE + `index.html#/bid/${bidId}/proposal`); await p.waitForSelector('[data-act="make"]');
    await p.click('[data-act="make"]'); await p.waitForSelector('.paper .pp-total', { timeout: 15000 });
    const pr = await ev(id => BD.db.by('proposals', 'bidId', id)[0], bidId);
    assert(pr.inclusions.length >= 10, 'inclusions ' + pr.inclusions.length);
    const tot = await ev(id => BD.calc.estimate(BD.ai.currentEstimate(id)).total, bidId);
    near(pr.snapshot.total, tot, 0.01, 'price');
    for (const t of ['classic', 'bold', 'modern']) { await p.locator(`.theme input[value="${t}"]`).check({ force: true }); await sleep(250); assert(await p.locator('.paper.theme-' + t).count(), 'theme ' + t); }
    await p.locator('input[name="pm"][value="division"]').check({ force: true }); await sleep(300);
    assert(await p.locator('.paper .pt tbody tr').count() >= 4, 'division table');
    await shot('proposal');
    return `${pr.inclusions.length} inclusions, ${pr.exclusions.length} exclusions, ${BD_money(pr.snapshot.total)}`;
  });
  await test('Proposal', 'PDF (rendered from the same page) and Word export', async () => {
    const html = await ev(id => BD.views.proposalDoc(BD.db.get('bids', id), BD.db.by('proposals', 'bidId', id)[0]), bidId);
    const pp = await ctx.newPage();
    await pp.goto(BASE + 'index.html#/none'); await pp.setContent(html.replace('<head>', `<head><base href="${BASE}">`), { waitUntil: 'load' });
    await pp.pdf({ path: path.join(OUT, 'proposal.pdf'), format: 'Letter' }); await pp.close();
    const [dl] = await Promise.all([p.waitForEvent('download'), p.click('[data-act="docx"]')]);
    const f = path.join(OUT, 'proposal.docx'); await dl.saveAs(f);
    assert(fs.readFileSync(f).slice(0, 2).toString() === 'PK', 'docx');
    return `proposal.pdf ${fs.statSync(path.join(OUT, 'proposal.pdf')).size} bytes, proposal.docx ${fs.statSync(f).size} bytes`;
  });
  await test('Proposal', 'Mark as sent locks the proposal and its estimate version and submits the bid', async () => {
    await p.click('[data-act="sent"]'); await p.click('.modal-foot .btn.primary'); await sleep(800);
    const r = await ev(id => ({ p: BD.db.by('proposals', 'bidId', id)[0].status, e: BD.ai.currentEstimate(id).status, b: BD.db.get('bids', id).status }), bidId);
    assert(r.p === 'sent' && r.e === 'submitted' && r.b === 'submitted', JSON.stringify(r));
    return JSON.stringify(r);
  });

  // ================================================================ revisions
  await test('Revisions', 'Addendum drawings: replaced sheets matched by number, changes found by pixel compare', async () => {
    await addFiles(bidId, ['Riverside Addendum 1 Drawings.pdf']); await jobsIdle();
    const rev = await ev(id => BD.db.by('revisions', 'bidId', id)[0], bidId);
    assert(rev, 'no revision');
    const a101 = rev.changes.find(c => c.number === 'A-101'), a201 = rev.changes.find(c => c.number === 'A-201');
    assert(a101.changed >= 1 && a201.changed === 0, `A-101 ${a101.changed}, A-201 ${a201.changed}`);
    assert(rev.affected.length >= 3, 'affected ' + rev.affected.length);
    const old = await ev(id => BD.db.by('docs', 'bidId', id).find(d => /CD Set/.test(d.name)).versions[0].sheets.map(s => s.number + ':' + !!s.superseded), bidId);
    assert(old.join() === 'A-101:true,A-201:true,A-501:false', old);
    return `A-101: ${a101.changed} changed areas; A-201 unchanged; A-501 still current; ${rev.affected.length} conditions affected`;
  });
  await test('Revisions', 'Takeoff carried to the new sheets; measurements on changed areas flagged "Check"', async () => {
    const rid = await ev(id => BD.db.by('revisions', 'bidId', id)[0].id, bidId);
    await p.goto(BASE + `index.html#/bid/${bidId}/revisions/${rid}`); await p.waitForSelector('.rev-card .ph img', { timeout: 20000 });
    await sleep(800); await shot('revision-compare');
    await p.click('[data-act="carry"]'); await sleep(2500);
    const r = await ev(id => { const ms = BD.db.all('measures', m => m.bidId === id); return { cur: ms.filter(m => !m.superseded).length, old: ms.filter(m => m.superseded).length, check: ms.filter(m => /Check/.test(m.status) && !m.superseded).length }; }, bidId);
    assert(r.cur >= 7 && r.old >= 7 && r.check >= 1, JSON.stringify(r));
    const q = await ev(id => BD.calc.condQty(BD.db.by('conditions', 'bidId', id).find(c => c.name.startsWith('ACT'))).qty, bidId);
    near(q, 280, 3, 'area still counted once');
    return `${r.cur} measurements now on the addendum sheets, ${r.check} flagged to check, ${r.old} old ones retired`;
  });
  await test('Revisions', 'A new estimate version from the revision; versions compared line by line', async () => {
    await p.click('[data-act="est"]'); await p.waitForSelector('.modal #f_name');
    await p.fill('#f_name', 'Addendum 1'); await p.click('.modal-foot .btn.primary'); await p.waitForSelector('.egrid');
    const v = await ev(id => BD.db.by('estimates', 'bidId', id).map(e => [e.version, e.status]).sort(), bidId);
    assert(v.length === 2 && v[0][1] === 'submitted' && v[1][1] === 'working', JSON.stringify(v));
    // re-measure on the addendum: the conference room is now split by the new wall - add 10 LF of partition
    await ev(async id => { const e = BD.ai.currentEstimate(id); const l = e.lines.find(x => x.code === '01-7400-01'); l.qty = 2600; await BD.db.put('estimates', e); }, bidId);
    const d = await ev(id => { const es = BD.db.by('estimates', 'bidId', id).sort((a, b) => a.version - b.version); return BD.calc.diff(es[0], es[1]); }, bidId);
    assert(d.rows.some(r => r.kind === 'changed') && d.delta > 0, JSON.stringify(d.rows.slice(0, 3)));
    await p.click('[data-act="cmp"]'); await p.waitForSelector('.cmp-out table'); await shot('estimate-compare'); await p.click('.modal-foot button:has-text("Close")');
    return `v1 ${BD_money(d.totalA)} -> v2 ${BD_money(d.totalB)} (${d.rows.length} lines differ)`;
  });

  // ================================================================ search, AI, health
  await test('Search', 'Ctrl+K finds bids, sheets and words inside documents', async () => {
    await p.goto(BASE + `index.html#/bid/${bidId}/overview`); await p.waitForSelector('.hc');
    await p.keyboard.press('Control+k'); await p.waitForSelector('.sp-in');
    await p.fill('.sp-in', 'liquidated damages'); await p.waitForSelector('.sp-hit', { timeout: 5000 }); await sleep(400);
    const t = await p.locator('.sp-res').innerText();
    assert(/Subcontract Agreement/.test(t), 'full text');
    await p.fill('.sp-in', 'A-501'); await sleep(700);
    assert(/MILLWORK DETAILS/i.test(await p.locator('.sp-res').innerText()), 'sheet');
    await p.keyboard.press('Escape');
    return 'full-text and sheet hits';
  });
  await test('AI', 'With an AI service set up (answers simulated): summaries, scope writing and questions', async () => {
    await ev(() => { const GP = BD.engine.GP; GP.settings.set('ai_provider', 'anthropic'); GP.settings.set('ai_key_anthropic', 'sk-ant-test'); });
    assert(await ev(() => BD.ai.enabled()), 'enabled');
    const did = await ev(id => BD.db.by('docs', 'bidId', id).find(d => /ITB/.test(d.name)).id, bidId);
    await ev(async did => BD.ai.JOBS.summarize({ docId: did, v: 1 }), did);
    const s = await ev(did => BD.db.get('docs', did).versions[0].facts.summary, did);
    assert(/Keystone/.test(s), 'summary ' + s);
    const sc = await ev(async id => BD.ai.draftScope(BD.db.get('bids', id), BD.ai.currentEstimate(id)), bidId);
    assert(sc.source === 'Claude' && sc.inclusions.length === 3, JSON.stringify(sc).slice(0, 200));
    const a = await ev(async id => BD.ai.ask(BD.db.get('bids', id), 'When are bids due?'), bidId);
    assert(/December 10/.test(a), a);
    await ev(() => { BD.engine.GP.settings.set('ai_key_anthropic', ''); });
    return `${aiCalls.length} requests; summary, scope (${sc.inclusions.length} items) and answer: "${a}"`;
  });
  await test('AI', 'Bid health check finds real issues; the AI drawer lists the background work', async () => {
    const h = await ev(id => BD.ai.health(BD.db.get('bids', id)).map(x => x.text), bidId);
    assert(h.some(x => /revised sheets need checking/.test(x)), h.join(' | '));
    await p.click('.topbar [data-act="ai"]'); await p.waitForSelector('.drawer .job'); await sleep(200);
    const n = await p.locator('.drawer .job').count();
    await shot('ai-drawer'); await p.click('.drawer [data-act="x"]');
    return h.length + ' checks: ' + h.slice(0, 3).join(' | ') + `; ${n} jobs listed`;
  });

  // ================================================================ pipeline, persistence, backup
  await test('Bids', 'Board drag-and-drop changes status; Won records the result and the win rate', async () => {
    await p.goto(BASE + 'index.html#/bids'); await p.waitForSelector('.board');
    await ev(() => BD.settings.set('bids_show', 'all')); await p.reload(); await p.waitForSelector('.board');
    await p.locator(`.bcard[data-id="${bidId}"]`).dragTo(p.locator('.lane[data-st="won"]'));
    await p.waitForSelector('.modal #f_final'); await p.fill('#f_final', '187500'); await p.selectOption('#f_reason', 'Relationship'); await p.click('.modal-foot .btn.primary'); await sleep(500);
    const b = await ev(id => BD.db.get('bids', id), bidId);
    assert(b.status === 'won' && b.result.final === 187500, b.status);
    await shot('bids-board');
    await p.goto(BASE + 'index.html#/home'); await p.waitForSelector('.kpis');
    assert(/100%/.test(await p.locator('.kpi').nth(3).innerText()), 'win rate');
    await shot('home');
    return 'won at $187,500; win rate 100%';
  });
  await test('Data', 'Everything survives closing and reopening the app (files, takeoff, estimate)', async () => {
    const before = await ev(() => BD.db.RECORDS.map(s => BD.db.all(s).length).join());
    await p.reload(); await p.waitForSelector('.shell'); await waitFor(() => BD.engine.GP && BD.engine.GP.app, null, 90000);
    const after = await ev(() => BD.db.RECORDS.map(s => BD.db.all(s).length).join());
    assert(before === after, before + ' vs ' + after);
    await p.goto(BASE + `index.html#/bid/${bidId}/takeoff`); await waitFor(() => BD.engine.session && BD.engine.GP.app.docs.length, null, 30000);
    const n = await engineFrame().evaluate(() => GP.app.doc().allMarkups().filter(m => /^m_/.test(m.kind)).length);
    assert(n >= 7, 'markups ' + n);
    return `records ${after}; ${n} measurements reopened in the engine`;
  });
  await test('Data', 'Backup to one file and restore it', async () => {
    const r = await ev(async () => {
      const counts = () => BD.db.RECORDS.map(s => BD.db.all(s).length).join();
      const a = counts(); const bytes = await BD.db.backup();
      await BD.db.wipe(); const wiped = counts();
      await BD.db.restore(bytes); const b = counts();
      const d = BD.db.all('docs')[0]; const blob = await BD.db.getBlob(d.versions[0].blobId);
      return { a, b, wiped, size: bytes.length, blob: blob && blob.length };
    });
    assert(r.a === r.b && r.blob > 100, JSON.stringify(r));
    return `${r.size} bytes; records ${r.b}`;
  });
  await test('Library', 'Cost library: search, edit an item, and a price file (CSV) updates and adds items', async () => {
    await p.goto(BASE + 'index.html#/library'); await p.waitForSelector('.lib-list table');
    await p.fill('.filter-in', 'gypsum board 5/8'); await sleep(300);
    assert(await p.locator('.lib-list tbody tr').count() >= 1, 'search');
    await p.locator('.lib-list tbody tr').first().click(); await p.waitForSelector('#f_mat');
    await p.fill('#f_source', 'Supplier quote 11/2026'); await p.click('.modal-foot .btn.primary'); await sleep(300);
    await p.click('[data-act="more"]'); 
    const [fc] = await Promise.all([p.waitForEvent('filechooser'), p.click('.menu button:has-text("Import prices")')]);
    await fc.setFiles(path.join(FIX, 'prices.csv')); await sleep(800);
    const r = await ev(() => ({ gwb: BD.db.get('library', 'it-09-2900-01').mat, added: !!BD.db.get('library', 'it-06-4100-09') }));
    assert(r.gwb === 0.74 && r.added, JSON.stringify(r));
    return 'GWB updated to $0.74/SF, a new item added; library ' + await ev(() => BD.db.all('library').length) + ' items';
  });
  await test('Settings', 'Company, estimating defaults, compliance requirements and AI screens', async () => {
    for (const t of ['company', 'estimating', 'compliance', 'ai', 'data', 'about']) { await p.goto(BASE + 'index.html#/settings/' + t); await sleep(400); assert(await p.locator('.set-body').innerText(), t); }
    return '6 settings pages';
  });

  // ================================================================ apps & integrations (Microsoft 365, Teams and Intuit simulated)
  const net = { mail: [], events: [], patches: [], uploads: [], teams: [], qbo: [] };
  const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS', 'access-control-allow-headers': 'Authorization, Content-Type, Prefer, Content-Range, Accept' };
  const reply = (r, status, body, type = 'application/json') => r.fulfill({ status, headers: Object.assign({ 'content-type': type }, CORS), body: body == null ? '' : (typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body)) });
  const signIn = (r, extra = '') => { const u = new URL(r.request().url()); return r.fulfill({ status: 302, headers: { location: `${BASE}auth.html?code=OKCODE&state=${u.searchParams.get('state')}${extra}` } }); };
  const itb = fs.readFileSync(path.join(FIX, 'ITB - Riverside Medical.pdf')), quote = fs.readFileSync(path.join(FIX, 'Quote - Summit Drywall.pdf'));
  await ctx.route('https://login.microsoftonline.com/**', r => {
    if (r.request().method() === 'OPTIONS') return reply(r, 204);
    if (/\/authorize/.test(r.request().url())) return signIn(r);
    const f = new URLSearchParams(r.request().postData() || '');
    return reply(r, 200, { token_type: 'Bearer', access_token: 'ms-at-' + f.get('grant_type'), refresh_token: 'ms-rt', expires_in: 3600 });
  });
  await ctx.route('https://graph.microsoft.com/**', async r => {
    const q = r.request(), u = new URL(q.url()), m = q.method(), pth = decodeURIComponent(u.pathname.replace('/v1.0', ''));
    if (m === 'OPTIONS') return reply(r, 204);
    if (!/^Bearer ms-at/.test(q.headers()['authorization'] || '')) return reply(r, 401, { error: { code: 'InvalidAuthenticationToken' } });
    if (pth === '/me') return reply(r, 200, { displayName: 'Test Estimator', mail: 'estimator@keystone.test' });
    if (pth === '/me/sendMail') { net.mail.push(JSON.parse(q.postData())); return reply(r, 202); }
    if (pth === '/me/mailFolders/inbox/messages') return reply(r, 200, { value: [
      { id: 'M2', subject: 'Lunch on Friday', from: { emailAddress: { name: 'Pat', address: 'pat@keystone.test' } }, receivedDateTime: '2026-11-24T16:00:00Z', bodyPreview: 'Menu attached', hasAttachments: true },
      { id: 'M1', subject: 'Invitation to Bid: Harbor Clinic Renovation', from: { emailAddress: { name: 'Dana Whitfield', address: 'dana@harborbuilders.test' } }, receivedDateTime: '2026-11-23T15:00:00Z', bodyPreview: 'You are invited to bid the Harbor Clinic Renovation. Plans attached.', hasAttachments: true }] });
    if (pth === '/me/messages/M1') return reply(r, 200, { id: 'M1', subject: 'Invitation to Bid: Harbor Clinic Renovation', from: { emailAddress: { name: 'Dana Whitfield', address: 'dana@harborbuilders.test' } }, receivedDateTime: '2026-11-23T15:00:00Z', body: { contentType: 'text', content: 'You are invited to bid the Harbor Clinic Renovation.\nBids are due December 18, 2026 at 2:00 PM.\nA pre-bid walk is December 9, 2026 at 10:00 AM.\nPlans and the ITB are attached.' } });
    if (pth === '/me/messages/M1/attachments') return reply(r, 200, { value: [{ '@odata.type': '#microsoft.graph.fileAttachment', name: 'Harbor Clinic ITB.pdf', contentType: 'application/pdf', size: itb.length, isInline: false, contentBytes: itb.toString('base64') }, { '@odata.type': '#microsoft.graph.fileAttachment', name: 'logo.png', isInline: true, contentBytes: 'AA==' }] });
    if (pth === '/me/events' && m === 'POST') { const b = JSON.parse(q.postData()); net.events.push(b); return reply(r, 201, { id: 'EV' + net.events.length }); }
    if (/^\/me\/events\/EV/.test(pth) && m === 'PATCH') { net.patches.push(pth); return reply(r, 200, { id: pth.split('/').pop() }); }
    if (pth === '/sites') return reply(r, 200, { value: [{ id: 'site-est', displayName: 'Estimating', webUrl: 'https://keystone.sharepoint.test/sites/Estimating' }] });
    if (pth === '/sites/site-est/drives') return reply(r, 200, { value: [{ id: 'drv1', name: 'Bid Documents', webUrl: 'https://keystone.sharepoint.test/sites/Estimating/Bid%20Documents' }] });
    if (/^\/drives\/drv1\/root:\/.*:\/content$/.test(pth) && m === 'PUT') { const f = pth.replace(/^\/drives\/drv1\/root:\//, '').replace(/:\/content$/, ''); net.uploads.push({ path: f, size: (q.postDataBuffer() || Buffer.alloc(0)).length }); return reply(r, 201, { id: 'it' + net.uploads.length, webUrl: 'https://keystone.sharepoint.test/' + encodeURI(f) }); }
    if (/^\/drives\/drv1\/root:\//.test(pth)) return reply(r, 200, { webUrl: 'https://keystone.sharepoint.test/folder' });
    if (pth === '/drives/drv1/root/children') return reply(r, 200, { value: [{ id: 'f1', name: 'Bidally', folder: { childCount: 1 } }, { id: 'f2', name: 'Harbor sub quote.pdf', size: quote.length, file: {}, lastModifiedDateTime: '2026-11-20T10:00:00Z', '@microsoft.graph.downloadUrl': 'https://download.sharepoint.test/f2' }] });
    return reply(r, 404, { error: { message: 'not simulated: ' + m + ' ' + pth } });
  });
  await ctx.route('https://download.sharepoint.test/**', r => reply(r, 200, quote, 'application/pdf'));
  await ctx.route('https://teams.test/**', r => { if (r.request().method() === 'OPTIONS') return reply(r, 204); net.teams.push(JSON.parse(r.request().postData())); return reply(r, 202, ''); });
  await ctx.route('https://appcenter.intuit.com/**', r => signIn(r, '&realmId=9130'));
  await ctx.route('https://oauth.platform.intuit.com/**', r => r.request().method() === 'OPTIONS' ? reply(r, 204) : reply(r, 200, { token_type: 'bearer', access_token: 'qb-at', refresh_token: 'qb-rt', expires_in: 3600, x_refresh_token_expires_in: 8640000 }));
  await ctx.route('https://sandbox-quickbooks.api.intuit.com/**', r => {
    const q = r.request(), u = new URL(q.url()), m = q.method(), pth = u.pathname.replace('/v3/company/9130', '');
    if (m === 'OPTIONS') return reply(r, 204);
    if (q.headers()['authorization'] !== 'Bearer qb-at') return reply(r, 401, { Fault: { Error: [{ Message: 'AuthenticationFailed' }] } });
    if (pth === '/companyinfo/9130') return reply(r, 200, { CompanyInfo: { CompanyName: 'Keystone Interiors LLC' } });
    if (pth === '/query') {
      const sql = u.searchParams.get('query');
      net.qbo.push(['query', sql]);
      if (/from Account/.test(sql)) return reply(r, 200, { QueryResponse: { Account: [{ Id: '79', Name: 'Construction Income' }] } });
      if (/from Vendor where Active/.test(sql)) return reply(r, 200, { QueryResponse: { Vendor: [{ Id: 'V900', DisplayName: 'Lone Star Glazing', CompanyName: 'Lone Star Glazing', PrimaryEmailAddr: { Address: 'bids@lonestarglass.test' } }] } });
      return reply(r, 200, { QueryResponse: {} });
    }
    const b = q.postData() ? JSON.parse(q.postData()) : null;
    net.qbo.push([m + ' ' + pth, b]);
    if (pth === '/customer') return reply(r, 200, { Customer: Object.assign({ Id: 'C1' }, b) });
    if (pth === '/item') return reply(r, 200, { Item: Object.assign({ Id: 'I1' }, b) });
    if (pth === '/vendor') return reply(r, 200, { Vendor: Object.assign({ Id: 'V' + net.qbo.length }, b) });
    if (pth === '/estimate') return reply(r, 200, { Estimate: Object.assign({ Id: 'E1', SyncToken: '0', TotalAmt: b.Line.reduce((a, l) => a + l.Amount, 0) }, b) });
    return reply(r, 404, { Fault: { Error: [{ Message: 'not simulated ' + pth }] } });
  });

  await test('Apps', 'Apps in the menu: Outlook, Teams, SharePoint, QuickBooks and the A2Z ERP', async () => {
    await p.goto(BASE + 'index.html#/home'); await p.waitForSelector('.rail a[data-nav="apps"]');
    await p.click('.rail a[data-nav="apps"]'); await p.waitForSelector('.app-grid');
    const names = await p.locator('.app-card b').allInnerTexts();
    assert(names.join() === 'Outlook,Teams,SharePoint,QuickBooks,A2Z ERP', names.join());
    await shot('apps');
    return names.join(', ') + ' - none connected';
  });
  await test('Apps', 'Outlook: sign in with Microsoft 365 (pop-up) and send a test email', async () => {
    await p.click('.app-card[data-app="outlook"]'); await p.waitForSelector('[data-form="m365"]');
    await p.fill('[data-form="m365"] [name="clientId"]', '11111111-2222-3333-4444-555555555555');
    await p.click('[data-act="m365on"]');
    await waitFor(() => BD.apps.m365.connected() && BD.apps.m365.account(), null, 15000, 'Microsoft sign-in');
    await p.waitForSelector('[data-act="m365test"]'); await p.click('[data-act="m365test"]'); await sleep(800);
    assert(net.mail.length === 1 && net.mail[0].message.toRecipients[0].emailAddress.address === 'estimator@keystone.test', JSON.stringify(net.mail));
    return 'signed in as ' + (await ev(() => BD.apps.m365.account().email)) + '; test email sent';
  });
  let harborId;
  await test('Apps', 'Outlook: a bid-invitation email becomes a bid (files added and read, dates found)', async () => {
    await p.goto(BASE + 'index.html#/bids'); await p.click('[data-act="outlook"]'); await p.waitForSelector('.mail-list .mail');
    const first = await p.locator('.mail-list .mail b').first().innerText();
    assert(/Harbor Clinic/.test(first), 'invitation listed first: ' + first);
    await p.locator('.mail-list .mail').first().click(); await p.waitForSelector('.modal #f_name');
    assert(await p.inputValue('#f_name') === 'Harbor Clinic Renovation', 'name ' + await p.inputValue('#f_name'));
    assert(await p.inputValue('#f_email') === 'dana@harborbuilders.test', 'email');
    assert(/2026-12-18T14:00/.test(await p.inputValue('#f_bidDue')), 'bid due ' + await p.inputValue('#f_bidDue'));
    await p.click('.modal-foot .btn.primary');
    await waitFor(() => BD.db.all('bids', b => b.name === 'Harbor Clinic Renovation').length && BD.db.all('docs', d => d.name === 'Harbor Clinic ITB.pdf').length, null, 20000, 'bid with file');
    await jobsIdle();
    const r = await ev(() => { const b = BD.db.all('bids', x => x.name === 'Harbor Clinic Renovation')[0]; return { id: b.id, ms: b.ms, notes: b.notes, walk: b.dates.jobWalk, docs: BD.db.by('docs', 'bidId', b.id).map(d => d.name) }; });
    harborId = r.id;
    assert(r.docs.join() === 'Harbor Clinic ITB.pdf' && r.ms.messageId === 'M1' && /pre-bid walk/.test(r.notes) && /2026-12-09/.test(r.walk || ''), JSON.stringify(r));
    return `bid made with ${r.docs.length} file (inline logo skipped); job walk ${r.walk}`;
  });
  await test('Apps', 'Outlook: bid dates on the calendar (sent again = updated, not duplicated)', async () => {
    await p.goto(BASE + `index.html#/bid/${harborId}/overview`); await p.waitForSelector('.bidhead [data-act="apps"]');
    await p.click('.bidhead [data-act="apps"]'); await p.click('.menu button:has-text("Put dates on Outlook calendar")');
    await waitFor(() => BD.db.all('activity', a => /Outlook calendar/.test(a.text)).length, null, 10000, 'calendar');
    const first = net.events.length;
    assert(first >= 2 && net.events.some(e => /^Bid due: Harbor/.test(e.subject) && e.start.dateTime.startsWith('2026-12-18T14:00')), JSON.stringify(net.events.map(e => [e.subject, e.start])));
    await ev(id => BD.apps.outlook.calendar(BD.db.get('bids', id)), harborId);
    assert(net.events.length === first && net.patches.length === first, `posts ${net.events.length}, patches ${net.patches.length}`);
    return `${first} events (${net.events.map(e => e.subject.split(':')[0]).join(', ')}); updated in place the second time`;
  });
  await test('Apps', 'Outlook: sub invitations and the proposal (file attached) sent from the mailbox', async () => {
    const n0 = net.mail.length;
    await ev(id => { const bid = BD.db.get('bids', id); const pk = BD.db.by('packages', 'bidId', id)[0]; const vs = pk.invites.map(i => BD.db.get('vendors', i.vendorId)).filter(Boolean); BD.views.mailInvite(bid, pk, vs); }, bidId);
    await p.waitForSelector('.compose');
    if (!(await p.inputValue('.compose [data-m="bcc"]'))) await p.fill('.compose [data-m="bcc"]', 'bids@summitdrywall.test, estimating@capitalinteriors.test');   // the test subs have no emails
    await p.click('.modal-foot .btn.primary'); await sleep(800);
    const inv = net.mail[n0];
    assert(inv && inv.message.bccRecipients.length >= 1 && !inv.message.toRecipients.length && /Invitation to bid/.test(inv.message.subject), JSON.stringify(inv && inv.message.subject));
    await p.goto(BASE + `index.html#/bid/${bidId}/proposal`); await p.waitForSelector('[data-act="email"]');
    await p.click('[data-act="email"]'); await p.waitForSelector('.compose .att');
    await p.fill('.compose [data-m="to"]', 'precon@keystone.test');
    await p.click('.modal-foot .btn.primary'); await sleep(1000);
    const pm = net.mail[n0 + 1];
    const att = pm && pm.message.attachments[0];
    assert(att && /\.docx$/.test(att.name) && att.contentBytes.length > 1000 && pm.message.toRecipients[0].emailAddress.address === 'precon@keystone.test', JSON.stringify(pm && pm.message.subject));
    return `invitation to ${inv.message.bccRecipients.length} subs (Bcc); proposal "${pm.message.subject}" with ${att.name}`;
  });
  await test('Apps', 'SharePoint: pick a site and library; bid files synced (only changes) and imported', async () => {
    await p.goto(BASE + 'index.html#/apps/sharepoint'); await p.waitForSelector('[data-sp="q"]');
    await p.fill('[data-sp="q"]', 'Estimating'); await p.click('[data-act="spfind"]'); await p.click('[data-site="site-est"]'); await p.click('[data-drive="drv1"]');
    await waitFor(() => BD.apps.sharepoint.ready(), null, 5000, 'library chosen');
    await p.goto(BASE + `index.html#/bid/${bidId}/overview`); await p.waitForSelector('.bidhead [data-act="apps"]');
    await p.click('.bidhead [data-act="apps"]'); await p.click('.menu button:has-text("Sync files to SharePoint")');
    await waitFor(id => (BD.db.get('bids', id).sp || {}).at, bidId, 30000, 'sync');
    const ndocs = await ev(id => BD.db.by('docs', 'bidId', id).length, bidId);
    const up = net.uploads.length;
    assert(up === ndocs + 2, `uploads ${up} for ${ndocs} docs + estimate + proposal: ` + net.uploads.map(u => u.path).join(' | '));
    assert(net.uploads.every(u => u.path.startsWith('Bidally/B-2026-001 Riverside Medical Office TI/') && u.size > 100), net.uploads[0].path);
    assert(net.uploads.some(u => /\/Estimate\/.*\.xlsx$/.test(u.path)) && net.uploads.some(u => /\/Proposal\/.*\.docx$/.test(u.path)), 'estimate and proposal');
    const again = await ev(id => BD.apps.sharepoint.sync(BD.db.get('bids', id)), bidId);
    assert(again.uploaded === 0 && net.uploads.length === up, 'second sync uploads ' + again.uploaded);
    await p.click('.bidhead [data-act="apps"]'); await p.click('.menu button:has-text("Add files from SharePoint")');
    await p.waitForSelector('.sp-items [data-file]'); await p.locator('.sp-items [data-file]').first().check();
    await p.click('.modal-foot .btn.primary');
    await waitFor(id => BD.db.by('docs', 'bidId', id).some(d => d.name === 'Harbor sub quote.pdf'), bidId, 15000, 'imported file');
    await jobsIdle();
    return `${up} files to ${net.uploads[0].path.split('/').slice(0, 2).join('/')}/...; re-sync copied nothing; 1 file imported`;
  });
  await test('Apps', 'Teams: channel webhook, test card, bid events posted automatically, share by hand', async () => {
    await p.goto(BASE + 'index.html#/apps/teams'); await p.waitForSelector('[name="webhook"]');
    await p.fill('[name="webhook"]', 'https://teams.test/workflows/bidally'); await p.click('[data-act="tsave"]'); await sleep(300);
    await p.click('[data-act="ttest"]'); await sleep(600);
    assert(net.teams.length === 1 && net.teams[0].attachments[0].contentType === 'application/vnd.microsoft.card.adaptive', JSON.stringify(net.teams[0]));
    await ev(async id => { const b = BD.db.get('bids', id); await BD.app.setStatus(b, 'submitted'); }, harborId); await sleep(800);
    const card = net.teams[1] && net.teams[1].attachments[0].content;
    assert(card && /Status: Reviewing → Submitted/.test(card.body[0].text) && card.body.some(x => x.type === 'FactSet' && x.facts.some(f => f.value.includes('Harbor Clinic'))), JSON.stringify(card && card.body[0]));
    await p.goto(BASE + `index.html#/bid/${harborId}/overview`); await p.waitForSelector('.bidhead [data-act="apps"]');
    await p.click('.bidhead [data-act="apps"]'); await p.click('.menu button:has-text("Post to Teams")');
    await p.fill('#f_text', 'Need the millwork takeoff by Thursday'); await p.click('.modal-foot .btn.primary'); await sleep(700);
    const last = net.teams[net.teams.length - 1].attachments[0].content.body;
    assert(last[1] && last[1].text === 'Need the millwork takeoff by Thursday', JSON.stringify(last));
    return `${net.teams.length} cards posted (test, status change, shared by hand)`;
  });
  await test('Apps', 'QuickBooks: connect; a bid\'s estimate becomes a QuickBooks estimate that adds up; vendors synced; IIF', async () => {
    await p.goto(BASE + 'index.html#/apps/quickbooks'); await p.waitForSelector('[data-form="qbo"]');
    assert(await p.locator('.warn-box').count() === 1, 'browser note');
    await p.fill('[name="clientId"]', 'ABqbclient'); await p.fill('[name="clientSecret"]', 'qbsecret'); await p.selectOption('[name="env"]', 'sandbox');
    await p.click('[data-act="qon"]');
    await waitFor(() => BD.apps.qbo.connected() && BD.apps.qbo.company(), null, 15000, 'QuickBooks sign-in');
    await p.goto(BASE + `index.html#/bid/${bidId}/overview`); await p.waitForSelector('.bidhead [data-act="apps"]');
    await p.click('.bidhead [data-act="apps"]'); await p.click('.menu button:has-text("Send estimate to QuickBooks")');
    await waitFor(id => BD.db.get('bids', id).qbo, bidId, 15000, 'QuickBooks estimate');
    const est = net.qbo.find(x => x[0] === 'POST /estimate')[1];
    const r = await ev(id => ({ total: BD.calc.estimate(BD.ai.currentEstimate(id)).total, qbo: BD.db.get('bids', id).qbo }), bidId);
    const sum = est.Line.reduce((a, l) => a + Math.round(l.Amount * 100), 0) / 100;
    assert(Math.abs(sum - Math.round(r.total * 100) / 100) < 0.001, `lines ${sum} vs bid ${r.total}`);
    assert(est.CustomerRef.value === 'C1' && est.Line.every(l => l.SalesItemLineDetail.ItemRef.value === 'I1') && est.DocNumber === 'B-2026-001', JSON.stringify(est).slice(0, 300));
    assert(net.qbo.some(x => x[0] === 'POST /item' && x[1].IncomeAccountRef.value === '79'), 'service item made');
    await p.goto(BASE + 'index.html#/apps/quickbooks'); await p.waitForSelector('[data-act="qpush"]');
    const nv = await ev(() => BD.db.all('vendors').length);
    await p.click('[data-act="qpush"]'); await waitFor(n => BD.db.all('vendors', v => v.qboId).length === n, nv, 15000, 'vendors pushed');
    await p.click('[data-act="qpull"]'); await waitFor(() => BD.db.all('vendors', v => v.company === 'Lone Star Glazing').length, null, 10000, 'vendor pulled');
    const iif = await ev(id => BD.apps.qbo.iif(BD.db.get('bids', id)), bidId);
    const spl = iif.split('\r\n').filter(l => l.startsWith('SPL')).reduce((a, l) => a + Math.round(-parseFloat(l.split('\t')[6]) * 100), 0) / 100;
    assert(/^!TRNS/.test(iif) && /\tESTIMATE\t/.test(iif) && Math.abs(spl - sum) < 0.001, 'iif ' + spl);
    await shot('apps-quickbooks');
    return `${est.Line.length} division lines = ${sum.toFixed(2)} (bid total); ${nv} vendors sent, 1 imported; IIF balances`;
  });

  // ================================================================ report
  await browser.close();
  const ok = results.filter(r => r.ok).length;
  const areas = [...new Set(results.map(r => r.area))];
  const md = `# Bidally - test report\n\n${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC  ·  Chromium (Playwright)  ·  **${ok} of ${results.length} passed**\n\n` +
    areas.map(a => `## ${a}\n\n| | Test | Result |\n|---|---|---|\n` + results.filter(r => r.area === a).map(r => `| ${r.ok ? 'PASS' : '**FAIL**'} | ${r.name} | ${String(r.detail).replace(/\|/g, '\\|')} |`).join('\n')).join('\n\n') + '\n';
  fs.writeFileSync(path.join(OUT, 'TEST-REPORT.md'), md);
  fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify(results, null, 1));
  console.log(`\n${ok}/${results.length} passed`);
  for (const r of results.filter(r => !r.ok)) console.log('FAIL', r.area, '-', r.name, ':', r.detail);
})().catch(async e => { console.error(e); try { await browser.close(); } catch (e2) { } process.exit(1); });
function BD_money(v) { return '$' + Math.round(v).toLocaleString('en-US'); }
