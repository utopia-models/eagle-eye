// PR 5 of docs/features/hunt-types.md (migration 0052 + lead_sources_api.ts): /api/lead-sources, /api/changelog, type/build_v/video_v on /api/v2/leads rows, version_results from core events only.
import "./helpers.ts";
import { resetDb, pool, token, api, capi, app, asOwner, item } from "./helpers.ts";
import { test, after } from "node:test";
import { withTypes } from "../src/lead_sources_api.ts";
import assert from "node:assert/strict";

after(() => pool.end());
await resetDb();
const EXT = "~0221000000000000000999";

test("version_results counts core events by the versions on them, once per hunt; a video event adds nothing", async () => {
  const tok = await token();
  assert.ok((await api(tok, "POST", "/rest/leads?upsert=true", item({ externalId: EXT, signalAt: new Date().toISOString(), details: { post: true } }))).status < 300);
  const h = (await pool.query("select id, workspace_id from leads where external_id = $1", [EXT])).rows[0];
  await asOwner(async tx => {
    await tx.query(`insert into oneshot_jobs (slug, workspace_id, kind, job_key, lead_id, doc) values ('up-a-1', $1, 'upwork', $3, $2, '{}')`, [h.workspace_id, h.id, EXT]);
    await tx.query(`update oneshot_jobs set ready_at = '2026-12-09T10:00:00Z' where slug = 'up-a-1'`);
    await tx.query(`insert into touches (workspace_id, item_id, channel, status, sent_at, provider_id) values ($1, $2, 'upwork', 'sent', '2026-12-09T10:30:00Z', 'pa-1')`, [h.workspace_id, h.id]);
    await tx.query(`insert into touches (workspace_id, item_id, channel, status, sent_at, provider_id) values ($1, $2, 'email', 'sent', '2026-12-09T10:40:00Z', 'pa-2')`, [h.workspace_id, h.id]);
  });
  const before = (await pool.query("select * from version_results")).rows;
  assert.deepEqual(before.map(r => [r.lead_source, r.build_version, r.video_version, +r.sends, +r.replies]), [["upwork", 0, null, 1, 0]]);   // two sends, one hunt: once
  await asOwner(async tx => {
    await tx.query(`insert into oneshot_versions (job_slug, n, rendered_at) values ('up-a-1', 1, '2026-12-09T11:00:00Z')`);
    await tx.query(`update leads set vsl_stage = 'sent' where id = $1`, [h.id]);
  });
  assert.deepEqual((await pool.query("select * from version_results")).rows, before);   // a render and a video send changed no result
  await asOwner(tx => tx.query(`insert into replies (workspace_id, item_id, channel, body, received_at, outcome) values ($1, $2, 'upwork', 'hi', '2026-12-09T12:00:00Z', 'positive')`, [h.workspace_id, h.id]));
  const r = (await pool.query("select * from version_results")).rows;
  assert.deepEqual(r.map(x => [x.build_version, x.video_version, +x.sends, +x.replies]), [[0, null, 1, 1]]);   // the reply belongs to the text-only send it answers
});

test("GET /api/lead-sources: four types, live and current versions, hunts, results per version", async () => {
  const r = await api(null, "GET", "/api/lead-sources");
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.types.map((t: any) => t.key), ["upwork", "founder", "cold_apps", "investor"]);
  assert.deepEqual(r.body.types.map((t: any) => t.default), [false, false, true, false]);   // cold_apps is the default, contract platforms fold into it
  assert.deepEqual(r.body.types.map((t: any) => t.parked), [false, false, false, true]);    // investor is parked
  assert.ok(!JSON.stringify(r.body).includes("account"));                                    // an account is a client relationship, not a hunt type
  const up = r.body.types[0];
  assert.deepEqual(up.build, { current: 0, live: null }); assert.deepEqual(up.video, { current: 0, live: null });
  assert.equal(up.video_kind, "hunt_vsl_upwork"); assert.equal(up.hunts, 1);
  assert.deepEqual(up.versions.map((v: any) => `${v.kind}/${v.version}/${v.status}`), ["build/1/draft", "build/0/legacy", "video/1/draft", "video/0/legacy"]);
  const b0 = up.versions.find((v: any) => v.kind === "build" && v.version === 0);
  assert.equal(b0.results.sends, 1); assert.equal(b0.results.replies, 1); assert.equal(b0.results.n, 1);
  assert.deepEqual([up.unversioned.sends, up.unversioned.replies], [0, 0]);   // this hunt has a build, so nothing is unversioned
  const inv = r.body.types.find((t: any) => t.key === "investor");
  assert.equal(inv.video.current, null); assert.equal(inv.video_kind, null);
  assert.equal(r.body.types.find((t: any) => t.key === "cold_apps").versions.filter((v: any) => v.kind === "video").length, 1);   // no video v1 until a send channel exists
});

test("GET /api/changelog: versions newest first per type, the live one first, with results", async () => {
  await asOwner(tx => tx.query("update type_versions set status = 'live' where lead_source = 'upwork' and kind = 'build' and version = 1"));
  try {
    const r = await capi(null, "GET", "/api/changelog");
    assert.equal(r.status, 200);
    const up = r.body.types.find((t: any) => t.key === "upwork");
    assert.deepEqual(up.versions.map((v: any) => `${v.kind}/${v.version}/${v.status}`), ["build/1/live", "build/0/legacy", "video/1/draft", "video/0/legacy"]);
    assert.ok(up.versions[0].changelog && up.versions[0].spec_path);
    const t = await api(null, "GET", "/api/lead-sources");
    assert.deepEqual(t.body.types[0].build, { current: 1, live: 1 });
  } finally { await asOwner(tx => tx.query("update type_versions set status = 'draft', live_at = null where lead_source = 'upwork' and kind = 'build' and version = 1")); }
});

test("withTypes puts type, build_v and video_v on every v2 row (the route runs it in rowsFor); null stays null", async () => {
  const h = (await pool.query("select id, workspace_id from leads where external_id = $1", [EXT])).rows[0];
  const rows: any[] = [{ id: h.id }, { id: "00000000-0000-4000-8000-000000000000" }];
  await withTypes(h.workspace_id, rows);
  assert.deepEqual([rows[0].type, rows[0].type_label, rows[0].build_v, rows[0].video_v], ["upwork", "Upwork", 0, 0]);
  assert.deepEqual([rows[1].type, rows[1].build_v, rows[1].video_v], [null, null, null]);
});

test("the product server no longer serves /api/changelog (moved to the console, Eagle products step 3)", async () => {
  assert.equal((await api(null, "GET", "/api/changelog")).status, 404);
});
