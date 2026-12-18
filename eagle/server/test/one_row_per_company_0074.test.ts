// Leads review step 12b (B8): one active founder/cold_apps lead row per company. A new posting at a known company adds a ROLE, never a row.
import { resetDb, pool, token, api, asOwner } from "./helpers.ts";
import { test, before, after } from "node:test";
import assert from "node:assert/strict";

let tok: string;
before(async () => { await resetDb(); tok = await token(); });
after(() => pool.end());

const post = (ext: string, role: string, o: any = {}) => ({ leadSource: "founder", externalId: ext, target: o.target ?? "Censys", signal: role, signalAt: "2026-12-10T10:00:00Z",
  details: { link: ext, ...(o.details ?? {}) }, jobPost: { title: role, board: "Greenhouse board", postedAt: "2026-12-10T10:00:00Z", sourceUrl: ext } });
const n = async (sql: string) => asOwner(async tx => (await tx.query(sql)).rows[0].n as number);

test("a second posting at the same company adds a role to the one row; the same posting again changes nothing", async () => {
  const a = await api(tok, "POST", "/rest/leads?upsert=true", post("https://x.test/censys/1", "Senior Detection Engineer"));
  assert.equal(a.status, 201);
  const b = await api(tok, "POST", "/rest/leads?upsert=true", post("https://x.test/censys/2", "Staff FinOps Engineer", { target: "Censys, Inc." }));
  assert.equal(b.body.status, "updated");
  assert.equal(b.body.data.createLead.id, a.body.data.createLead.id, "the lead row is the same");
  const again = await api(tok, "POST", "/rest/leads?upsert=true", post("https://x.test/censys/2", "Staff FinOps Engineer", { target: "Censys" }));
  assert.equal(again.body.status, "unchanged");
  assert.equal(await n("select count(*)::int n from leads where deleted_at is null"), 1);
  const roles = await asOwner(async tx => (await tx.query("select details->'roles' r from leads")).rows[0].r);
  assert.deepEqual(roles.map((r: any) => r.role), ["Senior Detection Engineer", "Staff FinOps Engineer"]);
});

test("a cold_apps posting at that company joins it too, and an application further along becomes the lead's", async () => {
  const r = await api(tok, "POST", "/rest/leads?upsert=true", { ...post("https://x.test/censys/3", "Platform Engineer"), leadSource: "cold_apps",
    details: { link: "https://x.test/censys/3", application: { state: "submitted", submitted: true } } });
  assert.equal(r.body.status, "updated");
  assert.equal(await n("select count(*)::int n from leads where deleted_at is null"), 1);
  assert.equal(await n("select count(*)::int n from leads where details->'application'->>'submitted' = 'true'"), 1);
});

test("the unique index refuses a second active row for one company, and another company is free", async () => {
  await assert.rejects(asOwner(tx => tx.query(`insert into leads (workspace_id, lead_source_id, lead_source, external_id, target, signal, signal_at)
    select workspace_id, lead_source_id, lead_source, 'dup-direct', 'CENSYS LLC', 'x', now() from leads limit 1`)), /leads_one_per_company/);
  const o = await api(tok, "POST", "/rest/leads?upsert=true", post("https://x.test/acme/1", "Engineer", { target: "Acme" }));
  assert.equal(o.status, 201);
  assert.equal(await n("select count(*)::int n from leads where deleted_at is null"), 2);
});

test("feed_rows carries ONE status: demo link from oneshot_jobs, application state, email state from touches", async () => {
  const id = await asOwner(async tx => (await tx.query("select id from leads where target = 'Censys'")).rows[0].id);
  await asOwner(async tx => {
    const ws = (await tx.query("select workspace_id w from leads where id = $1", [id])).rows[0].w;
    await tx.query("insert into oneshot_jobs (slug, workspace_id, kind, lead_id, ready_at, doc) values ('fd-censys-1', $1, 'founder', $2, now(), '{\"demo_url\": \"https://demos.test/1/\"}')", [ws, id]);
    await tx.query("insert into touches (workspace_id, item_id, channel, step, status, sent_at) values ($1, $2, 'email', 'e1', 'queued', now())", [ws, id]);
  });
  const row = await asOwner(async tx => (await tx.query("select demo_url, application_state, email_state, lead_status from feed_rows where id = $1", [id])).rows[0]);
  assert.deepEqual(row, { demo_url: "https://demos.test/1/", application_state: "applied", email_state: "queued", lead_status: "applied, demo ready" });
  await asOwner(tx => tx.query("update touches set status = 'sent' where item_id = $1", [id]));
  assert.equal(await asOwner(async tx => (await tx.query("select lead_status s from feed_rows where id = $1", [id])).rows[0].s), "emailed");
});
