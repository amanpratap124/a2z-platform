import { NangoTokenProvider } from "@a2z/connectors";
import { blobStoreFromEnv, consumeOnce, createPool, registerSubscriptions, relayOnce } from "@a2z/core-sdk";
import { buildConsumers } from "./consumers.js";
import { PlanHubSite } from "./planhub_site.js";
import { runPlanRoomFetchOnce, type PlanRoomDeps } from "./planroom.js";

/**
 * Long-running worker: relays the outbox and runs every consumer in a loop.
 * Run several copies for throughput; claiming uses SKIP LOCKED so they never clash.
 */
const db = createPool();
const consumers = buildConsumers({ tokens: new NangoTokenProvider(process.env.NANGO_SECRET_KEY ?? "") });
const idleMs = Number(process.env.WORKER_IDLE_MS ?? 500);
let stopping = false;
// Plan-room downloads (PlanHub) run only when the server has the key that unlocks stored logins.
const planRooms: PlanRoomDeps | null = process.env.PLAN_ROOM_SECRET_KEY
  ? { sites: [new PlanHubSite()], store: blobStoreFromEnv(), secretKey: process.env.PLAN_ROOM_SECRET_KEY }
  : null;

process.on("SIGTERM", () => (stopping = true));
process.on("SIGINT", () => (stopping = true));

await registerSubscriptions(db, consumers);
console.log(`worker started with ${consumers.length} consumers: ${consumers.map((c) => c.subscriber).join(", ")}`);

while (!stopping) {
  let work = 0;
  try {
    work += await relayOnce(db);
    for (const c of consumers) {
      const r = await consumeOnce(db, c);
      work += r.done + r.retried + r.dead;
      if (r.retried || r.dead) console.warn(`${c.subscriber}: ${r.retried} will retry, ${r.dead} dead-lettered`);
    }
    if (planRooms && (await runPlanRoomFetchOnce(db, planRooms))) work++;
  } catch (err) {
    console.error("worker loop error", err);
  }
  if (!work) await new Promise((r) => setTimeout(r, idleMs));
}

await db.end();
console.log("worker stopped");
