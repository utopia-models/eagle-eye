// fleet#17290 (self-host course Module 5): the account page 404'd (/account-data not served), there was no way to put an interview and its prep on an
// account, and an interview status change tried the hosted fleet's phone text. On a self-host (EAGLE_SELFHOST_UI=1) /account-data/:ref answers from this
// server's own tables, /rest/accountInterviews writes the Prep the card shows, and a workspace with no interview.textTo has no text hook at all.
import { resetDb, pool, token, api, asOwner } from "./helpers.ts";
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { fireInterview } from "../src/crm.ts";

let tok: string, acct: string;
before(async () => { await resetDb(); tok = await token(["*"], "guest"); });
after(() => { delete process.env.EAGLE_SELFHOST_UI; return pool.end(); });

test("off a self-host /account-data stays the hosted UI server's (404 here)", async () => {
  delete process.env.EAGLE_SELFHOST_UI;
  assert.equal((await api(tok, "GET", "/account-data/anyone")).status, 404);
});

test("self-host: the account page reads the account, its replies and touches, and its interview prep", async () => {
  process.env.EAGLE_SELFHOST_UI = "1";
  const p = (await api(tok, "POST", "/rest/people?upsert=true", { fullName: "Jane Roe", email: "jane@example.com" })).body.data.createPerson;
  const a = await api(tok, "POST", "/rest/accounts?upsert=true", { personId: p.id, kind: "warm_prospect" });
  assert.equal(a.status, 201, JSON.stringify(a.body)); acct = a.body.data.createAccount.id;
  assert.equal((await api(tok, "POST", "/rest/touches", { accountId: acct, channel: "email", status: "sent", sentAt: "2026-12-18T10:00:00Z", details: { subject: "Hello", body: "Short note about the role" } })).status, 201);
  assert.equal((await api(tok, "POST", "/rest/replies", { accountId: acct, channel: "email", body: "Thanks, can we talk Monday?", receivedAt: "2026-12-18T12:00:00Z", sender: "jane@example.com", providerId: "m-1" })).status, 201);
  const iv = await api(tok, "POST", "/rest/accountInterviews", { accountId: acct, company: "Acme", role: "Senior Engineer", format: "Video, 45 min", startsAt: "2026-12-22T15:00:00Z",
    prep: { title: "Acme screen", company: { what: "Widgets", stage: "Series A", products: [] }, role: "Senior Engineer", format: "45 min", rules: "", questions: [{ q: "Why Acme?", a: "The product." }], ask: ["Team size?"], dont: [] } });
  assert.equal(iv.status, 201, JSON.stringify(iv.body));
  const d = await api(tok, "GET", `/account-data/${acct}`);
  assert.equal(d.status, 200, JSON.stringify(d.body));
  assert.equal(d.body.account.name, "Jane Roe");
  const all = d.body.threads.find((t: any) => t.id === "all"), email = d.body.threads.find((t: any) => t.id === "email");
  assert.equal(all.messages.length, 2);
  assert.deepEqual(email.messages.map((m: any) => m.dir), ["out", "in"]);
  assert.equal(d.body.interviews.length, 1);
  assert.equal(d.body.interviews[0].prep.questions[0].q, "Why Acme?");
  assert.deepEqual([d.body.interviews[0].prep.doDont, d.body.interviews[0].prep.tips, d.body.interviews[0].prep.sources], [[], [], []], "a partial pack gets every list the page reads");
  assert.equal((await api(tok, "GET", "/account-data/Jane")).status, 200, "a name prefix finds the account, as on the hosted page");
  assert.equal((await api(tok, "GET", "/account-data/nobody-here")).status, 404);
  assert.deepEqual((await api(tok, "GET", "/account-data/_list")).body, { rows: [] });
});

test("a workspace with no interview.textTo has no interview text hook", async () => {
  const ws = (await asOwner(tx => tx.query("select id from workspaces where slug = 'owner'"))).rows[0].id;
  const r = await fireInterview(ws, { source: "API", name: "test" }, { itemId: "00000000-0000-0000-0000-000000000000", jobId: "j1", company: "Acme", role: "Engineer", jobLink: null, interviewAt: null, prep: null } as any, false);
  assert.equal(r, null);
});
