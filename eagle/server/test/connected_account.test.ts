// the owner card 12-04 (HubSpot "Connected"): a REPLY or a HELD CALL moves the person to Accounts and closes the hunt as 'converted'
// (migration 0041: triggers on replies and events; fleet#8028 Tom Rose, fleet#8025 Resul).
import { resetDb, pool, token, api, asOwner, item } from "./helpers.ts";
import { test, before, after } from "node:test";
import assert from "node:assert/strict";

const { viewOf, accountStatus } = await import("../src/accounts.ts");

let tok: string, ws: string;
before(async () => {
  await resetDb(); tok = await token();
  ws = await asOwner(async tx => (await tx.query("select id from workspaces where slug = 'owner'")).rows[0].id);
});
after(() => pool.end());

const hunt = async (n: string, target: string) =>
  (await api(tok, "POST", "/rest/leads?upsert=true", item({ externalId: `~02100000000000000000${n}`, target }))).body.data.createLead.id as string;
const state = (id: string) => asOwner(async tx => (await tx.query(
  `select i.stage, i.account_id, r.kind, r.connected_at is not null as connected, r.connected_via as via
     from leads i left join accounts r on r.id = i.account_id where i.id = $1`, [id])).rows[0]);
const accountsRow = async (name: string) => (await api(null, "GET", "/api/accounts?workspace=owner")).body.rows.find((r: any) => r.name === name);

test("view: a connected prospect is an Account and reads 'converted'; an unconnected prospect stays in Hunts; a client keeps its status", () => {
  assert.equal(viewOf("prospect"), "hunts");
  assert.equal(viewOf("prospect", true), "accounts");
  assert.equal(accountStatus("prospect", "prospect: replied on Upwork", true), "converted");
  assert.equal(accountStatus("prospect", "prospect: replied on Upwork", false), "prospect");
  assert.equal(accountStatus("client", "contract", true), "contract");
});

test("first reply = account: the Upwork reply (Tom Rose's path, reply filed under his account) closes the hunt as converted under THAT account", async () => {
  const id = await hunt("01", "Upwork client · United States");
  const p = (await api(tok, "POST", "/rest/people?upsert=true", { fullName: "Tom Rose" })).body.data.createPerson;
  const ro = (await api(tok, "POST", "/rest/accounts?upsert=true", { personId: p.id, kind: "prospect", stage: "prospect: replied on Upwork", origin: "upwork" })).body.data.createAccount;
  assert.equal((await accountsRow("Tom Rose")).view, "hunts", "before the reply a prospect account is a Hunts row");
  const r = await api(tok, "POST", "/rest/replies", { itemId: id, accountId: ro.id, channel: "upwork", body: "View your message and send a reply.", receivedAt: "2026-11-25T18:12:04Z", providerId: "tom-1" });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.deepEqual(await state(id), { stage: "converted", account_id: ro.id, kind: "warm_prospect", connected: true, via: "reply" });
  const row = await accountsRow("Tom Rose");
  assert.equal(row.view, "accounts");
  assert.equal(row.status, "converted");
  assert.equal(row.relationship, "warm_prospect", "the relationship stays Twenty's word (0042 stores warm_prospect): Connected is its own fact");
  assert.equal(row.connected.at, "2026-11-25T18:12:04Z");
  const rows = (await api(null, "GET", "/api/accounts?workspace=owner")).body.rows;
  assert.equal(rows.filter((x: any) => x.itemId === id).length, 0, "the closed hunt is not a second row");
  const feed = await asOwner(async tx => (await tx.query("select count(*)::int as n from feed_rows where id = $1", [id])).rows[0].n);
  assert.equal(feed, 0, "a converted hunt leaves the hunt feed");
  const ev = await asOwner(async tx => (await tx.query("select type from events where item_id = $1 and type = 'item.converted'", [id])).rows);
  assert.equal(ev.length, 1);
});

test("a reply on a hunt with no person makes the prospect account from the hunt's own name", async () => {
  const id = await hunt("02", "Shopify replatform");
  await api(tok, "POST", "/rest/replies", { itemId: id, channel: "email", body: "yes, send it", receivedAt: "2026-11-21T20:00:00Z", providerId: "r-2" });
  const s = await state(id);
  assert.equal(s.stage, "converted"); assert.equal(s.kind, "warm_prospect"); assert.equal(s.connected, true);
  assert.equal((await accountsRow("Shopify replatform")).view, "accounts");
});

test("a no, an unsubscribe, a bounce or a bare booking does not connect", async () => {
  for (const [n, outcome] of [["03", "negative"], ["04", "unsubscribe"], ["05", "bounce"], ["06", "booked"]]) {
    const id = await hunt(n, `Hunt ${outcome}`);
    await api(tok, "POST", "/rest/replies", { itemId: id, channel: "email", body: "no thanks", receivedAt: "2026-11-21T20:00:00Z", providerId: `r-${n}`, outcome });
    assert.notEqual((await state(id)).stage, "converted", outcome);
  }
});

test("a reply_status flip alone waits for the reply row (its outcome decides: a no never accounts)", async () => {
  const id = await hunt("07", "Fact only");
  const r = await api(tok, "POST", "/rest/events", { kind: "reply_received", at: "2026-12-04T10:00:00Z", itemRef: { itemId: id }, proof: { message_id: "m-7" } });
  assert.ok([200, 201].includes(r.status), JSON.stringify(r.body));
  assert.equal((await state(id)).stage, "replied");
  await api(tok, "POST", "/rest/replies", { itemId: id, channel: "upwork", body: "Sounds good", receivedAt: "2026-12-04T10:00:00Z", providerId: "m-7" });
  assert.equal((await state(id)).stage, "converted");
});

test("a held call connects the account (Resul: no reply text, two calls held) and closes his open hunts; a cancelled booking does not", async () => {
  const [held, cancelled, leadId] = await asOwner(async tx => {
    const mk = async (name: string) => {
      const p = (await tx.query("insert into people (workspace_id, full_name) values ($1, $2) returning id", [ws, name])).rows[0].id;
      return [p, (await tx.query("insert into accounts (workspace_id, person_id, kind, stage) values ($1, $2, 'prospect', 'prospect: draft') returning id", [ws, p])).rows[0].id];
    };
    const [rp, resul] = await mk("Resul"), [, other] = await mk("Cancelled Carl");
    return [resul, other, rp];
  });
  const id = await hunt("08", "SameDay Pack");
  await asOwner(tx => tx.query("update leads set person_id = $2 where id = $1", [id, leadId]));
  await asOwner(async tx => {
    await tx.query(`insert into events (workspace_id, account_id, type, actor, data) values ($1, $2, 'booking.booking_cancelled', '{"name":"t"}', '{"status":"cancelled"}')`, [ws, cancelled]);
    await tx.query(`insert into events (workspace_id, account_id, type, actor, data) values ($1, $2, 'booking.meeting_ended', '{"name":"t"}', '{"status":"no_show"}')`, [ws, cancelled]);
    await tx.query(`insert into events (workspace_id, account_id, type, actor, data) values ($1, $2, 'call.held', '{"name":"t"}', '{"channel":"upwork"}')`, [ws, held]);
  });
  const r = await accountsRow("Resul");
  assert.equal(r.view, "accounts"); assert.equal(r.status, "converted"); assert.equal(r.connected.via, "held_call");
  assert.deepEqual(await state(id), { stage: "converted", account_id: held, kind: "warm_prospect", connected: true, via: "held_call" });
  assert.equal((await accountsRow("Cancelled Carl")).view, "hunts", "a cancelled booking or a no-show is not a call held");
  await asOwner(tx => tx.query(`insert into events (workspace_id, account_id, type, actor, data) values ($1, $2, 'booking.meeting_ended', '{"name":"t"}', '{"status":"ended"}')`, [ws, cancelled]));
  assert.equal((await accountsRow("Cancelled Carl")).view, "accounts", "Cal.com MEETING_ENDED (booking-intake) is a call held");
});

test("Twenty's kind sync rewriting accounts.kind never un-accounts a connected person", async () => {
  await asOwner(tx => tx.query("update accounts set kind = 'prospect' where person_id = (select id from people where full_name = 'Tom Rose')"));
  assert.equal((await accountsRow("Tom Rose")).view, "accounts");
});
