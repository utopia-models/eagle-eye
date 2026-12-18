// The speed panel (ADR 0029 item 3, fleet#2097): how fast a hunt goes from the post to a finished VSL, median and p90 per stage over the last 7 days of Upwork + founder hunts,
// against the owner's targets (resume 5 min, AI VSL 30 min, take -> finished 10 min), with the gap. Read from the same v2 hunt rows the list and the review queue show, so the panel
// and the rows never disagree. speedOf is PURE (test/speed.test.ts); speed() builds the rows and caches the answer for a minute.
//
// The stages of one hunt, each read from its row:
//   post            posted_at (the clock starts here)
//   resume sent     the text proposal / resume (timeline Posted step, text_at)
//   build ready     the Built step of the one timeline
//   AI VSL ready    the first AI look (AUTO-*) ready on the hunt, held to 30 min from the post
//   VSL ready       per catalogue variant: the first rendered version of that variant (oneshot_versions.rendered_at); the AI looks (AUTO-*) are held to 30 min from the post
//   the owner take      the take hub's take_end stage, else when its upload started, else the Recorded step of a job the owner voiced or claimed (that step also marks AI renders)
//   finished        the take's VERIFY pass (the take hub's `check` stage that passed: vsl_ready, fleet#9225), else its `send` stage; held to 10 min from the take
import { selectHunts } from "./feed.ts";
import { v2Rows } from "./v2.ts";
import { OWNER } from "./owner.ts";
import { tenantConfig } from "./tenant.ts";
import { isStartup } from "./lane_names.ts";   // fleet-brdqs: the startup lane under either name

export const WINDOW_DAYS = 7;
/** the owner's targets in minutes (ADR 0029 item 3). */
export const TARGETS = { resume: 5, ai_vsl: 30, take_finished: 10 } as const;

export type SpeedStage = {
  key: string; label: string;
  from: "post" | "take";                 // what the clock is measured from
  n: number;                              // hunts that reached this stage in the window
  median_min: number | null; p90_min: number | null;
  target_min: number | null;
  gap_min: number | null;                 // median minus target: > 0 is over target by that many minutes, <= 0 is inside it
  gap_p90_min: number | null;             // p90 minus target
  over: number;                           // hunts over the target
  variant_id?: string; variant_name?: string | null;   // on a per-variant VSL row
};
/** UTO-20558 (the owner 11-30 "within the first 5 minutes", 12-12 "apply RIGHT AWAY"; L-04 / L-05): the Leads page line. Per lane, the median minutes from the post to the text proposal and to the first finished video,
 *  over the same 7 days, against 5 (text) and 30 (video). `ok` is true only when a median exists and sits under its target; a lane with no hunt reads null, never a made-up pass. */
export type LatencyCell = { n: number; median_min: number | null; target_min: number; ok: boolean | null };
export type ApplyLatency = { days: number; lanes: { upwork: { text: LatencyCell; video: LatencyCell }; startups: { text: LatencyCell; video: LatencyCell } }; ok: boolean | null };
export type SpeedOut = { since: string; until: string; days: number; hunts: number; by_kind: Record<string, number>; targets: typeof TARGETS; stages: SpeedStage[]; apply_latency_minutes: ApplyLatency; at: string; ms?: number };

const ms = (t?: string | null) => (t ? Date.parse(t) : NaN);
const r1 = (x: number) => Math.round(x * 10) / 10;

/** The q-quantile of sorted numbers, linear between the two nearest ranks (q = 0.5 is the median). */
export function quantile(sorted: number[], q: number): number | null {
  if (!sorted.length) return null;
  const pos = (sorted.length - 1) * q, lo = Math.floor(pos), hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

/** Minutes from a to b, or null when either is missing or b is before a (a clock never runs backwards). */
function mins(a: string | null | undefined, b: string | null | undefined): number | null {
  const x = ms(a), y = ms(b);
  return Number.isFinite(x) && Number.isFinite(y) && y >= x ? (y - x) / 60000 : null;
}

/** The kind a hunt counts under: upwork or founder; anything else (a plain job post) is not on the panel. */
export function kindOf(h: any): "upwork" | "founder" | null {
  if (isStartup(h?.oneshot?.kind) || isStartup(h?.kind)) return "founder";
  if (h?.kind === "upwork" || h?.oneshot?.kind === "upwork") return "upwork";
  return null;
}

/** The stage times of one hunt row: { key -> { label, from, minutes, target } }. */
type One = { key: string; label: string; from: "post" | "take"; minutes: number; target: number | null; variant_id?: string; variant_name?: string | null };
export function stagesOf(h: any): One[] {
  const out: One[] = [];
  const posted = h.posted_at ?? null;
  const step = (k: string) => (h.timeline ?? []).find((s: any) => s.key === k) ?? {};
  const add = (key: string, label: string, from: "post" | "take", m: number | null, target: number | null, x: Partial<One> = {}) => { if (m != null) out.push({ key, label, from, minutes: m, target, ...x }); };

  add("resume", "Resume sent", "post", mins(posted, step("posted").text_at ?? null), TARGETS.resume);
  add("build", "Build ready", "post", mins(posted, step("built").at ?? null), null);

  // every catalogue variant's first ready version
  const first = new Map<string, { at: string; name: string | null }>();
  for (const v of h.oneshot?.versions ?? []) {
    if (!v?.rendered_at) continue;
    const id = v.variant_id || "not-recorded", cur = first.get(id);
    if (!cur || ms(v.rendered_at) < ms(cur.at)) first.set(id, { at: v.rendered_at, name: v.variant_name ?? null });
  }
  const ais = [...first].filter(([id]) => /^AUTO-/.test(id)).map(([, v]) => v.at).sort((a, b) => ms(a) - ms(b));
  if (ais.length) add("ai_vsl", "AI VSL ready (first AI look)", "post", mins(posted, ais[0]), TARGETS.ai_vsl);
  for (const [id, v] of first) {
    const ai = /^AUTO-/.test(id);
    add("vsl:" + id, "VSL ready: " + (v.name ? v.name + " (" + id + ")" : id === "not-recorded" ? "variant not recorded" : id), "post", mins(posted, v.at), ai ? TARGETS.ai_vsl : null,
      id === "not-recorded" ? {} : { variant_id: id, variant_name: v.name });
  }

  const stages: any[] = h.build?.stages ?? [];
  // the Recorded step also marks an AI render (auto_intro is not set on those), so it only stands in for the take on a job the owner voiced or claimed
  const up = stages.find(g => g.stage === "upload" && g.at), upStart = up ? new Date(Date.parse(up.at) - 1000 * (up.seconds ?? 0)).toISOString() : null;
  const owner = h.oneshot?.voice === OWNER || h.claim?.claimed === true || h.ident?.voice === OWNER;
  const takeAt = stages.find(g => g.stage === "take_end")?.at ?? upStart ?? (owner && step("recorded").at && !step("recorded").auto_intro ? step("recorded").at : null);
  add("take", `${tenantConfig(OWNER).name?.split(" ")[0] ?? "Owner"} take`, "post", mins(posted, takeAt), null);
  if (takeAt) {
    const after = stages.filter(g => ms(g.at) >= ms(takeAt));
    const done = after.find(g => g.stage === "check" && g.ok !== false)?.at ?? after.find(g => g.stage === "send" && g.ok !== false)?.at ?? null;
    add("finished", "Finished (after take)", "take", mins(takeAt, done), TARGETS.take_finished);
    add("finished_post", "Finished (from post)", "post", mins(posted, done), null);
  }
  return out;
}

/** Minutes from the post to the hunt's first finished video (the earliest rendered version of any variant), or null. */
export function firstVideoMin(h: any): number | null {
  let best: number | null = null;
  for (const v of h.oneshot?.versions ?? []) { const m = mins(h.posted_at ?? null, v?.rendered_at ?? null); if (m != null && (best == null || m < best)) best = m; }
  return best;
}

function cell(xs: number[], target: number): LatencyCell {
  const sorted = xs.slice().sort((a, b) => a - b), med = quantile(sorted, 0.5);
  return { n: sorted.length, median_min: med == null ? null : r1(med), target_min: target, ok: med == null ? null : med < target };
}

/** apply_latency_minutes: median post -> text and post -> video per lane over the hunts posted in the window. */
export function applyLatencyOf(inWin: any[], days: number): ApplyLatency {
  const t: Record<string, number[]> = { upwork: [], founder: [] }, v: Record<string, number[]> = { upwork: [], founder: [] };
  for (const h of inWin) {
    const k = kindOf(h)!;
    const text = mins(h.posted_at ?? null, ((h.timeline ?? []).find((s: any) => s.key === "posted") ?? {}).text_at ?? null), vid = firstVideoMin(h);
    if (text != null) t[k].push(text);
    if (vid != null) v[k].push(vid);
  }
  const lane = (k: string) => ({ text: cell(t[k], TARGETS.resume), video: cell(v[k], TARGETS.ai_vsl) });
  const lanes = { upwork: lane("upwork"), startups: lane("founder") };
  const oks = [lanes.upwork.text.ok, lanes.upwork.video.ok, lanes.startups.text.ok, lanes.startups.video.ok];
  return { days, lanes, ok: oks.some(x => x == null) ? null : oks.every(Boolean) };
}

/** The fixed order of the panel; the per-variant VSL rows sit between Build ready and the owner take, AI looks first. */
const ORDER = ["resume", "build", "ai_vsl", "vsl:", "take", "finished", "finished_post"];
const rank = (k: string) => { const i = ORDER.findIndex(o => o.endsWith(":") ? k.startsWith(o) : k === o); return i < 0 ? ORDER.length : i; };

/** Median and p90 per stage over the hunts posted in the window, against the targets. `now` is a parameter so tests replay time. */
export function speedOf(rows: any[], now: number, days = WINDOW_DAYS): SpeedOut {
  const since = now - days * 864e5;
  const inWin = rows.filter(h => kindOf(h) && ms(h.posted_at) >= since && ms(h.posted_at) <= now);
  const by_kind: Record<string, number> = {};
  const acc = new Map<string, { label: string; from: "post" | "take"; target: number | null; xs: number[]; variant_id?: string; variant_name?: string | null }>();
  for (const h of inWin) {
    const k = kindOf(h)!; by_kind[k] = (by_kind[k] ?? 0) + 1;
    for (const s of stagesOf(h)) {
      const a = acc.get(s.key) ?? { label: s.label, from: s.from, target: s.target, xs: [], ...(s.variant_id ? { variant_id: s.variant_id, variant_name: s.variant_name ?? null } : {}) };
      a.xs.push(s.minutes); acc.set(s.key, a);
    }
  }
  // the targeted stages are always on the panel, even with no hunt yet, so the gap is never silently missing
  for (const [key, label, from, target] of [["resume", "Resume sent", "post", TARGETS.resume], ["build", "Build ready", "post", null], ["ai_vsl", "AI VSL ready (first AI look)", "post", TARGETS.ai_vsl], ["take", `${tenantConfig(OWNER).name?.split(" ")[0] ?? "Owner"} take`, "post", null],
    ["finished", "Finished (after take)", "take", TARGETS.take_finished]] as const)
    if (!acc.has(key)) acc.set(key, { label, from, target, xs: [] });

  const stages: SpeedStage[] = [...acc.entries()].map(([key, a]) => {
    const xs = a.xs.slice().sort((x, y) => x - y), med = quantile(xs, 0.5), p90 = quantile(xs, 0.9);
    return { key, label: a.label, from: a.from, n: xs.length, median_min: med == null ? null : r1(med), p90_min: p90 == null ? null : r1(p90), target_min: a.target,
      gap_min: a.target != null && med != null ? r1(med - a.target) : null, gap_p90_min: a.target != null && p90 != null ? r1(p90 - a.target) : null,
      over: a.target != null ? xs.filter(x => x > a.target!).length : 0, ...(a.variant_id ? { variant_id: a.variant_id, variant_name: a.variant_name ?? null } : {}) };
  }).sort((x, y) => rank(x.key) - rank(y.key) || (/^vsl:AUTO-/.test(y.key) ? 1 : 0) - (/^vsl:AUTO-/.test(x.key) ? 1 : 0) || x.key.localeCompare(y.key));
  const iso = (t: number) => new Date(t).toISOString().replace(/\.\d{3}Z$/, "Z");
  return { since: iso(since), until: iso(now), days, hunts: inWin.length, by_kind, targets: TARGETS, stages, apply_latency_minutes: applyLatencyOf(inWin, days), at: iso(now) };
}

let cache: { ws: string; done: number; out: SpeedOut } | null = null;
/** GET /api/v2/speed: the panel over the last 7 days. The build reads every hunt row of the week (seconds), so an answer under a minute old is served as is. */
export async function speed(ws: string, now = Date.now()): Promise<SpeedOut> {
  if (cache && cache.ws === ws && now - cache.done < 60_000) return cache.out;
  const t0 = Date.now();
  const lights = (await selectHunts(ws, { posted: "week" })).filter(r => r.type === "upwork" || isStartup(r.type));
  const rows: any[] = [];
  for (let i = 0; i < lights.length; i += 25) rows.push(...await v2Rows(ws, lights.slice(i, i + 25)));
  const out = { ...speedOf(rows, now), ms: Date.now() - t0 };
  cache = { ws, done: Date.now(), out };
  return out;
}
