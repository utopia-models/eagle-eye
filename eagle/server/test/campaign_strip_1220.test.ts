import { test } from "node:test";
import assert from "node:assert/strict";
import { lanesFor } from "../src/campaign_strip.ts";

const base = { touches: [], replies: [], sbHanded: new Map<string, string>(), sbReplied: new Set<string>(), net: null };

test("nocontact company: Utopia blocked with the reason, SalesBlaster waits for the handoff, Network Map blocked", () => {
  const c = lanesFor({ company_id: "c1", company: "Acme", domain: "acme.com", status: "nocontact", team: [] }, base);
  assert.equal(c.lanes.utopia_email.state, "blocked"); assert.equal(c.lanes.utopia_email.why, "No contact found");
  assert.equal(c.lanes.salesblaster_email.state, "waiting");
  assert.equal(c.lanes.linkedin.state, "blocked");
  assert.equal(c.lanes.network_map.state, "blocked");
  assert.equal(c.replied_at, null);
});

test("sent + handed + daily cap + referral match; a reply wins over sent", () => {
  const c = lanesFor({ company_id: "c2", company: "Beta", domain: "www.beta.io", status: "sent", sent_at: "2026-12-18T10:00:00Z", li_state: "waiting_cap", team: [] },
    { ...base, sbHanded: new Map([["beta.io", "2026-12-19T10:00:00Z"]]), net: { state: "match", person: "Jo", at: null },
      replies: [{ channel: "email", outcome: null, received_at: "2026-12-19T09:00:00Z", source: "tenant-mailbox" }] });
  assert.equal(c.lanes.utopia_email.state, "replied");
  assert.equal(c.lanes.salesblaster_email.state, "sent");
  assert.equal(c.lanes.linkedin.state, "waiting"); assert.equal(c.lanes.linkedin.why, "LinkedIn daily cap");
  assert.equal(c.lanes.network_map.state, "waiting");
  assert.ok(c.replied_at);
  assert.equal(c.last_touch, "2026-12-18T10:00:00Z");
});
