import { createPool } from "@a2z/core-sdk";
import { createApiServer } from "./server.js";

const db = createPool();
const port = Number(process.env.PORT ?? 8787);
const server = createApiServer(db);
server.listen(port, () => console.log(`A2Z API listening on http://localhost:${port}`));

const stop = () => server.close(() => db.end().then(() => process.exit(0)));
process.on("SIGTERM", stop);
process.on("SIGINT", stop);
