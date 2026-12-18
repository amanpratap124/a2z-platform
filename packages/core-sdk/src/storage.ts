import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve, sep } from "node:path";

/**
 * Where file bytes live. Paths always start with the company id (storagePath); the database
 * checks that too. Two implementations: Supabase Storage in production, a folder for local use.
 */
export interface BlobStore {
  put(path: string, bytes: Uint8Array, mime: string): Promise<void>;
  get(path: string): Promise<Uint8Array>;
}

/** Local folder, for development and tests. Refuses paths that would leave the folder. */
export class DiskBlobStore implements BlobStore {
  private readonly root: string;
  constructor(root: string) {
    this.root = resolve(root);
  }
  private full(path: string): string {
    const p = resolve(join(this.root, path));
    if (!p.startsWith(this.root + sep)) throw new Error("storage path leaves the storage folder");
    return p;
  }
  async put(path: string, bytes: Uint8Array): Promise<void> {
    const p = this.full(path);
    await mkdir(dirname(p), { recursive: true });
    await writeFile(p, bytes);
  }
  async get(path: string): Promise<Uint8Array> {
    return new Uint8Array(await readFile(this.full(path)));
  }
}

/** Supabase Storage over its REST API, with the service-role key (server side only). */
export class SupabaseBlobStore implements BlobStore {
  constructor(
    private readonly url: string,
    private readonly serviceKey: string,
    private readonly bucket = "documents",
  ) {}
  private objectUrl(path: string): string {
    return `${this.url.replace(/\/+$/, "")}/storage/v1/object/${encodeURIComponent(this.bucket)}/${path.split("/").map(encodeURIComponent).join("/")}`;
  }
  async put(path: string, bytes: Uint8Array, mime: string): Promise<void> {
    const r = await fetch(this.objectUrl(path), {
      method: "POST",
      headers: { authorization: `Bearer ${this.serviceKey}`, apikey: this.serviceKey, "content-type": mime, "x-upsert": "false" },
      body: bytes,
    });
    if (!r.ok) throw new Error(`storage upload failed: HTTP ${r.status}`);
  }
  async get(path: string): Promise<Uint8Array> {
    const r = await fetch(this.objectUrl(path), { headers: { authorization: `Bearer ${this.serviceKey}`, apikey: this.serviceKey } });
    if (!r.ok) throw new Error(`storage download failed: HTTP ${r.status}`);
    return new Uint8Array(await r.arrayBuffer());
  }
}

/** SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY when set, otherwise the STORAGE_DIR folder (default .data/storage). */
export function blobStoreFromEnv(env = process.env): BlobStore {
  if (env.SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY) {
    return new SupabaseBlobStore(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, env.STORAGE_BUCKET ?? "documents");
  }
  return new DiskBlobStore(env.STORAGE_DIR ?? ".data/storage");
}
