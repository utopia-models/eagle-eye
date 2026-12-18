// The VSL review queue (the owner 12-01 cards, fleet#2097): ONE list of every Upwork and founder hunt, ordered ONLY by status, never pinned by hand.
//   Ready (slightly highlighted, oldest ready first) > Building (minutes-since-post clock) > Found > Sent > Stopped (greyed, bottom).
// Everything up to the send is automatic; the owner presses Send, Iterate or Stop on a Ready row. Nothing here sends on its own.
// statusOf / sortQueue / toQueueRow are PURE (test/review_queue.test.ts replays 50 status changes through them and the page's reconciler).
// The pipeline's job record (oneshot/upwork, oneshot/founder) may carry details.status / ready_at / versions[]; when it does that word wins, else the status is derived from the
// hunt's one state (hunt_state.ts) so the queue works before those fields exist.
import { createHash } from "node:crypto";
import { withWorkspace, type Tx } from "./db.ts";
import { selectHunts } from "./feed.ts";
import { v2Rows } from "./v2.ts";
import { emit } from "./rest.ts";
import type { Ident } from "./oneshot.ts";
import { OWNER } from "./owner.ts";
import { isStartup } from "./lane_names.ts";   // fleet-brdqs: the startup lane under either name

export type RStatus = "ready" | "building" | "found" | "sent" | "stopped" | "dropped";
export const RANK: Record<RStatus, number> = { ready: 0, building: 1, found: 2, sent: 3, stopped: 4, dropped: 4 };
export const LABEL: Record<RStatus, string> = { ready: "Ready to send", building: "Building", found: "Lead", sent: "Sent", stopped: "Stopped", dropped: "Dropped" };

export type Version = { v: number; url: string | null; at: string | null; note: string | null };
export type QueueRow = {
  id: string; kind: "upwork" | "founder" | "job"; title: string; client: string | null; source: string | null; url: string | null;
  status: RStatus; label: string; posted_at: string | null; found_at: string | null; ready_at: string | null; sent_at: string | null; stopped: { reason: string; at: string | null } | null;
  minutes_since_post: number | null;       // Building: the clock from the post to now; Ready/Sent: from the post to the video (what the owner measures against 30)
  rebuilding: boolean;                      // Iterate pressed: version n+1 is being rendered, the row is Building until it lands
  video: { url: string; kind?: string | null } | null; versions: Version[]; version: number;
  ident: Ident | null;     // job id, title, one-shot type, variant + name, version, post-to-video minutes: shown above every video (the owner 12-01 ~18:55 ET)
  facts: any[]; timeline: any[]; job_ref: string | null; fit: number | null; rev?: string;
  sequence?: any[] | null; // the founder L-14 touches PREPARED for this post (oneshot/founder/prepare_sequence.py): {step, day, label, channel, due_at, to, waiting, subject, body}; shown as Ready, sent only on Send
  application?: any;       // a founder ATS application prepared for this post (ats_intake.py): {state, post_to_ready_s, submitted, unfilled...}; Send submits it (review.py apply)
};

const ms = (t?: string | null) => (t ? Date.parse(t) : NaN);
const num = (n: number) => (Number.isFinite(n) ? n : null);

/** The review decision a hunt carries in details.review: {stopped:{reason,at}, notes:[{v,text,at}], iterate:{from_v,at}} (written by the buttons below). */
export type Decision = { stopped?: { reason: string; at: string } | null; notes?: { v: number; text: string; at: string }[]; iterate?: { from_v: number; at: string } | null };

/** The ONE status of a row. Precedence: the owner's Stop > the pipeline's own status word > sent > an Iterate in flight > video ready > building > found. */
export function statusOf(h: { state_key: string; has_video: boolean; details_status?: string | null; decision?: Decision | null; ready_at?: string | null }): RStatus {
  const d = h.decision;
  if (d?.stopped) return "stopped";
  const w = String(h.details_status ?? "").toLowerCase();
  if (w === "stopped") return "stopped";
  if (h.state_key === "sent" || w === "sent") return "sent";
  if (d?.iterate && !(h.ready_at && ms(h.ready_at) > ms(d.iterate.at))) return "building";   // v(n+1) not landed yet
  if (w === "ready") return "ready";
  if (w === "building" || w === "iterating") return "building";
  if (h.state_key === "recorded" && h.has_video) return "ready";
  if (h.state_key === "building") return "building";
  return "found";
}

/** Order: status rank, then within a status: Ready oldest ready first (the one waiting longest tops it); Building the longest clock first (oldest post); Found newest post first;
 *  Sent and Stopped newest first. The id breaks every tie, so the same rows always give the same order (no jumping). */
export function sortQueue<T extends { id: string; status: RStatus; posted_at: string | null; ready_at: string | null; sent_at: string | null; stopped: { at: string | null } | null }>(rows: T[]): T[] {
  const t = (s: string | null | undefined, dflt: number) => { const x = ms(s); return Number.isNaN(x) ? dflt : x; };
  const key = (r: T): number => r.status === "ready" ? t(r.ready_at, t(r.posted_at, 0))
    : r.status === "building" ? t(r.posted_at, 0)
    : r.status === "found" ? -t(r.posted_at, 0)
    : r.status === "sent" ? -t(r.sent_at, t(r.posted_at, 0)) : -t(r.stopped?.at, t(r.posted_at, 0));
  return rows.slice().sort((a, b) => RANK[a.status] - RANK[b.status] || key(a) - key(b) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/** A stable fingerprint of what the page shows: the client repaints a row only when this changes, so an unchanged row is never touched (no flicker). Never includes the clock. */
export function revOf(r: Omit<QueueRow, "rev">): string {
  const { minutes_since_post: _m, ...rest } = r as any;
  return createHash("sha1").update(JSON.stringify(rest)).digest("hex").slice(0, 12);
}

/** Map one /api/v2 hunt row + its stored details to a queue row. `now` is a parameter so tests replay time. */
export type PipelineView = { key: string; status: string; ready_at: string | null; versions: { n: number; at: string | null; mp4?: string; note: string | null }[]; minutes_since_post: number | null; stop_reason: string | null; sent_at: string | null; iterating: boolean; variant?: string | null; checks?: any; held?: string[]; judge?: { pass: boolean | null; reasons?: string[]; backend?: string | null; session_id?: string | null; variant?: string | null; at?: string | null } | null };

/** The pipeline's own key for a hunt row (take API /vsl/review is keyed by job slug): the video slug, the founder script slug, else the one slug ending in the job id's tail. Never a guess between two. */
export function pipelineKey(h: any, keys: string[]): string | null {
  const vslug = String(h.video?.url ?? "").match(/\/api\/vsl\/file\/([\w.-]+)/)?.[1];
  for (const c of [vslug, h.founder?.script_slug]) if (c && keys.includes(c)) return c;
  const tail = String(h.job_id ?? "").replace(/\D/g, "").slice(-4);
  const hit = tail.length === 4 ? keys.filter(k => k.startsWith("up-") && k.endsWith("-" + tail)) : [];
  return hit.length === 1 ? hit[0] : null;
}

export function toQueueRow(h: any, details: any, now: number, pv?: PipelineView | null): QueueRow {
  const dec: Decision = details?.review ?? {};
  const hv = h.video?.url ? h.video : null;
  const stored: any[] = Array.isArray(details?.versions) ? details.versions : [];
  const notes = new Map<number, string>((dec.notes ?? []).map(n => [n.v, n.text]));
  let versions: Version[] = stored.map((s, i) => ({ v: Number(s.v ?? s.version ?? i + 1), url: s.url ?? (s.slug ? "/api/vsl/file/" + s.slug : null), at: s.at ?? s.rendered_at ?? null, note: s.note ?? notes.get(Number(s.v ?? i + 1)) ?? null }));
  if (pv?.versions?.length) versions = pv.versions.map(x => ({ v: x.n, url: null, at: x.at ?? null, note: x.note ?? notes.get(x.n) ?? null }));
  if (!versions.length && hv) versions = [{ v: 1, url: hv.url, at: hv.at ?? null, note: notes.get(1) ?? null }];
  versions.sort((a, b) => a.v - b.v);
  const readyAt = pv?.ready_at ?? h.oneshot?.ready_at ?? details?.ready_at_video ?? h.state?.video?.at ?? h.timeline?.find((s: any) => s.key === "recorded")?.at ?? (versions.at(-1)?.at ?? details?.ready_at ?? null);
  const pstatus = h.oneshot?.status === "stopped" ? "stopped" : pv?.status ?? h.oneshot?.status;   // no take-API record (every founder job): the one-shot job record in Postgres says it (a stale stop lives only there)   // the job record's own word (oneshot/upwork review_flow, oneshot/founder review) beats anything derived here
  const status = pstatus === "ready" || pstatus === "building" || pstatus === "sent" || pstatus === "stopped" ? statusOf({ state_key: "x", has_video: true, details_status: pstatus, decision: pstatus === "stopped" ? dec : { stopped: null }, ready_at: readyAt })
    : statusOf({ state_key: h.state?.key, has_video: !!hv || versions.some(v => v.url), details_status: details?.status, decision: dec, ready_at: readyAt });
  const posted = h.posted_at ?? null;
  const sentAt = pv?.sent_at ?? h.state?.sent_at ?? null;
  const clockEnd = status === "building" || status === "found" ? now : ms(readyAt);
  const mins = posted && Number.isFinite(clockEnd) ? num(Math.max(0, Math.round((clockEnd - ms(posted)) / 60000))) : null;
  const row: Omit<QueueRow, "rev"> = {
    id: h.id, kind: h.kind === "upwork" && !isStartup(h.oneshot?.kind) ? "upwork" : "founder", title: h.title, client: h.client ?? null, source: h.source ?? null, url: h.url ?? null,
    status, label: LABEL[status], posted_at: posted, found_at: h.found_at ?? null,
    ready_at: status === "ready" || status === "sent" ? (readyAt ?? null) : null, sent_at: sentAt,
    stopped: status !== "stopped" ? null : dec.stopped ? { reason: dec.stopped.reason, at: dec.stopped.at ?? null } : { reason: h.oneshot?.stop_reason ?? pv?.stop_reason ?? "", at: h.oneshot?.stopped_at ?? null },
    minutes_since_post: mins, rebuilding: pv ? !!pv.iterating : !!dec.iterate && status === "building",
    video: hv ? { url: hv.url, kind: hv.kind ?? null } : versions.at(-1)?.url ? { url: versions.at(-1)!.url!, kind: null } : null, versions, version: versions.at(-1)?.v ?? 0,
    ident: h.ident ? { ...h.ident, version: versions.at(-1)?.v ?? h.ident.version, minutes: status === "ready" || status === "sent" ? mins : h.ident.minutes, variant_id: h.ident.variant_id ?? pv?.variant ?? null } : null,
    facts: [...(pv?.judge ? [["VSL check", pv.judge.pass ? `Passed (${pv.judge.backend ?? "words"})` : `HELD, not sent: ${(pv.judge.reasons ?? pv.held ?? []).join("; ")}`]] : []), ...(h.facts ?? []).filter((f: any) => f?.[0] !== "post to video"), ...(status === "ready" || status === "sent") && mins != null ? [["post to video", mins >= 120 ? (mins / 60).toFixed(1) + " h" : mins + " min" + (mins > 30 ? " (over 30)" : "")]] : [],
      ...(pv?.variant ? [["variant", pv.variant]] : []), ...(pv?.checks ? [["checks", typeof pv.checks === "string" ? pv.checks : JSON.stringify(pv.checks)]] : [])],
    timeline: h.timeline ?? [], job_ref: pv?.key ?? h.job_id ?? h.founder?.script_slug ?? null, fit: h.founder?.fit ?? null, application: h.founder?.application ?? null, sequence: h.founder?.sequence ?? null };
  return { ...row, rev: revOf(row) };
}

/** A post's video is only worth a decision while the post is fresh: an unsent row older than 72 h (post and video) leaves the queue; it stays in the hunt list and search. Sent and Stopped rows stay. */
export const WINDOW_H = 72;
/** The review flow starts 12-01 00:00 ET: Ready means built since then. Earlier unsent videos are backlog in the hunt list. */
export const REVIEW_SINCE = process.env.EAGLE_REVIEW_SINCE || "2026-12-01T05:00:00Z";
export function inWindow(r: Pick<QueueRow, "status" | "posted_at" | "ready_at">, now: number): boolean {
  if (r.status === "sent" || r.status === "stopped") return true;
  if (r.status === "ready" && !(ms(r.ready_at) >= ms(REVIEW_SINCE))) return false;   // a video built before the review flow began is backlog, not a decision waiting
  const cut = now - WINDOW_H * 3600e3, a = ms(r.posted_at), b = ms(r.ready_at);
  return (Number.isFinite(a) && a >= cut) || (Number.isFinite(b) && b >= cut);
}

/** Founder intake drops (the owner 12-01: a non-software post such as a Himalayas "AI Trainer" gig is dropped, and the drop stays visible with its reason): rows whose details.reject_reason says
 *  "Dropped at intake: <why>". The hunt list leaves them out, so they are read here, last 7 days, and sort with Stopped at the bottom. */
async function droppedRows(ws: string, now: number): Promise<QueueRow[]> {
  const rs = await withWorkspace(ws, async tx => (await tx.query(`select i.id, i.lead_source, i.details->>'reject_reason' as why, i.signal_at, i.found_at, coalesce(j.title, u.title, i.target) as title, coalesce(j.source_url, u.job_url) as url, j.board, c.name as client
    from leads i left join job_posts j on j.item_id = i.id left join upwork_jobs u on u.item_id = i.id left join companies c on c.id = i.company_id
    where i.deleted_at is null and i.details->>'reject_reason' ilike 'Dropped at intake%' and i.signal_at >= $1 order by i.signal_at desc, i.id limit 200`, [new Date(now - 7 * 864e5).toISOString()])).rows);
  return rs.map((r: any) => {
    const posted = r.signal_at ? new Date(r.signal_at).toISOString() : null, found = r.found_at ? new Date(r.found_at).toISOString() : null;
    const row: Omit<QueueRow, "rev"> = { id: r.id, kind: r.lead_source === "upwork" ? "upwork" : "founder", title: r.title || "(no title)", client: r.client ?? null, source: r.board ?? null, url: r.url ?? null,
      status: "dropped", label: LABEL.dropped, posted_at: posted, found_at: found, ready_at: null, sent_at: null, stopped: { reason: String(r.why).replace(/^Dropped at intake:?\s*/i, "") || String(r.why), at: found ?? posted },
      minutes_since_post: null, rebuilding: false, video: null, versions: [], version: 0, ident: null, facts: [], timeline: [], job_ref: null, fit: null };
    return { ...row, rev: revOf(row) };
  });
}

/** The pipeline's review view of every job built since 12-01 (take API GET /vsl/review): status, ready_at, versions with the owner's notes, stop reason. Unreachable = empty (the queue then derives its own status). */
export const takeBase = () => "http://127.0.0.1:" + (process.env.TAKE_API_PORT || "8817");
export async function pipelineReview(): Promise<{ keys: string[]; byKey: Map<string, PipelineView> }> {
  const r = await fetch(takeBase() + "/vsl/review", { signal: AbortSignal.timeout(8000) }).catch(() => null);
  const j: Record<string, any> = r && r.ok ? await r.json().catch(() => ({})) : {};
  return { keys: Object.keys(j), byKey: new Map(Object.entries(j).map(([k, v]) => [k, { ...v, key: k }])) };
}

// fleet#10586: one slot per workspace (one global slot served one tenant's queue to another), one build at a time per workspace (a cold read used to start a
// build per caller), and a generation so a build that started before a button press never writes its older rows back over the drop.
const cache = new Map<string, { done: number; rows: QueueRow[] }>();
const inflight = new Map<string, Promise<QueueRow[]>>();
let gen = 0;
export const dropQueue = () => { cache.clear(); inflight.clear(); gen++; };   // a button was pressed: the next read is a fresh build

function rebuild(ws: string, now: number): Promise<QueueRow[]> {
  const running = inflight.get(ws);
  if (running) return running;
  const g = gen;
  const p = build(ws, now, () => g !== gen).then(rows => { if (g === gen) cache.set(ws, { done: Date.now(), rows }); return rows; })
    .finally(() => { if (inflight.get(ws) === p) inflight.delete(ws); });
  inflight.set(ws, p);
  return p;
}

/** Every Upwork and founder hunt of the last 7 days, plus any that has a video or a decision, in queue order. The build takes seconds, so a list under 3 s old is served as is, one under 30 s old is served
 *  while a rebuild runs behind it (the page never waits on every event), and anything older waits for a fresh build. */
export async function reviewQueue(ws: string, now = Date.now()): Promise<QueueRow[]> {
  const c = cache.get(ws), age = c ? now - c.done : Infinity;
  if (c && age < 3000) return c.rows;
  if (c && age < 30000) {
    rebuild(ws, Date.now()).catch(() => {});   // at most one runs (inflight)
    return c.rows;
  }
  return rebuild(ws, now);
}
async function build(ws: string, now: number, dropped_ = () => false): Promise<QueueRow[]> {
  const p = (async () => {
    const all = (await selectHunts(ws, { posted: "all" })).filter(r => r.type === "upwork" || isStartup(r.type));
    const keep = all.filter(r => r.video || r.ts >= now - 7 * 864e5);
    const rows: any[] = [];
    for (let i = 0; i < keep.length; i += 100) { if (dropped_()) throw new Error("queue dropped"); rows.push(...await v2Rows(ws, keep.slice(i, i + 100))); }   // a button press mid-build: stop, the next read builds fresh   // fleet#10586: 100 a build (each build has a fixed cost; 400 rows: 16 builds 2.2 s -> 4)
    const details = new Map<string, any>((await withWorkspace(ws, async tx => (await tx.query("select id, details from leads where id = any($1::uuid[])", [rows.map(r => r.id)])).rows)).map((r: any) => [r.id, r.details]));
    const pr = await pipelineReview();
    const dropped = await droppedRows(ws, now);
    return sortQueue([...rows.map(h => toQueueRow(h, details.get(h.id), now, pr.byKey.get(pipelineKey(h, pr.keys) ?? ""))).filter(r => inWindow(r, now)), ...dropped]);
  })();
  return p;
}

const merge = (tx: Tx, id: string, patch: object) => tx.query("update leads set details = coalesce(details, '{}'::jsonb) || $2::jsonb, updated_at = now() where id = $1 returning id", [id, JSON.stringify(patch)]);
const actor = { source: "MANUAL", name: OWNER } as const;

async function record(ws: string, id: string, mut: (cur: Decision, now: string) => Decision, type: string, data: object) {
  const at = new Date().toISOString();
  await withWorkspace(ws, async tx => {
    const cur = (await tx.query("select details->'review' as r from leads where id = $1 for update", [id])).rows[0];
    if (!cur) throw Object.assign(new Error("no such hunt"), { status: 404 });
    await merge(tx, id, { review: mut(cur.r ?? {}, at) });
    await emit(tx, { workspaceId: ws, type, actor, itemId: id, data });
  });
  dropQueue();
}

/** Stop: the row goes to the bottom, greyed, with the owner's reason; never rebuilt or sent. */
export const stopRow = (ws: string, id: string, reason: string) => record(ws, id, (c, at) => ({ ...c, stopped: { reason, at } }), "review.stopped", { reason });
/** Iterate: the owner's note is saved on the version he watched; the row goes Building until v(n+1) lands. */
export const iterateRow = (ws: string, id: string, v: number, text: string) => record(ws, id,
  (c, at) => ({ ...c, notes: [...(c.notes ?? []).filter(n => n.v !== v), { v, text, at }], iterate: { from_v: v, at } }), "review.iterate", { v, text });
/** A note without a rebuild (Travis writes the owner's chat feedback onto the row). */
export const noteRow = (ws: string, id: string, v: number, text: string) => record(ws, id, (c, at) => ({ ...c, notes: [...(c.notes ?? []).filter(n => n.v !== v), { v, text, at }] }), "review.note", { v, text });
/** A button press that changes no decision (Send): one event so every open page re-reads the queue. */
export const pressRow = (ws: string, id: string, type: string, data: object) => record(ws, id, c => c, type, data);

/** The founder lane records which resume file it sent and when (ADR 0029 item 1). One row fact in details, one event so open pages repaint. */
export async function resumeRow(ws: string, id: string, file: string, sentAt: string, by: string) {
  await withWorkspace(ws, async tx => {
    const cur = (await merge(tx, id, { resume_file: file, resume_sent_at: sentAt, resume_by: by })).rows[0];
    if (!cur) throw Object.assign(new Error("no such hunt"), { status: 404 });
    await emit(tx, { workspaceId: ws, type: "resume.sent", actor, itemId: id, data: { file, sent_at: sentAt, by } });
  });
  dropQueue();
}
