// Live walkthrough of Phase 0. Run with: pnpm demo
// Outside systems (QuickBooks, Dropbox) are simulated; everything else is real.
import { newId } from "@a2z/contracts";
import { asUser, consumeOnce, createPool, registerSubscriptions, relayOnce, retryDelivery, setEntitlement, withTx } from "@a2z/core-sdk";
import type { HttpClient } from "@a2z/connectors";
import { awardEstimate, createEstimate } from "@a2z/mod-bidally";
import { buildConsumers } from "@a2z/worker";

const db = createPool();
const usd = (cents: number) => `$${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: 2 })}`;
const step = (n: number, title: string) => console.log(`\n━━ Step ${n}: ${title}`);

// Simulated QuickBooks / Dropbox. `quickbooksDown` lets us show a failure and recovery.
let quickbooksDown = false;
let nextId = 100;
const http: HttpClient = async (req) => {
  if (req.url.includes("quickbooks")) {
    if (quickbooksDown) return { status: 503, json: { error: "Service unavailable" } };
    const kind = req.url.split("/").pop()!.split("?")[0]!;
    const body = req.body as any;
    console.log(`   → QuickBooks: create ${kind} "${body.DisplayName ?? "estimate " + body.DocNumber}"${body.ParentRef ? " (under customer " + body.ParentRef.value + ")" : ""}`);
    return { status: 200, json: { [kind === "estimate" ? "Estimate" : "Customer"]: { Id: String(nextId++) } } };
  }
  for (const p of (req.body as any).paths) console.log(`   → Dropbox: create folder ${p}`);
  return { status: 200, json: {} };
};
const consumers = buildConsumers({ tokens: { accessToken: async () => "demo" }, http });

async function runWorker(opts = {}) {
  for (let i = 0; i < 10; i++) {
    let work = await relayOnce(db);
    for (const c of consumers) {
      const r = await consumeOnce(db, c, opts);
      work += r.done + r.retried + r.dead;
    }
    if (!work) return;
  }
}

// ---------------------------------------------------------------- setup
const acme = newId(), beta = newId(), aman = newId(), betaUser = newId(), gc = newId(), project = newId();
await db.query(`insert into core.companies (id, name) values ($1, 'Acme Millwork'), ($2, 'Beta Casework')`, [acme, beta]);
await db.query(`insert into core.memberships (company_id, user_id, role) values ($1, $3, 'member'), ($2, $4, 'member')`, [acme, beta, aman, betaUser]);
await db.query(`insert into core.contacts (id, company_id, kind, name) values ($1, $2, 'gc', 'Turner Construction')`, [gc, acme]);
await db.query(`insert into core.projects (id, company_id, number, name, customer_contact_id) values ($1, $2, 'P-114', 'Riverside Medical Center', $3)`, [project, acme, gc]);
await db.query(
  `insert into core.connections (company_id, provider, external_account_id, nango_connection_id, settings) values
     ($1, 'quickbooks_online', '9341450000001', 'demo', '{"default_item_id":"1"}'), ($1, 'dropbox', null, 'demo', '{}')`,
  [acme],
);
await withTx(db, async (tx) => {
  await setEntitlement(tx, acme, "bidally", true);
  await setEntitlement(tx, acme, "erp", true);
});
await registerSubscriptions(db, consumers);

console.log("Setup: Acme Millwork has Bidally + ERP switched on, and has connected QuickBooks and Dropbox once.");
console.log("       Beta Casework is a second, unrelated company on the same system.");

// ---------------------------------------------------------------- 1. estimate + award
step(1, "An estimator at Acme builds an estimate in Bidally and the GC awards it");
const { estimateId, totalCents } = await asUser(db, aman, async (tx) => {
  const estimateId = await createEstimate(tx, {
    companyId: acme, projectId: project, number: "E-2026-114", title: "Riverside Medical Center casework", customerContactId: gc,
    lines: [
      { description: "Plastic laminate base cabinets", csiSection: "12 32 00", qty: 42, unit: "lf", unitCostCents: 38500 },
      { description: "Solid surface countertop", csiSection: "12 36 00", qty: 37.5, unit: "lf", unitCostCents: 21000 },
      { description: "Wood veneer wall panels", csiSection: "06 42 00", qty: 310, unit: "sf", unitCostCents: 4250 },
    ],
  });
  return { estimateId, ...(await awardEstimate(tx, { companyId: acme, estimateId, actor: { type: "user", id: aman } })) };
});
console.log(`   Estimate E-2026-114 awarded, total ${usd(totalCents)}`);
const ev = (await db.query(`select type from core.outbox`)).rows;
console.log(`   Event written in the same transaction: ${ev.map((r) => r.type).join(", ")}`);

// ---------------------------------------------------------------- 2. worker
step(2, "The background worker picks it up. Nobody presses anything");
await runWorker();

// ---------------------------------------------------------------- 3. results
step(3, "What now exists in the ERP");
const job = (await db.query(`select id, number, name, budget_cents from erp.jobs where estimate_id = $1`, [estimateId])).rows[0];
console.log(`   Job ${job.number} "${job.name}", budget ${usd(job.budget_cents)}`);
for (const l of (await db.query(`select description, csi_section, budget_cents from erp.budget_lines where job_id = $1 order by position`, [job.id])).rows) {
  console.log(`     ${l.csi_section}  ${l.description.padEnd(32)} ${usd(l.budget_cents).padStart(12)}`);
}

step(4, "The sync log Acme's staff can read");
for (const r of (await asUser(db, aman, (tx) => tx.query(`select system, status, message from core.sync_log order by id`))).rows) {
  console.log(`   [${r.status}] ${r.system}: ${r.message}`);
}

// ---------------------------------------------------------------- 5. isolation
step(5, "Company isolation: what Beta Casework's user can see of all this");
const seen = await asUser(db, betaUser, async (tx) => ({
  projects: (await tx.query("select 1 from core.projects")).rowCount,
  estimates: (await tx.query("select 1 from bidally.estimates")).rowCount,
  jobs: (await tx.query("select 1 from erp.jobs")).rowCount,
  syncLog: (await tx.query("select 1 from core.sync_log")).rowCount,
}));
console.log(`   Projects: ${seen.projects}, estimates: ${seen.estimates}, jobs: ${seen.jobs}, sync log entries: ${seen.syncLog}`);
try {
  await asUser(db, betaUser, (tx) => tx.query(`update erp.jobs set budget_cents = 0`).then((r) => { if (!r.rowCount) throw new Error("0 rows: the database hid Acme's job from Beta"); }));
} catch (e) {
  console.log(`   Beta tries to change Acme's job budget → ${(e as Error).message}`);
}

// ---------------------------------------------------------------- 6. failure + recovery
step(6, "QuickBooks goes down during a second award");
quickbooksDown = true;
const est2 = await asUser(db, aman, async (tx) => {
  const id = await createEstimate(tx, { companyId: acme, projectId: project, number: "E-2026-115", title: "Riverside lobby desk", customerContactId: gc,
    lines: [{ description: "Reception desk", csiSection: "06 41 00", qty: 1, unit: "ea", unitCostCents: 1_250_000 }] });
  await awardEstimate(tx, { companyId: acme, estimateId: id, actor: { type: "user", id: aman } });
  return id;
});
await runWorker({ backoffSeconds: [0, 0], maxAttempts: 3 });
const job2 = (await db.query(`select number from erp.jobs where estimate_id = $1`, [est2])).rows[0];
console.log(`   ERP still opened job ${job2.number} (one failing connector doesn't block the others)`);
const dead = (await db.query(`select id, subscriber, attempts, last_error from core.deliveries where status = 'dead' order by id`)).rows;
for (const d of dead) console.log(`   Dead-letter list: ${d.subscriber}, gave up after ${d.attempts} attempts — ${d.last_error.slice(0, 60)}`);

step(7, "QuickBooks comes back; someone clicks Retry in the sync log");
quickbooksDown = false;
for (const d of dead) await retryDelivery(db, d.id);
await runWorker();
const left = (await db.query(`select count(*)::int as n from core.deliveries where status <> 'done'`)).rows[0].n;
const jobs = (await db.query(`select count(*)::int as n from erp.jobs`)).rows[0].n;
console.log(`   Deliveries still outstanding: ${left}. Jobs in the ERP: ${jobs} (no duplicates from the retries).`);

await db.end();
