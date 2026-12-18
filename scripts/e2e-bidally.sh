#!/usr/bin/env bash
# Real end-to-end check of Bidally -> ERP: throwaway Postgres, the API, the worker, Bidally served
# to a real browser, a bid marked Won in the app, and the job the ERP opens. Nothing is simulated.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PGBIN="${PGBIN:-$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1)}"
PGPORT=54332; APIPORT=8797; WEBPORT=8796
DATA="$(mktemp -d /tmp/a2z-e2e-XXXXXX)"
run_pg() { if [ "$(id -u)" = "0" ]; then su postgres -s /bin/bash -c "$*"; else bash -c "$*"; fi; }

chmod 777 "$DATA"
run_pg "$PGBIN/initdb -D $DATA/db -U postgres --auth=trust >/dev/null"
run_pg "$PGBIN/pg_ctl -D $DATA/db -o '-p $PGPORT -k /tmp' -l $DATA/pg.log -w start >/dev/null"
PIDS=()
cleanup() { for p in "${PIDS[@]:-}"; do kill "$p" 2>/dev/null || true; done; run_pg "$PGBIN/pg_ctl -D $DATA/db -m fast stop >/dev/null" || true; rm -rf "$DATA"; }
trap cleanup EXIT

export DATABASE_URL="postgres://postgres@127.0.0.1:$PGPORT/postgres"
cd "$ROOT"
SUPABASE_SHIM=1 node scripts/migrate.mjs >/dev/null
COMPANY="Acme Millwork"
CID=$(psql -At "$DATABASE_URL" -c "insert into core.companies (name) values ('$COMPANY') returning id" | head -1)
psql -q "$DATABASE_URL" -c "insert into core.entitlements (company_id, product) values ('$CID','bidally'),('$CID','erp')"
KEY=$(node scripts/create-api-key.mjs --company "$CID")

PORT=$APIPORT npx tsx services/api/src/main.ts >"$DATA/api.log" 2>&1 & PIDS+=($!)
WORKER_IDLE_MS=200 npx tsx services/worker/src/main.ts >"$DATA/worker.log" 2>&1 & PIDS+=($!)
(cd apps/bidally && python3 -m http.server $WEBPORT >/dev/null 2>&1) & PIDS+=($!)
for i in $(seq 1 40); do curl -sf "http://127.0.0.1:$APIPORT/healthz" >/dev/null && break; sleep 0.25; done

set +e
BD_URL="http://localhost:$WEBPORT/" A2Z_API_URL="http://127.0.0.1:$APIPORT" A2Z_API_KEY="$KEY" A2Z_COMPANY="$COMPANY" \
  NODE_PATH="${NODE_PATH:-$(npm root -g)}" node apps/bidally/tests/erp_live.cjs
CODE=$?
set -e
echo
echo "In the suite's database:"
psql -At -F ' | ' "$DATABASE_URL" \
  -c "select 'job ' || number, name, '\$' || to_char(budget_cents / 100.0, 'FM999,999,990.00') from erp.jobs" \
  -c "select '  budget line ' || coalesce(csi_section, ''), description, '\$' || to_char(budget_cents / 100.0, 'FM999,999,990.00') from erp.budget_lines order by position" \
  -c "select 'customer', name, coalesce(email, '') from core.contacts" \
  -c "select 'jobs: ' || (select count(*) from erp.jobs) || ', estimates: ' || (select count(*) from bidally.estimates) || ', award events: ' || (select count(*) from core.outbox where type = 'bidally.estimate.awarded')"
[ $CODE -ne 0 ] && { echo "--- api.log"; tail -20 "$DATA/api.log"; echo "--- worker.log"; tail -20 "$DATA/worker.log"; }
exit $CODE
