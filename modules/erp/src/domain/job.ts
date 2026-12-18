// Pure rules for jobs.

/** Job number derived from the estimate number, e.g. "E-2026-114" -> "J-2026-114". */
export function jobNumberFromEstimate(estimateNumber: string): string {
  // Longest prefix first, so "EST 55" is not read as "E" + "ST 55". Bidally numbers bids "B-2026-001".
  const core = estimateNumber.replace(/^(EST|BID|E|B)[-_\s]?/i, "");
  return `J-${core}`;
}

/** Budget line in cents from an estimate line (same integer maths as Bidally). */
export function budgetCents(qty: number, unitCostCents: number): number {
  return Math.round((Math.round(qty * 1000) * unitCostCents) / 1000);
}
