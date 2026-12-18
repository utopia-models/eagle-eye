// fleet-u79fj: one aggregate card per campaign type (Utopia email, SalesBlaster email, LinkedIn) per lead, expanding to people and touches; the 7-day overview.
import { test } from "node:test";
import assert from "node:assert/strict";
import { campaignsOf, linkedinOf, overviewFromTrack, touchState, utopiaOf } from "../src/campaign_data.ts";

const people = [
  { name: "Ada Lane", email: "ada@acme.io", primary: true, timeline: [{ kind: "email_1", at: "2026-12-10T09:00:00Z", state: "sent" }, { kind: "linkedin_connect", at: null, state: "waiting_cap" }] },
  { name: "Bo Kim", email: "bo@acme.io", primary: false, timeline: [{ kind: "email_1", at: "2026-12-10T09:05:00Z", state: "sent" }] },
];
const ledger = { people: { "ada@acme.io": [{ touch: "e1", at: "2026-12-10T09:00:20Z", campaign: "startup sequence" }, { touch: "e2", at: "2026-12-13T09:00:00Z", campaign: "startup sequence" }],
  "bo@acme.io": [{ touch: "e1", at: "2026-12-10T09:05:10Z" }], "cy@acme.io": [{ touch: "e1", at: "2026-12-11T09:00:00Z" }] }, bounced: ["cy@acme.io"] };
const touches = [
  { channel: "email", step: "e3", status: "queued", sent_at: null, due_at: "2026-12-17T09:00:00Z", person: "Ada Lane", to: "ada@acme.io" },
  { channel: "email", step: "e2", status: "cancelled", sent_at: null, due_at: "2026-12-13T09:00:00Z", person: "Bo Kim", to: "bo@acme.io" },
  { channel: "linkedin", step: "li_connect", status: "sent", sent_at: "2026-12-11T10:00:00Z", due_at: null, person: "Bo Kim" },
  { channel: "linkedin", step: "li_dm", status: "cancelled", sent_at: null, due_at: null, created_at: "2026-12-12T10:00:00Z", person: "Bo Kim", why: "weekly cap" },
  { channel: "linkedin", step: "li_engage", status: "drafted", sent_at: null, due_at: null, created_at: "2026-12-12T11:00:00Z", person: "Ada Lane" },
  { channel: "linkedin", step: "li_dm", status: "queued", sent_at: null, due_at: "2026-12-18T10:00:00Z", person: "Ada Lane" },
];
const replies = [{ channel: "email", sender: "Bo Kim <bo@acme.io>", reply_class: "project-need", outcome: null, received_at: "2026-12-12T08:00:00Z" },
  { channel: "email", sender: "x@acme.io", reply_class: null, outcome: "bounce", received_at: "2026-12-12T08:00:00Z" }];

test("Utopia email: one aggregate across ledgers, each send once, bounced / replied / positive by person, next touch from the queue", () => {
  const u = utopiaOf({ people, ledger, touches, replies })!;
  assert.equal(u.people, 3);                        // Ada, Bo, Cy reached
  assert.equal(u.touches, 4);                       // Ada e1 (two ledgers, one send) + e2, Bo e1, Cy e1
  assert.equal(u.bounced, 1); assert.equal(u.replied, 1); assert.equal(u.positive, 1);
  assert.equal(u.opened, null); assert.match(u.opened_why!, /Not tracked/);
  assert.equal(u.last_at, "2026-12-13T09:00:00Z"); assert.equal(u.next_at, "2026-12-17T09:00:00Z");
  assert.equal(u.persons[0].name, "Bo Kim");        // the replier first
  const ada = u.persons.find(p => p.name === "Ada Lane")!;
  assert.deepEqual(ada.touches.map(t => [t.label, t.state]), [["Utopia email step 1", "sent"], ["Utopia email step 2", "sent"], ["Utopia email step 3", "queued"]]);
});

test("LinkedIn: only `sent` counts; a refused touch and a desk order are never a send (fleet-y9ndz.1)", () => {
  assert.equal(touchState("linkedin", "cancelled"), "refused"); assert.equal(touchState("linkedin", "drafted"), "at_desk"); assert.equal(touchState("email", "cancelled"), null);
  const li = linkedinOf({ people, touches, replies: [] })!;
  assert.equal(li.touches, 1); assert.equal(li.people, 1);
  assert.equal(li.refused, 1); assert.equal(li.pending, 1);
  assert.equal(li.next_at, "2026-12-18T10:00:00Z");
  const ada = li.persons.find(p => p.name === "Ada Lane")!;
  assert.ok(ada.touches.some(t => t.step === "li_connect" && t.state === "queued" && /daily LinkedIn cap/.test(t.note ?? "")));
});

test("SalesBlaster: the campaign's own counts; a lead in no campaign gets no SalesBlaster card", () => {
  assert.deepEqual(campaignsOf({ people, ledger, touches, replies }).map(c => c.type), ["utopia_email", "linkedin"]);
  const sb = campaignsOf({ salesblaster: { campaigns: [{ kind: "campaign", name: "q4", label: "Q4 founders", sent: 12, opens: 5, replies: 1, contacts: 6, last_sent_at: "2026-12-12T00:00:00Z" }], replies: [] } })[0];
  assert.deepEqual([sb.type, sb.people, sb.touches, sb.opened, sb.replied], ["salesblaster_email", 6, 12, 5, 1]);
});

test("overview: Utopia and SalesBlaster from the scoreboard, unreadable says so", () => {
  const t = { as_of: "2026-12-14T11:00:00Z", days: 7, errors: [], utopia: { totals: { sent: 305, bounced: 4, replied: 3, positive: 0, recipients: 284 }, leads: { "a.io": {}, "b.io": {} },
    daily: [{ day: "2026-12-13", sent: 104 }] }, salesblaster: { totals: { sent: 0, bounced: 0, opened: 0, replied: 1, positive: 0, campaigns_live: 0 } } };
  const [u, sb] = overviewFromTrack(t);
  assert.deepEqual([u.touches, u.people, u.companies, u.daily?.length], [305, 284, 2, 1]);
  assert.match(sb.daily_why!, /0 campaigns live/);
  assert.match(overviewFromTrack(null)[0].error!, /unreadable/);
});

test("overview: SalesBlaster read from the campaign mailboxes (Graph) shows the reported campaigns, null sends with why, never 0 campaigns", () => {
  const t = { as_of: "2026-12-14T20:00:00Z", days: 7, errors: [], utopia: { totals: { sent: 1, bounced: 0, replied: 0, positive: 0, recipients: 1 } },
    salesblaster: { totals: { sent: null, sent_why: "ManyReach sends over SMTP", bounced: 21, opened: null, replied: 3, positive: 0, campaigns_live: 5, contacts: 4463 },
      mailbox: { mailboxes: 500 }, reported: { campaigns: 5, contacts: 4463, source: "SalesBlaster Agent email 12-13" }, as_of: "2026-12-14T20:00:00Z" } };
  const [, sb] = overviewFromTrack(t);
  assert.deepEqual([sb.people, sb.touches, sb.bounced, sb.replied, sb.error], [4463, null, 21, 3, null]);
  assert.match(sb.daily_why!, /5 campaigns live .*500 campaign mailboxes; sends not readable: ManyReach/);
});

test("a queued touch for a step the person already got is stale: not shown, never the next touch", () => {
  const u = utopiaOf({ ledger: { people: { "ian@example.com": [{ touch: "e1", at: "2026-12-13T09:00:00Z" }] } },
    touches: [{ channel: "email", step: "e1", status: "queued", sent_at: null, due_at: "2026-12-14T09:00:00Z", to: "ian@example.com" },
      { channel: "email", step: "e2", status: "queued", sent_at: null, due_at: "2026-12-15T09:00:00Z", to: "ian@example.com" }] })!;
  assert.deepEqual(u.persons[0].touches.map(t => t.step + ":" + t.state), ["e1:sent", "e2:queued"]);
  assert.equal(u.next_at, "2026-12-15T09:00:00Z");
});

test("whyNoTouches: the exact reason and next step per channel from real fields, never a bare 'Not in this campaign'", async () => {
  const { whyNoTouches, LI_WEEK_CAP } = await import("../src/campaign_data.ts");
  const { readFileSync } = await import("node:fs");
  const py = readFileSync(new URL("../../../oneshot/founder/job_leads.py", import.meta.url), "utf8");
  assert.equal(LI_WEEK_CAP, Number(/^LI_WEEK_CAP = (\d+)/m.exec(py)![1]));   // the displayed budget is the real one
  const ppl = [{ name: "A B", email: null, linkedin: null }, { name: "C D", email: null, linkedin: "https://linkedin.com/in/cd" }];
  const w = whyNoTouches({ status: "nocontact", people: ppl, liWeek: 165, hasCampaign: true });
  assert.deepEqual(w.email, ["No email address for any of 2 named people"]);
  assert.ok(w.linkedin.some(r => /1 of 2 people without a LinkedIn profile/.test(r)));
  assert.ok(w.linkedin.some(r => /LinkedIn weekly budget used 165 of 100/.test(r)));
  assert.match(w.next_linkedin, /budget frees up/);
  assert.match(whyNoTouches({ hasCampaign: false }).email[0], /No company campaign row/);
  assert.match(whyNoTouches({ status: "nocontact", people: [], hasCampaign: true }).next_email, /find people/);
  assert.match(whyNoTouches({ status: "held", people: ppl, hasCampaign: true }).next_email, /while the campaign is held/);
});
