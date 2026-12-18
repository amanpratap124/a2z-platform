import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { UUID_RE } from "@a2z/contracts";
import type { Db } from "./db.js";

/**
 * API keys look like  a2z_<key id>_<secret>.  The id finds the row; the secret is compared
 * against its stored SHA-256 hash in constant time. The key is shown once, at creation.
 */
const hash = (secret: string) => createHash("sha256").update(secret).digest("hex");

export interface ApiKeyAuth {
  keyId: string;
  companyId: string;
  name: string;
  scopes: string[];
}

export async function createApiKey(
  db: Db,
  args: { companyId: string; name: string; scopes: string[]; createdBy?: string },
): Promise<{ id: string; key: string }> {
  const secret = randomBytes(32).toString("base64url");
  const { rows } = await db.query<{ id: string }>(
    `insert into core.api_keys (company_id, name, secret_hash, scopes, created_by)
     values ($1, $2, $3, $4, $5) returning id`,
    [args.companyId, args.name, hash(secret), args.scopes, args.createdBy ?? null],
  );
  const id = rows[0]!.id;
  return { id, key: `a2z_${id}_${secret}` };
}

/** Returns who the key belongs to, or null if it is malformed, unknown, wrong or revoked. */
export async function verifyApiKey(db: Db, key: string | undefined): Promise<ApiKeyAuth | null> {
  const m = /^a2z_([0-9a-f-]{36})_([A-Za-z0-9_-]{20,})$/.exec(key ?? "");
  if (!m || !UUID_RE.test(m[1]!)) return null;
  const { rows } = await db.query<{ id: string; company_id: string; name: string; scopes: string[]; secret_hash: string }>(
    `select id, company_id, name, scopes, secret_hash from core.api_keys where id = $1 and revoked_at is null`,
    [m[1]],
  );
  const row = rows[0];
  if (!row) return null;
  const given = Buffer.from(hash(m[2]!));
  const stored = Buffer.from(row.secret_hash);
  if (given.length !== stored.length || !timingSafeEqual(given, stored)) return null;
  await db.query("update core.api_keys set last_used_at = now() where id = $1", [row.id]);
  return { keyId: row.id, companyId: row.company_id, name: row.name, scopes: row.scopes };
}

export async function revokeApiKey(db: Db, keyId: string): Promise<void> {
  await db.query("update core.api_keys set revoked_at = now() where id = $1 and revoked_at is null", [keyId]);
}
