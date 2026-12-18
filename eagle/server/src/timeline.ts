import { isStartup } from "./lane_names.ts";   // fleet-brdqs: the startup lane under either name
// fleet#10562 (the owner 12-09: "The Founder and Upwork timelines are inaccurate"; "videos are supplements, not blockers"). ONE pure function that rebuilds a lead's timeline from what
// really happened: the job's own t{} stamps, the send ledgers (upwork-send.jsonl, tenant_mail/sent.jsonl), the touches table, the application record and the tracker.
// Copies GitHub's issue timeline: one event per fact, {event, at, typed payload}; a missing time is simply absent, a future touch is a hollow step with its due time,
// a failed or cancelled one says so. No step ever waits on a video or a recording (Recorded, Queued in Eagle Live, Decide, Review are gone). Pure: no IO, the readers are in timeline_data.ts.
// docs/features/hunt-types.md section 6: two classes of event. CORE events (found, built, applied, sent, viewed, replied, interview, call, offer, hired, paid, stopped) are the steps and the only
// input of the status; SUPPLEMENTAL events (video.recorded, video.rendered, video.sent, video.opened, teardown.published) never become a step, never set or hold a status, and render as one muted
// line under the nearest earlier core step (`supp`). A video opened is a supplemental event, not the core step it used to be mapped to.

export type TState = "done" | "pending" | "failed" | "queued" | "cancelled";
export type TStep = { key: string; label: string; at: string | null; state: TState; extra?: boolean; note?: string | null; why?: string | null; due_at?: string | null; overdue?: boolean; sub?: { label: string; at: string }[] };
/** A supplemental event: a record beside the timeline, never a step and never an input of the status. `version` = the video version it was made at (0 = legacy). */
export type VideoEvent = { event: "video.recorded" | "video.rendered" | "video.sent" | "video.opened" | "teardown.published" | (string & {}); at: string; version?: number | null; watch_pct?: number | null };
/** One muted line under a core step: "Video v0: recorded 14:02, rendered 14:09, sent 14:30" (the client formats the times). */
export type SuppLine = { after: string | null; version: number | null; events: { what: string; at: string }[] };
export type TStatus = { key: string; label: string };
export type TEvent = { at: string; what: string; note?: string | null; bad?: boolean; proposal_id?: string | null };
/** retry_at: the sender scheduled another attempt (followups.ts writes it); without it an `error` row is a failure no one retries. error: the sender's own reason. */
export type Touch = { step: string | null; channel: string; status: string; sent_at: string | null; due_at: string | null; retry_at?: string | null; error?: string | null };
export type TlFacts = {
  kind: string;                                        // lead_source: upwork | founder | cold_apps | investor | sprint
  postingUrl?: string | null;                          // the lead's own posting URL (leads.external_id): an application to another URL is another posting of the company
  postedAt?: string | null; foundAt?: string | null; stage?: string | null; sentAt?: string | null;
  job?: { slug: string; state: string | null; t: Record<string, any>; blockedWhy?: string | null } | null;   // oneshot_jobs.doc: state + t{}
  upSend?: { sent?: { at: string; arm?: string | null; connects?: number | null; video?: string | null; proposal_id?: string | null } | null; skipped?: { at: string; why: string } | null } | null;
  mail?: { items: { kind: "e1" | "resume" | "e2"; intentAt: string | null; sendAt: string | null }[]; domain?: string | null } | null;   // tenant_mail ledger, intent/send paired
  touches?: Touch[]; application?: { url?: string | null; state?: string | null; detail?: string | null; ats?: string | null; submitted_at?: string | null; time_to_apply_s?: number | null; resume_variant?: string | null; confirmation_url?: string | null } | null;
  tracker?: { latest?: { kind: string; at: string } | null; sent_at?: string | null } | null;
  reply?: { at: string | null } | null;                // the row's outcome is `replied`
  notSendingWhy?: string | null;                       // bucketOf's plain reason when the row will never be sent
  video?: { events: VideoEvent[] } | null;            // the supplemental events of this lead (deal_events class = supplemental)
  stopReason?: string | null;                          // leads.stop_reason: a stopped lead is Stopped whatever else happened
  ladder?: string[] | null;                            // lead_sources.ladder: the core steps of the type in order; default LADDERS[kind]
  now?: number;
};

const ms = (t?: string | null) => (t ? Date.parse(t) : NaN);
const ok = (t?: string | null): t is string => !!t && !isNaN(ms(t));
const iso = (t: any): string | null => { const d = t ? new Date(t) : null; return d && !isNaN(+d) ? d.toISOString().replace(/\.\d{3}Z$/, "Z") : null; };
const mins = (a?: string | null, b?: string | null) => ok(a) && ok(b) ? Math.max(0, Math.round((ms(b) - ms(a)) / 60000)) : null;
const done = (key: string, label: string, at: string | null | undefined, note?: string | null): TStep => ({ key, label, at: at ?? null, state: "done", note: note ?? null });
const pending = (key: string, label: string, why?: string | null): TStep => ({ key, label, at: null, state: "pending", why: why ?? null });

/** The send ledger's skip codes said plainly (upwork-send.jsonl `why`). */
export function plainSkip(why: string): string {
  const w = String(why || "");
  if (/^capture_missing/.test(w)) return "The job page could not be read (" + w.replace(/^capture_missing:?/, "").replace(/,/g, ", ").replace(/_/g, " ") + "), so no proposal went out";
  return w.replace(/_/g, " ");
}

const BUILD_SUB: [string, string][] = [["app", "App built"], ["diagram", "Diagram"], ["authored", "Script written"], ["alignment", "Alignment"], ["scripts_gates", "Checks"]];
function builtStep(f: TlFacts): TStep | null {
  const j = f.job; if (!j) return null;
  const t = j.t ?? {};
  if (ok(t.ready)) {
    const m = mins(t.build_started ?? t.detected, t.ready);
    const sub = BUILD_SUB.filter(([k]) => ok(t[k])).map(([k, label]) => ({ label, at: t[k] as string })).sort((a, b) => ms(a.at) - ms(b.at));
    return { ...done("built", "Built", t.ready, m != null ? `${m} min` : null), sub };
  }
  if (j.state === "blocked") return { key: "built", label: "Built", at: null, state: "failed", why: j.blockedWhy ?? "The build failed after its retries" };
  return null;   // not built (yet): nothing to say, the next step is the send
}
const TRACKED: Record<string, string> = { viewed: "Proposal viewed", replied: "Client replied", interview: "Interview", hired: "Hired", paid: "Paid" };   // vsl_viewed is supplemental (video.opened), never a step
function outcomeStep(f: TlFacts): TStep | null {
  const t = f.tracker?.latest;
  if (t?.at && TRACKED[t.kind]) return done(t.kind, TRACKED[t.kind], t.at);
  if (f.reply) return done("replied", "Replied", f.reply.at);
  return null;
}

const TOUCH: Record<string, string> = { e1: "Utopia email step 1", e2: "Utopia email step 2", e3: "Utopia email step 3", li_connect: "LinkedIn connect", li_engage: "LinkedIn engage", li_dm: "LinkedIn message", li_dm_vsl: "LinkedIn video message", li_visit: "LinkedIn visit",
  offer: "Offer email", fu_1: "Follow-up 1", fu_2: "Follow-up 2", fu_3: "Follow-up 3", dial_1: "Call 1", dial_2: "Call 2", x_reply: "X reply", bump: "Bump", breakup: "Last note", investor_path: "Path drafted", message: "Message" };
/** One touch row as a step: sent = done at sent_at, queued = hollow with its due time, cancelled = grey, failed = red.
 *  UTO-13568: a queued touch past its due time is OVERDUE (Utopia email step 1 due 10 Dec, still unsent on 11 Dec): it says so, it is never a quiet hollow step. */
export function touchStep(t0: Touch, now: number = Date.now()): TStep | null {
  const t = { ...t0, sent_at: iso(t0.sent_at), due_at: iso(t0.due_at) };
  const key = t.step ?? ""; const name = TOUCH[key]; if (!name) return null;
  if (t.status === "sent") return { ...done(key, name + " sent", t.sent_at), state: "done" };
  if (t.status === "drafted") return { ...done(key, name, t.sent_at) };
  if (t.status === "bounced") return { key, label: name + " bounced", at: t.sent_at, state: "failed", due_at: t.due_at };
  // the owner 12-13 ("LinkedIn Connect failed, retrying, follow-up failed, retrying"): "retrying" only when a retry is really scheduled (retry_at); an `error` row no sender
  // will pick up again (the retired Nov hunt-send / sekhmet desk rows, legacy_failed) is a plain failure with its reason, never a promise of a retry.
  if (t.status === "error" || t.status === "error_final") {
    const retrying = t.status === "error" && !!t0.retry_at;
    return { key, label: name + (retrying ? " failed, retrying" : " failed"), at: t.sent_at, state: "failed", due_at: t.due_at, why: t0.error ?? null };
  }
  if (t.status === "cancelled") return { key, label: name + " cancelled", at: null, state: "cancelled", due_at: t.due_at };
  if (t.status === "queued") return ok(t.due_at) && ms(t.due_at) < now ? { key, label: name + " overdue", at: null, state: "queued", due_at: t.due_at, overdue: true, why: "Due " + t.due_at.slice(0, 10) + ", not sent yet" }
    : { key, label: name, at: null, state: "queued", due_at: t.due_at };
  return null;
}
function touchSteps(f: TlFacts, only?: (k: string) => boolean): TStep[] {
  const best = new Map<string, TStep>();   // one step per touch kind: the latest row
  for (const t of f.touches ?? []) { const s = touchStep(t, f.now ?? Date.now()); if (!s || (only && !only(s.key))) continue; const p = best.get(s.key); if (!p || ms(t.sent_at ?? t.due_at) >= ms(p.at ?? p.due_at)) best.set(s.key, s); }
  return [...best.values()];
}
const when = (s: TStep) => ms(s.at ?? s.due_at);

/** The mail ledger's emails as steps: Utopia email step 1 (the first touch), the resume follow-up, Utopia email step 2. An intent with no send inside 60 s = a failed send. */
const MAILN: Record<string, string> = { e1: "Utopia email step 1", resume: "Resume email", e2: "Utopia email step 2" };
function mailSteps(f: TlFacts): TStep[] {
  const out: TStep[] = [];
  for (const m of f.mail?.items ?? []) {
    const name = MAILN[m.kind];
    if (m.sendAt) out.push(done(m.kind, name + " sent", m.sendAt, f.mail?.domain ? "to " + f.mail.domain : null));
    else if (m.intentAt && (f.now ?? Date.now()) - ms(m.intentAt) > 60_000) out.push({ key: m.kind, label: name + " failed", at: m.intentAt, state: "failed", why: "The send was started and never confirmed" });
  }
  return out;
}

/** the owner 12-17: the two speeds, always labelled and in the same format: "Posted to applied 14 min 31 s" (the post to the submit) and "Found to applied 10 min 20 s" (Eagle Eye's find to the submit). The UI adds the raw seconds on hover. */
export const minSec = (s: number): string => { const n = Math.max(0, Math.round(s)); return n < 60 ? n + " s" : Math.floor(n / 60) + " min " + String(n % 60).padStart(2, "0") + " s"; };
export function appliedSpeeds(postToApply: number | null | undefined, appliedAt: string | null | undefined, found: string | null | undefined): string[] {
  const out: string[] = [];
  if (typeof postToApply === "number" && postToApply >= 0) out.push("Posted to applied " + minSec(postToApply));
  if (ok(appliedAt) && ok(found) && ms(appliedAt) >= ms(found)) out.push("Found to applied " + minSec((ms(appliedAt) - ms(found)) / 1000));
  return out;
}

export function buildTimeline(f: TlFacts): { steps: TStep[]; events: TEvent[]; strip: TStep[]; video_step: TStep; supp: SuppLine[]; status: TStatus } {
  const t = f.job?.t ?? {};
  const posted = iso(f.postedAt ?? t.posted);
  const steps: TStep[] = [];
  if (posted) steps.push(done("posted", "Posted", posted));
  const found = iso(f.foundAt ?? t.detected);
  if (f.kind === "upwork" || isStartup(f.kind)) if (found && posted && ms(found) - ms(posted) > 60_000) steps.push(done("found", "Lead", found));
  const reply = outcomeStep(f);
  const never = f.notSendingWhy ?? null;

  if (f.kind === "upwork") {
    const b = builtStep(f); if (b) steps.push(b);
    const s = f.upSend?.sent;
    const at = iso(s?.at ?? t.text_proposal ?? t.vsl_sent ?? f.tracker?.sent_at ?? f.sentAt);
    if (at) {
      const arm = s?.arm === "vsl" ? "with a video link" : s?.arm === "demo" ? "with the demo link" : s?.arm === "text" ? "text only" : null;
      steps.push(done("sent", "Proposal sent", at, [arm, s?.connects ? s.connects + " connects" : null, s?.video ? "video attached" : null].filter(Boolean).join(" · ") || null));
      if (s?.proposal_id) steps[steps.length - 1].why = null;
    } else if (f.upSend?.skipped) steps.push({ key: "skipped", label: "Not sent", at: iso(f.upSend.skipped.at), state: "failed", why: plainSkip(f.upSend.skipped.why) });
    else if (never) steps.push({ key: "stopped", label: "Will not be sent", at: null, state: "failed", why: never });
    else steps.push(pending("sent", "Proposal sent"));
    if (reply) steps.push(reply);
  } else if (isStartup(f.kind) || f.kind === "sprint") {
    const a = f.application;
    if (a && (a.state || a.submitted_at)) {
      // the owner 12-13 (730626, 420491: "posted December 12th, but then sent December 11th"): a company lead merges several postings (details.roles); an application
      // to ANOTHER of its postings says so, so an earlier submit never reads as this posting applied before it was posted.
      const other = !!(a.url && f.postingUrl && a.url !== f.postingUrl);
      if (a.state === "submitted" || a.submitted_at) steps.push(done("applied", other ? "Applied to another posting" : "Applied", iso(a.submitted_at),
        [other ? (ok(a.submitted_at) && ok(posted) && ms(a.submitted_at) < ms(posted) ? "an earlier posting at this company" : "another posting at this company") : null,
          a.ats, ...(other ? [] : appliedSpeeds(a.time_to_apply_s, a.submitted_at, found))].filter(Boolean).join(" · ") || null));
      else if (["skipped", "duplicate", "blocked", "refused", "out_of_scope", "error"].includes(String(a.state))) steps.push({ key: "applied", label: "Not applied", at: null, state: "failed", why: a.detail || String(a.state).replace(/_/g, " ") });
      else steps.push(pending("applied", "Applied", a.detail ?? null));
    }
    const b = builtStep(f); if (b) steps.push(b);
    const mail = mailSteps(f), have = new Set(mail.map(x => x.key));
    steps.push(...mail, ...touchSteps(f, k => !have.has(k)));
    if (never && !steps.some(x => x.state === "done" && /sent|Applied/.test(x.label))) steps.push({ key: "stopped", label: "Will not be sent", at: null, state: "failed", why: never });
    if (reply) steps.push(reply);
  } else if (f.kind === "cold_apps") {
    const a = f.application;
    // a done step owes a real time (L-11 rule 5): Prepared takes the submit time (the form is filled and sent in one pass); with none it stays hollow
    if (a?.resume_variant) { const pAt = iso(a.submitted_at); steps.push(pAt ? done("prepared", "Prepared", pAt, "resume " + a.resume_variant) : pending("prepared", "Prepared")); }
    if (a?.state === "submitted" || a?.submitted_at) steps.push(done("submitted", "Submitted", iso(a.submitted_at), a.confirmation_url ? "confirmed" : a.ats ?? null));
    else if (a && ["skipped", "duplicate", "blocked", "refused", "out_of_scope", "error"].includes(String(a.state))) steps.push({ key: "submitted", label: "Not submitted", at: null, state: "failed", why: a.detail || String(a.state).replace(/_/g, " ") });
    else if (never) steps.push({ key: "stopped", label: "Will not be sent", at: null, state: "failed", why: never });
    else steps.push(pending("submitted", "Submitted", a?.detail ?? null));
    if (reply) steps.push(reply);
  } else if (f.kind === "investor") {
    steps.length = 0;
    const at = iso(f.foundAt ?? f.postedAt);
    if (at) steps.push(done("found", "Lead", at));
    if (f.stage === "qualified" || f.stage === "sent") steps.push(done("qualified", "Qualified", null));
    steps.push(...touchSteps(f, k => k === "investor_path"));
    steps.push(f.sentAt ? done("sent", "Sent", iso(f.sentAt)) : pending("sent", "Sent", "Held: investor sends are held"));
    if (reply) steps.push(reply);
  } else {
    if (reply) steps.push(reply);
  }
  // sprint rows: Found/Built come from the job; its touches already sit in steps. Accounted is the stage.
  if (f.kind === "sprint" && f.stage === "converted") steps.push(done("converted", "Converted", null));

  // chronological: done / failed / cancelled by their time; queued ones by their due time; pending (hollow, no time) last, in their built order
  const order = new Map(steps.map((s, i) => [s, i]));
  const sorted = [...steps].sort((x, y) => {
    const tx = when(x), ty = when(y);
    if (isNaN(tx) && isNaN(ty)) return (order.get(x)! - order.get(y)!);
    if (isNaN(tx)) return x.state === "pending" ? 1 : (order.get(x)! - order.get(y)!);
    if (isNaN(ty)) return y.state === "pending" ? -1 : (order.get(x)! - order.get(y)!);
    return tx - ty;
  });
  const events: TEvent[] = sorted.filter(s => ok(s.at) && s.state !== "pending" && s.state !== "queued").map(s => ({ at: s.at!, what: s.label, note: s.why ?? s.note ?? null, bad: s.state === "failed" }));
  return { steps: sorted, events, strip: stripOf(f.kind, sorted), video_step: videoExtra(f), supp: suppLines(f, sorted), status: statusOf(f.kind, sorted, f.stopReason, f.ladder) };
}

/** The core step each ladder key stands for: any step of a family counts as that rung (an Utopia email step 1, a LinkedIn touch or a proposal is a `sent`). */
const RUNG: Record<string, string> = { posted: "found", found: "found", prepared: "found", built: "built", applied: "applied", submitted: "applied", sent: "sent", e1: "sent", resume: "sent", e2: "sent", e3: "sent",
  li_connect: "sent", li_engage: "sent", li_dm: "sent", li_dm_vsl: "sent", li_visit: "sent", fu_1: "sent", fu_2: "sent", fu_3: "sent", bump: "sent", breakup: "sent", message: "sent", investor_path: "sent", offer: "sent",
  viewed: "viewed", replied: "replied", interview: "interview", call: "call", dial_1: "call", dial_2: "call", hired: "hired", paid: "paid", qualified: "qualified", shipped: "shipped", notice_sent: "notice_sent" };
const RUNG_LABEL: Record<string, string> = { found: "Lead", built: "Built", applied: "Applied", sent: "Sent", viewed: "Viewed", replied: "Replied", interview: "Interview", call: "Call booked",
  offer: "Offer", hired: "Hired", paid: "Paid", qualified: "Qualified", shipped: "Shipped", notice_sent: "Notice sent" };
/** UTO-13568: the rungs at or past the send (an application submitted is the send of a founder / cold app). A row whose status is one of them is Sent, whatever its build says. */
export const SENT_RUNGS = new Set(["applied", "sent", "viewed", "replied", "interview", "call", "offer", "hired", "paid", "notice_sent"]);
/** The time of the first done step at or past the send, or null. */
export function sentStepAt(steps: Pick<TStep, "key" | "state" | "at">[]): string | null {
  const at = steps.filter(s => s.state === "done" && SENT_RUNGS.has(RUNG[s.key] ?? "") && ok(s.at)).map(s => s.at!).sort((a, b) => ms(a) - ms(b));
  return at[0] ?? null;
}
/** The core steps of each type in order (the same list as lead_sources.ladder, migration 0049; the database copy wins when a caller passes it). */
export const LADDERS: Record<string, string[]> = {
  upwork: ["found", "built", "sent", "viewed", "replied", "interview", "hired", "paid"],
  founder: ["found", "built", "applied", "sent", "replied", "interview", "call", "offer", "hired"],
  cold_apps: ["found", "applied", "replied", "interview", "offer", "hired"],
  investor: ["found", "qualified", "sent", "replied", "call"],
  account: ["shipped", "notice_sent", "replied"],
};
/** STATUS FROM CORE EVENTS ONLY (design section 6.2): stopped wins; else the furthest ladder rung with a done core step; else Found. The input is the core steps, so a video can neither set nor hold it. */
export function statusOf(kind: string, steps: Pick<TStep, "key" | "state">[], stopReason?: string | null, ladder?: string[] | null): TStatus {
  if (stopReason) return { key: "stopped", label: "Stopped" };
  const lad = ladder?.length ? ladder : LADDERS[kind === "job" || kind === "sprint" || isStartup(kind) ? "founder" : kind] ?? [];
  let best = -1, key = "found";
  for (const st of steps) {
    if (st.state !== "done") continue;
    const rung = RUNG[st.key]; const i = rung ? lad.indexOf(rung) : -1;
    if (i > best) { best = i; key = rung!; }
  }
  return { key, label: RUNG_LABEL[key] ?? "Lead" };
}

/** Supplemental events as lines under the core step that came last before them (null = before every step). One line per video version; events in time order. Sorted by the clock, never a step. */
function suppLines(f: TlFacts, sorted: TStep[]): SuppLine[] {
  const evs: VideoEvent[] = [...(f.video?.events ?? [])];
  const tr = f.tracker?.latest;
  if (tr?.kind === "vsl_viewed" && tr.at && !evs.some(e => e.event === "video.opened")) evs.push({ event: "video.opened", at: tr.at, version: null });
  const good = evs.filter(e => ok(e.at)).sort((a, b) => ms(a.at) - ms(b.at));
  const lines = new Map<string, SuppLine>();
  for (const e of good) {
    let after: string | null = null;
    for (const s of sorted) if (s.state === "done" && ok(s.at) && ms(s.at) <= ms(e.at)) after = s.key;
    const k = after + "|" + (e.version ?? "");
    const l = lines.get(k) ?? { after, version: e.version ?? null, events: [] };
    l.events.push({ what: e.event.replace(/^video\./, "").replace(/\./g, " "), at: e.at }); lines.set(k, l);
  }
  return [...lines.values()];
}

/** THE VIDEO EXTRA STEP (the owner 12-09: "show one on each hunt row for both mobile and web"; "it's just extra steps on top of each hunt"). One muted step the clients draw after the row's strip (`video_step`; `strip` itself stays the core steps): done with the
 * time of the furthest video event (sent, else rendered, else recorded), else hollow "Video" with no time. `extra` = it sits beside the core steps: never the status, never `now`, never a blocker. */
function videoExtra(f: TlFacts): TStep {
  const evs = (f.video?.events ?? []).filter(e => ok(e.at)).sort((a, b) => ms(a.at) - ms(b.at));
  const last = (n: string) => [...evs].reverse().find(e => e.event === n);
  const sent = last("video.sent") ?? (f.upSend?.sent?.video && ok(f.upSend.sent.at) ? { at: f.upSend.sent.at } : null);
  const hit = sent ? { w: "Video sent", at: sent.at } : last("video.rendered") ? { w: "Video ready", at: last("video.rendered")!.at } : last("video.recorded") ? { w: "Video recorded", at: last("video.recorded")!.at } : null;
  return hit ? { key: "video", label: hit.w, at: hit.at, state: "done", extra: true } : { key: "video", label: "Video", at: null, state: "pending", extra: true, note: "no video yet" };
}

/** The row's compact strip: at most 4 steps (the list stays scannable); the later ones when a row has gone further. */
function stripOf(kind: string, steps: TStep[]): TStep[] {
  const keep = (keys: string[]) => steps.filter(s => keys.includes(s.key));
  let out: TStep[];
  if (kind === "upwork") out = keep(["posted", "built", "sent", "skipped", "stopped", "viewed", "replied", "interview", "hired"]);
  else if (kind === "cold_apps") out = keep(["posted", "prepared", "submitted", "stopped", "replied"]);
  else if (kind === "investor") out = keep(["found", "qualified", "investor_path", "sent", "replied"]);
  else out = steps.filter(s => !["found"].includes(s.key));
  if (out.length > 4) { const nextIdx = out.findIndex(s => s.state !== "done" && s.state !== "failed"); out = [out[0], ...out.slice(Math.max(1, (nextIdx < 0 ? out.length : nextIdx) - 2)).slice(0, 3)]; }
  return out;
}
