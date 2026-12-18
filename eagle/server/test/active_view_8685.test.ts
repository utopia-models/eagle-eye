// UTO-8685 (the owner 12-06 card #10556): Hunts > Active = "waiting for his take or moving now". First the hunts waiting for the owner's take (built, not recorded,
// not sent; newest post first), then the rows that changed in the last 24 h (built, recorded, sent, replied). A row sent > 24 h ago and quiet is not in Active.
import { test } from "node:test";
import assert from "node:assert/strict";
import { activeOrder, movedAt, waitingTake } from "../src/feed.ts";

const NOW = Date.parse("2026-12-06T12:00:00Z"), H = 3600e3;
const st = (key: string, o: any = {}) => ({ key, label: key, why: null, posted_at: null, ready_at: null, sent_at: null, ...o }) as any;
const iso = (ms: number) => new Date(ms).toISOString();

test("waiting = built, not failed, not recorded or sent; cold apps never wait on a take", () => {
  assert.equal(waitingTake("upwork", st("building", { ready_at: iso(NOW - H) })), true);
  assert.equal(waitingTake("upwork", st("building")), false);                                   // still building, nothing to take yet
  assert.equal(waitingTake("upwork", st("building", { ready_at: iso(NOW), why: "render failed" })), false);
  assert.equal(waitingTake("upwork", st("recorded", { ready_at: iso(NOW) })), false);
  assert.equal(waitingTake("upwork", st("sent", { ready_at: iso(NOW) })), false);
  assert.equal(waitingTake("cold_apps", st("building", { ready_at: iso(NOW) })), false);
});

test("moved = the newest change after the post (built, recorded, sent, text, reply, warm)", () => {
  assert.equal(movedAt({}, st("posted"), null), 0);
  assert.equal(movedAt({ last_reply_at: new Date(NOW - 2 * H) }, st("sent", { sent_at: iso(NOW - 50 * H) }), null), NOW - 2 * H);
  assert.equal(movedAt({ recorded_at: iso(NOW - 5 * H) }, st("recorded", { ready_at: iso(NOW - 9 * H) }), null), NOW - 5 * H);
  assert.equal(movedAt({}, st("posted"), { at: iso(NOW - H), why: "opens", opens: 2 }), NOW - H);
});

test("Active lists waiting (newest post first), then moved in 24 h (newest change first); quiet sent rows drop out", () => {
  const rows = [
    { id: "sent-quiet", ts: NOW - 72 * H, moved: NOW - 48 * H, waiting: false },     // sent Dec 4, nothing since: Sent view only
    { id: "wait-old", ts: NOW - 30 * H, moved: NOW - 29 * H, waiting: true },
    { id: "replied", ts: NOW - 96 * H, moved: NOW - 3 * H, waiting: false },          // sent days ago, replied today: moving
    { id: "wait-new", ts: NOW - 2 * H, moved: NOW - H, waiting: true },
    { id: "recorded", ts: NOW - 20 * H, moved: NOW - 6 * H, waiting: false },
    { id: "posted-only", ts: NOW - H, moved: 0, waiting: false },                       // nothing built yet: not his to act on
    { id: "wait-stale", ts: NOW - 9 * 24 * H, moved: NOW - 8 * 24 * H, waiting: true }, // older than the 7-day list
  ];
  assert.deepEqual(activeOrder(rows, NOW).map(r => r.id), ["wait-new", "wait-old", "replied", "recorded"]);
});
