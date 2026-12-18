-- A2Z Core — identity, tenancy, entitlements, shared directory, audit.
-- Blueprint rules 1, 4: one owner per record; company isolation enforced by RLS.

create extension if not exists pgcrypto;
create schema if not exists core;

-- Time-ordered UUID (v7): sortable like a ULID, native uuid type.
create or replace function core.uuid_v7() returns uuid
language sql volatile as $$
  select encode(
    set_bit(set_bit(
      overlay(uuid_send(gen_random_uuid())
              placing substring(int8send((extract(epoch from clock_timestamp()) * 1000)::bigint) from 3)
              from 1 for 6),
      52, 1), 53, 1),
    'hex')::uuid;
$$;

-- Role used by background workers. Policies scope it to one company per transaction
-- via the app.company_id setting, so a buggy handler cannot touch another company.
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'a2z_worker') then
    create role a2z_worker nologin;
  end if;
end $$;
grant a2z_worker to current_user;
grant usage on schema core to authenticated, a2z_worker;

-- ---------------------------------------------------------------- companies & people
create table core.companies (
  id          uuid primary key default core.uuid_v7(),
  name        text not null,
  region      text not null default 'us' check (region in ('us', 'ca', 'uk', 'au', 'in', 'eu')),
  created_at  timestamptz not null default now()
);

create table core.memberships (
  company_id  uuid not null references core.companies(id) on delete cascade,
  user_id     uuid not null,               -- auth.users(id) in Supabase
  role        text not null check (role in ('owner', 'admin', 'member', 'viewer')),
  created_at  timestamptz not null default now(),
  primary key (company_id, user_id)
);
create index on core.memberships (user_id);

-- Companies the signed-in user belongs to. SECURITY DEFINER avoids RLS recursion.
create or replace function core.user_company_ids() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select m.company_id from core.memberships m where m.user_id = auth.uid();
$$;

create or replace function core.has_role(p_company uuid, p_roles text[]) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from core.memberships m
    where m.company_id = p_company and m.user_id = auth.uid() and m.role = any (p_roles)
  );
$$;

create or replace function core.can_write(p_company uuid) returns boolean
language sql stable as $$
  select core.has_role(p_company, array['owner', 'admin', 'member']);
$$;

-- Company the current worker transaction acts for (set by core-sdk, never by users).
create or replace function core.worker_company_id() returns uuid
language sql stable as $$
  select nullif(current_setting('app.company_id', true), '')::uuid;
$$;

-- Standard policies for any table with a company_id column.
create or replace function core.apply_company_rls(p_schema text, p_table text, p_read_only boolean default false)
returns void language plpgsql as $$
begin
  execute format('alter table %I.%I enable row level security', p_schema, p_table);

  execute format('drop policy if exists company_read on %I.%I', p_schema, p_table);
  execute format(
    'create policy company_read on %I.%I for select to authenticated
       using (company_id in (select core.user_company_ids()))', p_schema, p_table);

  execute format('drop policy if exists worker_scope on %I.%I', p_schema, p_table);
  execute format(
    'create policy worker_scope on %I.%I for all to a2z_worker
       using (company_id = core.worker_company_id())
       with check (company_id = core.worker_company_id())', p_schema, p_table);
  execute format('grant select, insert, update, delete on %I.%I to a2z_worker', p_schema, p_table);

  if p_read_only then
    execute format('grant select on %I.%I to authenticated', p_schema, p_table);
  else
    execute format('drop policy if exists company_write on %I.%I', p_schema, p_table);
    execute format(
      'create policy company_write on %I.%I for all to authenticated
         using (core.can_write(company_id)) with check (core.can_write(company_id))', p_schema, p_table);
    execute format('grant select, insert, update, delete on %I.%I to authenticated', p_schema, p_table);
  end if;
end $$;

-- companies: members read; owners/admins update.
alter table core.companies enable row level security;
create policy company_read on core.companies for select to authenticated
  using (id in (select core.user_company_ids()));
create policy company_admin on core.companies for update to authenticated
  using (core.has_role(id, array['owner', 'admin'])) with check (core.has_role(id, array['owner', 'admin']));
create policy worker_scope on core.companies for select to a2z_worker using (id = core.worker_company_id());
grant select, update on core.companies to authenticated;
grant select on core.companies to a2z_worker;

-- memberships: members read; owners/admins manage.
alter table core.memberships enable row level security;
create policy company_read on core.memberships for select to authenticated
  using (company_id in (select core.user_company_ids()));
create policy company_admin on core.memberships for all to authenticated
  using (core.has_role(company_id, array['owner', 'admin']))
  with check (core.has_role(company_id, array['owner', 'admin']));
grant select, insert, update, delete on core.memberships to authenticated;

-- ---------------------------------------------------------------- entitlements
-- Which products a company has switched on. Core routes events only to entitled products.
create table core.entitlements (
  company_id  uuid not null references core.companies(id) on delete cascade,
  product     text not null check (product in ('guava', 'submittals', 'bidally', 'erp', 'field')),
  enabled     boolean not null default true,
  plan        text not null default 'standard',
  seats       integer,
  updated_at  timestamptz not null default now(),
  primary key (company_id, product)
);
select core.apply_company_rls('core', 'entitlements', p_read_only => true);

-- ---------------------------------------------------------------- shared directory
create table core.contacts (
  id          uuid primary key default core.uuid_v7(),
  company_id  uuid not null references core.companies(id) on delete cascade,
  kind        text not null check (kind in ('customer', 'gc', 'architect', 'vendor', 'installer', 'other')),
  name        text not null,
  email       text,
  phone       text,
  address     jsonb,
  version     bigint not null default 1,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index on core.contacts (company_id, kind);
select core.apply_company_rls('core', 'contacts');

create table core.projects (
  id                   uuid primary key default core.uuid_v7(),
  company_id           uuid not null references core.companies(id) on delete cascade,
  number               text not null,
  name                 text not null,
  customer_contact_id  uuid references core.contacts(id),
  status               text not null default 'bidding'
                       check (status in ('bidding', 'awarded', 'active', 'closed', 'lost')),
  address              jsonb,
  version              bigint not null default 1,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  unique (company_id, number)
);
select core.apply_company_rls('core', 'projects');

-- CSI MasterFormat cost codes, per company.
create table core.cost_codes (
  company_id   uuid not null references core.companies(id) on delete cascade,
  code         text not null,
  description  text not null,
  csi_section  text,
  primary key (company_id, code)
);
select core.apply_company_rls('core', 'cost_codes');

-- ---------------------------------------------------------------- guest links
-- GCs, architects, vendors act through signed, expiring, scoped links (no account).
create table core.guest_links (
  id           uuid primary key default core.uuid_v7(),
  company_id   uuid not null references core.companies(id) on delete cascade,
  scope_type   text not null,          -- e.g. 'submittal_package', 'review_session', 'punch_list'
  scope_id     uuid not null,
  permissions  text[] not null,        -- e.g. {'view','comment','stamp'}
  email        text,
  expires_at   timestamptz not null,
  revoked_at   timestamptz,
  created_by   uuid,
  created_at   timestamptz not null default now()
);
select core.apply_company_rls('core', 'guest_links');

-- ---------------------------------------------------------------- audit log (append-only)
create table core.audit_log (
  id           bigserial primary key,
  company_id   uuid not null references core.companies(id) on delete cascade,
  actor_type   text not null check (actor_type in ('user', 'guest', 'system', 'ai')),
  actor_id     text,
  action       text not null,
  target_type  text,
  target_id    text,
  detail       jsonb not null default '{}',
  at           timestamptz not null default now()
);
create index on core.audit_log (company_id, at desc);
select core.apply_company_rls('core', 'audit_log', p_read_only => true);
grant insert on core.audit_log to authenticated;
create policy company_append on core.audit_log for insert to authenticated
  with check (company_id in (select core.user_company_ids()));
grant usage on sequence core.audit_log_id_seq to authenticated, a2z_worker;

create or replace function core.audit_log_immutable() returns trigger
language plpgsql as $$
begin
  -- Deletion is allowed only for a deliberate company purge (e.g. a privacy request),
  -- which sets app.allow_audit_purge for that transaction.
  if tg_op = 'DELETE' and current_setting('app.allow_audit_purge', true) = 'on' then
    return old;
  end if;
  raise exception 'core.audit_log is append-only';
end $$;
create trigger audit_log_no_update before update or delete on core.audit_log
  for each row execute function core.audit_log_immutable();
