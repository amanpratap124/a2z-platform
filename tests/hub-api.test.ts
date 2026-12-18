import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { createApiServer } from "@a2z/api";
import { createApiKey, DiskBlobStore, JwtVerifier, signDevToken } from "@a2z/core-sdk";
import { db, hasDb, resetDb, seed, type Seed } from "./helpers.js";

const SECRET = "test-secret-for-jwt-signing-only-0123456789";

async function sheetPdf(numbers: string[]): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.HelveticaBold);
  for (const n of numbers) pdf.addPage([2592, 1728]).drawText(n, { x: 2400, y: 80, size: 36, font });
  return pdf.save();
}

describe.skipIf(!hasDb)("Document Hub API (web app and desktop apps)", () => {
  let s: Seed, server: Server, base: string, dir: string, tokenA: string, tokenB: string;
  const call = async (path: string, token: string | undefined, init: { method?: string; body?: unknown; bytes?: Uint8Array; headers?: Record<string, string> } = {}) => {
    const r = await fetch(base + path, {
      method: init.method ?? (init.body !== undefined || init.bytes ? "POST" : "GET"),
      headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(init.bytes ? { "content-type": "application/pdf" } : { "content-type": "application/json" }), ...init.headers },
      body: init.bytes ?? (init.body !== undefined ? JSON.stringify(init.body) : undefined),
    });
    const type = r.headers.get("content-type") ?? "";
    return { status: r.status, json: type.includes("json") ? await r.json() : null, bytes: type.includes("pdf") ? new Uint8Array(await r.arrayBuffer()) : null };
  };

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), "a2z-store-"));
    server = createApiServer(db, { store: new DiskBlobStore(dir), jwt: new JwtVerifier({ secret: SECRET }), devLogin: { secret: SECRET } });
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

  it("refuses requests without a valid sign-in", async () => {
    expect((await call("/v1/projects", undefined)).status).toBe(401);
    expect((await call("/v1/projects", signDevToken(s.userA, "", "wrong-secret"))).status).toBe(401);
    expect((await call("/v1/projects", signDevToken(s.userA, "", SECRET, -10))).status).toBe(401); // expired
  });

  it("dev login only for existing members", async () => {
    const ok = await call("/v1/dev/login", undefined, { body: { user_id: s.userA } });
    expect(ok.status).toBe(200);
    expect((await call("/v1/me", ok.json.access_token)).json.companies).toMatchObject([{ id: s.companyA, name: "Acme Millwork", role: "member" }]);
    expect((await call("/v1/dev/login", undefined, { body: { user_id: "00000000-0000-7000-8000-000000000000" } })).status).toBe(403);
  });

  it("project -> upload -> sheet register -> markups -> stages, end to end", async () => {
    const created = await call("/v1/projects", tokenA, { body: { name: "Riverside Medical Office TI", source: "email" } });
    expect(created.status).toBe(201);
    expect(created.json.code).toMatch(/^P-\d{4}-001$/);
    const pid = created.json.id;

    const up = await call(`/v1/projects/${pid}/files`, tokenA, { bytes: await sheetPdf(["A-101", "A-201"]), headers: { "x-file-name": "CD%20Set.pdf" } });
    expect(up.status).toBe(201);
    expect(up.json).toMatchObject({ version: 1, pages: 2, added: ["A-101", "A-201"], revised: [] });
    expect((await call(`/v1/projects/${pid}/files`, tokenA, { bytes: new TextEncoder().encode("hello") })).status).toBe(415);

    const proj = await call(`/v1/projects/${pid}`, tokenA);
    expect(proj.json.files).toMatchObject([{ name: "CD Set.pdf", current_version: 1 }]);
    const a101 = proj.json.sheets.find((x: { number: string }) => x.number === "A-101");

    // The PDF comes back byte for byte from the one stored copy.
    const pdf = await call(`/v1/files/${a101.file_id}/versions/${a101.file_version}`, tokenA);
    expect(pdf.status).toBe(200);
    expect(pdf.bytes!.byteLength).toBeGreaterThan(500);

    const saved = await call(`/v1/revisions/${a101.revision_id}/markups`, tokenA, { body: { source: "guava", markups: [{ kind: "cloud", layer: "Review", text: "Verify filler" }] } });
    expect(saved.json.saved).toMatchObject([{ index: 0, version: 1 }]);

    // Guava PDF finds each page's sheet revision from the stored file version.
    const pages = await call(`/v1/files/${a101.file_id}/versions/1/pages`, tokenA);
    expect(pages.json).toMatchObject({ file: { name: "CD Set.pdf", version: 1 }, project: { id: pid, code: created.json.code } });
    expect(pages.json.pages.map((p: { page: number; number: string }) => [p.page, p.number])).toEqual([[0, "A-101"], [1, "A-201"]]);
    expect((await call(`/v1/files/${a101.file_id}/versions/9/pages`, tokenA)).status).toBe(404);
    const listed = await call(`/v1/revisions/${a101.revision_id}/markups`, tokenA);
    expect(listed.json.markups).toMatchObject([{ kind: "cloud", layer: "Review", text: "Verify filler", source: "guava", author: "estimator@acme.example", version: 1 }]);

    const bad = await call(`/v1/revisions/${a101.revision_id}/stage`, tokenA, { body: { to: "released" } });
    expect(bad.status).toBe(409);
    expect(bad.json.error.message).toMatch(/can't go from issued to released/);
    expect((await call(`/v1/revisions/${a101.revision_id}/stage`, tokenA, { body: { to: "afm" } })).status).toBe(200);

    // Addendum: same file, version 2, carries the cloud forward for checking.
    const add = await call(`/v1/projects/${pid}/files?file_id=${a101.file_id}`, tokenA, { bytes: await sheetPdf(["A-101"]), headers: { "x-file-name": "CD Set.pdf" } });
    expect(add.json).toMatchObject({ version: 2, added: [], revised: [{ number: "A-101", markups_to_check: 1 }] });
    const hist = await call(`/v1/sheets/${a101.id}/history`, tokenA);
    expect(hist.json.revisions.map((r: { status: string }) => r.status)).toEqual(["current", "superseded"]);

    const gpx = await call(`/v1/projects/${pid}/exchange/sheets`, tokenA);
    expect(gpx.json).toMatchObject({ gpx: 1, kind: "sheets" });
  });

  it("other companies get nothing, viewers can't write, API keys need the scope", async () => {
    const pid = (await call("/v1/projects", tokenA, { body: { name: "Riverside" } })).json.id;
    await call(`/v1/projects/${pid}/files`, tokenA, { bytes: await sheetPdf(["A-101"]) });
    const sheet = (await call(`/v1/projects/${pid}`, tokenA)).json.sheets[0];

    expect((await call(`/v1/projects/${pid}`, tokenB)).status).toBe(404);
    expect((await call("/v1/projects", tokenB)).json.projects.map((p: { name: string }) => p.name)).toEqual(["Beta Office"]);
    expect((await call(`/v1/revisions/${sheet.revision_id}/markups`, tokenB)).status).toBe(404);
    expect((await call(`/v1/files/${sheet.file_id}/versions/1`, tokenB)).status).toBe(404);
    expect((await call(`/v1/revisions/${sheet.revision_id}/markups`, tokenB, { body: { source: "guava", markups: [{ kind: "cloud" }] } })).status).toBe(404);

    const viewer = signDevToken(s.viewerA, "", SECRET);
    expect((await call(`/v1/projects/${pid}`, viewer)).status).toBe(200);
    expect((await call(`/v1/revisions/${sheet.revision_id}/markups`, viewer, { body: { source: "guava", markups: [{ kind: "cloud" }] } })).status).toBe(403);

    const readKey = (await createApiKey(db, { companyId: s.companyA, name: "Guava desktop", scopes: ["documents:read"] })).key;
    expect((await call(`/v1/projects/${pid}`, readKey)).status).toBe(200);
    expect((await call(`/v1/revisions/${sheet.revision_id}/markups`, readKey, { body: { source: "guava", markups: [{ kind: "cloud" }] } })).status).toBe(403);
    const writeKey = (await createApiKey(db, { companyId: s.companyA, name: "Guava desktop", scopes: ["documents:write"] })).key;
    expect((await call(`/v1/revisions/${sheet.revision_id}/markups`, writeKey, { body: { source: "guava", markups: [{ kind: "cloud" }] } })).status).toBe(200);
  });
});
