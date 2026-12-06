import { resetDb, pool, token, app } from "./helpers.ts";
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

test("/api/vsl/review reaches the take API review view (not the send-file route)", async () => {
  const r = await get("/api/vsl/review");
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.path, "/vsl/review");
});

test("/api/vsl/videos reaches the take API video map", async () => {
  const r = await get("/api/vsl/videos");
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.path, "/vsl/videos");
});

test("/api/record/queue reaches the UI server's record queue", async () => {
  const r = await get("/api/record/queue");
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.path, "/api/record/queue");
});

test("a send-file name that is not on disk is still 404; a non-mp4 name never reaches it", async () => {
  assert.equal((await get("/api/vsl/9999-take1-final.mp4")).status, 404);
  assert.equal((await get("/api/vsl/nothing-here")).status, 404);
});
