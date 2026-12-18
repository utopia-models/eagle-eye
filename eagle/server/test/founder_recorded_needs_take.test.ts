import { test } from "node:test";
import assert from "node:assert/strict";
import { stateOf } from "../src/v2.ts";

// the owner 12-07: Recorded = a take the owner recorded. A founder row has no tracker; its ATS application submit is Applied (Sent), never Recorded.
// Case: Founding Security Engineer 012268, applied 01:02:18Z, build still retrying, no take.
const st: any = { posted_at: "2026-12-08T01:00:25Z", sent_at: "2026-12-08T01:02:18Z", ready_at: null };
const tl = (o: any = {}) => ({ steps: [], run: { stages: [{ stage: "diagram", at: "2026-12-08T01:44:50Z", ok: true }] }, ...o });

test("founder 012268: applied yes, recorded no, built not invented", () => {
  const s = stateOf({ tl: tl(), st, tracker: null, hasVideo: false, take: false });
  const step = (k: string) => s.steps.find(x => x.key === k)!;
  assert.equal(step("sent").state, "done");
  assert.equal(step("sent").at, "2026-12-08T01:02:18Z");
  assert.equal(step("recorded").state, "pending");
  assert.equal(step("recorded").at, null);
  assert.equal(step("built").state, "pending");
  assert.equal(s.state.key, "sent");
});

test("founder with a real take: Recorded done at the take, Applied at the submit", () => {
  const s = stateOf({ tl: tl({ steps: [{ key: "recorded", at: "2026-12-08T03:00:00Z" }] }), st, tracker: null, hasVideo: true, take: true });
  const step = (k: string) => s.steps.find(x => x.key === k)!;
  assert.equal(step("recorded").state, "done");
  assert.equal(step("sent").state, "done");
});
