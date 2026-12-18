import { z } from "zod";
import type { Product } from "./products.js";

/**
 * Every event in the suite is defined here before any code publishes or consumes it
 * (blueprint rule 3). Rules for change (rule 6):
 *  - add optional fields only; never rename, remove or change the meaning of a field;
 *  - a breaking change is a new `version`, published alongside the old one until consumers move.
 */
export interface EventDefinition<S extends z.ZodTypeAny = z.ZodTypeAny, T extends string = string> {
  type: T;
  version: number;
  /** Module that owns (and alone publishes) this event. */
  owner: Product | "core";
  description: string;
  schema: S;
}

function defineEvent<const T extends string, S extends z.ZodTypeAny>(def: EventDefinition<S, T>): EventDefinition<S, T> {
  return def;
}

const Money = z.object({ cents: z.number().int(), currency: z.string().length(3) });
const Uuid = z.string().uuid();

export const EstimateAwarded = defineEvent({
  type: "bidally.estimate.awarded",
  version: 1,
  owner: "bidally",
  description: "A customer accepted an estimate. The ERP opens a job; accounting gets the customer and estimate.",
  schema: z.object({
    estimate_id: Uuid,
    project_id: Uuid,
    number: z.string(),
    title: z.string(),
    customer_contact_id: Uuid.nullable(),
    total: Money,
    lines: z.array(
      z.object({
        position: z.number().int(),
        description: z.string(),
        csi_section: z.string().nullable(),
        qty: z.number(),
        unit: z.string(),
        unit_cost_cents: z.number().int(),
      }),
    ),
  }),
});

export const JobCreated = defineEvent({
  type: "erp.job.created",
  version: 1,
  owner: "erp",
  description: "The ERP opened a job. Other apps and connectors (QuickBooks, Dropbox) set themselves up for it.",
  schema: z.object({
    job_id: Uuid,
    project_id: Uuid,
    estimate_id: Uuid.nullable(),
    number: z.string(),
    name: z.string(),
    budget: Money,
  }),
});

export const DocumentIngested = defineEvent({
  type: "guava.document.ingested",
  version: 1,
  owner: "guava",
  description: "A drawing set or document was uploaded and split into sheets.",
  schema: z.object({ file_id: Uuid, project_id: Uuid.nullable(), sheet_count: z.number().int() }),
});

export const SubmittalApproved = defineEvent({
  type: "submittals.submittal.approved",
  version: 1,
  owner: "submittals",
  description: "A reviewer approved a submittal. The ERP releases matching work orders.",
  schema: z.object({
    submittal_id: Uuid,
    project_id: Uuid,
    spec_section: z.string(),
    outcome: z.enum(["approved", "approved_as_noted"]),
  }),
});

export const InstallProgressed = defineEvent({
  type: "field.install.progressed",
  version: 1,
  owner: "field",
  description: "Install progress changed on site. The ERP may raise a progress invoice.",
  schema: z.object({ job_id: Uuid, percent_complete: z.number().min(0).max(100) }),
});

export const EVENTS = [EstimateAwarded, JobCreated, DocumentIngested, SubmittalApproved, InstallProgressed] as const;

export type EventType = (typeof EVENTS)[number]["type"];
export type PayloadOf<T extends EventType> = z.infer<Extract<(typeof EVENTS)[number], { type: T }>["schema"]>;

const BY_TYPE = new Map<string, EventDefinition>(EVENTS.map((e) => [`${e.type}@${e.version}`, e]));

export function getEventDefinition(type: string, version = 1): EventDefinition {
  const def = BY_TYPE.get(`${type}@${version}`);
  if (!def) throw new Error(`Unknown event ${type} v${version}: define it in @a2z/contracts first`);
  return def;
}
