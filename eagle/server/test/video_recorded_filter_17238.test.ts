// UTO-17238 (the owner ask 10931): Leads > Filter > Video > Recorded lists only the leads with a video the owner recorded: the row's video key (hunt_state.ts) is
// recorded, or sent with the proposal. An AI-voiced render, a script or no video at all stays off the filtered list.
import { test } from "node:test";
import assert from "node:assert/strict";
import { videoRecorded } from "../src/feed.ts";
import { huntState } from "../src/hunt_state.ts";

const row = (video?: string) => ({ state: { key: "building", video } });

test("recorded and sent videos pass; script, claimed, none and a missing key do not", () => {
  assert.equal(videoRecorded(row("recorded")), true);
  assert.equal(videoRecorded(row("sent")), true);
  for (const k of ["none", "script", "claimed", "record", undefined]) assert.equal(videoRecorded(row(k)), false, String(k));
});

test("the key is the one hunt_state.ts gives: a take is recorded, an AI render is not", () => {
  const at = "2026-12-13T09:00:00Z";
  assert.equal(videoRecorded({ state: { video: huntState({ postedAt: at, builtAt: at, recordedAt: at, hasVideo: true } as any).video.key } }), true);
  assert.equal(videoRecorded({ state: { video: huntState({ postedAt: at, builtAt: at, renderedAt: at, hasVideo: true, extra: { auto_intro: true } } as any).video.key } }), false);
  assert.equal(videoRecorded({ state: { video: huntState({ postedAt: at, builtAt: at } as any).video.key } }), false);
});
