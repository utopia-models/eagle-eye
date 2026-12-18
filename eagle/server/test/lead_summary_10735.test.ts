// UTO-10735: the hunt detail summary (company, role, stage, stop reason, next action, what was sent) is one function the web page and the app both draw.
import { test } from "node:test";
import assert from "node:assert/strict";
import { summaryOf } from "../src/lead_summary.ts";

test("a submitted cold application: company, stage sent, resume, answers, next action", () => {
  const s = summaryOf({ kind: "founder", title: "AI/ML Software Engineer (FWA - Anomaly)", client: "Anomaly", url: "https://jobs.lever.co/anomaly/1", state: { key: "sent" },
    outcome: { key: "submitted", label: "Submitted", resume: { variant: "r-040afd9c9e5e", pdf: "/api/resume/pdf/040afd9c9e5e" } }, founder: { fit: 82, fit_reason: "US remote, ML" } },
    { state: "submitted", submitted: true, confirm_state: "pending", answers: [["Authorized to work in the US?", "Yes"]] });
  assert.equal(s.company, "Anomaly"); assert.equal(s.stage.key, "applied"); assert.equal(s.stage.label, "Applied"); assert.equal(s.stopped, null);
  assert.equal(s.next.text, "Wait for a reply"); assert.equal(s.fit.score, 82); assert.equal(s.fit.why, "US remote, ML");
  assert.deepEqual(s.sent.map(x => x.key), ["post", "resume", "answers", "application"]);
  assert.equal(s.answers.length, 1);
});

test("an Upwork one-shot: proposal text, proposal link, demo link", () => {
  const s = summaryOf({ kind: "upwork", title: "Build a CRM", client: "Acme", url: "https://www.upwork.com/jobs/~0123", state: { key: "sent" }, letter: { text: "Hi", proposal_id: "99" }, demo_url: "https://example.com/for/x/" });
  assert.deepEqual(s.sent.map(x => x.key), ["post", "proposal", "proposal-link", "demo"]);
  assert.equal(s.sent[2].href, "https://www.upwork.com/nx/proposals/99");
});

test("a stopped hunt names its reason and has nothing to do", () => {
  const s = summaryOf({ kind: "founder", title: "Role", state: { key: "stopped" }, oneshot: { stop_reason: "Not software engineering", stopped_at: "2026-12-08T10:00:00Z" } });
  assert.equal(s.stopped?.reason, "Not software engineering"); assert.match(s.next.text, /^Stopped/); assert.equal(s.stage.key, "found");
});

test("a reply moves the stage and the next action", () => {
  const s = summaryOf({ kind: "upwork", title: "T", reply_count: 1, url: "https://x.com/j", state: { key: "sent" } });
  assert.equal(s.stage.key, "replied"); assert.equal(s.next.text, "Answer their reply");
});

test("fleet#16384: an application with no outreach touch is Applied; a sent email on top makes it Sent", () => {
  const app = { state: "submitted", submitted: true };
  const a = summaryOf({ kind: "founder", title: "Role", client: "Midnight", state: { key: "sent" }, outcome: { key: "submitted", label: "Submitted" }, tl: { status: { key: "applied", label: "Applied" } }, timeline: [{ key: "applied", state: "done" }] }, app);
  assert.equal(a.stage.key, "applied"); assert.equal(a.stage.label, "Applied"); assert.equal(a.next.text, "Wait for a reply");
  const s = summaryOf({ kind: "founder", title: "Role", state: { key: "sent" }, outcome: { key: "submitted", label: "Submitted" }, tl: { status: { key: "sent", label: "Sent" } }, timeline: [{ key: "applied", state: "done" }, { key: "sent", state: "done" }] }, app);
  assert.equal(s.stage.key, "sent");
});
