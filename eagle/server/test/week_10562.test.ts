// fleet#10562: the Hunts headline. Fixtures of the owner-present list and the jobhunt summary.
import { test } from "node:test";
import assert from "node:assert/strict";
import { weekOf, cairoWeek } from "../src/week.ts";

const it = (id: string, kind: string, due: string, status = "backlog") => ({ id, kind, title: id, due_at: due, status });
test("Cairo week is Monday 00:00 to Monday 00:00 (winter UTC+2)", () => {
  const w = cairoWeek(new Date("2026-12-09T09:00:00Z"));   // a Wednesday
  assert.equal(w.from.toISOString(), "2026-12-06T22:00:00.000Z");
  assert.equal(w.to.toISOString(), "2026-12-13T22:00:00.000Z");
});
test("counts interviews and calls in the week, never cancelled, never another kind or another week", () => {
  const items = [it("a", "interview", "2026-12-09T12:00:00Z"), it("b", "call", "2026-12-10T10:00:00Z"), it("c", "interview", "2026-12-11T10:00:00Z", "cancelled"),
    it("d", "vsl-take", "2026-12-09T10:00:00Z"), it("e", "interview", "2026-12-14T10:00:00Z"), it("f", "interview", "2026-12-08T10:00:00Z", "done")];
  const w = weekOf(items, [{ stage: "interviewing", count: 5 }, { stage: "screen_booked", count: 1 }], new Date("2026-12-09T09:00:00Z"));
  assert.equal(w.owner_present, 3);
  assert.deepEqual([w.interviews, w.calls, w.interviewing, w.screen_booked], [2, 1, 5, 1]);
  assert.equal(w.headline, "This week: 3 interviews and calls · 5 interviewing · 1 screen booked");
  assert.deepEqual(w.items.map(x => x.id), ["f", "a", "b"]);
});
test("an unreadable jobhunt leaves its numbers null, not zero", () => {
  const w = weekOf([], null, new Date("2026-12-09T09:00:00Z"));
  assert.equal(w.interviewing, null);
  assert.equal(w.headline, "This week: 0 interviews and calls");
});
