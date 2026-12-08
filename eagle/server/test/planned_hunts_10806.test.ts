// UTO-10806: the Hunts list shows only hunts planned to actually submit (sent, or claimed / video / build underway); a bare fit post is a candidate.
import { test } from "node:test";
import assert from "node:assert/strict";
import { isPlanned } from "../src/feed.ts";

const st = (key: string) => ({ key, label: key, why: null, posted_at: null, ready_at: null, sent_at: null }) as any;
test("a posted row nobody claimed and no video is not planned", () => {
  assert.equal(isPlanned({ state: st("posted"), claimed: false, video: false }), false);
});
test("sent, building, recorded, claimed or with a video are planned", () => {
  for (const k of ["sent", "building", "recorded"]) assert.equal(isPlanned({ state: st(k), claimed: false, video: false }), true);
  assert.equal(isPlanned({ state: st("posted"), claimed: true, video: false }), true);
  assert.equal(isPlanned({ state: st("posted"), claimed: false, video: true }), true);
});
