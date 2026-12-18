// UTO-11288: held / refused / errored cold apps leave the sending list.
import { test } from "node:test";
import assert from "node:assert/strict";
import { bucketOf } from "../src/hunt_bucket.ts";

const base = { sent: false, type: "cold_apps", fitOk: null, planned: true, stop: null };
const app = (label: string, detail: string | null = null) => bucketOf({ ...base, outcome: { key: "applying", label, detail } });

test("an apply-engine error is not sending", () => {
  const r = app("Apply error", "LookupError: not on the page");
  assert.equal(r.bucket, "not_sending");
  assert.match(r.reason!, /^Apply error: LookupError/);
});
test("a contact-hold refusal is not sending", () => {
  const r = app("Needs answers", "contact-hold: REFUSED deny:held cold-apps-hand -> Ovid");
  assert.equal(r.bucket, "not_sending");
  assert.match(r.reason!, /^Held: /);
});
test("no apply address is not sending", () => assert.equal(app("no apply address in the post: apply on the site").bucket, "not_sending"));
test("prepared, unfilled and plain needs-answers stay planned", () => {
  for (const l of ["prepared", "Form unfilled", "Needs answers", "retry_on_desk"]) assert.equal(app(l, "required questions with no honest answer on file").bucket, "sending");
});
test("a sent row stays sending even with an error detail", () => assert.equal(bucketOf({ ...base, sent: true, outcome: { key: "applying", label: "Apply error" } }).bucket, "sending"));
