// UTO-19730 / fleet-fi623 (the owner 12-14: "contract hunting ... government contracts like RESUL"): the Contracts lead source (migration 0092).
// A SAM.gov notice upserted the way eagle/leads/contracts/sam.py writes it is listed under ?kind=gov_contract with its agency, NAICS, set-aside, due date and POC,
// joins the multi-select union, never merges into another notice from the same office, and never waits on a video.
import { resetDb, pool, token, api, item } from "./helpers.ts";
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { contractFields } from "../src/feed.ts";
import { typeLabel } from "../src/lead_label.ts";

let tok: string;
before(async () => { await resetDb(); tok = await token(); await api(tok, "PUT", "/api/workspace/sources", { family: "government_contracts", enabled: true }); });   // the owner starts with contracts paused and a paused family takes no writes (fleet#16384)
after(() => pool.end());

const due = new Date(Date.now() + 10 * 864e5).toISOString();
const notice = (id: string, title: string) => ({ leadSource: "gov_contract", externalId: "sam:" + id, target: "W4LD USA HECSA", signal: title, signalAt: new Date().toISOString(),
  details: { source: "sam.gov", link: `https://sam.gov/opp/${id}/view`, notice_type: "Sources sought", solicitation: "W912HQ27S0008", department: "DEPT OF DEFENSE", office: "W4LD USA HECSA",
    due, naics: ["541511"], set_aside: "SBA", set_aside_label: "Total small business", profile: "utopia", for: "Utopia", contract_stage: "found", value_usd: null,
    pocs: [{ name: "Jane Buyer", title: "Contract Specialist", email: "jane.buyer@example.com", phone: null, type: "primary" }] } });

test("the type registry holds gov_contract with the label Contracts and no video kind", async () => {
  const r = (await pool.query("select label, video_kind from lead_sources where key = 'gov_contract' and deleted_at is null limit 1")).rows[0];
  assert.equal(r?.label, "Contracts"); assert.equal(r?.video_kind, null);
  assert.equal(typeLabel("gov_contract"), "Contracts");
});

test("two notices from one office stay two rows, listed under Contracts with the bid facts", async () => {
  for (const [id, t] of [["aaa111", "Optic application development"], ["bbb222", "Data platform sustainment"]]) {
    const w = await api(tok, "POST", "/rest/leads?upsert=true", notice(id, t));
    assert.ok(w.status === 200 || w.status === 201, JSON.stringify(w.body));
  }
  await api(tok, "POST", "/rest/leads?upsert=true", item({ signalAt: new Date().toISOString(), details: { post: true } }));   // an Upwork row: never under Contracts
  const n = (await pool.query("select count(*)::int n from leads where lead_source = 'gov_contract' and deleted_at is null")).rows[0].n;
  assert.equal(n, 2, "a notice is per solicitation, never merged per company like founder/cold_apps");
  const list = await api(tok, "GET", "/api/v2/leads?kind=gov_contract&limit=50");
  assert.equal(list.status, 200);
  assert.equal(list.body.total, 2);
  const row = list.body.items?.[0] ?? list.body.rows?.[0] ?? list.body.hunts?.[0];
  assert.ok(row, JSON.stringify(Object.keys(list.body)));
  assert.equal(row.type_label, "Contracts");
  const f = Object.fromEntries(row.facts);
  assert.equal(f.NAICS, "541511"); assert.equal(f["set-aside"], "Total small business"); assert.equal(f.contact, "Jane Buyer, Contract Specialist"); assert.ok(f.due);
  assert.notEqual(row.state.key, "building", "a notice never waits on a take");
  const both = await api(tok, "GET", "/api/v2/leads?kind=cold_apps,gov_contract&limit=50");
  assert.equal(both.body.total, 2, "the Kind filter is a union: Contracts joins any other kind");
  assert.ok(both.body.items.every((r: any) => r.type === "gov_contract"));
});

test("contractFields: the primary POC, the label for the set-aside, the stage word", () => {
  const c = contractFields({ pocs: [{ name: "B", type: "secondary" }, { name: "A", type: "primary" }], set_aside: "SBA", set_aside_label: "Total small business", contract_stage: "proposal" });
  assert.equal(c.poc.name, "A"); assert.equal(c.set_aside, "Total small business"); assert.equal(c.status, "Proposal");
  assert.equal(contractFields(null).status, "Found");
  assert.equal(contractFields({ set_aside: "NONE", set_aside_label: "NONE" }).set_aside, null, "SAM.gov's NONE is no set-aside");
});
