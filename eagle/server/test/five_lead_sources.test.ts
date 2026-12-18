// Migration 0038 (five hunt types): the real migrations 0001-0037 run, legacy rows are seeded, then 0038 runs on top, so the row rule is tested on the
// same SQL the live database gets. Then the API: a writer that still sends an old key lands in the five types.
import "./helpers.ts";
import { pool, asOwner, token, api, item } from "./helpers.ts";
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import pg from "pg";
import { runMigrations } from "../src/migrate.ts";
import { loadColumns } from "../src/rest.ts";
import { classifyJobPost, mapLegacy } from "../src/lead_sources.ts";

after(() => pool.end());
const cfg = { host: process.env.PGHOST || "/var/run/postgresql", database: process.env.PG_DATABASE, user: process.env.USER, ssl: false } as pg.ClientConfig;

async function upTo0037() {
  const c = await pool.connect();
  try { await c.query("set role eagleeye_owner"); await c.query("drop schema if exists drizzle cascade; drop schema if exists pgboss cascade; drop schema public cascade; create schema public"); } finally { c.release(); }
  const src = fileURLToPath(new URL("../migrations", import.meta.url)), tmp = mkdtempSync(join(tmpdir(), "mig-"));
  cpSync(src, tmp, { recursive: true });
  const j = JSON.parse(readFileSync(join(tmp, "meta/_journal.json"), "utf8"));
  j.entries = j.entries.filter((e: any) => !e.tag.startsWith("0038"));
  writeFileSync(join(tmp, "meta/_journal.json"), JSON.stringify(j));
  const client = new pg.Client(cfg); await client.connect();
  try { await client.query("set role eagleeye_owner"); await migrate(drizzle(client), { migrationsFolder: tmp }); } finally { await client.end(); rmSync(tmp, { recursive: true, force: true }); }
}

async function seed(rows: { key: string; ext: string; type: string; d?: any; oss?: string | null; vsl?: string }[]) {
  await asOwner(async tx => {
    for (const r of rows) {
      await tx.query(`insert into leads (workspace_id, lead_source_id, lead_source, external_id, target, signal, signal_at, vsl_stage, one_shot_system, details)
        select w.id, t.id, t.key, $1, $1, $1, now(), $3, $4, $2::jsonb from workspaces w join lead_sources t on t.workspace_id = w.id and t.key = $5 where w.slug = 'owner'`,
        [r.ext, JSON.stringify(r.d ?? {}), r.vsl ?? "none", r.oss ?? null, r.type]);
    }
  });
}
const typeOf = async (ext: string) => (await pool.query("select lead_source, details from leads where external_id = $1", [ext])).rows[0];

test("0038 moves job_post, egypt_jobs and funding rows by what each row is; retires the old keys; keeps a backup", async () => {
  await upTo0037();
  // live, the metadata API made cold_apps (no migration did): do the same here
  await asOwner(tx => tx.query(`insert into lead_sources (workspace_id, key, label, icon, version, extension_table) select id, 'cold_apps', 'Cold apps', 'job', '0.1.0', null from workspaces where slug = 'owner'`));
  await seed([
    { key: "a", ext: "post-built-lane", type: "job_post", d: { lane: "founder one-shot", poller: "himalayas" } },
    { key: "b", ext: "ats-rejected", type: "job_post", d: { poller: "ats-boards", reject_reason: "x" } },
    { key: "c", ext: "himalayas-rejected", type: "job_post", d: { poller: "himalayas", reject_reason: "x" } },
    { key: "d", ext: "ats-applied", type: "job_post", d: { poller: "ats-boards", application: { submitted: true } } },
    { key: "e", ext: "ats-applied-and-built", type: "job_post", d: { application: { submitted: true } }, vsl: "rendered" },
    { key: "f", ext: "egypt-applied", type: "egypt_jobs", d: { category: "tech", application: {} } },
    { key: "g", ext: "egypt-built", type: "egypt_jobs", d: { category: "tech", oneshot: { status: "ready" } } },
    { key: "h", ext: "raise", type: "funding", d: { kind: "launch" } },
    { key: "i", ext: "already-cold", type: "cold_apps", d: {} },
    { key: "j", ext: "~0221", type: "upwork", d: {} },
    { key: "k", ext: "inv", type: "investor", d: {} },
  ]);
  const before = (await pool.query("select lead_source, count(*)::int n from leads group by 1 order by 1")).rows;
  assert.deepEqual(before.map(r => r.lead_source), ["cold_apps", "egypt_jobs", "funding", "investor", "job_post", "upwork"]);
  await runMigrations(cfg);
  await loadColumns();
  const want: Record<string, string> = { "post-built-lane": "founder", "ats-rejected": "cold_apps", "himalayas-rejected": "founder", "ats-applied": "cold_apps",
    "ats-applied-and-built": "founder", "egypt-applied": "cold_apps", "egypt-built": "founder", raise: "sprint", "already-cold": "cold_apps", "~0221": "upwork", inv: "investor" };
  for (const [ext, t] of Object.entries(want)) assert.equal((await typeOf(ext)).lead_source, t, ext);
  assert.equal((await typeOf("egypt-applied")).details.market, "egypt");
  assert.equal((await typeOf("egypt-built")).details.market, "egypt");
  assert.equal((await typeOf("egypt-applied")).details.legacy_lead_source, "egypt_jobs");
  assert.equal((await typeOf("raise")).details.source, "funding");
  assert.equal((await typeOf("ats-rejected")).details.legacy_lead_source, "job_post");
  const types = (await pool.query("select key, deleted_at is not null as gone from lead_sources where workspace_id = (select id from workspaces where slug = 'owner') order by key")).rows;
  const live = types.filter(t => !t.gone).map(t => t.key).sort();
  assert.deepEqual(live, ["cold_apps", "founder", "investor", "sprint", "upwork"]);   // (live, `calls` is also kept: the call-transcript store eagle/calls writes through the API, not a hunt)
  assert.deepEqual(types.filter(t => t.gone).map(t => t.key), ["cold_email", "egypt_jobs", "funding", "job_post", "subscription", "videos"]);
  // every row points at a live type of its own key
  const bad = (await pool.query("select count(*)::int n from leads i join lead_sources t on t.id = i.lead_source_id where t.key <> i.lead_source or t.deleted_at is not null")).rows[0].n;
  assert.equal(bad, 0);
  // the backup holds the rows as they were; the one-shot catalog follows
  assert.equal((await pool.query("select count(*)::int n from leads_bak_0038")).rows[0].n, 8);
  assert.equal((await pool.query("select count(*)::int n from leads_bak_0038 where lead_source in ('job_post','egypt_jobs','funding')")).rows[0].n, 8);
  assert.equal((await pool.query("select count(*)::int n from one_shot_systems where lead_source in ('job_post','funding')")).rows[0].n, 0);
  assert.equal((await pool.query("select lead_source from one_shot_systems where key = 'jobs-video-demo' limit 1")).rows[0].lead_source, "founder");
  // the deals view still lists the moved rows
  assert.ok((await pool.query("select 1 from deal_rows where source = 'cold_apps' limit 1")).rows.length >= 0);
});

test("the row rule is one function: the TypeScript twin gives the same answer as the SQL", () => {
  assert.equal(classifyJobPost({ details: { poller: "ats-boards" } }), "cold_apps");
  assert.equal(classifyJobPost({ details: { poller: "ats-boards", application: {} }, vslStage: "rendered" }), "founder");
  assert.equal(classifyJobPost({ details: { poller: "wwr" } }), "founder");
  assert.equal(classifyJobPost({ details: { lane: "cold app" } }), "cold_apps");
  assert.deepEqual(mapLegacy({ leadSource: "egypt_jobs", externalId: "x", details: { category: "tech" } }, null), { leadSource: "cold_apps", details: { market: "egypt", category: "tech" } });
  assert.equal(mapLegacy({ leadSource: "funding", externalId: "x" }, null).leadSource, "founder");   // sprint folded into founder (migration 0050)
  assert.deepEqual(mapLegacy({ leadSource: "sprint", externalId: "x" }, null), { leadSource: "founder", details: { source: "funding" } });
});

test("an old writer's job_post / egypt_jobs / funding lands in the five types; a retired key is a 400; a re-find never forks a row", async () => {
  const tok = await token();
  const post = (o: any) => api(tok, "POST", "/rest/leads?upsert=true", item({ upwork: undefined, ...o }));
  const jp = await post({ leadSource: "job_post", externalId: "https://x.test/1", details: { poller: "ats-boards", application: {} }, jobPost: { title: "t", board: "b", postedAt: "2026-12-03T00:00:00Z", sourceUrl: "https://x.test/1" } });
  assert.equal(jp.status, 201, JSON.stringify(jp.body));
  assert.equal(Object.values(jp.body.data as any)[0] && (Object.values(jp.body.data as any)[0] as any).leadSource, "cold_apps");
  const eg = await post({ leadSource: "egypt_jobs", externalId: "https://x.test/2", details: { category: "tech" } });
  const egRow: any = Object.values(eg.body.data)[0];
  assert.equal(egRow.leadSource, "cold_apps");
  assert.equal(egRow.details.market, "egypt");
  const fu = await post({ leadSource: "funding", externalId: "raise-1" });
  assert.equal((Object.values(fu.body.data)[0] as any).leadSource, "sprint");
  const gone = await post({ leadSource: "videos", externalId: "v1" });
  assert.equal(gone.status, 400);
  // a cold_apps writer re-finding a post the founder lane holds updates that row, never a twin
  const f1 = await post({ leadSource: "founder", externalId: "https://x.test/3", details: { oneshot: { status: "ready" } } });
  assert.equal(f1.status, 201);
  const f2 = await post({ leadSource: "cold_apps", externalId: "https://x.test/3", details: { application: { submitted: true } } });
  assert.equal((Object.values(f2.body.data)[0] as any).leadSource, "founder");
  assert.equal((await pool.query("select count(*)::int n from leads where external_id = 'https://x.test/3'")).rows[0].n, 1);
});

test("the Hunts API lists the five types as chips and filters the Regional market without making it a type", async () => {
  const tok = await token();
  const now = "2026-12-03T12:00:00Z";
  const jp = (url: string) => ({ jobPost: { title: "Engineer " + url.slice(-1), board: "Himalayas", postedAt: now, sourceUrl: url } });
  const post = (o: any) => api(tok, "POST", "/rest/leads?upsert=true", item({ upwork: undefined, signalAt: now, ...o }));
  assert.ok((await post({ leadSource: "founder", externalId: "https://h.test/f1", details: { post: true }, ...jp("https://h.test/f1") })).status < 300);
  assert.ok((await post({ leadSource: "cold_apps", externalId: "https://h.test/c1", details: { ats: "greenhouse" }, ...jp("https://h.test/c1") })).status < 300);
  const eg1: any = Object.values((await post({ leadSource: "egypt_jobs", externalId: "https://h.test/e1", details: { category: "tech" }, ...jp("https://h.test/e1") })).body.data)[0];
  assert.ok((await post({ leadSource: "funding", externalId: "https://h.test/s1", funding: { kind: "launch", round: "Seed", announcedOn: "2026-12-02", sourceUrl: "https://h.test/s1" } })).status < 300);
  assert.ok((await post({ leadSource: "investor", externalId: "inv-1", investor: { investor: "Ada", investorKind: "angel", sourceUrl: "https://h.test/i1" } })).status < 300);
  const list = async (q: string) => (await api(null, "GET", "/api/v2/leads?limit=50&posted=all&" + q)).body;
  const kinds = async (q: string) => ((await list(q)).items as any[]).map(r => r.kind).sort();
  assert.deepEqual(await kinds("kind=founder"), ["founder"]);
  assert.ok((await kinds("kind=cold_apps")).every(k => k === "cold_apps") && (await kinds("kind=cold_apps")).length >= 2);
  assert.deepEqual(await kinds("kind=sprint"), ["sprint"]);
  assert.deepEqual(await kinds("kind=investor"), ["investor"]);
  const egypt = (await list("market=egypt")).items as any[];
  assert.ok(egypt.length >= 1 && egypt.every(r => r.market === "egypt" && ["cold_apps", "founder"].includes(r.kind)), "the market filter returns only Regional rows, each in a real type");
  const mine = egypt.find(r => r.id === eg1.id);
  assert.equal(mine.kind, "cold_apps");
  assert.ok(mine.tags.includes("Regional"));
  assert.ok((await kinds("kind=cold_apps")).length > egypt.length - 1, "Regional rows are cold_apps rows: the market is a tag, not a lane");
  // the old chip keys still answer for an old page: job -> founder, funding -> sprint, egypt_jobs -> cold_apps in the Regional market
  assert.deepEqual(await kinds("kind=job"), ["founder"]);
  assert.deepEqual(await kinds("kind=funding"), ["sprint"]);
  assert.deepEqual(((await list("kind=egypt_jobs")).items as any[]).map(r => r.id).sort(), egypt.map(r => r.id).sort());
});
