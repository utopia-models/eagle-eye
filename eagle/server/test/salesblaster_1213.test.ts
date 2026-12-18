// 12-13 SalesBlaster in Eagle Eye (src/salesblaster.ts): a campaign row's figures, and each person's sends with the SalesBlaster mailbox they left from.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { campaignOf, campaignsOf, domainOf, sendsOf, maxDomains } from "../src/salesblaster.ts";

test("a campaign the app does not attribute keeps its figures null with the reason", () => {
  const c = campaignOf({ source: "salesblaster", kind: "campaign", campaignName: "sb0461-ai-136624", campaignLabel: "AI / ML", campaignStatus: "draft",
    contacts: 107, senders: 10, steps: 0, platform: "manyreach", sent: null, sentWhy: "not-attributed", replies: null, repliesWhy: "not-attributed" });
  assert.equal(c.kind, "campaign");
  assert.equal(c.contacts, 107);
  assert.equal(c.sent, null);
  assert.equal(c.sent_why, "not-attributed");
});

test("every person's email steps carry the mailbox domain and whether it is a SalesBlaster tenant", () => {
  const k = { sent_at: "2026-12-12T15:00:00Z", sent_ref: "<1797.2498@example.com>", e2_at: null, e2_ref: null, e3_at: null, e3_ref: null,
    contact: { team: [{ name: "Ann Lee", primary: true }, { name: "Bo Kim", e1_at: "2026-12-13T15:00:00Z", e1_ref: "<x@example.org>" }, { name: "Cy Dee" }] } };
  const out = sendsOf(k, new Set(["example.com"]));
  assert.deepEqual(out.map(x => [x.name, x.step, x.domain, x.salesblaster]), [["Ann Lee", "email_1", "example.com", true], ["Bo Kim", "email_1", "example.org", false]]);
});

test("the ref domain and the cold stack's SalesBlaster tenants", () => {
  assert.equal(domainOf("<179702543799.2498295.1130@example.com>"), "example.com");
  assert.equal(domainOf("salesblaster:lead-x:e1"), null);
  const dir = mkdtempSync(join(tmpdir(), "sb-")), cold = join(dir, "cold-stack.json");
  writeFileSync(cold, JSON.stringify({ domains: { "Example.com": { warmup_owner: "max" }, "example.net": { warmup_owner: "none" } } }));
  const d = maxDomains(cold);
  assert.ok(d.has("example.com"));
  assert.ok(!d.has("example.net"));   // warmup_owner none never sends
});

test("the folded SalesBlaster lead lists every campaign from details.campaignList", () => {
  const cs = campaignsOf({ kind: "probe", campaignList: [{ kind: "campaign", campaignName: "a", contacts: 1 }, { kind: "campaign", campaignName: "b", contacts: 2 }] });
  assert.deepEqual(cs.map((c: any) => [c.name, c.contacts]), [["a", 1], ["b", 2]]);
  assert.deepEqual(campaignsOf({ kind: "dashboard" }), []);
});
