import type { Product } from "@a2z/contracts";
import type { Tx } from "./db.js";

// ------------------------------------------------------------------ entitlements

export async function setEntitlement(tx: Tx, companyId: string, product: Product, enabled: boolean): Promise<void> {
  await tx.query(
    `insert into core.entitlements (company_id, product, enabled) values ($1, $2, $3)
     on conflict (company_id, product) do update set enabled = excluded.enabled, updated_at = now()`,
    [companyId, product, enabled],
  );
}

export async function isEnabled(tx: Tx, companyId: string, product: Product): Promise<boolean> {
  const { rows } = await tx.query(
    "select 1 from core.entitlements where company_id = $1 and product = $2 and enabled",
    [companyId, product],
  );
  return rows.length > 0;
}

// ------------------------------------------------------------------ ID map

export interface IdKey {
  companyId: string;
  provider: string;
  entityType: string;
  internalId: string;
}

export async function getExternalId(tx: Tx, k: IdKey): Promise<string | null> {
  const { rows } = await tx.query<{ external_id: string }>(
    `select external_id from core.id_map
      where company_id = $1 and provider = $2 and entity_type = $3 and internal_id = $4`,
    [k.companyId, k.provider, k.entityType, k.internalId],
  );
  return rows[0]?.external_id ?? null;
}

/** Reverse lookup: our id for something an outside system (or desktop app) knows by its own id. */
export async function getInternalId(tx: Tx, k: Omit<IdKey, "internalId"> & { externalId: string }): Promise<string | null> {
  const { rows } = await tx.query<{ internal_id: string }>(
    `select internal_id from core.id_map
      where company_id = $1 and provider = $2 and entity_type = $3 and external_id = $4`,
    [k.companyId, k.provider, k.entityType, k.externalId],
  );
  return rows[0]?.internal_id ?? null;
}

export async function saveMapping(tx: Tx, k: IdKey & { externalId: string; version?: number }): Promise<void> {
  await tx.query(
    `insert into core.id_map (company_id, provider, entity_type, internal_id, external_id, last_synced_version)
     values ($1, $2, $3, $4, $5, $6)
     on conflict (company_id, provider, entity_type, internal_id)
     do update set external_id = excluded.external_id, last_synced_version = excluded.last_synced_version, updated_at = now()`,
    [k.companyId, k.provider, k.entityType, k.internalId, k.externalId, k.version ?? null],
  );
}

// ------------------------------------------------------------------ sync log & audit

export interface SyncLogEntry {
  companyId: string;
  direction: "in" | "out" | "internal";
  system: string;
  entityType?: string;
  entityId?: string;
  status: "ok" | "error" | "skipped";
  message?: string;
  eventId?: string;
}

export async function logSync(tx: Tx, e: SyncLogEntry): Promise<void> {
  await tx.query(
    `insert into core.sync_log (company_id, direction, system, entity_type, entity_id, status, message, event_id)
     values ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [e.companyId, e.direction, e.system, e.entityType ?? null, e.entityId ?? null, e.status, e.message ?? null, e.eventId ?? null],
  );
}

export interface AuditEntry {
  companyId: string;
  actorType: "user" | "guest" | "system" | "ai";
  actorId?: string;
  action: string;
  targetType?: string;
  targetId?: string;
  detail?: Record<string, unknown>;
}

export async function audit(tx: Tx, e: AuditEntry): Promise<void> {
  await tx.query(
    `insert into core.audit_log (company_id, actor_type, actor_id, action, target_type, target_id, detail)
     values ($1, $2, $3, $4, $5, $6, $7)`,
    [e.companyId, e.actorType, e.actorId ?? null, e.action, e.targetType ?? null, e.targetId ?? null, JSON.stringify(e.detail ?? {})],
  );
}

// ------------------------------------------------------------------ files

/** Object storage behind the file service (Supabase Storage or R2). */
export interface ObjectStorage {
  signedUploadUrl(path: string, expiresInSeconds: number): Promise<string>;
  signedDownloadUrl(path: string, expiresInSeconds: number): Promise<string>;
}

/** Storage paths always start with the company id (checked again by the database). */
export function storagePath(companyId: string, fileId: string, version: number, filename: string): string {
  const safe = filename.normalize("NFKD").replace(/[^\w.\-]+/g, "_").replace(/_+/g, "_").slice(0, 120) || "file";
  return `${companyId}/${fileId}/v${version}/${safe}`;
}

/** Record a new version of a file; every upload is a new version, nothing is overwritten. */
export async function addFileVersion(
  tx: Tx,
  f: { companyId: string; fileId: string; filename: string; sha256: string; sizeBytes: number; mime: string; uploadedBy?: string },
): Promise<{ version: number; path: string }> {
  const { rows } = await tx.query<{ version: number }>(
    `update core.files set current_version = current_version + 1
      where id = $1 and company_id = $2 returning current_version as version`,
    [f.fileId, f.companyId],
  );
  // New files start at current_version 0, so the first upload becomes version 1.
  const version = rows[0]?.version;
  if (version === undefined) throw new Error(`file ${f.fileId} not found`);
  const path = storagePath(f.companyId, f.fileId, version, f.filename);
  await tx.query(
    `insert into core.file_versions (file_id, company_id, version, storage_path, sha256, size_bytes, mime, uploaded_by)
     values ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [f.fileId, f.companyId, version, path, f.sha256, f.sizeBytes, f.mime, f.uploadedBy ?? null],
  );
  return { version, path };
}
