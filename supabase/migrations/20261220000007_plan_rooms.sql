-- Plan rooms: fetch bid drawings from sites with no API (PlanHub first).
--
-- PlanHub has no public API, so the worker signs in to its website as the company's estimator
-- and downloads the plan set of a project the company was invited to. The password is stored
-- encrypted with a key that only the API and worker hold (PLAN_ROOM_SECRET_KEY); the database
-- only ever sees ciphertext. Downloaded PDFs go into the Document Hub like any upload.

create table core.plan_room_logins (
  company_id  uuid not null references core.companies(id) on delete cascade,
  provider    text not null check (provider in ('planhub')),
  username    text not null,
  secret      bytea not null,                   -- AES-256-GCM: 12-byte iv | 16-byte tag | ciphertext
  created_by  uuid,
  updated_at  timestamptz not null default now(),
  last_ok_at  timestamptz,                      -- last successful sign-in by the worker
  last_error  text,
  primary key (company_id, provider)
);
select core.apply_company_rls('core', 'plan_room_logins');
-- Members may see that a login exists and its user name, never the encrypted secret.
revoke select on core.plan_room_logins from authenticated;
grant select (company_id, provider, username, created_by, updated_at, last_ok_at, last_error) on core.plan_room_logins to authenticated;

create table core.plan_room_fetches (
  id            uuid primary key default core.uuid_v7(),
  company_id    uuid not null references core.companies(id) on delete cascade,
  project_id    uuid not null references core.projects(id) on delete cascade,
  provider      text not null check (provider in ('planhub')),
  url           text not null check (url ~ '^https://'),
  status        text not null default 'pending' check (status in ('pending', 'running', 'done', 'failed')),
  attempts      integer not null default 0,
  message       text,
  files         jsonb not null default '[]'::jsonb, -- [{name, file_id, pages}]
  requested_by  uuid,
  created_at    timestamptz not null default now(),
  started_at    timestamptz,
  finished_at   timestamptz
);
create index on core.plan_room_fetches (status, created_at);
create index on core.plan_room_fetches (company_id, project_id, created_at desc);
select core.apply_company_rls('core', 'plan_room_fetches');
