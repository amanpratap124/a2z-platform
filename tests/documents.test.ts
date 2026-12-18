import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { PDFDocument, StandardFonts } from "pdf-lib";
import {
  asUser,
  asWorker,
  createProject,
  deleteMarkups,
  exportSheetsExchange,
  listMarkups,
  listSheets,
  readTitleBlock,
  saveMarkups,
  scaleFactor,
  setStage,
  sheetHistory,
  withTx,
  type Tx,
} from "@a2z/core-sdk";
import { ingestPdf, isPdf, readPdfPages } from "@a2z/worker/ingest";
import { db, hasDb, resetDb, seed, type Seed } from "./helpers.js";

const actor = { type: "user" as const, id: "tester" };

/** A drawing set: each sheet has a title block in the bottom-right corner, like a real CD set. */
async function drawingSet(sheets: { number: string; title: string; rev?: string; scale?: string }[]): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  for (const s of sheets) {
    const page = pdf.addPage([2592, 1728]); // 36" x 24" ARCH D
    page.drawText("GENERAL NOTES: VERIFY ALL DIMENSIONS IN FIELD", { x: 72, y: 1600, size: 14, font });
    page.drawText("A2Z MILLWORK - RIVERSIDE MEDICAL", { x: 2200, y: 300, size: 12, font });
    page.drawText(s.title, { x: 2200, y: 220, size: 14, font });
    if (s.scale) page.drawText(`SCALE: ${s.scale}`, { x: 2200, y: 180, size: 10, font });
    if (s.rev) page.drawText(`REV ${s.rev}`, { x: 2200, y: 140, size: 10, font });
    page.drawText(s.number, { x: 2400, y: 80, size: 36, font: bold });
  }
  return pdf.save();
}

describe("title block reading (no database)", () => {
  it("finds number, title, revision and scale in the bottom-right corner", () => {
    const tb = readTitleBlock(
      [
        { str: "SEE 5/A-501", x: 300, y: 400, size: 10 },
        { str: "INTERIOR ELEVATIONS", x: 2200, y: 1500, size: 14 },
        { str: "SCALE: 1/4\" = 1'-0\"", x: 2200, y: 1540, size: 10 },
        { str: "REV 2", x: 2200, y: 1580, size: 10 },
        { str: "A201", x: 2400, y: 1640, size: 36 },
      ],
      2592,
      1728,
    );
    expect(tb).toEqual({ number: "A-201", title: "INTERIOR ELEVATIONS", rev: "2", discipline: "A", scale: "1/4\" = 1'-0\"" });
  });

  it("turns architectural scales into feet per PDF point", () => {
    expect(scaleFactor("1/4\" = 1'-0\"")).toBeCloseTo(4 / 72, 6);
    expect(scaleFactor("3\" = 1'-0\"")).toBeCloseTo(1 / 216, 6);
    expect(scaleFactor("1 1/2\" = 1'-0\"")).toBeCloseTo(1 / 108, 6);
    expect(scaleFactor("NTS")).toBeNull();
  });

  it("reads a real PDF's pages", async () => {
    const bytes = await drawingSet([
      { number: "A-101", title: "FLOOR PLAN", scale: "1/4\" = 1'-0\"" },
      { number: "A-501", title: "MILLWORK DETAILS", rev: "1" },
    ]);
    expect(isPdf(bytes)).toBe(true);
    const pages = await readPdfPages(bytes);
    expect(pages.map((p) => [p.page, p.number, p.title, p.rev])).toEqual([
      [0, "A-101", "FLOOR PLAN", ""],
      [1, "A-501", "MILLWORK DETAILS", "1"],
    ]);
    expect(pages[0]!.scale).toBe("1/4\" = 1'-0\"");
    expect(pages[0]!.widthPt).toBe(2592);
  });
});

describe.skipIf(!hasDb)("Document Hub", () => {
  let s: Seed;
  beforeEach(async () => {
    await resetDb();
    s = await seed();
    await db.query("update core.companies set project_code_prefix = 'A2Z' where id = $1", [s.companyA]);
  });
  afterAll(async () => {
    await db?.end();
  });

  const asA = <T>(fn: (tx: Tx) => Promise<T>) => withTx(db, (tx) => asWorker(tx, s.companyA, () => fn(tx)));

  it("gives each new project the next project code, per company and year", async () => {
    const year = new Date().getFullYear();
    const a = await asA((tx) => createProject(tx, { companyId: s.companyA, name: "Hilltop Dental", source: "email", actor }));
    const b = await asA((tx) => createProject(tx, { companyId: s.companyA, name: "Mercy Clinic", actor }));
    const c = await withTx(db, (tx) => asWorker(tx, s.companyB, () => createProject(tx, { companyId: s.companyB, name: "Beta HQ", actor })));
    expect([a.code, b.code, c.code]).toEqual([`A2Z-${year}-001`, `A2Z-${year}-002`, `P-${year}-001`]);
    const ev = await db.query("select type, payload from core.outbox where type = 'core.project.created' order by id");
    expect(ev.rows[0].payload).toMatchObject({ code: `A2Z-${year}-001`, source: "email" });
  });

  it("an upload becomes the sheet register; an addendum revises sheets and carries markups forward", async () => {
    const project = await asA((tx) => createProject(tx, { companyId: s.companyA, name: "Riverside Medical", actor }));
    const cd = await drawingSet([
      { number: "A-101", title: "FLOOR PLAN", scale: "1/4\" = 1'-0\"" },
      { number: "A-201", title: "INTERIOR ELEVATIONS" },
    ]);
    const first = await asA((tx) => ingestPdf(tx, { companyId: s.companyA, projectId: project.id, fileName: "CD Set.pdf", bytes: cd, actor }));
    expect(first.pages).toBe(2);
    expect(first.added.map((a) => a.number)).toEqual(["A-101", "A-201"]);

    // Bidally takes off a countertop run; Guava PDF clouds something. Same sheet, two layers.
    const sheets1 = await asA((tx) => listSheets(tx, project.id));
    const a101 = sheets1.find((x) => x.number === "A-101")!;
    expect(a101.scale?.factor).toBeCloseTo(4 / 72, 6);
    const saved = await asA((tx) =>
      saveMarkups(tx, {
        companyId: s.companyA,
        revisionId: a101.revision_id!,
        source: "bidally",
        markups: [
          { kind: "m_length", layer: "Takeoff", geometry: { points: [[100, 200], [388, 200]] }, measure: { value: 16, unit: "ft" }, group: "Base cabinet" },
          { kind: "cloud", layer: "Review", text: "Verify filler at column" },
          { kind: "" },
        ],
      }),
    );
    expect(saved.saved).toHaveLength(2);
    expect(saved.skipped).toEqual([{ index: 2, reason: "kind is missing" }]);
    const takeoffOnly = await asA((tx) => listMarkups(tx, a101.revision_id!, { layers: ["Takeoff"] }));
    expect(takeoffOnly.map((m) => m.data.group)).toEqual(["Base cabinet"]);

    // Addendum 1 re-issues A-101 and adds A-501.
    const add1 = await drawingSet([
      { number: "A-101", title: "FLOOR PLAN", rev: "1" },
      { number: "A-501", title: "MILLWORK DETAILS" },
    ]);
    const second = await asA((tx) => ingestPdf(tx, { companyId: s.companyA, projectId: project.id, fileName: "Addendum 1.pdf", bytes: add1, actor }));
    expect(second.added.map((a) => a.number)).toEqual(["A-501"]);
    expect(second.revised).toMatchObject([{ number: "A-101", markupsCarried: 2 }]);

    const sheets2 = await asA((tx) => listSheets(tx, project.id));
    expect(sheets2.map((x) => x.number)).toEqual(["A-101", "A-201", "A-501"]);
    const a101b = sheets2.find((x) => x.number === "A-101")!;
    expect(a101b.rev).toBe("1");
    expect(a101b.open_checks).toBe(2);
    const history = await asA((tx) => sheetHistory(tx, a101b.id));
    expect(history.map((h) => h.status)).toEqual(["current", "superseded"]);

    // The old revision's markups are untouched; the new ones wait for a check.
    expect(await asA((tx) => listMarkups(tx, a101.revision_id!))).toHaveLength(2);
    const carried = await asA((tx) => listMarkups(tx, a101b.revision_id!));
    expect(carried.every((m) => m.review === "check")).toBe(true);

    const ev = await db.query("select payload from core.outbox where type = 'core.sheets.revised' order by id");
    expect(ev.rows).toHaveLength(2);
    expect(ev.rows[1].payload.revised[0]).toMatchObject({ number: "A-101", markups_carried: 2 });

    const gpx = await asA((tx) => exportSheetsExchange(tx, project.id));
    expect(gpx).toMatchObject({ gpx: 1, kind: "sheets", project: { number: project.code } });
    expect(gpx.sheets.filter((x) => x.number === "A-101").map((x) => x.current)).toEqual([false, true]); // oldest first
  });

  it("stage gates: field-verified sheets release only when nothing is left to check", async () => {
    const project = await asA((tx) => createProject(tx, { companyId: s.companyA, name: "Hilltop Dental", actor }));
    const bytes = await drawingSet([{ number: "SD-1", title: "RECEPTION DESK" }]);
    await asA((tx) => ingestPdf(tx, { companyId: s.companyA, projectId: project.id, fileName: "Shop drawings.pdf", bytes, actor }));
    let sd1 = (await asA((tx) => listSheets(tx, project.id)))[0]!;
    await asA((tx) => saveMarkups(tx, { companyId: s.companyA, revisionId: sd1.revision_id!, source: "field", markups: [{ kind: "m_length", layer: "Field dims", text: "8'-4 1/16\"" }] }));

    await expect(asA((tx) => setStage(tx, { companyId: s.companyA, revisionId: sd1.revision_id!, to: "released", actor }))).rejects.toThrow(/can't go from issued to released/);
    await asA((tx) => setStage(tx, { companyId: s.companyA, revisionId: sd1.revision_id!, to: "afm", actor }));

    // The approved set is re-uploaded with field dims drawn in: the field markup is carried and must be checked.
    const fv = await drawingSet([{ number: "SD-1", title: "RECEPTION DESK", rev: "FV" }]);
    await asA((tx) => ingestPdf(tx, { companyId: s.companyA, projectId: project.id, fileName: "Shop drawings FV.pdf", bytes: fv, stage: "fv", actor }));
    sd1 = (await asA((tx) => listSheets(tx, project.id)))[0]!;
    expect(sd1.stage).toBe("fv");
    await expect(asA((tx) => setStage(tx, { companyId: s.companyA, revisionId: sd1.revision_id!, to: "released", actor }))).rejects.toThrow(/1 markup\(s\) to check/);

    const [m] = await asA((tx) => listMarkups(tx, sd1.revision_id!));
    const stale = await asA((tx) => saveMarkups(tx, { companyId: s.companyA, revisionId: sd1.revision_id!, source: "field", markups: [{ id: m!.id, version: 99, kind: "m_length" }] }));
    expect(stale.skipped[0]?.reason).toMatch(/someone else/);
    await asA((tx) => saveMarkups(tx, { companyId: s.companyA, revisionId: sd1.revision_id!, source: "field", markups: [{ id: m!.id, version: m!.version, kind: "m_length", text: "8'-4 1/16\" verified" }] }));
    await asA((tx) => setStage(tx, { companyId: s.companyA, revisionId: sd1.revision_id!, to: "released", actor }));
    sd1 = (await asA((tx) => listSheets(tx, project.id)))[0]!;
    expect(sd1.stage).toBe("released");
    expect(await asA((tx) => deleteMarkups(tx, sd1.revision_id!, [m!.id, "not-a-uuid"]))).toBe(1);
    expect(await asA((tx) => listMarkups(tx, sd1.revision_id!))).toEqual([]);
  });

  it("another company can't see or write a project's sheets and markups", async () => {
    const project = await asA((tx) => createProject(tx, { companyId: s.companyA, name: "Riverside Medical", actor }));
    const bytes = await drawingSet([{ number: "A-101", title: "FLOOR PLAN" }]);
    await asA((tx) => ingestPdf(tx, { companyId: s.companyA, projectId: project.id, fileName: "CD.pdf", bytes, actor }));
    const rev = (await asA((tx) => listSheets(tx, project.id)))[0]!.revision_id!;
    await asA((tx) => saveMarkups(tx, { companyId: s.companyA, revisionId: rev, source: "guava", markups: [{ kind: "cloud" }] }));

    const seenByB = await asUser(db, s.userB, (tx) => tx.query("select count(*)::int as n from core.markups"));
    expect(seenByB.rows[0].n).toBe(0);
    expect(await asUser(db, s.userB, (tx) => listSheets(tx, project.id))).toEqual([]);
    await expect(
      asUser(db, s.userB, (tx) => tx.query("insert into core.markups (company_id, sheet_revision_id, source, kind, data) values ($1, $2, 'guava', 'cloud', '{}')", [s.companyA, rev])),
    ).rejects.toThrow(/row-level security/);
    // A member of the company reads them as themselves.
    expect(await asUser(db, s.userA, (tx) => listMarkups(tx, rev))).toHaveLength(1);
  });
});
