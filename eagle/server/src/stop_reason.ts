// UTO-10698 (fleet#11797 D2, the owner 12-08: "most hunts are not going all the way through" and he wants to see why on each row).
// ONE field on the hunts API row, `stop_reason`: the plain-words answer to "why is this not sent?" for every unfinished row. Pure: the web row and the native
// app only draw it. Sources, in order: the review stop / the one-shot's stop_reason / the owner's decline, the fit reject (details.reject_reason),
// the application's own record (applications.db application_timing: status, result.detail, confirm_state), the site-level facts (an aggregator board has no submitter, Lever asks for a
// captcha), and last the first step the timeline is still waiting on. No codes: a driver name, a status word or a rule path never reaches the row.

export type AppStop = { status: string | null; detail: string | null; confirm_state: string | null };
export type StopIn = {
  kind?: string | null; url?: string | null; external_id?: string | null;
  sent: boolean;                                   // a send went out (state sent, or a submitted / sent / replied outcome)
  review?: { status?: string | null; reason?: string | null } | null;
  oneshot?: { stop_reason?: string | null; stopped_at?: string | null } | null;
  declined?: { reason?: string | null } | null;
  rejectReason?: string | null;                    // details.reject_reason
  app?: AppStop | null;                            // the application's own record
  outcome?: { key?: string | null; label?: string | null; detail?: string | null } | null;
  steps?: { key: string; label: string; state: string; why?: string | null }[] | null;   // the row's timeline (hunt_state.ts)
};

const clip = (s: string, n = 160) => { const t = s.replace(/\s+/g, " ").trim(); return t.length > n ? t.slice(0, n - 1).trimEnd() + "…" : t; };
const sentence = (s: string) => { const t = clip(s); return t ? t[0].toUpperCase() + t.slice(1) : t; };

/** Board hosts whose posts no submitter reaches (oneshot/founder/rate99.py UNROUTED). */
const AGGREGATOR = /(^|\.)(himalayas\.app|weworkremotely\.com|remoteok\.com|remoteok\.io)$/i;
const host = (u?: string | null) => { try { return new URL(String(u)).host.replace(/^www\./, ""); } catch { return ""; } };

/** fleet#10562: the aggregator-board stop words of a url, or null (no submitter reaches these boards, so the row is never sent). */
export const noSubmitter = (url?: string | null): string | null => { const h = host(url); return AGGREGATOR.test(h) ? "No submitter for this site: nothing can send an application to " + h : null; };

/** The ATS / driver words of an application record said plainly. Unknown text is kept (it is already words), minus driver names and rule paths. */
export function plainDetail(raw: string | null | undefined): string | null {
  let t = String(raw ?? "").replace(/\s+/g, " ").trim();
  if (!t || t === "None" || t === "null") return null;
  t = t.replace(/^apply\.py driver [\w-]+:\s*/i, "").replace(/^filtered_low_fit:\s*/i, "");
  if (/^filtered_low_fit\b/i.test(t) || /^job rules:/i.test(t) && /filtered_low_fit/.test(raw ?? "")) return "Filtered out: the job does not fit";
  if (/^human_submit_required\b/i.test(t)) return "Needs a person to submit it by hand";
  if (/^closed\b/i.test(t)) return "The posting is closed";
  t = t.replace(/\s*\((?:fit|held|rule|reason)\/[^)]*\)?/gi, "").replace(/^job rules \(([^)]*)\):\s*/i, (_m, g) => "Job rules (" + g + "): ");
  t = t.replace(/\s*\((?:[a-z]+):[\w-]+\)/gi, "").replace(/;\s*not submitted$/i, "").replace(/^job rules:\s*job rules/i, "Job rules");
  return t ? sentence(t) : null;
}

/** With no detail text, the application's status said plainly. */
const STATUS: Record<string, string> = {
  detected: "Lead, waiting for its application to be prepared", prepared: "Application prepared, waiting for the submit step", submitting: "Being submitted now",
  unconfirmed: "Submitted, but the site never confirmed it", needs_answers: "Needs answers to screening questions", unfilled: "Required questions with no honest answer on file",
  blocked: "The apply engine was blocked on this posting", error: "The apply engine hit an error", skipped: "Skipped", duplicate: "Already applied to this role",
  refused: "Refused by the job rules", out_of_scope: "Out of scope for what the fleet applies to",
};

export function appStopText(a: AppStop | null | undefined): string | null {
  if (!a || a.status === "submitted") return null;
  const st = String(a.status ?? "").toLowerCase(), d = plainDetail(a.detail), base = STATUS[st] ?? (st ? sentence(st.replace(/_/g, " ")) : null);
  if (a.confirm_state === "unconfirmed" && !d && (st === "unconfirmed" || !STATUS[st])) return STATUS.unconfirmed;
  if (d && /^job rules/i.test(d)) return clip(d, 200);
  if (d && base && ["skipped", "duplicate", "refused", "blocked", "out_of_scope", "unconfirmed", "error"].includes(st) && !d.toLowerCase().startsWith(base.toLowerCase().slice(0, 12))) return clip(base + ": " + d.charAt(0).toLowerCase() + d.slice(1), 200);
  return d ?? base;
}

/** The plain stop reason of one unfinished row, or null for a finished one (sent / submitted / replied). */
export function stopReasonOf(r: StopIn): string | null {
  if (r.sent) return null;
  const one = r.oneshot?.stop_reason, rv = r.review?.status === "stopped" ? r.review.reason : null;
  const why = one || rv || r.declined?.reason;
  if (why) return sentence(plainDetail(why) ?? why);
  if (r.rejectReason) return sentence(r.rejectReason.replace(/^Dropped at intake:?\s*/i, "Dropped at intake: "));
  const o = r.outcome, a = r.app, h = host(r.url ?? r.external_id), notUp = r.kind !== "upwork";
  const hasDetail = !!plainDetail(a?.detail) || !!plainDetail(o?.key === "applying" ? o.detail : null);
  // a site no submitter reaches, and a site that asks for a captcha, say so when the application record gives no words of its own
  if (!hasDetail && notUp && AGGREGATOR.test(h)) return "No submitter for this site: nothing can send an application to " + h;
  if (!hasDetail && notUp && /(^|\.)lever\.co$/i.test(h)) return "Waiting on captcha: Lever asks for one a person must solve";
  const app = appStopText(a);
  if (app) return app;
  if (o?.key === "applying") return sentence(plainDetail(o.detail) ?? o.label ?? "Application not finished");
  const wait = (r.steps ?? []).find(s => s.state !== "done" && s.key !== "posted" && s.key !== "recorded")   // fleet#10562: videos never block, so no row waits on a recording;
  if (wait?.why) return sentence(wait.why);
  if (wait) return wait.state === "failed" ? "Stuck at " + wait.label.toLowerCase() : wait.key === "sent" ? "Built, waiting to be sent" : "Waiting on: " + wait.label.toLowerCase();
  return "Not sent yet";
}
