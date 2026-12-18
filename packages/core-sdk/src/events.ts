import { z } from "zod";
import {
  getEventDefinition,
  type Actor,
  type EventEnvelope,
  type EventType,
  type PayloadOf,
  type Product,
} from "@a2z/contracts";
import { asWorker, withTx, type Db, type Tx } from "./db.js";

// ------------------------------------------------------------------ publish

export interface PublishInput<T extends EventType> {
  companyId: string;
  type: T;
  version?: number;
  entityId: string;
  entityVersion?: number;
  actor: Actor;
  payload: PayloadOf<T>;
  traceId?: string | null;
}

/**
 * Write an event to the outbox inside the caller's transaction, so the business change
 * and the event commit (or roll back) together. Payloads are validated strictly against
 * the contract: unknown fields are rejected so typos never ship.
 */
export async function publish<T extends EventType>(tx: Tx, input: PublishInput<T>): Promise<string> {
  const def = getEventDefinition(input.type, input.version ?? 1);
  const schema = def.schema instanceof z.ZodObject ? def.schema.strict() : def.schema;
  const payload = schema.parse(input.payload);
  const { rows } = await tx.query<{ id: string }>(
    `insert into core.outbox (company_id, type, version, entity_id, entity_version, actor, trace_id, payload)
     values ($1, $2, $3, $4, $5, $6, $7, $8) returning id`,
    [
      input.companyId,
      def.type,
      def.version,
      input.entityId,
      input.entityVersion ?? 1,
      JSON.stringify(input.actor),
      input.traceId ?? null,
      JSON.stringify(payload),
    ],
  );
  return rows[0]!.id;
}

// ------------------------------------------------------------------ consumers

export interface HandlerContext<T extends EventType = EventType> {
  /** Transaction scoped to the event's company (RLS role a2z_worker). */
  tx: Tx;
  event: EventEnvelope<PayloadOf<T>>;
  /** Publish a follow-up event for the same company, in the same transaction. */
  publish: <U extends EventType>(input: Omit<PublishInput<U>, "companyId" | "traceId">) => Promise<string>;
}

export type Handler<T extends EventType = EventType> = (ctx: HandlerContext<T>) => Promise<void>;

export interface Consumer {
  /** Stable name, e.g. 'erp', 'connector:quickbooks_online'. */
  subscriber: string;
  /** Entitlement the company needs for this consumer to receive events (null = always). */
  product: Product | null;
  handlers: { [K in EventType]?: Handler<K> };
}

export function defineConsumer(c: Consumer): Consumer {
  return c;
}

/** Make core.subscriptions match the consumers in code (adds new, removes stale). */
export async function registerSubscriptions(db: Db, consumers: Consumer[]): Promise<void> {
  await withTx(db, async (tx) => {
    for (const c of consumers) {
      const types = Object.keys(c.handlers);
      await tx.query(`delete from core.subscriptions where subscriber = $1 and not (event_type = any($2))`, [
        c.subscriber,
        types,
      ]);
      for (const t of types) {
        await tx.query(
          `insert into core.subscriptions (subscriber, event_type, product) values ($1, $2, $3)
           on conflict (subscriber, event_type) do update set product = excluded.product`,
          [c.subscriber, t, c.product],
        );
      }
    }
  });
}

/** Fan unpublished outbox rows out to subscribers. Returns the number of events relayed. */
export async function relayOnce(db: Db, batch = 500): Promise<number> {
  const { rows } = await db.query<{ n: number }>("select core.relay_outbox($1) as n", [batch]);
  return rows[0]!.n;
}

export interface ConsumeOptions {
  limit?: number;
  /** Delay before each retry, in seconds. Blueprint: about 1 min, 5 min, 30 min, 2 h. */
  backoffSeconds?: number[];
  /** Attempts before a delivery goes to the dead-letter list. */
  maxAttempts?: number;
  lockSeconds?: number;
}

export interface ConsumeResult {
  done: number;
  retried: number;
  dead: number;
}

const DEFAULT_BACKOFF = [60, 300, 1800, 7200];

interface DeliveryRow {
  id: string;
  outbox_id: string;
  company_id: string;
  attempts: number;
}

interface OutboxRow {
  id: string;
  company_id: string;
  type: string;
  version: number;
  entity_id: string;
  entity_version: number;
  actor: Actor;
  occurred_at: Date;
  trace_id: string | null;
  payload: unknown;
}

/** Claim and process ready deliveries for one consumer. Safe to run in parallel workers. */
export async function consumeOnce(db: Db, consumer: Consumer, opts: ConsumeOptions = {}): Promise<ConsumeResult> {
  const backoff = opts.backoffSeconds ?? DEFAULT_BACKOFF;
  const maxAttempts = opts.maxAttempts ?? backoff.length + 1;
  const { rows: claimed } = await db.query<DeliveryRow>(
    "select id, outbox_id, company_id, attempts from core.claim_deliveries($1, $2, $3)",
    [consumer.subscriber, opts.limit ?? 50, opts.lockSeconds ?? 300],
  );

  const result: ConsumeResult = { done: 0, retried: 0, dead: 0 };
  for (const d of claimed) {
    try {
      await withTx(db, async (tx) => {
        const { rows } = await tx.query<OutboxRow>("select * from core.outbox where id = $1", [d.outbox_id]);
        const row = rows[0];
        if (!row) throw new Error(`outbox row ${d.outbox_id} missing`);

        // Idempotency marker commits with the handler's writes; a repeat delivery is a no-op.
        const first = await tx.query(
          `insert into core.processed_events (subscriber, event_id) values ($1, $2)
           on conflict do nothing returning 1`,
          [consumer.subscriber, row.id],
        );
        const handler = consumer.handlers[row.type as EventType] as Handler | undefined;
        if (first.rowCount && handler) {
          const def = getEventDefinition(row.type, row.version);
          const event: EventEnvelope = {
            event_id: row.id,
            type: row.type,
            version: row.version,
            company_id: row.company_id,
            entity_id: row.entity_id,
            entity_version: row.entity_version,
            actor: row.actor,
            occurred_at: row.occurred_at.toISOString(),
            trace_id: row.trace_id,
            // Consumers accept unknown (newer, additive) fields.
            payload: def.schema instanceof z.ZodObject ? def.schema.passthrough().parse(row.payload) : def.schema.parse(row.payload),
          };
          await asWorker(tx, row.company_id, () =>
            handler({
              tx,
              event: event as HandlerContext["event"],
              publish: (input) =>
                publish(tx, { ...input, companyId: row.company_id, traceId: row.trace_id } as PublishInput<EventType>),
            }),
          );
        }
        await tx.query("update core.deliveries set status = 'done', locked_until = null, updated_at = now() where id = $1", [d.id]);
      });
      result.done++;
    } catch (err) {
      const attempts = d.attempts + 1;
      const isDead = attempts >= maxAttempts;
      const delay = backoff[Math.min(attempts - 1, backoff.length - 1)] ?? 0;
      const message = err instanceof Error ? err.message : String(err);
      await withTx(db, async (tx) => {
        await tx.query(
          `update core.deliveries
              set status = $2, attempts = $3, next_attempt_at = now() + make_interval(secs => $4),
                  last_error = $5, locked_until = null, updated_at = now()
            where id = $1`,
          [d.id, isDead ? "dead" : "pending", attempts, delay, message.slice(0, 2000)],
        );
        await tx.query(
          `insert into core.sync_log (company_id, direction, system, status, message, event_id)
           values ($1, 'internal', $2, 'error', $3, $4)`,
          [d.company_id, consumer.subscriber, `${isDead ? "Gave up" : "Will retry"} after attempt ${attempts}: ${message}`.slice(0, 2000), d.outbox_id],
        );
      });
      if (isDead) result.dead++;
      else result.retried++;
    }
  }
  return result;
}

/** Put a dead delivery back in the queue (the sync log's retry button). */
export async function retryDelivery(db: Db, deliveryId: string): Promise<void> {
  await db.query("select core.retry_delivery($1)", [deliveryId]);
}

/** Re-deliver past events to a subscriber, e.g. back-fill when a product is switched on. */
export async function replayEvents(
  db: Db,
  args: { subscriber: string; companyId: string; eventType: EventType; since: Date },
): Promise<number> {
  const { rows } = await db.query<{ n: number }>("select core.replay_events($1, $2, $3, $4) as n", [
    args.subscriber,
    args.companyId,
    args.eventType,
    args.since,
  ]);
  return rows[0]!.n;
}
