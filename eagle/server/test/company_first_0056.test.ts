// Company-first leads (migration 0056): the domain is the key; every writer resolves the company first. Prior art: HubSpot company
// domain dedupe + auto-association by email domain; Bullhorn ClientCorporation -> ClientContact -> JobOrder.
import { resetDb, pool, asOwner } from "./helpers.ts";
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
const ZETA = "zetalabs.io", FREEMAIL = "gmail.com";   // domains, not addresses: the fixtures build their addresses from them

before(resetDb);
after(() => pool.end());

const q = (sql: string, args: unknown[] = []) => asOwner(async tx => (await tx.query(sql, args)).rows);
const ws = async () => (await q("select id from workspaces where slug = 'owner'"))[0].id as string;

test("norm_domain: scheme, www, path, port, subdomain and public-suffix handling", async () => {
  const r = (await q(`select norm_domain('https://www.Careers.Acme.com:8080/jobs?x=1') a, norm_domain('acme.co.uk') b, norm_domain('jobs.acme.co.uk/x') c,
    norm_domain('not a host') d, norm_domain('') e, norm_domain('Bob@Acme.IO') f`))[0];
  assert.deepEqual(r, { a: "acme.com", b: "acme.co.uk", c: "acme.co.uk", d: null, e: null, f: "acme.io" });
});

test("company_name_key and placeholders", async () => {
  const r = (await q(`select company_name_key('QuickNode, Inc.') a, company_name_key('Quicknode') b, company_name_key('Mastra YC''25 (S25)') c,
    company_name_is_placeholder('Upwork client · Vietnam') p, company_name_is_placeholder('Neo4j') n`))[0];
  assert.equal(r.a, "quicknode"); assert.equal(r.b, "quicknode"); assert.equal(r.c, "mastrayc25");
  assert.equal(r.p, true); assert.equal(r.n, false);
});

test("own_domain_of_url: a company's own site counts; ATS tenants and boards never do", async () => {
  const r = (await q(`select own_domain_of_url('https://jobs.acme.com/role/1') own, own_domain_of_url('https://boards.greenhouse.io/acme/jobs/1') gh,
    own_domain_of_url('https://acme.wd1.myworkdayjobs.com/x') wd, own_domain_of_url('https://himalayas.app/companies/acme/jobs/x') hi,
    own_domain_of_url('https://www.upwork.com/jobs/~02') up`))[0];
  assert.deepEqual(r, { own: "acme.com", gh: null, wd: null, hi: null, up: null });
});

test("resolve_company: domain dedupes, name-only company adopts the domain, placeholders return null, idempotent", async () => {
  const w = await ws();
  const a = (await q("select resolve_company($1,'Acme Inc',null,null) id", [w]))[0].id;
  const a2 = (await q("select resolve_company($1,'ACME, Inc.',null,null) id", [w]))[0].id;
  assert.equal(a, a2);
  const b = (await q("select resolve_company($1,'Acme','acme.com',null) id", [w]))[0].id;
  assert.equal(b, a);                                       // adopted the name-only twin
  const c = (await q("select resolve_company($1,'Acme Corporation',null,'https://www.acme.com/careers/1') id", [w]))[0].id;
  assert.equal(c, a);
  const row = (await q("select domain, domain_source from companies where id=$1", [a]))[0];
  assert.equal(row.domain, "acme.com");
  assert.equal((await q("select resolve_company($1,'Upwork client · USA',null,null) id", [w]))[0].id, null);
  assert.equal((await q("select count(*)::int n from companies where workspace_id=$1 and name_key='acme'", [w]))[0].n, 1);
});

test("leads insert resolves the company from target + link; explicit company_id wins", async () => {
  const w = await ws();
  const ht = (await q("select id from lead_sources where key='founder'"))[0].id;
  // one active row per company (0074): each insert retires the previous one so the resolver is still exercised three times
  const ins = async (ext: string, target: string, details: object, company?: string) => { await q("update leads set deleted_at = now() where deleted_at is null and company_name_key(target) = company_name_key($1)", [target]); return q(
    `insert into leads (workspace_id, lead_source_id, lead_source, external_id, target, signal, signal_at, details, company_id)
     values ($1,$2,'founder',$3,$4,'s',now(),$5,$6) returning company_id`, [w, ht, ext, target, JSON.stringify(details), company ?? null]); };
  const r1 = (await ins("x1", "Zeta Labs", { link: "https://zetalabs.io/jobs/1" }))[0].company_id;
  const r2 = (await ins("x2", "Zeta Labs", { link: "https://boards.greenhouse.io/zetalabs/jobs/9" }))[0].company_id;
  assert.ok(r1); assert.equal(r1, r2);
  assert.equal((await q("select domain from companies where id=$1", [r1]))[0].domain, "zetalabs.io");
  assert.equal((await ins("x3", "Upwork client · Regional", {}))[0].company_id, null);
  const keep = (await ins("x4", "Zeta Labs", {}, r1))[0].company_id; assert.equal(keep, r1);
});

test("people insert attaches the company by email domain; free-mail does not", async () => {
  const w = await ws();
  const p = async (name: string, email: string) => (await q("insert into people (workspace_id, full_name, email) values ($1,$2,$3) returning company_id", [w, name, email]))[0].company_id;
  const cid = await p("Pat One", `pat@${ZETA}`);
  assert.equal((await q("select domain from companies where id=$1", [cid]))[0].domain, "zetalabs.io");
  assert.equal(await p("Pat Two", `pat2@${FREEMAIL}`), null);
});

test("company_coverage counts linked job posts through their hunt_item", async () => {
  const r = (await q("select job_posts, job_posts_linked, lead_rows, lead_rows_linked from company_coverage where slug='owner'"))[0];
  assert.ok(r.lead_rows_linked >= 1 && r.lead_rows >= r.lead_rows_linked);
});

test("0058: an upwork lane row never creates a company", async () => {
  const w = await ws();
  const ht = (await q("select id from lead_sources where key='upwork'"))[0].id;
  const r = await q(`insert into leads (workspace_id, lead_source_id, lead_source, external_id, target, signal, signal_at)
    values ($1,$2,'upwork','~u1','Build a Shopify replatform','s',now()) returning company_id`, [w, ht]);
  assert.equal(r[0].company_id, null);
});
