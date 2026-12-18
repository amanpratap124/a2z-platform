#!/usr/bin/env node
// Applies supabase/migrations/*.sql in order, once each, tracked in public.a2z_migrations.
// In production prefer `supabase db push`; this runner is for local development, tests and CI.
// Set SUPABASE_SHIM=1 to load supabase/tests/00_supabase_shim.sql first (plain Postgres only).
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import pg from "pg";

const ROOT = new URL("..", import.meta.url).pathname;
const url = process.env.DATABASE_URL;
if (!url) {
  console.error("DATABASE_URL is not set");
  process.exit(1);
}

const client = new pg.Client({ connectionString: url });
await client.connect();
try {
  if (process.env.SUPABASE_SHIM === "1") {
    await client.query(readFileSync(join(ROOT, "supabase/tests/00_supabase_shim.sql"), "utf8"));
  }
  await client.query(`create table if not exists public.a2z_migrations (
    name text primary key, applied_at timestamptz not null default now())`);
  const done = new Set((await client.query("select name from public.a2z_migrations")).rows.map((r) => r.name));
  const files = readdirSync(join(ROOT, "supabase/migrations")).filter((f) => f.endsWith(".sql")).sort();
  for (const f of files) {
    if (done.has(f)) continue;
    const sql = readFileSync(join(ROOT, "supabase/migrations", f), "utf8");
    await client.query("begin");
    try {
      await client.query(sql);
      await client.query("insert into public.a2z_migrations (name) values ($1)", [f]);
      await client.query("commit");
      console.log(`applied ${f}`);
    } catch (err) {
      await client.query("rollback");
      console.error(`failed ${f}: ${err.message}`);
      process.exit(1);
    }
  }
} finally {
  await client.end();
}
