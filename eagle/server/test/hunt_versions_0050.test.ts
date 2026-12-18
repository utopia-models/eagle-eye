// PR 2 of docs/features/hunt-types.md (migration 0050): the version columns on the hunt row, the event columns, and the sprint fold for a writer that still sends sprint.
import "./helpers.ts";
import { resetDb, pool, token, api, asOwner, item } from "./helpers.ts";
import { test, after } from "node:test";
import assert from "node:assert/strict";

after(() => pool.end());
await resetDb();

test("a writer that still sends leadSource sprint lands as a founder hunt with source funding and its funding row; the lane is founder", async () => {
  const tok = await token();
  const r = await api(tok, "POST", "/rest/leads?upsert=true", item({ leadSource: "sprint", externalId: "https://launch.example/raise", upwork: undefined,
    funding: { kind: "launch", round: "Seed", announcedOn: "2026-11-21", sourceUrl: "https://launch.example/raise" } }));
  assert.ok(r.status < 300, JSON.stringify(r.body));
  const row = (await pool.query("select lead_source, source, lane, details->>'source' as dsrc, (select count(*)::int from funding_signals f where f.item_id = leads.id) as funding from leads where external_id = $1", ["https://launch.example/raise"])).rows[0];
  assert.deepEqual(row, { lead_source: "founder", source: "funding", lane: "founder", dsrc: "funding", funding: 1 });
});

test("build_version and video_version name a version the type has; an unknown one is refused; null means not built / no video", async () => {
  const tok = await token();
  const r = await api(tok, "POST", "/rest/leads?upsert=true", item({ externalId: "~0221000000000000000777" }));
  assert.ok(r.status < 300);
  const id = (await pool.query("select id, build_version, video_version from leads where external_id = '~0221000000000000000777'")).rows[0];
  assert.equal(id.build_version, null); assert.equal(id.video_version, null);
  await asOwner(tx => tx.query("update leads set build_version = 0, video_version = 0 where id = $1", [id.id]));
  await assert.rejects(asOwner(tx => tx.query("update leads set build_version = 9 where id = $1", [id.id])), /no such build version/);
  await assert.rejects(asOwner(tx => tx.query("update leads set video_version = 5 where id = $1", [id.id])), /no such video version/);
});

test("deal_events carries events about a hunt: class core by default, supplemental allowed, idempotent on (workspace, source, ref)", async () => {
  const hid = (await pool.query("select id, workspace_id from leads where external_id = '~0221000000000000000777'")).rows[0];
  const ins = () => asOwner(tx => tx.query(`insert into deal_events (workspace_id, lead_id, at, stage, kind, source, ref, event, class, payload)
    values ($1, $2, now(), 'video', 'video.rendered', 'test', 'render:x#1', 'video.rendered', 'supplemental', '{"video_version":0}') on conflict (workspace_id, source, ref) do nothing`, [hid.workspace_id, hid.id]));
  await ins(); await ins();
  assert.equal((await pool.query("select count(*)::int n from deal_events where lead_id = $1", [hid.id])).rows[0].n, 1);
  await assert.rejects(asOwner(tx => tx.query("insert into deal_events (workspace_id, at, stage, kind, source, ref) values ($1, now(), 's', 'k', 'test', 'nosubject')", [hid.workspace_id])), /subject_check/);
  await assert.rejects(asOwner(tx => tx.query("insert into deal_events (workspace_id, lead_id, at, stage, kind, source, ref, class) values ($1, $2, now(), 's', 'k', 'test', 'badclass', 'other')", [hid.workspace_id, hid.id])), /class_check/);
});
