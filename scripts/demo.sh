#!/usr/bin/env bash
# Starts a throwaway Postgres 16, applies the migrations (with the Supabase shim) and runs
# the whole test suite against it. Used locally and in CI.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PGBIN="${PGBIN:-$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1)}"
PORT="${PGPORT_DEMO:-54331}"
DATA="$(mktemp -d /tmp/a2z-pg-XXXXXX)"

run_pg() {
  # Postgres refuses to run as root; use the postgres user when we are root.
  if [ "$(id -u)" = "0" ]; then su postgres -s /bin/bash -c "$*"; else bash -c "$*"; fi
}

chmod 777 "$DATA"
run_pg "$PGBIN/initdb -D $DATA/db -U postgres --auth=trust >/dev/null"
run_pg "$PGBIN/pg_ctl -D $DATA/db -o '-p $PORT -k /tmp' -l $DATA/pg.log -w start >/dev/null"
cleanup() { run_pg "$PGBIN/pg_ctl -D $DATA/db -m fast stop >/dev/null" || true; rm -rf "$DATA"; }
trap cleanup EXIT

export DATABASE_URL="postgres://postgres@127.0.0.1:$PORT/postgres"
SUPABASE_SHIM=1 node "$ROOT/scripts/migrate.mjs" >/dev/null
cd "$ROOT" && npx tsx scripts/demo.mts
