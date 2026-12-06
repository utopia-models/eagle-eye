import { resetDb, token, api, item, asOwner, pool } from "./helpers.ts";
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

before(resetDb);
after(() => pool.end());

const SINCE = "2026-11-26T00:00:00Z";
const JOBS = mkdtempSync(join(tmpdir(), "oneshot-jobs-"));
process.env.ONESHOT_JOBS_DIR = JOBS;
const counts = (hunt: string, extra = "") => api(null, "GET", `/api/campaigns?hunt=${hunt}&since=${SINCE}${extra}`);

test("the five hunt types exist and start at zero (the retired campaign hunts are gone)", async () => {
  for (const hunt of ["upwork", "founder", "cold_apps", "sprint", "investor"]) {
    const r = await counts(hunt);
    assert.equal(r.status, 200, hunt);
    assert.deepEqual([r.body.sends, r.body.everSent, r.body.replies, r.body.calls], [0, 0, 0, 0], hunt);
  }
  assert.equal((await counts("nope")).status, 404);
  for (const gone of ["cold_email", "subscription", "videos", "job_post"]) assert.equal((await counts(gone)).status, 404, gone);
  assert.equal((await api(null, "GET", "/api/campaigns?hunt=upwork")).status, 400);
});

test("sends, replies and calls are counted per hunt since the copy started", async () => {
  const tok = await token();
  for (const externalId of ["~0221000000000000000001", "~0221000000000000000002", "~0221000000000000000003"]) {
    assert.equal((await api(tok, "POST", "/rest/batch/huntItems?upsert=true", [item({ externalId })])).status < 300, true, externalId);
  }
  await asOwner(async tx => {
    const ids = (await tx.query("select id, workspace_id from hunt_items where hunt_type = 'upwork' order by external_id")).rows;
    const [a, b, c] = ids, ws = a.workspace_id;
    const touch = (i: string, at: string, status = "sent") => tx.query("insert into touches (workspace_id, item_id, channel, sent_at, status) values ($1,$2,'upwork',$3,$4)", [ws, i, at, status]);
    await touch(a.id, "2026-11-26T12:00:00Z");
    await touch(b.id, "2026-11-20T12:00:00Z");              // before the copy: everSent only
    await touch(b.id, "2026-11-26T13:00:00Z", "queued");    // not sent
    // c: the send is recorded only as a fact
    await tx.query("insert into events (workspace_id, item_id, type, actor, data) values ($1,$2,'fact.applied','{}',$3)",
      [ws, c.id, JSON.stringify({ kind: "proposal_sent", at: "2026-11-26T14:00:00Z" })]);
    await tx.query("insert into replies (body, workspace_id, item_id, channel, received_at, outcome, provider_id) values ('x',$1,$2,'upwork','2026-11-26T15:00:00Z','booked','r1')", [ws, a.id]);
    await tx.query("insert into replies (body, workspace_id, item_id, channel, received_at, outcome, provider_id) values ('x',$1,$2,'upwork','2026-11-26T15:00:00Z','bounce','r2')", [ws, a.id]);
    const co = (await tx.query("insert into companies (workspace_id, name) values ($1,'New client') returning id", [ws])).rows[0].id;
    const fresh = (await tx.query("insert into roosts (workspace_id, company_id, kind, created_at) values ($1,$2,'client','2026-11-26T09:00:00Z') returning id", [ws, co])).rows[0].id;
    await tx.query("insert into replies (body, workspace_id, roost_id, channel, received_at, provider_id) values ('x',$1,$2,'upwork','2026-11-26T16:00:00Z','r3')", [ws, fresh]);
  });
  const r = (await counts("upwork", "&replyChannel=upwork")).body;
  assert.deepEqual([r.sends, r.everSent, r.replies, r.calls], [2, 3, 2, 1]);
  assert.equal((await counts("upwork")).body.replies, 1, "an unlinked new conversation counts only for the campaign that names its channel");
  assert.equal((await counts("cold_apps")).body.sends, 0);
});

test("a web publish is a send", async () => {
  await asOwner(async tx => {
    const t = (await tx.query("select id, workspace_id from hunt_types where key = 'founder' and workspace_id = (select id from workspaces where slug = 'owner')")).rows[0];
    const i = (await tx.query(`insert into hunt_items (workspace_id, hunt_type_id, hunt_type, external_id, target, signal, signal_at, created_by)
      values ($1,$2,'founder','https://youtu.be/x','x','video',now(),'{}') returning id`, [t.workspace_id, t.id])).rows[0];
    await tx.query("insert into touches (workspace_id, item_id, channel, sent_at, status) values ($1,$2,'web',now(),'sent')", [t.workspace_id, i.id]);
  });
  assert.equal((await counts("founder")).body.sends, 1);
});

test("log-send's two writes (scoreboard.py) record one send, idempotent on the url", async () => {
  const tok = await token(["huntItems:write", "touches:write"]);
  const url = "https://youtu.be/second";
  for (let n = 0; n < 2; n++) {
    const now = new Date().toISOString();
    const card = await api(tok, "POST", "/rest/huntItems?upsert=true", { huntType: "sprint", externalId: url, target: "t", signal: url, signalAt: now, stage: "sent" });
    const id = card.body.data.createHuntItem.id;
    const t = await api(tok, "POST", "/rest/touches?upsert=true", { itemId: id, channel: "web", status: "sent", sentAt: now, providerId: url });
    assert.ok(t.status < 300, JSON.stringify(t.body));
  }
  assert.equal((await counts("sprint")).body.sends, 1);
});

test("a one-shot send stamped only on its job record counts once", async () => {
  const before = (await counts("upwork")).body;
  const job = (name: string, id: string, t: Record<string, string>) => writeFileSync(join(JOBS, name + ".json"), JSON.stringify({ slug: name, link: `https://www.upwork.com/jobs/${id}`, t }));
  job("up-new", "~0229999999999999999999", { vsl_sent: "2026-11-26T20:00:00Z" });
  job("up-old", "~0228888888888888888888", { vsl_sent: "2026-11-20T20:00:00Z" });
  job("up-already-touched", "~0221000000000000000001", { vsl_sent: "2026-11-26T12:00:00Z" });
  job("up-not-sent", "~0227777777777777777777", { recorded: "2026-11-26T20:00:00Z" });
  writeFileSync(join(JOBS, "torn.json"), "{");
  const r = (await counts("upwork")).body;
  assert.deepEqual([r.sends - before.sends, r.everSent - before.everSent], [1, 2]);
  assert.equal((await counts("cold_apps")).body.sends, 0);
});
