// The one-shot store (migration 0030): a job, its stages and versions read back through oneshotFor with host / compute / model / usd and the version's variant;
// a negative duration cannot be stored; the status is derived; every write is an events row (so NOTIFY -> SSE pushes it).
import "./helpers.ts";
import { test, before } from "node:test";
import assert from "node:assert/strict";
import { resetDb, asOwner, item, token, api } from "./helpers.ts";
import { oneshotFor, runOf } from "../src/oneshot.ts";

let ws = "", hunt = "";
before(async () => {
  await resetDb();
  const tok = await token();
  hunt = (await api(tok, "POST", "/rest/huntItems?upsert=true", item())).body.data.createHuntItem.id;
  ws = (await asOwner(async tx => (await tx.query("select id from workspaces where slug = 'owner'")).rows[0])).id;
});

test("a job's stages and versions read back with host, compute, model, usd, variant and note; status is derived", async () => {
  await asOwner(async tx => {
    await tx.query(`insert into oneshot_jobs (slug, workspace_id, kind, job_key, hunt_id, doc) values ('up-t-1', $1, 'upwork', '~0221000000000000000001', $2, '{}')`, [ws, hunt]);
    await tx.query(`insert into oneshot_stages (job_slug, attempt, stage, started_at, ended_at, host, compute, model, usd) values
      ('up-t-1', 1, 'diagram', '2026-12-01T17:00:00Z', '2026-12-01T17:00:10Z', 'ra', null, 'none', null),
      ('up-t-1', 1, 'render:voice', '2026-12-01T17:01:00Z', '2026-12-01T17:05:00Z', 'ra', 'modal', 'Chatterbox', 0.03152)`);
    await tx.query(`insert into variants (id, name, status, doc) values ('AUTO-CIRCLE-SUB-DEMO', 'Circle + subtitles', 'live', '{}')`);
    await tx.query(`insert into oneshot_versions (job_slug, n, variant_id, rendered_at, note, note_by) values ('up-t-1', 1, 'AUTO-CIRCLE-SUB-DEMO', '2026-12-01T17:05:30Z', 'shorter hook', 'owner')`);
  });
  const m = await oneshotFor(ws, [hunt]);
  const o = m.get(hunt)!;
  assert.equal(o.status, "ready");
  assert.equal(o.variant_id, "AUTO-CIRCLE-SUB-DEMO");
  assert.equal(o.versions[0].note, "shorter hook");
  const v = o.stages.find(s => s.stage === "render:voice")!;
  assert.deepEqual([v.host, v.compute, v.model, v.usd, v.seconds], ["ra", "modal", "Chatterbox", 0.03152, 240]);
  assert.ok(runOf(o).stages.every(s => (s.seconds ?? 0) >= 0));
});

test("a negative duration is refused by the table", async () => {
  await assert.rejects(asOwner(tx => tx.query(`insert into oneshot_stages (job_slug, attempt, stage, started_at, ended_at) values ('up-t-1', 1, 'bad', '2026-12-01T17:10:00Z', '2026-12-01T17:09:00Z')`)));
});

test("a second sent row for a job is refused (the send is idempotent); every write left an events row", async () => {
  await asOwner(tx => tx.query(`insert into oneshot_sends (job_slug, channel, result) values ('up-t-1', 'upwork', 'sent')`));
  await assert.rejects(asOwner(tx => tx.query(`insert into oneshot_sends (job_slug, channel, result) values ('up-t-1', 'upwork', 'sent')`)));
  const n = (await asOwner(async tx => (await tx.query(`select count(*)::int as n from events where type like 'oneshot.%' and item_id = $1`, [hunt])).rows[0])).n;
  assert.ok(n >= 5);
  assert.equal((await oneshotFor(ws, [hunt])).get(hunt)!.status, "sent");
});
