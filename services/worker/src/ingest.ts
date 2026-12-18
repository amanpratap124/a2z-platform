import { createHash } from "node:crypto";
import type { Actor } from "@a2z/contracts";
import { addFileVersion, readTitleBlock, registerPages, type PageInfo, type RegisterPagesResult, type Stage, type TextItem, type Tx } from "@a2z/core-sdk";

/**
 * Reads a PDF's pages (size and title block) so they can go into the Document Hub.
 * Runs in the worker because PDF parsing is the heaviest work in the suite (ADR 0001: heavy
 * workloads move out first). The uploaded file itself is never changed.
 */
export async function readPdfPages(bytes: Uint8Array): Promise<PageInfo[]> {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  // pdf.js transfers (and empties) the buffer it is given, so hand it a copy.
  const task = pdfjs.getDocument({ data: new Uint8Array(bytes), useSystemFonts: false, verbosity: 0 });
  const doc = await task.promise;
  try {
    const pages: PageInfo[] = [];
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i);
      const vp = page.getViewport({ scale: 1 });
      const content = await page.getTextContent();
      const items: TextItem[] = [];
      for (const it of content.items) {
        if (!("str" in it) || !it.str.trim()) continue;
        const [x, y] = vp.convertToViewportPoint(it.transform[4], it.transform[5]) as [number, number];
        items.push({ str: it.str, x, y, size: Math.hypot(it.transform[2], it.transform[3]) });
      }
      const tb = readTitleBlock(items, vp.width, vp.height);
      pages.push({ page: i - 1, number: tb.number, title: tb.title, rev: tb.rev, scale: tb.scale, widthPt: vp.width, heightPt: vp.height });
      page.cleanup();
    }
    return pages;
  } finally {
    await task.destroy();
  }
}

export interface IngestInput {
  companyId: string;
  projectId: string;
  /** Existing file to add a version to (an addendum to the same set); omit for a new file. */
  fileId?: string;
  fileName: string;
  bytes: Uint8Array;
  kind?: "drawing_set" | "spec" | "submittal" | "document";
  stage?: Stage;
  uploadedBy?: string | null;
  actor: Actor;
}

/**
 * Record an uploaded PDF as a new file version and register its pages as sheets. Returns the
 * storage path the bytes belong at; the caller (API) stores the bytes there.
 */
export async function ingestPdf(tx: Tx, input: IngestInput): Promise<{ fileId: string; version: number; path: string; pages: number } & RegisterPagesResult> {
  if (!isPdf(input.bytes)) throw new Error("This file is not a PDF");
  let fileId = input.fileId;
  if (!fileId) {
    const { rows } = await tx.query<{ id: string }>(
      "insert into core.files (company_id, project_id, name, kind, created_by) values ($1, $2, $3, $4, $5) returning id",
      [input.companyId, input.projectId, input.fileName, input.kind ?? "drawing_set", input.uploadedBy ?? null],
    );
    fileId = rows[0]!.id;
  }
  const { version, path } = await addFileVersion(tx, {
    companyId: input.companyId,
    fileId,
    filename: input.fileName,
    sha256: createHash("sha256").update(input.bytes).digest("hex"),
    sizeBytes: input.bytes.byteLength,
    mime: "application/pdf",
    uploadedBy: input.uploadedBy ?? undefined,
  });
  const pages = await readPdfPages(input.bytes);
  const reg = await registerPages(tx, {
    companyId: input.companyId,
    projectId: input.projectId,
    fileId,
    fileVersion: version,
    fileName: input.fileName,
    pages,
    stage: input.stage,
    actor: input.actor,
    createdBy: input.uploadedBy ?? null,
  });
  return { fileId, version, path, pages: pages.length, ...reg };
}

export function isPdf(b: Uint8Array): boolean {
  return b.length > 4 && b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46; // %PDF
}
