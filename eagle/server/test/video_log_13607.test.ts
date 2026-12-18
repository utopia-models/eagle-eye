// UTO-13607: the account video log's pure parts (no database): the link -> slug parse, Loom-style stats from raw beacons, and the
// LOW/HIGH tier of a new beacon (first view LOW; a second viewer or a full watch HIGH).
import { test } from "node:test";
import assert from "node:assert/strict";
import { slugOfUrl, statsOf, viewTier, VideoSendIn } from "../src/video_log.ts";

test("a public viewer link gives its slug; other links are untracked", () => {
  assert.equal(slugOfUrl("https://utopiamodels.ai/v/resul-progress-7k3q/"), "resul-progress-7k3q");
  assert.equal(slugOfUrl("https://www.utopiamodels.ai/v/resul-progress-7k3q?c=email"), "resul-progress-7k3q");
  assert.equal(slugOfUrl("/v/river-test01/"), "river-test01");
  assert.equal(slugOfUrl("https://www.loom.com/share/abc"), null);
  assert.equal(slugOfUrl(null), null);
});

test("stats: views = sessions, plays = sessions that played, watch % = furthest milestone, last viewed = newest beacon", () => {
  const s = statsOf([
    { sid: "a", e: "view", pct: null, watched_s: null, channel: "email", at: "2026-12-07T15:00:00Z" },
    { sid: "a", e: "play", pct: 0, watched_s: 1, channel: "email", at: "2026-12-07T15:00:05Z" },
    { sid: "a", e: "progress", pct: 75, watched_s: 31.5, channel: "email", at: "2026-12-07T15:00:40Z" },
    { sid: "b", e: "view", pct: null, watched_s: null, channel: null, at: "2026-12-09T09:00:00Z" },
  ]);
  assert.equal(s.views, 2);
  assert.equal(s.plays, 1);
  assert.equal(s.watchPct, 75);
  assert.equal(s.watchedS, 31.5);
  assert.equal(s.firstViewed, "2026-12-07T15:00:00Z");
  assert.equal(s.lastViewed, "2026-12-09T09:00:00Z");
  assert.equal(s.watched, true);
  assert.deepEqual(s.viewers.map(v => [v.sid, v.played, v.watchPct, v.channel]), [["b", false, null, null], ["a", true, 75, "email"]]);
  assert.deepEqual(statsOf([]), { views: 0, plays: 0, watchPct: null, watchedS: null, firstViewed: null, lastViewed: null, watched: false, viewers: [] });
});

test("tier: first viewer LOW, a second viewer HIGH, a session's first full watch HIGH, repeats nothing", () => {
  assert.deepEqual(viewTier([], { sid: "a", pct: null }), { tier: "LOW", reason: "first view" });
  assert.equal(viewTier([{ sid: "a", pct: null }], { sid: "a", pct: 0 }), null);
  assert.deepEqual(viewTier([{ sid: "a", pct: null }, { sid: "a", pct: 75 }], { sid: "a", pct: 100 }), { tier: "HIGH", reason: "full watch" });
  assert.equal(viewTier([{ sid: "a", pct: 100 }], { sid: "a", pct: 100 }), null);
  assert.deepEqual(viewTier([{ sid: "a", pct: null }], { sid: "b", pct: null }), { tier: "HIGH", reason: "second view" });
});

test("a send needs an account, a title, a known channel and an ISO sent time", () => {
  assert.ok(VideoSendIn.safeParse({ accountRef: "resul", title: "Your oxygen bottle bid, where it stands", url: "https://utopiamodels.ai/v/resul-progress-7k3q/", channel: "email", sentAt: "2026-12-07T16:00:00Z", source: "manual" }).success);
  assert.equal(VideoSendIn.safeParse({ accountRef: "resul", title: "x", channel: "fax", sentAt: "2026-12-07T16:00:00Z", source: "manual" }).success, false);
  assert.equal(VideoSendIn.safeParse({ accountRef: "resul", title: "x", channel: "email", sentAt: "yesterday", source: "manual" }).success, false);
});
