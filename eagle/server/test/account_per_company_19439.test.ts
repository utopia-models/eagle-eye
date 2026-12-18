// UTO-19439 (fleet-8mr.5; the owner 12-14 via Travis: "Is an entire company in accounts?"): accounts are companies (migration 0090). One account per
// company with every contacted person as a contact; the first reply from ANY person converts the company and its whole lead history (builds,
// /for pages, campaign touches, replies, timeline) comes with it; existing person-accounts of one company merge into one.
import { resetDb, pool, token, asOwner } from "./helpers.ts";
import { test, before, after } from "node:test";
import assert from "node:assert/strict";

const { app } = await import("./helpers.ts");
let tok: string, ws: string;
before(async () => {
  await resetDb(); tok = await token();
  ws = await asOwner(async tx => (await tx.query("select id from workspaces where slug = 'owner'")).rows[0].id);
});
after(() => pool.end());

const q = (sql: string, args: unknown[] = []) => asOwner(async tx => (await tx.query(sql, args)).rows);
const company = async (name: string) => (await q("insert into companies (workspace_id, name) values ($1, $2) returning id", [ws, name]))[0].id as string;
const person = async (co: string | null, name: string, email: string, twenty?: string) =>
  (await q("insert into people (workspace_id, company_id, full_name, email, twenty_id) values ($1,$2,$3,$4,$5) returning id", [ws, co, name, email, twenty ?? null]))[0].id as string;
const lead = async (co: string, p: string | null, src: string, ext: string, target: string) => (await q(
  `insert into leads (workspace_id, lead_source_id, lead_source, external_id, person_id, company_id, target, signal, signal_at, stage)
   values ($1, (select id from lead_sources where workspace_id = $1 and key = $2), $2, $3, $4, $5, $6, 's', now(), 'sent') returning id`,
  [ws, src, ext, p, co, target]))[0].id as string;
const reply = (item: string, at: string, prov: string, sender?: string) =>
  q("insert into replies (workspace_id, item_id, channel, body, received_at, provider_id, sender) values ($1,$2,'email','interested',$3,$4,$5)", [ws, item, at, prov, sender ?? null]);
const accountOf = async (item: string) => (await q("select account_id from leads where id = $1", [item]))[0].account_id as string | null;
const contacts = async (acct: string) => (await q("select person_id, role from account_contacts where account_id = $1 order by role desc", [acct])) as { person_id: string; role: string }[];
const get = async (path: string) => { const r = await app.request(path, { headers: { authorization: `Bearer ${tok}` } }); return { status: r.status, body: await r.json() as any }; };

test("the first reply from any person converts the COMPANY: one account, the company's other leads attached and converted, a second person is a contact", async () => {
  const co = await company("Acme Robotics");
  const ann = await person(co, "Ann Acme", "ann@acme.com"), ben = await person(co, "Ben Acme", "ben@acme.com");
  const l1 = await lead(co, ann, "founder", "acme-1", "Acme Robotics"), l2 = await lead(co, ben, "sprint", "acme-2", "Acme Robotics"),
        l3 = await lead(co, null, "sprint", "acme-3", "Acme Robotics (ML role)");
  await q("insert into touches (workspace_id, item_id, channel, sent_at, status, provider_id) values ($1,$2,'email','2026-12-10T10:00:00Z','sent','t-acme-2'), ($1,$3,'linkedin','2026-12-11T10:00:00Z','sent','t-acme-3')", [ws, l2, l3]);
  await reply(l1, "2026-12-12T09:00:00Z", "r-acme-1");
  const acct = await accountOf(l1);
  assert.ok(acct, "the reply made an account");
  assert.equal(await accountOf(l2), acct, "the company's other person's lead is the same account");
  assert.equal(await accountOf(l3), acct, "the company's other role is the same account");
  assert.deepEqual((await q("select stage from leads where id = any($1) order by stage", [[l1, l2, l3]])).map((r: any) => r.stage), ["converted", "converted", "converted"]);
  const a = (await q("select company_id, person_id, connected_at is not null c from accounts where id = $1", [acct]))[0];
  assert.equal(a.company_id, co); assert.equal(a.person_id, ann); assert.equal(a.c, true);
  assert.equal((await q("select count(*)::int n from touches where account_id = $1", [acct]))[0].n, 2, "the campaign touches of every lead are on the account");
  const cs = await contacts(acct!);
  assert.deepEqual(cs.find(c => c.person_id === ann)?.role, "primary");
  assert.deepEqual(cs.find(c => c.person_id === ben)?.role, "contact", "a person we emailed at the company is a contact before they answer");
  // Ben answers too: still one account, his reply recorded on his contact row
  await reply(l2, "2026-12-13T09:00:00Z", "r-acme-2");
  assert.equal((await q("select count(*)::int n from accounts where company_id = $1 and deleted_at is null", [co]))[0].n, 1);
  assert.ok((await q("select replied_at from account_contacts where account_id = $1 and person_id = $2", [acct, ben]))[0].replied_at);
  // a job-board reply from a third person at the company (0089's rule) lands on the same account as a contact
  await q(`insert into job_applications (workspace_id, pipeline, stage, company_id, source, title, ext_key, lane, contact, opened_at, last_event_at)
           values ($1, 'job_hunt', 'replied', $2, 'test', 'Acme ML engineer', 'acme-ja-1', 'job_board', 'Cy Recruiter <cy@acme.com>', now(), now())`, [ws, co]);
  assert.equal((await q("select count(*)::int n from accounts where company_id = $1 and deleted_at is null", [co]))[0].n, 1, "still one account for Acme");
  const cy = (await q("select id from people where email = 'cy@acme.com'"))[0].id;
  assert.ok((await contacts(acct!)).some(c => c.person_id === cy), "the recruiter is a contact of the company account");
});

test("company campaign team members who were sent a step become contacts (a person row is made for one with an email)", async () => {
  const co = await company("Beta Labs");
  const dee = await person(co, "Dee Beta", "dee@example.org");
  const l1 = await lead(co, dee, "founder", "beta-1", "Beta Labs");
  await q(`insert into company_campaign (company_id, workspace_id, company, for_url, contact, sent_at)
           values ($1, $2, 'Beta Labs', 'https://example.com/for/beta-labs/', $3, '2026-12-09T10:00:00Z')`,
    [co, ws, JSON.stringify({ team: [{ name: "Dee Beta", email: "dee@example.org", primary: true },
      { name: "Eli Beta", email: "eli@example.org", role: "CTO", e1_at: "2026-12-10T10:00:00Z" },
      { name: "Fay Beta", email: "fay@example.org", role: "COO" }] })]);
  await reply(l1, "2026-12-12T09:00:00Z", "r-beta-1");
  const acct = (await accountOf(l1))!;
  const names = (await q("select p.full_name from account_contacts c join people p on p.id = c.person_id where c.account_id = $1 order by 1", [acct])).map((r: any) => r.full_name);
  assert.deepEqual(names, ["Dee Beta", "Eli Beta"], "Fay was never sent anything: not a contact");
});

test("merge: two person-accounts of one company become one (client first); history, contacts and the merged person move; personal accounts stay per person", async () => {
  const co = await company("Gamma Inc");
  const gus = await person(co, "Gus Gamma", "gus@example.net"), hal = await person(co, "Hal Gamma", "hal@example.net"),
        ivy = await person(co, "Ivy Gamma", "ivy@example.net"), jo = await person(co, "Jo Gamma", "jo@example.net");
  const r = await asOwner(async tx => {
    // the state before 0090: one account per person (the company index is lifted for the seed, as the live data was made before it existed)
    await tx.query("drop index accounts_company_uq");
    const mk = async (p: string, kind: string, c: string | null, at: string) => (await tx.query(
      "insert into accounts (workspace_id, person_id, company_id, kind, connected_at, paid_cents) values ($1,$2,$3,$4,$5,$6) returning id", [ws, p, c, kind, at, kind === "client" ? 5000 : null])).rows[0].id as string;
    const aGus = await mk(gus, "warm_prospect", co, "2026-12-01T00:00:00Z"), aHal = await mk(hal, "client", null, "2026-12-05T00:00:00Z");
    const aIvy = await mk(ivy, "friend", co, "2026-12-02T00:00:00Z"), aJo = await mk(jo, "network", co, "2026-12-03T00:00:00Z");
    await tx.query("insert into events (workspace_id, account_id, type, actor, data) values ($1,$2,'note','{}','{}')", [ws, aGus]);
    const res = (await tx.query("select accounts_merge_companies($1, '{\"name\":\"test\"}'::jsonb) r", [ws])).rows[0].r;
    await tx.query(`create unique index accounts_company_uq on accounts (workspace_id, company_id)
                     where company_id is not null and deleted_at is null and kind in ('warm_prospect', 'client')`);
    return { res, aGus, aHal, aIvy, aJo };
  });
  assert.equal(r.res.merged, 1);
  const live = await q("select id, kind, paid_cents::int paid, connected_at from accounts where company_id = $1 and deleted_at is null order by kind", [co]);
  assert.deepEqual(live.map((x: any) => x.id).sort(), [r.aHal, r.aIvy, r.aJo].sort(), "Hal's client account survives; Ivy (friend) and Jo (network) stay their own");
  assert.equal(live.find((x: any) => x.id === r.aHal).paid, 5000);
  assert.equal(new Date(live.find((x: any) => x.id === r.aHal).connected_at).toISOString(), "2026-12-01T00:00:00.000Z", "the earliest connection is kept");
  assert.ok((await q("select deleted_at from accounts where id = $1", [r.aGus]))[0].deleted_at, "Gus's person-account is soft-deleted");
  const page = await get(`/api/v2/accounts/${r.aHal}/company`);
  assert.ok(page.body.timeline.some((e: any) => e.type === "note"), "Gus's (append-only) events read on the company account");
  assert.deepEqual(page.body.merged, [r.aGus]);
  assert.ok((await contacts(r.aHal)).some(c => c.person_id === gus && c.role === "contact"), "Gus is a contact of the company account");
  assert.equal((await q("select count(*)::int n from events where account_id = $1 and type = 'account.merged' and data->>'from' = $2", [r.aHal, r.aGus]))[0].n, 1);
});

test("GET /api/v2/accounts/:id/company: contacts, builds, /for pages, touches by channel, replies and the timeline; any contact's Twenty id resolves to it", async () => {
  const co = await company("Delta Data");
  const kim = await person(co, "Kim Delta", "kim@acme.dev", "tw-kim"), lou = await person(co, "Lou Delta", "lou@acme.dev", "tw-lou");
  const l1 = await lead(co, kim, "founder", "delta-1", "Delta Data"), l2 = await lead(co, lou, "sprint", "delta-2", "Delta Data");
  await q("insert into oneshot_jobs (slug, workspace_id, kind, lead_id, doc, posted_at) values ('delta-data-demo', $1, 'founder', $2, $3, now())",
    [ws, l1, JSON.stringify({ demo_url: "https://example.com/for/delta-data/" })]);
  await q("insert into company_campaign (company_id, workspace_id, company, for_url) values ($1, $2, 'Delta Data', 'https://example.com/for/delta-data/')", [co, ws]);
  await q("insert into touches (workspace_id, item_id, channel, sent_at, status, provider_id) values ($1,$2,'email',now(),'sent','t-d1'), ($1,$2,'email',now(),'sent','t-d2'), ($1,$3,'linkedin',now(),'sent','t-d3')", [ws, l1, l2]);
  await reply(l2, "2026-12-13T09:00:00Z", "r-delta-2", "Lou Delta <lou@acme.dev>");
  const acct = (await accountOf(l1))!;
  assert.equal(await accountOf(l2), acct);
  const { status, body } = await get(`/api/v2/accounts/${acct}/company`);
  assert.equal(status, 200, JSON.stringify(body));
  assert.equal(body.company.name, "Delta Data");
  assert.equal(body.account.primary, "Lou Delta", "the person who replied first is the primary contact");
  assert.deepEqual(body.contacts.map((c: any) => c.name).sort(), ["Kim Delta", "Lou Delta"]);
  assert.deepEqual(body.touches.byChannel, { email: 2, linkedin: 1 });
  assert.equal(body.replies.length, 1);
  assert.equal(body.builds.length, 1); assert.equal(body.builds[0].slug, "delta-data-demo");
  assert.ok(body.forPages.some((p: any) => p.url === "https://example.com/for/delta-data/"));
  assert.ok(body.timeline.some((e: any) => e.type === "item.converted"));
  assert.ok(body.timeline.some((e: any) => e.type === "account.connected"));
  const viaKim = await get(`/api/v2/accounts/tw-kim/company`);
  assert.equal(viaKim.body.account?.id, acct, "a contact's Twenty id opens the company account");
  assert.equal((await get(`/api/v2/accounts/nobody-here/company`)).status, 404);
});
