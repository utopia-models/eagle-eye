import { test } from "node:test";
import assert from "node:assert/strict";
import { appliedSpeeds, minSec } from "../src/timeline.ts";

test("both speeds, labelled, minutes and seconds", () => {
  assert.equal(minSec(871), "14 min 31 s");
  assert.equal(minSec(45), "45 s");
  assert.deepEqual(appliedSpeeds(871, "2026-12-17T04:15:59Z", "2026-12-17T04:05:39Z"), ["Posted to applied 14 min 31 s", "Found to applied 10 min 20 s"]);
  assert.deepEqual(appliedSpeeds(null, null, null), []);
});
