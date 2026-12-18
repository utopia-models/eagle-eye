// PR 1 of docs/features/hunt-types.md (migration 0049): the type registry and the version registry. Proof checks from section 10, PR 1.
import "./helpers.ts";
import { pool, asOwner, resetDb } from "./helpers.ts";
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { stampVersion, listVersions } from "../src/type_registry.ts";
import { TYPE_KEYS } from "../src/lead_sources.ts";

after(() => pool.end());
await resetDb();

test("type_versions is seeded: 4 types x build 0,1 and video 0,1 where the type has one; cold_apps has no video v1", async () => {
  const rows = (await pool.query("select lead_source, kind::text kind, version, status from type_versions order by 1,2,3")).rows;
  const key = (r: any) => `${r.lead_source}/${r.kind}/${r.version}`;
  assert.deepEqual(rows.map(key), [
    "cold_apps/build/0", "cold_apps/build/1", "cold_apps/video/0", "founder/build/0", "founder/build/1", "founder/video/0", "founder/video/1", "gov_contract/build/0",
    "investor/build/0", "investor/build/1",
    "upwork/build/0", "upwork/build/1", "upwork/video/0", "upwork/video/1"]);
  assert.ok(rows.filter(r => r.version === 0).every(r => r.status === "legacy"));
  assert.deepEqual([...new Set(rows.map(r => r.lead_source))].sort(), [...TYPE_KEYS].sort());
});

test("the guard: a version is immutable, only status and its dates move; one live per (type, kind); no delete", async () => {
  await assert.rejects(asOwner(tx => tx.query("update type_versions set changelog = 'x' where lead_source = 'upwork' and kind = 'build' and version = 1")), /immutable/);
  await assert.rejects(asOwner(tx => tx.query("delete from type_versions where lead_source = 'upwork' and kind = 'build' and version = 0")), /never deleted/);
  await assert.rejects(asOwner(tx => tx.query("insert into type_versions (lead_source, kind, version, status, spec_path, changelog, created_by) values ('sprint','build',1,'draft','p','c','t')")), /check/);
  // flipping v1 live stamps live_at and is then the stamped version; a second live row for the same (type, kind) is refused. asOwner rolls back when the callback throws.
  const rollback = new Error("rollback");
  await assert.rejects(asOwner(async tx => {
    await tx.query("update type_versions set status = 'live' where lead_source = 'upwork' and kind = 'build' and version = 1");
    assert.equal(await stampVersion(tx, "upwork", "build"), 1);
    assert.ok((await tx.query("select live_at from type_versions where lead_source = 'upwork' and kind = 'build' and version = 1")).rows[0].live_at);
    await assert.rejects(tx.query("savepoint s").then(() => tx.query("insert into type_versions (lead_source, kind, version, status, spec_path, changelog, created_by) values ('upwork','build',2,'live','p','c','t')")), /one_live/);
    throw rollback;
  }), /rollback/);
});

test("stampVersion: legacy 0 when none is live; null for a type with no video", async () => {
  await pool.query("select 1");
  await asOwner(async tx => {
    assert.equal(await stampVersion(tx, "founder", "build"), 0);
    assert.equal(await stampVersion(tx, "investor", "video"), null);
    assert.equal((await listVersions(tx)).length, 14);   // + gov_contract/build/0 (0092)
  });
});
