// docs/features/hunt-types.md section 6 (PR 3): status comes from core events only; video events are supplemental lines, never steps, never a status.
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildTimeline, statusOf, LADDERS, type TlFacts } from "../src/timeline.ts";

const t = { posted: "2026-12-08T04:10:48Z", detected: "2026-12-08T04:11:21Z", build_started: "2026-12-08T04:11:21Z", ready: "2026-12-08T04:20:00Z" };
const up = (o: Partial<TlFacts> = {}): TlFacts => ({ kind: "upwork", postedAt: t.posted, foundAt: t.detected, job: { slug: "up-x-8300", state: "ready", t }, ...o });
const video = (...e: [string, string, number?][]) => ({ events: e.map(([event, at, version]) => ({ event, at, version: version ?? 0 })) });

test("a hunt with a render and no send is Built, never Recorded; the render is a supplemental line", () => {
  const r = buildTimeline(up({ video: video(["video.recorded", "2026-12-08T04:30:00Z"], ["video.rendered", "2026-12-08T04:40:00Z"]) }));
  assert.equal(r.status.key, "built");
  assert.equal(r.status.label, "Built");
  assert.ok(!r.steps.some(s => /video|record/i.test(s.key + s.label)));
  assert.equal(r.supp.length, 1);
  assert.equal(r.supp[0].after, "built");
  assert.deepEqual(r.supp[0].events.map(e => e.what), ["recorded", "rendered"]);
  assert.equal(r.supp[0].version, 0);
});

test("a text-only send with no video has status Sent", () => {
  const r = buildTimeline(up({ upSend: { sent: { at: "2026-12-08T05:00:33Z", arm: "text", connects: 18, video: null } } }));
  assert.equal(r.status.label, "Sent");
  assert.equal(r.supp.length, 0);
});

test("a video event never changes the status: same core facts, with and without every video event, give the same status and steps", () => {
  const core: TlFacts[] = [
    up(),
    up({ upSend: { sent: { at: "2026-12-08T05:00:33Z", arm: "text" } } }),
    up({ upSend: { sent: { at: "2026-12-08T05:00:33Z", arm: "text" } }, tracker: { latest: { kind: "replied", at: "2026-12-08T06:00:00Z" } } }),
    { kind: "founder", postedAt: t.posted, job: { slug: "fd-x", state: "ready", t }, mail: { items: [{ kind: "e1", intentAt: "2026-12-08T07:00:00Z", sendAt: "2026-12-08T07:00:05Z" }] } },
    { kind: "cold_apps", postedAt: t.posted, application: { state: "submitted", submitted_at: "2026-12-08T05:00:00Z" } },
  ];
  const evs = video(["video.recorded", "2026-12-08T04:30:00Z"], ["video.rendered", "2026-12-08T04:40:00Z"], ["video.sent", "2026-12-08T09:00:00Z"], ["video.opened", "2026-12-08T09:30:00Z"]);
  for (const f of core) {
    const a = buildTimeline(f), b = buildTimeline({ ...f, video: evs });
    assert.deepEqual(b.status, a.status, f.kind);
    assert.deepEqual(b.steps, a.steps, f.kind);
    assert.deepEqual(b.strip, a.strip, f.kind);
    assert.deepEqual(b.events, a.events, f.kind);
  }
});

test("a video opened (tracker vsl_viewed) is no longer the core step Video opened: it is a supplemental line", () => {
  const r = buildTimeline(up({ upSend: { sent: { at: "2026-12-08T05:00:33Z", arm: "vsl", video: "v.mp4" } }, tracker: { latest: { kind: "vsl_viewed", at: "2026-12-08T08:00:00Z" } } }));
  assert.ok(!r.steps.some(s => /video opened/i.test(s.label)));
  assert.ok(!r.steps.some(s => s.key === "viewed"));
  assert.equal(r.status.label, "Sent");
  assert.deepEqual(r.supp.flatMap(l => l.events.map(e => e.what)), ["opened"]);
});

test("supplemental events group under the nearest earlier core step, one line per video version", () => {
  const r = buildTimeline(up({ upSend: { sent: { at: "2026-12-08T05:00:33Z", arm: "text" } },
    video: video(["video.rendered", "2026-12-08T04:40:00Z", 0], ["video.sent", "2026-12-08T09:00:00Z", 0], ["video.rendered", "2026-12-09T09:00:00Z", 1]) }));
  assert.deepEqual(r.supp.map(l => [l.after, l.version, l.events.map(e => e.what).join(",")]), [["built", 0, "rendered"], ["sent", 0, "sent"], ["sent", 1, "rendered"]]);
});

test("status ladder: the furthest core rung wins; stop_reason wins over everything; a type's own ladder is honoured", () => {
  assert.equal(statusOf("upwork", [{ key: "posted", state: "done" }, { key: "built", state: "done" }, { key: "sent", state: "done" }, { key: "replied", state: "done" }]).label, "Replied");
  assert.equal(statusOf("upwork", [{ key: "posted", state: "done" }, { key: "sent", state: "pending" }]).label, "Lead");
  assert.equal(statusOf("founder", [{ key: "applied", state: "done" }, { key: "e1", state: "done" }]).label, "Sent");
  assert.equal(statusOf("upwork", [{ key: "sent", state: "done" }], "declined").label, "Stopped");
  assert.equal(statusOf("sprint", [{ key: "e1", state: "done" }]).label, "Sent");   // sprint folds into founder
  assert.deepEqual(Object.keys(LADDERS).sort(), ["cold_apps", "founder", "investor", "account", "upwork"]);
});
