import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { randomBytes } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { crc32, deflateRawSync } from "node:zlib";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { createApiServer } from "@a2z/api";
import { decryptSecret, encryptSecret, expandDownloads, pdfsInZip, planRoomOf, PlanRoomLoginError, type PlanRoomSite } from "@a2z/connectors";
import { asUser, DiskBlobStore, JwtVerifier, signDevToken } from "@a2z/core-sdk";
import { runPlanRoomFetchOnce } from "@a2z/worker/planroom";
import { db, hasDb, resetDb, seed, type Seed } from "./helpers.js";

const KEY = randomBytes(32).toString("base64");
const SECRET = "test-secret-for-jwt-signing-only-0123456789";
const LINK = "https://app.planhub.com/#/project/12345/files";

async function sheetPdf(numbers: string[]): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.HelveticaBold);
  for (const n of numbers) pdf.addPage([2592, 1728]).drawText(n, { x: 2400, y: 80, size: 36, font });
  return pdf.save();
}

/** A small zip writer, enough to stand in for PlanHub's "Download All". */
function zip(files: { name: string; bytes: Uint8Array; store?: boolean }[]): Uint8Array {
  const local: Buffer[] = [], central: Buffer[] = [];
  let off = 0;
  for (const f of files) {
    const name = Buffer.from(f.name), data = f.store ? Buffer.from(f.bytes) : deflateRawSync(f.bytes), crc = crc32(f.bytes);
    const h = Buffer.alloc(30);
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(f.store ? 0 : 8, 8);
    h.writeUInt32LE(crc, 14); h.writeUInt32LE(data.length, 18); h.writeUInt32LE(f.bytes.length, 22); h.writeUInt16LE(name.length, 26);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(f.store ? 0 : 8, 10);
    c.writeUInt32LE(crc, 16); c.writeUInt32LE(data.length, 20); c.writeUInt32LE(f.bytes.length, 24); c.writeUInt16LE(name.length, 28); c.writeUInt32LE(off, 42);
    local.push(h, name, data); central.push(c, name);
    off += 30 + name.length + data.length;
  }
  const cd = Buffer.concat(central), e = Buffer.alloc(22);
  e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(files.length, 8); e.writeUInt16LE(files.length, 10); e.writeUInt32LE(cd.length, 12); e.writeUInt32LE(off, 16);
  return new Uint8Array(Buffer.concat([...local, cd, e]));
}

describe("plan rooms: links, stored passwords, zipped plan sets", () => {
  it("knows PlanHub links and nothing else", () => {
    expect(planRoomOf(LINK)).toBe("planhub");
    expect(planRoomOf("https://planhubprojects.com/x")).toBe(null);
    expect(planRoomOf("https://links.planhubprojects.com/ls/click?x")).toBe("planhub");
    expect(planRoomOf("http://app.planhub.com/")).toBe(null);
    expect(planRoomOf("https://planhub.com.evil.example/")).toBe(null);
    expect(planRoomOf("not a url")).toBe(null);
  });

  it("encrypts the password so the database never holds it in the clear", () => {
    const blob = encryptSecret("hunter2-pass", KEY);
    expect(blob.toString("utf8")).not.toContain("hunter2");
    expect(decryptSecret(blob, KEY)).toBe("hunter2-pass");
    expect(() => decryptSecret(blob, randomBytes(32).toString("base64"))).toThrow();
    const bad = Buffer.from(blob); bad[bad.length - 1]! ^= 1;
    expect(() => decryptSecret(bad, KEY)).toThrow();
    expect(() => encryptSecret("x", "short")).toThrow(/32 bytes/);
  });

  it("opens a zipped plan set: PDFs only, folders flattened, same names kept apart", async () => {
    const a = await sheetPdf(["A-101"]);
    const files = pdfsInZip(zip([
      { name: "Plans/Arch/Drawings.pdf", bytes: a },
      { name: "Plans/Interiors/Drawings.pdf", bytes: a, store: true },
      { name: "__MACOSX/Plans/._Drawings.pdf", bytes: new Uint8Array([1, 2]) },
      { name: "Plans/readme.txt", bytes: new TextEncoder().encode("hi") },
    ]));
    expect(files.map((f) => f.name)).toEqual(["Drawings.pdf", "Drawings (2).pdf"]);
    expect(Buffer.from(files[0]!.bytes).equals(Buffer.from(a))).toBe(true);
    expect(Buffer.from(files[1]!.bytes).equals(Buffer.from(a))).toBe(true);
    expect(expandDownloads([{ name: "set.zip", bytes: zip([{ name: "x.pdf", bytes: a }]) }, { name: "Spec.pdf", bytes: a }, { name: "bid form.xlsx", bytes: new Uint8Array([0, 1]) }]).map((f) => f.name)).toEqual(["x.pdf", "Spec.pdf"]);
    expect(() => pdfsInZip(new Uint8Array(40))).toThrow(/not a zip/);
  });
});

describe.skipIf(!hasDb)("plan rooms: sign in once, plan sets land in the Document Hub", () => {
  let s: Seed, server: Server, base: string, dir: string, tokenA: string, tokenB: string, store: DiskBlobStore;
  const call = async (path: string, token: string, init: { method?: string; body?: unknown } = {}) => {
    const r = await fetch(base + path, {
      method: init.method ?? (init.body !== undefined ? "POST" : "GET"),
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    });
    return { status: r.status, json: await r.json() };
  };
  /** Stands in for PlanHub's website. */
  const site = (impl: PlanRoomSite["fetchFiles"]): PlanRoomSite => ({ provider: "planhub", fetchFiles: impl });

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), "a2z-store-"));
    store = new DiskBlobStore(dir);
    server = createApiServer(db, { store, jwt: new JwtVerifier({ secret: SECRET }), planRoomKey: KEY });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(async () => {
    await new Promise((r) => server?.close(r));
    await db?.end();
    await rm(dir, { recursive: true, force: true });
  });
  beforeEach(async () => {
    await resetDb();
    s = await seed();
    tokenA = signDevToken(s.userA, "estimator@acme.example", SECRET);
    tokenB = signDevToken(s.userB, "pm@beta.example", SECRET);
  });

  it("stores the PlanHub login encrypted and never hands the secret back", async () => {
    const put = await call("/v1/plan-rooms/planhub/login", tokenA, { method: "PUT", body: { username: "est@acme.example", password: "pw-123" } });
    expect(put.json).toMatchObject({ ok: true });
    const list = await call("/v1/plan-rooms", tokenA);
    expect(list.json).toMatchObject({ enabled: true, logins: [{ provider: "planhub", username: "est@acme.example" }] });
    expect(JSON.stringify(list.json)).not.toContain("secret");
    // members can't read the encrypted column at all, and company B sees nothing of A's
    await expect(asUser(db, s.userA, (tx) => tx.query("select secret from core.plan_room_logins"))).rejects.toThrow(/permission denied/);
    expect((await call("/v1/plan-rooms", tokenB)).json.logins).toEqual([]);
    const raw = (await db.query<{ secret: Buffer }>("select secret from core.plan_room_logins")).rows[0]!.secret;
    expect(raw.toString("utf8")).not.toContain("pw-123");
    expect(decryptSecret(raw, KEY)).toBe("pw-123");
    // viewers can't change it; disconnect removes it
    expect((await call("/v1/plan-rooms/planhub/login", signDevToken(s.viewerA, "", SECRET), { method: "PUT", body: { username: "x", password: "y" } })).status).toBeGreaterThanOrEqual(400);
    expect((await call("/v1/plan-rooms/planhub/login", tokenA, { method: "DELETE" })).status).toBe(200);
    expect((await call("/v1/plan-rooms", tokenA)).json.logins).toEqual([]);
  });

  it("queues a fetch, downloads the zipped set as you, and files every PDF as sheets", async () => {
    expect((await call(`/v1/projects/${s.projectA}/plan-room-fetches`, tokenA, { body: { url: LINK } })).json.error.code).toBe("no_login");
    await call("/v1/plan-rooms/planhub/login", tokenA, { method: "PUT", body: { username: "est@acme.example", password: "pw-123" } });
    expect((await call(`/v1/projects/${s.projectA}/plan-room-fetches`, tokenA, { body: { url: "https://example.com/plans" } })).status).toBe(400);
    const q = await call(`/v1/projects/${s.projectA}/plan-room-fetches`, tokenA, { body: { url: LINK } });
    expect(q.status).toBe(202);
    expect((await call(`/v1/projects/${s.projectA}/plan-room-fetches`, tokenA, { body: { url: LINK } })).json.id).toBe(q.json.id); // not queued twice
    expect((await call(`/v1/projects/${s.projectA}/plan-room-fetches`, tokenB, { body: { url: LINK } })).status).toBe(404); // not B's project

    const seen: unknown[] = [];
    const set = zip([{ name: "Morton Ranch/A-Arch.pdf", bytes: await sheetPdf(["A-101", "A-501"]) }, { name: "Morton Ranch/Specs.pdf", bytes: await sheetPdf(["SPEC-1"]) }]);
    const deps = { store, secretKey: KEY, sites: [site(async (login, url) => { seen.push(login, url); return [{ name: "Morton Ranch.zip", bytes: set }]; })] };
    expect(await runPlanRoomFetchOnce(db, deps)).toBe(true);
    expect(seen).toEqual([{ username: "est@acme.example", password: "pw-123" }, LINK]);
    expect(await runPlanRoomFetchOnce(db, deps)).toBe(false); // nothing left

    const f = (await call(`/v1/projects/${s.projectA}/plan-room-fetches`, tokenA)).json.fetches[0];
    expect(f).toMatchObject({ status: "done", attempts: 1, message: "2 of 2 files added" });
    expect(f.files.map((x: { name: string }) => x.name)).toEqual(["A-Arch.pdf", "Specs.pdf"]);
    const sheets = (await db.query<{ number: string }>("select number from core.sheets where project_id = $1 order by number", [s.projectA])).rows.map((r) => r.number);
    expect(sheets).toEqual(["A-101", "A-501", "Specs #1"]); // a page with no sheet number is named after its file
    const kinds = (await db.query<{ name: string; kind: string }>("select name, kind from core.files where project_id = $1 order by name", [s.projectA])).rows;
    expect(kinds).toEqual([{ name: "A-Arch.pdf", kind: "drawing_set" }, { name: "Specs.pdf", kind: "spec" }]);
    expect((await db.query("select last_ok_at from core.plan_room_logins")).rows[0].last_ok_at).not.toBeNull();
  });

  it("a wrong password fails at once and says so; a site hiccup is retried, then given up", async () => {
    await call("/v1/plan-rooms/planhub/login", tokenA, { method: "PUT", body: { username: "est@acme.example", password: "old" } });
    await call(`/v1/projects/${s.projectA}/plan-room-fetches`, tokenA, { body: { url: LINK } });
    await runPlanRoomFetchOnce(db, { store, secretKey: KEY, sites: [site(async () => { throw new PlanRoomLoginError("PlanHub didn't accept the user name or password"); })] });
    let f = (await call(`/v1/projects/${s.projectA}/plan-room-fetches`, tokenA)).json.fetches[0];
    expect(f).toMatchObject({ status: "failed", attempts: 1, message: "PlanHub didn't accept the user name or password" });
    expect((await call("/v1/plan-rooms", tokenA)).json.logins[0].last_error).toMatch(/didn't accept/);

    await call(`/v1/projects/${s.projectA}/plan-room-fetches`, tokenA, { body: { url: LINK + "?x=2" } });
    const flaky = { store, secretKey: KEY, maxAttempts: 2, sites: [site(async () => { throw new Error("Timeout 60000ms exceeded"); })] };
    await runPlanRoomFetchOnce(db, flaky);
    f = (await call(`/v1/projects/${s.projectA}/plan-room-fetches`, tokenA)).json.fetches[0];
    expect(f).toMatchObject({ status: "pending", attempts: 1 });
    await runPlanRoomFetchOnce(db, flaky);
    f = (await call(`/v1/projects/${s.projectA}/plan-room-fetches`, tokenA)).json.fetches[0];
    expect(f).toMatchObject({ status: "failed", attempts: 2, message: "Timeout 60000ms exceeded" });
  });
});
