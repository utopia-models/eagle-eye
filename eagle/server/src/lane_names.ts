// lane_names.ts: the TS twin of lib/lanes/lane_names.py (fleet-brdqs; the founder -> startup rename as a parallel change,
// https://martinfowler.com/bliki/ParallelChange.html). Expand phase: every reader accepts both names; the DB keeps storing `founder`
// (leads.lead_source, lead_sources.key, oneshot_jobs.kind) until the migrate phase flips the writers.
export const LANE = "startup" as const;
export const OLD = "founder" as const;
export const STARTUP_KINDS = [LANE, OLD] as const;
/** Old name -> new name. */
export const NAMES: Record<string, string> = { founder: "startup", founder_email: "startup_email", founder_linkedin: "startup_linkedin" };
const OLD_OF: Record<string, string> = Object.fromEntries(Object.entries(NAMES).map(([o, n]) => [n, o]));
/** The new name for an old or new name; anything else unchanged. */
export const canon = (s: string | null | undefined): string | null | undefined => s == null ? s : NAMES[s.trim().toLowerCase()] ?? s;
/** The stored (old) name for a new one: what the DB holds until the migrate phase. */
export const stored = (s: string | null | undefined): string | null | undefined => s == null ? s : OLD_OF[s.trim().toLowerCase()] ?? s;
/** True for the startup lane under either name. */
export const isStartup = (s: unknown): boolean => typeof s === "string" && (STARTUP_KINDS as readonly string[]).includes(s.trim().toLowerCase());
