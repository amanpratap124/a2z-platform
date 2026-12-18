import type { IncomingMessage, ServerResponse } from "node:http";

export const MAX_BODY_BYTES = 1_000_000;

export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export function send(res: ServerResponse, status: number, body: unknown): void {
  const json = JSON.stringify(body);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "content-length": Buffer.byteLength(json),
    "cache-control": "no-store",
    // Keys are sent in a header (never cookies), so any origin may call; this lets Bidally in a browser connect.
    "access-control-allow-origin": "*",
    "access-control-allow-headers": "authorization, content-type, x-file-name",
    "access-control-allow-methods": "GET, POST, DELETE, OPTIONS",
  });
  res.end(json);
}

export async function readJson(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > MAX_BODY_BYTES) throw new HttpError(413, "too_large", "Request body is larger than 1 MB");
    chunks.push(chunk as Buffer);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
  } catch {
    throw new HttpError(400, "bad_json", "Request body is not valid JSON");
  }
}


/** Raw request body (an uploaded PDF), with its own, larger cap. */
export async function readBytes(req: IncomingMessage, maxBytes: number): Promise<Uint8Array> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > maxBytes) throw new HttpError(413, "too_large", `File is larger than ${Math.round(maxBytes / 1_048_576)} MB`);
    chunks.push(chunk as Buffer);
  }
  return new Uint8Array(Buffer.concat(chunks));
}

export function sendBytes(res: ServerResponse, bytes: Uint8Array, mime: string, filename?: string): void {
  res.writeHead(200, {
    "content-type": mime,
    "content-length": bytes.byteLength,
    "cache-control": "private, max-age=3600",
    "access-control-allow-origin": "*",
    ...(filename ? { "content-disposition": `inline; filename="${filename.replace(/[^\w.\- ]+/g, "_")}"` } : {}),
  });
  res.end(bytes);
}
