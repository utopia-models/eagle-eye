// fleet#17273 (Eagle, self-host course Module 3): leads posted to POST /api/v2/leads/import sat under Filter > Not working as
// "Out of scope: no Build answers this post" with "Utopia email: waiting: No company campaign row", the default Working view was empty,
// and Data said "0 job posts on hand". The build pipeline's scope rules and campaign states belong to the workspace that runs it
// (tenants/<slug>.json buildPipeline, default owner: true); any other workspace (a self-host, a hosted customer) works every lead it imports.
import { resetDb, pool, token, api } from "./helpers.ts";
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { runsBuildPipeline } from "../src/tenant.ts";

let guest: string, owner: string;
before(async () => { await resetDb(); guest = await token(["leads:write"], "guest"); owner = await token(["leads:write"], "owner"); });
after(() => pool.end());

const now = Date.now();
const rows = Array.from({ length: 8 }, (_, i) => ({
  source: "himalayas", external_id: `job-${i + 1}`, company: `Remote Co ${i + 1}`, title: `Senior Engineer ${i + 1}`,
  url: `https://himalayas.app/companies/remote-co-${i + 1}/jobs/senior-engineer-${i + 1}`, posted_at: new Date(now - i * 3600e3).toISOString(),
  location: "Remote", description: "Build the product with a small team.",
}));

test("the build pipeline is the owner tenant's unless its config says otherwise", () => {
  assert.equal(runsBuildPipeline("owner"), true);
  assert.equal(runsBuildPipeline("guest"), false);
  assert.equal(runsBuildPipeline("someone-self-hosted"), false);
});

test("a workspace without the build pipeline: 8 imported leads are Working, with no scope or campaign copy", async () => {
  const r = await api(guest, "POST", "/api/v2/leads/import", rows);
  assert.equal(r.status, 200);
  assert.equal(r.body.created, 8);
  const working = await api(guest, "GET", "/api/v2/leads?limit=50&bucket=sending");
  assert.equal(working.status, 200);
  assert.equal(working.body.total, 8, "the default Working view lists every imported lead");
  assert.deepEqual(working.body.counts, { sending: 8, not_sending: 0 });
  const kinds = await api(guest, "GET", "/api/v2/leads?limit=1&kind=founder,cold_apps&bucket=sending");
  assert.equal(kinds.body.total, 8, "Settings > Job boards counts the imported leads");
  const out = await api(guest, "GET", "/api/v2/leads?limit=50&bucket=not_sending");
  assert.equal(out.body.total, 0, "nothing lands under Not working");
  const text = JSON.stringify(working.body.items);
  assert.doesNotMatch(text, /No company campaign row|Out of scope|not a fit for what we build/);
  for (const it of working.body.items) assert.equal(it.campaign_why ?? null, null);
  const one = await api(guest, "GET", `/api/v2/leads/${working.body.items[0].id}`);
  assert.equal(one.status, 200);
  assert.equal(one.body.not_sending_reason ?? null, null, "the lead page agrees with the list");
});

test("Data counts imported leads as job posts on hand", async () => {
  const r = await api(guest, "GET", "/api/workspace/job-rules");
  assert.equal(r.status, 200);
  assert.equal(r.body.counts.total, 8);
});

test("the owner workspace keeps its build pipeline rule: an unclaimed founder post is not worked", async () => {
  const r = await api(owner, "POST", "/api/v2/leads/import", rows.slice(0, 2));
  assert.equal(r.body.created, 2);
  const working = await api(owner, "GET", "/api/v2/leads?limit=50&bucket=sending");
  const out = await api(owner, "GET", "/api/v2/leads?limit=50&bucket=not_sending");
  assert.equal(working.body.counts.sending + working.body.counts.not_sending >= 2, true);
  assert.ok(out.body.items.some((x: any) => /Remote Co [12]\b/.test(JSON.stringify(x))), "owner: unclaimed founder posts stay under Not working");
});

test("fleet#17274: a lead marked sent says nothing about a company campaign row", async () => {
  const r = await api(guest, "POST", "/api/v2/leads/import", [{ ...rows[0], stage: "sent" }]);
  assert.equal(r.status, 200);
  const one = await api(guest, "GET", `/api/v2/leads/${r.body.rows[0].id}`);
  assert.equal(one.status, 200);
  assert.doesNotMatch(JSON.stringify(one.body), /No company campaign row/);
  const list = await api(guest, "GET", "/api/v2/leads?limit=50&bucket=sending");
  assert.doesNotMatch(JSON.stringify(list.body), /No company campaign row|Out of scope/);
});
