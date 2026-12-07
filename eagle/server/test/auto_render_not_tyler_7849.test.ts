import { test } from "node:test";
import assert from "node:assert/strict";
import { stateOf } from "../src/v2.ts";
import { hasOwnerTake, isAutoRender } from "../src/oneshot.ts";

// UTO-7849: an AUTO-ORB-3TAB render declares voice owner (UTO-7704) but is no take; only a real take is Recorded / Recorded by the owner.
const st: any = { posted_at: "2026-12-04T23:27:24Z", ready_at: "2026-12-05T00:19:13Z" };
const steps = (extra: any) => [{ key: "built", at: "2026-12-05T00:19:13Z" }, { key: "recorded", at: "2026-12-05T00:28:39Z", ...extra }];
const orb = { variant_id: "AUTO-ORB-3TAB", versions: [{ variant_id: "AUTO-ORB-3TAB" }] };

test("7831-shaped: auto render, no take -> not Recorded, not a take", () => {
  const video = { url: "/api/vsl/file/x-7831", file: null, auto_intro: false };
  const take = hasOwnerTake(null, video, []);
  assert.equal(take, false);
  const auto = isAutoRender(orb, null, take);
  assert.equal(auto, true);
  const s = stateOf({ tl: { steps: steps({}), vsl: video, run: { stages: [] } }, st, tracker: null, hasVideo: true, videoAt: "2026-12-05T00:28:39Z", autoRender: auto });
  assert.notEqual(s.state.key, "recorded");
});

test("7591-shaped: a real Full take is Recorded and counts as a take", () => {
  const video = { url: "/api/vsl/x-7591-full.mp4", file: "x-7591-full.mp4", auto_intro: false };
  const claim: any = { slug: "x-7591", mode: "full", phase: "recorded", place: null, recorded: true };
  const take = hasOwnerTake(claim, video, []);
  assert.equal(take, true);
  const auto = isAutoRender({ variant_id: "FULL-CIRCLE-SUB-DEMO-PYDIAG" }, claim, take);
  assert.equal(auto, false);
  const s = stateOf({ tl: { steps: steps({}), vsl: video, run: { stages: [] } }, st, tracker: null, claim, hasVideo: true, videoAt: "2026-12-05T00:28:39Z", autoRender: auto });
  assert.equal(s.state.key, "recorded");
});

test("a take stage with a take id counts as a take; a claim with no take is still an auto render", () => {
  assert.equal(hasOwnerTake(null, null, [{ stage: "take_end" }]), true);
  assert.equal(hasOwnerTake(null, null, [{ stage: "x", take: "t1" }]), true);
  assert.equal(isAutoRender(orb, { slug: "a" } as any, false), true);
});
