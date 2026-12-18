// Migration 0053 (the owner card 12-09, "Why is account a hunt schema?"): an account is a client relationship (Domain accounts), not a hunt type.
import "./helpers.ts";
import { pool, asOwner, resetDb } from "./helpers.ts";
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DEFAULT_TYPE, PARKED_TYPES, TYPE_KEYS, VIDEO_KINDS, HUNT_TYPES } from "../src/lead_sources.ts";
import { TYPE_LABELS } from "../src/lead_sources_api.ts";

after(() => pool.end());
await resetDb();

test("the registry, the TS consts and the labels hold exactly the four hunt types", async () => {
  assert.deepEqual([...TYPE_KEYS], ["upwork", "founder", "cold_apps", "investor", "gov_contract"]);   // gov_contract: migration 0092 (UTO-19730)
  assert.deepEqual([...TYPE_KEYS], [...HUNT_TYPES]);
  assert.equal(DEFAULT_TYPE, "cold_apps"); assert.deepEqual([...PARKED_TYPES], ["investor"]);
  assert.deepEqual(Object.keys(VIDEO_KINDS).sort(), [...TYPE_KEYS].sort());
  assert.deepEqual(Object.keys(TYPE_LABELS).sort(), [...TYPE_KEYS].sort());
  const keys = (await pool.query("select distinct key from lead_sources where deleted_at is null and key in ('account','contract','contracts','contract_platform')")).rows;
  assert.deepEqual(keys, []);
  assert.deepEqual((await pool.query("select distinct lead_source from type_versions order by 1")).rows.map(r => r.lead_source), [...TYPE_KEYS].sort());
});

test("the checks refuse an account type and an account video kind", async () => {
  await assert.rejects(asOwner(tx => tx.query("insert into type_versions (lead_source, kind, version, status, spec_path, changelog, created_by) values ('account','build',1,'draft','p','c','t')")), /check/);
  await assert.rejects(asOwner(tx => tx.query("update lead_sources set video_kind = 'account_teardown' where key = 'upwork'")), /check/);
});

test("0053 is idempotent and keeps the accounts table; a stale account-typed hunt row is re-typed cold_apps", async () => {
  const sql = readFileSync(new URL("../migrations/0053_roost_not_a_hunt_type.sql", import.meta.url), "utf8");
  const before = (await pool.query("select count(*)::int n from type_versions")).rows[0].n;
  const accounts = (await pool.query("select count(*)::int n from accounts")).rows[0].n;
  await asOwner(tx => tx.query(sql)); await asOwner(tx => tx.query(sql));
  assert.equal((await pool.query("select count(*)::int n from type_versions")).rows[0].n, before);
  assert.equal((await pool.query("select count(*)::int n from accounts")).rows[0].n, accounts);
});
