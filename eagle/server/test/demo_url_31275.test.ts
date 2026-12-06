import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { demoUrlFor, demoViewsFor } from "../src/demo_url.ts";

test("demo_url is read from the job's own state file; bad slugs and non-https are refused", () => {
  const d = mkdtempSync(join(tmpdir(), "demo-"));
  writeFileSync(join(d, "up-x-3473.json"), JSON.stringify({ demo_url: "https://demos.example.com/3473/" }));
  writeFileSync(join(d, "up-y-1.json"), JSON.stringify({ demo_url: "javascript:alert(1)" }));
  assert.equal(demoUrlFor("up-x-3473", d), "https://demos.example.com/3473/");
  assert.equal(demoUrlFor("up-y-1", d), null);
  assert.equal(demoUrlFor("../etc/passwd", d), null);
  assert.equal(demoUrlFor("missing", d), null);
  assert.equal(demoUrlFor(null, d), null);
});

test("demo_views (UTO-8118) is read from the job's state file and absent until a view lands", () => {
  const d = mkdtempSync(join(tmpdir(), "demo-"));
  writeFileSync(join(d, "up-x-3473.json"), JSON.stringify({ demo_views: { first_at: "2026-12-05T17:00:00Z", last_at: "2026-12-05T17:05:00Z", count: 3, tabs: {} } }));
  writeFileSync(join(d, "up-y-1.json"), JSON.stringify({ demo_views: { count: "x" } }));
  assert.deepEqual(demoViewsFor("up-x-3473", d), { first_at: "2026-12-05T17:00:00Z", last_at: "2026-12-05T17:05:00Z", count: 3 });
  assert.equal(demoViewsFor("up-y-1", d), null);
  assert.equal(demoViewsFor("../x", d), null);
  assert.equal(demoViewsFor("missing", d), null);
});
