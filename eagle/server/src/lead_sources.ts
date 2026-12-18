// THE FOUR HUNT TYPES (docs/features/hunt-types.md, approved 12-09; was upwork, founder, cold_apps, sprint, investor): upwork (the freelance marketplace lane), founder, cold_apps (the default; contract platforms fold into it), investor (parked).
//   sprint folded into founder with source = funding (migration 0050). An account is a client relationship of Domain accounts (the `accounts` table), never a hunt type (migration 0053).
//   A type is a kind of target with its own source, fit gate, funnel, SLA and number. The one-shot is the shared build engine under upwork, founder and
//   sprint (never a type); a variant is one versioned way to do one piece inside a type; a market (Regional) is a tag on the row (details.market), never a type.
// Migration 0038 moved the old rows; this file is the same rule for a writer that still sends an old key, so a stale box cannot bring job_post back.
import type { Tx } from "./db.ts";
import { HttpError } from "./db.ts";
import { isStartup } from "./lane_names.ts";   // fleet-brdqs: the startup lane under either name

/** The types a leads row can have (sprint folded into founder in migration 0050; a writer that still sends it is mapped by normalizeLeadSource). */
export const HUNT_TYPES = ["upwork", "founder", "cold_apps", "investor", "gov_contract"] as const;   // contract: SAM.gov notices (migration 0092, UTO-19730)
/** The types of the registry (type_versions.lead_source, lead_sources.key): exactly the hunt types. */
export const TYPE_KEYS = HUNT_TYPES;
/** The type a hunt with no better fit gets (contract platforms fold into it), and the type whose sends are parked. */
export const DEFAULT_TYPE = "cold_apps" as const;
export const PARKED_TYPES = ["investor"] as const;
export type LeadSourceKey = (typeof TYPE_KEYS)[number];
/** The video each type owns (lead_sources.video_kind); null = the type has none. Locked names: docs/features/video-types.md. The Account Teardown is a video type of the accounts domain, not of a hunt type. */
export const VIDEO_KINDS = { upwork: "hunt_vsl_upwork", founder: "hunt_vsl_founder", cold_apps: "hunt_vsl_cold_apps", investor: null, gov_contract: null } as const;
/** Old key -> what it became. job_post and egypt_jobs are split per row (below); funding and sprint became founder with source = funding (migration 0050, the owner 12-09). */
export const LEGACY_HUNT_TYPES = ["job_post", "egypt_jobs", "funding", "sprint"] as const;
/** Retired with no successor: they held no rows and no writer (campaigns.yaml dropped their campaigns). */
export const RETIRED_HUNT_TYPES = ["cold_email", "subscription", "videos"] as const;

type Body = { leadSource: string; externalId: string; details?: Record<string, any>; oneShotSystem?: string | null; vslStage?: string; stage?: string; subtype?: string | null };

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
export function mapLegacy(b: Body, existing: string | null): { leadSource: string; details: Record<string, any> } {
  const details = { ...(b.details ?? {}) };
  if (b.leadSource === "funding" || b.leadSource === "sprint") return { leadSource: "founder", details: { source: "funding", ...details } };
  if (b.leadSource === "egypt_jobs") return { leadSource: existing ?? (isBuilt(b) ? "founder" : "cold_apps"), details: { market: "egypt", ...details } };
  if (b.leadSource === "job_post") return { leadSource: existing ?? classifyJobPost(b), details };
  return { leadSource: b.leadSource, details };
}

/** Apply mapLegacy when the workspace no longer has the old key live (a tenant workspace still has its own job_post). Throws 400 for a retired key. */
export async function normalizeLeadSource(tx: Tx, b: Body): Promise<void> {
  if (isStartup(b.leadSource)) b.leadSource = "founder";   // fleet-brdqs: a writer on the new name lands on the stored key until the migrate phase
  if ((RETIRED_HUNT_TYPES as readonly string[]).includes(b.leadSource)) throw new HttpError(400, `leadSource ${b.leadSource} is retired: the hunt types are ${HUNT_TYPES.join(", ")}`);
  if (b.leadSource === "sprint") {   // sprint folded into founder: always, whatever the workspace still has as a type row (the funding extension row rides along as `funding`)
    const m = mapLegacy(b, null);
    b.leadSource = m.leadSource; b.details = m.details; (b as any).source ??= "funding";
    return;
  }
  if (b.leadSource === "cold_apps" || b.leadSource === "founder") {   // a re-find never forks a row: the sibling type that already holds this post keeps it (an Regional post built as a one-shot stays founder)
    const sib = b.leadSource === "cold_apps" ? "founder" : "cold_apps";
    const ex = (await tx.query("select 1 from leads where external_id = $1 and lead_source = $2 and deleted_at is null limit 1", [b.externalId, sib])).rows.length;
    const own = (await tx.query("select 1 from leads where external_id = $1 and lead_source = $2 and deleted_at is null limit 1", [b.externalId, b.leadSource])).rows.length;
    if (ex && !own) b.leadSource = sib;
    return;
  }
  if (!(LEGACY_HUNT_TYPES as readonly string[]).includes(b.leadSource)) return;
  const live = (await tx.query("select 1 from lead_sources where key = $1 and deleted_at is null", [b.leadSource])).rows.length > 0;
  if (live) return;
  const ex = (await tx.query("select lead_source from leads where external_id = $1 and lead_source in ('founder','cold_apps') and deleted_at is null limit 1", [b.externalId])).rows[0]?.lead_source ?? null;
  const m = mapLegacy(b, ex);
  b.leadSource = m.leadSource; b.details = m.details;
}
