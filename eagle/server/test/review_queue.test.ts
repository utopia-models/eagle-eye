// fleet#2097: the review queue's status words, order and the pipeline record (toQueueRow + sortQueue). The page is the hunt list's own rows (no reconciler).
import { test } from "node:test";
import assert from "node:assert/strict";
import { toQueueRow, sortQueue, statusOf, pipelineKey, type QueueRow } from "../src/review.ts";

const T0 = Date.parse("2026-12-01T15:00:00Z"), min = (n: number) => new Date(T0 + n * 60000).toISOString();
// a synthetic hunt row in the shape v2.ts produces
const hunt = (i: number, key: string, o: any = {}) => ({ id: "h" + String(i).padStart(2, "0"), kind: i % 3 ? "upwork" : "founder", title: "Job " + i, client: "C" + i, posted_at: min(i), found_at: min(i),
  state: { key, sent_at: key === "sent" ? min(i + 40) : null, video: { at: key === "recorded" || key === "sent" ? min(i + 20) : null } },
  video: key === "recorded" || key === "sent" ? { url: "/api/vsl/file/up-" + i, at: min(i + 20) } : null, timeline: [], facts: [], ...o });
const FLOW = ["posted", "building", "recorded", "sent"];

function rng(seed: number) { return () => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296; }

test("status words and order: Ready (oldest ready first) > Building > Found > Sent > Stopped", () => {
  const rows = [
    toQueueRow(hunt(1, "posted"), {}, T0 + 6e5), toQueueRow(hunt(2, "building"), {}, T0 + 6e5),
    toQueueRow(hunt(3, "recorded"), {}, T0 + 6e5), toQueueRow(hunt(4, "recorded"), {}, T0 + 6e5), toQueueRow(hunt(5, "sent"), {}, T0 + 6e5),
    toQueueRow(hunt(6, "recorded"), { review: { stopped: { reason: "meh", at: min(99) } } }, T0 + 6e5)];
  assert.deepEqual(rows.map(r => r.status), ["found", "building", "ready", "ready", "sent", "stopped"]);
  assert.deepEqual(sortQueue(rows).map(r => r.id), ["h03", "h04", "h02", "h01", "h05", "h06"]);   // h03 became ready before h04
  // Iterate: the row is Building until v2 lands, then Ready again with v1's note kept
  const it = toQueueRow(hunt(3, "recorded"), { review: { notes: [{ v: 1, text: "slower", at: min(50) }], iterate: { from_v: 1, at: min(50) } } }, T0 + 6e5);
  assert.equal(it.status, "building"); assert.equal(it.rebuilding, true);
  const v2 = toQueueRow(hunt(3, "recorded", { video: { url: "/api/vsl/file/up-3-v2", at: min(60) } }), { review: { notes: [{ v: 1, text: "slower", at: min(50) }], iterate: { from_v: 1, at: min(50) } }, versions: [{ v: 1, url: "/a", at: min(23) }, { v: 2, url: "/b", at: min(60) }], ready_at_video: min(60) }, T0 + 9e6);
  assert.equal(v2.status, "ready"); assert.deepEqual(v2.versions.map(v => [v.v, v.note]), [[1, "slower"], [2, null]]);
  assert.equal(statusOf({ state_key: "recorded", has_video: true, details_status: "stopped" }), "stopped");
});

test("the pipeline's job record wins: status, versions with the owner's notes, stop reason, post-to-video", () => {
  const pv = { key: "up-job-1-0001", status: "ready", ready_at: min(80), minutes_since_post: 70, stop_reason: null, sent_at: null, iterating: false,
    versions: [{ n: 1, at: min(30), mp4: "/p/v1.mp4", note: "too fast" }, { n: 2, at: min(80), mp4: "/p/v2.mp4", note: null }] };
  const r = toQueueRow(hunt(1, "building"), {}, T0 + 9e6, pv);
  assert.deepEqual([r.status, r.version, r.job_ref, r.versions.map(v => [v.v, v.note, v.url])], ["ready", 2, "up-job-1-0001", [[1, "too fast", "/api/vsl/version/up-job-1-0001/1"], [2, null, "/api/vsl/version/up-job-1-0001/2"]]]);
  assert.deepEqual(r.facts.find(f => f[0] === "post to video"), ["post to video", "79 min (over 30)"]);
  const st = toQueueRow(hunt(1, "recorded"), {}, T0 + 9e6, { ...pv, status: "stopped", stop_reason: "five tries" });
  assert.deepEqual([st.status, st.stopped!.reason], ["stopped", "five tries"]);
  assert.equal(toQueueRow(hunt(1, "recorded"), {}, T0 + 9e6, { ...pv, status: "building", iterating: true }).rebuilding, true);
  assert.equal(pipelineKey({ job_id: "~0221000000000000006344", video: null }, ["up-a-6344", "up-b-1111"]), "up-a-6344");
  assert.equal(pipelineKey({ job_id: "~0221000000000000006344" }, ["up-a-6344", "up-b-6344"]), null, "never a guess between two");
});
