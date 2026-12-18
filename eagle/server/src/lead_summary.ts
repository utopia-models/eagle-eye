import { NOT_OUTREACH } from "./timeline_data.ts";
import { rewriteDemoHost } from "./demo_url.ts";
// UTO-10735 (the owner 12-08: "Hunt page on mobile is very weak"): ONE summary of a hunt for the detail page, computed here so the web page and the
// native app draw the same thing (copy of Huntr / Teal job-tracker detail): company, role, lane, funnel stage, stop reason, one next action,
// what was actually sent (with links), and the fit. A video is only a supplement and is not part of this.
// Pure: reads the v2 row (v2.ts rowsFrom + outcome) and, for a founder application, the applications.db record (outcome.ts applicationDetail).

export type SentItem = { key: string; label: string; value: string | null; href: string | null; text: string | null };
export type Summary = {
  company: string | null; role: string; lane: string; job_ref: string | null;   // UTO-10736: the job id (ATS candidate id / Upwork job id)
  stage: { key: "found" | "applied" | "sent" | "replied" | "interview"; label: string };
  stopped: { reason: string; at: string | null } | null;
  next: { text: string; href: string | null };
  sent: SentItem[]; answers: [string, string][];
  fit: { score: number | null; why: string | null; checks: [string, boolean][] };
};

const LANE: Record<string, string> = { upwork: "Upwork", founder: "Job boards", cold_apps: "Job boards", job: "Job post", egypt_jobs: "Regional jobs", client: "Client", network: "Network" };
export const STAGE_LABEL = { found: "Lead", applied: "Applied", sent: "Sent", replied: "Replied", interview: "Interview" } as const;
const clip = (s: unknown, n = 4000) => String(s ?? "").slice(0, n);

export function summaryOf(row: any, app: any = null): Summary {
  const o = row.outcome ?? null, st = row.state ?? {}, one = row.oneshot ?? null, tl = Array.isArray(row.timeline) ? row.timeline : [];
  const tracker = String(row.tracker?.latest?.kind ?? ""), act: any[] = row.activity ?? [];
  const interview = /interview/i.test(tracker) || act.some(e => /interview/i.test(String(e.what)));
  const replied = o?.key === "replied" || (row.reply_count ?? 0) > 0 || act.some(e => /^Reply/.test(String(e.what)));
  const sent = replied || interview || o?.key === "sent" || o?.key === "submitted" || st.key === "sent" || tl.some((x: any) => x.key === "sent" && x.state === "done") || !!app?.submitted;
  // an application alone is not outreach: with a submitted application and no email / LinkedIn / proposal touch sent, the stage is Applied (Linear's status model: the latest real event names the status)
  const tlKey = String(row.tl?.status?.key ?? ""), appliedOnly = sent && !replied && !interview && (o?.key === "submitted" || !!app?.submitted) && o?.key !== "sent"
    && !tl.some((x: any) => x.key === "sent" && x.state === "done") && (tlKey === "" || tlKey === "applied" || tlKey === "found")
    && !(Array.isArray(row.tl?.steps) ? row.tl.steps : []).some((x: any) => x.state === "done" && !NOT_OUTREACH.has(x.key));
  const stageKey = interview ? "interview" : replied ? "replied" : appliedOnly ? "applied" : sent ? "sent" : "found";

  const declined = row.tl?.declined ?? null;
  const stopWhy = one?.stop_reason || row.review?.reason || declined?.reason || (st.key === "stopped" ? st.why : null) || null;
  // UTO-13567: and the list's own verdict (v2Hunt's not_sending_reason: skipped, refused, held, below the fit floor) when the timeline has no such step
  const notWorking = !sent && row.not_sending_reason ? String(row.not_sending_reason) : null;
  // UTO-13568 (#8051 said "Being built and sent by the fleet" beside "Will not be sent"): the rebuilt timeline's own verdict (timeline.ts: a "Will not be sent" or "Not sent" step) is a stop too,
  // so the head and the timeline read one fact. A row that went out is never stopped by it.
  const tlSteps: any[] = Array.isArray(row.tl?.steps) ? row.tl.steps : [];
  const never = sent ? null : tlSteps.find((x: any) => x.state === "failed" && (x.key === "stopped" || x.key === "skipped")) ?? null;
  const stopped = (row.review?.status === "stopped" || one?.stopped_at || declined || st.key === "stopped" || o?.key === "applying" && /^(Skipped|Duplicate|Apply blocked)/.test(o.label))
    ? { reason: stopWhy || (o?.key === "applying" ? [o.label, o.detail].filter(Boolean).join(": ") : "Stopped"), at: one?.stopped_at ?? declined?.at ?? null }
    : never ? { reason: String(never.why || never.label || "Will not be sent"), at: never.at ?? null }
    : notWorking ? { reason: notWorking, at: null } : null;

  const url: string | null = row.url ?? null;
  const letter = row.letter?.text ?? (row.resume?.state === "sent" ? row.resume.text : null) ?? null;
  const proposalId = row.letter?.proposal_id ?? tl.find((x: any) => x.key === "sent")?.proposal_id ?? null;
  const resumePdf = row.resume?.resume_url ?? o?.resume?.pdf ?? null;
  const resumeVariant = o?.resume?.variant ?? app?.resume_variant ?? row.founder?.resume?.file ?? null;
  const demo = rewriteDemoHost(row.demo_url ?? one?.demo_url ?? null);
  const isUpwork = row.kind === "upwork";
  const answers: [string, string][] = Array.isArray(app?.answers) ? app.answers : [];
  const S: SentItem[] = [];
  const add = (key: string, label: string, value: string | null, href: string | null, text: string | null = null) => { if (value || href || text) S.push({ key, label, value, href, text }); };
  add("post", "Job post", url ? new URL(url, "https://x.invalid").host.replace(/^www\./, "") : null, url);
  add("resume", "Resume", resumeVariant ?? (resumePdf ? "PDF" : null), resumePdf);
  if (answers.length) add("answers", "Screening answers", answers.length + " answered", null);
  if (letter) add(isUpwork ? "proposal" : "cover", isUpwork ? "Proposal text" : "Cover letter", null, null, clip(letter));
  if (proposalId) add("proposal-link", "Upwork proposal", String(proposalId), "https://www.upwork.com/nx/proposals/" + encodeURIComponent(String(proposalId)));
  add("demo", "Demo link", demo, demo);
  if (app?.state && !app.submitted) add("application", "Application", [app.state, app.confirm_state].filter(Boolean).join(" · "), null);
  else if (app?.submitted) add("application", "Application", "submitted" + (app.confirm_state ? " · " + app.confirm_state : ""), null);

  let next: Summary["next"];
  if (notWorking && stopped?.reason === notWorking) next = { text: "Not working this lead: " + notWorking, href: null };
  else if (stopped) next = { text: "Stopped: nothing more to do", href: null };
  else if (row.next?.what && stageKey !== "replied" && stageKey !== "interview") {   // the owner 12-11: the open next_steps row (what, owner, overdue) is the lead's next action
    const due = row.next.due_at ? Date.parse(row.next.due_at) : NaN, late = !isNaN(due) && due < Date.now() ? ", overdue since " + new Date(due).toISOString().slice(0, 10) : "";
    next = { text: `${row.next.what} (${row.next.owner}${late})${stageKey === "sent" || stageKey === "applied" ? "; sent, no reply" : ""}`, href: null };
  }
  else if (stageKey === "interview") next = { text: "Prepare for the interview", href: null };
  else if (stageKey === "replied") next = { text: "Answer their reply", href: url };
  else if (o?.key === "applying" || /needs_answers|blocked|unfilled/.test(String(app?.state ?? ""))) next = { text: "Fix the application: " + (o?.label ?? app?.state), href: url };
  else if (row.review?.status === "ready") next = { text: "Review the video and send", href: null };
  else if (stageKey === "sent" || stageKey === "applied") next = { text: "Wait for a reply", href: null };
  else next = { text: "Being built; it is sent when ready", href: null };

  const checks: [string, boolean][] = row.fitChecks && typeof row.fitChecks === "object" ? Object.entries(row.fitChecks).map(([k, v]) => [k, !!v]) : [];
  // UTO-13568: ONE fit. The Fit card shows the same value as the row's Fit chip (the first "fit" fact, index.html rowHTML), else the founder score, else the row's own.
  const factFit = (row.facts ?? []).find((f: any) => f?.[0] === "fit")?.[1];
  const fit = factFit != null && !isNaN(Number(factFit)) ? Number(factFit) : typeof row.founder?.fit === "number" ? row.founder.fit : typeof row.fit === "number" ? row.fit : null;
  return {
    company: row.client || row.founder?.company || null, role: row.title ?? "", lane: LANE[row.kind] ?? row.kind ?? "Lead", job_ref: row.job_ref ?? null,
    stage: { key: stageKey, label: STAGE_LABEL[stageKey] }, stopped, next, sent: S, answers,
    fit: { score: fit == null ? null : Number(fit), why: row.founder?.fit_reason ?? null, checks },
  };
}
