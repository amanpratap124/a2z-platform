import { decryptSecret, expandDownloads, PlanRoomLoginError, type PlanRoomSite } from "@a2z/connectors";
import { asWorker, withTx, type BlobStore, type Db } from "@a2z/core-sdk";
import { ingestPdf } from "./ingest.js";

export interface PlanRoomDeps {
  sites: PlanRoomSite[];
  store: BlobStore;
  /** PLAN_ROOM_SECRET_KEY: decrypts the stored plan-room passwords. */
  secretKey: string;
  maxAttempts?: number;
}

interface Claimed {
  id: string;
  company_id: string;
  project_id: string;
  provider: string;
  url: string;
  attempts: number;
}

/**
 * Take one waiting plan-room fetch, sign in to the site, download the project's files and add
 * every PDF to the project's Document Hub. Returns false when nothing was waiting.
 * Claims with SKIP LOCKED, so several workers never take the same fetch.
 */
export async function runPlanRoomFetchOnce(db: Db, deps: PlanRoomDeps): Promise<boolean> {
  const job = await withTx(db, async (tx) =>
    (await tx.query<Claimed>(
      `update core.plan_room_fetches set status = 'running', attempts = attempts + 1, started_at = now()
        where id = (select id from core.plan_room_fetches where status = 'pending' order by created_at for update skip locked limit 1)
        returning id, company_id, project_id, provider, url, attempts`,
    )).rows[0],
  );
  if (!job) return false;

  const finish = (status: "done" | "failed" | "pending", message: string, files: unknown[] = []) =>
    withTx(db, (tx) =>
      asWorker(tx, job.company_id, () =>
        tx.query(
          `update core.plan_room_fetches set status = $2, message = $3, files = $4::jsonb, finished_at = case when $2 = 'pending' then null else now() end where id = $1`,
          [job.id, status, message, JSON.stringify(files)],
        ),
      ),
    );

  try {
    const site = deps.sites.find((s) => s.provider === job.provider);
    if (!site) throw new PlanRoomLoginError(`No ${job.provider} connector on this server`);
    const login = await withTx(db, (tx) =>
      asWorker(tx, job.company_id, async () =>
        (await tx.query<{ username: string; secret: Buffer }>(
          "select username, secret from core.plan_room_logins where company_id = $1 and provider = $2",
          [job.company_id, job.provider],
        )).rows[0],
      ),
    );
    if (!login) throw new PlanRoomLoginError("Sign in to PlanHub in Settings › Connectors first");

    const pdfs = expandDownloads(await site.fetchFiles({ username: login.username, password: decryptSecret(login.secret, deps.secretKey) }, job.url));
    if (!pdfs.length) throw new Error("The project had no PDF drawings to download");

    const added: { name: string; file_id: string; pages: number; sheets_added: number; sheets_revised: number }[] = [];
    for (const f of pdfs) {
      // one transaction per file: a broken PDF doesn't lose the others
      try {
        const r = await withTx(db, (tx) =>
          asWorker(tx, job.company_id, async () => {
            const out = await ingestPdf(tx, {
              companyId: job.company_id,
              projectId: job.project_id,
              fileName: f.name,
              bytes: f.bytes,
              kind: /spec/i.test(f.name) ? "spec" : "drawing_set",
              stage: "issued",
              actor: { type: "system", id: `plan_room:${job.provider}` },
            });
            await deps.store.put(out.path, f.bytes, "application/pdf");
            return out;
          }),
        );
        added.push({ name: f.name, file_id: r.fileId, pages: r.pages, sheets_added: r.added.length, sheets_revised: r.revised.length });
      } catch (e) {
        console.warn(`plan room ${job.id}: ${f.name} skipped: ${(e as Error).message}`);
      }
    }
    if (!added.length) throw new Error("None of the downloaded files could be read as PDF drawings");
    await withTx(db, (tx) =>
      asWorker(tx, job.company_id, () =>
        tx.query("update core.plan_room_logins set last_ok_at = now(), last_error = null where company_id = $1 and provider = $2", [job.company_id, job.provider]),
      ),
    );
    const skipped = pdfs.length - added.length;
    await finish("done", `${added.length} of ${pdfs.length} files added${skipped ? `, ${skipped} could not be read` : ""}`, added);
  } catch (e) {
    const msg = (e as Error).message.slice(0, 500);
    if (e instanceof PlanRoomLoginError) {
      await withTx(db, (tx) =>
        asWorker(tx, job.company_id, () =>
          tx.query("update core.plan_room_logins set last_error = $3 where company_id = $1 and provider = $2", [job.company_id, job.provider, msg]),
        ),
      );
      await finish("failed", msg);
    } else {
      // site hiccups (timeouts, a slow download) are retried a few times
      await finish(job.attempts < (deps.maxAttempts ?? 3) ? "pending" : "failed", msg);
    }
  }
  return true;
}
