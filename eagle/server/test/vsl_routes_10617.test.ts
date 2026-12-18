import { resetDb, pool, token, app, consoleApp } from "./helpers.ts";
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

// fleet#10617: /api/vsl/review was registered after /api/vsl/:file, which caught it and answered 404; /api/vsl/videos and /api/record/queue
// lived only in the UI server (:8797), so the public hostname answered 404. Both upstreams are stubbed here: each route must reach its own.
let owner = "", stub: Server;
const seen: string[] = [];
before(async () => {
  await resetDb(); owner = await token(["*"], "owner");
  stub = createServer((req, res) => { seen.push(req.url!); res.setHeader("content-type", "application/json"); res.end(JSON.stringify({ path: req.url })); });
  await new Promise<void>(r => stub.listen(0, "127.0.0.1", r));
  const port = (stub.address() as AddressInfo).port;
  process.env.TAKE_API_PORT = String(port);
  process.env.EAGLE_UI_LOCAL = "http://127.0.0.1:" + port;
});
after(async () => { stub.close(); await pool.end(); });

const get = async (path: string) => {
  const r = await app.request(path, { headers: { authorization: `Bearer ${owner}` } });
  return { status: r.status, body: await r.json().catch(() => null) as any };
};

// Eagle products step 3 (Part of #1970): the control routes moved to the internal console (the Python console page server carries review/videos/record queue;
// the console's Hono carries clips). The product's eagle-server answers 404 for all of them, and keeps only the finished-video player.
test("the product server answers 404 for every moved /api/vsl control route and /api/record/queue", async () => {
  for (const p of ["/api/vsl/review", "/api/vsl/videos", "/api/vsl/all", "/api/vsl/clips", "/api/vsl/claim-options", "/api/record/queue", "/api/take", "/api/eagle-live/queue", "/api/ab", "/api/v2/speed", "/api/v2/teardowns", "/api/v2/oneshot-changes", "/api/changelog", "/api/tmux"]) {
    assert.equal((await get(p)).status, 404, p);
  }
});

test("the console's Hono reaches the take API clips list", async () => {
  const r = await consoleApp.request("/api/vsl/clips", { headers: { authorization: `Bearer ${owner}` } });
  assert.equal(r.status, 200);
  assert.equal(((await r.json()) as any).path, "/vsl/clips");
});

test("a send-file name that is not on disk is still 404; a non-mp4 name never reaches it", async () => {
  assert.equal((await get("/api/vsl/9999-take1-final.mp4")).status, 404);
  assert.equal((await get("/api/vsl/nothing-here")).status, 404);
});
