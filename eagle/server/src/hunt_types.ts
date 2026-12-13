// THE FIVE HUNT TYPES (the owner cards 12-03 ~09:10 ET): upwork, founder, cold_apps, sprint, investor.
//   A type is a kind of target with its own source, fit gate, funnel, SLA and number. The one-shot is the shared build engine under upwork, founder and
//   sprint (never a type); a variant is one versioned way to do one piece inside a type; a market (Egypt) is a tag on the row (details.market), never a type.
// Migration 0038 moved the old rows; this file is the same rule for a writer that still sends an old key, so a stale box cannot bring job_post back.
import type { Tx } from "./db.ts";
import { HttpError } from "./db.ts";

export const HUNT_TYPES = ["upwork", "founder", "cold_apps", "sprint", "investor"] as const;
export type HuntTypeKey = (typeof HUNT_TYPES)[number];
/** Old key -> what it became. job_post and egypt_jobs are split per row (below); funding is a source feeding sprint. */
export const LEGACY_HUNT_TYPES = ["job_post", "egypt_jobs", "funding"] as const;
/** Retired with no successor: they held no rows and no writer (campaigns.yaml dropped their campaigns). */
export const RETIRED_HUNT_TYPES = ["cold_email", "subscription", "videos"] as const;

type Body = { huntType: string; externalId: string; details?: Record<string, any>; oneShotSystem?: string | null; vslStage?: string; stage?: string; subtype?: string | null };

/** A row that carries a build: a one-shot system, a VSL past none, or the build's own stamps. Same rule as migration 0038 (touches are checked there only: a new row has none). */
export function isBuilt(b: Pick<Body, "details" | "oneShotSystem" | "vslStage" | "stage">): boolean {
  const d = b.details ?? {};
  return !!b.oneShotSystem || (!!b.vslStage && b.vslStage !== "none") || b.stage === "one_shot"
    || ["oneshot", "script_slug", "ready_at", "build_started", "eagle_live_slot"].some(k => d[k] != null)
    || ["founder one-shot", "jobs"].includes(d.lane);
}

/** job_post -> founder (a build, or a post the founder queue reads) or cold_apps (an application, or the ATS-board sweep the apply engine reads). */
export function classifyJobPost(b: Pick<Body, "details" | "oneShotSystem" | "vslStage" | "stage">): "founder" | "cold_apps" {
  const d = b.details ?? {};
  if (isBuilt(b)) return "founder";
  return d.application != null || d.poller === "ats-boards" || d.lane === "cold app" ? "cold_apps" : "founder";
}

/** The body an old writer sent, rewritten to the new vocabulary; `existing` = the type the same external id already has (the row's own type wins, so a re-find never forks a row). */
export function mapLegacy(b: Body, existing: string | null): { huntType: string; details: Record<string, any> } {
  const details = { ...(b.details ?? {}) };
  if (b.huntType === "funding") return { huntType: "sprint", details: { source: "funding", ...details } };
  if (b.huntType === "egypt_jobs") return { huntType: existing ?? (isBuilt(b) ? "founder" : "cold_apps"), details: { market: "egypt", ...details } };
  if (b.huntType === "job_post") return { huntType: existing ?? classifyJobPost(b), details };
  return { huntType: b.huntType, details };
}

/** Apply mapLegacy when the workspace no longer has the old key live (a tenant workspace still has its own job_post). Throws 400 for a retired key. */
export async function normalizeHuntType(tx: Tx, b: Body): Promise<void> {
  if ((RETIRED_HUNT_TYPES as readonly string[]).includes(b.huntType)) throw new HttpError(400, `huntType ${b.huntType} is retired: the hunt types are ${HUNT_TYPES.join(", ")}`);
  if (b.huntType === "cold_apps" || b.huntType === "founder") {   // a re-find never forks a row: the sibling type that already holds this post keeps it (an Egypt post built as a one-shot stays founder)
    const sib = b.huntType === "cold_apps" ? "founder" : "cold_apps";
    const ex = (await tx.query("select 1 from hunt_items where external_id = $1 and hunt_type = $2 and deleted_at is null limit 1", [b.externalId, sib])).rows.length;
    const own = (await tx.query("select 1 from hunt_items where external_id = $1 and hunt_type = $2 and deleted_at is null limit 1", [b.externalId, b.huntType])).rows.length;
    if (ex && !own) b.huntType = sib;
    return;
  }
  if (!(LEGACY_HUNT_TYPES as readonly string[]).includes(b.huntType)) return;
  const live = (await tx.query("select 1 from hunt_types where key = $1 and deleted_at is null", [b.huntType])).rows.length > 0;
  if (live) return;
  const ex = (await tx.query("select hunt_type from hunt_items where external_id = $1 and hunt_type in ('founder','cold_apps','sprint') and deleted_at is null limit 1", [b.externalId])).rows[0]?.hunt_type ?? null;
  const m = mapLegacy(b, ex);
  b.huntType = m.huntType; b.details = m.details;
}
