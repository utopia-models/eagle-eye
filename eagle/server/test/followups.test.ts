import { resetDb, pool, token, api, asOwner, item } from "./helpers.ts";
import { test, before, after } from "node:test";
import assert from "node:assert/strict";

const { planFollowups, planAll, stopReason, unscheduled, FOLLOWUPS } = await import("../src/followups.ts");

let tok: string;
before(async () => { await resetDb(); tok = await token(); });
after(() => pool.end());

const DAY = 86_400_000;
const fund = (n: number) => item({ leadSource: "sprint", externalId: `fund:${n}`, target: `Co${n}`, signal: "seed", upwork: undefined,
  funding: { kind: "launch", round: "seed", announcedOn: "2026-11-20", sourceUrl: "https://x.test" } });

async function itemWithHead(n: number, sentAt: string) {
  const it = (await api(tok, "POST", "/rest/leads?upsert=true", fund(n))).body.data.createLead;
  const h = await api(tok, "POST", "/rest/touches?upsert=true", { itemId: it.id, channel: "email", status: "sent", step: "offer", sentAt,
    providerId: `g-${n}`, threadId: `th-${n}`, details: { subject: "s" } });
  assert.equal(h.status, 201, JSON.stringify(h.body));
  return it.id as string;
}
const fuOf = (id: string) => asOwner(async tx => (await tx.query("select step, status, due_at, thread_id, details from touches where item_id = $1 and step like 'fu%' order by due_at", [id])).rows);

test("three follow-ups on days 3, 7 and 14 after the first send, each adding a different new thing", () => {
  assert.deepEqual(FOLLOWUPS.map(f => [f.step, f.day, f.adds]), [["fu_1", 3, "fix"], ["fu_2", 7, "clip"], ["fu_3", 14, "result"]]);
  const sent = new Date("2026-11-21T17:00:00Z");
  const p = planFollowups(sent, sent);
  assert.deepEqual(p.map(x => (x.dueAt.getTime() - sent.getTime()) / DAY), [3, 7, 14]);
  assert.ok(p.every(x => x.status === "queued"));
});

test("a backfill never fires two at once: only the latest overdue one runs now", () => {
  const sent = new Date("2026-11-01T00:00:00Z");
  const p = planFollowups(sent, new Date("2026-11-09T00:00:00Z"));
  assert.deepEqual(p.map(x => x.status), ["cancelled", "queued", "queued"]);
});

test("scan writes the touches in the head's thread once (idempotent) and lists them for pg-boss", async () => {
  const id = await itemWithHead(1, new Date().toISOString());
  assert.equal(await asOwner(tx => planAll(tx)), 1);
  assert.equal(await asOwner(tx => planAll(tx)), 0, "planned prospects are not planned again");
  const fu = await fuOf(id);
  assert.deepEqual(fu.map(t => [t.step, t.status, t.thread_id]), [["fu_1", "queued", "th-1"], ["fu_2", "queued", "th-1"], ["fu_3", "queued", "th-1"]]);
  const todo = await asOwner(tx => unscheduled(tx));
  assert.equal(todo.filter(t => t.slug === "owner").length, 3);
});

test("stop rule: any reply, unsubscribe or bounce cancels; investors stay held", async () => {
  const id = await itemWithHead(2, new Date().toISOString());
  await asOwner(tx => planAll(tx));
  const [t1] = await fuOf(id);
  const tid = (await asOwner(async tx => (await tx.query("select id from touches where item_id = $1 and step = 'fu_1'", [id])).rows[0].id)) as string;
  assert.equal(await asOwner(tx => stopReason(tx, tid)), null, "no reply yet: go");
  await api(tok, "POST", "/rest/replies", { itemId: id, channel: "email", body: "please remove me", receivedAt: new Date().toISOString(), outcome: "unsubscribe", providerId: "r2" });
  assert.match(String(await asOwner(tx => stopReason(tx, tid))), /touch is cancelled/, "the reply trigger already cancelled it");
  assert.equal(t1.status, "queued", "(row read before the reply)");
  const why = await asOwner(async tx => (await tx.query("select details->>'reason' r from touches where id = $1", [tid])).rows[0].r);
  assert.match(why, /reply received \(unsubscribe\)/);

  const b = await itemWithHead(3, new Date().toISOString());
  await asOwner(tx => planAll(tx));
  await asOwner(tx => tx.query("update touches set status = 'bounced' where item_id = $1 and step = 'offer'", [b]));
  const bid = (await asOwner(async tx => (await tx.query("select id from touches where item_id = $1 and step = 'fu_1'", [b])).rows[0].id)) as string;
  assert.equal(await asOwner(tx => stopReason(tx, bid)), "bounce");
});

test("a prospect that already replied gets no follow-ups at all", async () => {
  const id = await itemWithHead(4, new Date().toISOString());
  await api(tok, "POST", "/rest/replies", { itemId: id, channel: "email", body: "yes send it", receivedAt: new Date().toISOString(), providerId: "r4" });
  await asOwner(tx => planAll(tx));
  assert.deepEqual(await fuOf(id), []);
});

test("replies accept outcome bounce", async () => {
  const id = await itemWithHead(5, new Date().toISOString());
  const r = await api(tok, "POST", "/rest/replies", { itemId: id, channel: "email", body: "Delivery failed", receivedAt: new Date().toISOString(), outcome: "bounce", providerId: "r5" });
  assert.equal(r.status, 201, JSON.stringify(r.body));
});

// Part of #11917 (River/Touchmark): replied 11-21, fu_1 still fired 11-24. The reply ingestor files a reply under the person's
// ACCOUNT (item_id null); the stop rule only looked at replies.item_id. An account-only reply must cancel the queued touches.
test("River case: an account-only reply (item_id null) cancels the queued follow-ups on every channel", async () => {
  const id = await itemWithHead(6, "2026-11-21T14:00:00Z");
  const person = (await api(tok, "POST", "/rest/people?upsert=true", { fullName: "River Founder" })).body.data.createPerson;
  await asOwner(tx => tx.query("update leads set person_id = $2 where id = $1", [id, person.id]));
  await asOwner(tx => planAll(tx, new Date("2026-11-21T15:00:00Z")));   // fu_1 queued for 11-24
  const li = (await api(tok, "POST", "/rest/touches?upsert=true", { itemId: id, channel: "linkedin", status: "queued", step: "li_dm", sentAt: "2026-11-21T15:00:00Z", dueAt: "2026-11-24T00:00:00Z", providerId: "li-6" }));
  assert.equal(li.status, 201, JSON.stringify(li.body));
  const queued = () => asOwner(async tx => (await tx.query("select count(*)::int n from touches where item_id = $1 and status = 'queued'", [id])).rows[0].n);
  assert.equal(await queued(), 4);
  const account = (await api(tok, "POST", "/rest/accounts?upsert=true", { personId: person.id, kind: "prospect" })).body.data.createAccount;
  const rp = await api(tok, "POST", "/rest/replies?upsert=true", { accountId: account.id, channel: "email", body: "Interested, tell me more", receivedAt: "2026-11-21T18:00:00Z", providerId: "river-reply" });
  assert.equal(rp.status, 201, JSON.stringify(rp.body));
  assert.equal(await queued(), 0, "the reply trigger cancelled fu_1..3 and the LinkedIn touch");
  const why = await asOwner(async tx => (await tx.query("select details->>'reason' r from touches where item_id = $1 and step = 'fu_1'", [id])).rows[0].r);
  assert.match(why, /reply received/);
});

test("stopReason sees an account-only reply even when the touch was queued after it", async () => {
  const id = await itemWithHead(7, new Date().toISOString());
  const person = (await api(tok, "POST", "/rest/people?upsert=true", { fullName: "Touchmark Founder" })).body.data.createPerson;
  await asOwner(tx => tx.query("update leads set person_id = $2 where id = $1", [id, person.id]));
  const account = (await api(tok, "POST", "/rest/accounts?upsert=true", { personId: person.id, kind: "prospect" })).body.data.createAccount;
  await api(tok, "POST", "/rest/replies?upsert=true", { accountId: account.id, channel: "email", body: "yes", receivedAt: new Date().toISOString(), providerId: "tm-reply" });
  await asOwner(tx => planAll(tx));
  assert.deepEqual(await fuOf(id), [], "no follow-ups planned for a lead that replied via its account");
});
