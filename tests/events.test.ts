import { afterAll, beforeEach, describe, expect, it } from "vitest";
import {
  asUser,
  consumeOnce,
  defineConsumer,
  publish,
  registerSubscriptions,
  relayOnce,
  replayEvents,
  retryDelivery,
  setEntitlement,
  withTx,
  type Consumer,
} from "@a2z/core-sdk";
import { awardEstimate, createEstimate } from "@a2z/mod-bidally";
import { buildConsumers } from "@a2z/worker";
import { db, fakeHttp, fakeTokens, hasDb, resetDb, seed, type Seed } from "./helpers.js";

const LINES = [
  { description: "Plastic laminate base cabinets", csiSection: "12 32 00", qty: 42, unit: "lf", unitCostCents: 38500 },
  { description: "Solid surface countertop", csiSection: "12 36 00", qty: 37.5, unit: "lf", unitCostCents: 21000 },
  { description: "Wood veneer wall panels", csiSection: "06 42 00", qty: 310, unit: "sf", unitCostCents: 4250 },
];
// 42*385 + 37.5*210 + 310*42.50 = 16170 + 7875 + 13175 = $37,220.00
const EXPECTED_TOTAL_CENTS = 3_722_000;

async function awardForCompanyA(s: Seed, number = "E-2026-114") {
  return asUser(db, s.userA, async (tx) => {
    const estimateId = await createEstimate(tx, {
      companyId: s.companyA,
      projectId: s.projectA,
      number,
      title: "Riverside Medical Center casework",
      customerContactId: s.customerA,
      lines: LINES,
    });
    const r = await awardEstimate(tx, { companyId: s.companyA, estimateId, actor: { type: "user", id: s.userA } });
    return { estimateId, ...r };
  });
}

async function connectQuickBooksAndDropbox(companyId: string) {
  await db.query(
    `insert into core.connections (company_id, provider, external_account_id, nango_connection_id, settings) values
       ($1, 'quickbooks_online', '9341450000001', 'nango-qbo-1', '{"environment":"sandbox","default_item_id":"1"}'),
       ($1, 'dropbox', null, 'nango-dbx-1', '{}')`,
    [companyId],
  );
}

/** Run the bus until nothing is left to do (like the worker loop). */
async function drain(consumers: Consumer[], opts = {}) {
  for (let i = 0; i < 10; i++) {
    let work = await relayOnce(db);
    for (const c of consumers) {
      const r = await consumeOnce(db, c, opts);
      work += r.done + r.retried + r.dead;
    }
    if (!work) return;
  }
}

describe.skipIf(!hasDb)("event bus: estimate awarded -> ERP job -> QuickBooks + Dropbox", () => {
  let s: Seed;
  beforeEach(async () => {
    await resetDb();
    s = await seed();
  });
  afterAll(async () => {
    await db?.end();
  });

  it("runs the whole flow automatically, with no retyping", async () => {
    const { http, calls } = fakeHttp();
    const consumers = buildConsumers({ tokens: fakeTokens, http });
    await registerSubscriptions(db, consumers);
    await withTx(db, async (tx) => {
      await setEntitlement(tx, s.companyA, "bidally", true);
      await setEntitlement(tx, s.companyA, "erp", true);
    });
    await connectQuickBooksAndDropbox(s.companyA);

    const { estimateId, totalCents } = await awardForCompanyA(s);
    expect(totalCents).toBe(EXPECTED_TOTAL_CENTS);
    await drain(consumers);

    // ERP opened the job with a budget line per estimate line.
    const job = (await db.query(`select * from erp.jobs where estimate_id = $1`, [estimateId])).rows[0];
    expect(job).toMatchObject({ number: "J-2026-114", budget_cents: EXPECTED_TOTAL_CENTS, company_id: s.companyA });
    const lines = await db.query(`select budget_cents from erp.budget_lines where job_id = $1 order by position`, [job.id]);
    expect(lines.rows.map((r) => r.budget_cents)).toEqual([1_617_000, 787_500, 1_317_500]);

    // QuickBooks: customer once (reused), estimate, and the job as a sub-customer.
    const qbo = calls.filter((c) => c.url.includes("quickbooks"));
    expect(qbo.map((c) => c.url.split("/").pop()!.split("?")[0])).toEqual(["customer", "estimate", "customer"]);
    expect(qbo.every((c) => c.url.includes("requestid="))).toBe(true);
    const estimateBody = qbo[1]!.body as any;
    expect(estimateBody.Line).toHaveLength(3);
    expect(estimateBody.Line[1]).toMatchObject({ Amount: 7875, SalesItemLineDetail: { Qty: 37.5, UnitPrice: 210 } });
    expect((qbo[2]!.body as any).ParentRef).toEqual({ value: "100" });

    // Dropbox: standard job folder.
    const dbx = calls.find((c) => c.url.includes("create_folder_batch"))!;
    expect((dbx.body as any).paths).toEqual([
      "/A2Z/Turner Construction/J-2026-114 Riverside Medical Center casework",
      "/A2Z/Turner Construction/J-2026-114 Riverside Medical Center casework/Drawings",
      "/A2Z/Turner Construction/J-2026-114 Riverside Medical Center casework/Estimate",
      "/A2Z/Turner Construction/J-2026-114 Riverside Medical Center casework/Submittals",
      "/A2Z/Turner Construction/J-2026-114 Riverside Medical Center casework/Production",
      "/A2Z/Turner Construction/J-2026-114 Riverside Medical Center casework/Closeout",
    ]);

    // ID map and sync log record what moved.
    const ids = await db.query(`select entity_type, external_id from core.id_map where company_id = $1 order by entity_type`, [s.companyA]);
    expect(ids.rows.map((r) => r.entity_type)).toEqual(["customer", "estimate", "job", "job_folder"]);
    const log = await db.query(`select system, status from core.sync_log where company_id = $1 and status = 'ok'`, [s.companyA]);
    expect(log.rowCount).toBe(3);

    // The customer sees the sync log through RLS; the other company sees nothing.
    const seenByA = await asUser(db, s.userA, (tx) => tx.query("select 1 from core.sync_log"));
    const seenByB = await asUser(db, s.userB, (tx) => tx.query("select 1 from core.sync_log"));
    expect(seenByA.rowCount).toBe(3);
    expect(seenByB.rowCount).toBe(0);
  });

  it("does not route to the ERP when the company hasn't switched the ERP on", async () => {
    const { http } = fakeHttp();
    const consumers = buildConsumers({ tokens: fakeTokens, http });
    await registerSubscriptions(db, consumers);
    await withTx(db, (tx) => setEntitlement(tx, s.companyA, "bidally", true)); // no ERP

    await awardForCompanyA(s);
    await drain(consumers);

    const erpDeliveries = await db.query(`select 1 from core.deliveries where subscriber = 'erp'`);
    expect(erpDeliveries.rowCount).toBe(0);
    expect((await db.query("select 1 from erp.jobs")).rowCount).toBe(0);
    // QuickBooks is not connected, so its consumer received the event but did nothing.
    const qbo = await db.query(`select status from core.deliveries where subscriber = 'connector:quickbooks_online'`);
    expect(qbo.rows).toEqual([{ status: "done" }]);
  });

  it("is idempotent: repeated and replayed deliveries create one job", async () => {
    const consumers = buildConsumers({ tokens: fakeTokens, http: fakeHttp().http });
    await registerSubscriptions(db, consumers);
    await withTx(db, (tx) => setEntitlement(tx, s.companyA, "erp", true));
    await awardForCompanyA(s);
    await drain(consumers);

    const replayed = await replayEvents(db, {
      subscriber: "erp",
      companyId: s.companyA,
      eventType: "bidally.estimate.awarded",
      since: new Date(0),
    });
    expect(replayed).toBe(1);
    await drain(consumers);
    expect((await db.query("select 1 from erp.jobs")).rowCount).toBe(1);
  });

  it("retries with backoff, dead-letters, and recovers through the retry button", async () => {
    let failing = true;
    const flaky = defineConsumer({
      subscriber: "test:flaky",
      product: null,
      handlers: {
        "bidally.estimate.awarded": async () => {
          if (failing) throw new Error("QuickBooks is down");
        },
      },
    });
    await registerSubscriptions(db, [flaky]);
    await awardForCompanyA(s);
    await relayOnce(db);

    const opts = { backoffSeconds: [0, 0], maxAttempts: 3 };
    expect(await consumeOnce(db, flaky, opts)).toEqual({ done: 0, retried: 1, dead: 0 });
    expect(await consumeOnce(db, flaky, opts)).toEqual({ done: 0, retried: 1, dead: 0 });
    expect(await consumeOnce(db, flaky, opts)).toEqual({ done: 0, retried: 0, dead: 1 });

    const dead = (await db.query(`select id, attempts, last_error from core.deliveries where subscriber = 'test:flaky'`)).rows[0];
    expect(dead).toMatchObject({ attempts: 3, last_error: "QuickBooks is down" });
    const errors = await db.query(`select message from core.sync_log where system = 'test:flaky' order by id`);
    expect(errors.rows.at(-1)!.message).toMatch(/^Gave up after attempt 3/);

    failing = false;
    await retryDelivery(db, dead.id);
    expect(await consumeOnce(db, flaky, opts)).toEqual({ done: 1, retried: 0, dead: 0 });
  });

  it("keeps events for one entity in order while an earlier one is retrying", async () => {
    const seen: string[] = [];
    let failFirst = true;
    const ordered = defineConsumer({
      subscriber: "test:ordered",
      product: null,
      handlers: {
        "field.install.progressed": async ({ event }) => {
          if (failFirst && event.payload.percent_complete === 25) throw new Error("temporary");
          seen.push(String(event.payload.percent_complete));
        },
      },
    });
    await registerSubscriptions(db, [ordered]);
    const jobId = "0190f6a0-0000-7000-8000-000000000001";
    await withTx(db, async (tx) => {
      for (const pct of [25, 50]) {
        await publish(tx, {
          companyId: s.companyA,
          type: "field.install.progressed",
          entityId: jobId,
          actor: { type: "user", id: s.userA },
          payload: { job_id: jobId, percent_complete: pct },
        });
      }
    });
    await relayOnce(db);

    // 25% fails and waits an hour; 50% for the same job must not overtake it.
    expect(await consumeOnce(db, ordered, { backoffSeconds: [3600] })).toEqual({ done: 0, retried: 1, dead: 0 });
    expect(await consumeOnce(db, ordered, { backoffSeconds: [3600] })).toEqual({ done: 0, retried: 0, dead: 0 });
    expect(seen).toEqual([]);

    failFirst = false;
    await db.query(`update core.deliveries set next_attempt_at = now() where subscriber = 'test:ordered'`);
    await consumeOnce(db, ordered);
    await consumeOnce(db, ordered);
    expect(seen).toEqual(["25", "50"]);
  });

  it("rejects events that break the contract", async () => {
    await expect(
      withTx(db, (tx) =>
        publish(tx, {
          companyId: s.companyA,
          type: "field.install.progressed",
          entityId: "x",
          actor: { type: "system" },
          payload: { job_id: "0190f6a0-0000-7000-8000-000000000001", percent_complete: 50, typo_field: 1 } as any,
        }),
      ),
    ).rejects.toThrow(/Unrecognized key/);
    await expect(
      withTx(db, (tx) =>
        publish(tx, { companyId: s.companyA, type: "made.up.event" as any, entityId: "x", actor: { type: "system" }, payload: {} as any }),
      ),
    ).rejects.toThrow(/Unknown event/);
  });

  it("does not award an estimate twice", async () => {
    const { estimateId } = await awardForCompanyA(s);
    await expect(
      asUser(db, s.userA, (tx) => awardEstimate(tx, { companyId: s.companyA, estimateId, actor: { type: "user", id: s.userA } })),
    ).rejects.toThrow(/cannot be awarded/);
    expect((await db.query("select 1 from core.outbox")).rowCount).toBe(1);
  });
});
