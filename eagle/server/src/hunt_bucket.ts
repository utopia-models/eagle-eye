// UTO-10736 (the owner 12-08: "Hunt list = ONLY hunts planned to send + sent; skipped/held hide behind one Not sending (N) filter with the reason").
// ONE pure rule that splits the hunt list into `sending` (planned to send, or sent) and `not_sending` (refused, skipped, held, out of scope, declined, stopped),
// with a plain reason on every not_sending row. The reason is the one the hunt page already shows (UTO-10735 lead_summary.ts stop reason: the one-shot's stop_reason /
// the review stop / the application's own refusal); this file adds no second stop_reason field, it only picks it. Same rule feeds the web and the app.

export type Bucket = "sending" | "not_sending";
export type BucketIn = {
  sent: boolean;                                  // a send went out (state sent, or a submitted/sent/replied outcome): always listed under sending
  type: string;
  fitOk: string | null;                           // the light row's fit verdict: "false" = declined
  planned: boolean;                               // feed.ts plannedRow: a fit post that is built or answered
  stop: string | null;                            // review.ts stopped reason / one-shot stop_reason, when the review says stopped
  stopReason?: string | null;                     // UTO-10904: unified stop_reason from leads (for investor/held rows)
  outcome?: { key: string; label: string; detail?: string | null } | null;
  rejectReason?: string | null;                   // details.reject_reason, read for the page's rows only
  job?: JobFacts | null;                          // fleet#10562 (the owner 12-09): the one-shot job's own verdict, read from oneshot_jobs.doc
};
/** What the one-shot job says about whether it will be sent (oneshot_jobs.doc): state, send_off.why, stop_reason, fit. */
export type JobFacts = { state?: string | null; sendOff?: string | null; stopReason?: string | null; fit?: number | null;
  appStatus?: string | null; appText?: string | null; noSubmitter?: string | null };   // the application's own record (applications.db) and the board's: cold / founder rows
const APP_REFUSED = new Set(["refused", "skipped", "duplicate", "out_of_scope"]);
export const FIT_FLOOR = 70;   // eagle/recorder/feed.py FIT_MIN: an Upwork post under it is never built or sent
export type Bucketed = { bucket: Bucket; reason: string | null };

/** Application states that mean the ATS or the apply engine will not send this one (outcome.ts APP_LABEL). The others (needs answers, unfilled, error, detected) are still planned. */
const REFUSED = new Set(["Skipped", "Duplicate", "Apply blocked"]);
const clip = (s: string) => s.replace(/\s+/g, " ").trim().slice(0, 160);

/** UTO-11288 (UTO-10736 false-done: held / refused / errored cold apps still sat on the sending list): application records that mean this one is not going out as it stands.
 *  The apply engine errored, the contact-hold refused or held it, or the post has no apply address. Needs-answers / unfilled / prepared rows stay planned. */
const APP_DEAD = /^(Apply error|no apply address)/i, APP_HELD = /contact-hold:|deny:held|\bREFUSED\b/i;
const appDead = (o?: { label: string; detail?: string | null } | null): string | null => {
  if (!o) return null;
  if (APP_DEAD.test(o.label)) return clip(/^Apply error/i.test(o.label) ? ["Apply error", o.detail].filter(Boolean).join(": ") : o.label);
  if (APP_HELD.test(o.detail ?? "")) return clip("Held: " + String(o.detail).replace(/^contact-hold:\s*/i, ""));
  return null;
};

/** fleet#10562 (the owner 12-09, repeat of UTO-10736: "if we decide not to send, I don't need to see it"): the job's own reason it will not go out, or null.
 *  skipped, blocked (retries exhausted), a send_off (stopped / expired: not sent in window), a stop_reason, or an Upwork fit under the floor. */
export function jobNotSending(type: string, j?: JobFacts | null): string | null {
  if (!j) return null;
  const plain = (s: string) => clip(s.replace(/^stopped:\s*/i, ""));
  if (j.sendOff) return plain(j.sendOff);
  if (j.stopReason) return plain(j.stopReason);
  if (j.state === "skipped") return "Skipped: no Build will answer this post";
  if (j.state === "blocked") return "Blocked: the build failed after its retries";
  if (j.appStatus && APP_REFUSED.has(j.appStatus)) return clip(j.appText || "The application will not be sent");
  if (j.appText && /^(Filtered out|The posting is closed|Job rules)/i.test(j.appText)) return clip(j.appText);
  if (j.noSubmitter) return clip(j.noSubmitter);
  if (type === "upwork" && j.fit != null && j.fit < FIT_FLOOR) return `Fit ${j.fit}, below the ${FIT_FLOOR} floor`;
  return null;
}

export function bucketOf(r: BucketIn): Bucketed {
  if (r.sent) return { bucket: "sending", reason: null };
  const o = r.outcome;
  const j = jobNotSending(r.type, r.job);
  if (j) return { bucket: "not_sending", reason: j };
  if (r.stop != null) return { bucket: "not_sending", reason: clip(r.stop) || "Stopped" };
  if (o?.key === "applying" && REFUSED.has(o.label)) return { bucket: "not_sending", reason: clip([o.label, o.detail].filter(Boolean).join(": ")) };
  const dead = o?.key === "applying" ? appDead(o) : null;
  if (dead) return { bucket: "not_sending", reason: dead };
  if (r.fitOk === "false") return { bucket: "not_sending", reason: r.rejectReason ? clip(r.rejectReason) : "Declined: failed the fit check" };
  // UTO-10904: unified stop_reason takes precedence for held investor rows
  if (r.stopReason && r.stopReason !== "held") return { bucket: "not_sending", reason: clip(r.stopReason) };
  if (r.stopReason === "held" || (r.type === "investor" && r.stopReason == null)) return { bucket: "not_sending", reason: "Held: investor sends are held" };
  if (!r.planned) return { bucket: "not_sending", reason: r.rejectReason ? clip(r.rejectReason) : "Out of scope: no Build answers this post" };
  return { bucket: "sending", reason: null };
}

/** The job's own id for a row: the Upwork job id (~0...) for Upwork, else the ATS candidate id the hunter stored as external_id (e.g. workday:46951). */
export function jobRef(r: { kind?: string | null; job_id?: string | null; url?: string | null; external_id?: string | null }): string | null {
  const up = [r.job_id, r.url, r.external_id].map(s => String(s ?? "").match(/~0\d{8,}/)?.[0]).find(Boolean);
  if (r.kind === "upwork") return up ?? r.external_id ?? null;
  return r.external_id ?? up ?? null;
}

const last4 = (s: string) => s.slice(-4);
/** fleet#10562 (the owner 12-09): the LAST 4 of the job's own id, shown top right of every hunt row (Linear's `ENG-123` token). One rule, the server's; no client derives it.
 *  Upwork: the ~0... job id. ATS URL or id: the trailing requisition number (greenhouse, workday JR, oracle, bayt, HN ?id=) or UUID tail (ashby, lever).
 *  A slug-only board (himalayas, weworkremotely, jobicy) or an investor has no id of its own: the last 4 of the hunt row's own id. */
export function jobId4(r: { kind?: string | null; job_id?: string | null; url?: string | null; external_id?: string | null; id: string }): string {
  const fromRow = last4(String(r.id).replace(/[^0-9a-f]/gi, "").toLowerCase());
  if (r.kind === "investor") return fromRow;
  const up = [r.job_id, r.url, r.external_id].map(s => String(s ?? "").match(/~0\d{8,}/)?.[0]).find(Boolean);
  if (r.kind === "upwork") return up ? last4(up.replace(/\D/g, "")) : fromRow;
  const src = String(r.external_id ?? r.url ?? "");
  const u = src.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-([0-9a-f]{12})\/?(?:[?#].*)?$/i);
  if (u) return last4(u[1].toLowerCase());
  // 12-20 (audit item 7, rows showed the row's own uuid tail for ?gh_jid= career pages): a job id in the query (?id=, ?gh_jid=, ?jobId=, ?job_id=, ?jid=)
  const q = src.match(/[?&](?:id|gh_jid|jobid|job_id|jid|jobreqid|req_id|requisitionid)=(\d{4,})/i);
  if (q) return last4(q[1]);
  const path = src.replace(/[?#].*$/, "").replace(/\/+$/, "");
  const n = path.match(/(\d{4,})$/) ?? path.match(/_[A-Za-z]*-?(\d{4,})(?:-\d+)?$/);
  if (n) return last4(n[1]);
  // an opaque posting id as the last path segment (workable /j/3F13BBF5B0, gem base64 ids, breezy /p/8e06c80e9eb6-title): its last 4
  const seg = path.split("/").pop() ?? "", tok = seg.match(/^([0-9a-f]{10,})-/i)?.[1] ?? (/^(?=.*\d)[A-Za-z0-9_]{10,}$/.test(seg) ? seg : null);
  return tok ? last4(tok.toLowerCase()) : fromRow;
}
