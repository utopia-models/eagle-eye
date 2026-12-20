// The hunt row's real outcome (the owner 12-04: "I just want to see it in Eagle Eye"): submitted / sent / replied, and the resume that went with it.
// The sources of truth are the senders' own records, never a hunter's copy:
//   applications.db   application_timing (every ATS application: status, submitted_at) + resume_ab (the resume variant, its PDF hash, submit_state)
//   upwork-send.jsonl the Upwork sender's log (one line per proposal sent)
//   touches / proposal_tracker / replies   Eagle Eye's own send and reply tables
// syncOutcomes() writes them back onto leads (stage moves forward only: new -> sent -> replied; details.application gets the DB's state and the
// resume), so the list, the state filter and the week counts read the same numbers the DB has. It runs in the worker every 5 minutes (worker.ts).
// outcomeOf() is what one v2 row carries: its status chip and the resume (variant + a PDF link served read-only by the Eagle Eye UI, /api/resume/pdf/<hash>).
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { asOwner, withWorkspace } from "./db.ts";
import { OWNER } from "./owner.ts";

const FOUNDER = process.env.EAGLE_FOUNDER_STATE || "/var/lib/eagle-eye/state/founder";
export const APPS_DB = process.env.EAGLE_APPLICATIONS_DB || join(FOUNDER, "applications.db");
export const RESUME_PDF_DIR = process.env.EAGLE_RESUME_PDF_DIR || join(FOUNDER, "resumes-sent", "pdf");
export const UPWORK_SEND_LOG = process.env.EAGLE_UPWORK_SEND_LOG || "/var/lib/eagle-eye/state/upwork-send.jsonl";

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
    const posted = n(await tx.query(`update leads i set signal_at = j.posted_at from job_posts j
        where j.item_id = i.id and i.workspace_id = $1 and i.deleted_at is null and j.posted_at < i.signal_at
          and i.signal_at = case when i.details->'application'->>'submitted_at' ~ '^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}Z$' then (i.details->'application'->>'submitted_at')::timestamptz end`, [ws]));
    // 1. the application record (state, submit time, resume) onto each founder / cold_apps row of that posting; the stage is untouched: an application is its own state (details.application, outcomeOf `submitted`), never stage sent
    const app = n(await tx.query(`with a as (select x.url, jsonb_strip_nulls(jsonb_build_object('state', x.state, 'submitted', x.submitted, 'submitted_at', x.submitted_at,
          'resume_variant', x.resume_variant, 'resume_assigned', x.resume_assigned, 'resume_sha256', x.resume_sha256, 'resume_pdf', x.resume_pdf, 'url', x.url, 'source', 'applications.db')) as app, x.submitted, x.submitted_at
        from jsonb_to_recordset($2::jsonb) as x(url text, state text, submitted boolean, submitted_at text, resume_variant text, resume_assigned text, resume_sha256 text, resume_pdf text)),
      -- the owner 12-13 (420491 showed a sibling posting's submit, 730626 an August posting's): ONE record per lead, chosen in a fixed order: a submit beats none,
      -- the lead's own posting beats a merged role (0074), then the newest submit. Before this, every match updated the row and an arbitrary one won.
      m as (select distinct on (i.id) i.id, case when coalesce(i.details->'application'->>'submitted', 'false') = 'true' and not a.submitted
          then a.app - 'state' - 'submitted' - 'submitted_at' - 'url' else a.app end as app, a.submitted
        from leads i join a on a.url = i.external_id or (a.submitted and i.details->'roles' @> jsonb_build_array(jsonb_build_object('external_id', a.url)))   -- a merged role's submit lands on its lead (0074)
        where i.workspace_id = $1 and i.lead_source in ('founder','cold_apps') and i.deleted_at is null
        order by i.id, a.submitted desc, (a.url = i.external_id) desc, a.submitted_at desc nulls last)
      update leads i set details = jsonb_set(i.details, '{application}', coalesce(i.details->'application', '{}'::jsonb) || m.app),
          stage = i.stage
        from m where i.id = m.id and (coalesce(i.details->'application', '{}'::jsonb) || m.app) is distinct from i.details->'application'`,
      [ws, JSON.stringify(apps)]));
    // 2. every other send the senders recorded (stage sent = an email, or an Upwork proposal, went out; an ATS application never sets it, 12-12): a sent email touch, a tracked Upwork proposal, a line in the Upwork send log
    const sent = n(await tx.query(`update leads i set stage = 'sent' where i.workspace_id = $1 and i.deleted_at is null and i.stage in ${FWD_SENT} and (
        exists (select 1 from touches t where t.item_id = i.id and t.status = 'sent' and t.channel in ('email', 'upwork'))
        or exists (select 1 from proposal_tracker p where p.item_id = i.id and p.sent_at is not null)
        or (i.lead_source = 'upwork' and (i.details->>'slug' = any($2::text[]) or exists (select 1 from oneshot_jobs oj where oj.lead_id = i.id and oj.slug = any($2::text[])))))`, [ws, slugs]));
    // 3. a reply on record moves it to replied
    const replied = n(await tx.query(`update leads i set stage = 'replied' where i.workspace_id = $1 and i.deleted_at is null and i.stage in ${FWD_REPLIED} and (
        i.reply_status in ('replied','booked','won') or exists (select 1 from replies r where r.item_id = i.id))`, [ws]));
    const out = { workspace: ws, apps: apps.length, submitted: apps.filter(a => a.submitted).length, upwork_sends: slugs.length, rows: { posted, application: app, sent, replied } };
    if (o.dry) throw new Dry(out);   // asOwner rolls the transaction back
    return out;
  }).catch(e => { if (e instanceof Dry) return { dry: true, ...e.out }; throw e; });
}

/** One application's own record, for the hunt detail page (UTO-10735): state, confirm state, submit time, resume and the screening answers entered (answers_json, label -> value). */
export async function applicationDetail(url: string | null, db = APPS_DB): Promise<{ state: string | null; submitted: boolean; confirm_state: string | null; submitted_at: string | null; resume_variant: string | null; resume: { variant: string | null; pdf: string | null; file: string | null; sha12: string | null } | null; answers: [string, string][] } | null> {
  if (!url || !existsSync(db)) return null;
  const { DatabaseSync } = await import("node:sqlite");
  const c = new DatabaseSync(db, { readOnly: true });
  try {
    const cols = new Set((c.prepare("pragma table_info(application_timing)").all() as any[]).map(r => r.name));
    if (!cols.size) return null;
    const pick = (n: string) => cols.has(n) ? n : "null as " + n;
    const r = c.prepare(`select status, submitted_at, ${pick("result")}, ${pick("answers_json")}, ${pick("confirm_state")} from application_timing where url = ? order by (status = 'submitted') desc limit 1`).get(url) as any;
    if (!r) return null;
    let variant: string | null = null, answers: [string, string][] = [];
    try { variant = r.result ? JSON.parse(r.result)?.resume_variant ?? null : null; } catch { variant = null; }
    try { const a = r.answers_json ? JSON.parse(r.answers_json) : null; answers = a && typeof a === "object" ? Object.entries(a).map(([k, v]) => [String(k), typeof v === "string" ? v : JSON.stringify(v)] as [string, string]) : []; } catch { answers = []; }
    // the resume this application attached (resume_ab, one row per posting url; written by oneshot/founder/resume_ab.prepare at submit): variant + the exact PDF by sha. Not recorded stays null, never a guess.
    let resume: { variant: string | null; pdf: string | null; file: string | null; sha12: string | null } | null = null;
    try {
      const ab = c.prepare("select sent, sha256, pdf from resume_ab where url = ?").get(url) as any;
      if (ab) {
        const sha12 = ab.sha256 && /^[0-9a-f]{64}$/.test(String(ab.sha256)) ? String(ab.sha256).slice(0, 12) : null;
        resume = { variant: ab.sent ?? variant ?? null, pdf: sha12 && existsSync(join(RESUME_PDF_DIR, sha12 + ".pdf")) ? "/api/resume/pdf/" + sha12 : null, file: ab.pdf ? String(ab.pdf).split("/").pop() ?? null : null, sha12 };
        if (!variant) variant = resume.variant;
      }
    } catch { resume = null; }
    return { state: r.status ?? null, submitted: r.status === "submitted", confirm_state: r.confirm_state ?? null, submitted_at: r.submitted_at ?? null, resume_variant: variant, resume, answers };
  } finally { c.close(); }
}

/** UTO-10698: the application's own stop words for these posting URLs (one read): status, result.detail and confirm_state. Read-only; {} when the database is not on this host.
 *  12-20 (all-leads list 21 s): application_timing has no url index, so one lookup per URL scanned the table 3,800 times (17 s); now ONE scan builds the url map, kept 30 s. */
type AppStop = { status: string | null; detail: string | null; confirm_state: string | null };
let stopCache: { db: string; at: number; m: Map<string, AppStop> } | null = null;
const STOP_TTL_MS = 30_000;
function stopMap(db: string, DatabaseSync: any): Map<string, AppStop> {
  if (stopCache && stopCache.db === db && Date.now() - stopCache.at < STOP_TTL_MS) return stopCache.m;
  const m = new Map<string, AppStop & { sub: boolean }>();
  const c = new DatabaseSync(db, { readOnly: true });
  try {
    const cols = new Set((c.prepare("pragma table_info(application_timing)").all() as any[]).map(r => r.name));
    if (cols.size) {
      const pick = (n: string) => cols.has(n) ? n : "null as " + n;
      for (const r of c.prepare(`select url, status, ${pick("result")}, ${pick("confirm_state")} from application_timing where url is not null`).all() as any[]) {
        const sub = r.status === "submitted", prev = m.get(r.url);
        if (prev && (prev.sub || !sub)) continue;   // the submitted record wins, else the first one read (the old query's order)
        let detail: string | null = null;
        try { const j = r.result ? JSON.parse(r.result) : null; detail = j?.detail ?? j?.reason ?? j?.error ?? null; if (detail != null && typeof detail !== "string") detail = JSON.stringify(detail); } catch { detail = null; }
        m.set(r.url, { status: r.status ?? null, detail, confirm_state: r.confirm_state ?? null, sub });
      }
    }
  } finally { c.close(); }
  const out = new Map<string, AppStop>([...m].map(([u, { sub: _s, ...v }]) => [u, v]));
  stopCache = { db, at: Date.now(), m: out };
  return out;
}
export async function applicationStops(urls: string[], db = APPS_DB): Promise<Map<string, AppStop>> {
  const out = new Map<string, AppStop>();
  if (!urls.length || !existsSync(db)) return out;
  const { DatabaseSync } = await import("node:sqlite");
  const m = stopMap(db, DatabaseSync);
  for (const u of urls) { const r = m.get(u); if (r) out.set(u, r); }
  return out;
}

export type Outcome = { key: "replied" | "sent" | "submitted" | "applying" | "new"; label: string; at: string | null; detail: string | null;
  resume: { variant: string | null; assigned: string | null; pdf: string | null } | null; stop_reason: string | null };
const APP_LABEL: Record<string, string> = { blocked: "Apply blocked", needs_answers: "Needs answers", unfilled: "Form unfilled", skipped: "Skipped", duplicate: "Duplicate", detected: "Detected", error: "Apply error" };

/** One hunt row's outcome from its stored stage, reply status and application record (the fields syncOutcomes writes). */
export function outcomeOf(r: { stage?: string | null; reply_status?: string | null; app?: any; sent_at?: string | null; lead_source?: string | null; stop_reason?: string | null }): Outcome {
  const a = r.app && typeof r.app === "object" ? r.app : null;
  const pdf = a?.resume_pdf && /^[0-9a-f]{12}$/.test(a.resume_pdf) ? "/api/resume/pdf/" + a.resume_pdf : null;
  const resume = a && (a.resume_variant || pdf) ? { variant: a.resume_variant ?? null, assigned: a.resume_assigned ?? null, pdf } : null;
  const submitted = a?.submitted === true || a?.submitted === "true";
  if (r.stage === "replied" || ["replied", "booked", "won"].includes(r.reply_status ?? "")) return { key: "replied", label: "Replied", at: null, detail: null, resume, stop_reason: r.stop_reason };
  if (submitted) return { key: "submitted", label: "Submitted", at: a.submitted_at ?? null, detail: a.confirmation_url ?? null, resume, stop_reason: r.stop_reason };
  // an Upwork proposal (text, or text + VSL): "Proposal sent"; the state chip keeps L-12's Sent for the VSL send alone
  if (r.stage === "sent") return { key: "sent", label: r.lead_source === "upwork" ? "Proposal sent" : "Sent", at: r.sent_at ?? null, detail: null, resume, stop_reason: r.stop_reason };
  if (a?.state && typeof a.state === "string") return { key: "applying", label: APP_LABEL[a.state] ?? a.state.slice(0, 40), at: null, detail: a.detail ?? null, resume, stop_reason: r.stop_reason };
  return { key: "new", label: "New", at: null, detail: null, resume, stop_reason: r.stop_reason };
}

/** The outcome of each of these rows (one query), keyed by id. */
export async function outcomesFor(ws: string, ids: string[]): Promise<Map<string, Outcome>> {
  if (!ids.length) return new Map();
  const rows = await withWorkspace(ws, async tx => (await tx.query(`select i.id, i.lead_source, i.stage, i.reply_status, i.stop_reason, i.details->'application' as app,
      (select min(t.sent_at) from touches t where t.item_id = i.id and t.status = 'sent') as touch_at,
      (select max(p.sent_at) from proposal_tracker p where p.item_id = i.id and p.sent_at is not null) as trk_at
    from leads i where i.id = any($1::uuid[])`, [ids])).rows).catch(() => [] as any[]);
  const iso = (d: any) => d ? new Date(d).toISOString().replace(/\.\d{3}Z$/, "Z") : null;
  return new Map(rows.map((r: any) => [r.id, outcomeOf({ stage: r.stage, reply_status: r.reply_status, app: r.app, sent_at: iso(r.trk_at) ?? iso(r.touch_at), lead_source: r.lead_source, stop_reason: r.stop_reason ?? null })]));
}

// tsx src/outcome.ts [--dry]: one sync by hand (--dry: count what would change, write nothing)
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  syncOutcomes({ dry: process.argv.includes("--dry") }).then(r => { console.log(JSON.stringify(r)); process.exit(0); }, e => { console.error(e); process.exit(1); });
}
