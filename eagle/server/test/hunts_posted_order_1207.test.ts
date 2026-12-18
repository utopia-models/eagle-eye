// fleet#10553 (the owner 12-07): every Hunts tab is ordered by the job's POSTED time, newest first, whatever its other times say.
import { test } from "node:test";
import assert from "node:assert/strict";
import { byPosted } from "../src/feed.ts";

const row = (id: string, posted: string, other = 0) => ({ id, ts: Date.parse(posted), found: other, moved: other });

test("rows come out newest posted first, even when detected or moved later", () => {
  const rows = [row("old", "2026-12-05T08:00:00Z", 9e12), row("new", "2026-12-07T09:30:00Z", 1), row("mid", "2026-12-06T22:10:00Z", 5e12)];
  assert.deepEqual(byPosted(rows).map(r => r.id), ["new", "mid", "old"]);
});

test("a row with no posted time sorts last and the input is not changed", () => {
  const rows = [{ id: "none", ts: 0 }, { id: "a", ts: Date.parse("2026-12-07T01:00:00Z") }];
  assert.deepEqual(byPosted(rows).map(r => r.id), ["a", "none"]);
  assert.equal(rows[0].id, "none");
});
