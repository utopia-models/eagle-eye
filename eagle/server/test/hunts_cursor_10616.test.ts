// fleet#10616: a hunts cursor whose row has left the list must not restart paging from the top.
import { test } from "node:test";
import assert from "node:assert/strict";
import { huntsPageStart, huntsCursor } from "../src/v2.ts";

const list = (...ids: string[]) => ids.map(id => ({ id }));
const page = (all: { id: string }[], cursor: string | null, limit = 2) => {
  const { at, cursor_found } = huntsPageStart(all, cursor);
  const slice = all.slice(at, at + limit);
  return { ids: slice.map(r => r.id), next: at + limit < all.length ? huntsCursor(at + slice.length - 1, slice[slice.length - 1].id) : null, cursor_found };
};

test("no cursor starts at the top", () => {
  assert.deepEqual(huntsPageStart(list("a", "b"), undefined), { at: 0, cursor_found: null });
});

test("a cursor in the list resumes right after its row, even if the row moved", () => {
  const p1 = page(list("a", "b", "c", "d", "e"), null);
  assert.deepEqual(p1.ids, ["a", "b"]); assert.equal(p1.next, "1.b");
  assert.deepEqual(page(list("a", "b", "c", "d", "e"), p1.next).ids, ["c", "d"]);
  assert.deepEqual(page(list("b", "a", "c", "d", "e"), p1.next).ids, ["a", "c"]);   // b moved up: resume after b
});

test("a cursor whose row left the list resumes where it was, never at the top", () => {
  const p1 = page(list("a", "b", "c", "d", "e"), null);
  const p2 = page(list("a", "c", "d", "e"), p1.next);   // b was sent / stopped / filtered out
  assert.deepEqual(p2.ids, ["c", "d"]); assert.equal(p2.cursor_found, false);
  assert.ok(!p2.ids.includes("a"));
});

test("a cursor past the shrunken list ends the paging", () => {
  const p = page(list("a", "b"), "7.z");
  assert.deepEqual(p.ids, []); assert.equal(p.next, null); assert.equal(p.cursor_found, false);
});

test("an old bare-id cursor not in the list ends the paging instead of restarting", () => {
  assert.deepEqual(huntsPageStart(list("a", "b", "c"), "gone"), { at: 3, cursor_found: false });
  assert.deepEqual(huntsPageStart(list("a", "b", "c"), "b"), { at: 2, cursor_found: true });
});

test("walking every page while rows leave reads each remaining row once", () => {
  let all = list(...Array.from({ length: 23 }, (_, i) => "h" + i));
  const seen: string[] = []; let cur: string | null = null;
  for (let n = 0; n < 50; n++) {
    const p = page(all, cur, 5); seen.push(...p.ids);
    all = all.filter(r => r.id !== p.ids[p.ids.length - 1]);   // the page's last row leaves before the next read
    if (!p.next) break; cur = p.next;
  }
  assert.equal(new Set(seen).size, seen.length);
  assert.equal(seen.length, 23);
});
