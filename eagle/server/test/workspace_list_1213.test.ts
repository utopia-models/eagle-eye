import { test } from "node:test";
import assert from "node:assert/strict";
import { memberList } from "../src/workspace_list.ts";

const owner = { slug: "owner", name: "Owner Person" }, osman = { slug: "osman", name: "Osman Khalid" }, demo = { slug: "demo", name: "Harbor Sales (demo)" };

test("the owner 12-13: a signed-in member never gets the demo workspace in the switcher", () => {
  assert.deepEqual(memberList([osman, owner], [demo], "owner").map(w => w.slug), ["owner", "osman"]);
});
test("the owner 12-13: a demo workspace the member also belongs to is still dropped (is_demo wins)", () => {
  assert.deepEqual(memberList([owner, demo], [demo], "owner").map(w => w.slug), ["owner"]);
});
test("the owner's own workspace stays first; no demo means the list is unchanged", () => {
  assert.deepEqual(memberList([osman, owner], [], "owner"), [owner, osman]);
});
