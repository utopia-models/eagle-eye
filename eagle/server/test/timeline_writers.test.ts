// Every timeline step has a FACT WRITER (UTO-4753, Eagle Eye study RC3 / fix A; L-11 in docs/features/eagle-upgrades/README.md).
// The timeline (feed.ts timelines + LIGHT_SQL, folded by hunt_state.ts) reads fact kinds out of `events`. A kind it reads that nothing writes is a
// step that can never get a time (eagle_live_queued, one_shot_scored and the text proposal read empty on the live hunts, so steps sat on "time not recorded"
// and tickets kept re-adding and removing them). This test fails when the timeline reads a kind that
//   1. is not an accepted kind of POST /rest/events (events.ts KINDS), or
//   2. has no writer in the repo: a non-test file outside eagle/server/src that names the kind and posts facts (/rest/events, eagle_emit, eagle_stage, ledger), or
//   3. has zero rows in `events` on a live database, when EAGLE_TIMELINE_LIVE_DSN points at one (the Refinery's live run sets it; the throwaway test DB has none).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const SERVER = join(dirname(fileURLToPath(import.meta.url)), "..");
const REPO = join(SERVER, "..", "..");
const src = (f: string) => readFileSync(join(SERVER, "src", f), "utf8");

/** The fact kinds the timeline code reads: `kind = 'x'`, `kind in ('x','y')`, `data->>'kind' = 'x'` in feed.ts' timeline queries. */
export function kindsRead(code: string): string[] {
  const out = new Set<string>();
  for (const m of code.matchAll(/kind'?\s*=\s*'([a-z_]+)'/g)) out.add(m[1]);
  for (const m of code.matchAll(/kind'?\s+in\s+\(([^)]*)\)/g)) for (const k of m[1].matchAll(/'([a-z_]+)'/g)) out.add(k[1]);
  return [...out].sort();
}
const timelineCode = () => {
  const feed = src("feed.ts");
  const a = feed.slice(feed.indexOf("async function timelines("), feed.indexOf("const out: Record<string, any> = {};", feed.indexOf("async function timelines(")));
  const b = feed.slice(feed.indexOf("const LIGHT_SQL"), feed.indexOf("order by i.signal_at desc", feed.indexOf("const LIGHT_SQL")));
  assert.ok(a.length > 200 && b.length > 200, "the timeline queries (timelines(), LIGHT_SQL) were not found in feed.ts");
  return a + b;
};
const accepted = () => [...src("events.ts").match(/export const KINDS = \[([^\]]*)\]/)![1].matchAll(/"([a-z_]+)"/g)].map(m => m[1]);

const POSTS = /\/rest\/events|eagle_emit|eagle_stage|ledger_append|ledger\.append|def post\(|"kind":\s*"/;
function writers(kind: string): string[] {
  const files = execFileSync("git", ["-C", REPO, "grep", "-lE", `["']${kind}["':]|${kind}:`, "--", "*.py", "*.ts", "*.js", "*.sh"], { encoding: "utf8" }).split("\n").filter(Boolean);
  return files.filter(f => !f.startsWith("eagle/server/src/") && !f.startsWith("eagle/server/test/") && !/(^|\/)tests?\/|(^|\/)test_[^/]*\.py$|\.test\.ts$|node_modules/.test(f)
    && POSTS.test(readFileSync(join(REPO, f), "utf8")));
}

test("the timeline reads the text proposal, Eagle Live queue and score facts (the RC3 steps)", () => {
  const read = kindsRead(timelineCode());
  for (const k of ["text_proposal_sent", "eagle_live_queued", "one_shot_scored", "proposal_sent", "video_attached", "vsl_recorded", "one_shot_built"])
    assert.ok(read.includes(k), `${k} is no longer read by the timeline: ${read.join(", ")}`);
});

test("every fact kind the timeline reads is an accepted kind of POST /rest/events", () => {
  const ok = accepted();
  const bad = kindsRead(timelineCode()).filter(k => !ok.includes(k));
  assert.deepEqual(bad, [], `the timeline reads kinds /rest/events refuses: ${bad.join(", ")}`);
});

test("every fact kind the timeline reads has a writer outside the server", () => {
  const none = kindsRead(timelineCode()).filter(k => writers(k).length === 0);
  assert.deepEqual(none, [], `no writer posts: ${none.join(", ")} (a step reading it can never get a time)`);
});

test("the proposal tracker writes the text proposal apart from the VSL send", () => {
  assert.ok(writers("text_proposal_sent").includes("eagle/replywatch/proposal_tracker.py"), "proposal_tracker.py no longer writes text_proposal_sent");
});

test("every fact kind the timeline reads has rows in events (live)", { skip: !process.env.EAGLE_TIMELINE_LIVE_DSN && "EAGLE_TIMELINE_LIVE_DSN not set" }, async () => {
  const pg = (await import("pg")).default;
  const c = new pg.Client({ connectionString: process.env.EAGLE_TIMELINE_LIVE_DSN });
  await c.connect();
  try {
    const kinds = kindsRead(timelineCode());
    const rows = (await c.query(`select data->>'kind' as kind, count(*)::int as n from events where type = 'fact.applied' and data->>'kind' = any($1) group by 1`, [kinds])).rows;
    const n = Object.fromEntries(rows.map((r: any) => [r.kind, r.n]));
    const empty = kinds.filter(k => !n[k]);
    assert.deepEqual(empty, [], `the timeline reads kinds with zero rows in events: ${empty.join(", ")}`);
  } finally { await c.end(); }
});

test("hunt_state: an edited proposal shows its text time on Posted and its VSL time on Sent, never one shared time", async () => {
  const { huntState } = await import("../src/hunt_state.ts");
  const s = huntState({ postedAt: "2026-12-01T06:30:00Z", textAt: "2026-12-01T06:41:17Z", trkSentAt: "2026-12-01T06:41:17Z", trkVsl: true, vslAt: "2026-12-01T06:45:37Z" });
  const by = Object.fromEntries(s.steps.map(x => [x.key, x]));
  assert.equal(by.posted.text_at, "2026-12-01T06:41:17Z");
  assert.equal(by.sent.at, "2026-12-01T06:45:37Z");
  assert.notEqual(by.posted.text_at, by.sent.at);
  for (const st of s.steps) assert.ok(st.at || ["pending", "running", "unknown"].includes(st.state), `${st.key} is ${st.state} with no time`);
});
