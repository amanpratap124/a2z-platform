/**
 * Reads a sheet's number, title, revision and scale from the words on a drawing page.
 * Pure functions: the PDF reader (services/worker) hands in the page's text items with positions,
 * so these can be tested without a PDF.
 *
 * Title blocks sit in the bottom-right corner or along the right edge on almost every US set, so
 * words there are preferred. An empty string always means "not found", never "not on the sheet"
 * (same rule as Guava Exchange).
 */

export interface TextItem {
  str: string;
  /** PDF points from the page's top-left corner, y down (Guava Exchange coordinates). */
  x: number;
  y: number;
  /** Font height in points, when known. Sheet numbers are usually the largest words in the block. */
  size?: number;
}

export interface TitleBlock {
  number: string;
  title: string;
  rev: string;
  discipline: string;
  scale: string;
}

// A-101, A101, A-5.01, I-201A, SD-3, M2.1, 06-41-00 style shop drawing numbers are handled by the
// first pattern; plain page labels like "SHEET 4" by the fallback.
const SHEET_NO = /^(?:[A-Z]{1,3})[- .]?\d{1,3}(?:[.-]\d{1,3})?[A-Z]?$/;
const SCALE = /(\d+(?:\/\d+)?(?:\s*\d+\/\d+)?\s*["”]\s*=\s*\d+\s*['’]\s*-?\s*\d*\s*["”]?|NTS|NOT TO SCALE|1\s*:\s*\d+)/i;
const REV = /\bREV(?:ISION)?\.?\s*(?:NO\.?\s*)?[:#]?\s*([A-Z0-9]{1,3})\b/i;

export function normalizeSheetNumber(s: string): string {
  const t = s.trim().toUpperCase().replace(/\s+/g, "");
  const m = /^([A-Z]{1,3})[- .]?(\d{1,3}(?:[.-]\d{1,3})?[A-Z]?)$/.exec(t);
  return m ? `${m[1]}-${m[2]}` : t;
}

export function disciplineOf(number: string): string {
  const m = /^([A-Z]{1,3})-/.exec(number);
  return m ? m[1]! : "";
}

/** Words in the title-block zone first (right 30% and bottom 25% of the page), then the rest. */
function inZone(it: TextItem, w: number, h: number): boolean {
  return it.x > w * 0.7 || it.y > h * 0.75;
}

export function readTitleBlock(items: TextItem[], pageWidth: number, pageHeight: number): TitleBlock {
  const words = items.map((i) => ({ ...i, str: i.str.trim() })).filter((i) => i.str);
  const zone = words.filter((i) => inZone(i, pageWidth, pageHeight));

  // Sheet number: the largest matching word in the zone, ties broken by nearest the bottom-right corner.
  const candidates = (zone.length ? zone : words).filter((i) => SHEET_NO.test(i.str.toUpperCase().replace(/\s+/g, "")));
  candidates.sort((a, b) => (b.size ?? 0) - (a.size ?? 0) || b.x + b.y - (a.x + a.y));
  const number = candidates[0] ? normalizeSheetNumber(candidates[0].str) : "";

  // Scale and revision: first match anywhere in the zone text, then the whole page.
  const zoneText = zone.map((i) => i.str).join(" ");
  const allText = words.map((i) => i.str).join(" ");
  const scale = (SCALE.exec(zoneText) ?? SCALE.exec(allText))?.[1]?.replace(/\s+/g, " ").trim() ?? "";
  const rev = (REV.exec(zoneText) ?? [])[1]?.toUpperCase() ?? "";

  // Title: an all-caps phrase in the zone that is not the number, scale or a label. Sheet titles are
  // set larger than the project and firm names around them, and sit closest to the sheet number.
  const LABEL = /^(SHEET|SCALE|DATE|DRAWN|CHECKED|PROJECT|REV|REVISION|NO\.?|JOB|TITLE|SHEET TITLE|DRAWING)\b/i;
  const num = candidates[0];
  const dist = (i: TextItem) => (num ? Math.hypot(i.x - num.x, i.y - num.y) : 0);
  const titleWord = zone
    .filter((i) => i !== num && !SCALE.test(i.str) && !LABEL.test(i.str) && /[A-Z]{3,}/.test(i.str) && i.str === i.str.toUpperCase())
    .sort((a, b) => (b.size ?? 0) - (a.size ?? 0) || dist(a) - dist(b))[0];

  return { number, title: titleWord?.str ?? "", rev, discipline: disciplineOf(number), scale };
}

/**
 * Feet in one PDF point for an architectural scale such as 1/4" = 1'-0", for measuring.
 * Returns null for NTS or anything not understood.
 */
export function scaleFactor(label: string): number | null {
  const m = /^(\d+)(?:\s+(\d+)\/(\d+)|\/(\d+))?\s*["”]\s*=\s*(\d+)\s*['’]\s*-?\s*(\d*)/.exec(label.trim());
  if (!m) {
    const r = /^1\s*:\s*(\d+)$/.exec(label.trim());
    return r ? (Number(r[1]) / 72) * (1 / 12) : null; // metric ratio: 1 pt = n pt real, in feet
  }
  let inchesOnPaper = Number(m[1]);
  if (m[2] && m[3]) inchesOnPaper += Number(m[2]) / Number(m[3]);
  else if (m[4]) inchesOnPaper = Number(m[1]) / Number(m[4]);
  const feetReal = Number(m[5]) + (m[6] ? Number(m[6]) / 12 : 0);
  if (!inchesOnPaper || !feetReal) return null;
  return feetReal / (inchesOnPaper * 72);
}
