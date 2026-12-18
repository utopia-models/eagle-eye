// the owner 12-13 ~08:45 Cairo (Eagle Eye): "it says LinkedIn Connect failed, retrying, follow-up failed, retrying" and "it says posted December 12th, but then sent December 11th".
// 1. An `error` touch is "retrying" only when a sender scheduled the retry (retry_at); a dead row says "failed" with its reason.
// 2. A company lead that merges several postings shows ITS OWN posting's application first; a sibling posting's submit says it is another posting.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { touchStep, buildTimeline } from "../src/timeline.ts";

test("touchStep: an error row with no scheduled retry is a plain failure with its reason, never 'retrying'", () => {
  const dead = touchStep({ step: "li_connect", channel: "linkedin", status: "error", sent_at: "2026-11-22T00:44:01Z", due_at: "2026-11-25T00:44:01Z", retry_at: null, error: "Send pressed; Pending not read on screen" })!;
  assert.equal(dead.label, "LinkedIn connect failed"); assert.equal(dead.state, "failed"); assert.equal(dead.why, "Send pressed; Pending not read on screen");
  const fu = touchStep({ step: "fu_2", channel: "email", status: "error", sent_at: null, due_at: "2026-11-29T05:56:40Z" })!;
  assert.equal(fu.label, "Follow-up 2 failed");
  const live = touchStep({ step: "fu_2", channel: "email", status: "error", sent_at: null, due_at: "2026-12-13T05:00:00Z", retry_at: "2026-12-13T06:00:00Z", error: "smtp 451" })!;
  assert.equal(live.label, "Follow-up 2 failed, retrying");
  assert.equal(touchStep({ step: "fu_2", channel: "email", status: "error_final", sent_at: null, due_at: null, retry_at: "2026-12-13T06:00:00Z" })!.label, "Follow-up 2 failed");
});

test("buildTimeline: a submit to another posting of the company is labelled, never 'Applied' before this posting was posted", () => {
  const own = "https://pluribusdigital.com/join/openings?gh_jid=8229671003", other = "https://pluribusdigital.com/join/openings?gh_jid=7931434003";
  const t = buildTimeline({ kind: "founder", postingUrl: own, postedAt: "2026-12-10T21:37:00Z", foundAt: "2026-12-10T21:38:55Z",
    application: { url: other, state: "submitted", submitted_at: "2026-12-05T03:47:22Z" }, now: Date.parse("2026-12-13T06:00:00Z") });
  const a = t.steps.find(s => s.key === "applied")!;
  assert.equal(a.label, "Applied to another posting"); assert.match(a.note ?? "", /earlier posting/);
  const mine = buildTimeline({ kind: "founder", postingUrl: own, postedAt: "2026-12-10T21:37:00Z", application: { url: own, state: "submitted", submitted_at: "2026-12-10T22:00:00Z", time_to_apply_s: 1380 } });
  assert.equal(mine.steps.find(s => s.key === "applied")!.label, "Applied");
});

