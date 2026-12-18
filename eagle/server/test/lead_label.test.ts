import { test } from "node:test";
import assert from "node:assert/strict";
import { typeLabel } from "../src/lead_label.ts";
test("one of four labels; sprint is Founder; calls and application have none", () => {
  assert.equal(typeLabel("founder"), "Job boards");
  assert.equal(typeLabel("sprint"), "Job boards");
  assert.equal(typeLabel("cold_apps"), "Job boards");
  assert.equal(typeLabel("upwork"), "Upwork");
  assert.equal(typeLabel("investor"), "Investor");
  assert.equal(typeLabel("calls"), null);
  assert.equal(typeLabel("application"), null);
});

test("Rename S2: the new names map both ways", async () => {
  const { leadType, storedKind } = await import("../src/lead_label.ts");
  assert.equal(leadType("founder"), "startup"); assert.equal(leadType("cold_apps"), "cold_application"); assert.equal(leadType("upwork"), "upwork");
  assert.equal(storedKind("startup"), "founder"); assert.equal(storedKind("cold_application"), "cold_apps"); assert.equal(storedKind("upwork"), "upwork"); assert.equal(storedKind(""), undefined);
  assert.equal(storedKind("startup,cold_apps"), "founder,cold_apps"); assert.equal(storedKind("upwork, startup"), "upwork,founder");   // the multi-select Kind filter
});
