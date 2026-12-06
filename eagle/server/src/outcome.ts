// The hunt row's real outcome (the owner 12-04: "I just want to see it in Eagle Eye"): submitted / sent / replied, and the resume that went with it.
// The sources of truth are the senders' own records, never a hunter's copy:
//   applications.db   application_timing (every ATS application: status, submitted_at) + resume_ab (the resume variant, its PDF hash, submit_state)
//   upwork-send.jsonl the Upwork sender's log (one line per proposal sent)
//   touches / proposal_tracker / replies   Eagle Eye's own send and reply tables
// syncOutcomes() writes them back onto hunt_items (stage moves forward only: new -> sent -> replied; details.application gets the DB's state and the
// resume), so the list, the state filter and the week counts read the same numbers the DB has. It runs in the worker every 5 minutes (worker.ts).
// outcomeOf() is what one v2 row carries: its status chip and the resume (variant + a PDF link served read-only by the Eagle Eye UI, /api/resume/pdf/<hash>).
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { asOwner, withWorkspace } from "./db.ts";
import { OWNER } from "./owner.ts";

const FOUNDER = process.env.EAGLE_FOUNDER_STATE || "/var/lib/fleet-oneshot/state/founder";
export const APPS_DB = process.env.EAGLE_APPLICATIONS_DB || join(FOUNDER, "applications.db");
export const RESUME_PDF_DIR = process.env.EAGLE_RESUME_PDF_DIR || join(FOUNDER, "resumes-sent", "pdf");
export const UPWORK_SEND_LOG = process.env.EAGLE_UPWORK_SEND_LOG || "/var/lib/fleet-oneshot/state/upwork-send.jsonl";

export type AppRec = { url: string; state: string | null; submitted: boolean; submitted_at: string | null; resume_variant: string | null; resume_assigned: string | null;
  resume_sha256: string | null; resume_pdf: string | null };

/** applications.db -> one record per posting URL (a URL applied to twice counts once; submitted wins). Read-only. */
export async function readApplications(db = APPS_DB, pdfDir = RESUME_PDF_DIR): Promise<AppRec[]> {
  if (!existsSync(db)) return [];
  const { DatabaseSync } = await import("node:sqlite");
  const c = new DatabaseSync(db, { readOnly: true });
  try {
    const cols = (t: string) => new Set((c.prepare(`pragma table_info(${t})`).all() as any[]).map(r => r.name));
    const at = cols("application_timing"), ab = cols("resume_ab");
    const timing = at.size ? c.prepare(`select url, status, submitted_at${at.has("result") ? ", result" : ", null as result"} from application_timing where url is not null`).all() as any[] : [];
    const rab = ab.size ? c.prepare("select url, sent, assigned, sha256, submit_state, submitted_at from resume_ab where url is not null").all() as any[] : [];
    const R = new Map(rab.map(r => [String(r.url), r]));
    const out = new Map<string, AppRec>();
    const put = (url: string, state: string | null, subAt: string | null, variant: string | null) => {
      const r = R.get(url), sha = r?.sha256 ? String(r.sha256) : null, short = sha ? sha.slice(0, 12) : null;
      const submitted = state === "submitted" || r?.submit_state === "submitted";
      const prev = out.get(url);
      if (prev && prev.submitted && !submitted) return;
      out.set(url, { url, state: submitted ? "submitted" : state ?? r?.submit_state ?? null, submitted, submitted_at: subAt ?? r?.submitted_at ?? prev?.submitted_at ?? null,
        resume_variant: r?.sent ?? variant ?? prev?.resume_variant ?? null, resume_assigned: r?.assigned ?? prev?.resume_assigned ?? null, resume_sha256: sha ?? prev?.resume_sha256 ?? null,
        resume_pdf: short && /^[0-9a-f]{12}$/.test(short) && existsSync(join(pdfDir, short + ".pdf")) ? short : prev?.resume_pdf ?? null });
    };
    for (const t of timing) {
      let v: string | null = null;
      try { v = t.result ? JSON.parse(t.result)?.resume_variant ?? null : null; } catch { v = null; }
      put(String(t.url), t.status ?? null, t.status === "submitted" ? t.submitted_at ?? null : null, v);
    }
    for (const r of rab) if (!out.has(String(r.url))) put(String(r.url), r.submit_state ?? null, r.submit_state === "submitted" ? r.submitted_at ?? null : null, null);
    return [...out.values()];
  } finally { c.close(); }
}

/** upwork-send.jsonl -> the slugs of proposals that really went (sent: true). */
export function readUpworkSends(path = UPWORK_SEND_LOG): string[] {
  let txt = ""; try { txt = readFileSync(path, "utf8"); } catch { return []; }
  const out = new Set<string>();
  for (const l of txt.split("\n")) { try { const j = JSON.parse(l); if (j?.sent === true && typeof j.slug === "string") out.add(j.slug); } catch { /* a torn line */ } }
  return [...out];
}

const FWD_SENT = "('new','qualified','one_shot')", FWD_REPLIED = "('new','qualified','one_shot','sent')";

/** Write the senders' truth onto the hunt rows of one workspace (default `owner`). Idempotent: a row already right is not touched. */
export async function syncOutcomes(o: { workspace?: string; apps?: AppRec[]; upworkSlugs?: string[]; dry?: boolean } = {}) {
  const apps = o.apps ?? await readApplications(), slugs = o.upworkSlugs ?? readUpworkSends();
  class Dry { constructor(public out: any) {} }
  return asOwner(async tx => {
    const ws = (await tx.query("select id from workspaces where slug = $1", [o.workspace ?? OWNER])).rows[0]?.id;
    if (!ws) return { workspace: null };
    const n = (r: any) => r.rowCount ?? 0;
    // 0. a submit stamp that overwrote the post time (application_send / cold_apps_hand sent signalAt = the submit time until 12-04): the job post's own time back
    const posted = n(await tx.query(`update hunt_items i set signal_at = j.posted_at from job_posts j
        where j.item_id = i.id and i.workspace_id = $1 and i.deleted_at is null and j.posted_at < i.signal_at
          and i.signal_at = case when i.details->'application'->>'submitted_at' ~ '^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}Z$' then (i.details->'application'->>'submitted_at')::timestamptz end`, [ws]));
    // 1. the application record (state, submit time, resume) onto each founder / cold_apps row of that posting; a submitted one moves to sent
    const app = n(await tx.query(`with a as (select x.url, jsonb_strip_nulls(jsonb_build_object('state', x.state, 'submitted', x.submitted, 'submitted_at', x.submitted_at,
          'resume_variant', x.resume_variant, 'resume_assigned', x.resume_assigned, 'resume_sha256', x.resume_sha256, 'resume_pdf', x.resume_pdf, 'source', 'applications.db')) as app, x.submitted
        from jsonb_to_recordset($2::jsonb) as x(url text, state text, submitted boolean, submitted_at text, resume_variant text, resume_assigned text, resume_sha256 text, resume_pdf text)),
      m as (select i.id, case when coalesce(i.details->'application'->>'submitted', 'false') = 'true' and not a.submitted
          then a.app - 'state' - 'submitted' - 'submitted_at' else a.app end as app, a.submitted
        from hunt_items i join a on a.url = i.external_id
        where i.workspace_id = $1 and i.hunt_type in ('founder','cold_apps') and i.deleted_at is null)
      update hunt_items i set details = jsonb_set(i.details, '{application}', coalesce(i.details->'application', '{}'::jsonb) || m.app),
          stage = case when m.submitted and i.stage in ${FWD_SENT} then 'sent' else i.stage end
        from m where i.id = m.id and ((coalesce(i.details->'application', '{}'::jsonb) || m.app) is distinct from i.details->'application' or (m.submitted and i.stage in ${FWD_SENT}))`,
      [ws, JSON.stringify(apps)]));
    // 2. every other send the senders recorded: a stamped submit, a sent touch, a tracked Upwork proposal, a line in the Upwork send log
    const sent = n(await tx.query(`update hunt_items i set stage = 'sent' where i.workspace_id = $1 and i.deleted_at is null and i.stage in ${FWD_SENT} and (
        i.details->'application'->>'submitted' = 'true'
        or exists (select 1 from touches t where t.item_id = i.id and t.status = 'sent')
        or exists (select 1 from proposal_tracker p where p.item_id = i.id and p.sent_at is not null)
        or (i.hunt_type = 'upwork' and (i.details->>'slug' = any($2::text[]) or exists (select 1 from oneshot_jobs oj where oj.hunt_id = i.id and oj.slug = any($2::text[])))))`, [ws, slugs]));
    // 3. a reply on record moves it to replied
    const replied = n(await tx.query(`update hunt_items i set stage = 'replied' where i.workspace_id = $1 and i.deleted_at is null and i.stage in ${FWD_REPLIED} and (
        i.reply_status in ('replied','booked','won') or exists (select 1 from replies r where r.item_id = i.id))`, [ws]));
    const out = { workspace: ws, apps: apps.length, submitted: apps.filter(a => a.submitted).length, upwork_sends: slugs.length, rows: { posted, application: app, sent, replied } };
    if (o.dry) throw new Dry(out);   // asOwner rolls the transaction back
    return out;
  }).catch(e => { if (e instanceof Dry) return { dry: true, ...e.out }; throw e; });
}

export type Outcome = { key: "replied" | "sent" | "submitted" | "applying" | "new"; label: string; at: string | null; detail: string | null;
  resume: { variant: string | null; assigned: string | null; pdf: string | null } | null };
const APP_LABEL: Record<string, string> = { blocked: "Apply blocked", needs_answers: "Needs answers", unfilled: "Form unfilled", skipped: "Skipped", duplicate: "Duplicate", detected: "Detected", error: "Apply error" };

/** One hunt row's outcome from its stored stage, reply status and application record (the fields syncOutcomes writes). */
export function outcomeOf(r: { stage?: string | null; reply_status?: string | null; app?: any; sent_at?: string | null; hunt_type?: string | null }): Outcome {
  const a = r.app && typeof r.app === "object" ? r.app : null;
  const pdf = a?.resume_pdf && /^[0-9a-f]{12}$/.test(a.resume_pdf) ? "/api/resume/pdf/" + a.resume_pdf : null;
  const resume = a && (a.resume_variant || pdf) ? { variant: a.resume_variant ?? null, assigned: a.resume_assigned ?? null, pdf } : null;
  const submitted = a?.submitted === true || a?.submitted === "true";
  if (r.stage === "replied" || ["replied", "booked", "won"].includes(r.reply_status ?? "")) return { key: "replied", label: "Replied", at: null, detail: null, resume };
  if (submitted) return { key: "submitted", label: "Submitted", at: a.submitted_at ?? null, detail: a.confirmation_url ?? null, resume };
  // an Upwork proposal (text, or text + VSL): "Proposal sent"; the state chip keeps L-12's Sent for the VSL send alone
  if (r.stage === "sent") return { key: "sent", label: r.hunt_type === "upwork" ? "Proposal sent" : "Sent", at: r.sent_at ?? null, detail: null, resume };
  if (a?.state && typeof a.state === "string") return { key: "applying", label: APP_LABEL[a.state] ?? a.state.slice(0, 40), at: null, detail: a.detail ?? null, resume };
  return { key: "new", label: "New", at: null, detail: null, resume };
}

/** The outcome of each of these rows (one query), keyed by id. */
export async function outcomesFor(ws: string, ids: string[]): Promise<Map<string, Outcome>> {
  if (!ids.length) return new Map();
  const rows = await withWorkspace(ws, async tx => (await tx.query(`select i.id, i.hunt_type, i.stage, i.reply_status, i.details->'application' as app,
      (select min(t.sent_at) from touches t where t.item_id = i.id and t.status = 'sent') as touch_at,
      (select max(p.sent_at) from proposal_tracker p where p.item_id = i.id and p.sent_at is not null) as trk_at
    from hunt_items i where i.id = any($1::uuid[])`, [ids])).rows).catch(() => [] as any[]);
  const iso = (d: any) => d ? new Date(d).toISOString().replace(/\.\d{3}Z$/, "Z") : null;
  return new Map(rows.map((r: any) => [r.id, outcomeOf({ stage: r.stage, reply_status: r.reply_status, app: r.app, sent_at: iso(r.trk_at) ?? iso(r.touch_at), hunt_type: r.hunt_type })]));
}

// tsx src/outcome.ts [--dry]: one sync by hand (--dry: count what would change, write nothing)
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  syncOutcomes({ dry: process.argv.includes("--dry") }).then(r => { console.log(JSON.stringify(r)); process.exit(0); }, e => { console.error(e); process.exit(1); });
}
