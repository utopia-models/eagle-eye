// The text proposal and the VSL send are two facts with two times (UTO-4753, RC3): proposal_tracker.py writes `text_proposal_sent` at the job record's
// t.text_proposal and `video_attached` at t.vsl_sent, both under the ONE proposal id (the VSL is edited onto the text proposal). The timeline must keep
// the text time, even though a video fact carries the same proposal id (that re-sighting rule hid the text send before).
import { resetDb, pool, token, api, item } from "./helpers.ts";
import { test, before, after } from "node:test";
import assert from "node:assert/strict";

let tok: string;
before(async () => { await resetDb(); tok = await token(); });
after(() => pool.end());

const fact = async (o: Record<string, unknown>) => {
  const r = await api(tok, "POST", "/rest/events", { source: "test", proof: {}, ...o });
  assert.equal(r.status, 200, JSON.stringify(r.body));
};

test("text_proposal_sent and video_attached on one proposal id: Text offer sent and VSL sent keep their own times", async () => {
  const r = await api(tok, "POST", "/rest/huntItems?upsert=true", item({ externalId: "~022100000000000004753" }));
  assert.ok(r.status < 300, JSON.stringify(r.body));
  const id = r.body.data.createHuntItem.id;
  const pid = "2127655094302404753";
  await fact({ kind: "text_proposal_sent", at: "2026-12-01T06:41:17Z", key: `text_proposal_sent:${pid}`, itemRef: { itemId: id }, proof: { proposal_id: pid, arm: "T" } });
  await fact({ kind: "video_attached", at: "2026-12-01T06:45:37Z", key: `video_attached:tracker:${pid}`, itemRef: { itemId: id }, proof: { proposal_id: pid, video: true, arm: "E" } });
  const tl = (await api(null, "GET", "/api/feed?workspace=owner")).body.timelines[id];
  const s = Object.fromEntries(tl.steps.map((x: any) => [x.key, x]));
  assert.deepEqual([s.text.state, s.text.at], ["done", "2026-12-01T06:41:17Z"]);
  assert.deepEqual([s.vsl.state, s.vsl.at], ["done", "2026-12-01T06:45:37Z"]);
});
