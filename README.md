# A2Z Suite — A2Z Core + Bidally

The shared platform under Guava PDF, Submittal Hub, Bidally, the ERP and the field app.
It follows the **Engineering blueprint** (Architecture doc, second tab) and Phase 0 of the build order.

## What works today

| Piece | What it does | Where |
|---|---|---|
| Company isolation | Every table carries `company_id`; Postgres row-level security enforces it for users **and** for background workers | `supabase/migrations/…_core.sql` |
| Roles | owner / admin / member / viewer; viewers read only | `core.memberships`, `core.can_write()` |
| Entitlements | Which products each company has on; events are routed only to entitled products | `core.entitlements` |
| Shared directory | Companies' contacts, projects, CSI cost codes — one ID across the suite | `core.contacts`, `core.projects`, `core.cost_codes` |
| Event bus | Transactional outbox, per-subscriber deliveries, idempotency, order per entity, retries with backoff, dead-letter list, retry button, replay | `…_events.sql`, `packages/core-sdk/src/events.ts` |
| Contracts | Every event defined and validated in one place; unknown fields rejected at publish, tolerated at consume | `packages/contracts` |
| Integration hub | One connection per company per outside system; ID map; field mappings; sync log customers can read | `…_integrations_files_ai.sql`, `packages/connectors` |
| QuickBooks Online | Awarded estimate → customer + estimate; new job → sub-customer; idempotent `requestid`; webhook signature check | `packages/connectors/src/quickbooks.ts` |
| Dropbox | New job → `/A2Z/<Customer>/<Job #> <Name>/` with Drawings, Estimate, Submittals, Production, Closeout | `packages/connectors/src/dropbox.ts` |
| Files | Versioned files; storage paths always start with the company id (checked by the database) | `core.files`, `core.file_versions` |
| Guest links | Signed, expiring, scoped links for GCs, architects, vendors | `packages/core-sdk/src/guests.ts`, `core.guest_links` |
| Audit log | Append-only (database refuses updates and deletes) | `core.audit_log` |
| AI gateway | Model routing by tier, per-company monthly cap, cost metering, untrusted-document wrapper, approval proposals, eval runner | `packages/ai` |
| First real flow | Bidally estimate awarded → ERP job with budget lines → QuickBooks + Dropbox, no retyping | `modules/bidally`, `modules/erp` |
| Public API | `GET /v1/ping`, `POST /v1/bidally/won-bids`, `GET /v1/bidally/won-bids/:bidId`; API keys per company (only a hash stored), scopes, 1 MB body cap | `services/api`, `core.api_keys` |
| Bidally app | The Bidally desktop/browser app (bids, takeoff, estimate, proposal) lives in `apps/bidally`. Its **A2Z ERP** app sends a won bid to the API; the ERP opens the job | `apps/bidally/js/bd_apps.js`, `modules/bidally/src/application/won_bids.ts` |
| Document Hub | One copy of every file; one sheet register per project; pages read from title blocks; addenda become revisions with markups carried forward and flagged; stages issued → AFM → FV → released with a release gate; project codes | `…_document_hub.sql`, `packages/core-sdk/src/documents.ts`, `services/worker/src/ingest.ts`, ADR 0004 |
| Web app | Sign-in, projects with codes, Documents tab (upload, sheet register, viewer with layers, cloud / note / measure, stages, revisions) | `apps/web`, served by `services/api` at `/` |
| Boundary check | Fails CI if a module imports another module or touches its schema | `scripts/check-boundaries.mjs` |

**Tests:** 38 passing in the suite, plus a real browser run of Bidally against the API, database and worker (`pnpm e2e:bidally`, 6 checks) and Bidally's own 53 tests — company isolation, the full award → job → QuickBooks → Dropbox flow,
entitlement routing, idempotency and replay, retries and dead letters, per-entity ordering,
contract enforcement, AI cost caps and approvals, plus unit tests.

## Layout

```
packages/contracts     event envelope + registry, IDs, products/slots   (imports nothing internal)
packages/core-sdk      db, RLS helpers, event bus, guests, ID map, sync log, files, audit
packages/connectors    adapters: QuickBooks Online, Dropbox (+ Nango token provider)
packages/ai            AI gateway, proposals, evals
modules/bidally        estimates: domain rules + award use case
modules/erp            jobs: opens a job when an estimate is awarded
apps/bidally           the Bidally app (Electron + browser); own npm install, talks to the suite only over the API
services/api           public API for desktop apps and partners
services/worker        composition root: relays the outbox and runs every consumer
supabase/migrations    the whole Core schema + module schemas
scripts/               migrate, test database, boundary check
docs/adr/              architecture decision records
```

## Run it locally

Needs Node 22, pnpm 10 and Postgres 16 (or a Supabase project).

```bash
pnpm install
pnpm demo               # live walkthrough of the award -> job -> QuickBooks -> Dropbox flow
pnpm test:db            # starts a throwaway Postgres, migrates, runs all tests
pnpm check:boundaries
pnpm typecheck
```

Against a real database:

```bash
cp .env.example .env    # set DATABASE_URL (service connection), NANGO_SECRET_KEY, ...
pnpm db:migrate         # on Supabase you can use `supabase db push` instead
pnpm worker             # long-running; run more copies for throughput
pnpm api                # public API and the web app on PORT (default 8787)
node scripts/create-api-key.mjs --company <company id>   # prints the key once; paste it into Bidally > Apps > A2Z ERP
```

`supabase/tests/00_supabase_shim.sql` only fakes Supabase's roles and `auth.uid()` for plain
Postgres. Never apply it to a real Supabase project (`SUPABASE_SHIM` is off by default).

### The web app on your computer

```bash
pnpm db:migrate
psql "$DATABASE_URL" -c "insert into core.companies (id, name, project_code_prefix) values ('01900000-0000-7000-8000-000000000001', 'A2Z Millwork', 'A2Z');
  insert into core.memberships (company_id, user_id, role) values ('01900000-0000-7000-8000-000000000001', '01900000-0000-7000-8000-0000000000aa', 'owner');"
A2Z_DEV_LOGIN=1 SUPABASE_JWT_SECRET=any-long-local-secret pnpm api
```

Open http://localhost:8787 and sign in with the user id `01900000-0000-7000-8000-0000000000aa`.
Development sign-in only works when `A2Z_DEV_LOGIN=1` and `NODE_ENV` is not `production`. With
`SUPABASE_URL` and `SUPABASE_ANON_KEY` set, the app shows the real email and password sign-in instead.

**Guava PDF on the same sheets:** set `GUAVA_WEB_ROOT` to a checkout of the `guava-pdf` repo (branch
`a2z-document-hub` or later). The API then serves it at `/guava/` and the sheet viewer shows
**Open in Guava PDF**. Guava opens the stored PDF with every sheet's markups, and Ctrl+S saves only
what was added, changed or deleted there back to the hub. A person signed in to the platform is let
into Guava without a separate license key.

## Before production — to check or fill in

- **AI prices:** `AiGateway` has no built-in prices; set `pricing` from the current Anthropic price list.
- **Nango endpoint:** confirm `NangoTokenProvider` against current Nango docs (only that class changes if it differs).
- **QuickBooks:** set `default_item_id` (the product/service used for estimate lines) in the connection settings; test in the Intuit sandbox first.
- **Supabase:** `core.memberships.user_id` should reference `auth.users(id)` in the hosted project.

## Next (Phase 1 in the Architecture doc)

1. Deploy the suite (Supabase + a host for `api` and `worker`) so Bidally on each estimator's computer can connect.
2. Move Bidally's local data (bids, estimates, files) onto the shared database, store by store.
2. Admin app: sync log screen with the retry button, connections, entitlements.
3. Real OAuth connect flow through Nango for QuickBooks, Dropbox and Box.
4. Guest portal for proposal sign-off.
