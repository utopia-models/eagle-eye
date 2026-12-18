// UTO-13568 (the owner 12-11: "technically everything is active, the state needs to reflect the new set of timelines"; "these lead rows make no sense").
// A replay per case of the check: a row's state = its latest real event (the send ledgers), the counts follow the ledgers, the detail page never contradicts
// itself, one Fit value, a sent row never jumps lists once scored, and an overdue touch says it is overdue.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const STATE = mkdtempSync(join(tmpdir(), "uto13568-"));
process.env.FLEET_ONESHOT_STATE = STATE;
mkdirSync(join(STATE, "tenant_mail"), { recursive: true });
const NOW = Date.parse("2026-12-11T11:40:00Z");
const ago = (h: number) => new Date(NOW - h * 3600e3).toISOString().replace(/\.\d{3}Z$/, "Z");

// the Upwork send ledger as the sender writes it: five proposals in the last 24 h (three of them the rows the owner saw as Building), one skip, one older send
const UP = ["up-crm-2085", "up-agent-9397", "up-scrape-3593", "up-bot-1111", "up-dash-2222"];
writeFileSync(join(STATE, "upwork-send.jsonl"), [
  ...UP.map((slug, i) => JSON.stringify({ sent: true, slug, at: ago(2 + i * 3), arm: "text", connects: 16, proposal_id: String(900 + i) })),
  JSON.stringify({ skipped: true, slug: "up-skip-4444", at: ago(5), why: "capture_missing:budget" }),
  JSON.stringify({ sent: true, slug: "up-old-5555", at: ago(40) }),
].join("\n") + "\n");
// the founder mail ledger: eight confirmed emails in 24 h across five founders (intent then send), one intent never confirmed
const FD: [string, number][] = [["fd-a-1", 1], ["fd-a-1", 3], ["fd-b-2", 4], ["fd-c-3", 6], ["fd-c-3", 9], ["fd-d-4", 12], ["fd-e-5", 15], ["fd-e-5", 20]];
writeFileSync(join(STATE, "tenant_mail", "sent.jsonl"), [
  ...FD.flatMap(([slug, h], i) => [JSON.stringify({ kind: "intent", slug, touch: i % 2 ? "e2" : "email-1", to: "ceo@" + slug + ".io", ts: ago(h) }), JSON.stringify({ kind: "send", slug, to: "ceo@" + slug + ".io", ts: ago(h - 0.001) })]),
  JSON.stringify({ kind: "intent", slug: "fd-f-6", touch: "email-1", to: "x@example.com", ts: ago(2) }),
].join("\n") + "\n");

const { huntState } = await import("../src/hunt_state.ts");
const { ledgerSentAt, upworkSendBySlug, mailBySlug, withTimeline } = await import("../src/timeline_data.ts");
const { buildTimeline, touchStep } = await import("../src/timeline.ts");
const { summaryOf } = await import("../src/lead_summary.ts");
const { bucketOf } = await import("../src/hunt_bucket.ts");
const { oneFit } = await import("../src/v2.ts");

// a row built AFTER its proposal went out (a rebuild for the video): the old rule had no send fact and the chip read Building
const builtLater = (slug: string) => huntState({ postedAt: ago(30), builtAt: ago(1), started: true, ledgerSentAt: ledgerSentAt(slug) });

test("#2085 #9397 #3593: the send ledger marks them Sent, not Building; the state and the timeline status say the same", () => {
  for (const slug of ["up-crm-2085", "up-agent-9397", "up-scrape-3593"]) {
    const hs = builtLater(slug);
    assert.equal(hs.state.key, "sent", slug);
    assert.equal(hs.state.label, "Sent", slug);
    assert.equal(hs.sent_at, upworkSendBySlug().get(slug)!.sent!.at);
    const tl = buildTimeline({ kind: "upwork", postedAt: ago(30), upSend: upworkSendBySlug().get(slug) ?? null, job: { slug, state: "ready", t: { ready: ago(1) } }, now: NOW });
    assert.equal(tl.status.key, "sent", slug);
  }
  // with no ledger line the row stays where its build is
  assert.equal(huntState({ postedAt: ago(30), builtAt: ago(1), started: true, ledgerSentAt: ledgerSentAt("up-never-0000") }).state.key, "building");
  // a skip line is not a send
  assert.equal(builtLater("up-skip-4444").state.key, "building");
});

test("Upwork sent count = the ledger's sends in 24 h (5, as fleet-sends reads it), not the 1 the old state saw", () => {
  const all = [...UP, "up-skip-4444", "up-old-5555"];
  const sent24 = all.map(builtLater).filter(h => h.state.key === "sent" && Date.parse(h.sent_at!) >= NOW - 24 * 3600e3).length;
  const ledger24 = [...upworkSendBySlug().values()].filter(e => e.sent && Date.parse(e.sent.at) >= NOW - 24 * 3600e3).length;
  assert.equal(ledger24, 5);
  assert.equal(sent24, ledger24);
});

test("founder: every founder with a confirmed email is Sent, and the emails in 24 h match the founder ledger (8, not 2)", () => {
  const slugs = [...new Set(FD.map(([s]) => s)), "fd-f-6"];
  const states = slugs.map(slug => [slug, huntState({ postedAt: ago(30), started: true, ledgerSentAt: ledgerSentAt(slug) })] as const);
  for (const [slug, hs] of states) assert.equal(hs.state.key, slug === "fd-f-6" ? "building" : "sent", slug);   // an intent never confirmed is not a send
  const emails = slugs.flatMap(slug => buildTimeline({ kind: "founder", postedAt: ago(30), mail: mailBySlug().get(slug) ?? null, now: NOW }).steps)
    .filter(s => s.state === "done" && / sent$/.test(s.label) && Date.parse(s.at!) >= NOW - 24 * 3600e3);
  assert.equal(emails.length, 8);
  // the earliest confirmed email sets the row's sent time (Utopia email step 1 at 3 h ago, not the follow-up at 1 h ago)
  assert.equal(ledgerSentAt("fd-a-1"), mailBySlug().get("fd-a-1")!.items.map(i => i.sendAt!).sort()[0]);
});

test("the row's state follows its timeline: a sent row that the light state still called Building is Sent after withTimeline (no DB needed)", async () => {
  const rows: any[] = [
    { id: "00000000-0000-0000-0000-000000002085", kind: "upwork", posted_at: ago(30), oneshot: { slug: "up-crm-2085" }, state: { key: "building", label: "Building", why: null, sent_at: null } },
    { id: "00000000-0000-0000-0000-00000000fd01", kind: "job", posted_at: ago(30), oneshot: { slug: "fd-b-2" }, state: { key: "building", label: "Building", why: null, sent_at: null } },
    { id: "00000000-0000-0000-0000-00000000fd06", kind: "job", posted_at: ago(30), oneshot: { slug: "fd-f-6" }, state: { key: "building", label: "Building", why: null, sent_at: null } },
  ];
  await withTimeline("owner-none", rows);
  assert.equal(rows[0].state.key, "sent"); assert.equal(rows[0].state.label, "Sent"); assert.equal(rows[0].tl.status.key, "sent");
  assert.equal(rows[1].state.key, "sent"); assert.ok(rows[1].state.sent_at);
  assert.equal(rows[2].state.key, "building");   // the unconfirmed intent: still not sent
});

test("#8051: the detail page never says 'being built and sent' next to 'will not be sent'", () => {
  const tl = buildTimeline({ kind: "upwork", postedAt: ago(30), notSendingWhy: "Fit 40, below the 70 floor", now: NOW });
  assert.ok(tl.steps.some(s => s.key === "stopped" && s.label === "Will not be sent"));
  const s = summaryOf({ kind: "upwork", title: "Fix my Shopify", url: "https://www.upwork.com/jobs/~0222", state: { key: "building" }, tl: { steps: tl.steps }, timeline: [] });
  assert.notEqual(s.next.text, "Being built and sent by the fleet");
  assert.equal(s.stopped?.reason, "Fit 40, below the 70 floor");
  assert.equal(s.next.text, "Stopped: nothing more to do");
  // a skip from the send ledger reads the same way
  const sk = buildTimeline({ kind: "upwork", postedAt: ago(30), upSend: upworkSendBySlug().get("up-skip-4444") ?? null, now: NOW });
  assert.match(summaryOf({ kind: "upwork", title: "x", state: { key: "building" }, tl: { steps: sk.steps } }).stopped!.reason, /job page could not be read/);
  // a row that went out is never stopped by the old verdict
  const sent = summaryOf({ kind: "upwork", title: "x", state: { key: "sent" }, tl: { steps: [{ key: "stopped", state: "failed", label: "Will not be sent" }] } });
  assert.equal(sent.stopped, null); assert.equal(sent.next.text, "Wait for a reply");
});

test("the Fit chip and the Fit card show one value", () => {
  // a board chip said fit 64, the founder build scored 82: the row keeps ONE fit fact, the founder's, and the card reads that same fact
  const facts = oneFit([["comp", "$150k"], ["fit", 64], ["fit", 82], ["script", "written"]], 82);
  assert.deepEqual(facts.filter((f: any) => f[0] === "fit"), [["fit", 82]]);
  const chip = facts.find((f: any) => f[0] === "fit")[1];
  const card = summaryOf({ kind: "founder", title: "ML Eng", facts, founder: { fit: 82 }, state: { key: "building" } }).fit.score;
  assert.equal(card, chip);
  // an Upwork row: the chip's fit fact is what the card shows, even when another field disagrees
  assert.equal(summaryOf({ kind: "upwork", title: "x", facts: [["budget", "$500"], ["fit", 77]], fit: 50, state: { key: "building" } }).fit.score, 77);
});

test("a row does not jump lists once scored: a sent row stays under sending whatever its fit", () => {
  const job = { fit: 40 };   // scored after the send, under the 70 floor
  assert.equal(bucketOf({ sent: builtLater("up-agent-9397").state.key === "sent", type: "upwork", fitOk: "false", planned: true, stop: null, job }).bucket, "sending");
  // the same row before the ledger was read: the old rule moved it to Not sending once the score landed
  assert.equal(bucketOf({ sent: false, type: "upwork", fitOk: "false", planned: true, stop: null, job }).bucket, "not_sending");
});

test("overdue steps show as overdue: #f1b2 Utopia email step 1 due 10 Dec, unsent on 11 Dec", () => {
  const s = touchStep({ step: "e1", channel: "email", status: "queued", sent_at: null, due_at: "2026-12-10T14:00:00Z" }, NOW)!;
  assert.equal(s.label, "Utopia email step 1 overdue"); assert.equal(s.overdue, true); assert.equal(s.due_at, "2026-12-10T14:00:00Z"); assert.match(s.why!, /^Due 2026-12-10/);
  const later = touchStep({ step: "e2", channel: "email", status: "queued", sent_at: null, due_at: "2026-12-14T14:00:00Z" }, NOW)!;
  assert.equal(later.label, "Utopia email step 2"); assert.equal(later.overdue, undefined);
  const tl = buildTimeline({ kind: "founder", postedAt: ago(48), touches: [{ step: "e1", channel: "email", status: "queued", sent_at: null, due_at: "2026-12-10T14:00:00Z" }], now: NOW });
  assert.ok(tl.steps.some(x => x.key === "e1" && x.overdue && x.label === "Utopia email step 1 overdue"));
});
