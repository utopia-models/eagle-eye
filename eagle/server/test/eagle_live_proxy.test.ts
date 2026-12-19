import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";

// 12-18: the Eagle Live phone app's Calendar, Calls (Past calls) and Session tabs got "HTTP 404" because this host's /api/eagle-live allow-list lacked their routes.
// A fake Eagle Live answers 200 on every path; each path the app calls (utopia-models/eagle-live mobile/src) must reach it through the console app.
const { buildConsoleApp } = await import("../src/console.ts");

const GETS = ["/api/eagle-live/calendar?days=7&from=2026-12-18&tz=UTC", "/api/eagle-live/calls/state", "/api/eagle-live/calls/wait?since=0&timeout=1", "/api/eagle-live/calls/recordings",
  "/api/eagle-live/calls/recordings/r1", "/api/eagle-live/calls/practice", "/api/eagle-live/calls/practice/p1", "/api/eagle-live/prep/next", "/api/eagle-live/session",
  "/api/eagle-live/session/rundown", "/api/eagle-live/queue?views=1"];
const POSTS = ["/api/eagle-live/calendar/join", "/api/eagle-live/calls/mode"];

test("every Eagle Live path the phone app calls is proxied to Eagle Live", async () => {
  const seen: string[] = [];
  const up = http.createServer((q, r) => { seen.push(q.method + " " + q.url); r.setHeader("content-type", "application/json"); r.end('{"ok":true}'); });
  await new Promise<void>(res => up.listen(0, "127.0.0.1", res));
  process.env.EAGLE_LIVE_PORT = String((up.address() as any).port);
  try {
    const app = buildConsoleApp();
    for (const p of GETS) { const r = await app.request(p); assert.equal(r.status, 200, "GET " + p); assert.equal((await r.json()).ok, true, "GET " + p); }
    for (const p of POSTS) { const r = await app.request(p, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }); assert.equal(r.status, 200, "POST " + p); }
    assert.ok(seen.includes("GET /api/eagle-live/calendar?days=7&from=2026-12-18&tz=UTC"), seen.join(", "));
  } finally { up.close(); }
});
