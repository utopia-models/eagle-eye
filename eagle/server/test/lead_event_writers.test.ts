// PR 4 of docs/features/hunt-types.md (migration 0051): the writers stamp versions and write events; a video never touches a send or a status.
// The dry-run flow of section 10.4: send a text with no video, then render a video, then send it: the follow-up writes video.sent and the send's status did not change.
import "./helpers.ts";
import { resetDb, pool, token, api, asOwner, item } from "./helpers.ts";
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { buildTimeline } from "../src/timeline.ts";

after(() => pool.end());
await resetDb();
const EXT = "~0221000000000000000888";
const hunt = async () => (await pool.query("select id, workspace_id, lead_source, stage, build_version, video_version, vsl_stage from leads where external_id = $1", [EXT])).rows[0];
const events = async (id: string, cls?: string) => (await pool.query("select event, class, payload, source from deal_events where lead_id = $1 and ($2::text is null or class = $2) order by at, event", [id, cls ?? null])).rows;

test("a text send with no video: the core sent event, build stamped by the job, no video version, status Sent", async () => {
  const tok = await token();
  assert.ok((await api(tok, "POST", "/rest/leads?upsert=true", item({ externalId: EXT }))).status < 300);
  const h = await hunt();
  await asOwner(async tx => {
    await tx.query(`insert into oneshot_jobs (slug, workspace_id, kind, job_key, lead_id, doc) values ('up-w-1', $1, 'upwork', $3, $2, '{}')`, [h.workspace_id, h.id, EXT]);
    await tx.query(`update oneshot_jobs set ready_at = '2026-12-09T10:00:00Z' where slug = 'up-w-1'`);
    await tx.query(`insert into touches (workspace_id, item_id, channel, status, sent_at, provider_id) values ($1, $2, 'upwork', 'sent', '2026-12-09T10:30:00Z', 'p-1')`, [h.workspace_id, h.id]);
  });
  const after = await hunt();
  assert.equal(after.build_version, 0); assert.equal(after.video_version, null);
  const core = await events(h.id, "core");
  assert.deepEqual(core.map(e => e.event), ["built", "sent"]);
  assert.deepEqual(core[1].payload, { build_version: 0, channel: "upwork", step: null });   // a send carries only the versions that exist: no video version
  assert.equal((await events(h.id, "supplemental")).length, 0);
  const tl = buildTimeline({ kind: "upwork", postedAt: "2026-12-09T09:00:00Z", job: { slug: "up-w-1", state: "ready", t: { ready: "2026-12-09T10:00:00Z" } }, upSend: { sent: { at: "2026-12-09T10:30:00Z", arm: "text" } } });
  assert.equal(tl.status.label, "Sent");
});

test("then a video is rendered and sent: video_version stamped, supplemental events written, the send and its status unchanged", async () => {
  const h = await hunt();
  const coreBefore = await events(h.id, "core");
  await asOwner(async tx => {
    await tx.query(`insert into oneshot_versions (job_slug, n, variant_id, variant_version, look, rendered_at) values ('up-w-1', 1, 'AUTO-ORB-3TAB', 2, 'orb', '2026-12-09T11:00:00Z')`);
    await tx.query(`update leads set vsl_stage = 'rendered' where id = $1`, [h.id]);
    await tx.query(`update leads set vsl_stage = 'sent' where id = $1`, [h.id]);
    await tx.query(`update leads set vsl_stage = 'watched' where id = $1`, [h.id]);
  });
  const a = await hunt();
  assert.equal(a.video_version, 0);
  assert.equal(a.stage, "new");   // the hunt's own stage was never touched by a video
  const supp = await events(h.id, "supplemental");
  assert.deepEqual(supp.map(e => e.event).sort(), ["video.opened", "video.rendered", "video.rendered", "video.sent"].sort());
  assert.ok(supp.every(e => e.payload.video_version === 0 && e.payload.build_version === 0));
  const render = supp.find(e => e.source === "oneshot_versions")!;
  assert.deepEqual(render.payload.legacy_variant, { variant_id: "AUTO-ORB-3TAB", variant_version: 2, look: "orb", n: 1 });
  assert.deepEqual(await events(h.id, "core"), coreBefore);   // not one core event changed, none added
  const tl = buildTimeline({ kind: "upwork", postedAt: "2026-12-09T09:00:00Z", job: { slug: "up-w-1", state: "ready", t: { ready: "2026-12-09T10:00:00Z" } }, upSend: { sent: { at: "2026-12-09T10:30:00Z", arm: "text" } },
    video: { events: supp.map(e => ({ event: e.event, at: "2026-12-09T11:00:00Z", version: 0 })) } });
  assert.equal(tl.status.label, "Sent");
});

test("a reply is attributed to the versions of the send it answers; the tracker's vsl_viewed is supplemental; the writers are idempotent", async () => {
  const h = await hunt();
  await asOwner(async tx => {
    await tx.query(`insert into replies (workspace_id, item_id, channel, body, received_at, outcome) values ($1, $2, 'upwork', 'hi', '2026-12-09T12:00:00Z', 'positive')`, [h.workspace_id, h.id]);
    await tx.query(`insert into proposal_tracker (proposal_id, workspace_id, item_id, sent_at) values ('p-1', $1, $2, '2026-12-09T10:30:00Z') on conflict do nothing`, [h.workspace_id, h.id]);
    await tx.query(`insert into proposal_tracker_event (proposal_id, kind, at, source, source_ref) values ('p-1', 'vsl_viewed', '2026-12-09T12:05:00Z', 'test', 'r1'), ('p-1', 'viewed', '2026-12-09T12:06:00Z', 'test', 'r2')`);
    await tx.query(`update touches set status = 'sent' where item_id = $1`, [h.id]);   // an update that changes nothing writes nothing new
  });
  const core = await events(h.id, "core");
  assert.deepEqual(core.map(e => e.event), ["built", "sent", "replied", "viewed"]);
  assert.deepEqual(core.find(e => e.event === "replied")!.payload, { build_version: 0, channel: "upwork", outcome: "positive" });   // the send had no video: neither has its reply
  assert.equal((await events(h.id, "supplemental")).filter(e => e.event === "video.opened").length, 2);   // the stage watched + the tracker's vsl_viewed
});

test("the writers never fail the write: an event that cannot be written is a warning, the touch still lands", async () => {
  const h = await hunt();
  await asOwner(async tx => {
    await tx.query(`alter table deal_events add constraint test_break check (false) not valid`);
    await tx.query(`insert into touches (workspace_id, item_id, channel, status, sent_at, provider_id) values ($1, $2, 'email', 'sent', now(), 'p-2')`, [h.workspace_id, h.id]);
    assert.equal((await tx.query(`select count(*)::int n from touches where provider_id = 'p-2'`)).rows[0].n, 1);
    throw new Error("rollback");
  }).catch(e => assert.equal(e.message, "rollback"));
});
