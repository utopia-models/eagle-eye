// UTO-12667 (the owner ask 6916: "Some of the hunts when I click into it say data 500 status code"): the hunt page's Data panel reads
// GET /api/generation/:key -> generationFor(). Whatever the package folder looks like, generationFor answers a record or null (200, empty),
// never a throw (the route's onError turns a throw into a 500). No database: this file does not import helpers.ts.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const tmp = mkdtempSync(join(tmpdir(), "gen-12667-"));
const root = join(tmp, "packages");
mkdirSync(root);
mkdirSync(join(root, "up-good-2394"));
writeFileSync(join(root, "up-good-2394", "generation.json"), JSON.stringify({ slug: "up-good-2394", backfilled: false }));
mkdirSync(join(root, "up-half-2395"));
writeFileSync(join(root, "up-half-2395", "generation.json"), "{\"slug\": \"up-ha");   // half-written
writeFileSync(join(root, "up-half-2395", "action-script.json"), "{}");
mkdirSync(join(root, "up-urls-2396"));
writeFileSync(join(root, "up-urls-2396", "urls.json"), JSON.stringify(["https://www.upwork.com/jobs/~021111"]));
writeFileSync(join(root, "up-urls-2396", "generation.json"), JSON.stringify({ slug: "up-urls-2396" }));
process.env.ONESHOT_PKG_ROOT = root;
process.env.GENERATION_RECORD_PY = join(tmp, "missing_record.py");   // the backfill script fails: still an answer, not a throw

const { generationFor } = await import("../src/generation.ts");

test("a package with generation.json answers its record (by tag and by Upwork job id)", async () => {
  assert.deepEqual(await generationFor("2394"), { slug: "up-good-2394", backfilled: false });
  assert.deepEqual(await generationFor("~021111"), { slug: "up-urls-2396" });
});

test("no package, a bad key or a failed backfill answers null, never a throw", async () => {
  assert.equal(await generationFor("9999"), null);
  assert.equal(await generationFor("../etc"), null);
  assert.equal(await generationFor("2395"), null);
  assert.equal(await generationFor("~02nothere"), null);
});

test("a package root that cannot be listed (not a directory) answers null, never a 500", async () => {
  const file = join(tmp, "not-a-dir");
  writeFileSync(file, "x");
  process.env.ONESHOT_PKG_ROOT = file;
  const fresh: string = "../src/generation.ts?root=file";   // a second module instance reads the new ONESHOT_PKG_ROOT
  const { generationFor: g3 } = await import(fresh);
  assert.equal(await g3("2394"), null);
  assert.equal(await g3("~021111"), null);
});
