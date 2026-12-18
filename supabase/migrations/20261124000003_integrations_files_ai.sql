-- A2Z Core — integration hub, sync log, files, AI usage and proposals.

-- ---------------------------------------------------------------- integration hub
-- One connection per outside system per company; every app uses it (connect once).
create table core.connections (
  id                   uuid primary key default core.uuid_v7(),
  company_id           uuid not null references core.companies(id) on delete cascade,
  provider             text not null,      -- 'quickbooks_online', 'dropbox', 'box', 'procore', ...
  status               text not null default 'connected'
                       check (status in ('connected', 'error', 'disconnected')),
  external_account_id  text,               -- e.g. QuickBooks realmId
  nango_connection_id  text,               -- OAuth tokens live in Nango, never here
  settings             jsonb not null default '{}',
  last_synced_at       timestamptz,
  last_error           text,
  created_at           timestamptz not null default now(),
  unique (company_id, provider)
);
select core.apply_company_rls('core', 'connections');

-- Our ID <-> outside system ID, per company and connector (blueprint 5, 8).
create table core.id_map (
  company_id           uuid not null references core.companies(id) on delete cascade,
  provider             text not null,
  entity_type          text not null,
  internal_id          text not null,
  external_id          text not null,
  last_synced_version  bigint,
  updated_at           timestamptz not null default now(),
  primary key (company_id, provider, entity_type, internal_id),
  unique (company_id, provider, entity_type, external_id)
);
select core.apply_company_rls('core', 'id_map', p_read_only => true);

create table core.field_mappings (
  company_id  uuid not null references core.companies(id) on delete cascade,
  provider    text not null,
  mapping     jsonb not null,
  updated_at  timestamptz not null default now(),
  primary key (company_id, provider)
);
select core.apply_company_rls('core', 'field_mappings');

-- What moved, when, and what failed — the screen customers trust automatic sync by.
create table core.sync_log (
  id           bigserial primary key,
  company_id   uuid not null references core.companies(id) on delete cascade,
  direction    text not null check (direction in ('in', 'out', 'internal')),
  system       text not null,            -- 'quickbooks_online', 'erp', ...
  entity_type  text,
  entity_id    text,
  status       text not null check (status in ('ok', 'error', 'skipped')),
  message      text,
  event_id     uuid,
  at           timestamptz not null default now()
);
create index on core.sync_log (company_id, at desc);
select core.apply_company_rls('core', 'sync_log', p_read_only => true);
grant usage on sequence core.sync_log_id_seq to a2z_worker;

-- ---------------------------------------------------------------- files
create table core.files (
  id               uuid primary key default core.uuid_v7(),
  company_id       uuid not null references core.companies(id) on delete cascade,
  project_id       uuid references core.projects(id) on delete set null,
  name             text not null,
  kind             text not null check (kind in ('drawing_set', 'sheet', 'spec', 'submittal', 'photo', 'document', 'other')),
  current_version  integer not null default 0,   -- 0 until the first upload lands
  created_by       uuid,
  created_at       timestamptz not null default now()
);
select core.apply_company_rls('core', 'files');

-- Every upload is a new version; nothing is overwritten.
create table core.file_versions (
  file_id      uuid not null references core.files(id) on delete cascade,
  company_id   uuid not null references core.companies(id) on delete cascade,
  version      integer not null,
  storage_path text not null,
  sha256       text not null,
  size_bytes   bigint not null,
  mime         text not null,
  scan_status  text not null default 'pending' check (scan_status in ('pending', 'clean', 'infected')),
  uploaded_by  uuid,
  uploaded_at  timestamptz not null default now(),
  primary key (file_id, version),
  -- Storage paths are always prefixed by the company id (blueprint 4).
  check (storage_path like company_id::text || '/%')
);
select core.apply_company_rls('core', 'file_versions');

-- ---------------------------------------------------------------- AI layer
create table core.ai_budgets (
  company_id       uuid primary key references core.companies(id) on delete cascade,
  monthly_cap_usd  numeric(12, 2) not null,
  hard_stop        boolean not null default true
);
select core.apply_company_rls('core', 'ai_budgets', p_read_only => true);

create table core.ai_usage (
  id             bigserial primary key,
  company_id     uuid not null references core.companies(id) on delete cascade,
  feature        text not null,           -- 'bidally.takeoff', 'guava.awi_check', ...
  model          text not null,
  input_tokens   integer not null,
  output_tokens  integer not null,
  cost_usd       numeric(12, 6) not null,
  user_id        uuid,
  at             timestamptz not null default now()
);
create index on core.ai_usage (company_id, at desc);
select core.apply_company_rls('core', 'ai_usage', p_read_only => true);
grant usage on sequence core.ai_usage_id_seq to a2z_worker;

-- Rule 7: AI proposes, people approve anything that moves money, leaves the company or deletes data.
create table core.ai_proposals (
  id                 uuid primary key default core.uuid_v7(),
  company_id         uuid not null references core.companies(id) on delete cascade,
  feature            text not null,
  target_type        text not null,
  target_id          text,
  proposal           jsonb not null,
  requires_approval  boolean not null,
  status             text not null default 'proposed'
                     check (status in ('proposed', 'approved', 'edited', 'rejected', 'applied')),
  decided_by         uuid,
  decided_at         timestamptz,
  created_at         timestamptz not null default now()
);
select core.apply_company_rls('core', 'ai_proposals');

-- Month-to-date AI spend for a company.
create or replace function core.ai_spend_this_month(p_company uuid) returns numeric
language sql stable as $$
  select coalesce(sum(cost_usd), 0)
  from core.ai_usage
  where company_id = p_company and at >= date_trunc('month', now());
$$;
