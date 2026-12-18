// UTO-10698: every unfinished hunt row says why in plain words (real application_timing shapes from applications.db).
import { test } from "node:test";
import assert from "node:assert/strict";
import { stopReasonOf, plainDetail } from "../src/stop_reason.ts";

const base = { kind: "cold_apps", sent: false, url: "https://boards.greenhouse.io/x/jobs/1" };
const steps = [{ key: "posted", label: "Posted", state: "done" }, { key: "built", label: "Built", state: "pending" }, { key: "sent", label: "Sent", state: "pending" }];

test("a finished row has no stop reason", () => assert.equal(stopReasonOf({ ...base, sent: true }), null));
test("cold app: the application's own detail, with no driver names or rule paths", () => {
  const a = (status: string, detail: string | null) => stopReasonOf({ ...base, app: { status, detail, confirm_state: null } });
  assert.equal(a("blocked", "apply.py driver workday-guest: filtered_low_fit (fit/core/no-software-c"), "The apply engine was blocked on this posting: filtered out: the job does not fit");
  assert.equal(a("skipped", "the posting says it is not fully remote: 'hybrid work'; not submitted"), "Skipped: the posting says it is not fully remote: 'hybrid work'");
  assert.equal(a("unfilled", "required questions with no honest answer on file; not submitted"), "Required questions with no honest answer on file");
  assert.match(a("blocked", "apply.py driver x-input: human_submit_required (held/ashby-xdriver: he")!, /needs a person to submit it by hand/);
  assert.equal(a("duplicate", "already applied to GitLab for this role (greenhouse:8952867002)"), "Already applied to GitLab for this role");
  assert.equal(a("detected", null), "Lead, waiting for its application to be prepared");
  assert.equal(stopReasonOf({ ...base, app: { status: "needs_answers", detail: null, confirm_state: "unconfirmed" } }), "Needs answers to screening questions");
});
test("Upwork: the one-shot's stop, the reject, the decline", () => {
  const u = { kind: "upwork", sent: false, url: "https://www.upwork.com/jobs/~0123456789" };
  assert.equal(stopReasonOf({ ...u, oneshot: { stop_reason: "demo gate failed" } }), "Demo gate failed");
  assert.equal(stopReasonOf({ ...u, rejectReason: "budget under $100" }), "Budget under $100");
  assert.equal(stopReasonOf({ ...u, declined: { reason: "not our kind of work" } }), "Not our kind of work");
  assert.equal(stopReasonOf({ ...u, review: { status: "stopped", reason: "client asked for calls" } }), "Client asked for calls");
});
test("aggregator rows with no submitter and Lever rows waiting on a captcha", () => {
  assert.match(stopReasonOf({ ...base, kind: "founder", url: "https://himalayas.app/jobs/x" })!, /^No submitter for this site/);
  assert.match(stopReasonOf({ ...base, kind: "founder", url: "https://weworkremotely.com/remote-jobs/x", app: { status: "detected", detail: null, confirm_state: null } })!, /^No submitter for this site/);
  assert.equal(stopReasonOf({ ...base, url: "https://jobs.lever.co/acme/123", app: { status: "prepared", detail: null, confirm_state: null } }), "Waiting on captcha: Lever asks for one a person must solve");
});
test("a row with no record still says what it is waiting on", () => {
  assert.equal(stopReasonOf({ ...base, steps }), "Waiting on: built");
  assert.equal(stopReasonOf({ ...base, steps: steps.map(s => s.key === "built" ? { ...s, state: "done" } : s) }), "Built, waiting to be sent");
  assert.equal(stopReasonOf({ ...base, steps: [{ key: "built", label: "Built", state: "failed", why: "no reason recorded" }] }), "No reason recorded");
  assert.equal(stopReasonOf(base), "Not sent yet");
});
test("plainDetail drops codes", () => assert.equal(plainDetail("apply.py driver oracle-guest: closed (closed: the board says the posting is gone)"), "The posting is closed"));
