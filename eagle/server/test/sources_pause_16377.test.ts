// fleet#16377 (the owner 12-16: "an option to pause leads ... job boards, that is it ... we are not bidding on contracts"): a workspace pauses a lead-source family.
// A paused family leaves the lists and every count unless the request names its kind; the other families are untouched; resume restores; a tenant never sees another's setting.
import { resetDb, pool, token, api, item } from "./helpers.ts";
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { matchWorkspace } from "../src/feeds.ts";
import { workspaceIdBySlug } from "../src/db.ts";
import { normalize, familyOf, defaultSources } from "../src/sources.ts";

let tok: string, guest: string;
before(async () => { await resetDb(); tok = await token(["*"], "owner"); guest = await token(["*"], "guest"); });
after(() => pool.end());

const now = () => new Date().toISOString();
const notice = (id: string) => ({ leadSource: "gov_contract", externalId: "sam:" + id, target: "W4LD USA HECSA", signal: "Optic application " + id, signalAt: now(),
  details: { source: "sam.gov", link: `https://sam.gov/opp/${id}/view`, due: new Date(Date.now() + 10 * 864e5).toISOString(), naics: ["541511"], profile: "utopia", contract_stage: "found" } });
const founder = (id: string) => { const link = "https://example.test/jobs/" + id; return { leadSource: "founder", externalId: link, target: "Acme " + id, signal: "Engineer " + id, signalAt: now(),
  details: { link, post: true, board: "We Work Remotely", poller: "wwr", posted_basis: "exact" }, jobPost: { title: "Engineer " + id, board: "We Work Remotely", postedAt: now(), sourceUrl: link } }; };
const total = async (t: string, qs = "") => (await api(t, "GET", `/api/v2/leads?limit=50&posted=all${qs}`)).body.total as number;
const fam = async (t: string) => Object.fromEntries((await api(t, "GET", "/api/workspace/sources")).body.families.map((f: any) => [f.key, f]));

test("pure rules: families, defaults, normalize ignores junk", () => {
  assert.equal(familyOf("gov_contract"), "government_contracts"); assert.equal(familyOf("upwork"), "freelance_marketplaces");
  assert.equal(familyOf("cold_apps"), "job_boards"); assert.equal(familyOf("founder"), "job_boards"); assert.equal(familyOf("investor"), null);
  assert.equal(defaultSources(true).government_contracts.enabled, false); assert.equal(defaultSources(false).government_contracts.enabled, true);
  const n = normalize({ job_boards: { enabled: "no" }, bogus: { enabled: false }, freelance_marketplaces: { enabled: false, reason: "x" } }, false);
  assert.equal(n.job_boards.enabled, true, "a wrong type never pauses");
  assert.equal(n.freelance_marketplaces.enabled, false);
});

test("the owner starts with Government contracts paused, the other families on", async () => {
  const f = await fam(tok);
  assert.equal(f.government_contracts.enabled, false); assert.equal(f.government_contracts.reason, "Not bidding on contracts");
  assert.equal(f.job_boards.enabled, true); assert.equal(f.freelance_marketplaces.enabled, true);
});

test("a paused family is hidden from the list and the counts; the others do not change; naming the kind still reads it", async () => {
  await api(tok, "PUT", "/api/workspace/sources", { family: "government_contracts", enabled: true });   // a paused family takes no writes (fleet#16384), so seed while it is on, then pause
  for (const id of ["aaa111", "bbb222"]) assert.ok([200, 201].includes((await api(tok, "POST", "/rest/leads?upsert=true", notice(id))).status));
  await api(tok, "POST", "/rest/leads?upsert=true", item({ signalAt: now(), details: { post: true } }));
  await api(tok, "POST", "/rest/leads?upsert=true", founder("1"));
  await api(tok, "PUT", "/api/workspace/sources", { family: "government_contracts", enabled: false, reason: "Not bidding on contracts" });
  const all = await total(tok), up = await total(tok, "&kind=upwork"), fo = await total(tok, "&kind=founder");
  assert.equal(await total(tok, "&kind=gov_contract"), 2, "asked for by name: listed");
  const list = await api(tok, "GET", "/api/v2/leads?limit=50&posted=all");
  assert.ok(list.body.items.every((r: any) => r.type !== "gov_contract"), "default list: no contracts");
  assert.deepEqual(list.body.paused, { gov_contract: 2 }, "12-20: the rows the pause keeps off this list are counted beside the total (nothing is lost)");
  assert.equal(all, up, "the default list holds Upwork and no contracts (founder rows are listed once planned)");
  assert.ok(up >= 1 && fo >= 1);
  const rows = (await pool.query("select count(*)::int n from leads where lead_source = 'gov_contract' and deleted_at is null")).rows[0].n;
  assert.equal(rows, 2, "pausing deletes nothing");
});

test("pause a second family, then resume both: the lists come back", async () => {
  const before = await total(tok);
  const p = await api(tok, "PUT", "/api/workspace/sources", { sources: { freelance_marketplaces: { enabled: false, reason: "focus on job boards" } } });
  assert.equal(p.status, 200); assert.equal(p.body.paused, 2);
  assert.ok((await total(tok)) < before, "Upwork left the default list");
  assert.ok((await api(tok, "GET", "/api/v2/leads?limit=50&posted=all")).body.items.every((r: any) => r.type !== "upwork"));
  const r = await api(tok, "PUT", "/api/workspace/sources", { sources: { freelance_marketplaces: { enabled: true }, government_contracts: { enabled: true } } });
  assert.equal(r.body.paused, 0);
  assert.equal(await total(tok), before + 2, "resume restores the Upwork row and the two notices");
  const f = await fam(tok); assert.equal(f.government_contracts.paused_at, null);
});

test("PUT validates its body", async () => {
  assert.equal((await api(tok, "PUT", "/api/workspace/sources", {})).status, 400);
  assert.equal((await api(tok, "PUT", "/api/workspace/sources", { sources: { nonsense: { enabled: false } } })).status, 400);
  assert.equal((await api(tok, "PUT", "/api/workspace/sources", { sources: { job_boards: { enabled: "no" } } })).status, 400);
  assert.equal((await api(tok, "PUT", "/api/workspace/sources", { family: "job_boards" })).status, 400, "enabled is required");
});

test("tenant isolation: one workspace's pause never reaches another's lists or setting", async () => {
  await api(tok, "PUT", "/api/workspace/sources", { family: "job_boards", enabled: false });
  assert.equal((await fam(tok)).job_boards.enabled, false);
  assert.equal((await fam(guest)).job_boards.enabled, true, "the guest workspace is untouched");
  assert.equal((await fam(guest)).government_contracts.enabled, true, "the owner-only default does not leak");
  const put = await api(guest, "PUT", "/api/workspace/sources", { family: "freelance_marketplaces", enabled: false });
  assert.equal(put.status, 200); assert.equal((await fam(guest)).freelance_marketplaces.enabled, false);
  assert.equal((await fam(tok)).freelance_marketplaces.enabled, true, "the guest's pause is not the owner's");
  assert.equal(await total(tok, "&kind=founder") >= 1, true, "the owner's rows are there when named");
  const own = (await pool.query("select workspace_id, count(*)::int n from workspace_settings where key = 'sources' group by 1")).rows;
  assert.equal(own.length, 2, "one settings row per workspace that set it");
});

test("the matcher writes no new lead for a paused family, and writes again after resume", async () => {
  const ws = (await workspaceIdBySlug("owner"))!;
  await pool.query("select 1");
  const { asOwner } = await import("./helpers.ts");
  await asOwner(async tx => {
    await tx.query("insert into workspace_settings (workspace_id, key, value) values ($1,'profile',$2::jsonb), ($1,'lead_types',$3::jsonb) on conflict (workspace_id, key) do update set value = excluded.value",
      [ws, JSON.stringify({ roles: ["software engineer"], skills: ["typescript", "react"], keywords: [], locations: [], remoteOnly: false, minHourly: null, source: "manual" }), JSON.stringify({ types: ["founder"] })]);
    await tx.query(`insert into public_postings (source, external_id, kind, company, title, url, location, remote, description, tags, posted_at) values ('greenhouse','acme/1','startup','Acme','Software Engineer','https://example.test/j/1','Remote',true,'typescript react',$1,now()) on conflict do nothing`, [[]]);
  });
  await api(tok, "PUT", "/api/workspace/sources", { family: "job_boards", enabled: false });
  assert.equal((await matchWorkspace(ws)).added, 0, "paused: no new lead");
  await api(tok, "PUT", "/api/workspace/sources", { family: "job_boards", enabled: true });
  assert.equal((await matchWorkspace(ws)).added, 1, "resumed: the posting becomes a lead");
});

test("Customize leads: the profile roles and locations are read and saved per workspace, other profile fields kept", async () => {
  const w = await api(tok, "PUT", "/api/workspace/profile", { roles: [" Software Engineer ", "software engineer", "AI engineer"], locations: ["Remote", "US-only"] });
  assert.equal(w.status, 200); assert.deepEqual(w.body.roles, ["software engineer", "ai engineer"]); assert.deepEqual(w.body.locations, ["remote", "us-only"]);
  const kept = (await pool.query("select value->'skills' s from workspace_settings where key = 'profile'")).rows.map((r: any) => r.s);
  assert.ok(kept.some((s: any) => s.includes("typescript")), "skills from onboarding are kept");
  assert.deepEqual((await api(tok, "GET", "/api/workspace/profile")).body.roles, ["software engineer", "ai engineer"]);
  assert.equal((await api(guest, "GET", "/api/workspace/profile")).body.set, false, "another workspace has its own profile");
  assert.equal((await api(tok, "PUT", "/api/workspace/profile", {})).status, 400);
});

test("fleet#16384: the shared batch write skips a paused family, writes an unpaused one, and passes an unknown type to its own 400", async () => {
  await api(tok, "PUT", "/api/workspace/sources", { sources: { government_contracts: { enabled: false }, job_boards: { enabled: true }, freelance_marketplaces: { enabled: true } } });
  const n = async () => (await pool.query("select count(*)::int n from leads where lead_source = 'gov_contract'")).rows[0].n;
  const before = await n();
  const r = await api(tok, "POST", "/rest/batch/leads?upsert=true", [notice("pz1"), notice("pz2"), founder("pz3")]);
  assert.equal(r.status, 201); assert.equal(r.body.counts.skipped, 2); assert.equal(r.body.counts.created, 1, "the unpaused founder row is written");
  assert.equal(await n(), before, "paused family: no gov_contract row stored");
  const legacy = await api(tok, "POST", "/rest/batch/leads?upsert=true", [{ ...founder("pz7"), leadSource: "job_post" }]);   // a writer on a retired key lands in job boards, so it is held by the same pause
  assert.equal(legacy.body.counts.created, 1, "job boards are on: written");
  await api(tok, "PUT", "/api/workspace/sources", { family: "job_boards", enabled: false });
  const held = await api(tok, "POST", "/rest/batch/leads?upsert=true", [{ ...founder("pz8"), leadSource: "job_post" }, notice("pz9")]);
  assert.equal(held.body.counts.skipped, 2); assert.equal(held.body.data.createLeads.length, 2, "placeholders keep the response aligned");
  await api(tok, "PUT", "/api/workspace/sources", { family: "job_boards", enabled: true });
  const one = await api(tok, "POST", "/rest/leads?upsert=true", notice("pz4"));
  assert.equal(one.status, 200); assert.equal(one.body.paused, true); assert.equal(await n(), before);
  const bad = await api(tok, "POST", "/rest/batch/leads?upsert=true", [{ ...notice("pz5"), leadSource: "no_such_type" }]);
  assert.equal(bad.status, 400, "an unknown type is not treated as paused; its own error stands");
  await api(tok, "PUT", "/api/workspace/sources", { family: "government_contracts", enabled: true });
  const ok = await api(tok, "POST", "/rest/batch/leads?upsert=true", [notice("pz6")]);
  assert.equal(ok.body.counts.created, 1); assert.equal(ok.body.counts.skipped, undefined, "no skipped key when nothing was skipped"); assert.equal(await n(), before + 1, "resumed: it writes");
});
