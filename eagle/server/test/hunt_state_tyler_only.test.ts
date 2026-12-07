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
