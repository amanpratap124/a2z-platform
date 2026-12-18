# ADR 0004 — The Document Hub lives in Core

**Status:** accepted · 2026-12-18

## Context
Bidally, Guava PDF, Guava Field and Submittal Hub each kept their own copy of a project's drawings
(IndexedDB on each computer, local PDFs, Claude artifact storage). Aman's requirement for the platform
is one source of documents for every step: bid, takeoff, submittals, field dimensions, release.

## Decision
- Files, the sheet register (`core.sheets`), sheet revisions (`core.sheet_revisions`) and markups
  (`core.markups`) live in the **Core** schema, not in a product module, because every product reads them
  and modules may only share data through Core, events and the public API (ADR 0001).
- A markup's `data` is one **Guava Exchange** markup record (`GuavaPDF-EXCHANGE-format.md`), so Guava PDF,
  Bidally and Guava Field read and write the same shape. `source` says which product drew it; `layer`
  groups it. Products show the layers they need on the one stored page.
- A page whose sheet number is already in the register becomes a new **revision**. The old revision is
  kept; its markups are copied forward flagged `check`.
- Revisions move through `issued -> afm -> fv -> released` (the field-dimension-to-release workflow).
  Release is refused while any markup on the revision is flagged `check`.
- Every project gets a **project code** (`<prefix>-<year>-<nnn>`), allocated under a row lock so codes are
  unique and gap-free per company and year.
- PDF reading (page sizes, title blocks) runs in `services/worker/src/ingest.ts`; the API calls it inline
  for now. Large sets move to a background job when uploads get slow (ADR 0001: heavy work moves out first).

## Consequences
- One stored copy per file version; products never copy PDFs.
- Products that want their own view of a sheet subscribe to `core.sheets.revised` and
  `core.sheet.stage_changed`.
