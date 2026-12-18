// F1 (accounts one record, design 7.5): the 11-21 dry run mailed agent@example.net and its own mail came back as three replies that
// set outcome `positive`. An outcome is set only when the reply's sender resolves to the item's person handle; else it stays null and
// the row is `unmatched`.
import { resetDb, pool, token, api, asOwner, item } from "./helpers.ts";
import { test, before, after } from "node:test";
import assert from "node:assert/strict";

let tok: string, itemId: string;
before(async () => {
  await resetDb(); tok = await token();
  const person = (await api(tok, "POST", "/rest/people?upsert=true", { fullName: "Real Prospect", email: "real@acme.com" })).body.data.createPerson;
  itemId = (await api(tok, "POST", "/rest/leads?upsert=true", item({ externalId: "f1:1", target: "F1Co" }))).body.data.createLead.id;
  await asOwner(tx => tx.query("update leads set person_id = $2 where id = $1", [itemId, person.id]));
});
after(() => pool.end());

const reply = (n: number, sender: string, outcome: string | null) => api(tok, "POST", "/rest/replies?upsert=true",
  { itemId, channel: "email", body: "hello", receivedAt: new Date().toISOString(), providerId: `f1-${n}`, sender, ...(outcome ? { outcome } : {}) });
const get = (n: number) => asOwner(async tx => (await tx.query("select outcome, unmatched from replies where provider_id = $1", [`f1-${n}`])).rows[0]);

test("(d) a reply from agent@example.net leaves outcome null and unmatched=true", async () => {
  const r = await reply(1, "agent@example.net", "positive");
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.deepEqual(await get(1), { outcome: null, unmatched: true });
});

test("a reply from the item's person keeps its outcome (display-name form too)", async () => {
  await reply(2, "Real Prospect <Real@acme.com>", "positive");
  assert.deepEqual(await get(2), { outcome: "positive", unmatched: false });
});

test("a later PATCH of the outcome is held to the same check", async () => {
  await reply(3, "agent@example.net", null);
  const id = (await asOwner(async tx => (await tx.query("select id from replies where provider_id = 'f1-3'")).rows[0].id)) as string;
  await api(tok, "PATCH", `/rest/replies/${id}`, { outcome: "positive" });
  assert.deepEqual(await get(3), { outcome: null, unmatched: true });
});

test("a bounce outcome is the provider's word and is not held to the sender check", async () => {
  await reply(4, "mailer-daemon@example.org", "bounce");
  assert.deepEqual(await get(4), { outcome: "bounce", unmatched: false });
});

test("a reply with no sender recorded is not changed", async () => {
  await api(tok, "POST", "/rest/replies?upsert=true", { itemId, channel: "email", body: "hi", receivedAt: new Date().toISOString(), providerId: "f1-5", outcome: "neutral" });
  assert.deepEqual(await get(5), { outcome: "neutral", unmatched: false });
});
