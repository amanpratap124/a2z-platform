import { z } from "zod";

/**
 * Public API contracts (blueprint section 7). Desktop apps and partners call these with an API key.
 * Same change rules as events: add optional fields only.
 */

/** POST /v1/bidally/won-bids — a bid marked Won in the Bidally app, with its priced estimate. */
export const WonBidRequest = z.object({
  bid: z.object({
    /** The bid's id inside Bidally. Sending the same id again never creates a second job. */
    id: z.string().min(1).max(100),
    number: z.string().max(60).optional(),
    name: z.string().min(1).max(300),
    location: z.string().max(500).optional(),
    client: z
      .object({
        company: z.string().max(200).optional(),
        contact: z.string().max(200).optional(),
        email: z.string().max(320).optional(),
        phone: z.string().max(60).optional(),
      })
      .optional(),
  }),
  estimate: z.object({
    version: z.number().int().positive().optional(),
    currency: z.string().length(3).default("USD"),
    /** One line per CSI division, markups already spread in, in integer cents. */
    lines: z
      .array(
        z.object({
          code: z.string().max(20).nullable().optional(),
          description: z.string().min(1).max(500),
          cents: z.number().int().nonnegative(),
        }),
      )
      .min(1)
      .max(500),
  }),
});
export type WonBidRequest = z.infer<typeof WonBidRequest>;

export interface WonBidResponse {
  estimate_id: string;
  project_id: string;
  estimate_number: string;
  total_cents: number;
  /** true when this bid had already been received; nothing new was created. */
  already_received: boolean;
  /** The ERP job, once the ERP has opened it (usually within a second or two). */
  job: { number: string; status: string; budget_cents: number } | null;
  /** false when the company has not switched the ERP on: the award is recorded, no job is opened. */
  erp_enabled: boolean;
}
