import type { IncomingMessage, ServerResponse } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, resolve, sep } from "node:path";
import { z } from "zod";
import { UUID_RE, type Actor } from "@a2z/contracts";
import {
  asUser,
  asWorker,
  createProject,
  deleteMarkups,
  DocumentRuleError,
  exportSheetsExchange,
  listMarkups,
  listSheets,
  saveMarkups,
  setStage,
  sheetHistory,
  signDevToken,
  verifyApiKey,
  withTx,
  type BlobStore,
  type Db,
  type JwtVerifier,
  type MarkupSource,
  type Tx,
} from "@a2z/core-sdk";
import { encryptSecret, planRoomOf } from "@a2z/connectors";
import { ingestPdf } from "@a2z/worker/ingest";
import { HttpError, readBytes, readJson, send, sendBytes } from "./http.js";

/**
 * Document Hub endpoints, used by the web app (signed-in users) and by desktop apps (API keys
 * with documents:read / documents:write). Every query runs as the caller: users under row-level
 * security as themselves, API keys as the worker role scoped to the key's company.
 */
export interface HubOptions {
  /** Public sign-in settings sent to the web app (the anon key is meant to be public). */
  publicConfig?: { supabaseUrl?: string; supabaseAnonKey?: string };
  store: BlobStore;
  jwt: JwtVerifier;
  /** Lets /v1/dev/login hand out tokens for existing members. Never on in production. */
  devLogin?: { secret: string };
  /** Folder of the web app, served at / (apps/web). */
  webRoot?: string;
  /** Folder of Guava PDF's web build, served at /guava/ so it can open hub sheets on this address. */
  guavaRoot?: string;
  maxUploadBytes?: number;
  /** PLAN_ROOM_SECRET_KEY (32 bytes, base64): encrypts plan-room passwords. Without it plan rooms are off. */
  planRoomKey?: string;
}

type Caller =
  | { kind: "user"; userId: string; email: string }
  | { kind: "key"; keyId: string; companyId: string; scopes: string[] };

async function caller(db: Db, o: HubOptions, req: IncomingMessage): Promise<Caller> {
  const h = req.headers.authorization ?? "";
  const token = h.startsWith("Bearer ") ? h.slice(7).trim() : "";
  if (token.startsWith("a2z_")) {
    const k = await verifyApiKey(db, token);
    if (k) return { kind: "key", keyId: k.keyId, companyId: k.companyId, scopes: k.scopes };
  } else {
    const u = await o.jwt.verify(token);
    if (u) return { kind: "user", userId: u.userId, email: u.email };
  }
  throw new HttpError(401, "unauthorized", "Sign in again");
}

function actorOf(c: Caller): Actor {
  return c.kind === "user" ? { type: "user", id: c.userId } : { type: "system", id: `api_key:${c.keyId}` };
}

/** Run fn as the caller. API keys need the scope; users are checked by RLS. */
async function run<T>(db: Db, c: Caller, scope: "documents:read" | "documents:write", fn: (tx: Tx) => Promise<T>): Promise<T> {
  if (c.kind === "user") return asUser(db, c.userId, fn);
  if (!c.scopes.includes(scope) && !(scope === "documents:read" && c.scopes.includes("documents:write"))) {
    throw new HttpError(403, "forbidden", `This API key does not allow ${scope}`);
  }
  return withTx(db, (tx) => asWorker(tx, c.companyId, () => fn(tx)));
}

function parse<S extends z.ZodTypeAny>(schema: S, body: unknown): z.infer<S> {
  const r = schema.safeParse(body);
  if (!r.success) {
    const first = r.error.issues[0];
    throw new HttpError(400, "invalid_request", `${first?.path.join(".") || "body"}: ${first?.message ?? "invalid"}`);
  }
  return r.data;
}

const id = (s: string | undefined, what: string) => {
  if (!s || !UUID_RE.test(s)) throw new HttpError(404, "not_found", `No such ${what}`);
  return s;
};

/** The company a request acts for: an API key's own, or the user's (company_id when they have several). */
async function companyFor(tx: Tx, c: Caller, requested?: string): Promise<string> {
  if (c.kind === "key") return c.companyId;
  const { rows } = await tx.query<{ company_id: string }>("select company_id from core.memberships where user_id = $1", [c.userId]);
  if (requested) {
    if (!rows.some((r) => r.company_id === requested)) throw new HttpError(403, "forbidden", "You are not a member of that company");
    return requested;
  }
  if (rows.length !== 1) throw new HttpError(400, "invalid_request", "company_id: choose which company");
  return rows[0]!.company_id;
}

async function companyOf(tx: Tx, table: "projects" | "sheet_revisions", rowId: string, what: string): Promise<string> {
  const { rows } = await tx.query<{ company_id: string }>(`select company_id from core.${table} where id = $1`, [rowId]);
  if (!rows[0]) throw new HttpError(404, "not_found", `No such ${what}`);
  return rows[0].company_id;
}

const NewProjectBody = z.object({
  company_id: z.string().uuid().optional(),
  name: z.string().trim().min(1).max(300),
  source: z.enum(["manual", "email", "procore", "buildingconnected", "other"]).default("manual"),
  source_ref: z.record(z.unknown()).optional(),
});
const MarkupsBody = z.object({
  source: z.enum(["guava", "bidally", "submittals", "field", "erp", "core"]),
  markups: z.array(z.record(z.unknown())).max(2000),
});
const StageBody = z.object({ to: z.enum(["issued", "afm", "fv", "released"]) });

/** Returns true when it handled the request. */
export async function hubRoutes(db: Db, o: HubOptions, req: IncomingMessage, res: ServerResponse, path: string, url: URL): Promise<boolean> {
  const M = req.method ?? "GET";
  let m: RegExpExecArray | null;

  if (M === "POST" && path === "/v1/dev/login") {
    if (!o.devLogin) throw new HttpError(404, "not_found", "No such endpoint");
    const b = parse(z.object({ user_id: z.string().uuid(), email: z.string().max(320).default("") }), await readJson(req));
    const { rows } = await db.query("select 1 from core.memberships where user_id = $1 limit 1", [b.user_id]);
    if (!rows[0]) throw new HttpError(403, "forbidden", "That user is not a member of any company");
    send(res, 200, { access_token: signDevToken(b.user_id, b.email, o.devLogin.secret) });
    return true;
  }

  if (M === "GET" && path === "/v1/config") {
    send(res, 200, { supabase_url: o.publicConfig?.supabaseUrl ?? null, supabase_anon_key: o.publicConfig?.supabaseAnonKey ?? null, dev_login: Boolean(o.devLogin), guava: Boolean(o.guavaRoot) });
    return true;
  }

  if (path === "/guava" || path.startsWith("/guava/")) return serveGuava(o, req, res, path);
  if (!path.startsWith("/v1/")) return serveWeb(o, req, res, path);

  if (M === "GET" && path === "/v1/me") {
    const c = await caller(db, o, req);
    if (c.kind === "key") {
      send(res, 200, { kind: "key", companies: [{ id: c.companyId }] });
      return true;
    }
    const companies = await asUser(db, c.userId, async (tx) =>
      (await tx.query(
        `select c.id, c.name, c.project_code_prefix, m.role from core.memberships m join core.companies c on c.id = m.company_id
          where m.user_id = $1 order by c.name`,
        [c.userId],
      )).rows,
    );
    send(res, 200, { kind: "user", user: { id: c.userId, email: c.email }, companies });
    return true;
  }

  if (path === "/v1/projects") {
    const c = await caller(db, o, req);
    if (M === "GET") {
      const company = url.searchParams.get("company");
      const rows = await run(db, c, "documents:read", async (tx) =>
        (await tx.query(
          `select p.id, p.company_id, p.code, p.number, p.name, p.status, p.source, p.created_at,
                  (select count(*)::int from core.sheets s where s.project_id = p.id and not s.archived) as sheets
             from core.projects p where ($1::uuid is null or p.company_id = $1) order by p.created_at desc limit 500`,
          [company && UUID_RE.test(company) ? company : null],
        )).rows,
      );
      send(res, 200, { projects: rows });
      return true;
    }
    if (M === "POST") {
      const b = parse(NewProjectBody, await readJson(req));
      const out = await run(db, c, "documents:write", async (tx) => {
        let companyId = c.kind === "key" ? c.companyId : b.company_id;
        if (!companyId) {
          const { rows } = await tx.query<{ company_id: string }>("select company_id from core.memberships where user_id = $1", [(c as { userId: string }).userId]);
          if (rows.length !== 1) throw new HttpError(400, "invalid_request", "company_id: choose which company the project belongs to");
          companyId = rows[0]!.company_id;
        }
        return createProject(tx, { companyId, name: b.name, source: b.source, sourceRef: b.source_ref, actor: actorOf(c) });
      });
      send(res, 201, out);
      return true;
    }
  }

  if ((m = /^\/v1\/projects\/([^/]+)$/.exec(path)) && M === "GET") {
    const c = await caller(db, o, req);
    const pid = id(m[1], "project");
    const out = await run(db, c, "documents:read", async (tx) => {
      const { rows } = await tx.query("select id, company_id, code, number, name, status, source, created_at from core.projects where id = $1", [pid]);
      if (!rows[0]) throw new HttpError(404, "not_found", "No such project");
      const files = (await tx.query(
        `select f.id, f.name, f.kind, f.current_version, f.created_at from core.files f where f.project_id = $1 order by f.created_at`,
        [pid],
      )).rows;
      return { project: rows[0], sheets: await listSheets(tx, pid), files };
    });
    send(res, 200, out);
    return true;
  }

  if ((m = /^\/v1\/projects\/([^/]+)\/files$/.exec(path)) && M === "POST") {
    const c = await caller(db, o, req);
    const pid = id(m[1], "project");
    const fileName = decodeURIComponent(String(req.headers["x-file-name"] ?? url.searchParams.get("name") ?? "")).slice(0, 200) || "upload.pdf";
    const stage = parse(z.enum(["issued", "afm", "fv", "released"]).default("issued"), url.searchParams.get("stage") ?? undefined);
    const kind = parse(z.enum(["drawing_set", "spec", "submittal", "document"]).default("drawing_set"), url.searchParams.get("kind") ?? undefined);
    const existing = url.searchParams.get("file_id");
    const bytes = await readBytes(req, o.maxUploadBytes ?? 250 * 1_048_576);
    const out = await run(db, c, "documents:write", async (tx) => {
      const companyId = await companyOf(tx, "projects", pid, "project");
      const r = await ingestPdf(tx, {
        companyId,
        projectId: pid,
        fileId: existing && UUID_RE.test(existing) ? existing : undefined,
        fileName,
        bytes,
        kind,
        stage,
        uploadedBy: c.kind === "user" ? c.userId : null,
        actor: actorOf(c),
      }).catch((e: Error) => {
        if (/not a PDF/.test(e.message)) throw new HttpError(415, "not_pdf", "Only PDF files can be added to the Document Hub");
        throw e;
      });
      // Store the bytes before the transaction commits: if storage fails, nothing is recorded.
      await o.store.put(r.path, bytes, "application/pdf");
      return r;
    });
    send(res, 201, {
      file_id: out.fileId, version: out.version, pages: out.pages,
      added: out.added.map((a) => a.number), revised: out.revised.map((r) => ({ number: r.number, markups_to_check: r.markupsCarried })),
    });
    return true;
  }

  // ---------------------------------------------------------------- plan rooms (PlanHub)
  if (path === "/v1/plan-rooms" && M === "GET") {
    const c = await caller(db, o, req);
    const rows = await run(db, c, "documents:read", async (tx) =>
      (await tx.query(
        `select company_id, provider, username, updated_at, last_ok_at, last_error from core.plan_room_logins order by provider`,
      )).rows,
    );
    send(res, 200, { enabled: Boolean(o.planRoomKey), logins: rows });
    return true;
  }

  if ((m = /^\/v1\/plan-rooms\/([a-z]+)\/login$/.exec(path)) && (M === "PUT" || M === "DELETE")) {
    const c = await caller(db, o, req);
    const provider = parse(z.enum(["planhub"]), m[1]);
    if (M === "DELETE") {
      const b = parse(z.object({ company_id: z.string().uuid().optional() }), await readJson(req).catch(() => ({})));
      await run(db, c, "documents:write", async (tx) => {
        const companyId = await companyFor(tx, c, b.company_id);
        await tx.query("delete from core.plan_room_logins where company_id = $1 and provider = $2", [companyId, provider]);
      });
      send(res, 200, { ok: true });
      return true;
    }
    if (!o.planRoomKey) throw new HttpError(503, "not_configured", "Plan rooms are not set up on this server (PLAN_ROOM_SECRET_KEY)");
    const b = parse(z.object({ company_id: z.string().uuid().optional(), username: z.string().trim().min(1).max(320), password: z.string().min(1).max(500) }), await readJson(req));
    const secret = encryptSecret(b.password, o.planRoomKey);
    await run(db, c, "documents:write", async (tx) => {
      const companyId = await companyFor(tx, c, b.company_id);
      // replace, not upsert: members may not read the secret column, which ON CONFLICT would need
      await tx.query("delete from core.plan_room_logins where company_id = $1 and provider = $2", [companyId, provider]);
      await tx.query(
        "insert into core.plan_room_logins (company_id, provider, username, secret, created_by) values ($1, $2, $3, $4, $5)",
        [companyId, provider, b.username, secret, c.kind === "user" ? c.userId : null],
      );
    });
    send(res, 200, { ok: true, provider, username: b.username });
    return true;
  }

  if ((m = /^\/v1\/projects\/([^/]+)\/plan-room-fetches$/.exec(path)) && (M === "GET" || M === "POST")) {
    const c = await caller(db, o, req);
    const pid = id(m[1], "project");
    if (M === "GET") {
      const rows = await run(db, c, "documents:read", async (tx) =>
        (await tx.query(
          `select id, provider, url, status, attempts, message, files, created_at, started_at, finished_at
             from core.plan_room_fetches where project_id = $1 order by created_at desc limit 50`,
          [pid],
        )).rows,
      );
      send(res, 200, { fetches: rows });
      return true;
    }
    const b = parse(z.object({ url: z.string().url().max(2000) }), await readJson(req));
    const provider = planRoomOf(b.url);
    if (!provider) throw new HttpError(400, "invalid_request", "url: not a PlanHub project link");
    if (!o.planRoomKey) throw new HttpError(503, "not_configured", "Plan rooms are not set up on this server (PLAN_ROOM_SECRET_KEY)");
    const out = await run(db, c, "documents:write", async (tx) => {
      const companyId = await companyOf(tx, "projects", pid, "project");
      const { rows: login } = await tx.query("select 1 from core.plan_room_logins where company_id = $1 and provider = $2", [companyId, provider]);
      if (!login[0]) throw new HttpError(409, "no_login", "Sign in to PlanHub in Settings › Connectors first");
      // the same link already waiting or running: don't queue it twice
      const { rows: open } = await tx.query<{ id: string; status: string }>(
        "select id, status from core.plan_room_fetches where project_id = $1 and url = $2 and status in ('pending', 'running') limit 1",
        [pid, b.url],
      );
      if (open[0]) return open[0];
      return (await tx.query<{ id: string; status: string }>(
        `insert into core.plan_room_fetches (company_id, project_id, provider, url, requested_by) values ($1, $2, $3, $4, $5) returning id, status`,
        [companyId, pid, provider, b.url, c.kind === "user" ? c.userId : null],
      )).rows[0]!;
    });
    send(res, 202, { id: out.id, status: out.status, provider });
    return true;
  }

  if ((m = /^\/v1\/files\/([^/]+)\/versions\/(\d+)$/.exec(path)) && M === "GET") {
    const c = await caller(db, o, req);
    const fid = id(m[1], "file");
    const row = await run(db, c, "documents:read", async (tx) =>
      (await tx.query<{ storage_path: string; mime: string; name: string }>(
        `select v.storage_path, v.mime, f.name from core.file_versions v join core.files f on f.id = v.file_id where v.file_id = $1 and v.version = $2`,
        [fid, Number(m![2])],
      )).rows[0],
    );
    if (!row) throw new HttpError(404, "not_found", "No such file version");
    sendBytes(res, await o.store.get(row.storage_path), row.mime, row.name);
    return true;
  }

  // The sheets one stored PDF holds, page by page: how Guava PDF finds where each page's markups live.
  if ((m = /^\/v1\/files\/([^/]+)\/versions\/(\d+)\/pages$/.exec(path)) && M === "GET") {
    const c = await caller(db, o, req);
    const fid = id(m[1], "file");
    const v = Number(m[2]);
    const out = await run(db, c, "documents:read", async (tx) => {
      const f = (await tx.query<{ name: string; project_id: string; code: string | null; project: string }>(
        `select f.name, f.project_id, p.code, p.name as project from core.file_versions v join core.files f on f.id = v.file_id
           left join core.projects p on p.id = f.project_id where v.file_id = $1 and v.version = $2`,
        [fid, v],
      )).rows[0];
      if (!f) return null;
      const pages = (await tx.query(
        `select r.page, r.id as revision_id, r.status, r.stage, r.rev, s.id as sheet_id, s.number, s.title
           from core.sheet_revisions r join core.sheets s on s.id = r.sheet_id
          where r.file_id = $1 and r.file_version = $2 order by r.page`,
        [fid, v],
      )).rows;
      return { file: { id: fid, version: v, name: f.name }, project: { id: f.project_id, code: f.code, name: f.project }, pages };
    });
    if (!out) throw new HttpError(404, "not_found", "No such file version");
    send(res, 200, out);
    return true;
  }

  if ((m = /^\/v1\/sheets\/([^/]+)\/history$/.exec(path)) && M === "GET") {
    const c = await caller(db, o, req);
    const sid = id(m[1], "sheet");
    send(res, 200, { revisions: await run(db, c, "documents:read", (tx) => sheetHistory(tx, sid)) });
    return true;
  }

  if ((m = /^\/v1\/revisions\/([^/]+)\/markups$/.exec(path))) {
    const c = await caller(db, o, req);
    const rid = id(m[1], "sheet revision");
    if (M === "GET") {
      const layers = url.searchParams.get("layers")?.split(",").filter(Boolean);
      const sources = url.searchParams.get("sources")?.split(",").filter(Boolean) as MarkupSource[] | undefined;
      const rows = await run(db, c, "documents:read", async (tx) => {
        await companyOf(tx, "sheet_revisions", rid, "sheet revision");
        return listMarkups(tx, rid, { layers, sources });
      });
      send(res, 200, { markups: rows.map((r) => ({ ...r.data, id: r.id, version: r.version, layer: r.layer, source: r.source, review: r.review, author: r.author })) });
      return true;
    }
    if (M === "POST") {
      const b = parse(MarkupsBody, await readJson(req));
      const out = await run(db, c, "documents:write", async (tx) => {
        const companyId = await companyOf(tx, "sheet_revisions", rid, "sheet revision");
        return saveMarkups(tx, { companyId, revisionId: rid, source: b.source, markups: b.markups as never, author: c.kind === "user" ? c.email : "" });
      });
      send(res, 200, out);
      return true;
    }
  }

  if ((m = /^\/v1\/revisions\/([^/]+)\/markups\/delete$/.exec(path)) && M === "POST") {
    const c = await caller(db, o, req);
    const rid = id(m[1], "sheet revision");
    const b = parse(z.object({ ids: z.array(z.string()).max(2000) }), await readJson(req));
    const n = await run(db, c, "documents:write", (tx) => deleteMarkups(tx, rid, b.ids));
    send(res, 200, { deleted: n });
    return true;
  }

  if ((m = /^\/v1\/revisions\/([^/]+)\/stage$/.exec(path)) && M === "POST") {
    const c = await caller(db, o, req);
    const rid = id(m[1], "sheet revision");
    const b = parse(StageBody, await readJson(req));
    await run(db, c, "documents:write", async (tx) => {
      const companyId = await companyOf(tx, "sheet_revisions", rid, "sheet revision");
      await setStage(tx, { companyId, revisionId: rid, to: b.to, actor: actorOf(c) }).catch((e) => {
        if (e instanceof DocumentRuleError) throw new HttpError(409, "rule", e.message);
        throw e;
      });
    });
    send(res, 200, { ok: true, stage: b.to });
    return true;
  }

  if ((m = /^\/v1\/projects\/([^/]+)\/exchange\/sheets$/.exec(path)) && M === "GET") {
    const c = await caller(db, o, req);
    const pid = id(m[1], "project");
    send(res, 200, await run(db, c, "documents:read", async (tx) => {
      await companyOf(tx, "projects", pid, "project");
      return exportSheetsExchange(tx, pid);
    }));
    return true;
  }

  return false;
}

// ------------------------------------------------------------------ the web app's files

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2", ".json": "application/json",
  ".wasm": "application/wasm", ".ttf": "font/ttf", ".otf": "font/otf", ".woff": "font/woff", ".ico": "image/x-icon", ".pfb": "application/octet-stream",
};

const WEB_CSP = "default-src 'self'; img-src 'self' data: blob:; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; connect-src 'self' https://*.supabase.co";
// Guava PDF runs its PDF engine as WebAssembly and draws pages in workers made from blobs.
const GUAVA_CSP = "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; img-src 'self' data: blob:; font-src 'self' data: blob:; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; connect-src 'self' blob: data:; frame-ancestors 'self'";

async function serveWeb(o: HubOptions, req: IncomingMessage, res: ServerResponse, path: string): Promise<boolean> {
  if (!o.webRoot) return false;
  return serveFolder(req, res, o.webRoot, path === "/" ? "/index.html" : path, WEB_CSP, true);
}

async function serveGuava(o: HubOptions, req: IncomingMessage, res: ServerResponse, path: string): Promise<boolean> {
  if (!o.guavaRoot) return false;
  const rest = path.slice("/guava".length);
  return serveFolder(req, res, o.guavaRoot, rest === "" || rest === "/" ? "/index.html" : rest, GUAVA_CSP, false);
}

async function serveFolder(req: IncomingMessage, res: ServerResponse, folder: string, want: string, csp: string, spa: boolean): Promise<boolean> {
  if (req.method !== "GET" && req.method !== "HEAD") return false;
  const root = resolve(folder);
  let file: string;
  try {
    file = resolve(join(root, decodeURIComponent(want)));
  } catch {
    return false;
  }
  if (!file.startsWith(root + sep)) return false;
  let body: Buffer;
  try {
    body = await readFile(file);
  } catch {
    if (!spa || extname(want)) return false;
    file = join(root, "index.html");
    body = await readFile(file); // client-side routes
  }
  res.writeHead(200, {
    "content-type": TYPES[extname(file)] ?? "application/octet-stream",
    "cache-control": "no-cache",
    "x-content-type-options": "nosniff",
    "content-security-policy": csp,
  });
  res.end(req.method === "HEAD" ? undefined : body);
  return true;
}
