import { newId } from "@a2z/contracts";
import { createPool, type Db } from "@a2z/core-sdk";
import type { HttpClient, HttpRequest, TokenProvider } from "@a2z/connectors";

export const hasDb = Boolean(process.env.DATABASE_URL);
export const db: Db = hasDb ? createPool() : (undefined as unknown as Db);

/** Wipe all data between tests (owner connection, bypasses RLS). */
export async function resetDb(): Promise<void> {
  await db.query(`truncate core.companies, core.subscriptions, core.processed_events cascade`);
}

export interface Seed {
  companyA: string;
  companyB: string;
  userA: string; // member of A
  viewerA: string; // viewer of A
  userB: string; // member of B
  customerA: string;
  projectA: string;
  projectB: string;
}

export async function seed(): Promise<Seed> {
  const s: Seed = {
    companyA: newId(),
    companyB: newId(),
    userA: newId(),
    viewerA: newId(),
    userB: newId(),
    customerA: newId(),
    projectA: newId(),
    projectB: newId(),
  };
  await db.query(`insert into core.companies (id, name) values ($1, 'Acme Millwork'), ($2, 'Beta Casework')`, [s.companyA, s.companyB]);
  await db.query(
    `insert into core.memberships (company_id, user_id, role) values
       ($1, $3, 'member'), ($1, $4, 'viewer'), ($2, $5, 'member')`,
    [s.companyA, s.companyB, s.userA, s.viewerA, s.userB],
  );
  await db.query(
    `insert into core.contacts (id, company_id, kind, name, email) values ($1, $2, 'gc', 'Turner Construction', 'pm@turner.example')`,
    [s.customerA, s.companyA],
  );
  await db.query(
    `insert into core.projects (id, company_id, number, name, customer_contact_id) values
       ($1, $3, 'P-114', 'Riverside Medical Center', $5), ($2, $4, 'P-900', 'Beta Office', null)`,
    [s.projectA, s.projectB, s.companyA, s.companyB, s.customerA],
  );
  return s;
}

/** Records every outside API call and answers like QuickBooks / Dropbox would. */
export function fakeHttp() {
  const calls: HttpRequest[] = [];
  let nextId = 100;
  const http: HttpClient = async (req) => {
    calls.push(req);
    if (req.url.includes("/customer")) return { status: 200, json: { Customer: { Id: String(nextId++) } } };
    if (req.url.includes("/estimate")) return { status: 200, json: { Estimate: { Id: String(nextId++) } } };
    if (req.url.includes("create_folder_batch")) return { status: 200, json: { entries: [] } };
    return { status: 404, json: { error: "unexpected call" } };
  };
  return { http, calls };
}

export const fakeTokens: TokenProvider = { accessToken: async () => "test-token" };
