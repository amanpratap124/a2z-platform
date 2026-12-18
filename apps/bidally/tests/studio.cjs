// GStudio end to end: two people on two "computers" (separate browser profiles) work on one drawing.
// Needs the app served on 8790 and a Studio server:  node electron/studio_server.cjs --port 37219 --data /tmp/studio-data
// Run:  node tests/studio.cjs      -> results appended to tests/output/STUDIO-REPORT.md
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const tk = require('./testkey.cjs');
const BASE = process.env.BD_URL || 'http://localhost:8790/', STUDIO = process.env.BD_STUDIO || 'http://localhost:37219';
const FIX = path.join(__dirname, 'fixtures'), OUT = path.join(__dirname, 'output');
fs.mkdirSync(OUT, { recursive: true });
const results = [];
const assert = (c, m) => { if (!c) throw new Error(m); };
async function test(name, fn) { const t0 = Date.now(); try { const d = await fn(); results.push({ name, ok: true, d: d || '' }); process.stdout.write('.'); } catch (e) { results.push({ name, ok: false, d: String(e.message).split('\n')[0] }); process.stdout.write('F'); if (process.env.BD_STACK) console.log(e.stack); } }
async function waitFor(p, fn, arg, ms = 20000, what = '') { const t0 = Date.now(); while (Date.now() - t0 < ms) { try { if (await p.evaluate(fn, arg)) return; } catch (e) { } await p.waitForTimeout(150); } throw new Error('timed out: ' + what); }

async function person(browser, cfg, who) {
  const ctx = await browser.newContext({ viewport: { width: 1500, height: 940 } });
  await ctx.route('**/license_config.js', r => r.fulfill({ contentType: 'text/javascript', body: cfg }));
  const lic = await tk.issue({ name: who.name, email: who.email });
  const p = await ctx.newPage();
  p.errs = []; p.on('pageerror', e => p.errs.push(e.message));
  await p.goto(BASE + 'index.html');
  await p.waitForSelector('.gate form');
  await p.fill('input[name=email]', lic.payload.email); await p.fill('textarea[name=key]', lic.key); await p.click('.gate button.primary');
  await p.waitForSelector('.shell');
  await waitFor(p, () => BD.engine.GP && BD.engine.GP.app, null, 90000, 'engine');
  await p.evaluate(n => { BD.engine.GP.settings.set('author', n); }, who.name);
  return p;
}

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const cfg = await tk.configScript();
  const host = await person(browser, cfg, { name: 'Aman (host)', email: 'aman@a2zmillwork.com' });
  const guest = await person(browser, cfg, { name: 'Priya (India office)', email: 'priya@a2zmillwork.com' });
  let invite, bidId, condP, condD;

  await test('Host: bid with drawings and conditions, a wall measured', async () => {
    const b64 = fs.readFileSync(path.join(FIX, 'Riverside CD Set.pdf')).toString('base64');
    bidId = await host.evaluate(async b64 => {
      const bid = await BD.db.put('bids', { number: 'B-2026-001', name: 'Riverside Medical Office TI', client: { company: 'Keystone Builders' }, status: 'bidding', dates: {}, checklist: [], trades: [], gonogo: {} });
      await BD.views.addFiles(bid, [{ name: 'Riverside CD Set.pdf', bytes: BD.unb64(b64) }], null);
      for (let i = 0; i < 300 && BD.db.all('jobs', j => j.status === 'queued' || j.status === 'running').length; i++) await BD.sleep(150);
      await BD.views.condFromTemplate(bid, 'Drywall & Framing', BD.ref.COND_TEMPLATES['Drywall & Framing'][0]);
      await BD.views.condFromTemplate(bid, 'Doors, Frames & Hardware', BD.ref.COND_TEMPLATES['Doors, Frames & Hardware'][0]);
      return bid.id;
    }, b64);
    await host.goto(BASE + `index.html#/bid/${bidId}/takeoff`);
    await waitFor(host, () => BD.engine.session && BD.engine.GP.app.docs.length, null, 30000, 'takeoff');
    [condP, condD] = await host.evaluate(id => BD.db.by('conditions', 'bidId', id).sort((a, b) => a.order - b.order).map(c => c.id), bidId);
    const q = await host.evaluate(async id => {
      const c = BD.db.get('conditions', id); BD.engine.useCondition(c);
      const GP = BD.engine.GP; BD.engine.session.doc.addMarkup(GP.annotations.create('m_poly', 0, { pts: [[288, 1188], [504, 1188], [504, 1368]] }));
      for (let i = 0; i < 40 && !BD.calc.condQty(c).qty; i++) await BD.sleep(150);
      BD.engine.useCondition(null);
      return BD.calc.condQty(c).qty;
    }, condP);
    assert(Math.abs(q - 22) < 0.3, 'qty ' + q);
    return `22 LF of Partition A measured`;
  });
  await test('Host: the GStudio button starts a session on the Studio server and gives an invitation', async () => {
    await host.click('.bidhead [data-act="gstudio"]'); await host.waitForSelector('.st-start');
    await host.selectOption('.st-start select[name="where"]', 'other');
    await host.fill('.st-start input[name="address"]', STUDIO);
    await host.click('.st-start button.primary');
    await host.waitForSelector('.st-inv', { timeout: 30000 });
    invite = await host.inputValue('.st-inv');
    assert(/guava-studio:http/.test(invite), invite);
    assert(await host.locator('.studio-btn.live').count(), 'header shows live');
    await host.screenshot({ path: path.join(OUT, 'studio-host.png') });
    return invite.split('\n').pop();
  });
  await test('Guest (another computer): GStudio > Join with the invitation; the bid, drawing and conditions arrive', async () => {
    await guest.click('.topbar [data-act="studio"]'); await guest.waitForSelector('.st-join');
    await guest.fill('.st-join textarea', invite); await guest.click('.st-join button.primary');
    await waitFor(guest, () => BD.engine.studio() && BD.engine.session && /takeoff/.test(location.hash), null, 40000, 'joined');
    await guest.waitForTimeout(1500);
    const r = await guest.evaluate(([p, d]) => ({ conds: BD.db.all('conditions').map(c => c.id), qty: BD.db.get('conditions', p) && BD.calc.condQty(BD.db.get('conditions', p)).qty, h: BD.db.get('conditions', p) && BD.db.get('conditions', p).height, bids: BD.db.all('bids').length }), [condP, condD]);
    assert(r.conds.includes(condP) && r.conds.includes(condD), 'conditions ' + r.conds);
    assert(Math.abs(r.qty - 22) < 0.3 && r.h === 10, 'qty/height ' + JSON.stringify(r));
    return `guest has both conditions (same ids), Partition A 22 LF, height 10'`;
  });
  await test('Guest counts doors; they appear on the host and the host\'s quantities update live', async () => {
    await guest.evaluate(async d => {
      const c = BD.db.get('conditions', d); BD.engine.useCondition(c);
      const GP = BD.engine.GP, doc = BD.engine.session.doc;
      for (const x of [396, 648, 900]) doc.addMarkup(GP.annotations.create('m_count', 0, { pts: [[x, 1365]] }));
      BD.engine.useCondition(null);
    }, condD);
    await waitFor(host, d => BD.calc.condQty(BD.db.get('conditions', d)).qty === 3, condD, 15000, 'host sees 3 doors');
    const tag = await host.evaluate(d => BD.engine.session.doc.allMarkups().filter(m => (m.props.custom || {}).bd_cond === d).map(m => m.props.group), condD);
    return `host now counts 3 doors made by the guest (${tag[0]})`;
  });
  await test('Host adds a condition mid-session and measures; the guest receives the new condition and its quantity', async () => {
    const nc = await host.evaluate(async id => {
      const bid = BD.db.get('bids', id);
      const c = await BD.views.condFromTemplate(bid, 'Acoustical Ceilings', BD.ref.COND_TEMPLATES['Acoustical Ceilings'][0]);
      BD.engine.useCondition(c);
      BD.engine.session.doc.addMarkup(BD.engine.GP.annotations.create('m_area', 0, { pts: [[513, 1188], [801, 1188], [801, 1368], [513, 1368]] }));
      BD.engine.useCondition(null);
      return c.id;
    }, bidId);
    await waitFor(guest, id => BD.db.get('conditions', id) && Math.abs(BD.calc.condQty(BD.db.get('conditions', id)).qty - 160) < 2, nc, 15000, 'guest gets ACT 160 SF');
    const g = await guest.evaluate(id => BD.db.get('conditions', id), nc);
    return `guest made "${g.name}" (${g.type}) from the shared measurement: 160 SF`;
  });
  await test('Properties changes travel too: the guest thickens the wall; the host sees it', async () => {
    await guest.evaluate(async p => { const c = BD.db.get('conditions', p); c.width = 7; BD.engine.restyle(c); }, condP);
    await waitFor(host, p => BD.engine.session.doc.allMarkups().filter(m => (m.props.custom || {}).bd_cond === p).every(m => m.props.width === 7), condP, 15000, 'width on host');
    return 'wall drawn 7 pt on both screens';
  });
  await test('Both see each other in the session; the guest leaves, the host ends it; each keeps the takeoff', async () => {
    await host.click('.topbar [data-act="studio"]'); await host.waitForSelector('.st-people li');
    await waitFor(host, () => document.querySelectorAll('.st-people li').length >= 2, null, 10000, 'two people listed');
    const names = await host.locator('.st-people').innerText();
    assert(/Priya/.test(names) && /Aman/.test(names), names);
    await host.screenshot({ path: path.join(OUT, 'studio-people.png') });
    await guest.evaluate(() => BD.engine.leaveStudio(false));
    await host.evaluate(() => BD.engine.leaveStudio(true));
    await host.waitForTimeout(3000);
    const h = await host.evaluate(() => BD.db.all('measures', m => !m.superseded).length), g = await guest.evaluate(() => BD.db.all('measures', m => !m.superseded).length);
    assert(h === 5 && g === 5, `host ${h}, guest ${g}`);
    return `${h} measurements kept on each computer after the session`;
  });
  const errs = host.errs.concat(guest.errs);
  if (errs.length) results.push({ name: 'No page errors', ok: false, d: errs.join(' | ') });
  await browser.close();
  const ok = results.filter(r => r.ok).length;
  const md = `\n## GStudio (two computers, one Studio server)\n\n| | Test | Result |\n|---|---|---|\n` + results.map(r => `| ${r.ok ? 'PASS' : '**FAIL**'} | ${r.name} | ${String(r.d).replace(/\|/g, '\\|').replace(/\n/g, ' ')} |`).join('\n') + '\n';
  fs.writeFileSync(path.join(OUT, 'STUDIO-REPORT.md'), md);
  console.log(`\n${ok}/${results.length} passed`);
  results.filter(r => !r.ok).forEach(r => console.log('FAIL', r.name, ':', r.d));
})().catch(e => { console.error(e); process.exit(1); });
