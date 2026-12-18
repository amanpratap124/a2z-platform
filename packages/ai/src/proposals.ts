import type { Tx } from "@a2z/core-sdk";

/**
 * Blueprint rule 7: AI proposes, people approve anything that moves money, leaves the company
 * or deletes data. Everything AI produces lands here first as a proposal.
 */
export type ActionKind = "money" | "external" | "delete" | "internal";

export function requiresHumanApproval(kind: ActionKind, companyAllowsAutoInternal = false): boolean {
  if (kind === "internal") return !companyAllowsAutoInternal;
  return true; // money, external and delete always need a person
}

export interface ProposalInput {
  companyId: string;
  feature: string;
  targetType: string;
  targetId?: string;
  proposal: Record<string, unknown>;
  kind: ActionKind;
  companyAllowsAutoInternal?: boolean;
}

export async function propose(tx: Tx, p: ProposalInput): Promise<{ id: string; requiresApproval: boolean }> {
  const requiresApproval = requiresHumanApproval(p.kind, p.companyAllowsAutoInternal);
  const { rows } = await tx.query<{ id: string }>(
    `insert into core.ai_proposals (company_id, feature, target_type, target_id, proposal, requires_approval, status)
     values ($1, $2, $3, $4, $5, $6, $7) returning id`,
    [p.companyId, p.feature, p.targetType, p.targetId ?? null, JSON.stringify(p.proposal), requiresApproval, requiresApproval ? "proposed" : "approved"],
  );
  return { id: rows[0]!.id, requiresApproval };
}

export async function decide(
  tx: Tx,
  args: { proposalId: string; userId: string; decision: "approved" | "rejected" | "edited"; edited?: Record<string, unknown> },
): Promise<void> {
  const { rowCount } = await tx.query(
    `update core.ai_proposals
        set status = $2, decided_by = $3, decided_at = now(),
            proposal = coalesce($4::jsonb, proposal)
      where id = $1 and status = 'proposed'`,
    [args.proposalId, args.decision, args.userId, args.edited ? JSON.stringify(args.edited) : null],
  );
  if (!rowCount) throw new Error("Proposal not found or already decided");
}
