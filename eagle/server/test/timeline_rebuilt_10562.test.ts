// fleet#10562: the rebuilt Upwork / Founder / Cold apps / Investor timelines, on the shapes the live ledgers hold (12-09).
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildTimeline, plainSkip } from "../src/timeline.ts";
import { upworkSendBySlug, mailBySlug } from "../src/timeline_data.ts";
import { mkdtempSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const t = { posted: "2026-12-08T04:10:48Z", detected: "2026-12-08T04:11:21Z", build_started: "2026-12-08T04:11:21Z", app: "2026-12-08T04:13:32Z", diagram: "2026-12-08T04:13:33Z", authored: "2026-12-08T04:14:12Z", alignment: "2026-12-08T04:15:19Z", scripts_gates: "2026-12-08T04:15:19Z", ready: "2026-12-08T04:15:19Z", text_proposal: "2026-12-08T05:00:33Z" };
const keys = (x: ReturnType<typeof buildTimeline>) => x.steps.map(s => s.key);

test("Upwork: posted, built, ONE proposal sent in time order; no recorded step", () => {
  const r = buildTimeline({ kind: "upwork", postedAt: t.posted, foundAt: t.detected, sentAt: t.text_proposal, job: { slug: "up-x-8300", state: "ready", t },
    upSend: { sent: { at: "2026-12-08T05:00:33Z", arm: "text", connects: 18, video: null } }, tracker: { sent_at: t.text_proposal } });
  assert.deepEqual(keys(r), ["posted", "built", "sent"]);   // detected 33 s after posted: not a separate step
  assert.equal(r.steps.filter(s => /Proposal sent/.test(s.label)).length, 1);
  assert.ok(!r.steps.some(s => /record|eagle_live|queued/i.test(s.key + s.label)));
  assert.equal(r.steps[2].note, "text only · 18 connects");
  assert.equal(r.steps[1].sub?.length, 5);
  assert.equal(r.events.filter(e => /sent/i.test(e.what)).length, 1);
});
test("Upwork: a skipped send says why; sent with a video says so; an unbuilt, unsent row waits only on the send", () => {
  const { text_proposal: _tp, ...tNoSend } = t; const sk = buildTimeline({ kind: "upwork", postedAt: t.posted, job: { slug: "x", state: "ready", t: tNoSend }, upSend: { skipped: { at: "2026-12-08T16:19:21Z", why: "capture_missing:proposals,connects_cost" } } });
  assert.equal(sk.steps.at(-1)!.state, "failed");
  assert.match(sk.steps.at(-1)!.why!, /could not be read/);
  assert.equal(plainSkip("capture_missing:proposals,connects_cost").includes("_"), false);
  const v = buildTimeline({ kind: "upwork", postedAt: t.posted, job: { slug: "x", state: "ready", t }, upSend: { sent: { at: "2026-12-08T06:00:00Z", arm: "vsl", connects: 16, video: "v.mp4" } } });
  assert.match(v.steps.at(-1)!.note!, /video attached/);
  const w = buildTimeline({ kind: "upwork", postedAt: t.posted, job: null });
  assert.deepEqual(keys(w), ["posted", "sent"]);
  assert.equal(w.steps[1].state, "pending");
  assert.equal(w.steps[1].why ?? null, null);   // never "waiting on recorded"
});
test("Founder: applied BEFORE built sorts by true time; Utopia email step 1 from the ledger; queued touches carry due_at; cancelled is grey", () => {
  const r = buildTimeline({ kind: "founder", postedAt: "2026-12-09T04:28:00Z", job: { slug: "fd-x", state: "ready", t: { ready: "2026-12-09T04:33:05Z", build_started: "2026-12-09T04:31:00Z" } },
    application: { state: "submitted", submitted_at: "2026-12-09T04:29:40Z", ats: "greenhouse", time_to_apply_s: 100 },
    mail: { items: [{ kind: "e1", intentAt: "2026-12-09T05:00:00Z", sendAt: "2026-12-09T05:00:06Z" }], domain: "beacon.bio" },
    touches: [{ step: "e2", channel: "email", status: "queued", sent_at: null, due_at: "2026-12-12T17:00:00Z" }, { step: "e3", channel: "email", status: "cancelled", sent_at: null, due_at: "2026-12-14T17:00:00Z" },
      { step: "li_connect", channel: "linkedin", status: "sent", sent_at: "2026-12-10T15:17:00Z", due_at: null }] });
  assert.deepEqual(keys(r).slice(0, 4), ["posted", "applied", "built", "e1"]);
  assert.equal(r.steps.find(s => s.key === "e1")!.note, "to beacon.bio");
  assert.equal(r.steps.find(s => s.key === "e2")!.state, "queued");
  assert.equal(r.steps.find(s => s.key === "e2")!.due_at, "2026-12-12T17:00:00Z");
  assert.equal(r.steps.find(s => s.key === "e3")!.state, "cancelled");
  assert.ok(!r.events.some(e => /e2|Utopia email step 2/.test(e.what)));   // a queued touch is not yet an event
  assert.ok(!r.steps.some(s => /record|eagle-live/i.test(s.key + s.label)));
});
test("Founder: an intent with no send inside 60 s is a failed Utopia email step 1; a touches e1 row alone still shows", () => {
  const f = buildTimeline({ kind: "founder", postedAt: "2026-12-09T04:28:00Z", mail: { items: [{ kind: "e1", intentAt: "2026-12-09T05:00:00Z", sendAt: null }] }, now: Date.parse("2026-12-09T06:00:00Z") });
  assert.equal(f.steps.find(s => s.key === "e1")!.state, "failed");
  const g = buildTimeline({ kind: "founder", postedAt: "2026-12-04T03:25:50Z", touches: [{ step: "e1", channel: "email", status: "sent", sent_at: "2026-12-05T03:05:19Z", due_at: null }] });
  assert.equal(g.steps.find(s => s.key === "e1")!.label, "Utopia email step 1 sent");
});
test("Cold apps: Posted, Prepared, Submitted (confirmed); a refusal is terminal with its detail", () => {
  const ok = buildTimeline({ kind: "cold_apps", postedAt: "2026-12-09T03:00:00Z", application: { state: "submitted", submitted_at: "2026-12-09T03:05:00Z", resume_variant: "MASTER", confirmation_url: "https://x/confirmation" } });
  assert.deepEqual(keys(ok), ["posted", "prepared", "submitted"]);
  assert.equal(ok.steps[2].note, "confirmed");
  const no = buildTimeline({ kind: "cold_apps", postedAt: "2026-12-09T03:00:00Z", application: { state: "refused", detail: "Job rules: clearance required" } });
  assert.equal(no.steps.at(-1)!.state, "failed");
  assert.equal(no.steps.at(-1)!.why, "Job rules: clearance required");
});
test("Investor: Lead, Qualified, Held (never a send step that says it waits on a video)", () => {
  const r = buildTimeline({ kind: "investor", foundAt: "2026-12-01T10:00:00Z", stage: "qualified" });
  assert.deepEqual(keys(r), ["found", "qualified", "sent"]);
  assert.equal(r.steps.at(-1)!.why, "Held: investor sends are held");
});
test("ledger readers: upwork-send by slug keeps the sent line; tenant_mail pairs intent and send and keeps only the domain", () => {
  const d = mkdtempSync(join(tmpdir(), "tl-")); mkdirSync(join(d, "tenant_mail"));
  writeFileSync(join(d, "up.jsonl"), [{ skipped: true, at: "a", slug: "s1", why: "capture_missing:x" }, { sent: true, at: "b", slug: "s1", arm: "text", connects: 18 }, { skipped: true, at: "c", slug: "s2", why: "capture_missing:x" }].map(x => JSON.stringify(x)).join("\n"));
  writeFileSync(join(d, "m.jsonl"), [{ kind: "intent", slug: "fd-1", touch: "email-1", first_touch: true, to: "a@example.com", ts: "t1" }, { kind: "send", slug: "fd-1", touch: "email-1", to: "a@example.com", ts: "t2" },
    { kind: "intent", slug: "fd-1", touch: "email-resume", first_touch: false, to: "a@example.com", ts: "t3" }, { kind: "send", slug: "fd-1", touch: "email-resume", ts: "t4" }].map(x => JSON.stringify(x)).join("\n"));
  const u = upworkSendBySlug(join(d, "up.jsonl")), m = mailBySlug(join(d, "m.jsonl"));
  assert.equal(u.get("s1")!.sent!.connects, 18);
  assert.equal(u.get("s2")!.skipped!.why, "capture_missing:x");
  assert.deepEqual(m.get("fd-1")!.items.map(i => [i.kind, i.sendAt]), [["e1", "t2"], ["resume", "t4"]]);
  assert.equal(m.get("fd-1")!.domain, "beacon.bio");
  assert.ok(!JSON.stringify([...m.values()]).includes("a@"));
});
