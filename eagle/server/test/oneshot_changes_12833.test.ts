// UTO-12833: the one-shot changes feed (GET /api/v2/oneshot-changes). No database: a throwaway git repo with one commit per system.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { parseLog, oneshotChanges, FORMAT } from "../src/oneshot_changes.ts";

test("parseLog: sha, date, subject, PR and UTO issue from the subject, only the matched files", () => {
  const out = FORMAT.replace("%H", "abc").replace("%cI", "2026-12-09T10:00:00+00:00").replace("%an", "seat").replace("%s", "UTO-12812: wire the video arm (#13072)") + "\n\noneshot/upwork/pipeline.py\n";
  const [c] = parseLog(out);
  assert.equal(c.sha, "abc");
  assert.equal(c.pr, 13072);
  assert.equal(c.pr_url, "https://github.com/utopia-models/fleet/pull/13072");
  assert.equal(c.issue, "UTO-12812");
  assert.deepEqual(c.files, ["oneshot/upwork/pipeline.py"]);
  assert.deepEqual(parseLog(""), []);
});

test("oneshotChanges: each commit lands in its own system; the shared engine excludes both systems' folders", async () => {
  const repo = mkdtempSync(join(tmpdir(), "osc-"));
  const g = (...a: string[]) => execFileSync("git", a, { cwd: repo, env: { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" } });
  g("init", "-q");
  const commit = (f: string, msg: string) => { mkdirSync(join(repo, dirname(f)), { recursive: true }); writeFileSync(join(repo, f), msg); g("add", "-A"); g("commit", "-q", "-m", msg); };
  commit("oneshot/upwork/letter.py", "UTO-1: upwork letter (#1)");
  commit("oneshot/founder/find.py", "UTO-2: founder finder (#2)");
  commit("oneshot/on_job.py", "founder on_job");
  commit("oneshot/take_judge.py", "engine judge (#3)");
  commit("docs/features/upwork-oneshot/README.md", "upwork page");
  commit("eagle/other.ts", "unrelated");
  const r = await oneshotChanges({ repo, days: 30, now: new Date(Date.now() + 1000) });
  const subj = (k: string) => r.systems.find(s => s.key === k)!.changes.map(c => c.subject);
  assert.deepEqual(subj("upwork"), ["upwork page", "UTO-1: upwork letter (#1)"]);
  assert.deepEqual(subj("founder"), ["founder on_job", "UTO-2: founder finder (#2)"]);
  assert.deepEqual(subj("shared"), ["engine judge (#3)"]);
  assert.equal(r.systems.find(s => s.key === "upwork")!.last_7d, 2);
  assert.ok(r.head);
});

test("oneshotChanges: an unreadable repo gives empty lists and head null", async () => {
  const r = await oneshotChanges({ repo: "/nonexistent/repo", run: async () => { throw new Error("no repo"); } });
  assert.equal(r.head, null);
  assert.ok(r.systems.every(s => s.changes.length === 0));
});

test("oneshotChanges: a shallow clone's boundary commit (which looks like it added every file) is dropped and flagged", async () => {
  const src = mkdtempSync(join(tmpdir(), "osc-src-"));
  const g = (cwd: string, ...a: string[]) => execFileSync("git", a, { cwd, env: { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" } });
  g(src, "init", "-q");
  for (const [f, m] of [["oneshot/upwork/a.py", "old upwork"], ["oneshot/founder/b.py", "old founder"], ["oneshot/upwork/c.py", "new upwork (#9)"]]) {
    mkdirSync(join(src, dirname(f)), { recursive: true }); writeFileSync(join(src, f), m); g(src, "add", "-A"); g(src, "commit", "-q", "-m", m);
  }
  const dst = mkdtempSync(join(tmpdir(), "osc-dst-"));
  g(dst, "clone", "-q", "--depth", "1", "file://" + src, ".");
  const r = await oneshotChanges({ repo: dst, days: 30, now: new Date(Date.now() + 1000) });
  assert.equal(r.shallow, true);
  assert.ok(r.systems.every(s => s.changes.length === 0));
});
