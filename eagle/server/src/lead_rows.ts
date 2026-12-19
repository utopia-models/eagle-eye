// UTO-13567 (the owner 12-11, "these lead rows make no sense... during the migration things definitely broke"): a Leads row is a lead.
// Internal and log lines that landed in leads as rows (campaign tallies "MASTER 60 sent, 0 replies | TAILORED ...", event and state
// words "inbox_reply", "idle") are not leads: no list, count or chip includes them. The web keeps the same rule (eagle/ui/static/opt/shared.js junkRow).
const JUNK_WORDS = new Set(["idle", "active", "running", "pending", "ok", "error", "none", "null", "undefined", "unknown", "test", "heartbeat", "ping", "noop"]);

/** True when the text a row would show as its title is a log line or a bare event/state word, not a lead. */
export function isJunkTitle(t: string | null | undefined): boolean {
  const s = String(t ?? "").trim();
  return !s || JUNK_WORDS.has(s.toLowerCase()) || /^[a-z0-9]+(?:[_.:][a-z0-9]+)+$/.test(s) || /^(MASTER|TAILORED)\b/.test(s)
    || /\b\d+ sent,\s*\d+ repl(y|ies)\b/i.test(s) || /\s\|\s*(MASTER|TAILORED)\b/.test(s);
}

/** The row's shown title (Upwork: the job title; the other lanes: the signal, else the target), judged by isJunkTitle. */
/** 12-19 (the Leads page went empty): the SalesBlaster reader's status row (external_id salesblaster_dashboard, details.kind "dashboard",
 *  "SalesBlaster: 0 campaigns, 0 running") is stored in leads so salesblaster.ts can read its campaign/reply lists, but it is not a lead. Its
 *  signal_at moves every read, so it sorted first, the row builder had no lane row for it and page 1 (limit=1) came back with 0 items of 311. */
export const isStatusRow = (r: { external_id?: string | null; details?: { kind?: string | null } | null }): boolean =>
  r.external_id === "salesblaster_dashboard" || r.details?.kind === "dashboard";

export function isJunkLead(r: { title?: string | null; signal?: string | null; target?: string | null; external_id?: string | null; details?: { kind?: string | null } | null }): boolean {
  return isStatusRow(r) || isJunkTitle(r.title || r.signal || r.target);
}
