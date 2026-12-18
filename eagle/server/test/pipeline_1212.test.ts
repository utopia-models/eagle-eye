// the owner 12-12: the lead page shows the full pipeline; one function feeds web and Android.
import { test } from "node:test";
import assert from "node:assert/strict";
import { OWNER } from "../src/owner.ts";
import { pipelineOf, type PipeData } from "../src/pipeline.ts";

const empty: PipeData = { touches: [], replies: [], doc: null, versions: [], views: { n: 0, last_at: null, max_pct: null, watched_s: null } };

test("a lead with a video: every stage populated, build internals absent", () => {
  const row = { id: "h1", kind: "founder", source: "Jobicy", posted_at: "2026-12-04T03:29:31Z", found_at: "2026-12-04T07:09:46Z", demo_url: "https://example.com/for/1/", summary: { fit: { score: 90, why: "remote" } },
    application: { submitted: true, confirm_state: "pending", submitted_at: "2026-12-05T10:00:00Z" }, oneshot: { voice: OWNER } };
  const p = pipelineOf(row, { ...empty, doc: { for_page: { url: "https://example.com/for/x", live: true } , full_take: "take-1" },
    versions: [{ n: 1, at: "2026-12-04T07:17:32Z", variant: "A", final: false }, { n: 3, at: "2026-12-05T17:18:44Z", variant: "A", final: true }],
    touches: [{ step: "e1", channel: "email", status: "sent", sent_at: "2026-12-06T07:35:24Z", due_at: null, opened_at: "2026-12-06T09:00:00Z", watched_s: null, to: "a@example.com", label: null }],
    replies: [{ at: "2026-12-07T00:00:00Z", cls: "interview", sender: "a@example.com", text: "Let's talk" }] });
  assert.deepEqual(p.map(s => s.key), ["found", "fit", "applied", "demo", "video", "outreach", "reply", "call"]);
  assert.ok(p.every(s => s.state === "done"), JSON.stringify(p.map(s => [s.key, s.state])));
  assert.equal(p[4].href, "/api/v2/leads/h1/versions/3/video"); assert.match(p[4].detail!, /Final take 3, \w+'s voice/);
  assert.match(p[5].items[0].detail!, /to a@example.com, opened 2026-12-06/);
});

test("a lead with no video and nothing sent", () => {
  const p = pipelineOf({ id: "h2", kind: "founder", summary: { fit: { score: null } } }, empty);
  assert.equal(p.find(s => s.key === "video")!.state, "none"); assert.equal(p.find(s => s.key === "outreach")!.state, "pending");
});
