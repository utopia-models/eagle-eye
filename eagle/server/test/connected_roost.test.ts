// the owner card 12-04 (HubSpot "Connected"): a REPLY or a HELD CALL moves the person to Roosts and closes the hunt as 'roosted'
// (migration 0041: triggers on replies and events; fleet#8028 Tom Rose, fleet#8025 Resul).
import { resetDb, pool, token, api, asOwner, item } from "./helpers.ts";
import { test, before, after } from "node:test";
import assert from "node:assert/strict";

const { viewOf, roostStatus } = await import("../src/roosts.ts");

let tok: string, ws: string;
before(async () => {
  await resetDb(); tok = await token();
  ws = await asOwner(async tx => (await tx.query("select id from workspaces where slug = 'owner'")).rows[0].id);
});
after(() => pool.end());

const hunt = async (n: string, target: string) =>
  (await api(tok, "POST", "/rest/huntItems?upsert=true", item({ externalId: `~02100000000000000000${n}`, target }))).body.data.createHuntItem.id as string;
const state = (id: string) => asOwner(async tx => (await tx.query(
  `select i.stage, i.roost_id, r.kind, r.connected_at is not null as connected, r.connected_via as via
     from hunt_items i left join roosts r on r.id = i.roost_id where i.id = $1`, [id])).rows[0]);
const roostsRow = async (name: string) => (await api(null, "GET", "/api/roosts?workspace=owner")).body.rows.find((r: any) => r.name === name);

test("view: a connected prospect is a Roost and reads 'roosted'; an unconnected prospect stays in Hunts; a client keeps its status", () => {
  assert.equal(viewOf("prospect"), "hunts");
  assert.equal(viewOf("prospect", true), "roosts");
  assert.equal(roostStatus("prospect", "prospect: replied on Upwork", true), "roosted");
  assert.equal(roostStatus("prospect", "prospect: replied on Upwork", false), "prospect");
  assert.equal(roostStatus("client", "contract", true), "contract");
});

test("first reply = roost: the Upwork reply (Tom Rose's path, reply filed under his roost) closes the hunt as roosted under THAT roost", async () => {
  const id = await hunt("01", "Upwork client · United States");
  const p = (await api(tok, "POST", "/rest/people?upsert=true", { fullName: "Tom Rose" })).body.data.createPerson;
  const ro = (await api(tok, "POST", "/rest/roosts?upsert=true", { personId: p.id, kind: "prospect", stage: "prospect: replied on Upwork", origin: "upwork" })).body.data.createRoost;
  assert.equal((await roostsRow("Tom Rose")).view, "hunts", "before the reply a prospect roost is a Hunts row");
  const r = await api(tok, "POST", "/rest/replies", { itemId: id, roostId: ro.id, channel: "upwork", body: "View your message and send a reply.", receivedAt: "2026-11-25T18:12:04Z", providerId: "tom-1" });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.deepEqual(await state(id), { stage: "roosted", roost_id: ro.id, kind: "warm_prospect", connected: true, via: "reply" });
  const row = await roostsRow("Tom Rose");
  assert.equal(row.view, "roosts");
  assert.equal(row.status, "roosted");
  assert.equal(row.relationship, "warm_prospect", "the relationship stays Twenty's word (0042 stores warm_prospect): Connected is its own fact");
  assert.equal(row.connected.at, "2026-11-25T18:12:04Z");
  const rows = (await api(null, "GET", "/api/roosts?workspace=owner")).body.rows;
  assert.equal(rows.filter((x: any) => x.itemId === id).length, 0, "the closed hunt is not a second row");
  const feed = await asOwner(async tx => (await tx.query("select count(*)::int as n from feed_rows where id = $1", [id])).rows[0].n);
  assert.equal(feed, 0, "a roosted hunt leaves the hunt feed");
  const ev = await asOwner(async tx => (await tx.query("select type from events where item_id = $1 and type = 'item.roosted'", [id])).rows);
  assert.equal(ev.length, 1);
});

test("a reply on a hunt with no person makes the prospect roost from the hunt's own name", async () => {
  const id = await hunt("02", "Shopify replatform");
  await api(tok, "POST", "/rest/replies", { itemId: id, channel: "email", body: "yes, send it", receivedAt: "2026-11-21T20:00:00Z", providerId: "r-2" });
  const s = await state(id);
  assert.equal(s.stage, "roosted"); assert.equal(s.kind, "warm_prospect"); assert.equal(s.connected, true);
  assert.equal((await roostsRow("Shopify replatform")).view, "roosts");
});

test("a no, an unsubscribe, a bounce or a bare booking does not connect", async () => {
  for (const [n, outcome] of [["03", "negative"], ["04", "unsubscribe"], ["05", "bounce"], ["06", "booked"]]) {
    const id = await hunt(n, `Hunt ${outcome}`);
    await api(tok, "POST", "/rest/replies", { itemId: id, channel: "email", body: "no thanks", receivedAt: "2026-11-21T20:00:00Z", providerId: `r-${n}`, outcome });
    assert.notEqual((await state(id)).stage, "roosted", outcome);
  }
});

test("a reply_status flip alone waits for the reply row (its outcome decides: a no never roosts)", async () => {
  const id = await hunt("07", "Fact only");
  const r = await api(tok, "POST", "/rest/events", { kind: "reply_received", at: "2026-12-04T10:00:00Z", itemRef: { itemId: id }, proof: { message_id: "m-7" } });
  assert.ok([200, 201].includes(r.status), JSON.stringify(r.body));
  assert.equal((await state(id)).stage, "replied");
  await api(tok, "POST", "/rest/replies", { itemId: id, channel: "upwork", body: "Sounds good", receivedAt: "2026-12-04T10:00:00Z", providerId: "m-7" });
  assert.equal((await state(id)).stage, "roosted");
});

test("a held call connects the roost (Resul: no reply text, two calls held) and closes his open hunts; a cancelled booking does not", async () => {
  const [held, cancelled, huntId] = await asOwner(async tx => {
    const mk = async (name: string) => {
      const p = (await tx.query("insert into people (workspace_id, full_name) values ($1, $2) returning id", [ws, name])).rows[0].id;
      return [p, (await tx.query("insert into roosts (workspace_id, person_id, kind, stage) values ($1, $2, 'prospect', 'prospect: draft') returning id", [ws, p])).rows[0].id];
    };
    const [rp, resul] = await mk("Resul"), [, other] = await mk("Cancelled Carl");
    return [resul, other, rp];
  });
  const id = await hunt("08", "SameDay Pack");
  await asOwner(tx => tx.query("update hunt_items set person_id = $2 where id = $1", [id, huntId]));
  await asOwner(async tx => {
    await tx.query(`insert into events (workspace_id, roost_id, type, actor, data) values ($1, $2, 'booking.booking_cancelled', '{"name":"t"}', '{"status":"cancelled"}')`, [ws, cancelled]);
    await tx.query(`insert into events (workspace_id, roost_id, type, actor, data) values ($1, $2, 'booking.meeting_ended', '{"name":"t"}', '{"status":"no_show"}')`, [ws, cancelled]);
    await tx.query(`insert into events (workspace_id, roost_id, type, actor, data) values ($1, $2, 'call.held', '{"name":"t"}', '{"channel":"upwork"}')`, [ws, held]);
  });
  const r = await roostsRow("Resul");
  assert.equal(r.view, "roosts"); assert.equal(r.status, "roosted"); assert.equal(r.connected.via, "held_call");
  assert.deepEqual(await state(id), { stage: "roosted", roost_id: held, kind: "warm_prospect", connected: true, via: "held_call" });
  assert.equal((await roostsRow("Cancelled Carl")).view, "hunts", "a cancelled booking or a no-show is not a call held");
  await asOwner(tx => tx.query(`insert into events (workspace_id, roost_id, type, actor, data) values ($1, $2, 'booking.meeting_ended', '{"name":"t"}', '{"status":"ended"}')`, [ws, cancelled]));
  assert.equal((await roostsRow("Cancelled Carl")).view, "roosts", "Cal.com MEETING_ENDED (booking-intake) is a call held");
});

test("Twenty's kind sync rewriting roosts.kind never un-roosts a connected person", async () => {
  await asOwner(tx => tx.query("update roosts set kind = 'prospect' where person_id = (select id from people where full_name = 'Tom Rose')"));
  assert.equal((await roostsRow("Tom Rose")).view, "roosts");
});
