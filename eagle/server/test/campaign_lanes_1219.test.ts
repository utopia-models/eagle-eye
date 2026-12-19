// 12-19 (the owner: "Why can't I see any campaigns in any of the jobs that we are applying to?"): every lead carries five lanes, Utopia email, SalesBlaster email,
// LinkedIn, Network map and Build, each with a state and its reason; the company campaign row also joins by the company's name key (cc_join.ts).
import test from "node:test";
import assert from "node:assert/strict";
import { lanesOf, networkFrom, whyNoTouches, type CStat } from "../src/campaign_data.ts";
import { nameKey, ccJoin } from "../src/cc_join.ts";

const card = (type: CStat["type"], over: Partial<CStat> = {}): CStat => ({ type, label: type, people: 0, touches: 0, bounced: 0, opened: null, opened_why: null, replied: 0,
  positive: 0, refused: 0, pending: 0, last_at: null, next_at: null, persons: [], source: "t", ...over });

test("five lanes in a fixed order, each with a state", () => {
  const why = whyNoTouches({ status: "nocontact", people: [], hasCampaign: true });
  const l = lanesOf({ campaigns: [], why, hasCampaign: true, status: "nocontact", build: { for_url: null, page_at: null }, network: null });
  assert.deepEqual(l.map(x => x.key), ["utopia_email", "salesblaster_email", "linkedin", "network_map", "build"]);
  assert.deepEqual(l.map(x => x.state), ["waiting", "waiting", "waiting", "none", "waiting"]);
  assert.match(l[0].text, /No named people at the company yet/);
});

test("sent, queued, live and the network map read from real fields", () => {
  const l = lanesOf({ campaigns: [card("utopia_email", { touches: 3, people: 2, replied: 1, last_at: "2026-12-18T10:00:00Z" }), card("linkedin", { next_at: "2026-12-20T10:00:00Z" })],
    why: null, salesblaster: { enrolled: { line: "SalesBlaster step 1 of 3 on 12-20", step: 1, of: 3 } }, hasCampaign: true, status: "contacted",
    build: { for_url: "https://example.com/for/acme", page_at: "2026-12-17T01:00:00Z" }, network: { state: "queued", person: "Ann Lee", at: "2026-12-19T12:00:00Z" } });
  const by = Object.fromEntries(l.map(x => [x.key, x]));
  assert.equal(by.utopia_email.state, "sent"); assert.match(by.utopia_email.text, /3 sent to 2 people, 1 replied/);
  assert.equal(by.salesblaster_email.state, "queued"); assert.equal(by.linkedin.state, "queued");
  assert.equal(by.network_map.state, "queued"); assert.match(by.network_map.text, /Ann Lee/);
  assert.equal(by.build.state, "live"); assert.equal(by.build.url, "https://example.com/for/acme");
});

test("no campaign row and a held campaign say so", () => {
  const none = lanesOf({ campaigns: [], why: whyNoTouches({ hasCampaign: false }), hasCampaign: false, build: null });
  assert.match(none[0].text, /No company campaign row exists/); assert.match(none[4].text, /No company campaign row/);
  const held = lanesOf({ campaigns: [], why: whyNoTouches({ status: "held", people: [], hasCampaign: true }), hasCampaign: true, status: "held", build: { for_url: null, page_at: null } });
  assert.equal(held[0].state, "blocked"); assert.equal(held[4].state, "blocked");
});

test("network map: matches, asks and sends keyed by the company name key", () => {
  const m = networkFrom({ annlee: { person: "Ann Lee", company: "Stripe, Inc.", queued_at: "2026-12-19T12:00:00Z" } }, "person,company,role,time,order\nBo Roe,Acme Corp,Eng,2026-12-19T13:00:00Z,x\n",
    "company,role,applied_at,connection\nGlobex,Eng,2026-12-19,Cy Poe\n");
  assert.equal(m.get("stripe")?.state, "queued"); assert.equal(m.get("acme")?.state, "sent"); assert.equal(m.get("globex")?.state, "match");
});

test("name key matches job_leads.key() and the join prefers the lead's own company id", () => {
  assert.equal(nameKey("Voyager Technologies, Inc."), "voyagertechnologies");
  assert.equal(nameKey("Peers, Inc."), "peers");
  const j = ccJoin();
  assert.match(j, /k0\.company_id = l\.company_id/); assert.match(j, /order by u\.cc_o/);
});
