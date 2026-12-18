-- Document Hub: the one source of drawings, specs and markups for every product.
--
-- A file is uploaded once (core.files / core.file_versions). Its pages become sheet revisions in
-- one sheet register per project. Bidally takeoff, Guava PDF markups, Submittals stamps and Guava
-- Field dimensions are all rows in core.markups that point at a sheet revision; no product keeps
-- its own copy of a drawing. The Document Hub lives in Core (not in a product module) because every
-- product reads it, and products may only share data through Core, events and the public API.

-- ---------------------------------------------------------------- project codes
-- Every project gets a short code used everywhere after (files, estimates, submittals, QuickBooks,
-- Dropbox). Default format: <prefix>-<year>-<3-digit sequence>, e.g. A2Z-2026-014.
alter table core.companies add column project_code_prefix text not null default 'P'
  check (project_code_prefix ~ '^[A-Z0-9]{1,8}$');

alter table core.projects add column code text;
alter table core.projects add column source jsonb;   -- where the bid came from: {"kind":"email"|"procore"|"buildingconnected"|"manual", ...}
create unique index projects_company_code on core.projects (company_id, code) where code is not null;

create table core.project_code_counters (
  company_id  uuid not null references core.companies(id) on delete cascade,
  year        integer not null,
  last_value  integer not null default 0,
  primary key (company_id, year)
);
select core.apply_company_rls('core', 'project_code_counters');

-- Next code for a company. Row lock on the counter keeps codes unique and gap-free under concurrency.
create or replace function core.next_project_code(p_company uuid, p_year integer default extract(year from now())::int)
returns text language plpgsql as $$
declare
  v_prefix text;
  v_n integer;
begin
  select project_code_prefix into v_prefix from core.companies where id = p_company;
  if v_prefix is null then raise exception 'company % not found', p_company; end if;
  insert into core.project_code_counters (company_id, year, last_value) values (p_company, p_year, 1)
  on conflict (company_id, year) do update set last_value = core.project_code_counters.last_value + 1
  returning last_value into v_n;
  return v_prefix || '-' || p_year || '-' || lpad(v_n::text, 3, '0');
end $$;

-- ---------------------------------------------------------------- sheet register
create table core.sheets (
  id                   uuid primary key default core.uuid_v7(),
  company_id           uuid not null references core.companies(id) on delete cascade,
  project_id           uuid not null references core.projects(id) on delete cascade,
  number               text not null,                 -- 'A-101'; for unnumbered pages '<file>#<page>'
  title                text not null default '',
  discipline           text not null default '',      -- 'A', 'I', 'M', 'SD' (shop drawings) ...
  current_revision_id  uuid,                          -- set once the first revision lands
  archived             boolean not null default false,
  created_at           timestamptz not null default now(),
  unique (project_id, number)
);
create index on core.sheets (company_id, project_id);
select core.apply_company_rls('core', 'sheets');

-- One row per page per upload. 'stage' follows the millwork flow: issued (architect's set),
-- afm (approved for field measure), fv (field verified), released (to production).
create table core.sheet_revisions (
  id            uuid primary key default core.uuid_v7(),
  company_id    uuid not null references core.companies(id) on delete cascade,
  sheet_id      uuid not null references core.sheets(id) on delete cascade,
  file_id       uuid not null references core.files(id) on delete cascade,
  file_version  integer not null,
  page          integer not null check (page >= 0),   -- 0-based, as in Guava Exchange
  rev           text not null default '',             -- revision label read from the title block
  stage         text not null default 'issued' check (stage in ('issued', 'afm', 'fv', 'released')),
  status        text not null default 'current' check (status in ('current', 'superseded')),
  scale         jsonb,                                -- {"factor":0.0169,"unit":"ft-in","label":"1/4\" = 1'-0\""}
  width_pt      numeric(10, 2),
  height_pt     numeric(10, 2),
  created_by    uuid,
  created_at    timestamptz not null default now(),
  foreign key (file_id, file_version) references core.file_versions(file_id, version)
);
create index on core.sheet_revisions (sheet_id, created_at desc);
create unique index sheet_revisions_one_current on core.sheet_revisions (sheet_id) where status = 'current';
create unique index sheet_revisions_page on core.sheet_revisions (file_id, file_version, page);
select core.apply_company_rls('core', 'sheet_revisions');

alter table core.sheets add constraint sheets_current_revision_fk
  foreign key (current_revision_id) references core.sheet_revisions(id) deferrable initially deferred;

-- ---------------------------------------------------------------- markups (all products)
-- 'data' holds one Guava Exchange markup record (kind, geometry, style, measure, text ...), so any
-- product that speaks Guava Exchange can read and write it. 'source' says which product drew it and
-- 'layer' groups it (takeoff, review, field-dims, submittal-stamp ...). Products toggle layers on
-- one shared sheet instead of copying the PDF.
create table core.markups (
  id                 uuid primary key default core.uuid_v7(),
  company_id         uuid not null references core.companies(id) on delete cascade,
  sheet_revision_id  uuid not null references core.sheet_revisions(id) on delete cascade,
  source             text not null check (source in ('guava', 'bidally', 'submittals', 'field', 'erp', 'core')),
  layer              text not null default '',
  kind               text not null,                   -- Guava Exchange kind: m_length, cloud, textbox ...
  data               jsonb not null,
  review             text not null default 'ok' check (review in ('ok', 'check')),  -- 'check' = carried to a changed sheet
  carried_from       uuid references core.markups(id) on delete set null,
  author             text not null default '',
  version            bigint not null default 1,
  deleted_at         timestamptz,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);
create index on core.markups (sheet_revision_id) where deleted_at is null;
select core.apply_company_rls('core', 'markups');
