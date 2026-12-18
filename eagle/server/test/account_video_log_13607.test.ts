// UTO-13607: every video sent to an account is logged (account, video, channel, sent time, link) and its public page's beacons give
// per-viewer stats on the account page; a client page with no viewers row (resul-progress-7k3q) is tracked through its logged send.
import { resetDb, pool, token, api, app, asOwner } from "./helpers.ts";
import { test, before, after } from "node:test";
import assert from "node:assert/strict";

let tok: string;
const slug = "acct-progress-ab12";
const url = `https://utopiamodels.ai/v/${slug}/`;
before(async () => { await resetDb(); tok = await token(); });
after(() => pool.end());
const beacon = (body: unknown, s = slug) => app.request(`/v/${s}/e`, { method: "POST", headers: { "content-type": "text/plain" }, body: JSON.stringify(body) });

test("a send is logged once per (account, link, channel, sent time) and lists on the account, newest first", async () => {
  const send = { accountRef: "twenty-person-1", accountName: "Resul", title: "Your bid, where it stands", url, channel: "email", sentAt: "2026-12-07T16:00:00Z", source: "manual", sourceRef: "gmail:abc" };
  const r = await api(tok, "POST", "/rest/videoSends", [send, { ...send, title: "Build demo", url: null, channel: "upwork", sentAt: "2026-11-25T02:00:00Z", source: "client-kit" }]);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.data.videoSends[0].slug, slug);
  assert.equal((await api(tok, "POST", "/rest/videoSends", send)).status, 200, "a replay upserts");
  const log = (await api(tok, "GET", "/rest/accounts/other-id/videos?also=Resul")).body.data;
  assert.deepEqual(log.rows.map((x: any) => [x.channel, x.tracked]), [["email", true], ["upwork", false]]);
  assert.equal(log.summary.sent, 2);
  assert.equal(log.rows[0].stats.views, 0);
  assert.equal((await api(tok, "POST", "/rest/videoSends", { ...send, channel: "fax" })).status, 422);
});

test("beacons of a logged client page are stored per viewer; first view LOW, full watch and a second viewer HIGH", async () => {
  assert.equal((await beacon({ e: "view", sid: "s1", c: "email" })).status, 202);
  for (const pct of [0, 50, 100]) assert.equal((await beacon({ e: pct ? "progress" : "play", pct, sid: "s1", c: "email", t: pct / 2 })).status, 202);
  assert.equal((await (await beacon({ e: "progress", pct: 50, sid: "s1", c: "email" })).json()).recorded, false, "once per session + milestone");
  assert.equal((await beacon({ e: "view", sid: "s2" })).status, 202);
  assert.equal((await beacon({ e: "view", sid: "x" }, "never-sent-0000")).status, 404, "an unknown slug is still refused");

  const log = (await api(tok, "GET", "/rest/accounts/twenty-person-1/videos")).body.data;
  const s = log.rows[0].stats;
  assert.equal(s.views, 2);
  assert.equal(s.plays, 1);
  assert.equal(s.watchPct, 100);
  assert.equal(s.watchedS, 50);
  assert.ok(s.lastViewed);
  assert.equal(log.summary.watched, 1);

  const ev = await asOwner(async tx => (await tx.query(`select data from events where type = 'video.viewed' order by id`)).rows.map(r => [r.data.tier, r.data.reason, r.data.account]));
  assert.deepEqual(ev, [["LOW", "first view", "twenty-person-1"], ["HIGH", "full watch", "twenty-person-1"], ["HIGH", "second view", "twenty-person-1"]]);
});
