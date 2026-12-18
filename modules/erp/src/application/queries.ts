import type { Tx } from "@a2z/core-sdk";

export interface JobSummary {
  id: string;
  number: string;
  name: string;
  status: string;
  budget_cents: number;
}

/** Public read: the job the ERP opened for an awarded estimate, if it has opened one yet. */
export async function findJobByEstimate(tx: Tx, companyId: string, estimateId: string): Promise<JobSummary | null> {
  const { rows } = await tx.query<JobSummary>(
    "select id, number, name, status, budget_cents from erp.jobs where company_id = $1 and estimate_id = $2",
    [companyId, estimateId],
  );
  return rows[0] ?? null;
}
