// knowledge#19942: a row the fit filter rejected is listed in `rejected` with its one line, and is in no hunt lane, item or count.
import { resetDb, pool, token, api } from "./helpers.ts";
import { test, before, after } from "node:test";
import assert from "node:assert/strict";

let tok: string;
before(async () => { await resetDb(); tok = await token(); });
after(() => pool.end());

const job = (n: number, details: Record<string, unknown>) => {
  const link = `https://example.test/jobs/${n}`, at = new Date().toISOString();
  return { huntType: "founder", externalId: link, target: `Co ${n}`, signal: `Engineer ${n}`, signalAt: at,
    details: { link, post: true, board: "We Work Remotely", poller: "wwr", posted_basis: "exact", ...details },
    jobPost: { title: `Engineer ${n}`, board: "We Work Remotely", postedAt: at, sourceUrl: link } };
};
const put = async (body: unknown) => { const r = await api(tok, "POST", "/rest/huntItems?upsert=true", body); assert.ok(r.status < 300, JSON.stringify(r.body)); };
const feed = async () => (await api(null, "GET", "/api/feed?workspace=owner")).body;

test("rejected rows leave the lanes and carry their reason; a later stamp merges into the same row", async () => {
  await put(job(1, {}));
  await put(job(2, { reject_reason: "Not in our lanes: no engineering keyword in the title" }));
  let f = await feed();
  const lane = f.hunts.find((l: any) => l.id === "jobs");
  assert.deepEqual(lane.feed.map((r: any) => r.what), ["Engineer 1"]);
  assert.deepEqual(f.items.map((r: any) => [r.signal, r.externalId]), [["Engineer 1", "https://example.test/jobs/1"]]);
  assert.equal(lane.funnel[0].v, 1);
  assert.deepEqual(f.rejected.map((r: any) => [r.signal, r.reason]), [["Engineer 2", "Not in our lanes: no engineering keyword in the title"]]);

  const { jobPost: _, ...stamp } = job(1, {});
  await put({ ...stamp, details: { build_started: "2026-11-27T02:00:00Z" } });
  f = await feed();
  const row = f.hunts.find((l: any) => l.id === "jobs").feed[0];
  assert.equal(row.build_started, "2026-11-27T02:00:00Z");
  assert.equal(row.poller, "wwr");   // details merged, never replaced
});
