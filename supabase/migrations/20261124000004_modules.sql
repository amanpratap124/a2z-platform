-- Product module schemas. Each module owns its schema; no module reads another's tables
-- (enforced in code by scripts/check-boundaries.mjs).
-- Phase 0 ships the first real flow: Bidally estimate awarded -> ERP job created.

create schema if not exists guava;
create schema if not exists submittals;
create schema if not exists bidally;
create schema if not exists erp;
create schema if not exists field;
grant usage on schema guava, submittals, bidally, erp, field to authenticated, a2z_worker;

-- ---------------------------------------------------------------- bidally
create table bidally.estimates (
  id                   uuid primary key default core.uuid_v7(),
  company_id           uuid not null references core.companies(id) on delete cascade,
  project_id           uuid not null references core.projects(id),
  number               text not null,
  title                text not null,
  customer_contact_id  uuid references core.contacts(id),
  currency             text not null default 'USD',
  status               text not null default 'draft'
                       check (status in ('draft', 'sent', 'awarded', 'lost')),
  version              bigint not null default 1,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  unique (company_id, number)
);
select core.apply_company_rls('bidally', 'estimates');

create table bidally.estimate_lines (
  id               uuid primary key default core.uuid_v7(),
  estimate_id      uuid not null references bidally.estimates(id) on delete cascade,
  company_id       uuid not null references core.companies(id) on delete cascade,
  position         integer not null,
  description      text not null,
  csi_section      text,
  qty              numeric(14, 3) not null check (qty >= 0),
  unit             text not null,                -- 'ea', 'lf', 'sf'
  unit_cost_cents  bigint not null check (unit_cost_cents >= 0),
  unique (estimate_id, position)
);
select core.apply_company_rls('bidally', 'estimate_lines');

-- ---------------------------------------------------------------- erp
create table erp.jobs (
  id            uuid primary key default core.uuid_v7(),
  company_id    uuid not null references core.companies(id) on delete cascade,
  project_id    uuid not null references core.projects(id),
  estimate_id   uuid,                 -- reference only: Bidally owns estimates
  number        text not null,
  name          text not null,
  budget_cents  bigint not null default 0,
  currency      text not null default 'USD',
  status        text not null default 'open'
                check (status in ('open', 'in_production', 'installing', 'closed')),
  version       bigint not null default 1,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (company_id, number),
  unique (company_id, estimate_id)    -- one job per awarded estimate (idempotency backstop)
);
select core.apply_company_rls('erp', 'jobs');

create table erp.budget_lines (
  id            uuid primary key default core.uuid_v7(),
  job_id        uuid not null references erp.jobs(id) on delete cascade,
  company_id    uuid not null references core.companies(id) on delete cascade,
  position      integer not null,
  description   text not null,
  csi_section   text,
  budget_cents  bigint not null,
  unique (job_id, position)
);
select core.apply_company_rls('erp', 'budget_lines');
