// Eagle products step 8: the OpenAPI document is OpenAPI 3.1, every documented path is a real route, and the adapter feed is idempotent and workspace-scoped.
import { resetDb, pool, token, api, app, asOwner } from "./helpers.ts";
import { test, before, after } from "node:test";
import assert from "node:assert/strict";

let tok: string, tokOther: string;
before(async () => { await resetDb(); tok = await token(["*"], "owner"); tokOther = await token(["*"], "guest"); });
after(() => pool.end());

test("GET /api/v2/openapi.json is an OpenAPI 3.1 document with the product routes", async () => {
  const r = await api(null, "GET", "/api/v2/openapi.json");
  assert.equal(r.status, 200);
  assert.match(r.body.openapi, /^3\.1\./);
  for (const p of ["/api/v2/leads", "/api/v2/leads/{id}", "/api/v2/leads/import", "/rest/accounts", "/rest/people", "/rest/deals", "/rest/nextSteps", "/rest/leads"]) assert.ok(r.body.paths[p], p);
  assert.ok(r.body.components.securitySchemes.bearerAuth);
  const ids = Object.values<any>(r.body.paths).flatMap(i => Object.values<any>(i).map(o => o.operationId));
  assert.equal(new Set(ids).size, ids.length, "operationId is unique");
  const refs = JSON.stringify(r.body).match(/#\/components\/schemas\/\w+/g)!.map(x => x.split("/").pop()!);
  for (const n of refs) assert.ok(r.body.components.schemas[n], `schema ${n} exists`);
  const html = await app.request("/api/v2/docs"); assert.equal(html.status, 200); assert.match(await html.text(), /openapi\.json/);
});

test("every documented /rest and /api/v2 path answers (not 404 for the route)", async () => {
  const spec = (await api(null, "GET", "/api/v2/openapi.json")).body;
  for (const [p, item] of Object.entries<any>(spec.paths)) for (const m of Object.keys(item)) {
    const url = p.replace("{id}", "00000000-0000-0000-0000-000000000000");
    const r = await api(tok, m.toUpperCase(), url, m === "get" || m === "delete" ? undefined : m === "post" && p.includes("import") ? [] : {});
    assert.notEqual(r.body?.error, "unknown object " + p.split("/")[2], `${m} ${p}`);
    assert.ok(r.status !== 405, `${m} ${p} is a route`);
  }
});

const rows = [
  { source: "hubspot-export", external_id: "L-1", company: "Acme Widgets", title: "Asked for a demo", domain: "acme-widgets.example", fit: 80, contact_name: "Sam Rivera", contact_email: "sam@example.com" },
  { source: "hubspot-export", external_id: "L-2", company: "Globex Test Co", title: "Pricing page visit", stage: "qualified" },
];
test("POST /api/v2/leads/import is idempotent by (workspace, source, external_id)", async () => {
  const a = await api(tok, "POST", "/api/v2/leads/import", rows);
  assert.equal(a.status, 200); assert.equal(a.body.created, 2); assert.equal(a.body.failed, 0);
  const b = await api(tok, "POST", "/api/v2/leads/import", rows);
  assert.equal(b.body.created, 0); assert.equal(b.body.updated, 0); assert.equal(b.body.unchanged, 2);
  const n = (await asOwner(tx => tx.query("select count(*)::int n from leads where external_id like 'hubspot-export:%'"))).rows[0].n;
  assert.equal(n, 2);
  const c = await api(tok, "POST", "/api/v2/leads/import", [{ ...rows[0], title: "Booked a demo" }]);
  assert.equal(c.body.updated, 1);
  const again = (await asOwner(tx => tx.query("select count(*)::int n from leads where external_id like 'hubspot-export:%'"))).rows[0].n;
  assert.equal(again, 2);
});

test("the import takes a CSV and reports a bad row without losing the good ones", async () => {
  const csv = "Source,External ID,Company,Title,Stage,Fit\nsheet,r1,Initech Sample,Renewal due,qualified,70\nsheet,r2,Umbrella Sample,Inbound form,notastage,50\nsheet,r3,,No company,new,10\n";
  const res = await app.request("/api/v2/leads/import", { method: "POST", headers: { authorization: `Bearer ${tok}`, "content-type": "text/csv" }, body: csv });
  const j: any = await res.json();
  assert.equal(res.status, 200); assert.equal(j.created, 1); assert.equal(j.failed, 2);
  assert.match(j.rows[1].error, /stage/); assert.match(j.rows[2].error, /company/);
});

test("the import writes only the key's workspace and needs a write key", async () => {
  await api(tokOther, "POST", "/api/v2/leads/import", [{ source: "hubspot-export", external_id: "L-1", company: "Other Tenant Co" }]);
  const own = JSON.stringify((await api(tok, "GET", "/rest/leads?limit=200")).body);
  assert.ok(own.includes("Acme Widgets") && !own.includes("Other Tenant Co"));
  const theirs = JSON.stringify((await api(tokOther, "GET", "/rest/leads?limit=200")).body);
  assert.ok(theirs.includes("Other Tenant Co") && !theirs.includes("Acme Widgets"));
  assert.equal((await api(null, "POST", "/api/v2/leads/import", rows)).status, 401);
  const ro = await token(["leads:read"], "owner");
  assert.equal((await api(ro, "POST", "/api/v2/leads/import", rows)).status, 403);
  assert.equal((await api(tok, "POST", "/api/v2/leads/import", { nope: 1 })).status, 400);
});
