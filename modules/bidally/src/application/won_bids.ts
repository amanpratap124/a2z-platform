import type { Actor, WonBidRequest } from "@a2z/contracts";
import { audit, getInternalId, saveMapping, type Tx } from "@a2z/core-sdk";
import { awardEstimate, createEstimate } from "./estimates.js";

/** Where the bid came from, for the ID map: the Bidally desktop / browser app. */
export const BIDALLY_APP = "bidally_app";

export interface ReceivedWonBid {
  estimateId: string;
  projectId: string;
  estimateNumber: string;
  totalCents: number;
  alreadyReceived: boolean;
}

/**
 * Take a bid marked Won in the Bidally app into the suite: customer, project, estimate, and the
 * bidally.estimate.awarded event that opens the ERP job. Everything happens in the caller's
 * transaction, so a failure leaves nothing half-made. Safe to call again for the same bid.
 */
export async function receiveWonBid(
  tx: Tx,
  args: { companyId: string; request: WonBidRequest; actor: Actor },
): Promise<ReceivedWonBid> {
  const { companyId, request } = args;
  const { bid, estimate } = request;
  const key = { companyId, provider: BIDALLY_APP, entityType: "bid", externalId: bid.id };

  // Serialise repeats of the same bid (double-click, retry after a timeout).
  await tx.query("select pg_advisory_xact_lock(hashtext($1))", [`${companyId}:${bid.id}`]);

  const existing = await getInternalId(tx, key);
  if (existing) {
    const { rows } = await tx.query<{ project_id: string; number: string; total: number | null }>(
      `select e.project_id, e.number,
              (select sum(round(l.qty * l.unit_cost_cents))::bigint from bidally.estimate_lines l where l.estimate_id = e.id) as total
         from bidally.estimates e where e.id = $1`,
      [existing],
    );
    const e = rows[0];
    if (e) {
      return { estimateId: existing, projectId: e.project_id, estimateNumber: e.number, totalCents: Number(e.total ?? 0), alreadyReceived: true };
    }
  }

  // Customer: matched by name within the company, made if new.
  let contactId: string | null = null;
  const company = bid.client?.company?.trim();
  if (company) {
    const found = await tx.query<{ id: string }>(
      "select id from core.contacts where company_id = $1 and lower(name) = lower($2) order by created_at limit 1",
      [companyId, company],
    );
    contactId =
      found.rows[0]?.id ??
      (
        await tx.query<{ id: string }>(
          `insert into core.contacts (company_id, kind, name, email, phone) values ($1, 'customer', $2, $3, $4) returning id`,
          [companyId, company, bid.client?.email || null, bid.client?.phone || null],
        )
      ).rows[0]!.id;
  }

  // Project: matched by number, made if new.
  const number = (bid.number?.trim() || `BID-${bid.id.slice(-8)}`).slice(0, 60);
  const address = bid.location ? JSON.stringify({ text: bid.location }) : null;
  const proj = await tx.query<{ id: string }>(
    `insert into core.projects (company_id, number, name, customer_contact_id, status, address)
     values ($1, $2, $3, $4, 'awarded', $5)
     on conflict (company_id, number) do update
       set status = 'awarded',
           customer_contact_id = coalesce(core.projects.customer_contact_id, excluded.customer_contact_id),
           version = core.projects.version + 1, updated_at = now()
     returning id`,
    [companyId, number, bid.name, contactId, address],
  );
  const projectId = proj.rows[0]!.id;

  // Estimate number must be unique per company; a different bid with the same number gets a suffix.
  const taken = await tx.query("select 1 from bidally.estimates where company_id = $1 and number = $2", [companyId, number]);
  const estimateNumber = taken.rowCount ? `${number}-${bid.id.slice(-4)}`.slice(0, 60) : number;

  const estimateId = await createEstimate(tx, {
    companyId,
    projectId,
    number: estimateNumber,
    title: bid.name,
    customerContactId: contactId,
    currency: estimate.currency,
    lines: estimate.lines.map((l) => ({
      description: l.description,
      csiSection: l.code ?? null,
      qty: 1,
      unit: "ls",
      unitCostCents: l.cents,
    })),
  });
  const { totalCents } = await awardEstimate(tx, { companyId, estimateId, actor: args.actor });
  await saveMapping(tx, { companyId, provider: BIDALLY_APP, entityType: "bid", internalId: estimateId, externalId: bid.id, version: estimate.version });
  await audit(tx, {
    companyId,
    actorType: args.actor.type,
    actorId: args.actor.id,
    action: "bidally.won_bid.received",
    targetType: "estimate",
    targetId: estimateId,
    detail: { bid_id: bid.id, number: estimateNumber, total_cents: totalCents },
  });
  return { estimateId, projectId, estimateNumber, totalCents, alreadyReceived: false };
}

/** The suite's estimate id for a Bidally bid, or null if the bid has not been received. */
export function estimateIdForBid(tx: Tx, companyId: string, bidId: string): Promise<string | null> {
  return getInternalId(tx, { companyId, provider: BIDALLY_APP, entityType: "bid", externalId: bidId });
}
