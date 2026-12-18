import { test } from "node:test";
import assert from "node:assert/strict";
import { huntState } from "../src/hunt_state.ts";

// the owner 12-04: Recorded holds only videos the owner recorded himself, never an AI-voiced render or an AI preview.
const base = { postedAt: "2026-12-04T01:00:00Z", builtAt: "2026-12-04T01:10:00Z", started: true };

test("an AI-voiced render is Building, not Recorded", () => {
  const s = huntState({ ...base, renderedAt: "2026-12-04T01:20:00Z", hasVideo: true, videoAt: "2026-12-04T01:20:00Z", extra: { auto_intro: true } });
  assert.equal(s.state.key, "building");
});

test("a take the owner recorded is Recorded", () => {
  const s = huntState({ ...base, recordedAt: "2026-12-04T07:21:00Z", hasVideo: true, videoAt: "2026-12-04T07:21:23Z", extra: { auto_intro: false } });
  assert.equal(s.state.key, "recorded");
});

test("a sent video stays Sent, AI or not", () => {
  const s = huntState({ ...base, vslAt: "2026-12-04T09:00:00Z", hasVideo: true, extra: { auto_intro: true } });
  assert.equal(s.state.key, "sent");
});

// the owner 12-07 (job 7746): ONE send state. A proposal that went out is Sent in the badge, the stepper and the chip, the same fact the job page's Job block reads.
test("a text-only proposal send is Sent, stepper Sent done; Recorded stays honest", () => {
  const s = huntState({ ...base, trkSentAt: "2026-12-07T09:30:29Z", trkVsl: false, hasVideo: true, videoAt: "2026-12-07T07:25:34Z", extra: { auto_intro: true, proposal_id: "2129873154120843265" } });
  assert.equal(s.state.key, "sent");
  assert.equal(s.sent_at, "2026-12-07T09:30:29Z");
  assert.equal(s.steps.find(x => x.key === "sent")!.state, "done");
  assert.equal(s.steps.find(x => x.key === "recorded")!.state, "pending");
  assert.equal(s.video.key, "script");
});

test("text sent, then the owner records: Sent and Recorded both done, the video itself not sent", () => {
  const s = huntState({ ...base, trkSentAt: "2026-12-06T14:36:37Z", trkVsl: false, recordedAt: "2026-12-07T07:20:01Z", hasVideo: true, videoAt: "2026-12-07T07:20:01Z" });
  assert.equal(s.state.key, "sent");
  assert.equal(s.steps.find(x => x.key === "recorded")!.state, "done");
  assert.equal(s.video.key, "recorded");
});

test("recorded, nothing sent stays Recorded; sent with video keeps the video's time", () => {
  assert.equal(huntState({ ...base, recordedAt: "2026-12-07T09:38:28Z", hasVideo: true }).state.key, "recorded");
  const v = huntState({ ...base, trkSentAt: "2026-12-07T09:00:00Z", trkVsl: true });
  assert.equal(v.state.key, "sent"); assert.equal(v.video.key, "sent");
});
