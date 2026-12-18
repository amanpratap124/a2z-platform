import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { addFileVersion, asUser, asWorker, withTx } from "@a2z/core-sdk";
import { db, hasDb, resetDb, seed, type Seed } from "./helpers.js";

describe.skipIf(!hasDb)("company isolation (row-level security)", () => {
  let s: Seed;
  beforeEach(async () => {
    await resetDb();
    s = await seed();
  });
  afterAll(async () => {
    await db?.end();
  });

  it("a user sees only their own company's projects", async () => {
    const seenByA = await asUser(db, s.userA, (tx) => tx.query("select number from core.projects order by number"));
    expect(seenByA.rows.map((r) => r.number)).toEqual(["P-114"]);
    const seenByB = await asUser(db, s.userB, (tx) => tx.query("select number from core.projects"));
    expect(seenByB.rows.map((r) => r.number)).toEqual(["P-900"]);
  });

  it("a user cannot write into another company", async () => {
    await expect(
      asUser(db, s.userA, (tx) =>
        tx.query(`insert into core.projects (company_id, number, name) values ($1, 'X-1', 'Sneaky')`, [s.companyB]),
      ),
    ).rejects.toThrow(/row-level security/);
  });

  it("a viewer can read but not write", async () => {
    const rows = await asUser(db, s.viewerA, (tx) => tx.query("select 1 from core.projects"));
    expect(rows.rowCount).toBe(1);
    await expect(
      asUser(db, s.viewerA, (tx) =>
        tx.query(`insert into core.projects (company_id, number, name) values ($1, 'V-1', 'Viewer job')`, [s.companyA]),
      ),
    ).rejects.toThrow(/row-level security/);
  });

  it("the worker role is scoped to one company per transaction", async () => {
    await withTx(db, async (tx) => {
      const visible = await asWorker(tx, s.companyA, () => tx.query("select company_id from core.projects"));
      expect(visible.rows.every((r) => r.company_id === s.companyA)).toBe(true);
      expect(visible.rowCount).toBe(1);
    });
    await expect(
      withTx(db, (tx) =>
        asWorker(tx, s.companyA, () =>
          tx.query(`insert into core.projects (company_id, number, name) values ($1, 'W-1', 'Cross-company')`, [s.companyB]),
        ),
      ),
    ).rejects.toThrow(/row-level security/);
  });

  it("users cannot read entitlements of other companies or change their own", async () => {
    await db.query(`insert into core.entitlements (company_id, product) values ($1, 'erp'), ($2, 'erp')`, [s.companyA, s.companyB]);
    const seen = await asUser(db, s.userA, (tx) => tx.query("select company_id from core.entitlements"));
    expect(seen.rows).toEqual([{ company_id: s.companyA }]);
    await expect(
      asUser(db, s.userA, (tx) => tx.query("update core.entitlements set enabled = false where company_id = $1", [s.companyA])),
    ).rejects.toThrow(/permission denied/);
  });

  it("the audit log is append-only", async () => {
    await db.query(`insert into core.audit_log (company_id, actor_type, action) values ($1, 'system', 'test')`, [s.companyA]);
    await expect(db.query("update core.audit_log set action = 'changed'")).rejects.toThrow(/append-only/);
    await expect(db.query("delete from core.audit_log")).rejects.toThrow(/append-only/);
  });

  it("file versions are numbered from 1 and storage paths must start with the company id", async () => {
    const { rows } = await db.query<{ id: string }>(
      `insert into core.files (company_id, name, kind) values ($1, 'A-201 Casework.pdf', 'sheet') returning id`,
      [s.companyA],
    );
    const fileId = rows[0]!.id;
    const v1 = await withTx(db, (tx) =>
      addFileVersion(tx, { companyId: s.companyA, fileId, filename: "A-201 Casework.pdf", sha256: "abc", sizeBytes: 10, mime: "application/pdf" }),
    );
    expect(v1.version).toBe(1);
    expect(v1.path.startsWith(`${s.companyA}/`)).toBe(true);
    const v2 = await withTx(db, (tx) =>
      addFileVersion(tx, { companyId: s.companyA, fileId, filename: "A-201 Casework rev1.pdf", sha256: "def", sizeBytes: 11, mime: "application/pdf" }),
    );
    expect(v2.version).toBe(2);
    await expect(
      db.query(
        `insert into core.file_versions (file_id, company_id, version, storage_path, sha256, size_bytes, mime)
         values ($1, $2, 9, $3, 'x', 1, 'application/pdf')`,
        [fileId, s.companyA, `${s.companyB}/stolen.pdf`],
      ),
    ).rejects.toThrow(/check constraint/);
  });
});
