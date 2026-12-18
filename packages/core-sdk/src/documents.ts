import type { Actor } from "@a2z/contracts";
import type { Tx } from "./db.js";
import { publish } from "./events.js";
import { audit } from "./platform.js";
import { disciplineOf, normalizeSheetNumber, scaleFactor } from "./titleblock.js";

/**
 * The Document Hub: one copy of every drawing, one sheet register per project, and every
 * product's markups stored as layers on those sheets. All functions run inside the caller's
 * transaction, under the caller's role (RLS decides what they may see and change).
 */

export type Stage = "issued" | "afm" | "fv" | "released";
export type ProjectSource = "manual" | "email" | "procore" | "buildingconnected" | "other";
export type MarkupSource = "guava" | "bidally" | "submittals" | "field" | "erp" | "core";

export class DocumentRuleError extends Error {
  override name = "DocumentRuleError";
}

// ------------------------------------------------------------------ projects

export interface NewProject {
  companyId: string;
  name: string;
  customerContactId?: string | null;
  source?: ProjectSource;
  sourceRef?: Record<string, unknown>;
  actor: Actor;
}

/** Open a project and give it the company's next project code (e.g. A2Z-2026-014). */
export async function createProject(tx: Tx, p: NewProject): Promise<{ id: string; code: string }> {
  const name = p.name.trim();
  if (!name) throw new DocumentRuleError("A project needs a name");
  const { rows: c } = await tx.query<{ code: string }>("select core.next_project_code($1) as code", [p.companyId]);
  const code = c[0]!.code;
  const source = p.source ?? "manual";
  const { rows } = await tx.query<{ id: string }>(
    `insert into core.projects (company_id, number, code, name, customer_contact_id, source)
     values ($1, $2, $2, $3, $4, $5) returning id`,
    [p.companyId, code, name, p.customerContactId ?? null, JSON.stringify({ kind: source, ...(p.sourceRef ?? {}) })],
  );
  const id = rows[0]!.id;
  await publish(tx, {
    companyId: p.companyId,
    type: "core.project.created",
    entityId: id,
    actor: p.actor,
    payload: { project_id: id, code, name, source },
  });
  await audit(tx, { companyId: p.companyId, actorType: p.actor.type, actorId: p.actor.id, action: "project.create", targetType: "project", targetId: id, detail: { code } });
  return { id, code };
}

// ------------------------------------------------------------------ sheets

export interface PageInfo {
  /** 0-based page index in the file. */
  page: number;
  number?: string;
  title?: string;
  rev?: string;
  scale?: string;
  widthPt?: number;
  heightPt?: number;
}

export interface RegisterPagesInput {
  companyId: string;
  projectId: string;
  fileId: string;
  fileVersion: number;
  /** File name, used to name pages whose sheet number could not be read. */
  fileName: string;
  pages: PageInfo[];
  /** Stage the new revisions start at. An architect's set or addendum is 'issued'. */
  stage?: Stage;
  actor: Actor;
  createdBy?: string | null;
}

export interface RegisterPagesResult {
  added: { sheetId: string; number: string; revisionId: string }[];
  revised: { sheetId: string; number: string; fromRevisionId: string; toRevisionId: string; markupsCarried: number }[];
}

/**
 * Put a file's pages into the project's sheet register. A page whose sheet number is already in
 * the register becomes that sheet's new current revision: the old one is kept (superseded) and its
 * markups are copied forward flagged 'check', so estimating, PM and field all see what needs a look.
 */
export async function registerPages(tx: Tx, input: RegisterPagesInput): Promise<RegisterPagesResult> {
  const out: RegisterPagesResult = { added: [], revised: [] };
  const seen = new Set<string>();
  const base = input.fileName.replace(/\.pdf$/i, "");
  for (const pg of [...input.pages].sort((a, b) => a.page - b.page)) {
    let number = pg.number ? normalizeSheetNumber(pg.number) : "";
    // Two pages in one upload with the same number: keep both, the second gets a page suffix.
    if (!number || seen.has(number)) number = number ? `${number} (p${pg.page + 1})` : `${base} #${pg.page + 1}`;
    seen.add(number);

    const scale = pg.scale ? { label: pg.scale, factor: scaleFactor(pg.scale), unit: "ft" } : null;
    const { rows: existing } = await tx.query<{ id: string; current_revision_id: string | null }>(
      "select id, current_revision_id from core.sheets where project_id = $1 and number = $2 for update",
      [input.projectId, number],
    );

    let sheetId = existing[0]?.id;
    const previous = existing[0]?.current_revision_id ?? null;
    if (!sheetId) {
      const { rows } = await tx.query<{ id: string }>(
        `insert into core.sheets (company_id, project_id, number, title, discipline) values ($1, $2, $3, $4, $5) returning id`,
        [input.companyId, input.projectId, number, pg.title ?? "", disciplineOf(number)],
      );
      sheetId = rows[0]!.id;
    } else if (pg.title) {
      await tx.query("update core.sheets set title = $2 where id = $1", [sheetId, pg.title]);
    }
    if (previous) await tx.query("update core.sheet_revisions set status = 'superseded' where id = $1", [previous]);

    const { rows: rv } = await tx.query<{ id: string }>(
      `insert into core.sheet_revisions (company_id, sheet_id, file_id, file_version, page, rev, stage, scale, width_pt, height_pt, created_by)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) returning id`,
      [
        input.companyId, sheetId, input.fileId, input.fileVersion, pg.page, pg.rev ?? "", input.stage ?? "issued",
        scale ? JSON.stringify(scale) : null, pg.widthPt ?? null, pg.heightPt ?? null, input.createdBy ?? null,
      ],
    );
    const revisionId = rv[0]!.id;
    await tx.query("update core.sheets set current_revision_id = $2 where id = $1", [sheetId, revisionId]);

    if (previous) {
      const carried = await tx.query(
        `insert into core.markups (company_id, sheet_revision_id, source, layer, kind, data, review, carried_from, author)
         select company_id, $2, source, layer, kind, data, 'check', id, author
           from core.markups where sheet_revision_id = $1 and deleted_at is null`,
        [previous, revisionId],
      );
      out.revised.push({ sheetId, number, fromRevisionId: previous, toRevisionId: revisionId, markupsCarried: carried.rowCount ?? 0 });
    } else {
      out.added.push({ sheetId, number, revisionId });
    }
  }

  await publish(tx, {
    companyId: input.companyId,
    type: "core.sheets.revised",
    entityId: input.projectId,
    actor: input.actor,
    payload: {
      project_id: input.projectId,
      file_id: input.fileId,
      file_version: input.fileVersion,
      added: out.added.map((a) => ({ sheet_id: a.sheetId, number: a.number })),
      revised: out.revised.map((r) => ({
        sheet_id: r.sheetId, number: r.number, from_revision_id: r.fromRevisionId, to_revision_id: r.toRevisionId, markups_carried: r.markupsCarried,
      })),
    },
  });
  return out;
}

export interface SheetRow {
  id: string;
  number: string;
  title: string;
  discipline: string;
  revision_id: string | null;
  rev: string | null;
  stage: Stage | null;
  file_id: string | null;
  file_version: number | null;
  page: number | null;
  scale: { label: string; factor: number | null; unit: string } | null;
  open_checks: number;
}

/** The project's sheet register: one row per sheet with its current revision. */
export async function listSheets(tx: Tx, projectId: string): Promise<SheetRow[]> {
  const { rows } = await tx.query<SheetRow>(
    `select s.id, s.number, s.title, s.discipline, r.id as revision_id, r.rev, r.stage, r.file_id, r.file_version, r.page, r.scale,
            (select count(*)::int from core.markups m where m.sheet_revision_id = r.id and m.review = 'check' and m.deleted_at is null) as open_checks
       from core.sheets s
       left join core.sheet_revisions r on r.id = s.current_revision_id
      where s.project_id = $1 and not s.archived
      order by s.discipline, s.number`,
    [projectId],
  );
  return rows;
}

/** Every revision of one sheet, newest first. */
export async function sheetHistory(tx: Tx, sheetId: string) {
  const { rows } = await tx.query<{ id: string; rev: string; stage: Stage; status: string; file_id: string; file_version: number; page: number; created_at: Date }>(
    `select id, rev, stage, status, file_id, file_version, page, created_at
       from core.sheet_revisions where sheet_id = $1 order by created_at desc, id desc`,
    [sheetId],
  );
  return rows;
}

// ------------------------------------------------------------------ stages

const NEXT: Record<Stage, Stage[]> = { issued: ["afm"], afm: ["fv", "issued"], fv: ["released", "afm"], released: [] };

/**
 * Move a sheet revision along issued -> afm (approved for field measure) -> fv (field verified)
 * -> released. Release is refused while the revision has markups flagged 'check', so the shop never
 * builds from a sheet with unreviewed carried-forward items.
 */
export async function setStage(tx: Tx, p: { companyId: string; revisionId: string; to: Stage; actor: Actor }): Promise<void> {
  const { rows } = await tx.query<{ stage: Stage; status: string; sheet_id: string; project_id: string; number: string }>(
    `select r.stage, r.status, r.sheet_id, s.project_id, s.number
       from core.sheet_revisions r join core.sheets s on s.id = r.sheet_id
      where r.id = $1 for update of r`,
    [p.revisionId],
  );
  const r = rows[0];
  if (!r) throw new DocumentRuleError("Sheet revision not found");
  if (r.status !== "current") throw new DocumentRuleError("Only the current revision of a sheet can change stage");
  if (!NEXT[r.stage].includes(p.to)) throw new DocumentRuleError(`A sheet can't go from ${r.stage} to ${p.to}`);
  if (p.to === "released") {
    const { rows: c } = await tx.query<{ n: number }>(
      "select count(*)::int as n from core.markups where sheet_revision_id = $1 and review = 'check' and deleted_at is null",
      [p.revisionId],
    );
    if (c[0]!.n > 0) throw new DocumentRuleError(`${r.number} has ${c[0]!.n} markup(s) to check before it can be released`);
  }
  await tx.query("update core.sheet_revisions set stage = $2 where id = $1", [p.revisionId, p.to]);
  await publish(tx, {
    companyId: p.companyId,
    type: "core.sheet.stage_changed",
    entityId: r.sheet_id,
    actor: p.actor,
    payload: { project_id: r.project_id, sheet_id: r.sheet_id, revision_id: p.revisionId, number: r.number, from: r.stage, to: p.to },
  });
}

// ------------------------------------------------------------------ markups

/** One Guava Exchange markup record (see GuavaPDF-EXCHANGE-format.md), plus our id and version. */
export interface ExchangeMarkup {
  id?: string;
  kind: string;
  layer?: string;
  author?: string;
  /** Expected version when updating; a mismatch means someone else changed it first. */
  version?: number;
  [k: string]: unknown;
}

export interface MarkupRow {
  id: string;
  source: MarkupSource;
  layer: string;
  kind: string;
  data: Record<string, unknown>;
  review: "ok" | "check";
  author: string;
  version: number;
  updated_at: Date;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_MARKUP_BYTES = 64_000;

export async function listMarkups(tx: Tx, revisionId: string, f: { layers?: string[]; sources?: MarkupSource[] } = {}): Promise<MarkupRow[]> {
  const { rows } = await tx.query<MarkupRow>(
    `select id, source, layer, kind, data, review, author, version, updated_at
       from core.markups
      where sheet_revision_id = $1 and deleted_at is null
        and ($2::text[] is null or layer = any($2)) and ($3::text[] is null or source = any($3))
      order by created_at, id`,
    [revisionId, f.layers ?? null, f.sources ?? null],
  );
  return rows;
}

export interface SaveMarkupsResult {
  /** `index` is the record's place in the list that was sent, so callers can match ids back. */
  saved: { index: number; id: string; version: number }[];
  /** Records refused: unknown id, stale version, too big or missing kind. Never silently dropped. */
  skipped: { index: number; reason: string }[];
}

/**
 * Save markups drawn by one product on one sheet revision. A record with a known id updates that
 * markup (and clears a 'check' flag: someone looked at it); any other record is a new markup.
 */
export async function saveMarkups(
  tx: Tx,
  p: { companyId: string; revisionId: string; source: MarkupSource; markups: ExchangeMarkup[]; author?: string },
): Promise<SaveMarkupsResult> {
  const out: SaveMarkupsResult = { saved: [], skipped: [] };
  const { rows: rv } = await tx.query<{ status: string }>("select status from core.sheet_revisions where id = $1", [p.revisionId]);
  if (!rv[0]) throw new DocumentRuleError("Sheet revision not found");

  for (const [index, m] of p.markups.entries()) {
    if (!m || typeof m.kind !== "string" || !m.kind) { out.skipped.push({ index, reason: "kind is missing" }); continue; }
    const { id, version, layer, author, ...rest } = m;
    const data = JSON.stringify({ ...rest, kind: m.kind });
    if (Buffer.byteLength(data) > MAX_MARKUP_BYTES) { out.skipped.push({ index, reason: "markup is larger than 64 KB" }); continue; }

    if (typeof id === "string" && UUID.test(id)) {
      const { rows } = await tx.query<{ id: string; version: number }>(
        `update core.markups set data = $3, kind = $4, layer = coalesce($5, layer), review = 'ok',
                version = version + 1, updated_at = now()
          where id = $1 and sheet_revision_id = $2 and deleted_at is null and ($6::bigint is null or version = $6)
          returning id, version`,
        [id, p.revisionId, data, m.kind, layer ?? null, version ?? null],
      );
      if (rows[0]) { out.saved.push({ index, ...rows[0] }); continue; }
      const { rows: exists } = await tx.query("select 1 from core.markups where id = $1 and sheet_revision_id = $2", [id, p.revisionId]);
      if (exists.length) { out.skipped.push({ index, reason: "changed by someone else, or deleted; reload and try again" }); continue; }
    }
    const { rows } = await tx.query<{ id: string; version: number }>(
      `insert into core.markups (company_id, sheet_revision_id, source, layer, kind, data, author)
       values ($1, $2, $3, $4, $5, $6, $7) returning id, version`,
      [p.companyId, p.revisionId, p.source, layer ?? "", m.kind, data, (author as string | undefined) ?? p.author ?? ""],
    );
    out.saved.push({ index, ...rows[0]! });
  }
  return out;
}

export async function deleteMarkups(tx: Tx, revisionId: string, ids: string[]): Promise<number> {
  const r = await tx.query(
    "update core.markups set deleted_at = now() where sheet_revision_id = $1 and id = any($2::uuid[]) and deleted_at is null",
    [revisionId, ids.filter((i) => UUID.test(i))],
  );
  return r.rowCount ?? 0;
}

// ------------------------------------------------------------------ Guava Exchange export

/** The project's register as a Guava Exchange `sheets` payload (gpx 1), for apps that read files. */
export async function exportSheetsExchange(tx: Tx, projectId: string) {
  const { rows: pj } = await tx.query<{ name: string; code: string | null }>("select name, code from core.projects where id = $1", [projectId]);
  const { rows } = await tx.query<{ number: string; title: string; discipline: string; rev: string; status: string; file: string; page: number; file_id: string }>(
    `select s.number, s.title, s.discipline, r.rev, r.status, f.name as file, r.page, r.file_id
       from core.sheet_revisions r join core.sheets s on s.id = r.sheet_id join core.files f on f.id = r.file_id
      where s.project_id = $1 order by s.number, r.created_at`,
    [projectId],
  );
  return {
    gpx: 1,
    kind: "sheets",
    made: new Date().toISOString(),
    by: { app: "A2Z Document Hub", version: "1.0.0", user: "", email: "", org: "" },
    project: { name: pj[0]?.name ?? "", number: pj[0]?.code ?? "", client: "" },
    source: null,
    sheets: rows.map((r) => ({
      id: `${r.file}#${r.page}`, file: r.file, page: r.page, number: r.number, title: r.title, rev: r.rev, discipline: r.discipline, current: r.status === "current",
    })),
  };
}
