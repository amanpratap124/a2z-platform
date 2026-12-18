# ADR 0001 — Modular monolith first, services later

**Status:** accepted · 2026-11-24

## Context
Five products (Guava PDF, Submittal Hub, Bidally, ERP, field app) must each be sellable alone,
work together automatically, and be replaceable by a competitor's tool. The team is two people
building with Claude.

## Options
1. Separate services and databases per product from day one.
2. One codebase and one Postgres, with hard module boundaries; split later.

## Decision
Option 2. One monorepo, one Postgres with a schema per module, and three enforced rules:
- modules import only `@a2z/contracts`, `@a2z/core-sdk` and `@a2z/ai` (`scripts/check-boundaries.mjs`);
- modules never read or write another module's schema (same script, checked in CI);
- modules talk only through events in `core.outbox` and public APIs.

## Consequences
- One deploy, one database to back up, one set of migrations: affordable for two people.
- Because the boundaries are enforced, any module can later move to its own service and database
  without changing its consumers: only the transport under `core-sdk` changes.
- Heaviest workloads (PDF processing, AI jobs) move out first, as separate workers.
