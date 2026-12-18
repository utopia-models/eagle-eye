// LANE ADAPTERS (UTO-10904): one small adapter per hunt type maps its extension-table data into the ONE Hunt record.
// Five lanes: upwork, founder, cold_apps, sprint, investor. Each adapter is a pure function: its lane's extension row
// and the base hunt row -> the unified fields (source, stop_reason, sends, kit_refs, video, job_id).
// Called by huntHooks.ts beforeHuntWrite to populate the unified fields, and by the readers to never rebuild them in the client.

export const LANES = ["upwork", "founder", "cold_apps", "sprint", "investor"] as const;
export type Lane = (typeof LANES)[number];

export const SOURCES = ["upwork", "ats", "cold", "funding", "investor", "manual", "linkedin", "greenhouse", "lever", "wwr"] as const;

export const STOP_REASONS = [
  "filled", "closed", "held", "stopped", "declined",
  "out_of_scope", "egypt", "in_progress"
] as const;
export type StopReason = (typeof STOP_REASONS)[number];

export interface UnifiedHuntRow {
  source: string;
  stop_reason: string | null;
  sends: number;
  kit_refs: Record<string, unknown>[];
  video: string | null;
  job_id: string | null;
  lane: Lane;
}

interface BaseRow {
  lead_source: string;
  details: Record<string, unknown>;
  vsl_stage?: string;
  stage?: string;
}

interface ExtRow {
  [k: string]: unknown;
}

type Adapter = (base: BaseRow, ext: ExtRow | null) => Partial<UnifiedHuntRow>;

/**
 * Upwork: source = upwork, job_id = the Upwork job id (~0...) pulled from job_url or external_id;
 * stop_reason = filled when the job is gone, stopped when declined; sends = touches sent count (set by the caller).
 */
export const upworkAdapter: Adapter = (base, ext) => {
  const url = String(ext?.job_url ?? "");
  const jobId = url.match(/~0\d{8,}/)?.[0] ?? null;
  const external = String((base.details?.external_id as string) ?? "");
  return {
    source: "upwork",
    job_id: jobId ?? (external.match(/~0\d{8,}/)?.[0] ?? null),
    lane: "upwork",
    stop_reason: base.details?.reject_reason ? "declined" : (base.details?.filled === true ? "filled" : null),
  };
};

/**
 * Founder: source = ats when an application record exists, manual otherwise.
 * job_id = the ATS candidate id the hunter stored as external_id (e.g. workday:46951); stop_reason = out_of_scope for a post no one-shot answers.
 */
export const founderAdapter: Adapter = (base, ext) => ({
  source: base.details?.application != null ? "ats" : "manual",
  job_id: String((base.details?.external_id as string) ?? "") || null,
  lane: "founder",
  stop_reason: base.details?.reject_reason ? "declined" : (base.stage === "passed" ? "out_of_scope" : null),
});

/**
 * Cold apps: source = ats; job_id = external_id; stop_reason = out_of_scope for a rejected post; Regional tag = egypt (paused).
 */
export const coldAppsAdapter: Adapter = (base) => {
  const egypt = base.details?.market === "egypt";
  return {
    source: "ats",
    job_id: String((base.details?.external_id as string) ?? "") || null,
    lane: "cold_apps",
    stop_reason: egypt ? "egypt" : (base.details?.reject_reason ? "declined" : (base.stage === "passed" ? "out_of_scope" : null)),
  };
};

/**
 * Sprint (funding source): source = funding; job_id = the raise signal's own id; stop_reason = held for a sprint paused.
 */
export const sprintAdapter: Adapter = (_base, ext) => ({
  source: "funding",
  job_id: ext ? String(ext.item_id ?? "") || null : null,
  lane: "sprint",
  stop_reason: null,
});

/**
 * Investor: source = investor; job_id = the investor deal id; sends are held -> stop_reason = held until the send door passes.
 */
export const investorAdapter: Adapter = (_base, ext) => ({
  source: "investor",
  job_id: ext ? String(ext.item_id ?? "") || null : null,
  lane: "investor",
  stop_reason: "held",
});

const ADAPTERS: Record<Lane, Adapter> = {
  upwork: upworkAdapter,
  founder: founderAdapter,
  cold_apps: coldAppsAdapter,
  sprint: sprintAdapter,
  investor: investorAdapter,
};

/** The lane of a hunt type key. */
export const laneOfType = (leadSource: string): Lane | null => {
  switch (leadSource) {
    case "upwork": return "upwork";
    case "founder": case "startup": return "founder";
    case "cold_apps": return "cold_apps";
    case "sprint": return "sprint";
    case "investor": return "investor";
    default: return null;
  }
};

/**
 * Run the lane's adapter -> the unified fields to write. ext is the lane's extension row (upwork_jobs / job_posts /
 * funding_signals / investor_signals) or null. The caller still sets sends and kit_refs (both come from touches / oneshot rows).
 */
export function adaptToUnified(leadSource: string, base: BaseRow, ext: ExtRow | null): Partial<UnifiedHuntRow> {
  const lane = laneOfType(leadSource);
  if (!lane) return {};
  return ADAPTERS[lane](base, ext);
}

/**
 * kit_refs for a hunt: the versions of its one-shot job, each with n, variant id, look and mp4. Empty array when none.
 */
export function kitRefsFromVersions(versions: Array<{ n: number; variant_id?: string | null; look?: string | null; mp4_uri?: string | null }>): Record<string, unknown>[] {
  return versions.map(v => ({ n: v.n, variant_id: v.variant_id ?? null, look: v.look ?? null, mp4: v.mp4_uri ?? null }));
}