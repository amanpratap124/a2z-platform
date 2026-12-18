import type { Actor } from "@a2z/contracts";
import { publish, type Tx } from "@a2z/core-sdk";
import { assertCanAward, estimateTotalCents, type EstimateStatus, type LineInput } from "../domain/estimate.js";

export interface CreateEstimateInput {
  companyId: string;
  projectId: string;
  number: string;
  title: string;
  customerContactId?: string | null;
  currency?: string;
  lines: LineInput[];
}

/** Create a draft estimate with its lines. Runs in the caller's transaction (usually asUser). */
export async function createEstimate(tx: Tx, input: CreateEstimateInput): Promise<string> {
  const { rows } = await tx.query<{ id: string }>(
    `insert into bidally.estimates (company_id, project_id, number, title, customer_contact_id, currency)
     values ($1, $2, $3, $4, $5, $6) returning id`,
    [input.companyId, input.projectId, input.number, input.title, input.customerContactId ?? null, input.currency ?? "USD"],
  );
  const id = rows[0]!.id;
  let position = 1;
  for (const l of input.lines) {
    await tx.query(
      `insert into bidally.estimate_lines (estimate_id, company_id, position, description, csi_section, qty, unit, unit_cost_cents)
       values ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [id, input.companyId, position++, l.description, l.csiSection ?? null, l.qty, l.unit, l.unitCostCents],
    );
  }
  return id;
}

/**
 * Mark an estimate awarded and publish bidally.estimate.awarded in the same transaction.
 * Every downstream effect (ERP job, QuickBooks estimate, Dropbox folder) follows from the event.
 */
export async function awardEstimate(
  tx: Tx,
  args: { companyId: string; estimateId: string; actor: Actor },
): Promise<{ eventId: string; totalCents: number }> {
  const { rows } = await tx.query<{
    id: string;
    project_id: string;
    number: string;
    title: string;
    customer_contact_id: string | null;
    currency: string;
    status: EstimateStatus;
    version: number;
  }>(
    `select id, project_id, number, title, customer_contact_id, currency, status, version
       from bidally.estimates where id = $1 and company_id = $2 for update`,
    [args.estimateId, args.companyId],
  );
  const est = rows[0];
  if (!est) throw new Error("Estimate not found");

  const { rows: lines } = await tx.query<{
    position: number;
    description: string;
    csi_section: string | null;
    qty: string;
    unit: string;
    unit_cost_cents: number;
  }>(
    `select position, description, csi_section, qty, unit, unit_cost_cents
       from bidally.estimate_lines where estimate_id = $1 order by position`,
    [est.id],
  );

  assertCanAward(est.status, lines.length);
  const payloadLines = lines.map((l) => ({
    position: l.position,
    description: l.description,
    csi_section: l.csi_section,
    qty: Number(l.qty),
    unit: l.unit,
    unit_cost_cents: l.unit_cost_cents,
  }));
  const totalCents = estimateTotalCents(payloadLines.map((l) => ({ qty: l.qty, unitCostCents: l.unit_cost_cents })));
  const newVersion = est.version + 1;

  await tx.query(
    "update bidally.estimates set status = 'awarded', version = $2, updated_at = now() where id = $1",
    [est.id, newVersion],
  );

  const eventId = await publish(tx, {
    companyId: args.companyId,
    type: "bidally.estimate.awarded",
    entityId: est.id,
    entityVersion: newVersion,
    actor: args.actor,
    payload: {
      estimate_id: est.id,
      project_id: est.project_id,
      number: est.number,
      title: est.title,
      customer_contact_id: est.customer_contact_id,
      total: { cents: totalCents, currency: est.currency },
      lines: payloadLines,
    },
  });
  return { eventId, totalCents };
}
