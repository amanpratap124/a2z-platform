# ADR 0002 — Event bus on Postgres (outbox + deliveries)

**Status:** accepted · 2026-11-24

## Context
Apps must sync automatically, never lose an event, never apply one twice, and show customers
what moved. The blueprint suggested Inngest or Trigger.dev for the queue.

## Decision
Start with a Postgres-native bus, built into the Core schema:
- `core.outbox` — written in the same transaction as the business change (no lost events);
- `core.relay_outbox()` — fans events out to `core.deliveries`, honouring each company's entitlements;
- `core.claim_deliveries()` — `FOR UPDATE SKIP LOCKED`, keeps order per entity, reclaims stalled work;
- `core.processed_events` — idempotency marker committed with the handler's writes;
- retries with growing delay, then `dead` status, a retry button (`core.retry_delivery`) and replay (`core.replay_events`).

Handlers run under the `a2z_worker` role with `app.company_id` set, so RLS confines each handler
to the event's company.

## Why not Inngest / Trigger.dev now
No extra vendor, works in local tests and CI, and the guarantees are visible in SQL. The event
envelope (`@a2z/contracts`) is transport-independent, so moving to a managed queue later
(SQS/SNS, Kafka-compatible, or Inngest) changes only `core-sdk`.

## Known trade-off
Connectors call outside APIs inside the delivery transaction. If the process dies after the outside
system accepted a call but before commit, the call repeats on retry. Mitigations: QuickBooks calls carry
an idempotent `requestid`; every connector checks `core.id_map` before creating anything.
