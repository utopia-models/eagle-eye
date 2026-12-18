// fleet-loa97 (the owner 12-14 card "Everything, with aliases"): the founder lead lane reads "Startup" on every Eagle Eye surface;
// the stored kind stays "founder" and the API takes kind=startup (and a startup,cold_application multi-select) as aliases.
import { test } from "node:test";
import assert from "node:assert/strict";
import { identOf } from "../src/oneshot.ts";
import { storedKind, typeLabel } from "../src/lead_label.ts";

test("a non-Upwork build is a FOR page build, never Founder Build", () => {
  assert.equal(identOf({ kind: "founder", title: "AI engineer" }, null, false, null).type, "FOR page build");
  assert.equal(identOf({ kind: "job", title: "AI engineer" }, null, false, null).type, "FOR page build");
  assert.equal(identOf({ kind: "upwork", title: "Fix my API" }, null, false, null).type, "Upwork Build");
});

test("kind=startup and the multi-select startup,cold_application map to the stored kinds", () => {
  assert.equal(storedKind("startup"), "founder");
  assert.equal(storedKind("founder"), "founder");
  assert.equal(storedKind("startup,cold_application"), "founder,cold_apps");
  assert.equal(typeLabel("founder"), "Job boards");
});
