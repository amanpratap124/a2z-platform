/**
 * Every AI feature ships with a test set built from real A2Z jobs and must reach its pass rate
 * in CI before release (blueprint section 10).
 */
export interface EvalCase<I, O> {
  name: string;
  input: I;
  /** Return true if the output is acceptable, or a string explaining why not. */
  check: (output: O) => true | string;
}

export interface EvalReport {
  feature: string;
  passed: number;
  total: number;
  passRate: number;
  failures: { name: string; reason: string }[];
}

export async function runEvals<I, O>(
  feature: string,
  cases: EvalCase<I, O>[],
  run: (input: I) => Promise<O>,
  minPassRate: number,
): Promise<EvalReport> {
  const failures: EvalReport["failures"] = [];
  for (const c of cases) {
    try {
      const verdict = c.check(await run(c.input));
      if (verdict !== true) failures.push({ name: c.name, reason: verdict });
    } catch (err) {
      failures.push({ name: c.name, reason: err instanceof Error ? err.message : String(err) });
    }
  }
  const total = cases.length;
  const passed = total - failures.length;
  const report = { feature, passed, total, passRate: total ? passed / total : 0, failures };
  if (report.passRate < minPassRate) {
    const detail = failures.map((f) => `  - ${f.name}: ${f.reason}`).join("\n");
    throw new Error(`${feature} evals: ${passed}/${total} passed, below the required ${Math.round(minPassRate * 100)}%\n${detail}`);
  }
  return report;
}
