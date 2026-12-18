// fleet#10562 (the owner 12-09): every hunt row shows exactly ONE type label: Startups, Cold apps, Upwork or Investor. The server computes it once; web and app render it.
// Sprint rows are the founder outreach (offer, follow-ups, LinkedIn, dial) so they read Startups (Eagle's decision a). calls / application are not hunts: no label, hidden from the feed (decision b).
// Rename S2 (the owner 12-12): the display name is decoupled from the stored value. The DB still stores `founder` until the value flip; this one map gives every surface
// the new words (Startups, Cold apps) and `lead_type` is the new field name for the stored kind.
// the owner 12-17 ("Cold apps has been merged with startup to be just job boards"): Startups + Cold apps read ONE label, Job boards; stored kinds unchanged.
export type TypeLabel = "Job boards" | "Upwork" | "Investor" | "Contracts";
export const LEAD_TYPE: Record<string, string> = { founder: "startup", startup: "startup", job: "startup", sprint: "startup", funding: "startup", cold_apps: "cold_application", upwork: "upwork", investor: "investor", contract: "gov_contract" };
/** The new name of a stored kind: founder -> startup, cold_apps -> cold_application. Unknown kinds pass through. */
export const leadType = (kind: string | null | undefined): string | null => kind == null ? null : LEAD_TYPE[kind] ?? kind;
/** The old name of a lead type sent by a client that already uses the new one (startup -> founder): the stored value until the value flip. */
const storedKind1 = (t: string) => t === "startup" ? "founder" : t === "cold_application" ? "cold_apps" : t;
/** ?kind= is one kind or a comma list (the Kind filter is multi-select); the startup and cold_application aliases map to the stored words. */
export const storedKind = (t: string | null | undefined): string | undefined => t == null || t === "" ? undefined : t.split(",").map(s => storedKind1(s.trim())).filter(Boolean).join(",") || undefined;
export function typeLabel(leadSource: string | null | undefined): TypeLabel | null {
  switch (leadSource) {
    case "founder": case "startup": case "job": case "sprint": case "funding": case "cold_apps": return "Job boards";
    case "upwork": return "Upwork";
    case "investor": return "Investor";
    case "gov_contract": return "Contracts";   // UTO-19730: SAM.gov notices
    default: return null;
  }
}
