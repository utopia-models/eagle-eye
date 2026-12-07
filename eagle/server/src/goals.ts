// GOALS strip (fleet#6125): the tenant view's compact goals panel. The tenant's goals loop writes goals-status.json
// (milli-fleet goals_drive.py: {tracks, at, checks: {<id>: {status, summary, value, threshold} | {status:"unknown", why}}, features, filed});
// the file's path is `goalsStatus` in tenants/<slug>.json. Real data only: a check that is not literally green or red is "unknown", and an
// unreadable file shows as unknown, never as green. A tenant with `goalsHideWhenMissing` (the owner: our own engine file) shows no strip until the file exists.
import { readFileSync, existsSync, mkdirSync, writeFileSync, renameSync } from "node:fs";
import { dirname } from "node:path";
import { HttpError } from "./db.ts";
import { tenantConfig } from "./tenant.ts";

export type GoalCheck = { id: string; status: "green" | "red" | "unknown"; summary: string | null; value: number | string | null; threshold: number | string | null; why: string | null };
export type GoalsStrip = { available: boolean; unreadable?: boolean; why?: string; at: string | null; tracks: string[]; checks: GoalCheck[]; counts: { green: number; red: number; unknown: number } };

const scalar = (v: unknown) => typeof v === "number" || typeof v === "string" ? v : null;

export function goalsStrip(slug: string): GoalsStrip {
  const cfg = tenantConfig(slug), path = cfg.goalsStatus;
  const none = (o: Partial<GoalsStrip>): GoalsStrip => ({ available: false, at: null, tracks: [], checks: [], counts: { green: 0, red: 0, unknown: 0 }, ...o });
  if (!path) return none({});
  if (!existsSync(path)) return cfg.goalsHideWhenMissing ? none({}) : none({ available: true, unreadable: true, why: "goals-status.json not found" });
  let j: any;
  try { j = JSON.parse(readFileSync(path, "utf8")); } catch (e) { return none({ available: true, unreadable: true, why: "goals-status.json is not readable JSON" }); }
  if (!j || typeof j !== "object" || typeof j.checks !== "object" || !j.checks) return none({ available: true, unreadable: true, why: "goals-status.json has no checks" });
  const checks: GoalCheck[] = Object.entries<any>(j.checks).map(([id, c]) => ({
    id, status: c?.status === "green" || c?.status === "red" ? c.status : "unknown",
    summary: typeof c?.summary === "string" ? c.summary : null, value: scalar(c?.value), threshold: scalar(c?.threshold), why: typeof c?.why === "string" ? c.why : null }));
  const counts = { green: 0, red: 0, unknown: 0 };
  for (const c of checks) counts[c.status]++;
  return { available: true, at: typeof j.at === "string" ? j.at : null, tracks: Array.isArray(j.tracks) ? j.tracks.filter((t: unknown) => typeof t === "string") : [], checks, counts };
}

/** POST /rest/goals: the tenant's goals loop pushes its goals-status.json (for a tenant whose loop cannot reach this box). Generic: the slug comes from the token's
 *  workspace and the path from that tenant's `goalsStatus`. Validated like the reader (an object with `checks`), written atomically. */
export function writeGoals(slug: string, body: unknown) {
  const path = tenantConfig(slug).goalsStatus;
  if (!path) throw new HttpError(422, `tenant ${slug} has no goalsStatus path`);
  const j = body as any;
  if (!j || typeof j !== "object" || Array.isArray(j) || !j.checks || typeof j.checks !== "object" || Array.isArray(j.checks)) throw new HttpError(422, "body must be goals-status.json: an object with `checks`");
  const text = JSON.stringify(j);
  if (text.length > 2_000_000) throw new HttpError(413, "goals-status.json too large");
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, text); renameSync(tmp, path);
  return { checks: Object.keys(j.checks).length, at: typeof j.at === "string" ? j.at : null };
}
