// Company-first leads, task 3: every server writer resolves the company through the ONE resolver (src/company.ts -> resolve_company, 0056).
// Prior art: HubSpot company-domain dedupe + auto-association by email domain (knowledge.hubspot.com/records/deduplication-of-records).
import { resetDb, pool, asOwner, token, api, item } from "./helpers.ts";
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
const INITECH = "initech.com", STARK = "stark.com", FREEMAIL = "gmail.com";   // domains, not addresses: the fixtures build their addresses from them

const { resolveCompanyId, emailCompanyDomain } = await import("../src/company.ts");

before(resetDb);
after(() => pool.end());

const q = (sql: string, args: unknown[] = []) => asOwner(async tx => (await tx.query(sql, args)).rows);
const ws = async () => (await q("select id from workspaces where slug = 'owner'"))[0].id as string;
const countCo = async (key: string) => (await q("select count(*)::int n from companies where name_key = $1 and deleted_at is null", [key]))[0].n as number;

test("resolveCompanyId: domain first, name second, placeholders and boards give none", async () => {
  const w = await ws();
  const r = await asOwner(async tx => ({
    a: await resolveCompanyId(tx, w, { name: "Initech Inc", url: "https://jobs.initech.com/x" }, "apply_url"),
    b: await resolveCompanyId(tx, w, { name: "Initech", domain: "https://www.initech.com/" }),
    c: await resolveCompanyId(tx, w, { name: "Upwork client · Peru" }),
    d: await resolveCompanyId(tx, w, { name: "", url: "https://boards.greenhouse.io/x/jobs/1" }),
    e: await emailCompanyDomain(tx, `pat@${INITECH}`), f: await emailCompanyDomain(tx, `pat@${FREEMAIL}`), g: await emailCompanyDomain(tx, null),
  }));
  assert.ok(r.a); assert.equal(r.a, r.b); assert.equal(r.c, null); assert.equal(r.d, null);
  assert.equal(r.e, "initech.com"); assert.equal(r.f, null); assert.equal(r.g, null);
  assert.equal(await countCo("initech"), 1);
});

test("REST companies upsert: a messy domain and a name-only twin land on one row", async () => {
  const tok = await token();
  const a = await api(tok, "POST", "/rest/companies?upsert=true", { name: "Globex Corporation" });
  assert.equal(a.status, 201, JSON.stringify(a.body));
  const b = await api(tok, "POST", "/rest/companies?upsert=true", { name: "Globex", domain: "https://careers.Globex.com/jobs", industry: "x" });
  assert.ok(b.status < 300, JSON.stringify(b.body));
  const rows = await q("select id, domain from companies where name_key = 'globex' and deleted_at is null");
  assert.equal(rows.length, 1); assert.equal(rows[0].domain, "globex.com");
  const c = await api(tok, "POST", "/rest/companies?upsert=true", { name: "Totally Other Name", domain: "www.globex.com" });
  assert.ok(c.status < 300);
  assert.equal((await q("select count(*)::int n from companies where domain = 'globex.com'"))[0].n, 1);
  const ev = await q("select type from events where type = 'company.created' order by at limit 5");
  assert.ok(ev.length >= 1);
  // a board host given as the domain is never stored as a company domain
  const d = await api(tok, "POST", "/rest/companies?upsert=true", { name: "Hooli", domain: "linkedin.com" });
  assert.ok(d.status < 300);
  assert.equal((await q("select domain from companies where name_key = 'hooli'"))[0].domain, null);
});

test("leads upsert: company object, then link-only and placeholder targets", async () => {
  const tok = await token();
  const w = await ws();
  const h1 = await api(tok, "POST", "/rest/leads?upsert=true", item({ externalId: "~c1", target: "Umbrella Corp", company: { name: "Umbrella Corp", domain: "umbrella.io" } }));
  assert.ok(h1.status < 300, JSON.stringify(h1.body));
  const h2 = await api(tok, "POST", "/rest/leads?upsert=true", item({ externalId: "~c2", target: "Umbrella", details: { link: "https://boards.greenhouse.io/umbrella/jobs/2" } }));
  const h3 = await api(tok, "POST", "/rest/leads?upsert=true", item({ externalId: "~c3", target: "Umbrella", details: { link: "https://umbrella.io/careers/3" } }));
  const h4 = await api(tok, "POST", "/rest/leads?upsert=true", item({ externalId: "~c4", target: "Upwork client · Regional" }));
  assert.ok([h2, h3, h4].every(h => h.status < 300), JSON.stringify([h2.body, h3.body, h4.body]));
  const rows = await q("select external_id, company_id from leads where external_id in ('~c1','~c2','~c3','~c4') order by external_id");
  assert.ok(rows[0].company_id); assert.equal(rows[0].company_id, rows[1].company_id); assert.equal(rows[0].company_id, rows[2].company_id);
  assert.equal(rows[3].company_id, null);
  assert.equal((await q("select count(*)::int n from companies where workspace_id=$1 and domain='umbrella.io'", [w]))[0].n, 1);
});

test("tenant writers: applicationEvents and linkedinContacts resolve the company; free-mail gets no domain", async () => {
  const tok = await token(["*"], "guest");
  const gw = (await q("select id from workspaces where slug = 'guest'"))[0].id as string;
  const e1 = await api(tok, "POST", "/rest/applicationEvents", { company: "Stark Industries, Inc.", role: "Engineer", event: "applied", jobUrl: "https://stark.com/careers/1" });
  assert.ok(e1.status < 300, JSON.stringify(e1.body));
  const e2 = await api(tok, "POST", "/rest/applicationEvents", { company: "Stark Industries", role: "Architect", event: "found", jobUrl: "https://boards.greenhouse.io/stark/jobs/2" });
  assert.ok(e2.status < 300, JSON.stringify(e2.body));
  const h = await q("select company_id from leads where workspace_id=$1 and target like 'Stark%'", [gw]);
  assert.equal(h.length, 2); assert.ok(h[0].company_id); assert.equal(h[0].company_id, h[1].company_id);
  const c1 = await api(tok, "POST", "/rest/linkedinContacts", { name: "Pepper P", company: "Stark Ind.", email: `pepper@${STARK}`, linkedinUrl: "https://www.linkedin.com/in/pepper" });
  assert.ok(c1.status < 300, JSON.stringify(c1.body));
  const c2 = await api(tok, "POST", "/rest/linkedinContacts", { name: "Rando", company: "Gmail Fans", email: `rando@${FREEMAIL}`, linkedinUrl: "https://www.linkedin.com/in/rando" });
  assert.ok(c2.status < 300);
  const p = await q("select p.full_name, c.domain, c.name from people p join companies c on c.id = p.company_id where p.workspace_id=$1 order by p.full_name", [gw]);
  assert.equal(p.find(x => x.full_name === "Pepper P")?.domain, "stark.com");
  assert.equal(p.find(x => x.full_name === "Rando")?.domain, null);
  assert.equal((await q("select count(*)::int n from companies where workspace_id=$1 and domain='stark.com'", [gw]))[0].n, 1);
});
