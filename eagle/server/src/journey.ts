// fleet-y9ndz (the owner 12-14 ~09:05Z: "We had a timeline on Eagle Eye before. If we can bring the timeline back ... maybe if we could have more components than just
// contacted. So if we could have like applied, contacted, or applied, email campaign, LinkedIn campaign ... Sales Blaster email campaign, Utopia email campaign").
// THE LEAD'S JOURNEY: one read model per lead, built only from what the row already carries (the rebuilt timeline `tl.steps` from timeline.ts, the company
// campaign sends and SalesBlaster campaign rows from salesblaster.ts). Nothing new is guessed: an event without a time is not an event.
//   stage   where the lead is, on a ladder with more rungs than "Contacted": Lead, Applied, Contacted, Opened, Replied, Call booked, Interview, Offer, Hired, Paid (or Stopped)
//   lanes   one per channel the lead is in, each with its campaign and progress: Application, Utopia email (our own sequencer, job_leads.py through tenant_mail),
//           SalesBlaster email (a campaign run inside SalesBlaster), LinkedIn, Upwork, Calls
//   events  every dated step, oldest first, each tagged with its channel and campaign
// Prior art: Close lead page (lead status + one activity feed filterable by channel, https://help.close.com/docs/lead-page), HubSpot record timeline with the
// enrolled sequence and step on the record (https://knowledge.hubspot.com/records/view-and-filter-activities-on-a-record-timeline), Apollo sequence step
// "Step N of M" per contact (https://knowledge.apollo.io/hc/en-us/articles/4409237165837). Pure: no IO.

export type JChannel = "lead" | "application" | "page" | "utopia_email" | "salesblaster_email" | "linkedin" | "upwork" | "call" | "outcome";
export type JEvent = { at: string; key: string; label: string; channel: JChannel; campaign: string | null; state: string; note: string | null; who?: string | null };
export type JLane = { channel: JChannel; label: string; campaign: string | null; progress: string; state: "active" | "done" | "failed" | "queued" | "stopped"; last_at: string | null; next_due: string | null };
export type Journey = { stage: { key: string; label: string; rung: number; of: number }; lanes: JLane[]; events: JEvent[] };

/** The product ladder, in order. Rung = the index here. */
export const STAGES: [string, string][] = [["lead", "Lead"], ["applied", "Applied"], ["contacted", "Contacted"], ["opened", "Opened"], ["replied", "Replied"],
  ["call", "Call booked"], ["interview", "Interview"], ["offer", "Offer"], ["hired", "Hired"], ["paid", "Paid"]];
const STAGE_OF: Record<string, string> = { found: "lead", built: "lead", posted: "lead", qualified: "lead", prepared: "lead", applied: "applied", submitted: "applied", sent: "contacted",
  shipped: "contacted", notice_sent: "contacted", viewed: "opened", replied: "replied", call: "call", interview: "interview", offer: "offer", hired: "hired", paid: "paid" };

const EMAIL = /^(e1|e2|e3|resume|offer|fu_\d|bump|breakup|message|investor_path)$/;
const EMAIL_N: Record<string, number> = { e1: 1, e2: 2, e3: 3 };
const SB_N: Record<string, number> = { email_1: 1, email_2: 2, email_3: 3 };
export const UTOPIA = "Utopia email", SALESBLASTER = "SalesBlaster email";

/** A timeline step key -> its channel. */
export function channelOf(key: string): JChannel {
  if (key === "posted" || key === "found" || key === "qualified") return "lead";
  if (key === "applied" || key === "submitted" || key === "prepared") return "application";
  if (key === "built") return "page";
  if (EMAIL.test(key)) return "utopia_email";
  if (key.startsWith("li_")) return "linkedin";
  if (key === "sent" || key === "skipped") return "upwork";
  if (key.startsWith("dial_") || key === "call") return "call";
  return "outcome";
}

const ok = (t: unknown): t is string => typeof t === "string" && !Number.isNaN(Date.parse(t));
const iso = (t: unknown) => ok(t) ? new Date(t).toISOString().replace(/\.\d{3}Z$/, "Z") : null;
const ms = (t: string | null | undefined) => (t ? Date.parse(t) : NaN);

/** One row (a v2 hunt row after withTimeline + withSalesBlaster) -> its journey. `kind` = the row's lead source. */
export function journeyOf(row: { kind?: string | null; tl?: { steps?: any[]; status?: { key: string } } | null; salesblaster?: any; state?: { key?: string; label?: string } | null }): Journey {
  const steps: any[] = row.tl?.steps ?? [];
  const kind = row.kind === "job" ? "founder" : String(row.kind ?? "");
  const ev: JEvent[] = [];
  for (const s of steps) {
    if (!s?.key || s.extra) continue;
    const at = iso(s.at);
    if (!at) continue;   // a queued or pending step is a lane's next step, never an event
    let ch = channelOf(s.key);
    if (ch === "upwork" && kind !== "upwork") ch = "outcome";   // "sent" of an investor row
    if (s.key === "found" && steps.some(x => x.key === "posted")) continue;      // the posted step already says when it appeared
    const label = s.key === "posted" ? (kind === "upwork" ? "Job posted" : "Lead found") : s.key === "built" ? (kind === "upwork" ? "Demo built" : "FOR page built") : String(s.label ?? s.key);
    ev.push({ at, key: s.key, label, channel: ch, campaign: ch === "utopia_email" ? UTOPIA : null, state: String(s.state ?? "done"), note: s.why ?? s.note ?? null });
  }
  // the company campaign (job_leads.py, the fleet's own sequencer through tenant_mail) as read by salesblaster.ts: every person's Utopia email step 1-3. The primary's steps are
  // usually in the timeline already (same send); a send within 10 min of a timeline email of the same number is that send.
  const sb = row.salesblaster ?? null;
  for (const x of sb?.sends ?? []) {
    const at = iso(x.at); if (!at) continue;
    const n = SB_N[x.step] ?? 0, key = n ? "e" + n : "email";
    const dup = ev.some(e => e.channel === "utopia_email" && (e.key === key || (n === 1 && e.key === "e1")) && Math.abs(ms(e.at) - ms(at)) < 600_000);
    if (dup) { const e = ev.find(e => e.channel === "utopia_email" && e.key === key && Math.abs(ms(e.at) - ms(at)) < 600_000); if (e && !e.who && x.name) e.who = x.name; continue; }
    ev.push({ at, key, label: `Email ${n || ""} sent`.replace("  ", " "), channel: "utopia_email", campaign: UTOPIA, state: "done", who: x.name || null,
      note: x.domain ? "from " + x.domain + (x.salesblaster ? " (SalesBlaster-warmed mailbox)" : "") : null });
  }
  // a campaign that runs INSIDE SalesBlaster (salesblaster_reader.py rows): its last send and its replies
  for (const c of sb?.campaigns ?? []) {
    const at = iso(c.last_sent_at);
    if (at && (c.sent ?? 0) > 0) ev.push({ at, key: "sb_sent", label: `${c.label || c.name || "SalesBlaster campaign"}: ${c.sent} sent`, channel: "salesblaster_email", campaign: SALESBLASTER, state: "done", note: c.status ?? null });
  }
  for (const r of sb?.replies ?? []) {
    const at = iso(r.at); if (!at) continue;
    if (ev.some(e => e.key === "replied" && Math.abs(ms(e.at) - ms(at)) < 3_600_000)) continue;
    ev.push({ at, key: "replied", label: "Replied", channel: "outcome", campaign: UTOPIA, state: "done", who: r.sender || null, note: r.subject || null });
  }
  ev.sort((a, b) => ms(a.at) - ms(b.at));

  // STAGE: the furthest rung any done event reached; a stopped lead says Stopped
  let rung = 0;
  const statusKey = row.tl?.status?.key ?? null;
  if (statusKey && STAGE_OF[statusKey]) rung = Math.max(rung, STAGES.findIndex(([k]) => k === STAGE_OF[statusKey]));
  for (const e of ev) {
    if (e.state !== "done") continue;
    const st = e.channel === "application" ? "applied" : ["utopia_email", "salesblaster_email", "linkedin", "upwork"].includes(e.channel) ? "contacted" : STAGE_OF[e.key];
    const i = st ? STAGES.findIndex(([k]) => k === st) : -1;
    if (i > rung) rung = i;
  }
  // an application the ledger marks submitted but with no time is still Applied (the stage never lags the lane)
  if (rung < 1 && steps.some(s => (s.key === "applied" || s.key === "submitted") && s.state === "done")) rung = 1;
  const stopped = statusKey === "stopped";
  const stage = stopped ? { key: "stopped", label: "Stopped", rung, of: STAGES.length } : { key: STAGES[rung][0], label: STAGES[rung][1], rung, of: STAGES.length };

  // LANES: one per channel the lead is in
  const lanes: JLane[] = [];
  const last = (ch: JChannel) => ev.filter(e => e.channel === ch).at(-1) ?? null;
  const app = steps.find(s => s.key === "applied" || s.key === "submitted");
  if (app) lanes.push({ channel: "application", label: "Application", campaign: null, state: app.state === "done" ? "done" : app.state === "failed" ? "failed" : "queued",
    progress: app.state === "done" ? String(app.label ?? "Applied") + (app.note ? " · " + app.note : "") : String(app.label ?? "Not applied") + (app.why ? ": " + app.why : ""), last_at: iso(app.at), next_due: null });
  const mailSteps = steps.filter(s => EMAIL.test(s.key) && s.key !== "investor_path");
  const sentN = Math.max(0, ...mailSteps.filter(s => s.state === "done").map(s => EMAIL_N[s.key] ?? 0), ...(sb?.sends ?? []).map((x: any) => SB_N[x.step] ?? 0));
  const mailDone = mailSteps.filter(s => s.state === "done" && ok(s.at)).sort((a, b) => ms(a.at) - ms(b.at));   // every email that went (offer, follow-ups, resume too)
  const queued = mailSteps.filter(s => s.state === "queued" && ok(s.due_at)).sort((a, b) => ms(a.due_at) - ms(b.due_at))[0];
  const mailFailed = mailSteps.filter(s => s.state === "failed").at(-1);
  if (mailSteps.length || (sb?.sends ?? []).length) {
    const of = 3, enr = sb?.enrolled ?? null;
    const next = queued ? iso(queued.due_at) : enr?.next ? String(enr.next) : null;
    const stoppedReply = ev.some(e => e.key === "replied");
    const short = (w: unknown) => { const t = String(w ?? "").split(/: | \(/)[0]; return t.length > 60 ? t.slice(0, 57) + "..." : t; };
    const progress = !sentN && mailDone.length ? `${mailDone.length} email${mailDone.length === 1 ? "" : "s"} sent · last ${mailDone.at(-1).label}` + (stoppedReply ? " · paused on reply" : next ? " · next " + next.slice(0, 10) : "")
      : sentN ? `Email ${sentN} of ${of} sent` + (stoppedReply ? " · paused on reply" : sentN >= of ? " · sequence done" : next ? " · next " + next.slice(0, 10) : "")
      : mailFailed ? String(mailFailed.label) + (mailFailed.why ? ": " + short(mailFailed.why) : "") : queued ? `Utopia email step 1 ${queued.overdue ? "queued for the next send window, was due" : "due"} ${String(iso(queued.due_at)).slice(0, 10)}` : "Enrolled, nothing sent yet";
    lanes.push({ channel: "utopia_email", label: UTOPIA, campaign: "Utopia", progress, last_at: last("utopia_email")?.at ?? null, next_due: stoppedReply || sentN >= of ? null : next,
      state: stoppedReply ? "stopped" : sentN >= of ? "done" : sentN || mailDone.length ? "active" : mailFailed ? "failed" : "queued" });
  }
  for (const c of sb?.campaigns ?? []) {
    if (!c || c.kind !== "campaign") continue;
    lanes.push({ channel: "salesblaster_email", label: SALESBLASTER, campaign: c.label || c.name || "SalesBlaster", last_at: iso(c.last_sent_at), next_due: null,
      progress: (c.sent ? `${c.sent} sent` : "nothing sent yet") + (c.status ? " · " + c.status : ""), state: c.sent ? "active" : "queued" });
  }
  const li = steps.filter(s => String(s.key).startsWith("li_"));
  if (li.length) {
    const done = li.filter(s => s.state === "done"), failed = li.filter(s => s.state === "failed"), q = li.filter(s => s.state === "queued").sort((a, b) => ms(a.due_at) - ms(b.due_at))[0];
    const lastDone = done.sort((a, b) => ms(a.at) - ms(b.at)).at(-1);
    lanes.push({ channel: "linkedin", label: "LinkedIn", campaign: null, last_at: iso(lastDone?.at), next_due: q ? iso(q.due_at) : null,
      progress: lastDone ? String(lastDone.label) + (q ? " · next " + String(q.label) : "") : failed.length ? String(failed.at(-1).label) + (failed.at(-1).why ? ": " + String(failed.at(-1).why).split(/: | \(/)[0].slice(0, 60) : "") : q ? String(q.label) + (q.overdue ? ", was due " : " due ") + String(iso(q.due_at)).slice(0, 10) : "Planned",
      state: lastDone ? (q ? "active" : "done") : failed.length ? "failed" : "queued" });
    const L = lanes.at(-1)!; L.progress = L.progress.replace(/^LinkedIn (\w)/, (_, c) => c.toUpperCase()).replace(/ · next LinkedIn (\w)/, (_, c) => " · next " + c);
  }
  if (kind === "upwork") {
    const s = steps.find(x => x.key === "sent" || x.key === "skipped" || x.key === "stopped");
    if (s) lanes.push({ channel: "upwork", label: "Upwork proposal", campaign: null, last_at: iso(s.at), next_due: null, state: s.state === "done" ? "done" : s.state === "failed" ? "failed" : "queued",
      progress: s.state === "done" ? "Proposal sent" + (s.note ? " · " + s.note : "") : s.state === "pending" ? "Not sent yet" : String(s.label ?? "Not sent") + (s.why ? ": " + s.why : "") });
  }
  const dials = steps.filter(s => String(s.key).startsWith("dial_"));
  if (dials.length) { const d = dials.filter(s => s.state === "done").at(-1), q = dials.find(s => s.state === "queued");
    lanes.push({ channel: "call", label: "Calls", campaign: null, last_at: iso(d?.at), next_due: q ? iso(q.due_at) : null, state: d ? "done" : "queued", progress: d ? String(d.label) : String(q?.label ?? "Planned") }); }
  return { stage, lanes, events: ev };
}

/** Attach `journey` to every row (after withTimeline and withSalesBlaster). Never throws: a row it cannot read goes without. */
export function withJourney(rows: any[]): void {
  for (const r of rows) { try { r.journey = journeyOf(r); } catch { /* the row keeps its timeline */ } }
}
