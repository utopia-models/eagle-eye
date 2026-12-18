// fleet-brdqs: the startup lane under either name (founder -> startup, expand phase of a parallel change).
import { test } from "node:test";
import assert from "node:assert/strict";
import { canon, stored, isStartup } from "../src/lane_names.ts";
import { typeLabel, leadType, storedKind } from "../src/lead_label.ts";
import { laneOfType } from "../src/lane_adapters.ts";
import { kindOf } from "../src/speed.ts";

test("canon / stored map old and new names both ways", () => {
  assert.equal(canon("founder"), "startup");
  assert.equal(canon("founder_email"), "startup_email");
  assert.equal(canon("upwork"), "upwork");
  assert.equal(stored("startup"), "founder");
  assert.equal(stored("cold_apps"), "cold_apps");
});

test("isStartup accepts both names only", () => {
  for (const k of ["founder", "startup", "Startup"]) assert.equal(isStartup(k), true);
  for (const k of ["upwork", "cold_apps", "", null, undefined, 3]) assert.equal(isStartup(k), false);
});

test("an old founder row and a new startup row read the same", () => {
  assert.equal(typeLabel("startup"), typeLabel("founder"));
  assert.equal(leadType("startup"), leadType("founder"));
  assert.equal(storedKind("startup"), "founder");
  assert.equal(laneOfType("startup"), laneOfType("founder"));
  assert.equal(kindOf({ kind: "startup" }), kindOf({ kind: "founder" }));
  assert.equal(kindOf({ oneshot: { kind: "startup" } }), "founder");
});
