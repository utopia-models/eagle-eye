// fleet#10562: the readers behind timeline.ts. The two send ledgers (JSONL on Ra, read by mtime, never held open) and the DB facts of a page's hunts (one query each).
// A ledger line holds an address; only the domain leaves this file.
import { existsSync, readFileSync, statSync } from "node:fs";
import { withWorkspace } from "./db.ts";
import { buildTimeline, SENT_RUNGS, sentStepAt, type TlFacts, type Touch, type VideoEvent } from "./timeline.ts";
import type { JobFacts } from "./hunt_bucket.ts";

const STATE = process.env.FLEET_ONESHOT_STATE || "/var/lib/eagle-eye/state";
type Cache<T> = { mtime: number; v: T };
const caches = new Map<string, Cache<any>>();
function jsonl(path: string): any[] {
  try { return readFileSync(path, "utf8").split("\n").filter(Boolean).flatMap(l => { try { return [JSON.parse(l)]; } catch { return []; } }); } catch { return []; }
}
function cached<T>(path: string, parse: (rows: any[]) => T, empty: T): T {
  if (!existsSync(path)) return empty;
  const m = statSync(path).mtimeMs, c = caches.get(path);
  if (c && c.mtime === m) return c.v;
  const v = parse(jsonl(path)); caches.set(path, { mtime: m, v }); return v;
}

export type UpSend = NonNullable<TlFacts["upSend"]>;
/** upwork-send.jsonl by slug: the proposal that went out (`sent:true`), else the latest skip. */
export function upworkSendBySlug(path = STATE + "/upwork-send.jsonl"): Map<string, UpSend> {
  return cached(path, rows => {
    const m = new Map<string, UpSend>();
    for (const r of rows) {
      if (!r.slug) continue;
      const e = m.get(r.slug) ?? {};
      if (r.sent === true) e.sent = { at: r.at, arm: r.arm ?? null, connects: r.connects ?? null, video: r.video ?? null, proposal_id: r.proposal_id ?? null };
      else if (r.skipped === true) e.skipped = { at: r.at, why: String(r.why ?? "") };
      m.set(r.slug, e);
    }
    return m;
  }, new Map());
}

export type Mail = NonNullable<TlFacts["mail"]>;
const MAIL_KIND = (r: any): "e1" | "resume" | "e2" | null => r.touch === "e2" ? "e2" : r.first_touch === true ? "e1" : r.touch === "email-resume" ? "resume" : r.touch === "email-1" || r.touch === "e1" ? "e1" : null;
/** tenant_mail/sent.jsonl by slug: each intent paired with the next send of that slug (file order). Touch names vary (email-1, e1, email-resume, e2); a first_touch intent is Utopia email step 1.
 *  The recipient's domain only. */
export function mailBySlug(path = STATE + "/tenant_mail/sent.jsonl"): Map<string, Mail> {
  return cached(path, rows => {
    const m = new Map<string, Mail>();
    const open = new Map<string, { kind: "e1" | "resume" | "e2"; intentAt: string | null; sendAt: string | null }>();
    for (const r of rows) {
      if (!r.slug || r.test === true) continue;
      const e = m.get(r.slug) ?? { items: [], domain: null };
      if (r.kind === "intent") { const kind = MAIL_KIND(r); if (!kind) continue; const it = { kind, intentAt: r.ts ?? null, sendAt: null }; e.items.push(it); open.set(r.slug, it); e.domain = String(r.to ?? "").split("@")[1] ?? e.domain; }
      else if (r.kind === "send") { const it = open.get(r.slug); if (it) { it.sendAt = r.ts ?? null; open.delete(r.slug); } e.domain = e.domain ?? (String(r.to ?? "").split("@")[1] ?? null); }
      m.set(r.slug, e);
    }
    return m;
  }, new Map());
}

/** UTO-13568: the time the send ledgers say this job's first send went out (the Upwork proposal, else the first confirmed email), or null. The same lines
 *  timeline.ts turns into the Sent / Email sent steps, so the row's state and its timeline read one fact. */
export function ledgerSentAt(slug: string | null | undefined, up = upworkSendBySlug(), mail = mailBySlug()): string | null {
  if (!slug) return null;
  const u = up.get(slug)?.sent?.at;
  if (u && !isNaN(Date.parse(u))) return u;
  const sends = (mail.get(slug)?.items ?? []).map(i => i.sendAt).filter((t): t is string => !!t && !isNaN(Date.parse(t))).sort((a, b) => Date.parse(a) - Date.parse(b));
  return sends[0] ?? null;
}

export type DbFacts = Pick<TlFacts, "job" | "touches" | "application" | "stage" | "foundAt" | "postedAt" | "video" | "stopReason"> & { slug: string | null };
/** One page of hunts: the job's t{} stamps, the touches and the application record. Two queries for the whole page. */
export async function timelineDbFacts(ws: string, ids: string[]): Promise<Map<string, DbFacts>> {
  const out = new Map<string, DbFacts>();
  if (!ids.length) return out;
  await withWorkspace(ws, async tx => {
    const hs = (await tx.query(`select i.id, i.stop_reason, i.stage, i.found_at, i.signal_at, i.details->'application' as application, o.slug, o.doc->>'state' as jstate, o.doc->'t' as t, o.doc->'block_reason'->>'detail' as block
      from leads i left join oneshot_jobs o on o.lead_id = i.id where i.id = any($1::uuid[])`, [ids])).rows;
    const ts = (await tx.query(`select item_id, step, channel, status, sent_at, due_at, details->>'retry_at' as retry_at, coalesce((details->>'legacy_failed')::boolean, false) as legacy, coalesce(details->>'error', details->>'last_error', details->>'reason') as err from touches where item_id = any($1::uuid[])`, [ids])).rows;
    // supplemental events (design section 6): the video's own record, read beside the timeline and never into a step or the status
    const vs = (await tx.query(`select lead_id, event, at, payload from deal_events where lead_id = any($1::uuid[]) and class = 'supplemental' order by at`, [ids])).rows;
    const vby = new Map<string, VideoEvent[]>();
    for (const v of vs) { const a = vby.get(v.lead_id) ?? []; a.push({ event: v.event, at: new Date(v.at).toISOString(), version: v.payload?.video_version ?? null, watch_pct: v.payload?.watch_pct ?? null }); vby.set(v.lead_id, a); }
    const by = new Map<string, Touch[]>();
    for (const t of ts) { const a = by.get(t.item_id) ?? []; a.push({ step: t.step, channel: t.channel, status: t.status, sent_at: t.sent_at ? new Date(t.sent_at).toISOString() : null, due_at: t.due_at ? new Date(t.due_at).toISOString() : null,
      retry_at: t.retry_at && !t.legacy ? t.retry_at : null, error: t.err ? String(t.err).trim().slice(0, 200) : null }); by.set(t.item_id, a); }
    for (const h of hs) out.set(h.id, { slug: h.slug ?? null, stage: h.stage ?? null, foundAt: h.found_at ? new Date(h.found_at).toISOString() : null, postedAt: h.signal_at ? new Date(h.signal_at).toISOString() : null,
      job: h.slug ? { slug: h.slug, state: h.jstate ?? null, t: h.t ?? {}, blockedWhy: h.block ? "Build failed after its retries: " + String(h.block).slice(0, 140) : null } : null,
      touches: by.get(h.id) ?? [], application: h.application ?? null, stopReason: h.stop_reason ?? null, video: { events: vby.get(h.id) ?? [] } });
  });
  return out;
}

/** Attach `tl` ({steps, events, strip}) to each v2 row, replacing the legacy `activity`. `why` = bucketOf's reason for a row that will never be sent. */
export async function withTimeline(ws: string, rows: any[], why: (id: string) => string | null = () => null): Promise<void> {
  if (!rows.length) return;
  let db = new Map<string, DbFacts>();
  try { db = await timelineDbFacts(ws, rows.map(r => r.id)); } catch { /* the row keeps its legacy steps */ }
  const up = upworkSendBySlug(), mail = mailBySlug();
  for (const r of rows) {
    const d = db.get(r.id); const kind = r.kind === "job" || r.kind === "startup" ? "founder" : r.kind;
    const slug = d?.slug ?? r.oneshot?.slug ?? null;
    const f: TlFacts = { kind, postingUrl: r.url ?? null, postedAt: r.posted_at ?? d?.postedAt, foundAt: r.found_at ?? d?.foundAt, stage: d?.stage, sentAt: r.state?.sent_at ?? null, job: d?.job ?? null,
      upSend: slug ? up.get(slug) ?? null : null, mail: slug ? mail.get(slug) ?? null : null, touches: d?.touches ?? [], application: d?.application ?? r.founder?.application ?? null,
      tracker: r.tracker ?? null, reply: r.outcome?.key === "replied" ? { at: r.outcome.at ?? null } : null, notSendingWhy: why(r.id),
      video: d?.video ?? null, stopReason: d?.stopReason ?? null };
    const t = buildTimeline(f);
    r.tl = { steps: t.steps, strip: t.strip, video_step: t.video_step, supp: t.supp, status: t.status };
    // UTO-13568: ONE state. The row's state is its latest real event: a timeline that reached the send (a ledger send, a sent touch, a submitted application, a reply) makes the row
    // Sent, so the chip, the page and the timeline never disagree (Linear: the latest event sets the status). A stopped row keeps its own state.
    if (r.state && r.state.key !== "sent" && t.status.key !== "stopped" && SENT_RUNGS.has(t.status.key))
      r.state = { ...r.state, key: "sent", label: "Sent", why: null, sent_at: r.state.sent_at ?? sentStepAt(t.steps) };
    // UTO-13617 (the owner 12-11: "technically everything is active. As far as the state needs to reflect the new set of timelines"): a sent row is still a live lead, so its word
    // is the timeline's furthest rung past the send (Viewed, Replied, Interview, Call booked, Offer, Hired, Paid), not a flat "Sent". The key stays "sent" (filters, buckets, counts).
    if (r.state?.key === "sent" && t.status.key === "applied" && !t.steps.some(x => x.state === "done" && !NOT_OUTREACH.has(x.key))) r.state = { ...r.state, label: "Applied", stage: "applied" };   // an application with no outreach touch is Applied, never Sent / Contacted (key stays "sent" for filters and buckets)
    if (r.state?.key === "sent" && PAST_SEND.has(t.status.key)) r.state = { ...r.state, label: t.status.label, stage: t.status.key };
    if (r.state) r.state = notSentState(r.state, t.steps, kind);
    r.activity = t.events;
  }
}
/** UTO-16805: a lead the sender passed over (the timeline's "skipped" step: aged out, page unread, fit) is Not sent + why, never Building or Posted with no reason
 *  (40 Upwork rows 12-13). The key stays (filters, buckets, counts); a sent, recorded or stopped row keeps its word. */
export function notSentState<T extends { key?: string; label?: string; why?: string | null }>(state: T, steps: { key: string; state?: string; at?: string | null; why?: string | null }[],
  kind: string = "upwork", now: number = Date.now()): T {
  if (state.key === "sent" || state.key === "recorded" || state.label === "Stopped" || steps.some(x => x.key === "sent" && x.state === "done")) return state;
  const skip = steps.find(x => x.key === "skipped");
  if (skip) return { ...state, label: "Not sent", why: skip.why || "passed over by the sender" };
  const stop = steps.find(x => x.key === "stopped");   // the timeline's "Will not be sent" step: the row says Stopped with that reason, never Building
  if (stop) return { ...state, label: "Stopped", why: stop.why || "will not be sent" };
  // an Upwork post a day old with no send: the sender only sends in the first hour (config fresh_max_min), so it aged out before the skip ledger logged it (pre UTO-16974)
  const posted = Date.parse(steps.find(x => x.key === "posted")?.at ?? "");
  if (kind === "upwork" && steps.some(x => x.key === "found" || x.key === "built") && !isNaN(posted) && now - posted > 86_400_000) return { ...state, label: "Not sent", why: "not sent in the first hour after posting (freshness window)" };
  return state;
}
/** UTO-13617: the timeline rungs after the send that name a sent row's state (the send itself, applied/sent, keeps the word Sent). */
/** Steps that are not outreach: a row whose only done steps are these (and an application) is Applied, never Sent (the cold_apps ladder has no sent rung, so the status alone cannot tell). */
export const NOT_OUTREACH = new Set(["posted", "found", "prepared", "built", "applied", "submitted", "skipped", "stopped"]);
export const PAST_SEND = new Set(["viewed", "replied", "interview", "call", "offer", "hired", "paid", "notice_sent"]);
export type { JobFacts };
