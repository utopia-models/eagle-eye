import { serve } from "@hono/node-server";
import { buildApp } from "./app.ts";
import { loadColumns } from "./rest.ts";
import { runMigrations } from "./migrate.ts";
import { startListener, stopListener } from "./stream.ts";
import { pool } from "./db.ts";
import { deploy } from "./deploy.ts";

const HOST = process.env.EAGLE_HOST || deploy("host", "127.0.0.1");   // local-only unless the deployment says otherwise
const PORT = Number(process.env.EAGLE_PORT || 8798);

await runMigrations();
await loadColumns();
await startListener();
let stopWorker: (() => Promise<void>) | null = null;
if (process.env.EAGLE_WORKER !== "0") {
  const w = await import("./worker.ts");
  await w.startWorker();
  stopWorker = w.stopWorker;
}
const server = serve({ fetch: buildApp().fetch, hostname: HOST, port: PORT }, i => console.log(`eagle-server on http://${HOST}:${i.port}`));

const shutdown = async () => {
  await new Promise<void>(r => { server.close(() => r()); (server as any).closeIdleConnections?.(); setTimeout(r, 4000); });   // drain in-flight requests before the pool ends
  await stopWorker?.();
  await stopListener();
  await pool.end().catch(() => {});
  process.exit(0);
};
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
