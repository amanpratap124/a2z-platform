import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import type { PayloadOf } from "@a2z/contracts";
import { defineConsumer, getExternalId, logSync, saveMapping, type Tx } from "@a2z/core-sdk";
import {
  ConnectorHttpError,
  fetchHttp,
  getConnection,
  markConnectionSynced,
  type Connection,
  type HttpClient,
  type TokenProvider,
} from "./common.js";

export const QBO = "quickbooks_online";

// ------------------------------------------------------------------ pure mapping (unit-tested)

export interface QboCustomerBody {
  DisplayName: string;
  PrimaryEmailAddr?: { Address: string };
  PrimaryPhone?: { FreeFormNumber: string };
  Job?: boolean;
  ParentRef?: { value: string };
  BillWithParent?: boolean;
}

/** QuickBooks DisplayName must be unique and at most 100 characters. */
export function qboDisplayName(name: string): string {
  return name.replace(/[:\t\n]/g, " ").replace(/\s+/g, " ").trim().slice(0, 100);
}

export function toQboCustomer(contact: { name: string; email: string | null; phone: string | null }): QboCustomerBody {
  const body: QboCustomerBody = { DisplayName: qboDisplayName(contact.name) };
  if (contact.email) body.PrimaryEmailAddr = { Address: contact.email };
  if (contact.phone) body.PrimaryPhone = { FreeFormNumber: contact.phone };
  return body;
}

/** A job is a sub-customer under the customer in QuickBooks. */
export function toQboJob(job: { number: string; name: string }, parentCustomerId: string): QboCustomerBody {
  return {
    DisplayName: qboDisplayName(`${job.number} ${job.name}`),
    Job: true,
    ParentRef: { value: parentCustomerId },
    BillWithParent: true,
  };
}

const dollars = (cents: number) => Math.round(cents) / 100;

export function toQboEstimate(
  est: PayloadOf<"bidally.estimate.awarded">,
  customerId: string,
  itemId: string,
): Record<string, unknown> {
  return {
    CustomerRef: { value: customerId },
    DocNumber: est.number.slice(0, 21),
    PrivateNote: `Bidally estimate ${est.estimate_id}`,
    Line: est.lines.map((l) => {
      const amountCents = Math.round((Math.round(l.qty * 1000) * l.unit_cost_cents) / 1000);
      return {
        DetailType: "SalesItemLineDetail",
        Amount: dollars(amountCents),
        Description: [l.csi_section, l.description].filter(Boolean).join(" — ").slice(0, 4000),
        SalesItemLineDetail: { ItemRef: { value: itemId }, Qty: l.qty, UnitPrice: dollars(l.unit_cost_cents) },
      };
    }),
  };
}

/** Intuit signs webhooks: base64(HMAC-SHA256(raw body, verifier token)) in the intuit-signature header. */
export function verifyQboWebhook(rawBody: string, signatureHeader: string | undefined, verifierToken: string): boolean {
  if (!signatureHeader) return false;
  const expected = createHmac("sha256", verifierToken).update(rawBody).digest();
  const given = Buffer.from(signatureHeader, "base64");
  return expected.length === given.length && timingSafeEqual(expected, given);
}

// ------------------------------------------------------------------ consumer

/** Stable, short request id for Intuit's idempotency (same inputs -> same id on every retry). */
export function qboRequestId(...parts: string[]): string {
  return createHash("sha256").update(parts.join("|")).digest("hex").slice(0, 32);
}

interface QboDeps {
  tokens: TokenProvider;
  http?: HttpClient;
}

function baseUrl(conn: Connection): string {
  return conn.settings["environment"] === "sandbox"
    ? "https://sandbox-quickbooks.api.intuit.com"
    : "https://quickbooks.api.intuit.com";
}

/**
 * POST to QuickBooks. `requestId` makes the call idempotent on Intuit's side, so a retry after
 * a crash between "QuickBooks accepted it" and "our transaction committed" cannot create a duplicate.
 */
async function qboPost(
  deps: QboDeps,
  conn: Connection,
  resource: string,
  body: unknown,
  requestId: string,
): Promise<Record<string, any>> {
  if (!conn.external_account_id || !conn.nango_connection_id) {
    throw new Error("QuickBooks connection is missing its company (realm) id or OAuth connection");
  }
  const token = await deps.tokens.accessToken(QBO, conn.nango_connection_id);
  const res = await (deps.http ?? fetchHttp)({
    method: "POST",
    url: `${baseUrl(conn)}/v3/company/${conn.external_account_id}/${resource}?requestid=${encodeURIComponent(requestId)}`,
    headers: { authorization: `Bearer ${token}` },
    body,
  });
  if (res.status < 200 || res.status >= 300) throw new ConnectorHttpError(QBO, res.status, res.json);
  return res.json as Record<string, any>;
}

async function loadContact(tx: Tx, contactId: string) {
  const { rows } = await tx.query<{ id: string; name: string; email: string | null; phone: string | null }>(
    "select id, name, email, phone from core.contacts where id = $1",
    [contactId],
  );
  return rows[0] ?? null;
}

async function projectCustomerId(tx: Tx, projectId: string): Promise<string | null> {
  const { rows } = await tx.query<{ customer_contact_id: string | null }>(
    "select customer_contact_id from core.projects where id = $1",
    [projectId],
  );
  return rows[0]?.customer_contact_id ?? null;
}

/** Find or create the QuickBooks customer for a contact, remembering the mapping. */
async function ensureCustomer(tx: Tx, deps: QboDeps, conn: Connection, companyId: string, contactId: string) {
  const key = { companyId, provider: QBO, entityType: "customer", internalId: contactId };
  const existing = await getExternalId(tx, key);
  if (existing) return existing;
  const contact = await loadContact(tx, contactId);
  if (!contact) throw new Error(`Contact ${contactId} not found`);
  const res = await qboPost(deps, conn, "customer", toQboCustomer(contact), qboRequestId(companyId, "customer", contactId));
  const id = String(res["Customer"]?.Id ?? "");
  if (!id) throw new ConnectorHttpError(QBO, 200, res);
  await saveMapping(tx, { ...key, externalId: id });
  return id;
}

/**
 * QuickBooks Online connector. Listens for every company (product: null) but does nothing
 * unless the company has connected QuickBooks; then pushes customers, jobs and estimates.
 */
export function createQuickBooksConsumer(deps: QboDeps) {
  return defineConsumer({
    subscriber: `connector:${QBO}`,
    product: null,
    handlers: {
      "bidally.estimate.awarded": async ({ tx, event }) => {
        const p = event.payload;
        const companyId = event.company_id;
        const conn = await getConnection(tx, companyId, QBO);
        if (!conn) return;
        const log = (status: "ok" | "skipped", message: string) =>
          logSync(tx, { companyId, direction: "out", system: QBO, entityType: "estimate", entityId: p.estimate_id, status, message, eventId: event.event_id });

        if (await getExternalId(tx, { companyId, provider: QBO, entityType: "estimate", internalId: p.estimate_id })) {
          return log("skipped", "Estimate already in QuickBooks");
        }
        const itemId = conn.settings["default_item_id"];
        if (typeof itemId !== "string" || !itemId) {
          return log("skipped", "Choose a default QuickBooks product/service in Integrations settings to sync estimates");
        }
        const contactId = p.customer_contact_id ?? (await projectCustomerId(tx, p.project_id));
        if (!contactId) return log("skipped", "Project has no customer, so the estimate was not sent to QuickBooks");

        const customerId = await ensureCustomer(tx, deps, conn, companyId, contactId);
        const res = await qboPost(deps, conn, "estimate", toQboEstimate(p, customerId, itemId), qboRequestId(companyId, "estimate", p.estimate_id));
        const qboId = String(res["Estimate"]?.Id ?? "");
        await saveMapping(tx, { companyId, provider: QBO, entityType: "estimate", internalId: p.estimate_id, externalId: qboId });
        await markConnectionSynced(tx, conn.id);
        await log("ok", `Estimate ${p.number} created in QuickBooks (#${qboId})`);
      },

      "erp.job.created": async ({ tx, event }) => {
        const p = event.payload;
        const companyId = event.company_id;
        const conn = await getConnection(tx, companyId, QBO);
        if (!conn) return;
        const key = { companyId, provider: QBO, entityType: "job", internalId: p.job_id };
        if (await getExternalId(tx, key)) return;

        const contactId = await projectCustomerId(tx, p.project_id);
        if (!contactId) {
          return logSync(tx, { companyId, direction: "out", system: QBO, entityType: "job", entityId: p.job_id, status: "skipped", message: "Project has no customer", eventId: event.event_id });
        }
        const parentId = await ensureCustomer(tx, deps, conn, companyId, contactId);
        const res = await qboPost(deps, conn, "customer", toQboJob(p, parentId), qboRequestId(companyId, "job", p.job_id));
        const qboId = String(res["Customer"]?.Id ?? "");
        await saveMapping(tx, { ...key, externalId: qboId });
        await markConnectionSynced(tx, conn.id);
        await logSync(tx, { companyId, direction: "out", system: QBO, entityType: "job", entityId: p.job_id, status: "ok", message: `Job ${p.number} created as a QuickBooks sub-customer`, eventId: event.event_id });
      },
    },
  });
}
