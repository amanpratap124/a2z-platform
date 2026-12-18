// Bidally <-> A2Z ERP, end to end against a REAL suite (API + database + worker), no simulation.
// Started by the suite's  scripts/e2e-bidally.sh , which sets:
//   BD_URL       where this app is served        A2Z_API_URL  the suite's API
//   A2Z_API_KEY  a key for the test company      A2Z_COMPANY  that company's name
const { chromium } = require('playwright');
const tk = require('./testkey.cjs');
const BASE = process.env.BD_URL || 'http://localhost:8790/';
const API = process.env.A2Z_API_URL, KEY = process.env.A2Z_API_KEY, COMPANY = process.env.A2Z_COMPANY || '';
const results = [];
let p;
const ev = (fn, a) => p.evaluate(fn, a);
const sleep = ms => p.waitForTimeout(ms);
function assert(c, m) { if (!c) throw new Error(m); }
async function waitFor(fn, arg, ms = 20000, what) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { try { const v = await p.evaluate(fn, arg); if (v) return v; } catch (e) { } await sleep(150); }
  throw new Error('timed out waiting for ' + what);
}
async function test(name, fn) {
  try { const d = await fn(); results.push({ name, ok: true, detail: d == null ? '' : String(d) }); }
  catch (e) { results.push({ name, ok: false, detail: String(e.message || e).split('\n')[0].slice(0, 400) }); await ev(() => document.querySelectorAll('.modal-back,.menu,.drawer').forEach(m => m.remove())).catch(() => { }); }
  const r = results[results.length - 1];
  console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name}${r.detail ? '  ->  ' + r.detail : ''}`);
}

(async () => {
  if (!API || !KEY) { console.error('A2Z_API_URL and A2Z_API_KEY are required'); process.exit(2); }
  const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const ctx = await browser.newContext({ viewport: { width: 1500, height: 940 } });
  const cfg = await tk.configScript(), lic = await tk.issue();
  await ctx.route('**/license_config.js', r => r.fulfill({ contentType: 'text/javascript', body: cfg }));
  p = await ctx.newPage();
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  let bidId, total;

  await test('Sign in and make a bid with a priced estimate', async () => {
    await p.goto(BASE + 'index.html'); await p.waitForSelector('.gate form', { timeout: 20000 });
    await p.fill('input[name=email]', lic.payload.email); await p.fill('textarea[name=key]', lic.key); await p.click('.gate button.primary');
    await p.waitForSelector('.shell', { timeout: 20000 });
    await p.click('.topbar [data-act="newbid"]');
    await p.fill('#f_name', 'Riverside Medical Office TI'); await p.fill('#f_company', 'Keystone Builders Inc.'); await p.fill('#f_contact', 'Dana Ruiz'); await p.fill('#f_email', 'dana@keystone.example'); await p.fill('#f_location', 'Austin, TX');
    await p.click('.modal-foot .btn.primary'); await p.waitForSelector('.bidhead h1');
    bidId = await ev(() => BD.currentRoute().parts[1]);
    total = await ev(async id => {
      const bid = BD.db.get('bids', id), e = await BD.views.ensureEstimate(bid);
      e.lines.push({ id: 'l1', group: '06', desc: 'Plastic laminate casework', unit: 'LF', qty: 42, sub: 385 }, { id: 'l2', group: '06', desc: 'Wood veneer wall panels', unit: 'SF', qty: 310, sub: 42.5 }, { id: 'l3', group: '12', desc: 'Solid surface countertops', unit: 'LF', qty: 37.5, sub: 210 });
      await BD.db.put('estimates', e);
      return BD.calc.estimate(e).total;
    }, bidId);
    assert(total > 37220, 'estimate total ' + total);
    return `${await ev(id => BD.db.get('bids', id).number, bidId)}, estimate $${total.toFixed(2)} with markups`;
  });

  await test('Apps lists the A2Z ERP; a wrong key is refused', async () => {
    await p.goto(BASE + 'index.html#/apps'); await p.waitForSelector('.app-grid');
    const names = await p.locator('.app-card b').allInnerTexts();
    assert(names.join() === 'Outlook,Teams,SharePoint,QuickBooks,A2Z ERP', names.join());
    await p.click('.app-card[data-app="erp"]'); await p.waitForSelector('[data-form="erp"]');
    await p.fill('[name="url"]', API); await p.fill('[name="key"]', KEY.slice(0, -4) + 'zzzz'); await p.click('[data-act="eon"]');
    await p.waitForSelector('.toast', { timeout: 10000 });
    const msg = await p.locator('.toast').last().innerText();
    assert(/wrong or revoked/i.test(msg), 'toast: ' + msg);
    assert(!(await ev(() => BD.apps.erp.connected())), 'connected with a wrong key');
    return msg;
  });

  await test('Connect with the address and key: the ERP answers with the company name', async () => {
    await p.waitForSelector('[data-form="erp"]');
    await p.fill('[name="url"]', API); await p.fill('[name="key"]', KEY); await p.click('[data-act="eon"]');
    await waitFor(() => BD.apps.erp.connected(), null, 10000, 'ERP connection');
    const c = await ev(() => BD.apps.erp.config());
    assert(c.company === COMPANY, 'company ' + c.company);
    assert(c.products.includes('erp'), 'products ' + c.products);
    await p.waitForSelector('.app-conn.on');
    return `Connected to ${c.company}`;
  });

  await test('Marking the bid Won sends it; the ERP opens the job with the same total', async () => {
    await p.goto(BASE + `index.html#/bid/${bidId}/overview`); await p.waitForSelector('.bidhead [data-act="status"]');
    await p.click('.bidhead [data-act="status"]'); await p.click('.menu button:has-text("Won")');
    await p.waitForSelector('.modal-foot .btn.primary'); await p.click('.modal-foot .btn.primary');
    const erp = await waitFor(id => { const b = BD.db.get('bids', id); return b.erp && b.erp.job && b.erp; }, bidId, 20000, 'the ERP job');
    assert(erp.job.budget_cents === Math.round(total * 100), `job budget ${erp.job.budget_cents} vs bid ${Math.round(total * 100)}`);
    assert(/^J-\d{4}-\d{3}$/.test(erp.job.number), 'job number ' + erp.job.number);
    const log = await ev(id => BD.db.by('activity', 'bidId', id).map(a => a.text), bidId);
    assert(log.some(t => /Sent to the ERP/.test(t)) && log.some(t => /ERP opened job/.test(t)), log.join(' | '));
    return `job ${erp.job.number}, budget $${(erp.job.budget_cents / 100).toFixed(2)}`;
  });

  await test('Sending the same bid again does not make a second job', async () => {
    const r = await ev(async id => { const x = await BD.apps.erp.sendWon(BD.db.get('bids', id)); return { first: x.first, job: x.job && x.job.number }; }, bidId);
    assert(r.first === false && r.job, JSON.stringify(r));
    await p.click('.bidhead [data-act="apps"]');
    const label = await p.locator('.menu button:has-text("ERP job")').innerText();
    await p.keyboard.press('Escape');
    return `already received; the bid's Apps menu shows "${label.trim()}"`;
  });

  await test('The connection and the sent bid are still there after a restart', async () => {
    await p.goto(BASE + 'index.html#/apps/erp'); await p.reload(); await p.waitForSelector('.app-conn.on', { timeout: 20000 });
    const row = await p.locator('.tbl tbody tr').first().innerText();
    assert(/J-\d{4}-\d{3}/.test(row), row);
    assert(!errs.length, 'page errors: ' + errs.join(' | '));
    return row.replace(/\s+/g, ' ');
  });

  await browser.close();
  const bad = results.filter(r => !r.ok).length;
  console.log(`\n${results.length - bad} of ${results.length} passed`);
  process.exit(bad ? 1 : 0);
})();
