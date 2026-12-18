// UTO-13003: Eagle Eye reads deals from Twenty (the single source of truth); the Postgres deals table is gone.
// Isolated: a throwaway eagleeye_test database, a fake Twenty (setDealSource / an in-process fetcher), no profiles or ledger of the real fleet.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHmac } from "node:crypto";
process.env.FLEET_CONTACTS_PROFILES = mkdtempSync(join(tmpdir(), "u13003-profiles-"));   // no real contact profiles are read
process.env.CONTACTS_HOLD_DIRECTORY = join(process.env.FLEET_CONTACTS_PROFILES, "none.json");
process.env.FLEET_LEDGER_DB = "u13003_no_ledger";                                         // the money ledger is unreadable: values come from Twenty only
process.env.TWENTY_INFISICAL = "0";
process.env.TWENTY_WEBHOOK_SECRET = "test-secret-13003";
const { resetDb, pool, token, api, asOwner } = await import("./helpers.ts");
import { test, before, after } from "node:test";
import assert from "node:assert/strict";

const T = await import("../src/twenty_deals.ts");
const { attachTwentyDeals } = await import("../src/accounts.ts");
const { portfolioFrom, valueOf } = await import("../src/portfolio.ts");
const { drain, toTwentyDeal, twentyStage } = await import("../src/deals_to_twenty.ts");

const COREY = "919a69d8-26ce-4cd5-8d5c-068d6e917f99", MOHAMED = "2c1e5a8e-0000-4000-8000-00000000a0a0", TOM = "3d2f6b9f-0000-4000-8000-00000000b0b0";
let twenty: any[] = [];
const deal = (o: any) => ({ updatedAt: "2026-12-10T10:00:00Z", deletedAt: null, kind: "contract", source: "manual", status: null, ...o });
const TWENTY_BOOK = () => [
  deal({ id: "d-corey-cost", personId: COREY, name: "Corey: at-cost build", stage: "active", amountCents: 831 }),
  deal({ id: "d-corey-lost", personId: COREY, name: "Corey: $250 package", stage: "lost", amountCents: 25000 }),
  deal({ id: "d-mohamed-2", personId: MOHAMED, name: "Mohamed: repeat order", stage: "paid", amountCents: "20000" }),
  deal({ id: "d-tom", personId: TOM, name: "Tom Rose: pilot", stage: "proposal", amountCents: null }),
];

let tok: string;
before(async () => {
  await resetDb(); tok = await token();
  twenty = TWENTY_BOOK();
  T.setDealSource(async () => twenty);
  for (const [name, tid] of [["Corey Thomas", COREY], ["Mohamed", MOHAMED], ["Tom Rose", TOM]] as const) {
    const p = (await api(tok, "POST", "/rest/people?upsert=true", { fullName: name, twentyId: tid })).body.data.createPerson;
    const a = await api(tok, "POST", "/rest/accounts?upsert=true", { personId: p.id, kind: name === "Tom Rose" ? "prospect" : "client", origin: "direct" });
    assert.equal(a.status, 201, JSON.stringify(a.body));
  }
});
after(() => { T.dealCache.stop(); return pool.end(); });

test("Twenty's webhook signature: HMAC-SHA256 of '<timestamp>:<body>', hex, constant-time; anything else is refused", () => {
  const body = JSON.stringify({ eventName: "deal.updated", record: { id: "x" } }), ts = "1797000000000";
  const sig = createHmac("sha256", "s").update(`${ts}:${body}`).digest("hex");
  assert.equal(T.verifySignature("s", ts, body, sig), true);
  assert.equal(T.verifySignature("s", ts, body + " ", sig), false);
  assert.equal(T.verifySignature("s", "1797000000001", body, sig), false);
  assert.equal(T.verifySignature("s", ts, body, undefined), false);
  assert.equal(T.verifySignature("", ts, body, sig), false);
  assert.deepEqual(T.parseWebhook({ event: "deal.created", data: { id: "a" } }), ["deal.created", { id: "a" }]);   // the documented shape
  assert.deepEqual(T.parseWebhook({ eventName: "deal.deleted", record: { id: "b" } }), ["deal.deleted", { id: "b" }]);
});

test("the cache: keyed by Twenty deal id; a webhook upserts or drops one deal; a failed full read keeps the last good cache", async () => {
  let fail = false;
  const c = new T.DealCache(async () => { if (fail) throw new Error("twenty down"); return TWENTY_BOOK(); });
  assert.equal((await c.all()).length, 4);
  assert.equal(c.apply("deal.updated", { id: "d-tom", personId: TOM, name: "Tom", stage: "proposal", amountCents: 500 }), true);
  assert.equal(c.deals.get("d-tom")!.amountCents, 500);
  assert.equal(c.apply("deal.deleted", { id: "d-tom" }), true);
  assert.equal(c.deals.has("d-tom"), false);
  assert.equal(c.apply("person.updated", { id: "p" }), false);
  fail = true; await c.refresh();
  assert.equal(c.deals.size, 3, "stale beats empty");
  assert.match(c.lastError!, /twenty down/);
  assert.equal(T.REFRESH_MS, 5 * 60_000);
});

test("a person's deals: lost ones left out; a priced Twenty deal is the value, the ledger is not added on top", () => {
  const ds = T.dealsForPerson([...TWENTY_BOOK()].map(r => T.fromTwenty(r)!), COREY);
  assert.deepEqual(ds.map(d => [d.title, d.amountCents]), [["Corey: at-cost build", 831]]);
  // Corey's $8.31 is both a Twenty deal and a Stripe payment in the ledger: counted once
  assert.deepEqual(valueOf({ id: "c", kind: "account", name: "Corey", type: "client", deals: ds, crm: { money: { paid: 8.31, owed: null } } }), { usd: 8.31, source: "deal" });
});

test("/api/portfolio values come from Twenty deals: Corey 8.31 at cost, Mohamed 200 repeat, Tom Rose unpriced; Corey's lost $250 not counted", async () => {
  const r = await api(null, "GET", "/api/portfolio?workspace=owner");
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const by = Object.fromEntries(r.body.accounts.map((a: any) => [a.name, a]));
  assert.equal(by["Corey Thomas"].valueUsd, 8.31);
  assert.equal(by["Corey Thomas"].valueSource, "deal");
  assert.equal(by["Mohamed"].valueUsd, 200);
  assert.equal(by["Mohamed"].valueSource, "deal");
  assert.equal(by["Tom Rose"].valueUsd, null);
  assert.equal(by["Tom Rose"].valueSource, null);
  const acc = (await api(null, "GET", "/api/accounts?workspace=owner")).body.rows.find((x: any) => x.name === "Corey Thomas");
  assert.deepEqual(acc.deals.map((d: any) => d.title), ["Corey: at-cost build"], "the lost $250 deal is not on the account");
});

test("a signed Twenty webhook moves the value at once; an unsigned one changes nothing", async () => {
  const send = (payload: any, secret = "test-secret-13003") => {
    const body = JSON.stringify(payload), ts = String(Date.now());
    return fetchHook(body, ts, createHmac("sha256", secret).update(`${ts}:${body}`).digest("hex"));
  };
  const bad = await send({ eventName: "deal.updated", record: { id: "d-mohamed-2", personId: MOHAMED, name: "x", stage: "paid", amountCents: 1 } }, "wrong");
  assert.equal(bad.status, 401);
  assert.equal((await api(null, "POST", "/api/twenty/webhook", { eventName: "deal.deleted", record: { id: "d-mohamed-2" } })).status, 401, "unsigned");
  assert.equal(T.dealCache.deals.get("d-mohamed-2")!.amountCents, 20000, "a refused webhook changes nothing");
  const ok = await send({ eventName: "deal.updated", record: { id: "d-mohamed-2", personId: MOHAMED, name: "Mohamed: repeat order", stage: "paid", amountCents: 30000 } });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.applied, true);
  let by = Object.fromEntries((await api(null, "GET", "/api/portfolio?workspace=owner")).body.accounts.map((a: any) => [a.name, a.valueUsd]));
  assert.equal(by["Mohamed"], 300);
  await send({ event: "deal.updated", data: { id: "d-tom", personId: TOM, name: "Tom Rose: pilot", stage: "lost", amountCents: 9900 } });
  by = Object.fromEntries((await api(null, "GET", "/api/portfolio?workspace=owner")).body.accounts.map((a: any) => [a.name, a.valueUsd]));
  assert.equal(by["Tom Rose"], null, "a deal moved to lost is never counted");
});

async function fetchHook(body: string, ts: string, sig: string) {
  const { app } = await import("./helpers.ts");
  const res = await app.request("/api/twenty/webhook", { method: "POST", headers: { "content-type": "application/json", "x-twenty-webhook-timestamp": ts, "x-twenty-webhook-signature": sig }, body });
  return { status: res.status, body: await res.json().catch(() => null) as any };
}

test("the Postgres deals table is gone: job applications live in job_applications (no amount), deal_rows still lists the pipelines", async () => {
  const q = async (sql: string) => (await pool.query(sql)).rows;
  assert.deepEqual(await q("select to_regclass('public.deals') as t"), [{ t: null }]);
  assert.equal((await q("select to_regclass('public.job_applications')::text as t"))[0].t, "job_applications");
  assert.deepEqual(await q("select 1 from information_schema.columns where table_name = 'job_applications' and column_name = 'amount_cents'"), []);
  assert.deepEqual(await q("select 1 from deal_rows where origin = 'deal'"), []);
  const r = await api(null, "GET", "/api/accounts?workspace=owner");
  assert.ok(Array.isArray(r.body.pipelines) && r.body.pipelines.length > 0);
});

test("deals-to-twenty: an Eagle-only deal is written to Twenty once (externalId eagle-deal:<id>) with its history, then deleted here", async () => {
  const calls: any[] = [];
  const store = new Map<string, any>();
  const fake = async (method: string, path: string, body?: any) => {
    calls.push([method, path.split("?")[0]]);
    if (method === "GET") { const x = decodeURIComponent(path).match(/externalId\[eq\]:"([^"]+)"/)![1]; return { data: { deals: store.has(x) ? [store.get(x)] : [] } }; }
    const rec = { id: "tw-" + store.size, ...body }; store.set(body.externalId, rec); return { data: { createDeal: rec } };
  };
  const id = "00000000-0000-7000-8000-0000000000aa";
  await asOwner(async tx => {
    const ws = (await tx.query("select id from workspaces where slug = 'owner'")).rows[0].id;
    const pid = (await tx.query("select id from people where full_name = 'Corey Thomas'")).rows[0].id;
    await tx.query(`insert into deals_pending_twenty (id, workspace_id, pipeline, stage, person_id, source, title, amount_cents) values ($1, $2, 'sales', 'proposal', $3, 'referral', 'Eagle-only proposal', 12345)`, [id, ws, pid]);
    await tx.query(`insert into deal_events_pending_twenty (workspace_id, deal_id, at, stage, kind, source, ref) values ($1, $2, now(), 'proposal', 'proposal sent', 'manual', 'u13003')`, [ws, id]);
    const dry = await drain(tx, fake, true);
    assert.equal(dry.written.length, 1); assert.equal(calls.length, 0, "a dry run writes nothing");
    const r = await drain(tx, fake);
    assert.deepEqual(r.failed, []);
    assert.equal(r.written[0].existed, false);
    const sent = store.get("eagle-deal:" + id);
    assert.equal(sent.personId, COREY); assert.equal(sent.amountCents, 12345); assert.equal(sent.stage, "proposal");
    assert.equal(sent.terms.eagle.events[0].kind, "proposal sent");
    assert.equal((await tx.query("select count(*)::int as n from deals_pending_twenty")).rows[0].n, 0);
    assert.equal((await tx.query("select count(*)::int as n from deal_events_pending_twenty")).rows[0].n, 0);
    // re-run: nothing pending, nothing written twice
    assert.deepEqual((await drain(tx, fake)).written, []);
  });
  assert.equal(twentyStage("won"), "paid"); assert.equal(twentyStage("lost"), "lost"); assert.equal(twentyStage("weird"), "contacted");
  assert.equal(toTwentyDeal({ id: "z", title: "t", stage: "won", pipeline: "sales", amount_cents: null }, null).personId, undefined);
});
