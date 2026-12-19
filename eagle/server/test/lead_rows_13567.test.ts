// UTO-13567: internal/log rows are not leads (the owner 12-11 "these lead rows make no sense").
import { test } from "node:test";
import assert from "node:assert/strict";
import { isJunkTitle, isJunkLead } from "../src/lead_rows.ts";

test("campaign tallies, event and state words are not leads", () => {
  for (const t of ["MASTER 60 sent, 0 replies | TAILORED 14 sent, 1 reply", "TAILORED 3 sent", "inbox_reply", "idle", "Idle", "", "  ", null, "send.done"])
    assert.equal(isJunkTitle(t as any), true, String(t));
});
test("real leads stay", () => {
  for (const t of ["Senior React developer for a SaaS dashboard", "Acme Corp", "AI: build an MVP", "Head of Growth", "Seed round: Atlas Ventures", "n8n workflow automation"])
    assert.equal(isJunkTitle(t), false, t);
});
test("a row is judged by the title it shows", () => {
  assert.equal(isJunkLead({ title: null, signal: "inbox_reply", target: "Acme" }), true);
  assert.equal(isJunkLead({ title: "Build a Shopify app", signal: "Upwork job alert", target: "x" }), false);
  assert.equal(isJunkLead({ title: null, signal: null, target: "Stripe" }), false);
});

import { summaryOf } from "../src/lead_summary.ts";
test("#8051: a lead the sender skipped shows its real reason, never 'Being built and sent'", () => {
  const s = summaryOf({ kind: "upwork", title: "Food pop-up website", state: { key: "posted" }, not_sending_reason: "Fit 20, below the 70 floor" });
  assert.deepEqual(s.stopped, { reason: "Fit 20, below the 70 floor", at: null });
  assert.equal(s.next.text, "Not working this lead: Fit 20, below the 70 floor");
  const w = summaryOf({ kind: "upwork", title: "Build a CRM", state: { key: "posted" } });
  assert.equal(w.next.text, "Being built; it is sent when ready");
  assert.ok(!/fleet/i.test(JSON.stringify(w)));
});

test("12-19: the SalesBlaster dashboard status row is never a lead (it emptied page 1 of the Leads list)", () => {
  assert.equal(isJunkLead({ signal: "SalesBlaster: 0 campaigns, 0 running", target: "owner@example.com", external_id: "salesblaster_dashboard", details: { kind: "dashboard" } }), true);
  assert.equal(isJunkLead({ signal: "SalesBlaster: 3 campaigns, 1 running", details: { kind: "dashboard" } }), true);
  assert.equal(isJunkLead({ title: "Senior AI Engineer", external_id: "ashby:123", details: { kind: "job" } }), false);
});
