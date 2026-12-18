-- API keys: how desktop apps (Bidally, Guava PDF) and partners call the suite's public API.
-- Only a SHA-256 hash of the secret is stored; the key itself is shown once, when created.
create table core.api_keys (
  id            uuid primary key default core.uuid_v7(),
  company_id    uuid not null references core.companies(id) on delete cascade,
  name          text not null,
  secret_hash   text not null,
  scopes        text[] not null default '{}',     -- e.g. {'bidally:write'}
  created_by    uuid,
  created_at    timestamptz not null default now(),
  last_used_at  timestamptz,
  revoked_at    timestamptz
);
create index on core.api_keys (company_id);

-- Owners and admins can see and revoke their company's keys; hashes are never exposed to them.
alter table core.api_keys enable row level security;
create policy company_admin_read on core.api_keys for select to authenticated
  using (core.has_role(company_id, array['owner', 'admin']));
create policy company_admin_revoke on core.api_keys for update to authenticated
  using (core.has_role(company_id, array['owner', 'admin']))
  with check (core.has_role(company_id, array['owner', 'admin']));
grant select (id, company_id, name, scopes, created_by, created_at, last_used_at, revoked_at) on core.api_keys to authenticated;
grant update (revoked_at) on core.api_keys to authenticated;
