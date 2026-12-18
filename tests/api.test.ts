import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApiServer } from "@a2z/api";
import { consumeOnce, createApiKey, registerSubscriptions, relayOnce, revokeApiKey, setEntitlement, withTx } from "@a2z/core-sdk";
import { buildConsumers } from "@a2z/worker";
import { db, fakeHttp, fakeTokens, hasDb, resetDb, seed, type Seed } from "./helpers.js";

// What the Bidally app sends when a bid is marked Won.
const WON = {
  bid: { id: "bi_k3x9a2", number: "B-2026-002", name: "Riverside Medical Center - millwork", location: "Austin, TX", client: { company: "Turner Construction", contact: "Pat Lee", email: "pat@turner.example" } },
  estimate: { version: 2, currency: "USD", lines: [
    { code: "06", description: "06 Wood, Plastics and Composites", cents: 12_450_000 },
    { code: "12", description: "12 Furnishings", cents: 6_300_000 },
  ] },
};

describe.skipIf(!hasDb)("public API: Bidally won bid -> ERP job", () => {
  let s: Seed, server: Server, base: string, keyA: string, keyB: string, keyAId: string;
  const consumers = buildConsumers({ tokens: fakeTokens, http: fakeHttp().http });
  const call = (path: string, key?: string, body?: unknown) =>
    fetch(base + path, { method: body ? "POST" : "GET", headers: { ...(key ? { authorization: `Bearer ${key}` } : {}), "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  const drain = async () => { for (let i = 0; i < 6; i++) { let w = await relayOnce(db); for (const c of consumers) { const r = await consumeOnce(db, c); w += r.done + r.retried + r.dead; } if (!w) return; } };

  beforeAll(async () => {
    server = createApiServer(db);
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(async () => { await new Promise((r) => server?.close(r)); await db?.end(); });
  beforeEach(async () => {
    await resetDb();
    s = await seed();
    await registerSubscriptions(db, consumers);
    await withTx(db, async (tx) => { await setEntitlement(tx, s.companyA, "bidally", true); await setEntitlement(tx, s.companyA, "erp", true); });
    const a = await createApiKey(db, { companyId: s.companyA, name: "Bidally desktop", scopes: ["bidally:write"] });
    keyA = a.key; keyAId = a.id;
    keyB = (await createApiKey(db, { companyId: s.companyB, name: "Bidally desktop", scopes: ["bidally:write"] })).key;
  });

  it("checks the key and names the company", async () => {
    expect((await call("/v1/ping")).status).toBe(401);
    expect((await call("/v1/ping", keyA.slice(0, -3) + "xxx")).status).toBe(401);
    expect((await call("/v1/ping", "a2z_not-a-key")).status).toBe(401);
    const r = await call("/v1/ping", keyA);
    expect(await r.json()).toMatchObject({ ok: true, company: { id: s.companyA, name: "Acme Millwork" }, products: ["bidally", "erp"] });
    // Only the hash is stored.
    const row = (await db.query("select secret_hash from core.api_keys where id = $1", [keyAId])).rows[0];
    expect(keyA).not.toContain(row.secret_hash);
    expect(row.secret_hash).toHaveLength(64);
  });

  it("turns a won bid into a customer, project, estimate and ERP job", async () => {
    const r = await call("/v1/bidally/won-bids", keyA, WON);
    expect(r.status).toBe(201);
    const body = await r.json();
    expect(body).toMatchObject({ estimate_number: "B-2026-002", total_cents: 18_750_000, already_received: false, erp_enabled: true, job: null });

    await drain();
    const st = await (await call("/v1/bidally/won-bids/bi_k3x9a2", keyA)).json();
    expect(st.job).toEqual({ number: "J-2026-002", status: "open", budget_cents: 18_750_000 });

    const lines = await db.query("select csi_section, description, budget_cents from erp.budget_lines order by position");
    expect(lines.rows).toEqual([
      { csi_section: "06", description: "06 Wood, Plastics and Composites", budget_cents: 12_450_000 },
      { csi_section: "12", description: "12 Furnishings", budget_cents: 6_300_000 },
    ]);
    // The existing customer was matched by name, not duplicated; the project was made and marked awarded.
    expect((await db.query("select 1 from core.contacts where company_id = $1", [s.companyA])).rowCount).toBe(1);
    const proj = (await db.query("select name, status, customer_contact_id from core.projects where number = 'B-2026-002'")).rows[0];
    expect(proj).toEqual({ name: "Riverside Medical Center - millwork", status: "awarded", customer_contact_id: s.customerA });
    expect((await db.query("select action from core.audit_log where company_id = $1", [s.companyA])).rows).toEqual([{ action: "bidally.won_bid.received" }]);
  });

  it("never opens a second job when the same bid is sent again, even at the same moment", async () => {
    const [a, b] = await Promise.all([call("/v1/bidally/won-bids", keyA, WON), call("/v1/bidally/won-bids", keyA, WON)]);
    expect([a.status, b.status].sort()).toEqual([200, 201]);
    await drain();
    const again = await call("/v1/bidally/won-bids", keyA, { ...WON, estimate: { ...WON.estimate, lines: [{ description: "changed", cents: 1 }] } });
    expect(again.status).toBe(200);
    expect(await again.json()).toMatchObject({ already_received: true, total_cents: 18_750_000, job: { number: "J-2026-002" } });
    expect((await db.query("select 1 from erp.jobs")).rowCount).toBe(1);
    expect((await db.query("select 1 from bidally.estimates")).rowCount).toBe(1);
    expect((await db.query("select 1 from core.outbox where type = 'bidally.estimate.awarded'")).rowCount).toBe(1);
  });

  it("keeps companies apart: the key decides the company", async () => {
    await call("/v1/bidally/won-bids", keyA, WON);
    expect((await call("/v1/bidally/won-bids/bi_k3x9a2", keyB)).status).toBe(404);
    // Company B sends a bid with the same id: it lands in B, and B has no ERP switched on.
    const r = await (await call("/v1/bidally/won-bids", keyB, WON)).json();
    expect(r).toMatchObject({ already_received: false, erp_enabled: false, job: null });
    await drain();
    const jobs = await db.query("select company_id from erp.jobs");
    expect(jobs.rows).toEqual([{ company_id: s.companyA }]);
    expect((await db.query("select company_id from bidally.estimates order by company_id")).rowCount).toBe(2);
  });

  it("refuses bad requests, missing scope and revoked keys, and leaves nothing behind", async () => {
    const bad = await call("/v1/bidally/won-bids", keyA, { bid: { id: "x", name: "No lines" }, estimate: { lines: [] } });
    expect(bad.status).toBe(400);
    expect((await bad.json()).error.code).toBe("invalid_request");
    expect((await call("/v1/bidally/won-bids", keyA, { ...WON, estimate: { lines: [{ description: "neg", cents: -5 }] } })).status).toBe(400);
    expect((await fetch(base + "/v1/bidally/won-bids", { method: "POST", headers: { authorization: `Bearer ${keyA}` }, body: "{not json" })).status).toBe(400);
    expect((await fetch(base + "/v1/bidally/won-bids", { method: "POST", headers: { authorization: `Bearer ${keyA}` }, body: "x".repeat(1_100_000) })).status).toBe(413);

    const readOnly = (await createApiKey(db, { companyId: s.companyA, name: "read only", scopes: [] })).key;
    expect((await call("/v1/bidally/won-bids", readOnly, WON)).status).toBe(403);
    await revokeApiKey(db, keyAId);
    expect((await call("/v1/bidally/won-bids", keyA, WON)).status).toBe(401);

    expect((await db.query("select 1 from bidally.estimates")).rowCount).toBe(0);
    expect((await db.query("select 1 from core.outbox")).rowCount).toBe(0);
    expect((await call("/nope", keyA)).status).toBe(404);
  });
});
