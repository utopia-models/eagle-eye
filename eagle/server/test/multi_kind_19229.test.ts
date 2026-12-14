// UTO-19229 (the owner 12-14: "if there's any way I can click 2 different kinds ... startup and cold apps"): /api/v2/hunts?kind= takes a comma list.
import { test } from "node:test";
import assert from "node:assert/strict";
import { kindFilter } from "../src/feed.ts";

test("one kind filters to its type, as before", () => {
  assert.deepEqual(kindFilter("founder").kinds, ["founder"]);
  assert.deepEqual(kindFilter("job").kinds, ["founder"]);
  assert.deepEqual(kindFilter("egypt_jobs").kinds, ["cold_apps"]);
});
test("two kinds filter to the union of their types", () => {
  assert.deepEqual(kindFilter("founder,cold_apps").kinds, ["founder", "cold_apps"]);
  assert.deepEqual(kindFilter("founder,job,cold_apps").kinds, ["founder", "cold_apps"]);
  assert.deepEqual(kindFilter("founder,cold_apps").ks, ["founder", "cold_apps"]);
});
test("no kind, or only unknown keys, means no type filter", () => {
  assert.equal(kindFilter(undefined).kinds, null);
  assert.equal(kindFilter("").kinds, null);
  assert.equal(kindFilter("all").kinds, null);
});
