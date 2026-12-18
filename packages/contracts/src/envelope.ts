import { z } from "zod";

/** Who caused an event. AI actions are always attributed (blueprint rule 7). */
export const Actor = z.object({
  type: z.enum(["user", "guest", "system", "ai"]),
  id: z.string().optional(),
});
export type Actor = z.infer<typeof Actor>;

/** Envelope carried by every event (blueprint section 6). */
export const EventEnvelope = z.object({
  event_id: z.string().uuid(),
  type: z.string().regex(/^[a-z]+\.[a-z_]+\.[a-z_]+$/, "type must be <module>.<entity>.<verb>"),
  version: z.number().int().positive(),
  company_id: z.string().uuid(),
  entity_id: z.string().min(1),
  entity_version: z.number().int().positive(),
  actor: Actor,
  occurred_at: z.string(),
  trace_id: z.string().nullable(),
  payload: z.unknown(),
});
export type EventEnvelope<P = unknown> = Omit<z.infer<typeof EventEnvelope>, "payload"> & { payload: P };
