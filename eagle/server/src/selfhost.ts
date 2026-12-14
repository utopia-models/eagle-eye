// Self-host bootstrap (UTO-19441, `self-host/` at the repo root): one idempotent step that takes an empty Postgres to a usable Eagle Eye.
//   npm run selfhost:init
// 1. roles + database (only when EAGLE_DB_ADMIN_URL names a superuser connection, e.g. the postgres:18 container's postgres user):
//    eagleeye_owner (the login the server uses; owns every object), eagle_app (nologin; requests run as it under row-level security).
// 2. migrations, 3. one workspace whose owner is OWNER_EMAIL, 4. one sample lead so the list is not empty (EAGLE_SAMPLE_LEAD=0 skips it).
// Re-running changes nothing that already exists. Nothing here reads a fleet file or a secret store: env only.
import pg from "pg";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const env = process.env;
const log = (s: string) => console.log(`[selfhost] ${s}`);

/** The login + password the server will use, read from PG_DATABASE_URL (postgres://user:pass@host:port/db). */
function appTarget() {
  const u = new URL(env.PG_DATABASE_URL || "postgres://eagleeye_owner@localhost:5432/eagleeye");
  return { user: decodeURIComponent(u.username || "eagleeye_owner"), password: decodeURIComponent(u.password || ""), database: u.pathname.replace(/^\//, "") || "eagleeye" };
}

const ident = (s: string) => { if (!/^[a-z_][a-z0-9_]*$/.test(s)) throw new Error(`unsafe identifier ${s}`); return s; };

export async function ensureRoles() {
  const admin = env.EAGLE_DB_ADMIN_URL;
  if (!admin) { log("EAGLE_DB_ADMIN_URL unset: roles and database are assumed to exist"); return; }
  const t = appTarget();
  if (t.user !== "eagleeye_owner") throw new Error("PG_DATABASE_URL must log in as eagleeye_owner (the role the migrations run as)");
  const c = new pg.Client({ connectionString: admin });
  await c.connect();
  try {
    const has = async (r: string) => !!(await c.query("select 1 from pg_roles where rolname = $1", [r])).rowCount;
    if (!(await has("eagleeye_owner"))) await c.query("create role eagleeye_owner login createrole");
    await c.query(`alter role eagleeye_owner login password ${pg.escapeLiteral(t.password)}`);
    if (!(await has("eagle_app"))) await c.query("create role eagle_app nologin");
    await c.query("grant eagle_app to eagleeye_owner with set true, inherit false");
    if (!(await c.query("select 1 from pg_database where datname = $1", [t.database])).rowCount) {
      await c.query(`create database ${ident(t.database)} owner eagleeye_owner`);
      log(`created database ${t.database}`);
    }
  } finally { await c.end(); }
  // pg_trgm is a trusted extension and public is owned by pg_database_owner, so the owner role can run every migration.
  const d = new pg.Client({ connectionString: admin.replace(/\/[^/?]*(\?|$)/, `/${t.database}$1`) });
  await d.connect();
  try { await d.query("create extension if not exists pg_trgm"); } finally { await d.end(); }
  log("roles ready: eagleeye_owner (login), eagle_app (row-level security)");
}

/** The owner workspace from env, in the seed-file shape (seed/_template.json). */
export function ownerSeed() {
  const email = (env.OWNER_EMAIL || "").trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+$/.test(email)) throw new Error("OWNER_EMAIL is required (the email that signs in; set it in self-host/.env)");
  const slug = env.EAGLE_OWNER_WORKSPACE || "me";
  return {
    slug, name: env.EAGLE_WORKSPACE_NAME || "My workspace",
    members: [{ email, name: env.OWNER_NAME || email.split("@")[0], role: "owner" }],
    huntTypes: [
      { key: "upwork", label: "Upwork", icon: "upwork", version: "0.2.0", extensionTable: "upwork_jobs", fieldsSchema: {}, roostRules: { kind: "client", roost_when: { reply_status: "won" } } },
      { key: "cold_apps", label: "Cold apps", icon: "job", version: "0.2.0", extensionTable: "job_posts", fieldsSchema: {}, roostRules: { kind: "client", roost_when: { reply_status: "won" } } },
    ],
    oneShotSystems: [{ key: "upwork-intro-vsl", label: "Upwork Intro VSL", huntType: "upwork", take: "intro", template: "upwork", status: "active", isDefault: true, sort: 10 }],
  };
}

export async function selfhostInit() {
  await ensureRoles();
  // imported after the roles exist: db.ts opens its pool from PG_DATABASE_URL at import time
  const { runMigrations } = await import("./migrate.ts");
  await runMigrations();
  log("migrations applied");

  const seed = ownerSeed();
  const dir = mkdtempSync(join(tmpdir(), "eagle-seed-"));
  try {
    writeFileSync(join(dir, `${seed.slug}.json`), JSON.stringify(seed));
    const { seedDir } = await import("./seed.ts");
    await seedDir(dir);
  } finally { rmSync(dir, { recursive: true, force: true }); }
  log(`workspace ${seed.slug} seeded; ${seed.members[0].email} may sign in`);

  const { pool, withWorkspace, workspaceIdBySlug } = await import("./db.ts");
  try {
    if (env.EAGLE_SAMPLE_LEAD !== "0") {
      const ws = (await workspaceIdBySlug(seed.slug))!;
      const n = await withWorkspace(ws, async tx => Number((await tx.query("select count(*) from hunt_items where deleted_at is null")).rows[0].count));
      if (n === 0) {
        const { upsertHuntItem } = await import("./hunts.ts");
        const now = new Date().toISOString();
        await withWorkspace(ws, tx => upsertHuntItem(tx, ws, { source: "SYSTEM", name: "selfhost" }, {
          huntType: "upwork", externalId: "sample-lead-1", target: "Sample lead: Acme Robotics",
          signal: "Needs an AI agent to answer inbound leads (sample row from self-host setup; delete it any time)",
          signalAt: now, fit: 80, stage: "one_shot",   // a planned row, so the default Active view lists it
          upwork: { title: "AI agent for inbound lead replies (sample)", budgetType: "fixed", budgetMinUsd: 500, budgetMaxUsd: 1500, postedAt: now },
          details: { sample: true, post: true },
        }, true));
        log("sample lead added");
      }
    }
  } finally { await pool.end().catch(() => {}); }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  selfhostInit().then(() => log("done"), e => { console.error(`[selfhost] ${e?.message || e}`); process.exit(1); });
}
