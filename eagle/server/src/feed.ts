// GET /api/feed: the exact JSON shape the spike UI's EE.build(d) reads from /people/owner.json
// (eagle-eye-spike/public/opt/shared.js: d.hunts[{id, backend, frontend, checked, feed, queue, funnel}], d.enrich{jobs, upwork},
//  d.accounts[{id:'clients'|'network', rows, feed}], d.copy_at, d.built), rebuilt from Postgres, newest signal first.
// Plus `items`: the API-native feed rows (feed_rows view, incl. found_at + speed_to_lead_minutes) for the next UI.
import { isJunkLead } from "./lead_rows.ts";
import { withWorkspace, camelRow, type Tx } from "./db.ts";
import { packageFor, oneShotPage } from "./packages.ts";
import { isTenant, tenantFeed } from "./tenant-feed.ts";
import { slugOf, wsRunsBuildPipeline } from "./tenant.ts";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename, join } from "node:path";
import { createHash } from "node:crypto";
import { jobId4, jobRef } from "./hunt_bucket.ts";
import { demoUrlFor, rewriteDemoHost } from "./demo_url.ts";

// The sent VSL for the hunt page (knowledge#18540). An "automatic intro" is the renderer's own file (<tag>-intro[-vN].mp4, written by
// the vsl builder to /var/lib/eagle-eye/media/send with a -qa.json beside it): its mtime is when it finished rendering, qa.timings_s.mux the render
// seconds. The playable copy is Ra's public/hunts/up-*-<tag>/take.mp4 (generated media, never in git).
export const SEND_DIR = process.env.EAGLE_SEND_DIR || "/var/lib/eagle-eye/media/send";
const HUNTS_PUB = process.env.EAGLE_HUNTS_PUBLIC || "/var/lib/eagle-eye/media/hunts";
const AUTO_INTRO = /^(\d{4})-intro(-v\d+)?\.mp4$/;
/** A rendered or recorded hunt take (public/hunts/<up-|fd- slug>/take.mp4), played through GET /api/vsl/file/<slug> (byte ranges; the public hostname
 *  sends /api/ to this server, so a /hunts/ link did not play there: study RC4, T-100187). */
export const VIDEO_SLUG = /^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/;
// fleet#10586: the light rows ask this for every hunt (~1.7k); a readdir of the ~650 take folders per row blocked the event loop ~1.4 s on each
// rebuild. The folder is indexed once per 15 s TTL. fleet#10617: a 4-digit job tag is not unique (two Upwork job ids can end in the same 4 digits),
// and the old index answered the FIRST folder in sort order, so a row could play another job's video. Now a row's own slug (its oneshot_jobs slug,
// else details.slug) is looked up exactly, and the tag is used only when exactly ONE take folder ends in "-<tag>"; two or more = no video, never a guess.
const takeIdx = new Map<string, { at: number; names: Set<string>; bySuffix: Map<string, string | null> }>();
function takeIndex(dir: string) {
  const hit = takeIdx.get(dir);
  if (hit && Date.now() - hit.at < 15000) return hit;   // the same 15 s as the take_api video map (claims.ts videos)
  const names = new Set<string>(), bySuffix = new Map<string, string | null>();
  try {
    for (const n of readdirSync(dir).filter(n => (n.startsWith("up-") || n.startsWith("fd-")) && existsSync(join(dir, n, "take.mp4")))) {
      names.add(n);
      for (let i = n.indexOf("-"); i >= 0; i = n.indexOf("-", i + 1)) { const s = n.slice(i + 1); if (s) bySuffix.set(s, bySuffix.has(s) ? null : n); }   // null = ambiguous
    }
  } catch { /* no folder: no takes */ }
  const idx = { at: Date.now(), names, bySuffix };
  takeIdx.set(dir, idx);
  return idx;
}
/** The playable take of one hunt row: an exact take folder for one of its own slugs first, else the ONE folder ending in "-<tag>"; null when none or ambiguous. */
export function takeUrl(tag: string | null, slugs: (string | null | undefined)[] = [], dir = HUNTS_PUB): string | null {
  const idx = takeIndex(dir);
  const d = slugs.find(s => !!s && idx.names.has(s)) ?? (tag ? idx.bySuffix.get(tag) : null);
  return d && VIDEO_SLUG.test(d) ? `/api/vsl/file/${d}` : null;
}
/** The hunt take file of one slug, or null: only public/hunts/<slug>/take.mp4 is ever served. */
export function huntTakeFile(slug: string, dir = HUNTS_PUB): string | null {
  if (!VIDEO_SLUG.test(slug) || slug.includes("..")) return null;
  const f = join(dir, slug, "take.mp4");
  try { return statSync(f).isFile() && statSync(f).size > 1000 ? f : null; } catch { return null; }
}
/** The VSL file the sender produced (SEND_DIR/<name>.mp4), served by GET /api/vsl/:file: the one data path, no second copy needed (knowledge#18576). */
const SEND_FILE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,80}\.mp4$/;
export function sendFileUrl(file: string | null, dir = SEND_DIR): string | null {
  const name = file ? basename(file) : "";
  return SEND_FILE.test(name) && existsSync(join(dir, name)) ? `/api/vsl/${name}` : null;
}
/** The cover letter that went out: the proposal_sent fact's letter_file (an Upwork drafts/final/<tag>.txt). Only files under the upwork drafts folder are ever read. */
const LETTER_DIR = process.env.EAGLE_LETTER_DIR || deploy("letterDir", "./data/letters/");
export function letterFor(proof: any, at: string | null, dir = LETTER_DIR) {
  const f = proof?.letter_file;
  if (typeof f !== "string" || !f.startsWith(dir) || f.includes("..")) return null;
  try { const text = readFileSync(f, "utf8").trim(); return text ? { text, file: basename(f), sent_at: at, proposal_id: proof.proposal_id ?? null } : null; } catch { return null; }
}
/** The alignment table (knowledge#19018): vsl_align.py writes <name>-align.json (or <name>-intro-align.json) beside the sent mp4; shown on the hunt card's Alignment tab. */
export function alignFor(file: string | null, dir = SEND_DIR) {
  if (!file) return null;
  const base = join(dir, basename(file).replace(/\.mp4$/, ""));
  for (const f of [base + "-align.json", base + "-intro-align.json"]) {
    try { const a = JSON.parse(readFileSync(f, "utf8")); return { pass: !!a.pass, wrong_screen: a.wrong_screen ?? 0, method: a.method ?? null, rows: a.rows ?? [] }; } catch { /* next */ }
  }
  return null;
}
function introInfo(file: string | null) {
  const m = file && AUTO_INTRO.exec(file);
  if (!m) return null;
  try {
    const mp4 = join(SEND_DIR, file!), qa = JSON.parse(readFileSync(mp4.replace(/\.mp4$/, "-qa.json"), "utf8"));
    return { rendered_at: iso(statSync(mp4).mtime), render_s: qa.timings_s?.mux ?? null, length_s: qa.duration_s ?? null, intro_s: qa.intro_s ?? null,
      voice: qa.voice ?? null, sha: String(qa.sha256 ?? "").slice(0, 8) || null, size_mb: +(statSync(mp4).size / 1e6).toFixed(1) };
  } catch { return null; }
}
import { stuckFor } from "./stuck.ts";
import { huntState } from "./hunt_state.ts";
import { ledgerSentAt, upworkSendBySlug, mailBySlug } from "./timeline_data.ts";
import { claims, claimFor, videos, type ClaimView } from "./claims.ts";
import { warmOf, byWarmAt, type Warm } from "./warm.ts";
import { deploy } from "./deploy.ts";
import { OWNER } from "./owner.ts";
import { tenantConfig } from "./tenant.ts";
import { isStartup } from "./lane_names.ts";   // fleet-brdqs: the startup lane under either name
import { pausedTypes } from "./sources.ts";

// pipeline columns -> the spike's pill words
const VSL: Record<string, string | null> = { none: null, scripted: "record", recorded: "recorded", rendered: "recorded", sent: "sent", watched: "sent" };
const STATUS: Record<string, string> = { new: "Found", qualified: "Found", one_shot: "Staged", sent: "Sent", replied: "Replied" };
/** The Upwork job's tag (the owner 11-23, via Eagle: "put it on ALL upwork jobs"): the last 6 digits of the Upwork job id (~02...9263),
 *  the way agents name a job ("job 9263"). Read from the item's external_id, else its job_url; null for a non-Upwork row and for an
 *  Upwork row whose source never carried a job id (a mail alert with no link). Set here for every Upwork row in every state; the UI
 *  only renders it, never derives it. Uses 6 digits instead of 4 to prevent tag collisions when two jobs share the same suffix. */
export function jobTag(r: { lead_source?: string | null; external_id?: string | null; job_url?: string | null }): string | null {
  // a founder one-shot (fleet#2060): the package fd-<title>-<six digits of sha1(post url)> (oneshot/founder/job_oneshot.py founder_slug); the digits are the tag of its public pages
  if (isStartup(r.lead_source) && r.external_id) return String(Number(BigInt("0x" + createHash("sha1").update(r.external_id).digest("hex")) % 1000000n)).padStart(6, "0");
  if (r.lead_source !== "upwork") return null;
  const id = [r.external_id, r.job_url].map(s => String(s ?? "").match(/~0\d{8,}/)?.[0]).find(Boolean);
  return id ? id.slice(-6) : null;
}
/** A hunt item back in the live-feed poller's (pollers/live_feed.py) post-row shape: the source's own fields (details) under the canonical columns. */
function postOut(r: any, title: string, link: string | null, co?: string) {
  // details.vsl / details.status are the hunter's copy from when it found the row ("record", "Ready to record"). Once the
  // card's own columns are past that (a fact moved vsl_stage to recorded/rendered/sent/watched, or stage to sent/replied),
  // the columns win: the pill shows what happened, never the stale copy.
  const vslPast = !["none", "scripted"].includes(r.vsl_stage), stagePast = ["sent", "replied"].includes(r.stage);
  return { ...(r.details || {}), post: r.details?.post === true, item_id: r.id, co: co ?? r.target, what: title ?? r.signal, link,
    ts: iso(r.signal_at), signal_at: iso(r.signal_at), found_at: iso(r.found_at), kind: r.details?.kind ?? "post",
    ...(vslPast ? { vsl: VSL[r.vsl_stage] } : {}),
    status: (stagePast ? pipelineStatus(r) ?? STATUS[r.stage] : null) ?? r.details?.status ?? STATUS[r.stage] ?? "Found",   // a video never sets a status (docs/features/hunt-types.md section 6.2)
    vsl_stage: r.vsl_stage, agent: r.backend_agent, front: r.frontend_agent ?? "eagle", live: true, job_tag: jobTag(r) };
}
// Status is derived from what happened (touches + replies + VSL stage), never stored (cards 11-21: funding touch 1 offers the
// walkthrough with no link; a "yes" moves the row to Ready to record; the take goes out in-thread).
const PIPE = `(select t.status from touches t where t.item_id = i.id and t.step = 'offer' order by t.id desc limit 1) as offer_status,
  exists (select 1 from replies p where p.item_id = i.id and p.outcome in ('positive','booked','hired')) as pos_reply,
  exists (select 1 from replies p where p.item_id = i.id and p.outcome in ('negative','unsubscribe')) as neg_reply,
  (select count(*)::int from touches t where t.item_id = i.id and t.status = 'queued') as queued_touches,
  (select min(t.due_at) from touches t where t.item_id = i.id and t.status = 'queued') as next_due_at`;
export function pipelineStatus(r: { reply_status?: string; offer_status?: string | null; pos_reply?: boolean; neg_reply?: boolean }): string | null {
  if (r.reply_status === "won") return "Won";
  if (r.reply_status === "booked") return "Booked";
  if (r.neg_reply) return "Not interested";
  if (r.pos_reply) return "Ready to record";
  if (r.offer_status === "sent") return r.reply_status === "replied" ? "Replied" : "Offered";
  if (r.offer_status === "queued") return "Offer queued";
  return null;
}
const iso = (d: Date | string | null | undefined) => d ? new Date(d).toISOString().replace(/\.\d{3}Z$/, "Z") : null;
const money = (n: number | null) => n == null ? null : n === 0 ? "$0" : n >= 1e9 ? `$${+(n / 1e9).toFixed(1)}B` : n >= 1e6 ? `$${+(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `$${Math.round(n / 1e3)}K` : `$${n}`;

/** The row's one-shot for the UI (the owner 11-22 ~5:00 AM MT: "One-shot system: Upwork Intro VSL", then "Niche: ...", then the demo;
 *  the hunt type stays its own field). system = the catalog name; label = "<system> · <niche>"; none = "No one-shot yet". The system is the item's column (one system
 *  per take type, not per job); the niche, build state and page come from the job's own package folder (packages.ts). */
type Oss = { key: string; label: string; lead_source: string; take: string; template: string | null; status: string; description: string | null; is_default: boolean };
async function systems(tx: Tx) {
  const m = new Map<string, Oss>(), def = new Map<string, string>();
  for (const s of (await tx.query("select key, label, lead_source, take, template, status, description, is_default from one_shot_systems where deleted_at is null")).rows) {
    m.set(s.key, s); if (s.is_default) def.set(s.lead_source, s.key);
  }
  const hunts = new Map<string, string>((await tx.query("select key, label from lead_sources where deleted_at is null")).rows.map(h => [h.key, h.label]));
  return (r: { one_shot_system?: string | null; details?: any; external_id?: string }, leadSource: string) => {
    const hunt = hunts.get(leadSource) ?? leadSource;
    const pkg = packageFor(r);
    // a package on disk is a one-shot even before a stage moved: it gets the lane's one system
    const key = r.one_shot_system ?? (pkg ? def.get(leadSource) ?? null : null);
    const s = key ? m.get(key) : null;
    if (!s) return { key: null, hunt, system: null, niche: null, label: "No Build yet", take: null, state: null, url: null };
    const niche = r.details?.one_shot_niche ?? pkg?.niche ?? null;
    return { key: s.key, hunt, system: s.label, niche, label: [s.label, niche].filter(Boolean).join(" · "), take: s.take,
      template: s.template, status: s.status, about: s.description, state: pkg?.state ?? "Not built", url: pkg?.url ?? null,
      package: pkg?.slug ?? null, parts: pkg?.parts ?? null, page: oneShotPage(s.key) };
  };
}

/** The newest take's build, stage by stage (knowledge#19939: take_end, upload, transcribe, timeline, render, check, send), each with its
 *  own time and seconds, and the minutes from take_end to the last stage. Only stamped stages; null when no take was built. */
export function vslRun(rows: { stage: string; at: string; seconds: number | null; ok: boolean; take: string; reason?: string | null }[] | null) {
  if (!rows?.length) return null;
  const end = [...rows].reverse().find(r => r.stage === "take_end");
  const take = (end ?? rows[rows.length - 1]).take;
  const byStage = new Map(rows.filter(r => r.take === take).map(r => [r.stage, r]));   // a retried stage keeps its latest stamp
  const stages = [...byStage.values()].map(r => ({ stage: r.stage, at: iso(r.at), seconds: r.seconds, ok: r.ok !== false, reason: r.reason ?? null }))
    .sort((a, b) => String(a.at).localeCompare(String(b.at)));
  const start = byStage.get("take_end")?.at, done = byStage.get("send")?.at;
  return { take, stages, ready_min: start && done ? +((Date.parse(done) - Date.parse(start)) / 60000).toFixed(1) : null };
}

/** Every hunt's TIMELINE (the owner 11-22 ~5:08/5:10 AM MT: "It should show when the job was POSTED"; then One-shot built ->
 *  Recorded -> Text proposal sent -> VSL proposal sent). Only recorded facts, never an invented time:
 *    posted   = signal_at: the post's own time (upwork/job_post: equals the extension's posted_at; funding: the launch post /
 *               news story / Form D filing time). Investor rows have no posting: their primary time is found_at.
 *    built    = details.ready_at (the one-shot builder stamps it when the package is ready)
 *    recorded = the vsl_recorded fact's own time (events fact.applied data.at)
 *    text     = a proposal_sent / email_sent fact without video (a re-sighting of a video proposal's id is not a text one), or a
 *               sent 'offer' touch (funding offer-first)
 *    vsl      = video_attached, or proposal_sent on a video arm (E/F), else the first sent touch once the VSL stage is sent
 *  Step state: done (with its time) | done_no_time (the stage moved but no fact carries a time) | skipped | pending. */
// 12-03 Ra overload: `f` was MATERIALIZED (referenced 15x), so each hunt scanned all fact events: 26.5 s per call with no ids (3,884 hunts x 3,479 facts), 4.0 s with NOT MATERIALIZED (uses events_item).
async function timelines(tx: Tx, ids?: string[]) {
  // fleet#10586: for a page of ids the fact rows are few, so f is built once (materialized): 100 ids 2.1 s -> 16 ms, same rows. The whole feed (no ids)
  // keeps it inlined, where each subquery uses events_item (materialized there scans every fact per subquery: 4.3 s -> 34 s).
  // a tie on `at` (two video_attached facts in one second) goes to the first written fact (event ids are time-ordered), whatever plan Postgres picks
  const rows = (await tx.query(`with f as ${ids ? "materialized" : "not materialized"} (
      select e.id as eid, e.item_id, e.data->>'kind' as kind, (e.data->>'at')::timestamptz as at,
             (e.data->'proof'->>'arm' in ('E','F') or e.data->'proof' ? 'video') as video,
             e.data->'proof' as proof,
             coalesce(e.data->'proof'->>'proposal_id', substring(e.data->>'key' from '([0-9]{15,})')) as pid
      from events e where e.type = 'fact.applied' and e.item_id is not null${ids ? " and e.item_id = any($1::uuid[])" : ""})
    select i.id, i.lead_source, i.external_id, i.signal_at, i.found_at, i.details->>'ready_at' as ready_at, i.details->>'slug' as details_slug,
      (select oj.slug from oneshot_jobs oj where oj.lead_id = i.id limit 1) as oj_slug, i.details->'declined' as declined, i.stage, i.vsl_stage,
      (select min(at) from f where f.item_id = i.id and kind = 'vsl_recorded') as recorded_at,
      (select min(at) from f where f.item_id = i.id and kind = 'one_shot_built') as built_fact_at,
      (select min(at) from f where f.item_id = i.id and kind = 'vsl_stage' and proof->>'stage' = 'ready') as ready_stage_at,
      (select min(at) from f where f.item_id = i.id and (kind = 'render_done' or (kind = 'vsl_stage' and proof->>'stage' = 'rendered'))) as render_done_at,
      (select min(at) from f where f.item_id = i.id and kind = 'one_shot_scored') as scored_at,
      (select proof from f where f.item_id = i.id and kind = 'one_shot_scored' order by at, eid limit 1) as scored_proof,
      (select min(at) from f where f.item_id = i.id and kind = 'one_shot_scripted') as scripted_at,
      (select min(at) from f where f.item_id = i.id and kind = 'eagle_live_queued') as queued_at,
      (select proof from f where f.item_id = i.id and kind = 'video_attached' order by at, eid limit 1) as video_proof,
      (select json_agg(json_build_object('stage', proof->>'stage', 'at', at, 'seconds', proof->'seconds', 'ok', proof->'ok', 'take', proof->>'take_id', 'reason', proof->>'reason') order by at, eid)
         from f where f.item_id = i.id and kind = 'vsl_stage') as vsl_stages,
      (select proof from f where f.item_id = i.id and kind = 'proposal_sent' and not video order by at, eid limit 1) as text_proof,
      (select proof from f where f.item_id = i.id and kind = 'proposal_sent' and proof ? 'letter_file' order by at, eid limit 1) as letter_proof,
      (select min(at) from f where f.item_id = i.id and kind = 'proposal_sent' and proof ? 'letter_file') as letter_at,
      (select min(at) from f where f.item_id = i.id and (kind = 'video_attached' or (kind = 'proposal_sent' and video))) as vsl_at,
      (select min(at) from f where f.item_id = i.id and (kind = 'text_proposal_sent' or (kind in ('proposal_sent','email_sent') and not video
         and (pid is null or pid not in (select v.pid from f v where v.item_id = i.id and v.video and v.pid is not null))))) as text_fact_at,
      (select min(t.sent_at) from touches t where t.item_id = i.id and t.status = 'sent' and t.step = 'offer') as offer_at,
      (select min(t.sent_at) from touches t where t.item_id = i.id and t.status = 'sent') as first_sent_at
    from leads i where i.deleted_at is null${ids ? " and i.id = any($1::uuid[])" : ""}`, ids ? [ids] : [])).rows;
  const out: Record<string, any> = {};
  const past = (v: string, k: string[]) => k.indexOf(v) >= 0;
  for (const r of rows) {
    const posted = r.lead_source === "investor" ? null : iso(r.signal_at);
    const vslSent = past(r.vsl_stage, ["sent", "watched"]);
    const vslAt = iso(r.vsl_at) ?? (vslSent ? iso(r.first_sent_at) : null);
    const textAt = iso(r.text_fact_at) ?? iso(r.offer_at) ?? (!vslSent && past(r.stage, ["sent", "replied"]) ? iso(r.first_sent_at) : null);
    const step = (at: string | null, reached: boolean, skipped = false) =>
      ({ at, state: at ? "done" : reached ? "done_no_time" : skipped ? "skipped" : "pending" });
    // Eagle 11-23 (retired fleet mail 18021): the steps read from the facts. Recorded = min(at) of vsl_recorded; a VSL proposal that went
    // out (vsl_stage sent/watched, or a video_attached / video proposal_sent fact) was recorded first, so it is never "pending"
    const recorded = past(r.vsl_stage, ["recorded", "rendered", "sent", "watched"]) || !!vslAt;
    // the sent VSL: its file, playable URL and analysis (the per-job VSL view, formerly the vsls site). Auto intro = the renderer's own file.
    const tag = jobTag(r), file: string | null = r.video_proof?.file ?? null, intro = introInfo(file), pp = r.text_proof ?? r.video_proof ?? {};
    const note: string = String(r.video_proof?.note ?? "");
    const own = [r.oj_slug, r.details_slug], rendered = !vslSent && !file ? takeUrl(tag, own) : null;   // 11-30: a rendered one-shot video (oneshot_jobs.py copies intro.mp4 to hunts/<slug>/take.mp4) plays on its row before any send
    const vsl = vslSent || file || rendered ? { file, url: sendFileUrl(file) ?? takeUrl(tag, own), auto_intro: !!intro, sent_at: vslAt, tag, proposal_id: pp.proposal_id ?? note.match(/proposal (\d{15,})/)?.[1] ?? null,
      bid_usd: pp.bid_usd ?? null, connects: pp.connects ?? note.match(/(\d+) Connects/)?.[1] ?? null, arm: pp.arm ?? null, note: note || null, align: alignFor(file), ...(intro ?? {}) } : null;
    // an auto intro IS the recording: Recorded carries its render time, Built (no one-shot package for it) starts when the render started
    const recAt = iso(r.recorded_at) ?? intro?.rendered_at ?? iso(r.render_done_at) ?? null;   // 11-30: a rendered one-shot has no vsl_recorded fact; its render_done fact is the recording time (was "time not recorded")
    const builtAt = iso(r.ready_at) ?? iso(r.built_fact_at) ?? iso(r.ready_stage_at) ?? (intro?.rendered_at && intro.render_s ? iso(new Date(Date.parse(intro.rendered_at) - intro.render_s * 1000)) : null);
    const up = r.lead_source === "upwork";
    const tl: any = {
      primary: posted ? { kind: "Posted", at: posted } : { kind: "Lead", at: iso(r.found_at) },
      found_at: iso(r.found_at),
      declined: r.declined?.reason ? { at: r.declined.at ?? null, by: r.declined.by ?? (tenantConfig(OWNER).name?.split(" ")[0] ?? "Owner"), reason: String(r.declined.reason) } : null,   // the owner 12-01: a declined hunt stays up; Activity says why
      steps: [
        { key: "posted", label: "Posted", ...(posted ? step(posted, true) : { at: null, state: "skipped" }) },
        // fleet#2066: the score, the script and the Eagle Live queue show on the track (facts one_shot_scored / one_shot_scripted / eagle_live_queued), Upwork and founder rows alike
        { key: "scored", label: "Scored", ...step(iso(r.scored_at), recorded || !!builtAt), ...(r.scored_proof ? { note: [r.scored_proof.decision, r.scored_proof.tier, r.scored_proof.reason].filter(Boolean).join(" · ") || null } : {}) },
        { key: "built", label: "Build ready", ...step(builtAt, recorded || r.stage === "one_shot") },
        { key: "scripted", label: "Script written", ...step(iso(r.scripted_at), recorded) },
        { key: "queued", label: "Queued in Eagle Live", ...step(iso(r.queued_at), recorded) },
        { key: "recorded", label: "Recorded", ...step(recAt, recorded), ...(intro ? { auto_intro: true, render_s: intro.render_s } : {}) },
        // Upwork rows have no text-proposal step (the owner 2026-11-27: "remove the step text proposal pending"): the one-shot sends the VSL proposal only
        { key: "text", label: "Text offer sent", ...step(textAt, false, vslSent), proposal_id: r.text_proof?.proposal_id ?? null },   // 12-01: Upwork rows show the text time too (the Posted note on the four-step timeline)
        { key: "vsl", label: up ? "VSL proposal sent" : "VSL sent", ...step(vslAt, vslSent), proposal_id: vsl?.proposal_id ?? null },
      ],
      vsl,
      letter: letterFor(r.letter_proof, iso(r.letter_at)),
    };
    const run = vslRun(r.vsl_stages);
    if (run) tl.run = run;
    tl.stuck = r.stage === "passed" || r.stage === "converted" ? null : stuckFor(tl.steps);
    out[r.id] = tl;
  }
  return out;
}

// A row the fit filter rejected (details.reject_reason, knowledge#19942) is in no hunt lane and no count: it is listed in
// `rejected` with its one line, so it never pushes a real hunt out of the 500-row `items` window.
const KEPT = "not (coalesce(details, '{}'::jsonb) ? 'reject_reason')";
async function rejectedRows(tx: Tx) {
  const rows = (await tx.query(`select id, lead_source, target, signal, signal_at, found_at, details from leads
      where deleted_at is null and details ? 'reject_reason' and found_at > now() - interval '48 hours' order by found_at desc limit 400`)).rows;
  return rows.map(r => ({ id: r.id, leadSource: r.lead_source, target: r.target, signal: r.signal, signalAt: iso(r.signal_at), foundAt: iso(r.found_at),
    reason: r.details.reject_reason as string, link: (r.details.link ?? null) as string | null,
    details: { poller: r.details.poller ?? null, posted_basis: r.details.posted_basis ?? null, backfill: r.details.backfill ?? false,
      board: r.details.board ?? null, reject_reason: r.details.reject_reason, build_started: r.details.build_started ?? null } }));
}

// fleet#10586: the lane counts (a count over leads per lane, 5 lanes) ran on every paged build, i.e. every /api/v2/leads page and every chunk of the
// review-queue rebuild; the list never shows them fresher than this. One read per workspace and lane per 30 s.
const laneCache = new Map<string, { at: number; p: Promise<{ name: string; checked: string | null; funnel: { k: string; v: number; note: null }[] }> }>();
function laneMeta(tx: Tx, ws: string, key: string, ...also: string[]) {
  const k = [ws, key, ...also].join("|"), hit = laneCache.get(k);
  if (hit && Date.now() - hit.at < 30000) return hit.p;
  const p = laneMetaNow(tx, key, ...also);
  laneCache.set(k, { at: Date.now(), p });
  p.catch(() => laneCache.delete(k));
  return p;
}
async function laneMetaNow(tx: Tx, key: string, ...also: string[]) {
  const t = (await tx.query("select label from lead_sources where key = $1 and deleted_at is null", [key])).rows[0];
  const s = (await tx.query(`select count(*)::int as found, max(found_at) as checked,
      count(*) filter (where exists (select 1 from touches x where x.item_id = i.id and x.status = 'sent'))::int as sent,
      count(*) filter (where reply_status in ('replied','booked','won'))::int as replied
    from leads i where lead_source = any($1::text[]) and deleted_at is null and ${KEPT}`, [[key, ...also]])).rows[0];
  return { name: t?.label ?? key, checked: iso(s.checked), funnel: [{ k: "found", v: s.found, note: null }, { k: "sent", v: s.sent, note: null }, { k: "replied", v: s.replied, note: null }] };
}

/** ids = one page of the hunts list (buildFeedPage): every lane query reads only those items, and the per-workspace parts the Hunts page
 *  never reads from here (accounts: /api/accounts; rejected) are skipped. No ids = the whole feed (pollers, tenants, old callers). */
// 12-03 Ra overload: the unpaged feed (no ids) rebuilt every lane and the timelines of ALL 4,049 hunts (0.4-2.7 s of Postgres each, several a second from 22 clients) and held
// the eagle node server at 100% CPU. One build per 4 s per workspace, shared by every caller (the same 4 s the light-row cache already allows); a claim drops it (dropLight).
const fullCache = new Map<string, { at: number; p: Promise<any>; s?: string }>();
const fullRefreshing = new Set<string>();
function store(ws: string, d: any) {
  fullCache.set(ws, { at: Date.now(), p: Promise.resolve(d), s: JSON.stringify(d) });
}
export function feedBody(ws: string): string | undefined {
  return fullCache.get(ws)?.s;
}
export async function buildFeed(ws: string, ids?: string[], withRejected = false) {
  if (ids || withRejected) return buildFeedNow(ws, ids, withRejected);
  const hit = fullCache.get(ws);
  if (hit && Date.now() - hit.at < 4000) return hit.p;
  // fleet#10559 stale while revalidate: a build takes 7-20 s under load while Ra's load average is 3x its cores, and every caller used to wait for it.
  // A caller past the 4 s gets the last build at once (at any age) and one refresh runs behind it; only a true cold start (no cache entry) waits.
  if (hit) {
    if (!fullRefreshing.has(ws)) {
      fullRefreshing.add(ws);
      void buildFeedNow(ws).then(d => store(ws, d)).catch(() => {}).finally(() => fullRefreshing.delete(ws));
    }
    return hit.p;
  }
  const p = buildFeedNow(ws).catch(e => { fullCache.delete(ws); throw e; });
  void p.then(d => store(ws, d)).catch(() => {});
  fullCache.set(ws, { at: Date.now(), p });
  return p;
}
async function buildFeedNow(ws: string, ids?: string[], withRejected = false) {
  const A = ids ? " and i.id = any($1::uuid[])" : "", AP = ids ? [ids] : [];
  return withWorkspace(ws, async tx => {
    const tenant = isTenant(await slugOf(ws)) ? await tenantFeed(tx, await slugOf(ws)) : null;
    const person = (await tx.query("select slug, name from workspaces where id = $1", [ws])).rows[0];
    // external_id rides along so a writer can merge into exactly this row (intake stamps build_started, knowledge#19942)
    const items = (await tx.query(`select f.*, h.external_id from feed_rows f join leads h on h.id = f.id
        where not (coalesce(f.details, '{}'::jsonb) ? 'reject_reason')${ids ? " and f.id = any($1::uuid[])" : ""} order by f.signal_at desc, f.id desc${ids ? "" : " limit 500"}`, AP)).rows;
    const sys = await systems(tx);

    // ---- funding lane: feed rows in the live-feed poller's (pollers/live_feed.py) row shape
    const fundRows = (await tx.query(`select i.id, i.target, i.signal, i.signal_at, i.found_at, i.details, i.backend_agent, i.stage, i.vsl_stage, i.reply_status, i.one_shot_system, i.external_id,
          f.kind, f.round, f.amount_usd, f.source_url, c.domain, c.name as company,
          p.full_name, p.title as person_title, p.email, p.linkedin_url, p.handles,
          (select row_to_json(o) from one_shots o where o.item_id = i.id and o.deleted_at is null order by o.id desc limit 1) as one_shot,
          (select min(t.sent_at) from touches t where t.item_id = i.id and t.status = 'sent') as first_sent_at, ${PIPE}
        from leads i join funding_signals f on f.item_id = i.id left join companies c on c.id = i.company_id left join people p on p.id = i.person_id
        where i.deleted_at is null and i.stage not in ('converted','passed')${A} order by i.signal_at desc, i.id desc`, AP)).rows;
    const fm = await laneMeta(tx, ws, "sprint");
    const funding = {
      id: "sprint", name: fm.name, state: "running", checked: fm.checked, funnel: fm.funnel, queue: null,
      backend: { agent: fundRows[0]?.backend_agent ?? null }, frontend: { agent: "eagle" },
      feed: fundRows.map(r => ({
        // ts = signal_at: the UI sorts rows by ts, and the feed is ordered by when the signal happened (the owner: hit signals ASAP)
        item_id: r.id, ts: iso(r.signal_at), signal_at: iso(r.signal_at), found_at: iso(r.found_at), ready_at: r.details?.ready_at ?? null,
        first_sent_at: iso(r.first_sent_at), kind: r.kind, co: r.company ?? r.target, target: r.target, what: r.signal, title: r.details?.title ?? null, round: r.round,
        url: r.details?.site ?? null, status: pipelineStatus(r) ?? r.details?.status ?? STATUS[r.stage] ?? "Found", stage: pipelineStatus(r) ?? r.details?.status ?? STATUS[r.stage] ?? "Found",
        queued_touches: r.queued_touches, next_due_at: iso(r.next_due_at),
        vsl: VSL[r.vsl_stage] ?? null, fit_ok: r.details?.fit_ok ?? null,
        oneshot: r.one_shot ? { kind: r.one_shot.kind, label: r.one_shot.assets?.[0]?.label ?? r.one_shot.status, ok: r.one_shot.status === "ready", file: r.one_shot.assets?.[0]?.file ?? null } : null,
        script: r.one_shot?.script ?? null, tabs: r.one_shot?.assets?.[0]?.tabs ?? null,
        contact: r.full_name ? { name: r.full_name, role: r.person_title, email: r.email, email_source: r.handles?.email_source ?? null, linkedin: r.linkedin_url,
          x: r.handles?.x ?? null, github: r.handles?.github ?? null, ch: r.details?.channels ?? [] } : null,
        amount: r.details?.amount_text ?? money(r.amount_usd), usd: r.amount_usd, link: r.source_url, src: r.details?.src ?? null,
        site: r.details?.site ?? (r.domain ? "https://" + r.domain : null), tags: r.details?.tags ?? [], fit: r.details?.fit ?? null,
        us: r.details?.us ?? null, stage_ok: r.details?.stage_ok ?? null, logo: r.details?.logo ?? null, live: true,
        one_shot_system: sys(r, "sprint"), job_tag: null,
      })),
    };

    // ---- upwork lane: alerts as feed rows; queue buckets derived from one-shots / VSL stage / touches
    const upRows = (await tx.query(`select i.*, u.title, u.job_url, u.posted_at, u.budget_type, u.budget_min_usd, u.budget_max_usd, u.client_spend_usd, u.proposals_band,
          (select json_agg(o order by o.id desc) from one_shots o where o.item_id = i.id and o.deleted_at is null) as one_shots,
          (select json_agg(t order by t.sent_at) from touches t where t.item_id = i.id) as touches,
          (select substring(oj.doc->>'text' from 'Company: ([^\n]{1,80})') from oneshot_jobs oj where oj.lead_id = i.id limit 1) as company,
          (select oj.slug from oneshot_jobs oj where oj.lead_id = i.id limit 1) as oj_slug
        from leads i join upwork_jobs u on u.item_id = i.id
        where i.deleted_at is null and i.stage not in ('converted','passed') and not (i.details ? 'reject_reason')${A} order by i.signal_at desc, i.id desc`, AP)).rows;
    const um = await laneMeta(tx, ws, "upwork");
    const slug = (r: any) => r.external_id;
    const queue = { ready: [] as any[], recorded: [] as any[], sent: [] as any[] };
    const enrichUp: Record<string, any> = {};
    // the proposal tracker (migration 0023): sent time, minutes from post to send and the latest event per sent proposal, shown on the hunt row
    const trk = new Map<string, any>();
    if ((await tx.query("select to_regclass('proposal_tracker') as t")).rows[0]?.t) {
      for (const t of (await tx.query(`select p.item_id, p.proposal_id, p.sent_at, p.minutes_post_to_send, p.vsl_attached, e.kind as latest_kind, e.at as latest_at,
            (select count(*)::int from proposal_tracker_event x where x.proposal_id = p.proposal_id) as events
          from proposal_tracker p left join lateral (select kind, at from proposal_tracker_event x where x.proposal_id = p.proposal_id order by at desc limit 1) e on true
          where p.item_id is not null${ids ? " and p.item_id = any($1::uuid[])" : ""}`, AP)).rows)
        trk.set(t.item_id, { proposal_id: t.proposal_id, sent_at: iso(t.sent_at), minutes: t.minutes_post_to_send == null ? null : Number(t.minutes_post_to_send), vsl: t.vsl_attached,
          latest: t.latest_kind ? { kind: t.latest_kind, at: iso(t.latest_at) } : null, events: t.events });
    }
    const queued = new Set<string>();   // a hunt shows ONCE: in the queue of its furthest stage, else in the feed (3710 showed twice, 11-23)
    for (const r of upRows) {
      const os = (r.one_shots || [])[0], sent = (r.touches || [])[0];
      enrichUp[slug(r)] = { jobs: [r.external_id], job_tag: jobTag(r), formats: (r.one_shots || []).map((o: any) => o.kind), replies: [], fit: r.fit, proposals: r.proposals_band,
        title: r.title, bid: null, connects: null, kind: null, closed: false,
        budget: r.budget_min_usd ? `$${r.budget_min_usd}${r.budget_max_usd ? "–" + r.budget_max_usd : ""}${r.budget_type === "hourly" ? "/h" : ""}` : r.budget_type === "hourly" ? "Hourly, no rate shown" : null,
        spent: r.client_spend_usd ? money(Number(r.client_spend_usd)) : null, rating: null, client: r.company?.trim() || r.target, tracker: trk.get(r.id) ?? null };
      const note = (s: string, t: any) => `${s} ${iso(t)}`;
      const job_tag = jobTag(r);
      if (sent || ["recorded", "rendered"].includes(r.vsl_stage) || os) queued.add(r.id);
      if (sent) queue.sent.push({ slug: slug(r), job_tag, ts: iso(sent.sent_at), note: sent.channel === "upwork" && sent.provider_id ? `proposal ${sent.provider_id} sent` : "sent",
        file: rewriteDemoHost(os?.demo_url) ?? sent.details?.file ?? takeUrl(job_tag, [r.oj_slug, r.details?.slug]), source: "eagleeye-api", item_id: r.id, title: r.title,
        vsl: VSL[r.vsl_stage] ?? null, vsl_stage: r.vsl_stage, stage: r.stage, one_shot_system: sys(r, "upwork") });
      else if (["recorded", "rendered"].includes(r.vsl_stage)) queue.recorded.push({ slug: slug(r), job_tag, note: note("recorded", r.updated_at), source: "eagleeye-api", item_id: r.id, one_shot_system: sys(r, "upwork") });
      else if (os) queue.ready.push({ slug: slug(r), job: r.external_id, job_tag, demo: rewriteDemoHost(os.demo_url), demo_ok: os.status === "ready", note: note(os.status === "ready" ? "demo ready" : os.status, os.updated_at), source: "eagleeye-api", item_id: r.id, one_shot_system: sys(r, "upwork") });
    }
    const upwork = {
      id: "upwork", name: um.name, state: "running", checked: um.checked, funnel: um.funnel, queue,
      backend: { agent: upRows[0]?.backend_agent ?? null }, frontend: { agent: "eagle" },
      feed: upRows.filter(r => !queued.has(r.id)).map(r => ({ ...postOut(r, r.title, r.job_url, r.company?.trim() || undefined), one_shot_system: sys(r, "upwork") })),
    };

    // ---- job posts lane: only rows answered with a one-shot reach the UI (shared.js filters e.oneshot)
    const jobRows = (await tx.query(`select i.*, j.title, j.board, j.location, j.source_url, c.name as company,
          (select row_to_json(o) from one_shots o where o.item_id = i.id and o.deleted_at is null order by o.id desc limit 1) as one_shot,
          (select count(*)::int from replies r where r.item_id = i.id) as reply_count, ${PIPE}
        from leads i join job_posts j on j.item_id = i.id left join companies c on c.id = i.company_id
        where i.deleted_at is null and i.stage not in ('converted','passed') and not (i.details ? 'reject_reason')${A} order by i.signal_at desc`, AP)).rows;
    const jm = await laneMeta(tx, ws, "founder", "job_post");   // job_post = a tenant workspace's own key
    const jobs = { id: "jobs", name: jm.name, state: "running", checked: jm.checked, funnel: jm.funnel, queue: {},
      feed: [...(tenant?.posts ?? []), ...jobRows.filter(r => !r.one_shot).map(r => ({ ...postOut(r, r.title, r.source_url, r.company ?? r.target),
        ...(pipelineStatus(r) ? { status: pipelineStatus(r) } : {}), queued_touches: r.queued_touches, next_due_at: iso(r.next_due_at), one_shot_system: sys(r, "founder") }))],
      backend: { agent: jobRows[0]?.backend_agent ?? null }, frontend: { agent: "eagle" } };
    const enrichJobs = jobRows.map(r => ({
      item_id: r.id, ts: iso(r.signal_at), co: r.company ?? r.target, role: r.title, board: r.board, level: r.details?.level ?? null,
      role_class: r.details?.role_class ?? null, location: r.location, url: r.source_url, logo: r.details?.logo ?? null,
      oneshot: r.one_shot ? { kind: r.one_shot.kind, label: r.one_shot.status, ok: r.one_shot.status === "ready", url: rewriteDemoHost(r.one_shot.demo_url) } : null,
      vsl: r.vsl_stage === "none" ? null : r.vsl_stage, status: r.stage, replies: r.reply_count, one_shot_system: sys(r, "founder"),
    }));

    // ---- investor lane (investor_hunt.md: ranked investors, a row per investor, the trigger = their latest similar bet)
    const invRows = (await tx.query(`select i.id, i.target, i.signal, i.signal_at, i.found_at, i.details, i.backend_agent, i.stage, i.vsl_stage, i.reply_status,
          i.subtype, i.fit, i.one_shot_system, s.*, p.email, p.linkedin_url, p.handles,
          (select row_to_json(o) from one_shots o where o.item_id = i.id and o.deleted_at is null order by o.id desc limit 1) as one_shot, ${PIPE}
        from leads i join investor_signals s on s.item_id = i.id left join people p on p.id = i.person_id
        where i.deleted_at is null and i.stage not in ('converted','passed')${A} order by s.score desc nulls last, i.signal_at desc`, AP)).rows;
    const im = await laneMeta(tx, ws, "investor");
    const investor = { id: "investor", name: im.name, state: "running", checked: im.checked, funnel: im.funnel, queue: null,
      backend: { agent: invRows[0]?.backend_agent ?? null }, frontend: { agent: "eagle" },
      feed: invRows.map(r => ({
        item_id: r.id, type: "investor", badge: im.name, subtype: r.subtype, ts: iso(r.signal_at), signal_at: iso(r.signal_at), found_at: iso(r.found_at),
        co: r.investor, investor: r.investor, firm: r.firm, what: r.signal, lane: r.lane, verified: r.verified,
        score: r.score, score_parts: r.score_parts, rank: r.details?.rank ?? null, similarity: r.similarity,
        deal: r.deal_company ? { company: r.deal_company, round: r.deal_round, amount: r.deal_amount, date: r.deal_date ? String(r.deal_date instanceof Date ? r.deal_date.toISOString() : r.deal_date).slice(0, 10) : null, url: r.deal_url } : null,
        trigger_fresh: r.details?.trigger_fresh ?? false, thesis: r.thesis_quote, check: { min: r.check_min, max: r.check_max }, route: r.cold_route,
        x: r.x_handle, portfolio: r.portfolio_url, link: r.source_url, email: r.email,
        // the owner 11-21: "hold off on investors until this is clearer" -> every investor row reads Held; no send fires (hunt_send INVESTOR_SENDS_HELD)
        status: pipelineStatus(r) ?? "Held", flag: r.verified ? null : "unverified", ready: r.details?.status ?? null,
        vsl: VSL[r.vsl_stage] ?? null, queued_touches: r.queued_touches, next_due_at: iso(r.next_due_at),
        oneshot: r.one_shot ? { kind: r.one_shot.kind, label: r.one_shot.assets?.[0]?.label ?? r.one_shot.status, ok: r.one_shot.status === "ready", file: r.one_shot.assets?.[0]?.file ?? null } : null,
        script: r.one_shot?.script ?? null, live: true, one_shot_system: sys(r, "investor"), job_tag: null,
      })),
    };

    // ---- cold apps lane (the owner 12-02, hunt type cold_apps): every fitting remote engineering post at any company size gets the application + resume and nothing else; one row per application
    const caRows = (await tx.query(`select i.id, i.target, i.signal, i.signal_at, i.found_at, i.details, i.backend_agent, i.stage
        from leads i where i.lead_source = 'cold_apps' and i.deleted_at is null and not (i.details ? 'reject_reason') and coalesce(i.details->>'source','') <> 'salesblaster'${A} order by i.signal_at desc limit 400`, AP)).rows;
    const cm = await laneMeta(tx, ws, "cold_apps");
    const coldApps = { id: "cold_apps", name: cm.name, state: "running", checked: cm.checked, funnel: cm.funnel, queue: null,
      backend: { agent: caRows[0]?.backend_agent ?? null }, frontend: { agent: "eagle" },
      feed: caRows.map(r => {
        const a = r.details?.application ?? {}, mins = typeof a.time_to_apply_s === "number" ? Math.round(a.time_to_apply_s / 6) / 10 : null;
        const st = a.submitted ? "Applied" : /^blocked/.test(a.state ?? "") || a.state === "blocked" ? "Blocked" : /^prepared/.test(a.state ?? "") ? "Prepared" : a.state === "needs_answers" ? "Needs answers" : a.state ? String(a.state) : "Found";
        return { item_id: r.id, type: "cold_apps", badge: cm.name, ts: iso(r.signal_at), signal_at: iso(r.signal_at), found_at: iso(r.found_at), co: r.target, what: r.signal,
          link: r.details?.link ?? null, ats: r.details?.ats ?? a.ats ?? null, minutes_to_apply: mins, status: st, confirmation_url: a.confirmation_url ?? null,
          variant: a.resume_variant ?? r.details?.resume_variant ?? null, ready: a.detail ?? null, market: r.details?.market ?? null, live: true, one_shot_system: null, job_tag: null };
      }),
    };

    // ---- contracts lane (UTO-19730, fleet-fi623): one row per open SAM.gov notice (eagle/leads/contracts/sam.py); the buying office is the target, the fields ride in details
    const ctRows = (await tx.query(`select i.id, i.target, i.signal, i.signal_at, i.found_at, i.details, i.backend_agent, i.stage
        from leads i where i.lead_source = 'gov_contract' and i.deleted_at is null and not (i.details ? 'reject_reason')${A} order by coalesce(i.details->>'due', '9999') asc, i.signal_at desc limit 400`, AP)).rows;
    const ctm = await laneMeta(tx, ws, "gov_contract");
    const contracts = { id: "gov_contract", name: ctm.name, state: "running", checked: ctm.checked, funnel: ctm.funnel, queue: null,
      backend: { agent: ctRows[0]?.backend_agent ?? null }, frontend: { agent: "travis" },
      feed: ctRows.map(r => ({ ...contractFields(r.details), item_id: r.id, type: "gov_contract", badge: ctm.name, ts: iso(r.signal_at), signal_at: iso(r.signal_at), found_at: iso(r.found_at),
        co: r.target, what: r.signal, live: true, one_shot_system: null, job_tag: null })),
    };

    // ---- accounts: clients (+ their reply/touch thread) and network
    const accounts = ids ? [] : (await tx.query(`select rr.*, r.notes, r.person_id from account_rows rr join accounts r on r.id = rr.id order by rr.converted_at, rr.id`)).rows;
    const thread = ids ? [] : (await tx.query(`select r.id as account_id, x.ts, x.kind, x.what, x.ch from accounts r cross join lateral (
          select received_at as ts, 'client_reply' as kind, body as what, channel as ch from replies p where p.account_id = r.id
          union all select sent_at, 'message_sent', coalesce(provider_id, channel), channel from touches t where t.account_id = r.id) x
        order by x.ts desc`)).rows;
    // relationship is the account's kind: client = a signed deal or payment. A prospect (replied, open deal) is a Hunts row, so it is the `deals` block, never an account (the owner 12-01 cards, 12-03)
    const clients = accounts.filter(r => r.kind === "client"), network = accounts.filter(r => r.kind === "network");
    const warm = accounts.filter(r => r.kind === "warm_prospect" || r.kind === "prospect");   // 0042: the stored word is warm_prospect
    const name = (r: any) => r.full_name ?? r.company;
    const accountOut = [
      { id: "clients", name: "Clients", agent: null, checked: iso(new Date()), source: "eagleeye-api",
        rows: clients.map(r => {
          const paid = Number(r.paid_cents ?? 0), pend = Number(r.pending_cents ?? 0);
          return { account_id: r.id, name: name(r),
            // the spike's words: upwork stays upwork; consulting/direct relationships are personal_network; a prospect has none yet
            hunt: r.came_from?.[0] ?? (r.origin === "upwork" ? "upwork" : r.origin ? "personal_network" : null) ?? thread.find(t => t.account_id === r.id)?.ch ?? null,
            stage: r.stage ?? r.status, what: r.notes, contracts: null,
            paid: (r.paid_cents == null ? null : money(paid / 100) ?? "$0") + (pend ? ` · ${money(pend / 100)} pending/funded` : ""),
            paid_cents: r.paid_cents, pending_cents: r.pending_cents, value_cents: r.value_cents };
        }),
        feed: thread.filter(t => clients.some(c => c.id === t.account_id)).map(t => ({ ts: iso(t.ts), kind: t.kind, what: t.what, co: name(clients.find(c => c.id === t.account_id)), src: "eagleeye-api" })) },
      { id: "network", name: "Network", agent: null, checked: iso(new Date()), source: "eagleeye-api",
        rows: network.map(r => ({ account_id: r.id, name: name(r), hunt: r.came_from?.[0] ?? null, stage: r.status, channels: [], what: r.notes, at: iso(r.last_activity) })),
        feed: [] },
    ];

    // ONE status on the lead row (leads review 12-12, step 12b): the feed_rows join (demo link from oneshot_jobs, application state, email state from touches) rides on every founder / cold-apps row
    {
      const rowsOf: any[] = [...jobs.feed, ...enrichJobs, ...coldApps.feed].filter((r: any) => r?.item_id);
      const leadIds = [...new Set(rowsOf.map((r: any) => r.item_id))];
      if (leadIds.length) {
        const lead = new Map((await tx.query("select id, demo_url, application_state, email_state, lead_status from feed_rows where id = any($1::uuid[])", [leadIds])).rows.map((r: any) => [r.id, r]));
        for (const r of rowsOf) { const l = lead.get(r.item_id); if (l) Object.assign(r, { demo_url: rewriteDemoHost(l.demo_url), application_state: l.application_state, email_state: l.email_state, lead_status: l.lead_status }); }
      }
    }

    const dealsOut = { id: "deals", name: "Opportunities", agent: null, checked: iso(new Date()), source: "eagleeye-api",
      rows: warm.map(r => ({ account_id: r.id, name: name(r), hunt: r.came_from?.[0] ?? (r.origin === "upwork" ? "upwork" : null) ?? thread.find(t => t.account_id === r.id)?.ch ?? null,
        stage: r.stage ?? r.status, what: r.notes })),
      feed: thread.filter(t => warm.some(c => c.id === t.account_id)).map(t => ({ ts: iso(t.ts), kind: t.kind, what: t.what, co: name(warm.find(c => c.id === t.account_id)), src: "eagleeye-api" })) };
    const lastFound = items.reduce((m: string | null, r: any) => { const t = iso(r.found_at); return !m || (t && t > m) ? t : m; }, null);
    return {
      weekly: tenant?.weekly ?? null,
      person: person.slug, display: person.name, source: "eagleeye-api",
      built: iso(new Date()), live_at: lastFound, copy_at: null,
      hunts: [funding, jobs, upwork, investor, coldApps, contracts],   // lane ids: sprint (was funding), jobs = the founder lane, upwork, investor, cold_apps
      counts: {
        by_type: Object.fromEntries([...new Set(items.map((r: any) => r.lead_source))].map(t => [t, items.filter((r: any) => r.lead_source === t).length])),
        by_status: [funding.feed, jobs.feed, investor.feed].flat().reduce((m: Record<string, number>, r: any) => (m[r.status] = (m[r.status] ?? 0) + 1, m), {}),
      },
      enrich: { jobs: [...(tenant?.apps ?? []), ...enrichJobs], upwork: enrichUp },
      timelines: { ...(await timelines(tx, ids)), ...(tenant?.timelines ?? {}) },
      accounts: accountOut,
      deals: dealsOut,
      items: items.map(camelRow),
      rejected: ids && !withRejected ? [] : await rejectedRows(tx),
    };
  });
}

// ---------------------------------------------------------------------------------------------------------------------------------
// The paged Hunts list (the owner 11-30: "only see 10 hunts at a time ... it takes forever to load"). GET /api/feed?page=1&size=10 plus the
// filters returns ONLY that page, in the same JSON shape the UI's build() reads, plus `page` and `states`. A light row per visible hunt
// (one 0.2 s query, cached 4 s) carries what the filters and the search need; the heavy lane queries then read only the page's ids.
// The visible set is the one build() shows: job posts that are a post or have a one-shot, Upwork rows that are a post / sent / recorded /
// have a one-shot, every funding and investor row.
// ---------------------------------------------------------------------------------------------------------------------------------
// the owner 12-01: exactly four states, the timeline's: Posted, Building, Recorded, Sent. A failed send is never a state (the row stays Recorded; the
// sender retries and files a fix job, upwork_send.py); a stopped build stays Building with its reason in `why`.
export type HuntState = { key: "posted" | "building" | "recorded" | "sent"; label: string; why: string | null; posted_at: string | null; ready_at: string | null; sent_at: string | null; video?: string };   // video: hunt_state.ts video.key (UTO-17238: the Videos recorded filter reads it)
const STATE_LABEL = { sent: "Sent", recorded: "Recorded", building: "Building", posted: "Posted" } as const;
const LIGHT_SQL = `select i.id, i.lead_source, u.job_url, i.one_shot_system, jsonb_build_object('oneshot', i.details->'oneshot', 'slug', i.details->>'slug', 'tabs', i.details->>'tabs') as details, i.external_id, i.target, i.signal, i.signal_at, i.found_at, i.stage, i.vsl_stage,
  coalesce(u.title, j.title) as title, coalesce(u.job_url, j.source_url) as link,
  i.details->>'ready_at' as ready_at, i.details->>'build_started' as build_started, i.details->>'market' as market,
  case when i.details->'application'->>'submitted' = 'true' then i.details->'application'->>'submitted_at' end as app_sent_at,
  (select max(p.sent_at) from proposal_tracker p where p.item_id = i.id and p.sent_at is not null) as trk_sent_at,
  (select min(t.sent_at) from touches t where t.item_id = i.id and t.status = 'sent') as touch_sent_at,
  exists (select 1 from one_shots o where o.item_id = i.id and o.deleted_at is null) as has_os,
  f.built_at, f.ready_stage_at, f.recorded_at, f.render_done_at, f.vsl_at, f.text_fact_at, coalesce(f.has_stage, false) as has_stage, f.bad_reason, coalesce(f.bad, false) as bad,
  (select bool_or(p.vsl_attached) from proposal_tracker p where p.item_id = i.id) as trk_vsl, i.details->>'fit_ok' as fit_ok,
  (select substring(oj.doc->>'text' from 'Company: ([^\n]{1,80})') from oneshot_jobs oj where oj.lead_id = i.id limit 1) as co,
  (select oj.slug from oneshot_jobs oj where oj.lead_id = i.id limit 1) as oj_slug,
  (select oj.stopped_at from oneshot_jobs oj where oj.lead_id = i.id and oj.stopped_at is not null order by oj.stopped_at desc limit 1) as oj_stopped_at,
  (select oj.stop_reason from oneshot_jobs oj where oj.lead_id = i.id and oj.stopped_at is not null order by oj.stopped_at desc limit 1) as oj_stop_reason,
  i.details->'warm' as warm, (select min(r.received_at) from replies r where r.item_id = i.id) as first_reply_at,
  (select max(r.received_at) from replies r where r.item_id = i.id) as last_reply_at,
  exists (select 1 from next_steps n where n.item_id = i.id and n.done_at is null) as has_step
from leads i
left join upwork_jobs u on u.item_id = i.id
left join job_posts j on j.item_id = i.id
left join lateral (select min((e.data->>'at')::timestamptz) filter (where e.data->>'kind' = 'one_shot_built') as built_at,
    min((e.data->>'at')::timestamptz) filter (where e.data->>'kind' = 'vsl_stage' and e.data->'proof'->>'stage' = 'ready') as ready_stage_at,
    min((e.data->>'at')::timestamptz) filter (where e.data->>'kind' = 'vsl_recorded') as recorded_at,
    min((e.data->>'at')::timestamptz) filter (where e.data->>'kind' = 'render_done' or (e.data->>'kind' = 'vsl_stage' and e.data->'proof'->>'stage' = 'rendered')) as render_done_at,
    min((e.data->>'at')::timestamptz) filter (where e.data->>'kind' = 'video_attached' or (e.data->>'kind' = 'proposal_sent' and (e.data->'proof'->>'arm' in ('E','F') or e.data->'proof' ? 'video'))) as vsl_at,
    min((e.data->>'at')::timestamptz) filter (where e.data->>'kind' = 'text_proposal_sent' or (e.data->>'kind' = 'proposal_sent' and not (e.data->'proof'->>'arm' in ('E','F') or e.data->'proof' ? 'video'))) as text_fact_at,
    bool_or(e.data->>'kind' = 'vsl_stage') as has_stage,
    bool_or(e.data->>'kind' = 'vsl_stage' and e.data->'proof'->>'ok' = 'false') as bad,
    (array_agg(e.data->'proof'->>'reason' order by (e.data->>'at')::timestamptz desc) filter (where e.data->>'kind' = 'vsl_stage' and e.data->'proof'->>'ok' = 'false'))[1] as bad_reason
  from events e where e.item_id = i.id and e.type = 'fact.applied') f on true
where i.deleted_at is null and i.stage not in ('converted','passed') and not (i.details ? 'reject_reason') and (
  (i.lead_source = 'founder' and j.item_id is not null and (i.details->>'post' = 'true' or exists (select 1 from one_shots o where o.item_id = i.id and o.deleted_at is null)))
  or i.lead_source = 'cold_apps'
  or i.lead_source = 'gov_contract'
  or i.lead_source = 'investor' or (i.lead_source = 'founder' and i.source = 'funding')
  or (i.lead_source = 'upwork' and u.item_id is not null and not (i.stage = 'sent' and i.external_id ilike '%mohamed%')
      and (i.details->>'post' = 'true' or i.vsl_stage in ('recorded','rendered') or exists (select 1 from touches t where t.item_id = i.id) or exists (select 1 from one_shots o where o.item_id = i.id and o.deleted_at is null)))
)
order by i.signal_at desc, i.id desc`;

/** The row's state: the ONE function (hunt_state.ts) over the recorded facts, so the filter, the chip and the timeline cannot disagree. */
function stateFor(r: any, claim?: ClaimView | null, hasVideo?: boolean, videoAt?: string | null, sentLedger: string | null = ledgerSentAt(r.oj_slug)): HuntState {
  const hasTrk = r.trk_vsl != null;   // a proposal_tracker row exists (Upwork); other lanes keep the sent touch
  const staged = ["recorded", "rendered", "sent", "watched"].includes(r.vsl_stage);
  const builtAt = iso(r.ready_at) ?? iso(r.built_at) ?? iso(r.ready_stage_at);
  const hs = huntState({ postedAt: r.lead_source === "investor" ? null : iso(r.signal_at), textAt: iso(r.text_fact_at), vslAt: iso(r.vsl_at),
    trkSentAt: iso(r.trk_sent_at) ?? iso(r.touch_sent_at) ?? iso(r.app_sent_at), trkVsl: hasTrk ? !!r.trk_vsl : true, builtAt,
    recordedAt: iso(r.recorded_at), renderedAt: iso(r.render_done_at) ?? (staged ? builtAt ?? iso(r.signal_at) : null),
    started: !!(r.has_stage || r.build_started || r.has_os || r.stage === "one_shot"), bad: !!r.bad, badReason: r.bad_reason, claim, hasVideo, videoAt, videoless: r.lead_source === "cold_apps" || r.lead_source === "gov_contract",
    stoppedAt: iso(r.oj_stopped_at), stopReason: r.oj_stop_reason, ledgerSentAt: sentLedger });   // UTO-13568: the send ledgers set Sent on the list too (filter, bucket, tab counts read this state)
  return { key: hs.state.key, label: hs.state.label, why: hs.state.why, posted_at: r.lead_source === "investor" ? null : iso(r.signal_at), ready_at: hs.built_at, sent_at: hs.sent_at, video: hs.video.key };
}

/** UTO-19730: a contract row's fields as the list shows them (agency, NAICS, set-aside, due, the primary POC, who the saved search is for). Pure: the test reads it. */
export function contractFields(d: any) {
  d = d ?? {};
  const poc = (d.pocs ?? []).find((p: any) => p?.type === "primary") ?? (d.pocs ?? [])[0] ?? null;
  return { link: d.link ?? null, notice_type: d.notice_type ?? null, solicitation: d.solicitation ?? null, department: d.department ?? null, office: d.office ?? null,
    due: d.due ?? null, naics: d.naics ?? [], set_aside: /^(none|n\/a)$/i.test(String(d.set_aside_label ?? d.set_aside ?? "")) ? null : d.set_aside_label ?? d.set_aside ?? null, value_usd: d.value_usd ?? null, poc, pocs: d.pocs ?? [],
    profile: d.profile ?? null, for: d.for ?? null, status: ({ found: "Found", qualified: "Qualified", contacted: "Contacted", proposal: "Proposal", submitted: "Submitted", awarded: "Awarded", lost: "Lost" } as Record<string, string>)[d.contract_stage] ?? "Found" };
}
export type Light = { junk?: boolean; warm: Warm | null; market: string | null; video: boolean; claimed: boolean; tag: string; fit_ok: string | null; founder: boolean; slug?: string; id: string; type: string; ts: number; id_digits: string; text: string; state: HuntState; job4?: string; ref?: string;   // UTO-12742: the row's shown job id (jobId4) and its job ref, for search
  moved: number; waiting: boolean; held?: boolean; found: number; step?: boolean };   // found = when Eagle Eye detected the row (found_at)
/** UTO-8685 (the owner 12-06 card #10556, the Active view): the newest time a hunt CHANGED after its post: built, rendered, recorded, sent, the text proposal, a reply, warm. 0 = never moved. */
export const movedAt = (r: any, st: HuntState, warm: Warm | null) => Math.max(0, ...[st.ready_at, r.recorded_at, r.render_done_at, st.sent_at, r.vsl_at, r.text_fact_at, r.last_reply_at, warm?.at]
  .map(t => t ? Date.parse(t instanceof Date ? t.toISOString() : String(t)) : NaN).filter(Number.isFinite));
/** Waiting for the owner's take: built, not failed, not recorded, not sent; a cold app sends no video, so it never waits on one. */
export const waitingTake = (type: string, st: HuntState) => type !== "cold_apps" && type !== "gov_contract" && st.key === "building" && !!st.ready_at && !st.why;
/** UTO-9048 (the owner 12-06 ~22:00 Cairo, "for Active, let me see the job"): a finished VSL not sent yet (recorded, no send) leads Active, so its player is on the first page. */
export const heldTake = (st: HuntState) => st.key === "recorded" && !st.sent_at;
const slugify = (s: string) => String(s ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
const lightCache = new Map<string, { at: number; p: Promise<Light[]> }>();
export function lightRows(ws: string): Promise<Light[]> {
  const hit = lightCache.get(ws);
  if (hit && Date.now() - hit.at < 4000) return hit.p;
  if (hit) {   // stale while revalidate (fleet#2097 p95): the page gets the last rows at once, the refresh runs behind it
    if (refreshing.has(ws)) return hit.p;   // fleet#10586: one refresh at a time; a caller during it used to start its own full load
    refreshing.add(ws);
    void load(ws).then(rows => { lightCache.set(ws, { at: Date.now(), p: Promise.resolve(rows) }); }).catch(() => {}).finally(() => refreshing.delete(ws));
    return hit.p;
  }
  const p = load(ws);
  lightCache.set(ws, { at: Date.now(), p });
  p.catch(() => lightCache.delete(ws));
  return p;
}
const refreshing = new Set<string>();
function load(ws: string): Promise<Light[]> {
  return Promise.all([withWorkspace(ws, async tx => (await tx.query(LIGHT_SQL)).rows), claims(), videos()]).then(([rows, cm, vm]) => { const up = upworkSendBySlug(), mail = mailBySlug(); return rows.map((r: any): Light => {
    const tag = jobTag(r) ?? "";   // fleet#10586: LIGHT_SQL now selects u.job_url, which jobTag falls back to like the full feed does
    const id = String(r.lead_source === "upwork" ? (String(r.external_id).match(/~0\d{8,}/)?.[0] ?? String(r.link ?? "").match(/~0\d{8,}/)?.[0] ?? "") : "").replace(/\D/g, "");
    const text = [r.target, r.signal, r.title, tag, r.link, r.external_id, r.id, slugify(r.title || r.signal) + "-" + (tag || id.slice(-4)), r.co, r.oj_slug].join(" ").toLowerCase();
    const claim = claimFor(cm, id, [r.details?.slug]);
    const hasVideo = !!(vm[id] || takeUrl(tag, [r.oj_slug, r.details?.slug]) || sendFileUrl(r.video_proof?.file ?? null));
    const warm = warmOf(r.warm, r.first_reply_at), state = stateFor(r, claim, hasVideo, vm[id]?.at ?? null, ledgerSentAt(r.oj_slug, up, mail));
    return { junk: isJunkLead(r), warm, video: hasVideo, claimed: !!claim, tag, fit_ok: r.fit_ok ?? null, founder: isStartup(r.lead_source) && !r.one_shot_system && !packageFor(r), slug: r.oj_slug ?? r.details?.slug ?? undefined, market: r.market ?? null, id: r.id, type: r.lead_source, ts: Date.parse(r.lead_source === "investor" ? r.found_at : r.signal_at), id_digits: id, text, state, job4: jobId4({ kind: r.lead_source, url: r.job_url ?? r.link, external_id: r.external_id, id: r.id }).toLowerCase(), ref: jobRef({ kind: r.lead_source, url: r.job_url ?? r.link, external_id: r.external_id }) ?? undefined,
      moved: movedAt(r, state, warm), waiting: waitingTake(r.lead_source, state), held: heldTake(state), found: Date.parse(r.found_at instanceof Date ? r.found_at.toISOString() : String(r.found_at)) || 0, step: !!r.has_step };
  }); });
}
/** The lookup the UI's box means (shared.js qMatch): a slug "up-...-4198" by its job-id tail; else every word must appear, a number as the end of the job id. */
// UTO-12742 (the owner 11-30, "a search bar to search for the job id"): a number also finds the row by the job id the row SHOWS (job_id4, top right) and by the end of its
// job ref (workday:46951, greenhouse .../4012345, ~0123...), on every hunt type; before, a number only matched the Upwork id or the founder hash tag.
const refDigits = (ref: string | undefined) => (String(ref ?? "").replace(/[?#].*$/, "").match(/(\d+)\D*$/)?.[1] ?? "");
const idHit = (r: Light, t: string) => r.id_digits.endsWith(t) || (r.tag || "").endsWith(t) || (!!r.job4 && r.job4 === t) || (t.length >= 3 && refDigits(r.ref).endsWith(t));
export function qMatches(r: Light, q: string): boolean {
  q = q.trim().toLowerCase().replace(/^#/, ""); if (!q) return true;
  const tail = q.match(/-(\d{3,})$/)?.[1];
  if (tail && idHit(r, tail)) return true;
  if (r.ref && q === r.ref.toLowerCase()) return true;   // the whole job ref, pasted
  return q.split(/\s+/).every(t => /^\d+$/.test(t) ? idHit(r, t) : r.text.includes(t) || (!!r.job4 && t === r.job4));   // the owner 12-04: a founder tag has six digits (596203), he types the last four (6203)
}
// The five hunt types (lead_sources.ts) are the chips. The old chip keys still answer for an old page or the app: job -> founder, funding -> sprint, egypt_jobs -> cold_apps in the Regional market.
const KIND: Record<string, string[]> = { upwork: ["upwork"], founder: ["founder", "sprint"], startup: ["founder", "sprint"], cold_apps: ["cold_apps"], sprint: ["sprint"], investor: ["investor"], gov_contract: ["gov_contract"], contract: ["gov_contract"], contracts: ["gov_contract"], job: ["founder"], funding: ["sprint"], egypt_jobs: ["cold_apps"] };

export type HuntFilter = { kind?: string; market?: string; state?: string; posted?: string; since?: string; q?: string; all?: boolean; warm?: boolean; active?: boolean; open?: boolean; recorded?: boolean; has?: Has; withPaused?: boolean };   // withPaused: keep a paused family's rows (v2Hunts counts them beside the total, then drops them)
/** The hunts a list shows, newest first, after the filters: the last 7 days unless a search or a posted window says otherwise. Shared by /api/feed and /api/v2/leads. */
/** OPEN ROWS (the owner 12-07 Simplify): the ONE rule behind every Hunts tab count: a row the tab lists that is not sent yet (state Posted, Building or Recorded).
 *  Same window as the list itself (7 days; Sprint and Investor their whole list). Cold apps counts its own hunt rows by this rule too. */
/** Every tab's order (the owner 12-07 via Travis): by the job's POSTED date, newest first, never by detected, recorded or updated time. ts = signal_at (investor: found_at). */
export const byPosted = <T extends { ts: number }>(rows: T[]) => rows.slice().sort((a, b) => (b.ts || 0) - (a.ts || 0));
export const isOpenRow = (r: { state: { key: string } }) => r.state.key !== "sent";
/** UTO-10736: a row planned to send or already sent (the default list's rule; everything else is Not sending). */
export const plannedRow = (r: Light, founderOnly = false) => r.video || r.state.key === "sent" || (r.fit_ok !== "false" && (r.claimed || r.video || !(r.founder && r.state.key === "posted" && !founderOnly)));
/** UTO-17238 (the owner ask 10931): Filter > Video > Recorded: a lead with a video the owner recorded (hunt_state.ts video key recorded, or sent with it). */
export const videoRecorded = (r: { state: { video?: string } }) => r.state.video === "recorded" || r.state.video === "sent";
/** UTO-17236 (the owner ask, 12-13: "filter for 'videos recorded' and 'demos built' so I can see leads that have demos and videos sent to them"): ?has=video,demo on /api/v2/leads and /api/accounts.
 *  video = a recorded video was SENT to the lead (hunt_state video key sent); demo = a live demo page exists for the lead and the outreach carrying it went out (state sent). Both chips on = both. */
export type Has = { video?: boolean; demo?: boolean };
export const parseHas = (v: string | null | undefined): Has | undefined => { const w = String(v ?? "").toLowerCase().split(/[,\s]+/); const h: Has = { video: w.includes("video") || undefined, demo: w.includes("demo") || undefined }; return h.video || h.demo ? h : undefined; };
export const videoSent = (r: { state: { video?: string } }) => r.state.video === "sent";
export const demoSent = (r: { state: { key: string }; slug?: string }) => r.state.key === "sent" && !!demoUrlFor(r.slug);
export const hasOk = (r: { state: { key: string; video?: string }; slug?: string }, h?: Has) => !h || ((!h.video || videoSent(r)) && (!h.demo || demoSent(r)));
export async function selectHunts(ws: string, o: HuntFilter): Promise<Light[]> {
  return (await selectHuntsAll(ws, o)).filter(r => !r.junk && (!o.recorded || videoRecorded(r)) && hasOk(r, o.has));   // UTO-13567: a log line or event word in leads is never a lead row, in any list or count
}
async function selectHuntsAll(ws: string, o: HuntFilter): Promise<Light[]> {
  const ks = o.kind ? o.kind.split(",").filter(Boolean) : [];   // the Kind filter is multi-select: a comma list is the union of its kinds
  const kindSet = ks.length ? [...new Set(ks.flatMap(k => KIND[k] ?? []))] : [];
  const kinds = kindSet.length ? kindSet : null;
  const paused = kinds || o.withPaused ? null : await pausedTypes(ws);   // a paused family leaves every list and count unless the request names its kind (Filter > Paused > the family)
  const founderOnly = ks.some(k => isStartup(k)) || ks.includes("job") || !(await wsRunsBuildPipeline(ws)), market = o.market || (ks.length === 1 && ks[0] === "egypt_jobs" ? "egypt" : undefined);
  const since = o.posted === "hour" ? Date.now() - 3600e3 : o.posted === "week" ? Date.now() - 7 * 864e5 : o.posted === "3d" ? Date.now() - 3 * 864e5
    : o.posted === "today" ? (Date.parse(o.since || "") || new Date().setUTCHours(0, 0, 0, 0)) : null;
  // the owner 11-30: the list is the last 7 days of fitting hunts; older ones are found by search (q). A lead with an open next step is listed whatever its age (the owner 12-11: the funding four, sent, no reply, fu_2 owed; HubSpot task-bearing records stay in the working view). Funding and investor hunts are not on it.
  // posted=all shows every hunt (paged); the default and posted=week are the last 7 days
  const fewRows = ks.length > 0 && ks.every(k => k === "sprint" || k === "investor" || k === "funding" || k === "gov_contract" || k === "contracts");   // UTO-19730: Contracts list every open notice (the reader keeps only those due in the future)   // the sprint and investor lists are small: the whole list, not a week of it
  const recent = o.q || o.posted === "all" || since != null || fewRows || o.warm ? null : Date.now() - 7 * 864e5;   // UTO-8109: a warm hunt of any age is listed
  // the owner 12-01: unfit and never-built posts leave the default list (still found by search): a declined/unfit Upwork post, and a founder job post no one-shot system answers
  // UTO-4749: a declined post (fit_ok false: $0/hidden budget, non-English, client filter, AI judge) leaves the list even when a claim exists on it (4901 stayed listed through its claim); a claim keeps a FIT row listed
  // the owner 12-04: a hunt that went out (an application submitted, a proposal sent) is always listed, whatever its fit verdict, so the week's sent count is the DB's
  const shown = (r: Light) => (!paused || !paused.has(r.type)) && (!!o.q || !!o.all || plannedRow(r, founderOnly));   // pause: sources.ts
  // UTO-8109 Warm view: only hunts flagged warm (2 separate demo opens OR a reply), newest warm first
  if (o.warm) return (await lightRows(ws)).filter(r => r.warm && (!paused || !paused.has(r.type)) && (!kinds || kinds.includes(r.type)) && (!market || r.market === market) && (!o.q || qMatches(r, o.q))).sort(byWarmAt);
  // UTO-8685 Active view (the owner 12-06 card #10556, copy Linear's Active view: in progress + recently updated): first the hunts waiting for the owner's take
  // (last 7 days, newest post first), then every hunt that moved in the last 24 h (built, recorded, sent, replied; newest change first). A row sent and quiet for 24 h is not here (it is in Sent).
  if (o.active) return byPosted(activeOrder((await lightRows(ws)).filter(r => shown(r) && (!kinds || kinds.includes(r.type)) && (!market || r.market === market) && (!o.q || qMatches(r, o.q)))));   // the owner 12-07: the Active set, newest posted first
  return (await lightRows(ws)).filter(r => shown(r) && (recent == null || r.ts >= recent || !!r.step) && (!kinds || kinds.includes(r.type)) && (!market || r.market === market) && (!o.state || r.state.key === o.state || (o.state === "building" && r.state.key === "recorded")) && (!o.open || isOpenRow(r)) && (since == null || r.ts >= since || !!r.step) && (!o.q || qMatches(r, o.q)));
}
export const ACTIVE_MOVED_MS = 24 * 3600e3;
/** The Active view's rows and order (pure: the test reads it). */
export function activeOrder<T extends { ts: number; moved: number; waiting: boolean; held?: boolean }>(rows: T[], now = Date.now()): T[] {
  const held = rows.filter(r => r.held && r.moved >= now - 7 * 864e5).sort((a, b) => b.moved - a.moved);   // UTO-9048: recorded, not sent (newest take first)
  const wait = rows.filter(r => !held.includes(r) && r.waiting && r.ts >= now - 7 * 864e5).sort((a, b) => b.ts - a.ts);
  const moved = rows.filter(r => !held.includes(r) && !wait.includes(r) && r.moved >= now - ACTIVE_MOVED_MS).sort((a, b) => b.moved - a.moved);
  return [...held, ...wait, ...moved];
}
/** Forget the cached rows (a claim changed: the state reads the claim). */
export const dropLight = () => { lightCache.clear(); fullCache.clear(); laneCache.clear(); };
export const lightOf = async (ws: string, id: string) => (await lightRows(ws)).find(r => r.id === id) ?? null;

export async function buildFeedPage(ws: string, o: { page?: number; size?: number; rejected?: boolean } & HuntFilter) {
  const t0 = Date.now();
  if (isTenant(await slugOf(ws))) return { ...(await buildFeed(ws)), page: { legacy: true, n: 1, size: null, total: null, more: false } };   // a tenant's feed is small: the whole list, filtered in the page
  const size = Math.min(50, Math.max(1, Math.floor(o.size || 10))), n = Math.max(1, Math.floor(o.page || 1));
  const rows = await selectHunts(ws, o);
  const slice = rows.slice((n - 1) * size, n * size);
  const d: any = await buildFeed(ws, slice.map(r => r.id), !!o.rejected);
  d.page = { n, size, total: rows.length, more: n * size < rows.length, kind: o.kind ?? null, state: o.state ?? null, posted: o.posted ?? null, q: o.q ?? null, ms: Date.now() - t0 };
  d.states = Object.fromEntries(slice.map(r => [r.id, r.state]));
  return d;
}
