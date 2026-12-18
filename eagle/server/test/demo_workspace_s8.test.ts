// Eagle products step 8: the demo workspace is made-up data, readable by anyone read-only; the owner's workspace and the demo never see each other's rows.
import { resetDb, pool, token, api, asOwner } from "./helpers.ts";
import { test, before, after } from "node:test";
import assert from "node:assert/strict";

const { seedDemo, DEMO_SLUG } = await import("../src/demo.ts");
let tok: string;
before(async () => {
  await resetDb(); tok = await token(["*"], "owner");
  const { loadColumns } = await import("../src/rest.ts"); await loadColumns();
  await api(tok, "POST", "/rest/leads", { leadSource: "upwork", externalId: "owner-only-1", target: "Owner Private Co", signal: "x", signalAt: "2026-12-01T00:00:00Z" });
});
after(() => pool.end());

test("seedDemo creates the demo workspace once, with leads, accounts, people, deals and tasks", async () => {
  const a = await seedDemo(); assert.equal(a.created, true);
  const b = await seedDemo(); assert.equal(b.created, false);
  const n = async (t: string) => Number((await asOwner(tx => tx.query(`select count(*) n from ${t} where workspace_id = (select id from workspaces where slug = 'demo')`))).rows[0].n);
  assert.ok(await n("leads") >= 25); assert.ok(await n("accounts") >= 12); assert.ok(await n("people") >= 12);
  assert.ok(await n("job_applications") >= 5); assert.ok(await n("next_steps") >= 5);
});

test("the demo workspace is readable without a token, read-only, and holds none of the owner's rows", async () => {
  const r = await api(null, "GET", `/api/v2/leads?workspace=${DEMO_SLUG}&limit=100`);
  assert.equal(r.status, 200);
  const names = JSON.stringify(r.body);
  assert.ok(r.body.rows?.length >= 10 || r.body.items?.length >= 10 || JSON.stringify(r.body).length > 2000, "demo leads are listed");
  assert.ok(!names.includes("Owner Private Co"));
  const w = await api(null, "POST", `/api/v2/queue/x/stop?workspace=${DEMO_SLUG}`, {});
  assert.ok([401, 403].includes(w.status), "no session write to the demo workspace: " + w.status);
  const me = await api(null, "GET", `/api/v2/me`);
  assert.deepEqual(me.body.workspaces.map((x: any) => x.slug), ["demo"]); assert.equal(me.body.current, null);
});

test("the owner workspace never lists a demo row, and a key of one workspace cannot name the other", async () => {
  const own = await api(tok, "GET", "/rest/leads?limit=200");
  assert.equal(own.status, 200);
  const txt = JSON.stringify(own.body);
  assert.ok(txt.includes("Owner Private Co")); assert.ok(!txt.includes("Brightline Logistics"));
  const cross = await api(tok, "GET", `/api/v2/leads?workspace=${DEMO_SLUG}`);
  assert.equal(cross.status, 403);
  const accts = await api(tok, "GET", "/rest/accounts?limit=200");
  assert.ok(!JSON.stringify(accts.body).includes("Maya Okafor"));
  const people = await api(null, "GET", `/api/accounts?workspace=${DEMO_SLUG}`);
  assert.equal(people.status, 200);
  assert.ok(JSON.stringify(people.body).includes("Maya Okafor") && !JSON.stringify(people.body).includes("Owner Private"));
});

test("a stale demo story is moved forward: every lead lands inside the last 14 hours", async () => {
  await asOwner(tx => tx.query("update leads set signal_at = signal_at - interval '5 days' where workspace_id = (select id from workspaces where slug = 'demo')"));
  await seedDemo();
  const r = (await asOwner(tx => tx.query("select count(*)::int n, min(signal_at) > now() - interval '15 hours' ok from leads where workspace_id = (select id from workspaces where slug = 'demo')"))).rows[0];
  assert.ok(r.n >= 25); assert.equal(r.ok, true);
});

test("the demo leads spread over Found, Contacted, Replied and Meeting: two replied leads have a booked call", async () => {
  await seedDemo(); await seedDemo();   // twice: the call touches are idempotent
  const t = await asOwner(tx => tx.query(`select l.external_id, t.step, t.status from touches t join leads l on l.id = t.item_id
    where t.workspace_id = (select id from workspaces where slug = 'demo') and t.step = 'dial_1' order by 1`));
  assert.deepEqual(t.rows.map((r: any) => r.external_id), ["demo-orbit-learning", "demo-velvet-hour"]);
  assert.ok(t.rows.every((r: any) => r.status === "sent"));
});
