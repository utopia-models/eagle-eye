import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { takeUrl } from "../src/feed.ts";

// fleet#10617: two Upwork jobs whose ids end in the same 4 digits. The take lookup answered the FIRST folder ending in "-<tag>",
// so a row could play another job's video. Now its own slug wins, and a tag shared by two folders plays nothing.
function hunts(...names: string[]) {
  const d = mkdtempSync(join(tmpdir(), "hunts-"));
  for (const n of names) { mkdirSync(join(d, n)); writeFileSync(join(d, n, "take.mp4"), "x"); }
  return d;
}

test("a 4-digit tag two take folders share plays neither (never another job's video)", () => {
  const d = hunts("up-alpha-editor-9263", "up-zeta-shopify-9263");
  assert.equal(takeUrl("9263", [], d), null);
});

test("the row's own slug picks its folder even when the tag is shared", () => {
  const d = hunts("up-alpha-editor-9263", "up-zeta-shopify-9263");
  assert.equal(takeUrl("9263", [null, "up-zeta-shopify-9263"], d), "/api/vsl/file/up-zeta-shopify-9263");
  assert.equal(takeUrl("9263", ["up-alpha-editor-9263"], d), "/api/vsl/file/up-alpha-editor-9263");
});

test("a tag only one folder carries still finds it; no folder = null", () => {
  const d = hunts("up-alpha-editor-9263", "fd-founder-role-596203");
  assert.equal(takeUrl("9263", [], d), "/api/vsl/file/up-alpha-editor-9263");
  assert.equal(takeUrl("596203", [], d), "/api/vsl/file/fd-founder-role-596203");
  assert.equal(takeUrl("1111", ["up-not-here-1111"], d), null);
  assert.equal(takeUrl(null, [], d), null);
});
