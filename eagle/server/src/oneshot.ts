// The one-shot job's store as Eagle Eye reads it (fleet#2097; migration 0030): the derived status, the stages the pipeline ran (host, compute provider, model, usd, start and end),
// and every version with its catalogue variant and the owner's note. Written by oneshot/engine/store.py; read here with one batched query per page, never a file.
import { rewriteDemoHost } from "./demo_url.ts";
import { withWorkspace } from "./db.ts";
import { OWNER } from "./owner.ts";
import { isStartup } from "./lane_names.ts";   // fleet-brdqs: the startup lane under either name

const iso = (d: any) => d ? new Date(d).toISOString().replace(/\.\d{3}Z$/, "Z") : null;

export type OneshotStage = { stage: string; attempt: number; at: string | null; started_at: string | null; seconds: number | null; ok: boolean; status: string; reason: string | null;
  host: string | null; compute: string | null; model: string | null; usd: number | null };
export type OneshotVersion = { n: number; variant_id: string | null; variant_name: string | null; look: string | null; rendered_at: string | null; note: string | null; note_by: string | null; noted_at: string | null; variant_version?: number | null; video?: string | null; voice?: string };
/** UTO-16974 cause 5: the letter text from the job record's bid_letter lines (null when absent). */
export const draftLetter = (lines: any): string | null => Array.isArray(lines) ? (lines.map((r: any) => typeof r?.text === "string" ? r.text : "").filter(Boolean).join("\n").trim() || null) : null;
export type OneshotRow = { slug: string; kind: string; status: string; ready_at: string | null; sent_at: string | null; stopped_at: string | null; stop_reason: string | null; draft_letter?: string | null;   // UTO-16974: the composed bid letter of a job not yet sent (job record bid_letter.lines)
  variant_id: string | null; variant_name: string | null; voice: string; versions: OneshotVersion[]; stages: OneshotStage[];
  /** The version a hunt opens on (ADR 0029 item 3): the owner's recorded VSL only; null otherwise (no AI render is ever the default, UTO-7864). */
  default_version: number | null;
  /** The hunt's ONE Auto version (UTO-7704, the owner 12-05): the gold orb plus the exact script he will say. Nothing is rendered; null before the build is ready. */
  auto: { label: string; variant: string; script: string; at: string | null } | null };

/** The voice badge of a job (the owner 12-01 ~19:50 ET, steps 26/28): the job record's own `voice` field, else the variant row's voice from the catalogue. "owner" = Recorded by the owner, "ai" = AI voice. */
export const voiceOf = (job: string | null | undefined, variant: string | null | undefined): string =>
  job === OWNER || job === "ai" ? job : variant === OWNER || variant === `${OWNER}_reused` ? OWNER : "ai";

/** A real the owner take (UTO-7849): a claim that recorded, a sent/hub take file that is not an auto intro, or a take stage with a take id. A catalogue voice of "owner" on an AUTO-* render is NOT a take. */
export const hasOwnerTake = (claim: { recorded?: boolean } | null | undefined, video: { file?: string | null; auto_intro?: boolean } | null | undefined, stages: any[] | null | undefined): boolean =>
  !!claim?.recorded || !!(video?.file && !video.auto_intro) || (stages ?? []).some(g => g?.stage === "take_end" || g?.take || g?.take_id);
/** An auto render with no take behind it: the job's variant is AUTO-* (or the hunt is claimed but not yet recorded). It reads AI voice / Building, never Recorded by the owner. */
export const isAutoRender = (one: { variant_id?: string | null; versions?: { variant_id?: string | null }[] } | null | undefined, claim: { claimed?: boolean; slug?: string } | null | undefined, take: boolean): boolean => {
  if (take) return false;
  const vid = one?.versions?.length ? one.versions[one.versions.length - 1].variant_id : one?.variant_id;
  return !!claim || String(vid ?? "").startsWith("AUTO-");
};

/** The AI circle look: the default when the owner has recorded nothing for the hunt. */
export const AI_CIRCLE = "AUTO-CIRCLE-SUB-DEMO";
/** The default version of a hunt (the owner, ADR 0029 item 3): the newest version the owner recorded (a owner-voiced variant), else the newest in the AI circle look,
 *  else the newest that has a video. Only versions with a video count; null when none has one. */
export function defaultVersion(versions: Pick<OneshotVersion, "n" | "variant_id" | "video" | "voice">[]): number | null {
  const V = versions.filter(v => v.video).sort((a, b) => b.n - a.n);
  return V.find(v => v.voice === OWNER && !/^AUTO-/.test(v.variant_id ?? ""))?.n ?? null;   // an AUTO-* render reads voice owner from the catalog since UTO-7704 (12-05: 4614 still opened on its old AI render): only a real take is the default   // UTO-7864 (the owner 12-05 "no AI version"): an AI render is never the default; no take means the Auto version (orb + script) shows
}

/** The one-shot rows of these hunts, keyed by hunt id. A hunt with no job record is absent. */
export async function oneshotFor(ws: string, ids: string[]): Promise<Map<string, OneshotRow>> {
  const out = new Map<string, OneshotRow>();
  if (!ids.length) return out;
  return withWorkspace(ws, async tx => {
    const jobs = (await tx.query(`select v.slug, v.kind, v.lead_id, v.status, v.ready_at, v.sent_at, v.stopped_at, v.stop_reason, v.latest_variant_id, va.name as variant_name,
        oj.doc->>'voice' as job_voice, oj.doc->'bid_letter'->'lines' as bid_lines, oj.doc->'auto_version' as auto_version, va.doc->>'voice' as variant_voice
        from oneshot_review_view v left join variants va on va.id = v.latest_variant_id left join oneshot_jobs oj on oj.slug = v.slug where v.lead_id = any($1::uuid[])`, [ids])).rows;
    if (!jobs.length) return out;
    const slugs = jobs.map(j => j.slug);
    const st = (await tx.query(`select job_slug, attempt, stage, started_at, ended_at, status, host, compute, model, usd::float8 as usd,
        extract(epoch from (ended_at - started_at))::float8 as seconds from oneshot_stages where job_slug = any($1::text[]) order by coalesce(ended_at, started_at), stage`, [slugs])).rows;
    const vs = (await tx.query(`select v.job_slug, v.n, v.variant_id, va.name as variant_name, va.doc->>'voice' as variant_voice, v.look, v.rendered_at, v.note, v.note_by, v.noted_at, v.variant_version, (v.mp4_uri is not null) as has_video
        from oneshot_versions v left join variants va on va.id = v.variant_id where v.job_slug = any($1::text[]) order by v.n`, [slugs])).rows;
    for (const j of jobs) {
      const stages: OneshotStage[] = st.filter(s => s.job_slug === j.slug).map(s => ({ stage: s.stage, attempt: s.attempt, at: iso(s.ended_at ?? s.started_at), started_at: iso(s.started_at),
        seconds: s.seconds == null ? null : Math.max(0, Math.round(s.seconds)), ok: s.status !== "failed", status: s.status, reason: null, host: s.host, compute: s.compute, model: s.model, usd: s.usd }));
      if (j.stopped_at) stages.push({ stage: "stopped", attempt: 0, at: iso(j.stopped_at), started_at: null, seconds: null, ok: false, status: "failed", reason: j.stop_reason ?? null, host: null, compute: null, model: null, usd: null });
      const versions: OneshotVersion[] = vs.filter(v => v.job_slug === j.slug).map(v => ({ n: v.n, variant_id: v.variant_id, variant_name: v.variant_name, look: v.look, rendered_at: iso(v.rendered_at), note: v.note, note_by: v.note_by, noted_at: iso(v.noted_at), variant_version: v.variant_version ?? null, video: v.has_video ? "/api/v2/leads/" + j.lead_id + "/versions/" + v.n + "/video" : null, voice: voiceOf(null, v.variant_voice) }));
      out.set(j.lead_id, { slug: j.slug, kind: j.kind, status: j.status, ready_at: iso(j.ready_at), sent_at: iso(j.sent_at), stopped_at: iso(j.stopped_at), stop_reason: j.stop_reason ?? null, draft_letter: draftLetter(j.bid_lines),
        variant_id: j.latest_variant_id ?? null, variant_name: j.variant_name ?? null, voice: voiceOf(j.job_voice, j.variant_voice), stages,
        versions, default_version: defaultVersion(versions),
        auto: j.auto_version?.script ? { label: j.auto_version.label ?? "Auto", variant: j.auto_version.variant ?? "AUTO-ORB-3TAB", script: String(j.auto_version.script), at: j.auto_version.at ?? null } : null });
    }
    return out;
  });
}

/** The VSL build of a hunt from its stage rows (the shape feed.ts vslRun gives a take's stages), so the build card, the Jobs card and the activity read one record. */
export function runOf(o: OneshotRow) {
  const stages = o.stages.map(s => ({ stage: s.stage, at: s.at, seconds: s.seconds, ok: s.ok, reason: s.reason, host: s.host, compute: s.compute, model: s.model, usd: s.usd, attempt: s.attempt }))
    .sort((a, b) => String(a.at).localeCompare(String(b.at)));
  return { take: o.slug, stages, ready_min: null };
}

/** Type comes from the job's kind, never from the hunt row alone: a founder job post whose package exists reads as kind "job", not "founder" (feed.ts founder flag), and was labeled Upwork. */
/** What names a video (the owner 12-01 ~18:55 ET): job id, job title, one-shot type, variant (id + plain name), version, post-to-video minutes. One shape for the review queue, the hunt page and the phone player. */
export type Ident = { job_id: string | null; title: string; type: string; mode: "auto" | "recorded" | "claimed" | null; variant_id: string | null; variant_name: string | null; voice: string; version: number | null; minutes: number | null };
export function identOf(h: { kind?: string; job_id?: string | null; title?: string | null }, one: OneshotRow | null, claimed: boolean, minutes: number | null, version?: number | null): Ident {
  const lv = (version != null ? one?.versions?.find(v => v.n === version) : null) ?? (one?.versions?.length ? one.versions[one.versions.length - 1] : null), vid = lv?.variant_id ?? one?.variant_id ?? null;
  const fam = vid ? String(vid).split("-")[0] : "";
  const mode = claimed ? "claimed" : fam === "AUTO" ? "auto" : fam ? "recorded" : null;
  return { job_id: h.job_id ?? null, title: h.title || "(no title)", type: h.kind === "upwork" && !isStartup(one?.kind) ? "Upwork Build" : "FOR page build", mode, variant_id: vid,
    variant_name: lv?.variant_name ?? one?.variant_name ?? null, voice: claimed ? OWNER : one?.voice ?? "ai", version: version ?? lv?.n ?? null, minutes };
}

/** The mp4 of one version of a hunt's one-shot job (oneshot_versions.mp4_uri), only from the packages root; null when there is none. */
export async function versionMp4(ws: string, leadId: string, n: number): Promise<string | null> {
  const root = (process.env.ONESHOT_PKG_ROOT || "/var/lib/eagle-eye/packages") + "/";
  const r = await withWorkspace(ws, async tx => (await tx.query(`select v.mp4_uri from oneshot_versions v join oneshot_jobs oj on oj.slug = v.job_slug where oj.lead_id = $1::uuid and v.n = $2`, [leadId, n])).rows[0]);
  const f: string | undefined = r?.mp4_uri;
  return f && f.startsWith(root) && !f.includes("..") && f.endsWith(".mp4") ? f : null;
}

/** UTO-10776 (the owner 12-08 23:45/23:50: "I don't want it blocking anything"): the OPTIONAL teardown list. Every one-shot that is Ready or Sent with no video version, newest post first:
 *  the jobs he may record a teardown for when he chooses to. Read only, never a status, never a gate: nothing waits on a row being here or leaving it. */
export type TeardownRow = { slug: string; kind: string; status: string; lead_id: string; posted_at: string | null; sent_at: string | null; title: string | null; company: string | null; demo_url: string | null };
export async function teardownList(ws: string, limit = 100): Promise<TeardownRow[]> {
  return withWorkspace(ws, async tx => (await tx.query(`select v.slug, v.kind, v.status, v.lead_id, v.posted_at, v.sent_at, oj.doc->>'title' as title, oj.doc->>'company' as company, oj.doc->>'demo_url' as demo_url
      from oneshot_review_view v join oneshot_jobs oj on oj.slug = v.slug
      where v.status in ('ready', 'sent') and v.versions = 0 and coalesce(oj.doc->>'full_mp4', '') = '' order by v.posted_at desc nulls last limit $1`, [Math.min(Math.max(limit, 1), 500)])).rows
    .map(r => ({ ...r, demo_url: rewriteDemoHost(r.demo_url), posted_at: iso(r.posted_at), sent_at: iso(r.sent_at) })));
}
