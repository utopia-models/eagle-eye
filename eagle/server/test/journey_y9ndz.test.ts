// fleet-y9ndz: the lead journey (stage with more rungs than Contacted, one lane per channel, Utopia vs SalesBlaster email told apart).
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildTimeline } from "../src/timeline.ts";
import { journeyOf, withJourney, UTOPIA, SALESBLASTER } from "../src/journey.ts";

const startup = () => {
  const tl = buildTimeline({ kind: "founder", postedAt: "2026-12-09T04:28:00Z", job: { slug: "fd-x", state: "ready", t: { ready: "2026-12-09T04:33:05Z", build_started: "2026-12-09T04:31:00Z" } },
    application: { state: "submitted", submitted_at: "2026-12-09T04:29:40Z", ats: "greenhouse" },
    mail: { items: [{ kind: "e1", intentAt: "2026-12-09T05:00:00Z", sendAt: "2026-12-09T05:00:06Z" }], domain: "beacon.bio" },
    touches: [{ step: "e2", channel: "email", status: "queued", sent_at: null, due_at: "2099-12-12T17:00:00Z" },
      { step: "li_connect", channel: "linkedin", status: "sent", sent_at: "2026-12-10T15:17:00Z", due_at: null }], now: Date.parse("2026-12-11T00:00:00Z") });
  return { kind: "founder", tl };
};

test("a startup lead: Applied + Utopia email + LinkedIn lanes, stage Contacted, events tagged with channel and campaign", () => {
  const j = journeyOf(startup());
  assert.equal(j.stage.label, "Contacted");
  assert.deepEqual(j.lanes.map(l => l.channel), ["application", "utopia_email", "linkedin"]);
  const mail = j.lanes.find(l => l.channel === "utopia_email")!;
  assert.equal(mail.label, UTOPIA);
  assert.match(mail.progress, /^Utopia email step 1 of 3 sent · next 2099-12-12/);
  assert.equal(mail.state, "active");
  const keys = j.events.map(e => e.key);
  assert.deepEqual(keys, ["posted", "applied", "built", "e1", "li_connect"]);
  assert.equal(j.events.find(e => e.key === "built")!.label, "FOR page built");
  assert.equal(j.events.find(e => e.key === "e1")!.campaign, UTOPIA);
  assert.ok(!j.events.some(e => e.state === "queued"));   // a queued touch is the lane's next step, never an event
});

test("company campaign sends merge with the timeline's Utopia email step 1 (no double), add team members' sends, and a reply makes the stage Replied", () => {
  const r: any = startup();
  r.salesblaster = { sends: [{ name: "Ana", step: "email_1", at: "2026-12-09T05:01:00Z", domain: "example.io", salesblaster: true },
    { name: "Bo", step: "email_1", at: "2026-12-10T05:00:00Z", domain: "youkcode.com", salesblaster: true }],
    replies: [{ sender: "Ana", subject: "Re: role", text: "yes", at: "2026-12-11T09:00:00Z" }], campaigns: [] };
  const j = journeyOf(r);
  assert.equal(j.events.filter(e => e.channel === "utopia_email").length, 2);
  assert.equal(j.events.find(e => e.key === "e1")!.who, "Ana");
  assert.match(j.events.find(e => e.who === "Bo")!.note!, /SalesBlaster-warmed mailbox/);
  assert.equal(j.stage.label, "Replied");
  assert.match(j.lanes.find(l => l.channel === "utopia_email")!.progress, /paused on reply/);
});

test("a SalesBlaster platform campaign is its own lane, never the Utopia lane", () => {
  const j = journeyOf({ kind: "cold_apps", tl: { steps: [], status: { key: "found" } }, salesblaster: { sends: [], replies: [],
    campaigns: [{ kind: "campaign", name: "q4-ai", label: "Q4 AI", status: "running", sent: 40, last_sent_at: "2026-12-12T10:00:00Z" }] } });
  assert.deepEqual(j.lanes.map(l => [l.channel, l.label]), [["salesblaster_email", SALESBLASTER]]);
  assert.equal(j.events[0].campaign, SALESBLASTER);
  assert.equal(j.stage.label, "Contacted");
});

test("Upwork: proposal lane, stage from the tracker rung; a stopped lead says Stopped; withJourney never throws", () => {
  const tl = buildTimeline({ kind: "upwork", postedAt: "2026-12-08T04:10:48Z", upSend: { sent: { at: "2026-12-08T05:00:33Z", arm: "demo", connects: 18 } },
    tracker: { latest: { kind: "viewed", at: "2026-12-08T09:00:00Z" } } });
  const j = journeyOf({ kind: "upwork", tl });
  assert.equal(j.lanes[0].channel, "upwork");
  assert.equal(j.stage.label, "Opened");
  assert.equal(journeyOf({ kind: "upwork", tl: { ...tl, status: { key: "stopped" } } }).stage.label, "Stopped");
  const rows: any[] = [{ kind: "upwork", tl }, { kind: "x", tl: { steps: [null] } }];
  withJourney(rows);
  assert.ok(rows[0].journey);
});

test("Upwork: a proposal not sent yet never reads Proposal sent", () => {
  const tl = buildTimeline({ kind: "upwork", postedAt: "2026-12-14T08:58:53Z", job: null });
  const j = journeyOf({ kind: "upwork", tl });
  assert.equal(j.lanes[0].progress, "Not sent yet");
  assert.equal(j.lanes[0].state, "queued");
  assert.equal(j.stage.label, "Lead");
});
