import { defineConsumer, getExternalId, logSync, saveMapping } from "@a2z/core-sdk";
import { ConnectorHttpError, fetchHttp, getConnection, markConnectionSynced, type HttpClient, type TokenProvider } from "./common.js";

export const DROPBOX = "dropbox";

/** Standard sub-folders created for every job (Architecture doc, "Folder convention"). */
export const JOB_SUBFOLDERS = ["Drawings", "Estimate", "Submittals", "Production", "Closeout"] as const;

/** Folder names safe for Dropbox, Box, Google Drive and Windows sync clients. */
export function safeFolderName(name: string): string {
  return name.replace(/[\\/:*?"<>|]/g, "-").replace(/\s+/g, " ").trim().replace(/[. ]+$/, "").slice(0, 120) || "Untitled";
}

/** /A2Z/<Customer>/<Job #> <Job name> */
export function jobFolderPath(customer: string, jobNumber: string, jobName: string, root = "/A2Z"): string {
  return `${root}/${safeFolderName(customer)}/${safeFolderName(`${jobNumber} ${jobName}`)}`;
}

export function jobFolderPaths(customer: string, jobNumber: string, jobName: string, root?: string): string[] {
  const base = jobFolderPath(customer, jobNumber, jobName, root);
  return [base, ...JOB_SUBFOLDERS.map((s) => `${base}/${s}`)];
}

/** Dropbox connector: creates the standard job folder when the ERP opens a job. */
export function createDropboxConsumer(deps: { tokens: TokenProvider; http?: HttpClient }) {
  return defineConsumer({
    subscriber: `connector:${DROPBOX}`,
    product: null,
    handlers: {
      "erp.job.created": async ({ tx, event }) => {
        const p = event.payload;
        const companyId = event.company_id;
        const conn = await getConnection(tx, companyId, DROPBOX);
        if (!conn?.nango_connection_id) return;
        const key = { companyId, provider: DROPBOX, entityType: "job_folder", internalId: p.job_id };
        if (await getExternalId(tx, key)) return;

        const { rows } = await tx.query<{ name: string | null }>(
          `select c.name from core.projects pr left join core.contacts c on c.id = pr.customer_contact_id where pr.id = $1`,
          [p.project_id],
        );
        const customer = rows[0]?.name ?? "No customer";
        const root = typeof conn.settings["root_folder"] === "string" ? (conn.settings["root_folder"] as string) : "/A2Z";
        const paths = jobFolderPaths(customer, p.number, p.name, root);

        const token = await deps.tokens.accessToken(DROPBOX, conn.nango_connection_id);
        const res = await (deps.http ?? fetchHttp)({
          method: "POST",
          url: "https://api.dropboxapi.com/2/files/create_folder_batch",
          headers: { authorization: `Bearer ${token}` },
          body: { paths, autorename: false, force_async: false },
        });
        if (res.status !== 200) throw new ConnectorHttpError(DROPBOX, res.status, res.json);

        await saveMapping(tx, { ...key, externalId: paths[0]! });
        await markConnectionSynced(tx, conn.id);
        await logSync(tx, { companyId, direction: "out", system: DROPBOX, entityType: "job", entityId: p.job_id, status: "ok", message: `Folder ${paths[0]} created`, eventId: event.event_id });
      },
    },
  });
}
