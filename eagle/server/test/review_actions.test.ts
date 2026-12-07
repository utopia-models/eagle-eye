// fleet#2097: the queue API on a real database. Send / Iterate / Stop / note on a Ready row, with a stub in place of the Upwork take API.
import { resetDb, pool, token, api, item } from "./helpers.ts";
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";

const calls: { path: string; body: any }[] = [];
const stub = http.createServer((req, res) => { let b = ""; req.on("data", c => b += c); req.on("end", () => { calls.push({ path: req.url!, body: JSON.parse(b || "{}") }); res.setHeader("content-type", "application/json"); res.statusCode = req.url === "/vsl/send" || req.url === "/vsl/iterate" ? 404 : 200; res.end(JSON.stringify({ ok: true })); }); });
let tok = "", id = "";
before(async () => {
  await new Promise<void>(r => stub.listen(0, "127.0.0.1", r)); process.env.TAKE_API_PORT = String((stub.address() as any).port);
  await resetDb(); tok = await token();
  const now = Date.now(), ago = (m: number) => new Date(now - m * 60000).toISOString();
  const r = await api(tok, "POST", "/rest/huntItems?upsert=true", item({ signalAt: ago(60), upwork: { title: "Review me", postedAt: ago(60) }, details: { post: true, status: "ready", ready_at_video: ago(30), versions: [{ v: 1, url: "/api/vsl/file/up-review-me", at: ago(30) }] } }));
  assert.equal(r.status, 201, JSON.stringify(r.body)); id = r.body.data.createHuntItem.id;
});
after(async () => { stub.close(); await pool.end(); });

test("a Ready row: Iterate keeps the note on v1 and goes Building; Stop greys it with the reason; Send only on Ready and falls back to approve", async () => {
  let q = (await api(tok, "GET", "/api/v2/queue")).body;
  const row = q.items.find((x: any) => x.id === id);
  assert.deepEqual([row.status, row.version, row.minutes_since_post], ["ready", 1, 30]);
  assert.equal((await api(tok, "POST", `/api/v2/queue/${id}/iterate`, {})).status, 400, "Iterate needs feedback");
  const it = await api(tok, "POST", `/api/v2/queue/${id}/iterate`, { feedback: "slower, show the dashboard first" });
  assert.equal(it.status, 200, JSON.stringify(it.body));
  assert.equal(calls.at(-1)!.path, "/vsl/feedback", "until /vsl/iterate exists the per-video feedback is saved on the job");
  q = (await api(tok, "GET", `/api/v2/queue/${id}`)).body;
  assert.deepEqual([q.status, q.rebuilding, q.versions[0].note], ["building", true, "slower, show the dashboard first"]);
  assert.equal((await api(tok, "POST", `/api/v2/queue/${id}/send`, {})).status, 409, "a Building row cannot be sent");
  const st = await api(tok, "POST", `/api/v2/queue/${id}/stop`, { reason: "five iterations, moving on" });
  assert.equal(st.status, 200);
  q = (await api(tok, "GET", `/api/v2/queue/${id}`)).body;
  assert.deepEqual([q.status, q.stopped.reason], ["stopped", "five iterations, moving on"]);
  assert.equal((await api(tok, "POST", `/api/v2/queue/${id}/iterate`, { feedback: "x" })).status, 409, "a stopped row is never rebuilt");
  assert.equal((await api(tok, "POST", `/api/v2/queue/${id}/send`, {})).status, 409, "a stopped row is never sent");
  assert.ok(!calls.some(c => c.path === "/vsl/approve"), "nothing was sent");
});

test("Send on a Ready row submits that one job (approve until send-one lands)", async () => {
  const now = Date.now(), ago = (m: number) => new Date(now - m * 60000).toISOString();
  const r = await api(tok, "POST", "/rest/huntItems?upsert=true", item({ externalId: "~0221000000000000000002", signalAt: ago(50), upwork: { title: "Send me", postedAt: ago(50) }, details: { post: true, status: "ready", ready_at_video: ago(20), versions: [{ v: 1, url: "/x", at: ago(20) }] } }));
  await new Promise(r => setTimeout(r, 4200));   // the feed's 4 s row cache
  const sid = r.body.data.createHuntItem.id;
  const s = await api(tok, "POST", `/api/v2/queue/${sid}/send`, {});
  assert.equal(s.status, 200, JSON.stringify(s.body));
  assert.deepEqual(calls.filter(c => c.path === "/vsl/approve").length, 1);
  assert.equal(calls.filter(c => c.path === "/vsl/approve")[0].body.id, sid);
});

test("a founder row dropped at intake shows as Dropped with its reason, below Ready, and can never be sent", async () => {
  const now = Date.now(), ago = (m: number) => new Date(now - m * 60000).toISOString();
  const r = await api(tok, "POST", "/rest/huntItems?upsert=true", { huntType: "founder", externalId: "himalayas-ai-trainer-1", target: "AI Trainer", signal: "job post", signalAt: ago(90),
    jobPost: { title: "AI Trainer", board: "Himalayas", postedAt: ago(90), sourceUrl: "https://himalayas.app/jobs/ai-trainer-1" }, details: { post: true, reject_reason: "Dropped at intake: not a software role" } });
  assert.ok(r.status < 300, JSON.stringify(r.body));
  const q = (await api(tok, "GET", "/api/v2/queue")).body.items;
  const d = q.find((x: any) => x.id === r.body.data.createHuntItem.id);
  assert.deepEqual([d.status, d.label, d.stopped.reason], ["dropped", "Dropped", "not a software role"]);
  assert.ok(q.findIndex((x: any) => x.status === "ready") < q.findIndex((x: any) => x.status === "dropped"));
  assert.equal((await api(tok, "POST", `/api/v2/queue/${d.id}/send`, {})).status, 409);
});
