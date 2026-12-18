// UTO-17236 (the owner ask, 12-13): ?has=video,demo on /api/v2/leads and /api/accounts: a video SENT, a demo SENT, both chips = both.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseHas, hasOk, videoSent } from "../src/feed.ts";
import { accountHasOk } from "../src/accounts.ts";

test("parseHas reads the chips, ignores the rest", () => {
  assert.deepEqual(parseHas("video,demo"), { video: true, demo: true });
  assert.deepEqual(parseHas("demo"), { video: undefined, demo: true });
  assert.equal(parseHas(""), undefined);
  assert.equal(parseHas("x"), undefined);
  assert.equal(parseHas(undefined), undefined);
});

test("a lead passes the video chip only when the video was sent, not merely recorded", () => {
  assert.equal(videoSent({ state: { video: "sent" } }), true);
  for (const k of ["recorded", "script", "none", undefined]) assert.equal(videoSent({ state: { video: k } }), false, String(k));
  assert.equal(hasOk({ state: { key: "sent", video: "sent" } }, { video: true }), true);
  assert.equal(hasOk({ state: { key: "building", video: "recorded" } }, { video: true }), false);
  assert.equal(hasOk({ state: { key: "sent", video: "none" } }, undefined), true);
});

test("a lead with no demo page never passes the demo chip", () => {
  assert.equal(hasOk({ state: { key: "sent", video: "sent" }, slug: "no-such-job-0000" }, { demo: true }), false);
  assert.equal(hasOk({ state: { key: "sent", video: "sent" }, slug: "no-such-job-0000" }, { video: true, demo: true }), false);
});

test("accounts: both chips need both", () => {
  const r: any = { has: { video: true, demo: false } };
  assert.equal(accountHasOk(r, { video: true }), true);
  assert.equal(accountHasOk(r, { demo: true }), false);
  assert.equal(accountHasOk(r, { video: true, demo: true }), false);
  assert.equal(accountHasOk({} as any, { video: true }), false);
  assert.equal(accountHasOk(r, undefined), true);
});
