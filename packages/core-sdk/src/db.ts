import pg from "pg";

export type Db = pg.Pool;
export type Tx = pg.PoolClient;

// Postgres bigint / numeric come back as strings by default; parse bigint safely as number
// only where values stay within Number.MAX_SAFE_INTEGER (money is stored in cents).
pg.types.setTypeParser(20, (v) => {
  const n = Number(v);
  if (!Number.isSafeInteger(n)) throw new Error(`bigint ${v} exceeds safe integer range`);
  return n;
});

export function createPool(connectionString = process.env.DATABASE_URL): Db {
  if (!connectionString) throw new Error("DATABASE_URL is not set");
  return new pg.Pool({ connectionString, max: Number(process.env.DB_POOL_MAX ?? 10) });
}

/** Run fn in one transaction; commit on success, roll back on any error. */
export async function withTx<T>(db: Db, fn: (tx: Tx) => Promise<T>): Promise<T> {
  const tx = await db.connect();
  try {
    await tx.query("begin");
    const out = await fn(tx);
    await tx.query("commit");
    return out;
  } catch (err) {
    await tx.query("rollback").catch(() => {});
    throw err;
  } finally {
    tx.release();
  }
}

/**
 * Run fn as a signed-in user, so Postgres row-level security applies exactly as it would
 * for that user's own requests. Use for server-side code acting on a user's behalf.
 */
export async function asUser<T>(db: Db, userId: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return withTx(db, async (tx) => {
    await tx.query("set local role authenticated");
    await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [userId]);
    return fn(tx);
  });
}

/**
 * Inside an existing transaction, act as the background worker for exactly one company.
 * RLS policies (worker_scope) then block reads and writes for any other company.
 */
export async function asWorker<T>(tx: Tx, companyId: string, fn: () => Promise<T>): Promise<T> {
  await tx.query("select set_config('app.company_id', $1, true)", [companyId]);
  await tx.query("set local role a2z_worker");
  // On error the caller rolls back, which also undoes these SET LOCALs; don't touch the
  // aborted transaction here (that would mask the real error).
  const out = await fn();
  await tx.query("reset role");
  await tx.query("select set_config('app.company_id', '', true)");
  return out;
}
