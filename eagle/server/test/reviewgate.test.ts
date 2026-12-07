// The app's review answer goes through card-queue (stubbed here); the state is only ever changed by that path.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { answerReview, readReview } from "../src/reviewgate.ts";

const dir = mkdtempSync(join(tmpdir(), "rg-")); process.env.REVIEW_GATE_DIR = dir;
const rec = (key: string, state: string, card: string | null) => writeFileSync(join(dir, `video--${key}.json`), JSON.stringify({ kind: "video", key, title: "T " + key, state, card }));

test("reads the record by the slug in the card link", () => {
  rec("up-a-1", "in_review", "c1");
  const r = readReview("review-video-up-a-1");
  assert.deepEqual([r.state, r.card, r.title], ["in_review", "c1", "T up-a-1"]);
  assert.throws(() => readReview("up-a-1"), /not a review video/);
  assert.throws(() => readReview("review-video-nope"), /no review item/);
});
test("approve and decline run review_gate on the item's key; the decline reason is one token", async () => {
  rec("up-b-2", "in_review", "c2"); const seen: string[][] = [];
  await answerReview("review-video-up-b-2", "approve", undefined, async a => { seen.push(a); return { code: 0, out: "" }; });
  await answerReview("review-video-up-b-2", "decline", "too  long intro", async a => { seen.push(a); return { code: 0, out: "" }; });
  assert.deepEqual(seen.map(a => a.slice(a.findIndex(x => x.endsWith("review_gate.py")) + 1)),
    [["approve", "video", "up-b-2", "--by", "owner"], ["decline", "video", "up-b-2", "--by", "owner", "--reason", "too_long_intro"]]);
});
test("a decided item answers 409; a gate failure is a 502 and changes nothing", async () => {
  rec("up-c-3", "approved", "c3");
  await assert.rejects(answerReview("review-video-up-c-3", "decline", undefined, async () => ({ code: 0, out: "" })), /already approved/);
  rec("up-d-4", "in_review", "c4");
  await assert.rejects(answerReview("review-video-up-d-4", "approve", undefined, async () => ({ code: 1, out: "boom" })), /did not take the answer/);
  assert.equal(readReview("review-video-up-d-4").state, "in_review");
  await assert.rejects(answerReview("review-video-up-d-4", "maybe", undefined), /approve or decline/);
});

test("every kind answers by its own kind and key (fleet#10270), and change carries the note", async () => {
  writeFileSync(join(dir, "founder-video--acme-1.json"), JSON.stringify({ kind: "founder-video", key: "acme-1", title: "F", state: "in_review", card: "c9" }));
  assert.equal(readReview("review-founder-video-acme-1").kind, "founder-video");
  const seen: string[][] = [];
  await answerReview("review-founder-video-acme-1", "change", "cut  the intro", async a => { seen.push(a); return { code: 0, out: "" }; });
  assert.deepEqual(seen[0].slice(seen[0].findIndex(x => x.endsWith("review_gate.py")) + 1), ["change", "founder-video", "acme-1", "--by", "owner", "--note", "cut_the_intro"]);
});
