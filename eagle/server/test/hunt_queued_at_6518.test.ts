// UTO-6518 (fleet#9118): the Recorded step keeps "queued in Eagle Live" time after the take is recorded and sent.
import test from "node:test";
import assert from "node:assert/strict";
import { huntState } from "../src/hunt_state.ts";

const base = { postedAt: "2026-12-01T08:24:19Z", builtAt: "2026-12-01T09:13:22Z", queuedAt: "2026-12-01T09:20:00Z", recordedAt: "2026-12-01T12:00:00Z", vslAt: "2026-12-01T13:21:15Z" };

test("a sent row keeps queued_at on its Recorded step", () => {
  const s = huntState({ ...base, claim: { recorded: true } } as any);
  const rec = s.steps.find(x => x.key === "recorded")!;
  assert.equal(s.state.key, "sent");
  assert.equal(rec.queued_at, "2026-12-01T09:20:00Z");
});

test("a row still queued shows the queue note and falls back to built time", () => {
  const s = huntState({ postedAt: base.postedAt, builtAt: base.builtAt, claim: { place: 2 } } as any);
  const rec = s.steps.find(x => x.key === "recorded")!;
  assert.equal(rec.note, "queued in Eagle Live #2");
  assert.equal(rec.queued_at, base.builtAt);
});

test("a row never queued has no queued_at", () => {
  const s = huntState({ postedAt: base.postedAt, builtAt: base.builtAt } as any);
  assert.equal(s.steps.find(x => x.key === "recorded")!.queued_at, null);
});
