import { serve } from "@hono/node-server";
import { buildApp } from "./app.ts";
import { buildConsoleApp } from "./console.ts";
// Eagle products step 3: EAGLE_ROLE=console is the internal fleet-ops API (loopback :8794, no worker, no feed pre-warm); the default is the product.
const CONSOLE = process.env.EAGLE_ROLE === "console";
import { loadColumns } from "./rest.ts";
import { runMigrations } from "./migrate.ts";
import { startListener, stopListener } from "./stream.ts";
import { pool, asOwner, workspaceIdBySlug } from "./db.ts";
import { OWNER } from "./owner.ts";
import { deploy } from "./deploy.ts";
import { buildFeed, feedBody } from "./feed.ts";

const HOST = process.env.EAGLE_HOST || deploy("host", "127.0.0.1");   // local-only unless the deployment says otherwise
const PORT = Number(process.env.EAGLE_PORT || 8798);

if (!CONSOLE) await runMigrations();   // the product process owns the schema; the console only reads and writes rows
await loadColumns();
if (!CONSOLE) await import("./demo.ts").then(d => d.seedDemo()).then(r => console.log(`demo workspace ${r.created ? "created" : "kept"}`), e => console.warn("demo seed failed:", String(e).slice(0, 300)));   // the demo workspace is data, never a reason to stay down
if (!CONSOLE) setInterval(() => { import("./demo.ts").then(d => d.seedDemo()).catch(() => {}); }, 30 * 60_000).unref();   // keeps the demo story inside today
if (!CONSOLE && process.env.EAGLE_LOCAL_SIGNIN === "1") console.log(`local owner account ${await (await import("./local_owner.ts")).ensureLocalOwner()}`);   // self-host sign-in (UTO-19885)
if (!CONSOLE) await startListener();
let stopWorker: (() => Promise<void>) | null = null;
if (!CONSOLE && process.env.EAGLE_WORKER !== "0") {
  const w = await import("./worker.ts");
  await w.startWorker();
  stopWorker = w.stopWorker;
}
// UTO-13003: Twenty's deals, read through a cache refreshed by Twenty's webhook plus a 5-minute full read (twenty_deals.ts)
if (!CONSOLE && process.env.TWENTY_DEALS !== "0") (await import("./twenty_deals.ts")).dealCache.start();
const server = serve({ fetch: (CONSOLE ? buildConsoleApp() : buildApp()).fetch, hostname: HOST, port: PORT }, i => console.log(`eagle-server on http://${HOST}:${i.port}`));
// A stalled client never holds a socket for good (Ra 12-07: accept queue 497/511). These bound reading a request and idle keep-alive
// sockets only; an open /api/stream response is not touched (it sends a ": hb" every 25 s).
const srv = server as unknown as import("node:http").Server;
srv.headersTimeout = 15_000;
srv.requestTimeout = 60_000;
srv.keepAliveTimeout = 10_000;
srv.on("connection", sk => sk.setKeepAlive(true, 30_000));   // a client that vanished without a FIN leaves an open /api/stream within ~2 min

// fleet#10559 pre-warm: build the owner's unpaged feed once at startup so the first caller gets the stale body at
// once instead of waiting a 7-20 s synchronous build (Ra's load is routinely 3x its cores). Best-effort: a build
// failure just leaves the cache cold and the request path falls back to a synchronous build.
if (!CONSOLE) setTimeout(async () => {
  try {
    const ws = await workspaceIdBySlug(OWNER) ?? await asOwner(async tx => (await tx.query("select id from workspaces order by id limit 1")).rows[0]?.id);
    if (ws && !feedBody(ws)) await buildFeed(ws);
  } catch (e) {
    console.warn("feed pre-warm failed:", String(e).slice(0, 200));
  }
}, 2000).unref();

const shutdown = async () => {
  await new Promise<void>(r => { server.close(() => r()); (server as any).closeIdleConnections?.(); setTimeout(r, 4000); });   // drain in-flight requests before the pool ends
  await stopWorker?.();
  await stopListener();
  await pool.end().catch(() => {});
  process.exit(0);
};
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
