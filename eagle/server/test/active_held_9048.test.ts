// UTO-9048 (the owner 12-06 ~22:00 Cairo, "for Active, let me see the job"): a recorded job not sent yet leads Hunts > Active, so its finished VSL plays on page 1.
import { test } from "node:test";
import assert from "node:assert/strict";
import { activeOrder, heldTake } from "../src/feed.ts";

const NOW = Date.parse("2026-12-06T20:00:00Z"), H = 3600e3;
const st = (key: string, o: any = {}) => ({ key, label: key, why: null, posted_at: null, ready_at: null, sent_at: null, ...o }) as any;

test("held = recorded and not sent", () => {
  assert.equal(heldTake(st("recorded")), true);
  assert.equal(heldTake(st("recorded", { sent_at: new Date(NOW).toISOString() })), false);
  assert.equal(heldTake(st("sent")), false);
  assert.equal(heldTake(st("building", { ready_at: new Date(NOW).toISOString() })), false);
});

test("Active: held takes first (newest take first), then waiting, then moved; a held take older than 7 days drops to its own group", () => {
  const rows = [
    { id: "wait-new", ts: NOW - 2 * H, moved: NOW - H, waiting: true },
    { id: "held-3494", ts: NOW - 5 * H, moved: NOW - 30 * 60e3, waiting: false, held: true },
    { id: "moved", ts: NOW - 50 * H, moved: NOW - 3 * H, waiting: false },
    { id: "held-9680", ts: NOW - 8 * H, moved: NOW - 20 * 60e3, waiting: false, held: true },
    { id: "held-old", ts: NOW - 12 * 24 * H, moved: NOW - 10 * 24 * H, waiting: false, held: true },
  ];
  assert.deepEqual(activeOrder(rows, NOW).map(r => r.id), ["held-9680", "held-3494", "wait-new", "moved"]);
});
