// the owner 12-09 ("show one on each hunt row for both mobile and web"; "it's just extra steps on top of each hunt"): every row's strip ends with one Video extra step; it never changes the core steps or the status.
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildTimeline, type TlFacts } from "../src/timeline.ts";

const t = { posted: "2026-12-08T04:10:48Z", detected: "2026-12-08T04:11:21Z", build_started: "2026-12-08T04:11:21Z", ready: "2026-12-08T04:20:00Z" };
const up = (o: Partial<TlFacts> = {}): TlFacts => ({ kind: "upwork", postedAt: t.posted, foundAt: t.detected, job: { slug: "up-x-8300", state: "ready", t }, ...o });
const last = (r: ReturnType<typeof buildTimeline>) => r.video_step;

test("no video: the strip ends with a hollow Video step with no time", () => {
  const v = last(buildTimeline(up()));
  assert.deepEqual([v.key, v.label, v.state, v.at, v.extra], ["video", "Video", "pending", null, true]);
});

test("a render shows Video ready with its time; a send shows Video sent; the status is unchanged", () => {
  const bare = buildTimeline(up());
  const r = buildTimeline(up({ video: { events: [{ event: "video.rendered", at: "2026-12-08T04:40:00Z" }] } }));
  assert.equal(last(r).label, "Video ready"); assert.equal(last(r).at, "2026-12-08T04:40:00Z");
  const s = buildTimeline(up({ video: { events: [{ event: "video.rendered", at: "2026-12-08T04:40:00Z" }, { event: "video.sent", at: "2026-12-08T05:00:00Z" }] } }));
  assert.equal(last(s).label, "Video sent");
  assert.equal(r.status.key, bare.status.key);
  assert.deepEqual(r.steps, bare.steps);
});

test("every hunt kind gets the extra step, and only one", () => {
  for (const kind of ["upwork", "founder", "cold_apps", "investor", "sprint"]) {
    const r = buildTimeline({ kind, postedAt: t.posted });
    assert.equal(r.video_step.key, "video", kind); assert.ok(!r.strip.some(x => x.key === "video"), kind);
  }
});
