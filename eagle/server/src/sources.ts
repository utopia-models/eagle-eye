// Lead-source families a workspace can pause (the owner 12-16: "within Eagle Eye there should be an option to pause leads ... job boards ... we are not bidding on contracts").
// ONE source of truth: workspace_settings key 'sources' = { <family>: { enabled, paused_at, reason } }. The leads API, the matchers and the pullers all read it here.
// Prior art: Linear/Attio source and view toggles (https://linear.app/docs/filters). A pause hides and stops; it never deletes a row, and resume brings everything back.
import { withWorkspace, HttpError } from "./db.ts";
import { slugOf } from "./tenant.ts";
import { OWNER } from "./owner.ts";

export const FAMILIES = ["job_boards", "freelance_marketplaces", "government_contracts"] as const;
export type Family = typeof FAMILIES[number];
export type SourceState = { enabled: boolean; paused_at: string | null; reason: string | null };
export type Sources = Record<Family, SourceState>;

/** lead_source keys (lead_sources.ts) per family. Investor is none of the three and is never paused here. */
export const FAMILY_TYPES: Record<Family, string[]> = { job_boards: ["founder", "sprint", "cold_apps"], freelance_marketplaces: ["upwork"], government_contracts: ["gov_contract"] };
export const FAMILY_LABEL: Record<Family, string> = { job_boards: "Job boards", freelance_marketplaces: "Freelance marketplaces", government_contracts: "Government contracts" };
export const familyOf = (type: string): Family | null => FAMILIES.find(f => FAMILY_TYPES[f].includes(type)) ?? null;

const on = (): SourceState => ({ enabled: true, paused_at: null, reason: null });
/** the owner's own workspace starts with Government contracts paused (12-16: not bidding on contracts); every other workspace starts with all three on. */
export const defaultSources = (owner: boolean): Sources => ({ job_boards: on(), freelance_marketplaces: on(),
  government_contracts: owner ? { enabled: false, paused_at: "2026-12-16T00:00:00.000Z", reason: "Not bidding on contracts" } : on() });

/** The stored value merged over the defaults; junk keys and wrong types are ignored, so a bad row can never pause or unpause by accident. */
export function normalize(stored: unknown, owner: boolean): Sources {
  const out = defaultSources(owner), s: any = stored && typeof stored === "object" ? stored : {};
  for (const f of FAMILIES) {
    const v = s[f]; if (!v || typeof v !== "object" || typeof v.enabled !== "boolean") continue;
    out[f] = { enabled: v.enabled, paused_at: v.enabled ? null : typeof v.paused_at === "string" ? v.paused_at : null, reason: v.enabled || typeof v.reason !== "string" ? null : v.reason.slice(0, 200) };
  }
  return out;
}

const TTL_MS = 5000, cache = new Map<string, { at: number; s: Sources }>();
export async function sourcesOf(ws: string): Promise<Sources> {
  const c = cache.get(ws); if (c && Date.now() - c.at < TTL_MS) return c.s;
  const row = (await withWorkspace(ws, tx => tx.query("select value from workspace_settings where key = 'sources'"))).rows[0];
  const s = normalize(row?.value, (await slugOf(ws)) === OWNER);
  cache.set(ws, { at: Date.now(), s });
  return s;
}
/** The lead_source keys this workspace has paused. */
export async function pausedTypes(ws: string): Promise<Set<string>> {
  const s = await sourcesOf(ws);
  return new Set(FAMILIES.filter(f => !s[f].enabled).flatMap(f => FAMILY_TYPES[f]));
}
export async function isPaused(ws: string, type: string): Promise<boolean> { const f = familyOf(type); return !!f && !(await sourcesOf(ws))[f].enabled; }

export async function sourcesView(ws: string) {
  const s = await sourcesOf(ws);
  const n = new Map<string, number>((await withWorkspace(ws, tx => tx.query("select lead_source, count(*)::int n from leads where deleted_at is null group by 1"))).rows.map((r: any) => [r.lead_source, r.n]));
  const families = FAMILIES.map(f => ({ key: f, label: FAMILY_LABEL[f], types: FAMILY_TYPES[f], ...s[f], leads: FAMILY_TYPES[f].reduce((a, t) => a + (n.get(t) ?? 0), 0) }));
  return { families, paused: families.filter(f => !f.enabled).length };
}

export async function putSources(ws: string, patch: unknown): Promise<Sources> {
  const p: any = patch && typeof patch === "object" ? patch : {};
  const m: Record<string, any> = p.sources && typeof p.sources === "object" ? p.sources : p.family ? { [p.family]: { enabled: p.enabled, reason: p.reason } } : {};
  const keys = Object.keys(m);
  if (!keys.length) throw new HttpError(400, "send { sources: { <family>: { enabled, reason? } } } or { family, enabled }");
  const bad = keys.find(k => !(FAMILIES as readonly string[]).includes(k) || typeof m[k]?.enabled !== "boolean");
  if (bad) throw new HttpError(400, `unknown family or missing enabled: ${bad}. Families: ${FAMILIES.join(", ")}`);
  const now = new Date().toISOString();
  const out = await withWorkspace(ws, async tx => {
    await tx.query("insert into workspace_settings (workspace_id, key, value) values ($1,'sources','{}'::jsonb) on conflict (workspace_id, key) do nothing", [ws]);   // a row to lock: two first PUTs never overwrite each other
    const cur = normalize((await tx.query("select value from workspace_settings where key = 'sources' for update")).rows[0]?.value, (await slugOf(ws)) === OWNER);
    for (const k of keys as Family[]) {
      const was = cur[k], v = m[k];
      cur[k] = v.enabled ? on() : { enabled: false, paused_at: was.enabled ? now : was.paused_at ?? now, reason: typeof v.reason === "string" && v.reason.trim() ? v.reason.trim().slice(0, 200) : was.enabled ? null : was.reason };
    }
    await tx.query("insert into workspace_settings (workspace_id, key, value) values ($1,'sources',$2::jsonb) on conflict (workspace_id, key) do update set value = excluded.value, updated_at = now()", [ws, JSON.stringify(cur)]);
    return cur;
  });
  cache.delete(ws);   // after the commit, so a read in between never re-caches the old value
  return out;
}
export const dropSourcesCache = () => cache.clear();
