import { defineConsumer } from "@a2z/core-sdk";
import { budgetCents, jobNumberFromEstimate } from "../domain/job.js";

/**
 * The ERP's event consumer. Receives events only for companies with the ERP switched on
 * (product: 'erp'); companies on INNERGY get the same event through the INNERGY connector instead.
 */
export const erpConsumer = defineConsumer({
  subscriber: "erp",
  product: "erp",
  handlers: {
    "bidally.estimate.awarded": async ({ tx, event, publish }) => {
      const p = event.payload;
      const number = jobNumberFromEstimate(p.number);

      // unique (company_id, estimate_id) makes this safe even if idempotency tracking were bypassed.
      const { rows } = await tx.query<{ id: string }>(
        `insert into erp.jobs (company_id, project_id, estimate_id, number, name, budget_cents, currency)
         values ($1, $2, $3, $4, $5, $6, $7)
         on conflict (company_id, estimate_id) do nothing
         returning id`,
        [event.company_id, p.project_id, p.estimate_id, number, p.title, p.total.cents, p.total.currency],
      );
      const jobId = rows[0]?.id;
      if (!jobId) return; // job already exists for this estimate

      for (const l of p.lines) {
        await tx.query(
          `insert into erp.budget_lines (job_id, company_id, position, description, csi_section, budget_cents)
           values ($1, $2, $3, $4, $5, $6)`,
          [jobId, event.company_id, l.position, l.description, l.csi_section, budgetCents(l.qty, l.unit_cost_cents)],
        );
      }

      await publish({
        type: "erp.job.created",
        entityId: jobId,
        actor: { type: "system", id: "erp" },
        payload: {
          job_id: jobId,
          project_id: p.project_id,
          estimate_id: p.estimate_id,
          number,
          name: p.title,
          budget: p.total,
        },
      });
    },
  },
});
