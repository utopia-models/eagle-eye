// /api/v2: the ONE paged API of Eagle Eye (the owner 11-30). The web page uses it and the Expo app will use it. Documented in docs/features/eagle-upgrades/api-v2.md.
// A hunt row here is the whole row: its title, its state, its ONE timeline, its activity and its facts. Nothing is rebuilt in the client.
// Built from the same source the legacy /api/feed reads (feed.ts lane queries): the rows are mapped once, here, so no client re-derives them.
import { buildFeed, selectHunts, byPosted, lightOf, plannedRow, type HuntFilter, type HuntState } from "./feed.ts";
import { bucketOf, jobRef, jobId4, jobNotSending, type Bucket, type JobFacts } from "./hunt_bucket.ts";
import { leadType, typeLabel } from "./lead_label.ts";
import { withTimeline, ledgerSentAt } from "./timeline_data.ts";
import { withTypes } from "./lead_sources_api.ts";
import { pausedTypes } from "./sources.ts";
import { withPeople } from "./company_people.ts";
import { withSalesBlaster } from "./salesblaster.ts";
import { withJourney } from "./journey.ts";
import { withCampaigns } from "./campaign_data.ts";
import { laneIds, repliedIds, withDots } from "./campaign_strip.ts";
import { withParts } from "./service_parts.ts";
import { wsRunsBuildPipeline } from "./tenant.ts";

import { withWorkspace } from "./db.ts";
import { resumeFor } from "./resume.ts";
import { demoUrlFor, demoViewsFor } from "./demo_url.ts";
import { huntState, type HuntStateOut } from "./hunt_state.ts";
import { claims, claimFor, videos, type ClaimView, type VideoRef } from "./claims.ts";
import { oneshotFor, runOf, identOf, hasOwnerTake, isAutoRender, type OneshotRow } from "./oneshot.ts";
import { outcomesFor, applicationDetail, applicationStops } from "./outcome.ts";
import { stopReasonOf, appStopText, noSubmitter } from "./stop_reason.ts";
import { summaryOf } from "./lead_summary.ts";
import { pipelineOf, pipelineData } from "./pipeline.ts";
import type { Warm } from "./warm.ts";

const iso = (d: any) => d ? new Date(d).toISOString().replace(/\.\d{3}Z$/, "Z") : null;
const tsIn = (s: string) => String(s || "").match(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?Z/)?.[0] ?? null;

import type { Step } from "./hunt_state.ts";
import { OWNER } from "./owner.ts";
import { isStartup } from "./lane_names.ts";   // fleet-brdqs: the startup lane under either name
export type { Step };

/** THE ONE TIMELINE of a hunt (the owner 12-01): FOUR steps, Posted, Built, Recorded, Sent, each with a REAL time (a step with no time is pending, never "time not recorded").
 *  The text proposal is a note on Posted (text_at); "queued in Eagle Live #n" is a note on Recorded until the take lands. An AI-voiced video counts as Recorded. All of it comes
 *  from hunt_state.ts, the same function the list filter reads, so the chip, the filter and the timeline are one state. */
export function stateOf(h: { tl: any; st: HuntState; tracker: any; claim?: ClaimView | null; hasVideo?: boolean; videoAt?: string | null; videoless?: boolean; autoRender?: boolean; take?: boolean; ledgerSentAt?: string | null; one?: { stopped_at?: string | null; stop_reason?: string | null } | null }): HuntStateOut {
  const { tl, st } = h, S: any[] = tl?.steps ?? [], by = (k: string) => S.find(x => x.key === k) ?? {};
  const posted = tl?.primary?.kind === "Posted" ? tl.primary.at : st.posted_at || null;
  const queued = (tl?.run?.stages ?? []).filter((g: any) => /^(Order sent to|Queued in) SalesBlaster/.test(g.stage)).pop() ?? null;
  const stages: any[] = tl?.run?.stages ?? [];
  const vsl = tl?.vsl ?? null;
  // a row with no tracker (founder, cold apps) keeps the list's send time (a sent touch, a submitted application): the chip and the state filter say the same (ui-contract rule 5)
  return huntState({ postedAt: posted, textAt: by("text").at ?? null, vslAt: by("vsl").at ?? vsl?.sent_at ?? null, trkSentAt: h.tracker?.sent_at ?? (h.tracker ? null : st.sent_at ?? null), trkVsl: h.tracker ? !!h.tracker.vsl : h.take ?? true,   // no tracker (founder, cold apps): the send time is a Recorded time ONLY when a real owner take sits behind it (a founder ATS submit is not a recording)
    
    builtAt: by("built").at || st.ready_at || null, recordedAt: h.autoRender ? null : by("recorded").at ?? null, renderedAt: vsl?.rendered_at ?? null,
    started: stages.length > 0, bad: !!st.why, badReason: st.why, claim: h.claim ?? null, hasVideo: h.hasVideo, videoAt: h.videoAt ?? null, videoless: !!h.videoless, queuedAt: by("queued").at ?? null, sbOrderAt: queued?.at ?? null, ledgerSentAt: h.ledgerSentAt ?? null, notSentWhy: by("skipped").why ?? null, stoppedAt: h.one?.stopped_at ?? null, stopReason: h.one?.stop_reason ?? null,
    extra: { auto_intro: !!(h.autoRender || by("recorded").auto_intro || vsl?.auto_intro), render_s: by("recorded").render_s ?? vsl?.render_s ?? null, proposal_id: by("vsl").proposal_id || vsl?.proposal_id || h.tracker?.proposal_id || null } });
}
export const stepsOf = (h: { tl: any; st: HuntState; tracker: any; claim?: ClaimView | null }) => stateOf(h).steps;

/** The stage names the retired eagle/replywatch/oneshot_jobs.py posted as vsl_stage facts; the job's oneshot_stages rows are their only source now. */
const LEGACY_STAGE = new Set(["targeted", "building", "app", "authored", "diagram", "alignment", "checks", "ready", "rendered", "stopped"]);
const STAGE: Record<string, string> = { scripts_gates: "Checks", "render:voice": "Voice", "render:probe": "Probe", "render:orb": "Orb", "render:capture": "Capture", "render:mux": "Mux", "render:verify": "Verify", "render:review": "Review", take_end: "Take ended", upload: "Upload", transcribe: "Transcribe", timeline: "Timeline", render: "Render", check: "Check", send: "Send queued", redo: "Back to Eagle Live: redo",
  targeted: "Targeted", building: "Building", app: "App built", authored: "Script written", diagram: "Diagram", alignment: "Alignment", checks: "Checks", ready: "Ready", rendered: "Video rendered", stopped: "Stopped" };
const TRACKED: Record<string, string> = { viewed: "Proposal viewed", replied: "Client replied", interview: "Interview", hired: "Hired", paid: "Paid", vsl_viewed: "Video opened" };

/** ONE activity feed, oldest first: the posting, the detection, every build stage with its seconds, the send, what came back. */
export function activityOf(h: { tl: any; st: HuntState; tracker: any; steps: Step[]; found: string | null; replies: { at: string; text: string }[] }) {
  const { tl, steps } = h, st = (k: string) => steps.find(x => x.key === k)!;
  const ev: { at: string; what: string; note?: string | null; seconds?: number | null; bad?: boolean; proposal_id?: string | null }[] = [];
  if (st("posted").at) ev.push({ at: st("posted").at!, what: "Posted" });
  if (h.found) ev.push({ at: h.found, what: "Detected by Eagle Eye" });
  if (st("posted").text_at) ev.push({ at: st("posted").text_at!, what: "Text proposal sent" });
  if (st("recorded").queued_at) ev.push({ at: st("recorded").queued_at!, what: "Queued in Eagle Live" });
  const stages: any[] = tl?.run?.stages ?? [];
  for (const g of stages) ev.push({ at: g.at, what: STAGE[g.stage] ?? g.stage, seconds: g.seconds ?? null, bad: g.ok === false, note: g.reason ?? null });
  const builtAt = tl?.steps?.find((x: any) => x.key === "built")?.at || h.st.ready_at;
  if (builtAt && !stages.some(g => g.at === builtAt)) ev.push({ at: builtAt, what: "Built" });
  const recAt = tl?.steps?.find((x: any) => x.key === "recorded")?.at;
  if (recAt) ev.push({ at: recAt, what: st("recorded").auto_intro ? "Video recorded (auto intro)" : "Video recorded" });
  if (st("sent").at) ev.push({ at: st("sent").at!, what: "Proposal sent", proposal_id: st("sent").proposal_id ?? null });
  const t = h.tracker?.latest; if (t?.at) ev.push({ at: t.at, what: TRACKED[t.kind] ?? t.kind });
  if (tl?.declined?.at) ev.push({ at: tl.declined.at, what: `${tl.declined.by} declined`, note: tl.declined.reason, bad: true });
  for (const r of h.replies) ev.push({ at: r.at, what: "Reply: " + r.text.slice(0, 140) });
  return ev.filter(e => e.at).sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
}

const DEMO_DEFAULT = (lane: string, type: string | null) => ({ kind: lane === "jobs" ? "video + demo" : type || "demo", label: (lane === "jobs" ? "Video + demo" : ((t: string) => t[0].toUpperCase() + t.slice(1))(type || "demo")) + " · not built", ok: null });

/** A founder hunt row's three facts, the same an Upwork row carries (fleet#2066): its fit score, its script and whether the script is queued in Eagle Live.
 *  The founder build stamps them into the row's details (oneshot/founder/job_oneshot.py stamp_founder_facts; founder.py load_slot stamps the Eagle Live load). */
export function founderOf(e: any) {
  const fit = typeof e.fit === "number" ? e.fit : null;
  if (fit == null && !e.script && !e.eagle_live_slot && !e.eagle_live_queued_at && !e.application && !e.sequence) return null;
  return { fit, fit_reason: e.fit_reason ?? null, script: e.script ? "/api/v2/leads/" + e.item_id + "/script" : null, script_slug: e.script_slug ?? null,
    eagle_live: { queued: !!e.eagle_live_queued_at, at: e.eagle_live_queued_at ?? null, slot: e.eagle_live_slot ?? null }, application: e.application ?? null, sequence: e.sequence ?? null };
}

/** Which resume file went out on this hunt and when (ADR 0029 item 1): the founder lane writes details.resume_file / resume_sent_at through POST /api/v2/leads/:id/resume. */
export const resumeOf = (e: any) => e?.resume_file ? { file: String(e.resume_file), sent_at: e.resume_sent_at ?? null, by: e.resume_by ?? null } : null;

/** UTO-13568 ("the Fit chip and Fit card agree"): one "fit" fact per row. The founder build's own score wins over a board chip's fit; the first one is what both the row and the page show. */
export const oneFit = (facts: any[], founderFit?: number | null) => { const f = founderFit != null ? facts.filter(x => !(x?.[0] === "fit" && x[1] !== founderFit)) : facts; let seen = false;
  return f.filter(x => x?.[0] !== "fit" || (seen ? false : (seen = true))); };
const founderFacts = (f: ReturnType<typeof founderOf>) => !f ? [] : [f.fit != null && ["fit", f.fit], f.script && ["script", "written"]].filter(Boolean) as any[];   // fleet#10562: no EagleLive-queue fact, a take never blocks a hunt

/** The row's video: the sent file (SEND_DIR) or the hunt take first, else the job's own finished video (the owner's Full take, then the AI-voiced intro render), one route for all
 *  (GET /api/vsl/file/<slug>, byte ranges). Every finished VSL plays on its row and page. */
function videoOf(v: any, b: any, vm: Record<string, VideoRef>) {
  if (v?.url) return v;
  const digits = String(String(b.job_id ?? "").match(/~0\d{8,}/)?.[0] ?? String(b.url ?? "").match(/~0\d{8,}/)?.[0] ?? "").replace(/\D/g, "");
  const ref = (digits && vm[digits]) || null;
  return ref ? { ...(v ?? {}), url: "/api/vsl/file/" + ref.slug, kind: ref.kind, at: ref.at ?? null, auto_intro: v?.auto_intro ?? ref.kind === "intro", file: v?.file ?? null } : v;
}

/** The video a hunt opens on (the owner, ADR 0029 item 3): the owner's recorded VSL, else the AI circle look. A video the owner recorded, or the one that was sent, stays;
 *  otherwise the job's default version (oneshot.ts defaultVersion: a owner-voiced version, else AUTO-CIRCLE-SUB-DEMO, else the newest) replaces an AI render. */
export function defaultVideo(v: any, one: OneshotRow | null): any {
  if (v?.url && (!v.auto_intro || v.sent_at)) return v;
  const dv = one?.default_version != null ? one.versions.find(x => x.n === one.default_version) : null;
  if (!dv?.video) return v?.url && v.auto_intro ? null : v;   // UTO-7864: no take, no default video: an unsent AI-voiced render never opens the VSL section
  return { ...(v ?? {}), url: dv.video, kind: "version", at: dv.rendered_at ?? null, auto_intro: dv.voice !== OWNER, version: dv.n, variant_id: dv.variant_id ?? null, variant_name: dv.variant_name ?? null };
}

/** The post-to-video clock (the owner 12-01: a finished VSL inside 30 minutes of the post): minutes from the post to the Recorded time, on every row that has both. */
function clockFact(posted: string | null, rec: string | null): any[] {
  const a = posted ? Date.parse(posted) : NaN, b = rec ? Date.parse(rec) : NaN;
  if (isNaN(a) || isNaN(b) || b < a) return [];
  const m = Math.round((b - a) / 60000);
  return [["post to video", m + " min" + (m > 30 ? " (over 30)" : "")]];
}

/** Map the page's lane feed (feed.ts) to v2 hunt rows, in the order of ids. */
function rowsFrom(d: any, ids: string[], states: Map<string, HuntState>, kinds: Map<string, string>, cm: Record<string, ClaimView> = {}, vm: Record<string, VideoRef> = {}, os: Map<string, OneshotRow> = new Map()) {
  const lane = (id: string) => d.hunts.find((l: any) => l.id === id) ?? {};
  const jobs = lane("jobs"), up = lane("upwork");
  const UM = d.enrich?.upwork ?? {};
  const out = new Map<string, any>();
  // job posts answered with a one-shot (feed.ts enrich.jobs)
  for (const e of d.enrich?.jobs ?? []) if (e.oneshot && e.item_id) out.set(e.item_id, {
    id: e.item_id, lane: "jobs", title: e.role, client: e.co, posted_at: e.ts, tags: [e.level, e.board].filter(Boolean), location: e.location ?? null, employment: e.role_class ?? null,
    logo: e.logo ?? null, url: e.url ?? null, facts: e.chips ?? [], demo: e.oneshot, vsl: e.vsl ?? null, status: e.status ?? null, reply_count: e.replies ?? null, one_shot: e.one_shot_system ?? null,
    source: jobs.source ?? null });
  // a post row (Upwork or job post) that is not yet queued
  const post = (e: any, ln: string, L: any) => ({
    id: e.item_id, lane: ln, found_at: e.found_at ?? null, title: e.what, client: e.co, posted_at: e.signal_at ?? e.ts,
    tags: ln === "jobs" ? [e.category_label, e.board, e.level].filter(Boolean) : [e.oneshot_type, e.level].filter(Boolean), location: ln === "jobs" ? e.location ?? null : null, employment: e.employment ?? null,
    logo: e.board === "LinkedIn" ? null : e.logo ?? null, url: e.link ?? null, facts: oneFit([...(e.chips?.length ? e.chips : [e.comp && ["comp", e.comp]].filter(Boolean)), ...founderFacts(founderOf(e))], founderOf(e)?.fit),
    demo: e.oneshot !== undefined ? e.oneshot : DEMO_DEFAULT(ln, e.oneshot_type ?? null), vsl: e.vsl ?? null, status: e.status ?? "Found", source: e.src ?? null,
    one_shot: e.one_shot_system ?? null, job_tag: e.job_tag ?? null, job_id: e.job ?? null, market: e.market ?? null,
    founder: founderOf(e), resume_sent: resumeOf(e),
    lag: { poller: e.poller ?? null, backfill: !!e.backfill, posted_basis: e.posted_basis ?? null, build_started: e.build_started ?? null } });
  for (const e of jobs.feed ?? []) if (e.post && e.item_id) out.set(e.item_id, post(e, "jobs", jobs));
  for (const e of up.feed ?? []) if (e.post && e.item_id) out.set(e.item_id, post(e, "upwork", up));
  // cold apps (the owner 12-02, hunt type cold_apps): one row per application: ATS, minutes to apply, status, confirmation link, resume variant
  for (const e of lane("cold_apps").feed ?? []) if (e.item_id) out.set(e.item_id, { id: e.item_id, lane: "cold_apps", found_at: e.found_at ?? null, title: e.what, client: e.co, posted_at: e.signal_at ?? e.ts,
    tags: [e.ats, e.market === "egypt" && "Regional"].filter(Boolean), market: e.market ?? null, location: null, employment: null, logo: null, url: e.link ?? null,
    facts: [e.ats && ["ATS", e.ats], e.minutes_to_apply != null && ["minutes to apply", e.minutes_to_apply], e.confirmation_url && ["confirmation", e.confirmation_url], e.variant && ["variant", e.variant]].filter(Boolean),
    demo: null, vsl: null, status: e.status ?? "Found", source: "Job boards", one_shot: null, job_tag: null, job_id: null, founder: null, lag: null });
  // sprint rows (hunt type sprint; the funding source feeds it): the raise signal, its round and amount, the walkthrough one-shot
  for (const e of lane("sprint").feed ?? []) if (e.item_id) out.set(e.item_id, { id: e.item_id, lane: "sprint", found_at: e.found_at ?? null, title: e.what || e.co, client: e.co, posted_at: e.signal_at ?? e.ts,
    tags: [e.kind, e.round].filter(Boolean), location: null, employment: null, logo: e.logo ?? null, url: e.link ?? null,
    facts: [e.amount && ["raised", e.amount], e.round && ["round", e.round], e.fit != null && ["fit", e.fit], e.contact?.name && ["contact", e.contact.name]].filter(Boolean),
    demo: e.oneshot ?? null, vsl: e.vsl ?? null, status: e.status ?? "Found", source: e.src ?? "Funding", one_shot: e.one_shot_system ?? null, job_tag: null, job_id: null, founder: null, lag: null });
  // investor rows (hunt type investor): the Finance capital-raise list; sends are held (hunt_send INVESTOR_SENDS_HELD)
  for (const e of lane("investor").feed ?? []) if (e.item_id) out.set(e.item_id, { id: e.item_id, lane: "investor", found_at: e.found_at ?? null, title: e.what || e.investor, client: [e.investor, e.firm].filter(Boolean).join(" · ") || e.co, posted_at: e.found_at ?? e.signal_at,
    tags: [e.subtype, e.lane].filter(Boolean), location: null, employment: null, logo: null, url: e.link ?? null,
    facts: [e.score != null && ["score", e.score], e.deal?.company && ["latest bet", [e.deal.company, e.deal.round].filter(Boolean).join(" ")], e.check?.min && ["check", "$" + e.check.min + (e.check.max ? "-" + e.check.max : "")], e.flag && ["flag", e.flag]].filter(Boolean),
    demo: e.oneshot ?? null, vsl: e.vsl ?? null, status: e.status ?? "Held", source: "Investors", one_shot: e.one_shot_system ?? null, job_tag: null, job_id: null, founder: null, lag: null });
  // contract rows (UTO-19730, lead source contract): a SAM.gov notice; the buying office is the client line, the facts are what a GovWin / HigherGov row shows
  const day = (t: string | null) => t ? new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "America/New_York" }) : null;
  for (const e of lane("gov_contract").feed ?? []) if (e.item_id) out.set(e.item_id, { id: e.item_id, lane: "gov_contract", found_at: e.found_at ?? null, title: e.what, client: [e.department, e.office].filter(Boolean).filter((x: string, i: number, a: string[]) => a.indexOf(x) === i).join(" · ") || e.co, posted_at: e.signal_at ?? e.ts,
    tags: [e.notice_type, e.set_aside, e.for].filter(Boolean), location: null, employment: null, logo: null, url: e.link ?? null,
    facts: [e.due && ["due", day(e.due)], e.naics?.length && ["NAICS", e.naics.join(", ")], e.set_aside && ["set-aside", e.set_aside], e.solicitation && ["solicitation", e.solicitation],
      e.value_usd != null && ["value", "$" + Math.round(e.value_usd).toLocaleString("en-US")], e.poc?.name && ["contact", [e.poc.name, e.poc.title].filter(Boolean).join(", ")], e.poc?.email && ["email", e.poc.email], e.for && ["for", e.for]].filter(Boolean),
    demo: null, vsl: null, status: e.status ?? "Found", source: "SAM.gov", one_shot: null, job_tag: null, job_id: e.solicitation ?? null, founder: null, lag: null, contract: { due: e.due, pocs: e.pocs ?? [], profile: e.profile ?? null } });
  // Upwork rows queued by their furthest stage (ready / recorded / sent): enriched with the job's own facts
  const m4 = (r: any) => UM[r.slug] ?? {};
  const EV: Record<string, string> = { viewed: "Viewed", replied: "Replied", interview: "Interview", hired: "Hired", paid: "Paid", vsl_viewed: "VSL opened" };
  const queued = (r: any, extra: any) => {
    const m = m4(r), t = m.tracker;
    const bid = m.bid != null ? "$" + Math.round(m.bid).toLocaleString("en-US") + (m.bid_unit === "/h" ? "/h" : "") : null;
    return { lane: "upwork", client: m.client ?? null, title: m.title ?? null, tags: (m.formats ?? []).slice(), closed: !!m.closed, job_tag: r.job_tag ?? m.job_tag ?? null,
      facts: [m.budget && ["budget", m.budget], bid && [m.bid_unit === "fixed" ? "fixed bid" : "bid", bid], m.fit != null && ["fit", m.fit], m.proposals != null && ["proposals", m.proposals],
        m.connects != null && ["connects", m.connects], m.spent && ["client spent", m.spent], m.rating && ["rating", "★ " + m.rating],
        ...(t ? [t.minutes != null && ["post to send", t.minutes >= 120 ? (t.minutes / 60).toFixed(1) + " h" : Math.round(t.minutes) + " min"],
          ["latest event", t.latest ? EV[t.latest.kind] + " " + t.latest.at : "none yet"]] : [])].filter(Boolean),
      tracker: t ?? null, one_shot: r.one_shot_system ?? null, job_id: /^~\d/.test(r.slug || "") ? r.slug : null, ...extra };
  };
  const q = up.queue ?? {};
  for (const r of q.ready ?? []) out.set(r.item_id, { id: r.item_id, ...queued(r, { posted_at: tsIn(r.note), demo: { kind: "demo", label: r.demo_ok ? "Demo ready" : "Demo gated", ok: !!r.demo_ok, url: r.demo }, vsl: "record", status: r.demo_ok ? "Staged" : "Blocked" }) });
  for (const r of q.recorded ?? []) out.set(r.item_id, { id: r.item_id, ...queued(r, { posted_at: tsIn(r.note), demo: { kind: "vsl", label: "VSL", ok: true }, vsl: "recorded", status: "Recorded" }) });
  for (const r of q.sent ?? []) out.set(r.item_id, { id: r.item_id, ...queued(r, { posted_at: r.ts, demo: { kind: "vsl", label: "VSL", ok: true, file: r.file }, vsl: "sent", status: "Sent", client: m4(r).client ?? null, title: m4(r).title ?? r.title ?? null }) });

  const rows: any[] = [];
  for (const id of ids) {
    const b = out.get(id); if (!b) continue;
    const one = os.get(id) ?? null;
    if (one) {   // the job's own stage rows (host, compute, model, usd, no negative seconds) replace the old per-stage vsl_stage facts; the take hub's and the founder send-side stages stay
      const keep = (d.timelines?.[id]?.run?.stages ?? []).filter((g: any) => !LEGACY_STAGE.has(g.stage)), run = runOf(one);
      (d.timelines ??= {})[id] = { ...(d.timelines?.[id] ?? { steps: [] }), run: { ...run, stages: [...run.stages, ...keep].sort((a: any, b: any) => String(a.at).localeCompare(String(b.at))) } };
    }
    const tl = d.timelines?.[id] ?? null, st = states.get(id)!;
    const posted = tl?.primary?.kind === "Posted" ? tl.primary.at : b.posted_at ?? null;
    const claim = claimFor(cm, String(String(b.job_id ?? "").match(/~0\d{8,}/)?.[0] ?? String(b.url ?? "").match(/~0\d{8,}/)?.[0] ?? "").replace(/\D/g, "") || null, []);
    const video0 = videoOf(tl?.vsl ?? null, b, vm), video = defaultVideo(video0, one);   // the state reads the finished video as before; the row opens on the default version
    const take = hasOwnerTake(claim, video0, tl?.run?.stages), autoRender = isAutoRender(one, claim, take);   // UTO-7849: an AUTO-* render with no take is never Recorded, never the owner's
    const h0 = { tl, st, tracker: b.tracker ?? null, claim, hasVideo: !!video0?.url, videoAt: video0?.at ?? null, videoless: kinds.get(id) === "cold_apps" || kinds.get(id) === "gov_contract", autoRender, take, ledgerSentAt: ledgerSentAt(one?.slug), one };
    const hs = stateOf(h0), steps = hs.steps;
    const found = tl?.found_at ?? b.found_at ?? null;
    const title = b.title || b.client || "(no title)";
    rows.push({
      id, kind: kinds.get(id) ?? "job", title, client: b.client && b.client !== title ? b.client : null, source: b.source ?? null, tags: b.tags ?? [], closed: !!b.closed,
      job_tag: b.job_tag ?? null, job_id: b.job_id ?? null, url: b.url ?? null, location: b.location ?? null, employment: b.employment ?? null, logo: b.logo ?? null,
      posted_at: posted, found_at: found, founder: b.founder ?? null, market: b.market ?? null,
      state: { ...st, key: hs.state.key, label: hs.state.label, why: hs.state.why, ready_at: hs.built_at, sent_at: hs.sent_at, video: hs.video }, claim: hs.claim, claim_view: claim, timeline: steps, activity: activityOf({ ...h0, steps, found, replies: [] }),
      facts: (b.facts ?? []).filter((f: any) => f?.[0] !== "post to video").map((f: any) => f?.[0] === "fit" && f[1] && typeof f[1] === "object" ? ["fit", (() => { const v = Object.values(f[1]); return v.filter(Boolean).length + "/" + v.length + " checks"; })()] : f),   // a funding row's fit is its checklist object: "6/6 checks", never "[object Object]"
        // fleet#10562: no post-to-video clock (the 30-min VSL SLA is gone) tracker: b.tracker ?? null, one_shot: b.one_shot ?? null, demo: b.demo ?? null, vsl_stage: b.vsl ?? null, status: b.status ?? null,
      reply_count: b.reply_count ?? null, lag: b.lag ?? null, contract: b.contract ?? null,
      video, letter: tl?.letter ?? (one?.draft_letter ? { text: one.draft_letter, file: null, sent_at: null, proposal_id: null, draft: true } : null), resume: resumeFor(one?.slug), demo_url: demoUrlFor(one?.slug), demo_views: demoViewsFor(one?.slug), build: tl?.run ?? null, stuck: tl?.stuck ?? null, declined: tl?.declined ?? null, oneshot: one,
      ident: { ...identOf({ kind: kinds.get(id) ?? "job", job_id: b.job_id ?? String(b.url ?? "").match(/~0\d{8,}/)?.[0] ?? b.job_tag ?? one?.slug?.match(/-(\d{4,6})$/)?.[1] ?? null, title }, one, !!hs.claim?.claimed, (() => { const f = clockFact(posted, steps.find(x => x.key === "recorded")?.at ?? null)[0]; return f ? parseInt(f[1], 10) : null; })(), video?.version ?? null), ...(autoRender && !hs.claim?.claimed ? { voice: "ai" as const } : {}), take },
    });
  }
  return rows;
}

export type HuntsQuery = HuntFilter & { cursor?: string; limit?: number; bucket?: Bucket; lane?: string };

/** the owner 12-01 (vsl_review_flow_1201): the list is ordered ONLY by status: Ready to send (oldest ready first) > Building > Found > Sent > Stopped (bottom). The order is the review queue's
 *  (review.ts sortQueue, cached 3 s / stale-while-revalidate 30 s); a hunt outside the queue (an unsent backlog post older than 72 h) sits after Sent, newest first, as before. */
async function byStatus<T extends { id: string }>(ws: string, all: T[]) {
  const { reviewQueue, RANK } = await import("./review.ts");
  const q = await reviewQueue(ws).catch(() => []);
  const info = new Map(q.map((r, i) => [r.id, { rank: RANK[r.status], i, status: r.status, reason: r.stopped?.reason ?? null }]));
  if (!q.length) return { all, info };
  return { info, all: all.slice().sort((a, b) => {
    const x = info.get(a.id), y = info.get(b.id), ra = x ? x.rank : 3.5, rb = y ? y.rank : 3.5;
    return ra !== rb ? ra - rb : x && y ? x.i - y.i : 0;
  }) };
}

/** fleet#10616: the hunts cursor is `<index>.<id>`: the last row's id and where it sat. The UI passes it back unread.
 *  A cursor whose row is still in the list resumes right after it. A cursor whose row has left the list (it was sent, stopped,
 *  or no longer matches the filter) resumes at the place it held, so the rows that moved up into it are read and page 1 is never read again.
 *  A bare id (the old cursor) that is not in the list ends the paging (cursor_found: false) instead of restarting from the top. */
export const huntsCursor = (i: number, id: string) => `${i}.${id}`;
export function huntsPageStart(all: { id: string }[], cursor?: string | null): { at: number; cursor_found: boolean | null } {
  if (!cursor) return { at: 0, cursor_found: null };
  const exact = all.findIndex(r => r.id === cursor);
  if (exact >= 0) return { at: exact + 1, cursor_found: true };
  const m = /^(\d+)\.(.+)$/.exec(cursor);
  if (!m) return { at: all.length, cursor_found: false };
  const k = all.findIndex(r => r.id === m[2]);
  return k >= 0 ? { at: k + 1, cursor_found: true } : { at: Math.min(Number(m[1]), all.length), cursor_found: false };
}

/** GET /api/v2/leads: a page of hunt rows after `cursor` (huntsCursor), in status order (byStatus). */
export async function v2Hunts(ws: string, o: HuntsQuery) {
  const t0 = Date.now(), limit = Math.min(50, Math.max(1, Math.floor(o.limit || 10)));
  // UTO-10736: with `bucket`, the list is split into sending (planned to send + sent) and not_sending (with the reason); counts of both ride on the page
  // the owner 12-20: a tap on a campaign card filters the list to that campaign state over ALL leads (campaign_strip.ts), not the 7-day window
  const lane = await laneIds(ws, o.lane);
  if (lane) o = { ...o, bucket: undefined };   // a campaign filter lists every lead in that state, worked or not
  // 12-20 (total fell 1,247 -> 844 when Freelance marketplaces was paused, #17394): a paused family still leaves the list, but its rows in this same view are counted
  // and returned as `paused` ({ upwork: 405 }), so the header reads the whole total; nothing is lost, resume brings them back (sources.ts)
  const pz = o.kind || lane ? new Set<string>() : await pausedTypes(ws);
  const sel0 = (await selectHunts(ws, lane ? { ...o, posted: "all", all: true } : o.bucket ? { ...o, all: true, withPaused: pz.size > 0 } : { ...o, withPaused: pz.size > 0 })).filter(r => typeLabel(r.type) != null);
  const sel = lane ? sel0.filter(r => lane.has(r.id)) : sel0;   // fleet#10562: calls / application rows are not hunts
  // UTO-16560 (the owner ask 10416): Active and Warm keep their own order, but with a bucket they read the review status too, so a review-stopped row leaves them like every other view
  const { all: ordered, info } = o.warm || o.active ? { all: sel, info: o.bucket ? (await byStatus(ws, sel)).info : new Map() } : { all: byPosted(sel), info: (await byStatus(ws, sel)).info };   // the owner 12-07: newest POSTED first on every tab; the review status still rides on the row   // UTO-8109: the Warm view keeps newest-warm-first; UTO-8685: Active keeps its own order
  // the owner 12-20: replies first, then newest (stable: the order inside each group is kept)
  const rep = await repliedIds(ws);
  if (rep.size) { const a = ordered.filter(r => rep.has(r.id)), b = ordered.filter(r => !rep.has(r.id)); ordered.splice(0, ordered.length, ...a, ...b); }
  let all = ordered, counts: { sending: number; not_sending: number } | undefined, why = new Map<string, string | null>();
  const paused: Record<string, number> = {};
  const unpause = (rows: typeof ordered) => rows.filter(r => { if (!pz.has(r.type)) return true; paused[r.type] = (paused[r.type] ?? 0) + 1; return false; });
  if (o.bucket) {
    const oc = await outcomesFor(ws, ordered.map(r => r.id));
    const jobs = await jobFactsFor(ws, ordered.map(r => r.id));
    const founderOnly = isStartup(o.kind) || o.kind === "job" || !(await wsRunsBuildPipeline(ws));   // fleet#17273: without the build pipeline every lead is worked
    const b = new Map(ordered.map(r => { const i = info.get(r.id);
      return [r.id, bucketOf({ sent: r.state.key === "sent" || ["submitted", "sent", "replied"].includes(oc.get(r.id)?.key ?? ""), type: r.type, fitOk: r.fit_ok, planned: plannedRow(r, founderOnly),
        stop: i?.status === "stopped" ? i.reason ?? "" : null, stopReason: oc.get(r.id)?.stop_reason ?? null, outcome: oc.get(r.id) ?? null, job: jobs.get(r.id) ?? null })] as const; }));
    counts = { sending: 0, not_sending: 0 };
    for (const r of ordered) if (!pz.has(r.type)) counts[b.get(r.id)!.bucket]++;
    all = unpause(ordered.filter(r => b.get(r.id)!.bucket === o.bucket));
    for (const r of all) why.set(r.id, b.get(r.id)!.reason);
  } else all = unpause(ordered);
  const { at, cursor_found } = huntsPageStart(all, o.cursor);
  const slice = all.slice(at, at + limit);
  const rows = await rowsFor(ws, slice);
  const next = at + limit < all.length ? huntsCursor(at + slice.length - 1, slice[slice.length - 1].id) : null;
  for (const r of rows) { const i = info.get(r.id); r.review = i ? { status: i.status, reason: i.reason } : null; }   // the list highlights Ready, greys Stopped with its reason
  await withJobRefs(ws, rows, o.bucket === "not_sending" ? why : null);
  return { items: rows, next_cursor: next, total: all.length, ...(counts ? { counts } : {}), ...(Object.keys(paused).length ? { paused } : {}), ...(cursor_found === false ? { cursor_found } : {}), ms: Date.now() - t0 };
}

/** fleet#10562: each hunt's one-shot job verdict (oneshot_jobs.doc): state, send_off.why, stop_reason, fit. One query for the whole list; a failure leaves the rows as the old rule saw them. */
const JOB_TTL_MS = 60_000;   // measured 12-09: the uncached all-hunts list took 13 s on a loaded Ra (load 34); the verdicts change by the minute, not the second
const jobCache = new Map<string, { at: number; f: JobFacts }>();
export async function jobFactsFor(ws: string, ids0: string[]): Promise<Map<string, JobFacts>> {
  const m = new Map<string, JobFacts>(), now = Date.now();
  const ids: string[] = [];
  for (const id of ids0) { const c = jobCache.get(ws + id); if (c && now - c.at < JOB_TTL_MS) m.set(id, c.f); else ids.push(id); }
  if (!ids.length) return m;
  const fresh = await jobFactsUncached(ws, ids);
  for (const [id, f] of fresh) { m.set(id, f); jobCache.set(ws + id, { at: now, f }); }
  if (jobCache.size > 20000) for (const k of jobCache.keys()) { jobCache.delete(k); if (jobCache.size < 10000) break; }
  return m;
}
async function jobFactsUncached(ws: string, ids: string[]): Promise<Map<string, JobFacts>> {
  const m = new Map<string, JobFacts>();
  let ext = new Map<string, string>();
  try {
    const rs = await withWorkspace(ws, async tx => (await tx.query(`select i.id, i.lead_source, i.external_id, o.doc->>'state' as state, o.doc->'send_off'->>'why' as send_off, o.doc->>'stop_reason' as stop_reason,
      case when jsonb_typeof(o.doc->'fit') = 'number' then (o.doc->>'fit')::float8 end as fit
      from leads i left join oneshot_jobs o on o.lead_id = i.id where i.id = any($1::uuid[])`, [ids])).rows);
    for (const r of rs) {
      m.set(r.id, { state: r.state ?? null, sendOff: r.send_off ?? null, stopReason: r.stop_reason ?? null, fit: r.fit ?? null, noSubmitter: r.lead_source === "upwork" ? null : noSubmitter(r.external_id) });
      if (r.lead_source !== "upwork" && r.external_id) ext.set(r.id, r.external_id);
    }
  } catch { /* no job verdict: the old rule */ }
  const apps = await applicationStops([...new Set(ext.values())]).catch(() => new Map());
  for (const [id, u] of ext) { const a = apps.get(u); const f = m.get(id); if (a && f) { f.appStatus = String(a.status ?? "").toLowerCase() || null; f.appText = appStopText(a); } }
  return m;
}

/** UTO-10736: every row carries its job id (job_ref: the Upwork job id, or the ATS candidate id such as workday:46951); a not_sending row carries its plain reason (not_sending_reason). Page rows only: one query. */
async function withJobRefs(ws: string, rows: any[], reasons: Map<string, string | null> | null) {
  if (!rows.length) return;
  const ex = new Map<string, { external_id: string | null; reject: string | null }>();
  try {
    const rs = await withWorkspace(ws, async tx => (await tx.query("select id, external_id, details->>'reject_reason' as reject from leads where id = any($1::uuid[])", [rows.map(r => r.id)])).rows);
    for (const r of rs) ex.set(r.id, { external_id: r.external_id ?? null, reject: r.reject ?? null });
  } catch { /* the id then falls back to what the row already carries */ }
  // UTO-10698: the application's own stop words (applications.db) for the unfinished cold / founder rows of this page, then ONE stop_reason on every row
  const apps = await applicationStops([...new Set(rows.filter(r => r.kind !== "upwork" && ex.get(r.id)?.external_id).map(r => ex.get(r.id)!.external_id!))]).catch(() => new Map());
  for (const r of rows) {
    const e = ex.get(r.id);
    r.stop_reason = stopReasonOf({ kind: r.kind, url: r.url, external_id: e?.external_id, sent: r.state?.key === "sent" || ["submitted", "sent", "replied"].includes(r.outcome?.key ?? ""),
      review: r.review, oneshot: r.oneshot, declined: r.declined ?? null, rejectReason: e?.reject ?? null, app: e?.external_id ? apps.get(e.external_id) ?? null : null, outcome: r.outcome, steps: r.timeline });
    r.type_label = typeLabel(r.kind); r.lead_type = leadType(r.kind); r.job_id4 = jobId4({ kind: r.kind, job_id: r.job_id, url: r.url, external_id: e?.external_id, id: r.id });
    r.job_ref = jobRef({ kind: r.kind, job_id: r.job_id, url: r.url, external_id: e?.external_id });
    if (reasons) { const w = reasons.get(r.id); r.not_sending_reason = (w && !/^(Declined: failed the fit check|Out of scope: no (?:one-shot|Build) answers this post)$/.test(w) ? w : e?.reject?.replace(/^Dropped at intake:?\s*/i, "") || w) ?? "Not planned to send"; }
  }
}

/** GET /api/v2/leads/:id: one hunt row (any age). */
export async function v2Hunt(ws: string, id: string) {
  const l = await lightOf(ws, id); if (!l) return null;
  const row = (await rowsFor(ws, [{ id, state: l.state, type: l.type, warm: l.warm }]))[0] ?? null;
  if (row) {   // UTO-13567 (the owner 12-11, row #8051 "Being built and sent by the fleet" while the sender had skipped it on fit 20): the lead page reads the list's own verdict
    const oc = row.outcome ?? null, jf = (await jobFactsFor(ws, [id]).catch(() => new Map<string, JobFacts>())).get(id) ?? null;
    const b = bucketOf({ sent: row.state?.key === "sent" || ["submitted", "sent", "replied"].includes(oc?.key ?? ""), type: l.type, fitOk: l.fit_ok, planned: plannedRow(l, !(await wsRunsBuildPipeline(ws))),
      stop: row.review?.status === "stopped" ? row.review.reason ?? "" : null, stopReason: oc?.stop_reason ?? null, outcome: oc, job: jf });
    row.not_sending_reason = b.bucket === "not_sending" ? b.reason ?? "Not planned to send" : null;
  }
  if (row) {   // the owner 12-11: the lead page says what is owed next and by whom (the earliest open next_steps row), and whether they ever answered (HubSpot record: next activity + owner)
    const q = await withWorkspace(ws, async tx => ({
      step: (await tx.query("select what, due_at, owner from next_steps where item_id = $1 and done_at is null order by due_at asc nulls last, created_at limit 1", [id])).rows[0] ?? null,
      sent: (await tx.query("select count(*)::int as n, min(sent_at) as first, max(sent_at) as last from touches where item_id = $1 and status = 'sent'", [id])).rows[0],
      replies: (await tx.query("select count(*)::int as n, max(received_at) as last from replies where item_id = $1 and coalesce(outcome, '') <> 'bounce'", [id])).rows[0] }));
    const iso = (d: Date | string | null) => d ? new Date(d).toISOString().replace(/\.\d{3}Z$/, "Z") : null;
    row.next = q.step ? { what: q.step.what, due_at: iso(q.step.due_at), owner: q.step.owner } : null;
    row.reply = { replied: q.replies.n > 0, last_at: iso(q.replies.last), sent: q.sent.n, last_sent_at: iso(q.sent.last), stage: q.replies.n > 0 ? "replied" : q.sent.n ? "sent, no reply" : null };
  }
  if (row) { await withJobRefs(ws, [row], null); row.application = await applicationDetail(row.url ?? null).catch(() => null); row.summary = summaryOf(row, row.application); row.pipeline = pipelineOf(row, await pipelineData(ws, id, row.oneshot?.slug ?? null).catch(() => ({ touches: [], replies: [], doc: null, versions: [], views: { n: 0, last_at: null, max_pct: null, watched_s: null } }))); }   // UTO-10735: the one summary the web page and the app draw
  return row;
}

/** The hunt rows of these light rows in one build (the review queue reads all of them, not a page). */
export const v2Rows = (ws: string, lights: { id: string; state: HuntState; type: string; warm?: Warm | null }[]) => rowsFor(ws, lights);

/** The v2 rows (with their outcome) of these light rows, in their order. fleet#10586: the feed build and the three side reads run together, not one after another. */
async function rowsFor(ws: string, lights: { id: string; state: HuntState; type: string; warm?: Warm | null }[]): Promise<any[]> {
  if (!lights.length) return [];
  const ids = lights.map(r => r.id);
  const [d, cm, vm, os] = await Promise.all([buildFeed(ws, ids), claims(), videos(), oneshotFor(ws, ids)]);
  const rows = withWarm(await withOutcome(ws, rowsFrom(d, ids, new Map(lights.map(r => [r.id, r.state])), new Map(lights.map(r => [r.id, r.type])), cm, vm, os)), lights);
  // fleet#10562: the rebuilt timeline (timeline.ts) from the ledgers, the job's t{} and the touches; `activity` is its events
  const jf = await jobFactsFor(ws, ids), kinds = new Map(lights.map(l => [l.id, l.type]));
  await withTimeline(ws, rows, id => jobNotSending(kinds.get(id) ?? "", jf.get(id)));
  await withTypes(ws, rows);   // docs/features/hunt-types.md section 7: type, build_v, video_v on every row
  await withPeople(ws, rows);  // ask 10776: every person reached at the company, each with their own timeline
  await withSalesBlaster(ws, rows);  // 12-13: the SalesBlaster campaign, each person's sends from SalesBlaster mailboxes, its replies
  await withCampaigns(ws, rows);
  await withDots(ws, rows);  // the owner 12-20: the 4 campaign dots (Utopia Email, SalesBlaster Email, LinkedIn, Network Map), last touch, replied  // fleet-u79fj: one aggregate card per campaign type (Utopia email, SalesBlaster email, LinkedIn), expanding to people and touches
  await withParts(ws, rows);  // the owner 12-20: the three parts on every lead (Auto-Apply, Direct Outreach, Personalized URL)
  withJourney(rows);  // fleet-y9ndz: stage (Lead..Paid), one lane per channel (Application, Utopia email, SalesBlaster email, LinkedIn, Upwork), dated events
  return rows;
}

/** UTO-8109: every row carries its warm flag ({at, why: 'opens'|'reply', opens} or null), so any view shows the Warm chip. */
export function withWarm<T extends { id: string; warm?: unknown }>(rows: T[], lights: { id: string; warm?: Warm | null }[]): T[] {
  const m = new Map(lights.map(l => [l.id, l.warm ?? null]));
  for (const r of rows) r.warm = m.get(r.id) ?? null;
  return rows;
}

/** Each row's outcome (submitted / sent / replied) and the resume that went with it (outcome.ts; the owner 12-04: shown on the hunt item itself). */
async function withOutcome<T extends { id: string; outcome?: unknown }>(ws: string, rows: T[]): Promise<T[]> {
  const m = await outcomesFor(ws, rows.map(r => r.id));
  for (const r of rows) r.outcome = m.get(r.id) ?? null;
  return rows;
}
