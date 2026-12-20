import { fileURLToPath } from "node:url";
import { blobStoreFromEnv, createPool, JwtVerifier } from "@a2z/core-sdk";
import { createApiServer } from "./server.js";

const db = createPool();
const port = Number(process.env.PORT ?? 8787);
const devSecret = process.env.A2Z_DEV_LOGIN === "1" && process.env.NODE_ENV !== "production" ? process.env.SUPABASE_JWT_SECRET : undefined;
const server = createApiServer(db, {
  store: blobStoreFromEnv(),
  jwt: JwtVerifier.fromEnv(),
  devLogin: devSecret ? { secret: devSecret } : undefined,
  publicConfig: { supabaseUrl: process.env.SUPABASE_URL, supabaseAnonKey: process.env.SUPABASE_ANON_KEY },
  webRoot: process.env.WEB_ROOT ?? fileURLToPath(new URL("../../../apps/web", import.meta.url)),
  // Guava PDF's web build (a checkout of the guava-pdf repo), served at /guava/ when set
  guavaRoot: process.env.GUAVA_WEB_ROOT || undefined,
  // encrypts plan-room (PlanHub) passwords; the worker holds the same key to use them
  planRoomKey: process.env.PLAN_ROOM_SECRET_KEY || undefined,
});
server.listen(port, () => console.log(`A2Z API listening on http://localhost:${port}`));

const stop = () => server.close(() => db.end().then(() => process.exit(0)));
process.on("SIGTERM", stop);
process.on("SIGINT", stop);
