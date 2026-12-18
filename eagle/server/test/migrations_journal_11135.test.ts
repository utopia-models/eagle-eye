// UTO-11135 (nightly failure review 12-09): 0047 and 0048 landed as files but not in meta/_journal.json, so drizzle never
// applied them while the server code that writes leads.source shipped: every hunt upsert returned 400 ("column
// source of relation leads does not exist") and the job pollers failed for hours. Every migration file is in the journal.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

const dir = fileURLToPath(new URL("../migrations", import.meta.url));
const journal = JSON.parse(readFileSync(join(dir, "meta/_journal.json"), "utf8"));
const tags: string[] = journal.entries.map((e: any) => e.tag);

test("every migrations/*.sql file is listed in meta/_journal.json", () => {
  const files = readdirSync(dir).filter(f => f.endsWith(".sql")).map(f => f.replace(/\.sql$/, ""));
  assert.deepEqual(files.filter(f => !tags.includes(f)), []);
});

test("journal entries are unique, in idx order, with rising `when`", () => {
  assert.equal(new Set(tags).size, tags.length);
  journal.entries.forEach((e: any, i: number) => {
    assert.equal(e.idx, i, `entry ${e.tag}`);
    if (i) assert.ok(e.when > journal.entries[i - 1].when, `when of ${e.tag} must rise (drizzle skips an older one)`);
  });
});
