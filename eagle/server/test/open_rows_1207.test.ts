// the owner 12-07 (Simplify): one rule for every Hunts tab count: OPEN ROWS = listed rows not sent yet (Posted, Building, Recorded).
import { test } from "node:test";
import assert from "node:assert/strict";
import { isOpenRow } from "../src/feed.ts";

test("open rows = every state but sent", () => {
  for (const k of ["posted", "building", "recorded"]) assert.equal(isOpenRow({ state: { key: k } }), true, k);
  assert.equal(isOpenRow({ state: { key: "sent" } }), false);
});

import { byPosted } from "../src/feed.ts";
test("default order is newest POSTED first", () => {
  const rows = [{ id: "a", ts: 1 }, { id: "c", ts: 3 }, { id: "b", ts: 2 }];
  assert.deepEqual(byPosted(rows).map(r => r.id), ["c", "b", "a"]);
});
