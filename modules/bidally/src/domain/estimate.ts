// Pure business rules for estimates. No database, no framework (blueprint section 3).

export type EstimateStatus = "draft" | "sent" | "awarded" | "lost";

export interface LineInput {
  description: string;
  csiSection?: string | null;
  /** Quantity; up to 3 decimal places (e.g. 12.5 lf). */
  qty: number;
  unit: string;
  unitCostCents: number;
}

/** Line total in integer cents. Quantity is scaled to thousandths to avoid float drift. */
export function lineTotalCents(line: Pick<LineInput, "qty" | "unitCostCents">): number {
  if (line.qty < 0 || line.unitCostCents < 0) throw new Error("quantity and unit cost must be zero or more");
  const milliQty = Math.round(line.qty * 1000);
  return Math.round((milliQty * line.unitCostCents) / 1000);
}

export function estimateTotalCents(lines: Pick<LineInput, "qty" | "unitCostCents">[]): number {
  return lines.reduce((sum, l) => sum + lineTotalCents(l), 0);
}

export class EstimateRuleError extends Error {
  override name = "EstimateRuleError";
}

/** Only a draft or sent estimate can be awarded, and it must have at least one line. */
export function assertCanAward(status: EstimateStatus, lineCount: number): void {
  if (status !== "draft" && status !== "sent") {
    throw new EstimateRuleError(`An estimate that is ${status} cannot be awarded`);
  }
  if (lineCount === 0) throw new EstimateRuleError("An estimate with no lines cannot be awarded");
}
