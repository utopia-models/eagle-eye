import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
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

test("one-shot v2: no row links to demos.example.com; Proof page first, then the /for/ page, then /for/<tag>/", () => {
  const d = mkdtempSync(join(tmpdir(), "demo-"));
  writeFileSync(join(d, "fd-a-757037.json"), JSON.stringify({ demo_url: "https://demos.example.com/757037/", for_page: { url: "https://example.com/for/tebra" } }));
  writeFileSync(join(d, "up-b-439597.json"), JSON.stringify({ demo_url: "https://demos.example.com/439597/" }));
  writeFileSync(join(d, "up-c-1.json"), JSON.stringify({ demo_url: "https://demos.example.com/703736/mvp/", proof_url: "https://example.com/p/k3J9xQ2mP7aZ" }));
  writeFileSync(join(d, "up-d-2.json"), JSON.stringify({ demo_url: "https://demos.example.com/" }));
  writeFileSync(join(d, "up-e-3.json"), JSON.stringify({ demo_url: "https://DEMOS.example.com/981222/mvp/", for_page: { url: "https://demos.example.com/x" } }));
  const root = mkdtempSync(join(tmpdir(), "demos-"));
  for (const t of ["439597", "981222"]) { mkdirSync(join(root, t)); writeFileSync(join(root, t, "index.html"), "<!doctype html>"); }
  assert.equal(demoUrlFor("fd-a-757037", d, root), "https://example.com/for/tebra");
  assert.equal(demoUrlFor("up-b-439597", d, root), "https://example.com/for/439597/");
  assert.equal(demoUrlFor("up-c-1", d, root), "https://example.com/p/k3J9xQ2mP7aZ");
  assert.equal(demoUrlFor("up-d-2", d, root), null);
  assert.equal(demoUrlFor("up-e-3", d, root), "https://example.com/for/981222/");
  for (const s of ["fd-a-757037", "up-b-439597", "up-c-1", "up-d-2", "up-e-3"]) assert.doesNotMatch(String(demoUrlFor(s, d, root)), /demos\.example\.com/i);
});

test("a /for/<tag>/ link with no built demo behind it (503 'being refreshed') is not shown", () => {
  const d = mkdtempSync(join(tmpdir(), "demo-")), root = mkdtempSync(join(tmpdir(), "demos-"));
  writeFileSync(join(d, "up-f-0080.json"), JSON.stringify({ demo_url: "https://example.com/for/0080/" }));
  writeFileSync(join(d, "up-g-0081.json"), JSON.stringify({ demo_url: "https://demos.example.com/0081/" }));
  assert.equal(demoUrlFor("up-f-0080", d, root), null);
  assert.equal(demoUrlFor("up-g-0081", d, root), null);
  mkdirSync(join(root, "0080")); writeFileSync(join(root, "0080", "index.html"), "x");
  assert.equal(demoUrlFor("up-f-0080", d, root), "https://example.com/for/0080/");
});
