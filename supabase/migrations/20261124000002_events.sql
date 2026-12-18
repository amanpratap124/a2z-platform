-- A2Z Core — event bus (transactional outbox + per-subscriber deliveries).
-- Blueprint section 6: at-least-once delivery, idempotent consumers, ordering per entity,
-- retries with growing delay, dead-letter list, replay.

create table core.outbox (
  id              uuid primary key default core.uuid_v7(),   -- event_id, time-ordered
  company_id      uuid not null references core.companies(id) on delete cascade,
  type            text not null,                              -- e.g. 'bidally.estimate.awarded'
  version         integer not null,
  entity_id       text not null,
  entity_version  bigint not null default 1,
  actor           jsonb not null,                             -- {type: user|guest|system|ai, id}
  occurred_at     timestamptz not null default now(),
  trace_id        text,
  payload         jsonb not null,
  published_at    timestamptz
);
create index outbox_unpublished on core.outbox (id) where published_at is null;
create index on core.outbox (company_id, type, occurred_at desc);

-- Modules publish inside their own transaction (rule: write + outbox row commit together).
alter table core.outbox enable row level security;
create policy company_publish on core.outbox for insert to authenticated
  with check (core.can_write(company_id));
create policy company_read on core.outbox for select to authenticated
  using (company_id in (select core.user_company_ids()));
create policy worker_scope on core.outbox for all to a2z_worker
  using (company_id = core.worker_company_id()) with check (company_id = core.worker_company_id());
grant select, insert on core.outbox to authenticated;
grant select, insert on core.outbox to a2z_worker;

-- Who listens to what. Registered by the worker at start-up from code.
-- product = entitlement required for this company to receive the event (null = always).
create table core.subscriptions (
  subscriber  text not null,
  event_type  text not null,
  product     text check (product in ('guava', 'submittals', 'bidally', 'erp', 'field')),
  primary key (subscriber, event_type)
);

create table core.deliveries (
  id               uuid primary key default core.uuid_v7(),
  outbox_id        uuid not null references core.outbox(id) on delete cascade,
  subscriber       text not null,
  company_id       uuid not null references core.companies(id) on delete cascade,
  entity_id        text not null,
  status           text not null default 'pending'
                   check (status in ('pending', 'processing', 'done', 'dead')),
  attempts         integer not null default 0,
  next_attempt_at  timestamptz not null default now(),
  locked_until     timestamptz,
  last_error       text,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (outbox_id, subscriber)
);
create index deliveries_ready on core.deliveries (subscriber, status, next_attempt_at);
create index deliveries_entity on core.deliveries (subscriber, entity_id, status);
-- Customers can see their own deliveries (sync log screen); only the system writes them.
select core.apply_company_rls('core', 'deliveries', p_read_only => true);
revoke insert, update, delete on core.deliveries from a2z_worker;

-- Idempotency: a consumer records each event it has applied, in the same transaction.
create table core.processed_events (
  subscriber    text not null,
  event_id      uuid not null,
  processed_at  timestamptz not null default now(),
  primary key (subscriber, event_id)
);

-- Move unpublished outbox rows into per-subscriber deliveries, honouring entitlements.
-- Safe to run from several workers at once (SKIP LOCKED).
create or replace function core.relay_outbox(p_batch integer default 500) returns integer
language plpgsql as $$
declare
  n integer;
begin
  with batch as (
    select id, company_id, type, entity_id
    from core.outbox
    where published_at is null
    order by id
    limit p_batch
    for update skip locked
  ), fanout as (
    insert into core.deliveries (outbox_id, subscriber, company_id, entity_id)
    select b.id, s.subscriber, b.company_id, b.entity_id
    from batch b
    join core.subscriptions s on s.event_type = b.type
    where s.product is null
       or exists (select 1 from core.entitlements e
                  where e.company_id = b.company_id and e.product = s.product and e.enabled)
    on conflict (outbox_id, subscriber) do nothing
    returning 1
  )
  update core.outbox o set published_at = now()
  from batch b where o.id = b.id;
  get diagnostics n = row_count;
  return n;
end $$;

-- Claim ready deliveries for one subscriber, keeping order per entity:
-- a delivery is skipped while an older one for the same entity is still pending/processing.
-- Stale 'processing' rows (worker died) are reclaimed after their lock expires.
create or replace function core.claim_deliveries(p_subscriber text, p_limit integer default 50,
                                                 p_lock_seconds integer default 300)
returns setof core.deliveries
language plpgsql as $$
begin
  return query
  with ready as (
    select d.id
    from core.deliveries d
    where d.subscriber = p_subscriber
      and ((d.status = 'pending' and d.next_attempt_at <= now())
           or (d.status = 'processing' and d.locked_until < now()))
      and not exists (
        select 1 from core.deliveries older
        where older.subscriber = d.subscriber
          and older.entity_id = d.entity_id
          and older.status in ('pending', 'processing')
          and older.outbox_id < d.outbox_id)
    order by d.outbox_id
    limit p_limit
    for update of d skip locked
  )
  update core.deliveries d
     set status = 'processing',
         locked_until = now() + make_interval(secs => p_lock_seconds),
         updated_at = now()
    from ready r
   where d.id = r.id
  returning d.*;
end $$;

-- Put a dead delivery back in the queue (the "retry" button on the sync log screen).
create or replace function core.retry_delivery(p_delivery uuid) returns void
language sql as $$
  update core.deliveries
     set status = 'pending', attempts = 0, next_attempt_at = now(), last_error = null, updated_at = now()
   where id = p_delivery and status = 'dead';
$$;

-- Replay: re-deliver every event of a type to one subscriber from a point in time
-- (back-fill when a company switches a product on, or after a bug fix).
create or replace function core.replay_events(p_subscriber text, p_company uuid, p_event_type text,
                                              p_since timestamptz) returns integer
language plpgsql as $$
declare
  n integer;
begin
  delete from core.processed_events pe
   using core.outbox o
   where pe.subscriber = p_subscriber and pe.event_id = o.id
     and o.company_id = p_company and o.type = p_event_type and o.occurred_at >= p_since;

  insert into core.deliveries (outbox_id, subscriber, company_id, entity_id)
  select o.id, p_subscriber, o.company_id, o.entity_id
  from core.outbox o
  where o.company_id = p_company and o.type = p_event_type and o.occurred_at >= p_since
  on conflict (outbox_id, subscriber) do update
    set status = 'pending', attempts = 0, next_attempt_at = now(), last_error = null, updated_at = now();
  get diagnostics n = row_count;
  return n;
end $$;
