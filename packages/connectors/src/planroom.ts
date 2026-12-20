import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { inflateRawSync } from "node:zlib";

/**
 * Plan rooms are bid sites that hold a project's drawings behind a sign-in (PlanHub first).
 * PlanHub has no public API, so a "site" signs in to the website as the company's estimator and
 * downloads the plan set. Everything a site needs is in this file; the browser-driving code lives
 * in the worker (services/worker/src/planhub_site.ts) because it needs a real browser.
 */
export const PLAN_ROOM_PROVIDERS = ["planhub"] as const;
export type PlanRoomProvider = (typeof PLAN_ROOM_PROVIDERS)[number];

export interface PlanRoomLogin {
  username: string;
  password: string;
}
export interface DownloadedFile {
  name: string;
  bytes: Uint8Array;
}
/** One plan-room website. fetchFiles returns every file of the project, zips included. */
export interface PlanRoomSite {
  provider: PlanRoomProvider;
  fetchFiles(login: PlanRoomLogin, projectUrl: string): Promise<DownloadedFile[]>;
}

/** Wrong user name or password: the user must sign in again, retrying won't help. */
export class PlanRoomLoginError extends Error {}

/** Which plan room a link from an invitation email belongs to, if any. */
export function planRoomOf(url: string): PlanRoomProvider | null {
  let host: string;
  try {
    const u = new URL(url);
    if (u.protocol !== "https:") return null;
    host = u.hostname.toLowerCase();
  } catch {
    return null;
  }
  return host === "planhub.com" || host.endsWith(".planhub.com") || host.endsWith(".planhubprojects.com") ? "planhub" : null;
}

// ---------------------------------------------------------------- the stored password
function keyFrom(base64Key: string): Buffer {
  const k = Buffer.from(base64Key, "base64");
  if (k.length !== 32) throw new Error("PLAN_ROOM_SECRET_KEY must be 32 bytes, base64 encoded");
  return k;
}
/** AES-256-GCM. Output: iv (12) | tag (16) | ciphertext. */
export function encryptSecret(plain: string, base64Key: string): Buffer {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", keyFrom(base64Key), iv);
  const body = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), body]);
}
export function decryptSecret(blob: Uint8Array, base64Key: string): string {
  const b = Buffer.from(blob);
  if (b.length < 29) throw new Error("stored secret is damaged");
  const d = createDecipheriv("aes-256-gcm", keyFrom(base64Key), b.subarray(0, 12));
  d.setAuthTag(b.subarray(12, 28));
  return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString("utf8");
}

// ---------------------------------------------------------------- zipped plan sets
const MAX_FILE = 500 * 1_048_576;

/** The PDFs inside a .zip, folders flattened, Mac resource files skipped. */
export function pdfsInZip(zip: Uint8Array): DownloadedFile[] {
  const b = Buffer.from(zip.buffer, zip.byteOffset, zip.byteLength);
  let end = b.length - 22;
  while (end >= 0 && b.readUInt32LE(end) !== 0x06054b50) end--;
  if (end < 0) throw new Error("not a zip file");
  let n = b.readUInt16LE(end + 10);
  let p = b.readUInt32LE(end + 16);
  const out: DownloadedFile[] = [];
  const seen = new Map<string, number>();
  for (; n > 0; n--) {
    if (b.readUInt32LE(p) !== 0x02014b50) break;
    const method = b.readUInt16LE(p + 10);
    const size = b.readUInt32LE(p + 20);
    const full = b.readUInt32LE(p + 24);
    const nameLen = b.readUInt16LE(p + 28);
    const name = b.subarray(p + 46, p + 46 + nameLen).toString("utf8");
    const off = b.readUInt32LE(p + 42);
    p += 46 + nameLen + b.readUInt16LE(p + 30) + b.readUInt16LE(p + 32);
    const base = name.split("/").pop() ?? "";
    if (!/\.pdf$/i.test(base) || base.startsWith("._") || name.includes("__MACOSX/")) continue;
    if (full > MAX_FILE) throw new Error(`${base} is larger than 500 MB`);
    const start = off + 30 + b.readUInt16LE(off + 26) + b.readUInt16LE(off + 28);
    const raw = b.subarray(start, start + size);
    let bytes: Uint8Array;
    if (method === 0) bytes = new Uint8Array(raw);
    else if (method === 8) bytes = new Uint8Array(inflateRawSync(raw, { maxOutputLength: MAX_FILE }));
    else continue;
    // two "Plans.pdf" in different folders stay two files
    const k = base.toLowerCase();
    const dup = seen.get(k) ?? 0;
    seen.set(k, dup + 1);
    out.push({ name: dup ? base.replace(/\.pdf$/i, ` (${dup + 1}).pdf`) : base, bytes });
  }
  return out;
}

/** PDFs as they are, zips opened up; anything else is left out. */
export function expandDownloads(files: DownloadedFile[]): DownloadedFile[] {
  const out: DownloadedFile[] = [];
  for (const f of files) {
    if (/\.zip$/i.test(f.name) || (f.bytes[0] === 0x50 && f.bytes[1] === 0x4b)) out.push(...pdfsInZip(f.bytes));
    else if (/\.pdf$/i.test(f.name) || (f.bytes[0] === 0x25 && f.bytes[1] === 0x50)) out.push(f);
  }
  return out;
}
