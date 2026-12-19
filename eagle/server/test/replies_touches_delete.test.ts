// Migration 0098 (Eagle, Module 2 re-shoot 12-19): replies and touches can be deleted, and deleting an account with ?cascade=true removes its replies
// and touches, so test data leaves nothing behind. A plain account delete keeps them (a restore brings the account back whole).
import { resetDb, pool, token, api, asOwner } from "./helpers.ts";
import { test, before, after } from "node:test";
import assert from "node:assert/strict";

let tok: string;
before(async () => { await resetDb(); tok = await token(); });
after(() => pool.end());

async function accountWithThread(name: string) {
  const p = (await api(tok, "POST", "/rest/people?upsert=true", { fullName: name })).body.data.createPerson;
  const a = (await api(tok, "POST", "/rest/accounts?upsert=true", { personId: p.id, kind: "prospect", stage: "prospect: emailed", origin: "cold_apps" })).body.data.createAccount;
  const t = await api(tok, "POST", "/rest/touches", { accountId: a.id, channel: "email", sentAt: "2026-12-19T17:00:00Z", providerId: `t-${name}`, threadId: `th-${name}` });
  assert.equal(t.status, 201, JSON.stringify(t.body));
  const r = await api(tok, "POST", "/rest/replies", { accountId: a.id, touchId: t.body.data.createTouch.id, channel: "email", body: "test reply", receivedAt: "2026-12-19T17:05:00Z", providerId: `r-${name}`, threadId: `th-${name}` });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return { account: a.id, touch: t.body.data.createTouch.id as string, reply: r.body.data.createReply.id as string };
}
const count = (table: string, account: string) => asOwner(async tx => (await tx.query(`select count(*)::int n from ${table} where account_id = $1`, [account])).rows[0].n);

test("a reply and a touch can be deleted; the reply that pointed at the deleted touch stays with a null touch", async () => {
  const x = await accountWithThread("Dee Lete");
  assert.equal((await asOwner(tx => tx.query("select touch_id from replies where id = $1", [x.reply]))).rows[0].touch_id, x.touch, "the reply points at its touch");
  assert.equal((await api(tok, "DELETE", `/rest/touches/${x.touch}`)).status, 200);
  assert.equal((await asOwner(tx => tx.query("select touch_id from replies where id = $1", [x.reply]))).rows[0].touch_id, null);
  assert.equal((await api(tok, "DELETE", `/rest/replies/${x.reply}`)).status, 200);
  assert.equal(await count("replies", x.account), 0);
  assert.equal((await api(tok, "DELETE", `/rest/replies/${x.reply}`)).status, 404);
  assert.equal((await api(tok, "PATCH", `/rest/replies/${x.reply}/restore`)).status >= 400, true, "a hard delete has no restore");
});

test("account delete: plain keeps its replies and touches; ?cascade=true removes them", async () => {
  const keep = await accountWithThread("Kay Keep");
  assert.equal((await api(tok, "DELETE", `/rest/accounts/${keep.account}`)).status, 200);
  assert.equal(await count("replies", keep.account), 1);
  assert.equal(await count("touches", keep.account), 1);
  const gone = await accountWithThread("Cass Cade");
  assert.equal((await api(tok, "DELETE", `/rest/accounts/${gone.account}?cascade=true`)).status, 200);
  assert.equal(await count("replies", gone.account), 0);
  assert.equal(await count("touches", gone.account), 0);
});
