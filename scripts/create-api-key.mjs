#!/usr/bin/env node
// Create an API key for a company. The key is printed once and cannot be shown again.
//   node scripts/create-api-key.mjs --company <company id> [--name "Bidally desktop"] [--scopes bidally:write]
import { createHash, randomBytes } from "node:crypto";
import pg from "pg";

const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : d; };
const company = arg("company");
if (!company || !process.env.DATABASE_URL) {
  console.error("Usage: DATABASE_URL=... node scripts/create-api-key.mjs --company <company id> [--name ...] [--scopes a,b]");
  process.exit(1);
}
const secret = randomBytes(32).toString("base64url");
const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
await client.connect();
try {
  const { rows } = await client.query(
    `insert into core.api_keys (company_id, name, secret_hash, scopes) values ($1, $2, $3, $4) returning id`,
    [company, arg("name", "Bidally desktop"), createHash("sha256").update(secret).digest("hex"), arg("scopes", "bidally:write").split(",")],
  );
  console.log(`a2z_${rows[0].id}_${secret}`);
} finally {
  await client.end();
}
