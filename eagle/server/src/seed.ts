// Seed command: workspaces, members and hunt types come from a private config directory, never from migrations.
//   npm run seed -- <dir>      (or EAGLE_SEED_DIR=<dir>)
// <dir>/*.json, one file per workspace:
//   { "slug": "acme", "name": "Acme", "members": [{ "email": "you@example.com", "name": "A", "role": "owner|member|viewer" }],
//     "oneShotSystems": [{ "key": "upwork-intro", "label": "Upwork Intro VSL", "leadSource": "upwork", "take": "intro", "isDefault": true }],
//     "leadSources": [{ "key": "upwork", "label": "Upwork", "icon": "upwork", "version": "0.2.0", "extensionTable": "upwork_jobs", "fieldsSchema": {}, "accountRules": {} }] }
// Idempotent: re-running updates labels/rules and never deletes. Files starting with "_" are skipped (templates). See seed/_template.json.
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { asOwner, pool } from "./db.ts";
import { OWNER } from "./owner.ts";

export type OneShotSystemSeed = { key: string; label: string; leadSource: string; take?: string; template?: string | null; status?: string; isDefault?: boolean; description?: string | null; sort?: number };
export type SeedFile = { slug: string; name: string; members?: { email: string; name?: string; role?: string }[];
  oneShotSystems?: OneShotSystemSeed[];
  leadSources?: { key: string; label: string; icon?: string; version?: string; extensionTable?: string | null; fieldsSchema?: unknown; accountRules?: unknown }[] };

export function readSeeds(dir: string): SeedFile[] {
  return readdirSync(dir).filter(f => f.endsWith(".json") && !f.startsWith("_")).sort().map(f => {
    const s = JSON.parse(readFileSync(`${dir}/${f}`, "utf8")) as SeedFile;
    if (!s.slug || !/^[a-z0-9-]+$/.test(s.slug) || !s.name) throw new Error(`${f}: slug (a-z0-9-) and name are required`);
    return s;
  }).sort((a, b) => Number(b.slug === OWNER) - Number(a.slug === OWNER));   // the owner workspace first
}

export async function seedDir(dir: string): Promise<string[]> {
  const out: string[] = [];
  for (const s of readSeeds(dir)) {
    await asOwner(async tx => {
      const ws = (await tx.query(`insert into workspaces (slug, name) values ($1, $2)
        on conflict (slug) do update set name = excluded.name, deleted_at = null returning id`, [s.slug, s.name])).rows[0].id;
      for (const m of s.members ?? [])
        await tx.query(`insert into workspace_members (workspace_id, email, name, role) values ($1, $2, $3, $4)
          on conflict (workspace_id, email) do update set name = excluded.name, role = excluded.role, deleted_at = null`, [ws, m.email, m.name ?? m.email, m.role ?? "owner"]);
      for (const t of s.leadSources ?? [])
        await tx.query(`insert into lead_sources (workspace_id, key, label, icon, version, extension_table, fields_schema, account_rules)
          values ($1, $2, $3, $4, $5, $6, $7::jsonb, $8::jsonb)
          on conflict (workspace_id, key) do update set label = excluded.label, icon = excluded.icon, version = excluded.version,
            extension_table = excluded.extension_table, fields_schema = excluded.fields_schema, account_rules = excluded.account_rules, deleted_at = null`,
          [ws, t.key, t.label, t.icon ?? null, t.version ?? "0.1.0", t.extensionTable ?? null, JSON.stringify(t.fieldsSchema ?? {}), JSON.stringify(t.accountRules ?? {})]);
      for (const o of s.oneShotSystems ?? [])
        await tx.query(`insert into one_shot_systems (workspace_id, key, label, lead_source, take, template, status, is_default, description, sort)
          values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
          on conflict (workspace_id, key) do update set label = excluded.label, lead_source = excluded.lead_source, take = excluded.take, template = excluded.template,
            status = excluded.status, is_default = excluded.is_default, description = excluded.description, sort = excluded.sort, deleted_at = null`,
          [ws, o.key, o.label, o.leadSource, o.take ?? "intro", o.template ?? null, o.status ?? "active", o.isDefault ?? false, o.description ?? null, o.sort ?? 0]);
    });
    out.push(s.slug);
  }
  // oneshot_ws() (migration 0031) names the owner workspace for the one-shot engine's OS users; point it at this deployment's owner.
  if (out.includes(OWNER) && /^[a-z0-9-]+$/.test(OWNER))
    await asOwner(tx => tx.query(`create or replace function oneshot_ws() returns uuid language sql stable security definer set search_path = public as $$
      select id from workspaces where slug = '${OWNER}' and deleted_at is null $$`));
  return out;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const dir = process.argv[2] || process.env.EAGLE_SEED_DIR;
  if (!dir) { console.error("usage: npm run seed -- <dir of <slug>.json files>"); process.exit(2); }
  seedDir(dir).then(s => { console.log("seeded", s.join(", ") || "(nothing)"); return pool.end(); }, e => { console.error(e); process.exit(1); });
}
