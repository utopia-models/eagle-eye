// Rename aliases (Leads review step 13): a caller that still sends the old REST names keeps working until /api/legacy-hits shows none.
import { resetDb, pool, token, api, item } from "./helpers.ts";
import { test, before, after } from "node:test";
import assert from "node:assert/strict";

let tok: string; let oldScopeTok: string;
before(async () => { await resetDb(); tok = await token(); oldScopeTok = await token(["huntItems:write", "huntTypes:read"]); });
after(() => pool.end());

test("POST /rest/huntItems with huntType creates the lead the new path reads; the hit is counted", async () => {
  const before = (await api(null, "GET", "/api/legacy-hits")).body.rest;
  const { leadSource, ...rest } = item({ externalId: "~legacy-1" });
  const r = await api(tok, "POST", "/rest/huntItems?upsert=true", { huntType: leadSource, ...rest });
  assert.ok(r.status < 300, JSON.stringify(r.body));
  const id = r.body.data.createLead.id;
  const g = await api(tok, "GET", `/rest/leads/${id}`);
  assert.equal(g.status, 200);
  assert.equal(g.body.data.lead.leadSource, "upwork");
  assert.equal((await api(null, "GET", "/api/legacy-hits")).body.rest, before + 1);
});

test("a key minted with the old scope names (huntItems:write, huntTypes:read) is still allowed on the renamed resources", async () => {
  const w = await api(oldScopeTok, "POST", "/rest/leads?upsert=true", item({ externalId: "~legacy-2" }));
  assert.ok(w.status < 300, JSON.stringify(w.body));
  const r = await api(oldScopeTok, "GET", "/rest/metadata/leadSources");
  assert.equal(r.status, 200);
});
