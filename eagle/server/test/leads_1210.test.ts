// UTO-12691 (the owner's cards 12-10 ~20:25 Cairo): 3 emails + 2 LinkedIn touches over 7 days, a reply on any lane stops every pending
// touch of that person and company, one A/B table with 245 a side and one reader. Dry-run rows only: nothing leaves this database.
import { resetDb, pool, token, api, capi, asOwner, item } from "./helpers.ts";
import { test, before, after } from "node:test";
import assert from "node:assert/strict";

const { planAll, stopReason, CADENCE, FOLLOWUPS, slotsLeft } = await import("../src/followups.ts");

let tok: string, ws: string;
before(async () => {
  await resetDb(); tok = await token();
  ws = await asOwner(async tx => (await tx.query("select id from workspaces where slug = 'owner'")).rows[0].id);
});
after(() => pool.end());

const DAY = 86_400_000;
const q = (sql: string, args: unknown[] = []) => asOwner(async tx => (await tx.query(sql, args)).rows);

/** A funding-lane lead (founder, source funding = the engine's sprint) at a company with a domain, its contact, and the head email. */
async function lead(n: number, name: string, domain: string, sentAt: string, person?: string) {
  const co = (await q("select resolve_company($1, $2, $3) id", [ws, name, domain]))[0].id;
  const pid = person ?? (await q("insert into people (workspace_id, full_name, email, linkedin_url, company_id) values ($1, $2, $3, $4, $5) returning id",
    [ws, `${name} Founder ${n}`, `f${n}@${domain}`, `https://linkedin.com/in/f${n}`, co]))[0].id;
  const it = (await api(tok, "POST", "/rest/leads?upsert=true", item({ leadSource: "sprint", externalId: `fund:${n}`, target: name, signal: "seed", upwork: undefined,
    funding: { kind: "launch", round: "seed", announcedOn: "2026-11-18", sourceUrl: "https://x.test" } }))).body.data.createLead;
  await q("update leads set person_id = $2, company_id = $3 where id = $1", [it.id, pid, co]);
  const h = await api(tok, "POST", "/rest/touches?upsert=true", { itemId: it.id, channel: "email", status: "sent", step: "offer", sentAt,
    providerId: `g-${n}`, threadId: `th-${n}`, details: { subject: "s", dry_run: true } });
  assert.equal(h.status, 201, JSON.stringify(h.body));
  // the LinkedIn steps, as hunt_send.start_sequence queues them from the same cadence (provider id seq:<item>:<step>)
  for (const t of CADENCE.touches.filter(t => t.channel === "linkedin")) {
    const r = await api(tok, "POST", "/rest/touches?upsert=true", { itemId: it.id, channel: "linkedin", status: "queued", step: t.step, sentAt,
      dueAt: new Date(new Date(sentAt).getTime() + t.day * DAY).toISOString(), providerId: `seq:${it.id}:${t.step}`, details: { runner: "nova", day: t.day, dry_run: true } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
  }
  return { id: it.id as string, person: pid as string, company: co as string };
}
const touchesOf = (id: string) => q("select step, channel, status, due_at, sent_at, details->>'reason' reason from touches where item_id = $1 order by coalesce(due_at, sent_at), step", [id]);

test("cadence: 3 emails + 2 LinkedIn over 7 days, nothing after day 7", () => {
  assert.deepEqual(CADENCE.touches.map(t => [t.step, t.day, t.channel]),
    [["first", 0, "email"], ["li_connect", 1, "linkedin"], ["fu_1", 3, "email"], ["li_dm", 5, "linkedin"], ["fu_2", 7, "email"]]);
  assert.deepEqual(FOLLOWUPS.map(f => [f.step, f.day]), [["fu_1", 3], ["fu_2", 7]]);
  assert.ok(CADENCE.touches.every(t => t.day <= 7));
});

test("a test contact gets 5 touches in 7 days (3 email, 2 LinkedIn) and no sixth", async () => {
  const sent = "2026-12-10T10:00:00Z";
  const L = await lead(1, "Testco", "testco.dev", sent);
  await asOwner(tx => planAll(tx, new Date(sent)));
  const ts = await touchesOf(L.id);
  assert.equal(ts.length, 5, JSON.stringify(ts));
  assert.equal(ts.filter(t => t.channel === "email").length, 3);
  assert.equal(ts.filter(t => t.channel === "linkedin").length, 2);
  assert.ok(ts.every(t => t.status === "sent" || t.status === "queued"));
  const days = ts.map(t => ((t.due_at ?? t.sent_at) as Date).getTime() - new Date(sent).getTime()).map(ms => ms / DAY);
  assert.deepEqual(days, [0, 1, 3, 5, 7]);
  await asOwner(tx => planAll(tx, new Date("2026-12-20T00:00:00Z")));
  assert.equal((await touchesOf(L.id)).length, 5, "re-scan adds nothing: the cadence stops at day 7");
});

// The measured failure: River and Touchmark replied positive on 11-21 and were still sent fu_1 on 11-24.
test("replay River and Touchmark: a reply on any lane cancels every pending touch for that person and company; no fu_1 after it", async () => {
  const river = await lead(2, "River", "meetriver.com", "2026-11-21T09:00:00Z");
  const tm = await lead(3, "Touchmark", "touchmark.ai", "2026-11-21T09:00:00Z");
  // (a second contact at the same company is the same lead row since 0073: one row per company, so there is no tm2)
  await asOwner(tx => planAll(tx, new Date("2026-11-21T15:00:00Z")));
  for (const L of [river, tm]) assert.equal((await touchesOf(L.id)).filter(t => t.status === "queued").length, 4, "fu_1, fu_2, li_connect, li_dm queued");

  // River replies by email, filed under its account (item_id null), as the ingestor does
  const account = (await api(tok, "POST", "/rest/accounts?upsert=true", { personId: river.person, kind: "prospect" })).body.data.createAccount;
  assert.equal((await api(tok, "POST", "/rest/replies?upsert=true", { accountId: account.id, channel: "email", body: "Yes, send the walkthrough", outcome: "positive",
    receivedAt: "2026-11-21T18:00:00Z", providerId: "river-1121" })).status, 201);
  // Touchmark replies on LinkedIn (another lane), on the first contact's item
  assert.equal((await api(tok, "POST", "/rest/replies?upsert=true", { itemId: tm.id, channel: "linkedin", body: "Interested", outcome: "positive",
    receivedAt: "2026-11-21T19:00:00Z", providerId: "tm-1121" })).status, 201);

  for (const L of [river, tm]) {
    const ts = await touchesOf(L.id);
    assert.equal(ts.filter(t => t.status === "queued").length, 0, JSON.stringify(ts));
    const fu1 = ts.find(t => t.step === "fu_1")!;
    assert.equal(fu1.status, "cancelled");
    assert.match(fu1.reason, /reply received \(positive\)/);
  }
  // the send-time stop rule and the planner read the same replies (nothing re-plans on 11-24)
  await asOwner(tx => planAll(tx, new Date("2026-11-24T09:00:00Z")));
  const fuId = (await q("select id from touches where item_id = $1 and step = 'fu_1'", [tm.id]))[0].id;
  assert.match(String(await asOwner(tx => stopReason(tx, fuId))), /touch is cancelled/);
  assert.equal((await q("select count(*)::int n from touches where item_id = any($1) and step = 'fu_1' and status = 'sent'", [[river.id, tm.id]]))[0].n, 0);
});

test("an Upwork message reply stops that person's pending touches too", async () => {
  const L = await lead(5, "Upco", "upco.io", new Date().toISOString());
  await asOwner(tx => planAll(tx));
  const account = (await api(tok, "POST", "/rest/accounts?upsert=true", { personId: L.person, kind: "prospect" })).body.data.createAccount;
  await api(tok, "POST", "/rest/replies?upsert=true", { accountId: account.id, channel: "upwork", body: "Let's talk", receivedAt: new Date().toISOString(), providerId: "up-5" });
  assert.equal((await touchesOf(L.id)).filter(t => t.status === "queued").length, 0);
});

test("a name-only company (an Upwork job title) is not a company: a reply there stops only its own lead", async () => {
  const a = (await api(tok, "POST", "/rest/leads?upsert=true", item({ externalId: "~a1", target: "Shopify replatform" }))).body.data.createLead;
  const b = (await api(tok, "POST", "/rest/leads?upsert=true", item({ externalId: "~b1", target: "Shopify replatform" }))).body.data.createLead;
  const [ca, cb] = (await q("select company_id from leads where id = any($1) order by id", [[a.id, b.id]])).map(r => r.company_id);
  assert.equal(ca, cb, "0056 gave both the same name-only company");
  await api(tok, "POST", "/rest/touches?upsert=true", { itemId: b.id, channel: "upwork", status: "queued", step: "proposal", sentAt: new Date().toISOString(), providerId: "up-b1" });
  await api(tok, "POST", "/rest/replies?upsert=true", { itemId: a.id, channel: "upwork", body: "hi", receivedAt: new Date().toISOString(), providerId: "up-a1r" });
  assert.equal((await q("select status from touches where item_id = $1", [b.id]))[0].status, "queued");
});

test("A/B: one table, random at first touch, 245 a side, then full; one reader reproduces the counts", async () => {
  const exp = "demo-test";
  const ids: string[] = (await q(`insert into leads (workspace_id, lead_source_id, lead_source, external_id, target, signal, signal_at)
      select $1, t.id, 'upwork', 'ab-' || g, 'AB lead ' || g, 'test', now() from lead_sources t, generate_series(1, 500) g
       where t.workspace_id = $1 and t.key = 'upwork' returning id`, [ws])).map(r => r.id);
  assert.equal(ids.length, 500);
  const arms: (string | null)[] = [];
  for (const id of ids) {
    const r = await capi(tok, "POST", "/api/ab/arm", { itemId: id, experiment: exp });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    arms.push(r.body.arm);
  }
  assert.equal(arms.filter(a => a === "demo").length, 245);
  assert.equal(arms.filter(a => a === "plain").length, 245);
  assert.equal(arms.filter(a => a === null).length, 10, "both sides full: no more assignments");
  assert.equal((await capi(tok, "POST", "/api/ab/arm", { itemId: ids[0], experiment: exp })).body.arm, arms[0], "a lead keeps its arm");
  assert.ok(arms.slice(0, 50).includes("demo") && arms.slice(0, 50).includes("plain"), "drawn at random, not in blocks");

  // first touches (dry-run) and replies
  for (const [k, id] of ids.slice(0, 300).entries())
    await q(`insert into touches (workspace_id, item_id, channel, status, step, sent_at, provider_id, details) values ($1, $2, 'upwork', 'sent', 'proposal', now(), $3, '{"dry_run":true}')`, [ws, id, `ab-p-${k}`]);
  const outcomes = ["positive", "booked", "negative", "bounce"];
  for (const [k, id] of ids.slice(0, 40).entries())
    await q(`insert into replies (workspace_id, item_id, channel, body, received_at, outcome, provider_id) values ($1, $2, 'upwork', 'r', now() + interval '1 minute', $3, $4)`,
      [ws, id, outcomes[k % 4], `ab-r-${k}`]);

  const read = (await capi(tok, "GET", `/api/ab?experiment=${exp}`)).body;
  // an independent count over the raw rows
  const exp_ = (arm: string) => {
    const mine = ids.map((id, k) => ({ id, k, arm: arms[k] })).filter(x => x.arm === arm);
    return { assigned: mine.length, sent: mine.filter(x => x.k < 300).length, replied: mine.filter(x => x.k < 40 && x.k % 4 !== 3).length,
      positive: mine.filter(x => x.k < 40 && x.k % 4 === 0).length, booked: mine.filter(x => x.k < 40 && x.k % 4 === 1).length };
  };
  for (const arm of ["demo", "plain"]) {
    const r = read.arms.find((x: any) => x.arm === arm);
    assert.deepEqual({ assigned: r.assigned, sent: r.sent, replied: r.replied, positive: r.positive, booked: r.booked }, exp_(arm), arm);
    assert.equal(r.per_arm, 245); assert.equal(r.is_full, true);
  }
});

test("sender limits: 25 emails per mailbox per day (Smartlead), then the follow-up waits", async () => {
  const L = await lead(6, "Capco", "capco.dev", new Date(Date.now() - 4 * DAY).toISOString());
  await asOwner(tx => planAll(tx));
  const fu = (await q("select id from touches where item_id = $1 and step = 'fu_1'", [L.id]))[0].id;
  const before = await asOwner(tx => slotsLeft(tx, fu));
  assert.equal(typeof before, "number");
  const used = 25 - (before as number);
  for (let k = 0; k < 25 - used; k++)
    await q(`insert into touches (workspace_id, item_id, channel, status, step, sent_at, provider_id, details) values ($1, $2, 'email', 'sent', 'cap', now() - interval '1 hour', $3, '{"dry_run":true}')`, [ws, L.id, `cap-${k}`]);
  assert.equal(await asOwner(tx => slotsLeft(tx, fu)), 0);
  const lim = (await q("select per_day, per_week from send_limits where workspace_id = $1 order by channel", [ws]));
  assert.deepEqual(lim.map(r => [r.per_day, r.per_week]), [[25, null], [15, 70]]);
});
