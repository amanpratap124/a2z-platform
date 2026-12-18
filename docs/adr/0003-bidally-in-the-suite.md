# ADR 0003 — Bidally joins the suite as an app that talks over the public API

**Status:** accepted · 2026-11-25

## Context
Bidally (bid management, takeoff, estimate, proposal on the Guava PDF engine) existed as a separate
Electron/browser app with its data in IndexedDB on each computer. It needed to move into the suite
and feed the ERP.

## Decision
- Bidally's source lives in `apps/bidally`, unchanged in structure, with its own npm install and tests.
- It connects through the suite's public API with a per-company API key, exactly as a third-party
  tool would (blueprint rules 2 and 10): `POST /v1/bidally/won-bids`.
- The API hands the request to the Bidally module (`receiveWonBid`), which makes the customer,
  project and estimate and publishes `bidally.estimate.awarded`. The ERP opens the job from that
  event. No new event type was needed.
- One budget line per CSI division, markups spread in, in whole cents, so job budget = bid total.
- The same bid id never creates a second estimate or job (ID map + advisory lock per bid).

## Not done yet
- Bidally's own records still live on each computer. Moving them to the shared database is the next
  step; the stores were designed one-table-per-store for that.
- A change to the estimate after the award is not pushed to the ERP; that belongs to change orders.
- Bidally's direct QuickBooks connection remains. A company using both should let the suite's
  connector send to QuickBooks and turn off "send on Won" in Bidally's QuickBooks app, or QuickBooks
  gets two estimates.
