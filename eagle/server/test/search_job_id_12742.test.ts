import { test } from "node:test";
import assert from "node:assert/strict";
import { qMatches } from "../src/feed.ts";

// UTO-12742 (the owner 11-30: "a search bar to search for the job id"): the number on the row (job_id4) and the job ref find the row on every hunt type.
const row = (o: Partial<{ tag: string; id_digits: string; job4: string; ref: string }>) => ({ tag: "", id_digits: "", text: "data engineer acme", ...o }) as any;

test("a cold app is found by the job id it shows and by its ATS number", () => {
  const r = row({ job4: "6951", ref: "workday:46951" });
  assert.equal(qMatches(r, "6951"), true);
  assert.equal(qMatches(r, "46951"), true);
  assert.equal(qMatches(r, "workday:46951"), true);
  assert.equal(qMatches(r, "#6951"), true);
  assert.equal(qMatches(r, "4695"), false);
});

test("a founder row is found by its shown id as well as its hash tag", () => {
  const r = row({ tag: "596203", job4: "2345", ref: "https://boards.greenhouse.io/acme/jobs/4012345?gh_src=x" });
  assert.equal(qMatches(r, "6203"), true);
  assert.equal(qMatches(r, "2345"), true);
  assert.equal(qMatches(r, "4012345"), true);
  assert.equal(qMatches(r, "9999"), false);
});

test("a hex job id tail (ashby, lever) is found by what the row shows", () => {
  const r = row({ job4: "a3f2", ref: "https://jobs.ashbyhq.com/acme/1b2c3d4e-0000-4000-8000-00000000a3f2" });
  assert.equal(qMatches(r, "a3f2"), true);
  assert.equal(qMatches(r, "A3F2"), true);
});

test("an Upwork row keeps matching by the end of its ~0 id, and words still all must appear", () => {
  const r = row({ id_digits: "01234567894198", job4: "4198", ref: "~01234567894198" });
  assert.equal(qMatches(r, "4198"), true);
  assert.equal(qMatches(r, "~01234567894198"), true);
  assert.equal(qMatches(r, "acme 4198"), true);
  assert.equal(qMatches(r, "globex 4198"), false);
});
