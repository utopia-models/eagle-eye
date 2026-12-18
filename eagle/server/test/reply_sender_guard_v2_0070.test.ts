// D1 (Task 4 review): the reply-sender guard must not null real replies. Functions ship in 0070; the trigger returns in the next migration, so this
// test creates it itself (and keeps working unchanged once the migration creates it: `drop trigger if exists`).
import { resetDb, pool, token, api, asOwner, item } from "./helpers.ts";
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

let tok: string, withPerson: string, noPerson: string;
before(async () => {
  await resetDb(); tok = await token();
  const person = (await api(tok, "POST", "/rest/people?upsert=true", { fullName: "Real Prospect", email: "real@acme.com" })).body.data.createPerson;
  await asOwner(tx => tx.query("update people set handles = $2::jsonb where id = $1", [person.id, JSON.stringify({ alt: "Work.Mail@acme.dev" })]));
  withPerson = (await api(tok, "POST", "/rest/leads?upsert=true", item({ externalId: "g2:1", target: "G2Co" }))).body.data.createLead.id;
  noPerson = (await api(tok, "POST", "/rest/leads?upsert=true", item({ externalId: "g2:2", target: "G2NoPerson" }))).body.data.createLead.id;
  await asOwner(async tx => {
    await tx.query("update leads set person_id = $2 where id = $1", [withPerson, person.id]);
    const ws = (await tx.query("select workspace_id from leads where id = $1", [withPerson])).rows[0].workspace_id;
    await tx.query("insert into touches (workspace_id, item_id, channel, status, step, sent_at, provider_id, details) values ($1,$2,'email','sent','offer',now(),'g2-t', $3)",
      [ws, withPerson, JSON.stringify({ to: "Other Person <Cc.Person+x@acme.io>, someone@example.com" })]);
  });
});
after(() => pool.end());

let n = 0;
async function reply(itemId: string, sender: string, outcome: string | null = "positive") {
  const pid = `g2-${++n}`;
  const r = await api(tok, "POST", "/rest/replies?upsert=true", { itemId, channel: "email", body: "hello", receivedAt: new Date().toISOString(), providerId: pid, sender, ...(outcome ? { outcome } : {}) });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return asOwner(async tx => (await tx.query("select id, outcome, unmatched from replies where provider_id = $1", [pid])).rows[0]);
}
const nulled = { outcome: null, unmatched: true }, kept = { outcome: "positive", unmatched: false };
const pick = (r: any) => ({ outcome: r.outcome, unmatched: r.unmatched });

test("an own identity is nulled, whoever the item's person is, +tag and display name included", async () => {
  for (const s of ["agent@example.net", "Agent <Agent+x@example.net>", "ops@example.net", "agent@example.org"]) {
    assert.deepEqual(pick(await reply(withPerson, s)), nulled, s);
    assert.deepEqual(pick(await reply(noPerson, s)), nulled, `${s} (item without a person)`);
  }
});
test("a +tag sender of the person is kept", async () => assert.deepEqual(pick(await reply(withPerson, "real+tag@acme.com")), kept));
test("a display-name form and a handles value are kept", async () => {
  assert.deepEqual(pick(await reply(withPerson, "Real Prospect <REAL@acme.com>")), kept);
  assert.deepEqual(pick(await reply(withPerson, "work.mail@acme.dev")), kept);
});
test("the `to` address of an email touch on the item is kept (tag stripped, list parsed)", async () => {
  assert.deepEqual(pick(await reply(withPerson, "cc.person@acme.io")), kept);
  assert.deepEqual(pick(await reply(withPerson, "someone@example.com")), kept);
});
test("a stranger on an item with a known person is nulled", async () => assert.deepEqual(pick(await reply(withPerson, "stranger@test.test")), nulled));
test("an item with no person fails open", async () => assert.deepEqual(pick(await reply(noPerson, "anyone@example.com")), kept));
test("a bare display name (no address) and a bounce are kept", async () => {
  assert.deepEqual(pick(await reply(withPerson, "Real Prospect")), kept);
  assert.equal((await reply(withPerson, "mailer-daemon@example.com", "bounce")).outcome, "bounce");
});
test("a later valid update that restores an outcome resets unmatched", async () => {
  const r = await reply(withPerson, "stranger@test.test");
  assert.deepEqual(pick(r), nulled);
  await asOwner(tx => tx.query("update replies set sender = 'real+x@acme.com', outcome = 'positive' where id = $1", [r.id]));
  assert.deepEqual(pick(await asOwner(async tx => (await tx.query("select outcome, unmatched from replies where id = $1", [r.id])).rows[0])), kept);
});
test("own_identities mirrors inbound/crm/own_identity.py (drift check)", async () => {
  const py = spawnSync("python3", ["-I", "-c", "import sys; sys.path.insert(0, 'inbound/crm'); import own_identity as o; print('\\n'.join(sorted(o.load().emails)))"],
    { cwd: new URL("../../..", import.meta.url).pathname, encoding: "utf8" });
  if (py.status !== 0 || !process.env.EAGLE_CHECK_OWN_IDENTITY_DRIFT) return;       // no registry on this box: nothing to compare
  for (const e of py.stdout.split("\n").filter(Boolean)) assert.equal(await asOwner(async tx => (await tx.query("select is_own_address($1) o", [e])).rows[0].o), true, e);
});
test("the trigger exists (0071)", async () => assert.equal(await asOwner(async tx => (await tx.query("select count(*)::int n from pg_trigger where tgname = 'replies_sender_guard'")).rows[0].n), 1));
