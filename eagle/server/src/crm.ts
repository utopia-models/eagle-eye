// Job-search CRM (fleet#6125): people, companies, jobs (leads with a JOB ID), outreach and inbound. Generic and tenant-keyed:
// copy, cadence, limits and classifier hints come from tenants/<slug>.json, never from code. Written to by the tenant's agent over /rest/*.
import { z } from "zod";
import { HttpError, type Tx, withWorkspace } from "./db.ts";
import { emit } from "./rest.ts";
import { resolveCompanyId } from "./company.ts";
import type { Actor } from "./keys.ts";
import { tenantConfig, slugOf, applicationEvent, type Tenant } from "./tenant.ts";
import { parseConnections, parseMessages, messageStats, likelyClose, normUrl, normName, normCompany, classify } from "./linkedin.ts";
import { sendInterviewText, type InterviewInfo } from "./interview.ts";

const iso = (d: Date | string | null | undefined) => d ? new Date(d).toISOString().replace(/\.\d{3}Z$/, "Z") : null;
const COMPANY_SQL = (col: string) => `regexp_replace(regexp_replace(lower(${col}), '\\m(inc|llc|ltd|corp|corporation|co|company|gmbh)\\M\\.?', '', 'g'), '[^a-z0-9]', '', 'g')`;
const ts = z.string().refine(s => !Number.isNaN(Date.parse(s)), "must be an ISO timestamp");

export const KINDS = ["referral_ask", "connect", "dm", "cold_email", "dm_followup", "email_followup"] as const;
const OUT_STATUS = ["queued", "sent", "skipped", "failed", "replied", "interview", "closed"] as const;
const IN_STATUS = ["new", "interview", "offer", "rejected", "other"] as const;

// ---------- jobs ----------
export type Job = { jobId: string; itemId: string; company: string; role: string; track: string | null; jobLink: string | null; resumeVersion: string | null };
/** The job a JOB ID names: its application row (else any row carrying the id). */
export async function jobOf(tx: Tx, jobId: string): Promise<Job> {
  const r = (await tx.query(`select id, target, details, job_id from leads where job_id = $1 and deleted_at is null order by (lead_source = 'application') desc limit 1`, [jobId])).rows[0];
  if (!r) throw new HttpError(404, `no job ${jobId}`);
  const d = r.details ?? {};
  return { jobId, itemId: r.id, company: r.target, role: d.role ?? "", track: d.track ?? null, jobLink: d.job_url ?? null, resumeVersion: d.resume_version ?? null };
}
const outJson = (r: any) => ({ id: r.id, jobId: r.job_id, personId: r.person_id, kind: r.kind, channel: r.channel, subject: r.subject, message: r.message, status: r.status,
  note: r.note, dueAt: iso(r.due_at), sentAt: iso(r.sent_at), interviewAt: iso(r.interview_at), prep: r.prep, providerId: r.provider_id, blockedBy: undefined as string | null | undefined });

// ---------- copy ----------
const firstName = (n: string) => n.trim().split(/\s+/)[0] ?? "";
export function render(tpl: string, v: Record<string, string>): { text: string; missing: string[] } {
  const missing: string[] = [];
  const text = tpl.replace(/\{([A-Za-z_]+)\}/g, (m, k) => { if (v[k]) return v[k]; missing.push(k); return m; });
  return { text, missing: [...new Set(missing)] };
}
function varsFor(cfg: Tenant, job: Job, person: { full_name: string }, extra: { jobDetail?: string } = {}): Record<string, string> {
  const o = cfg.outreach ?? {};
  return { First: firstName(person.full_name), Co: job.company, Role: job.role, JOB_LINK: job.jobLink ?? "", Fit: o.fit?.[job.track ?? ""] ?? "",
    Proof: o.vars?.proof ?? "", RESUME_LINK: o.vars?.resumeLink ?? "", JobDetail: extra.jobDetail ?? "" };
}
/** Why a message may not be sent, or null. Tenant rules: required values (Proof) present, no unresolved {placeholder}, the DIRECT JOB LINK in the text, LinkedIn caps. */
export async function sendBlocker(tx: Tx, cfg: Tenant, job: Job, o: { kind: string; channel: string; message?: string | null; subject?: string | null }, opts: { caps?: boolean } = { caps: true }): Promise<string | null> {
  const oc = cfg.outreach ?? {};
  for (const k of oc.blockSendsWhenEmpty ?? []) if (!oc.vars?.[k]) return `${k} is empty in tenants config (outreach.vars.${k}); sends are blocked until the owner supplies it`;
  const text = [o.subject, o.message].filter(Boolean).join("\n");
  const un = text.match(/\{[A-Za-z_]+\}/g);
  if (un) return `unresolved ${[...new Set(un)].join(" ")}`;
  if (!o.message) return "message is empty";
  if (!job.jobLink) return `job ${job.jobId} has no direct job link: post it with jobUrl on the application event first`;
  if (!o.message.includes(job.jobLink)) return `every message carries the direct job link (${job.jobLink})`;
  if (opts.caps && o.kind === "connect") {
    const max = oc.limits?.linkedinNoteMaxChars; if (max && o.message.length > max) return `LinkedIn note is ${o.message.length} chars, the limit is ${max}`;
    const week = oc.limits?.linkedinInvitesPerWeek, day = oc.limits?.linkedinInvitesPerDay;
    const n = (await tx.query(`select count(*) filter (where sent_at > now() - interval '7 days')::int as w, count(*) filter (where sent_at > now() - interval '1 day')::int as d
      from outreach where kind = 'connect' and status in ('sent','replied','interview','closed') and sent_at is not null`)).rows[0];
    if (week && n.w >= week) return `LinkedIn weekly invite cap reached (${n.w}/${week})`;
    if (day && n.d >= day) return `LinkedIn daily invite cap reached (${n.d}/${day})`;
  }
  return null;
}

/** The next calendar day at `hour` in the tenant's timezone, as an ISO instant. */
export function nextMorning(now: Date, tz: string, hour: number): Date {
  const parts = (d: Date) => Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: tz, hour12: false, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" }).formatToParts(d).map(p => [p.type, p.value]));
  const p = parts(new Date(now.getTime() + 86_400_000));
  const guess = Date.UTC(+p.year, +p.month - 1, +p.day, hour, 0, 0);
  const g = parts(new Date(guess)); const seen = Date.UTC(+g.year, +g.month - 1, +g.day, +g.hour % 24, +g.minute, 0);
  return new Date(guess - (seen - guess));
}

// ---------- the plan: who gets what for one job ----------
export async function planJob(tx: Tx, ws: string, actor: Actor, jobId: string, opts: { jobDetail?: string; now?: Date } = {}) {
  const cfg = tenantConfig(await slugOf(ws)), oc = cfg.outreach;
  if (!oc?.templates) throw new HttpError(400, "tenant has no outreach templates (tenants/<slug>.json outreach.templates)");
  const job = await jobOf(tx, jobId);
  if (!job.jobLink) throw new HttpError(422, `job ${jobId} has no direct job link: post it with jobUrl on the application event first`);
  const now = opts.now ?? new Date(), tz = oc.cadence?.timezone ?? "America/New_York";
  const people = (await tx.query(`select p.* from people p join companies c on c.id = p.company_id
    where p.deleted_at is null and c.deleted_at is null and p.classification is not null and ${COMPANY_SQL("c.name")} = $1 order by p.close_friend desc, p.full_name`, [normCompany(job.company)])).rows;
  const followAt = new Date(now.getTime() + (oc.cadence?.followUpDays ?? 6) * 86_400_000);
  const plan: { person: any; kind: string; due: Date | null }[] = [];
  for (const p of people) {
    if (p.close_friend) plan.push({ person: p, kind: "referral_ask", due: now });
    else if (p.classification === "recruiter" || p.classification === "hiring_manager") {
      plan.push({ person: p, kind: "connect", due: now }, { person: p, kind: "dm", due: null },
        { person: p, kind: "cold_email", due: nextMorning(now, tz, oc.cadence?.coldEmailHour ?? 8) },
        { person: p, kind: "dm_followup", due: followAt }, { person: p, kind: "email_followup", due: followAt });
    }
  }
  const limit = oc.limits?.linkedinNoteMaxChars as number | undefined;
  const out: any[] = [];
  for (const { person, kind, due } of plan) {
    const t = oc.templates[kind]; if (!t) continue;
    const v = varsFor(cfg, job, person, opts);
    const pick = (s: any) => typeof s === "string" ? s : s?.[person.classification] ?? null;
    let body = kind === "dm" ? pick(t) : (t.message ?? t.body);
    if (!body) continue;
    let msg = render(body, v);
    if (kind === "connect" && limit) for (const alt of [t.messageShort, t.messageShortest]) if (msg.text.length > limit && alt) msg = render(alt, v);
    const subject = t.subject ? render(t.subject, v).text : null;
    let status = "queued", note: string | null = null;
    if (t.channel === "email" && (!person.email || person.email_status !== "verified")) {
      status = "skipped"; note = person.email ? `email ${person.email} is ${person.email_status ?? "unverified"}: verify it, set emailStatus=verified, then plan again` : "no email: guess the address, verify it, set people.email + emailStatus=verified, then plan again";
    }
    const row = (await tx.query(`insert into outreach (workspace_id, job_id, person_id, kind, channel, subject, message, status, note, due_at) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
      on conflict (workspace_id, job_id, person_id, kind) where person_id is not null do update set channel=excluded.channel, subject=excluded.subject, message=excluded.message,
        status=excluded.status, note=excluded.note, due_at=excluded.due_at where outreach.status in ('queued','skipped') returning *`,
      [ws, jobId, person.id, kind, t.channel, subject, msg.text, status, note, due])).rows[0]
      ?? (await tx.query("select * from outreach where job_id = $1 and person_id = $2 and kind = $3", [jobId, person.id, kind])).rows[0];
    const blockedBy = row.status === "queued" ? await sendBlocker(tx, cfg, job, row, { caps: false }) : null;
    out.push({ ...outJson(row), person: { id: person.id, fullName: person.full_name, classification: person.classification, closeFriend: person.close_friend }, blockedBy });
  }
  await emit(tx, { workspaceId: ws, actor, itemId: job.itemId, type: "outreach.planned", data: { job_id: jobId, rows: out.length } });
  return { jobId, company: job.company, role: job.role, jobLink: job.jobLink, people: people.length, cadence: oc.cadence ?? null, outreach: out };
}

// ---------- outreach ----------
const OutIn = z.object({
  jobId: z.string().min(1), personId: z.string().uuid().optional(), kind: z.enum(KINDS), channel: z.enum(["linkedin", "email", "sms", "other"]).optional(),
  subject: z.string().max(300).optional(), message: z.string().max(10000).optional(), status: z.enum(OUT_STATUS).optional(), note: z.string().max(1000).optional(),
  dueAt: ts.optional(), sentAt: ts.optional(), providerId: z.string().max(300).optional(), interviewAt: ts.optional(), prep: z.string().max(2000).optional(),
});
export type Pending = InterviewInfo & { itemId: string };

/** First interview of a job -> a pending text (sent after commit by fireInterview). */
async function interviewTrigger(tx: Tx, ws: string, actor: Actor, jobId: string, row: { interview_at?: Date | string | null; prep?: string | null }): Promise<Pending | null> {
  const o = { interviewAt: iso(row.interview_at), prep: row.prep ?? null };
  const job = await jobOf(tx, jobId);
  const item = (await tx.query("select details from leads where id = $1", [job.itemId])).rows[0];
  if (item?.details?.interview?.texted_at) return null;   // the FIRST interview only
  const at = o.interviewAt ?? new Date().toISOString();
  try { await applicationEvent(tx, ws, actor, { kind: "application", key: (await tx.query("select external_id from leads where id = $1", [job.itemId])).rows[0].external_id, company: job.company, role: job.role, event: "screen", at, note: "interview" }); } catch { /* the timeline step is a courtesy */ }
  return { itemId: job.itemId, jobId, company: job.company, role: job.role, jobLink: job.jobLink, interviewAt: o.interviewAt ?? null, prep: o.prep ?? null };
}

export async function writeOutreach(tx: Tx, ws: string, actor: Actor, raw: unknown, pending: Pending[]) {
  const p = OutIn.safeParse(raw);
  if (!p.success) throw new HttpError(400, "invalid outreach", { issues: p.error.issues });
  const b = p.data, cfg = tenantConfig(await slugOf(ws)), job = await jobOf(tx, b.jobId);
  const channel = b.channel ?? (b.kind === "cold_email" || b.kind === "email_followup" ? "email" : "linkedin");
  const status = b.status ?? "queued";
  if (status === "sent") { const why = await sendBlocker(tx, cfg, job, { kind: b.kind, channel, message: b.message, subject: b.subject }); if (why) throw new HttpError(422, why, { blocked: true }); }
  const sentAt = b.sentAt ?? (status === "sent" ? new Date().toISOString() : null);
  const args = [ws, b.jobId, b.personId ?? null, b.kind, channel, b.subject ?? null, b.message ?? null, status, b.note ?? null, b.dueAt ?? null, sentAt, b.providerId ?? null, b.interviewAt ?? null, b.prep ?? null];
  const sql = `insert into outreach (workspace_id, job_id, person_id, kind, channel, subject, message, status, note, due_at, sent_at, provider_id, interview_at, prep) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`;
  const before = b.personId ? (await tx.query("select * from outreach where job_id = $1 and person_id = $2 and kind = $3", [b.jobId, b.personId, b.kind])).rows[0] : null;
  const row = before
    ? (await tx.query(`update outreach set channel=$2, subject=coalesce($3,subject), message=coalesce($4,message), status=coalesce($5,status), note=coalesce($6,note), due_at=coalesce($7,due_at), sent_at=coalesce($8,sent_at),
        provider_id=coalesce($9,provider_id), interview_at=coalesce($10,interview_at), prep=coalesce($11,prep) where id=$1 returning *`, [before.id, channel, b.subject ?? null, b.message ?? null, b.status ?? null, b.note ?? null, b.dueAt ?? null, sentAt, b.providerId ?? null, b.interviewAt ?? null, b.prep ?? null])).rows[0]
    : (await tx.query(sql + " returning *", args)).rows[0];
  await emit(tx, { workspaceId: ws, actor, itemId: job.itemId, type: before ? "outreach.updated" : "outreach.created", data: { job_id: b.jobId, kind: b.kind, status } });
  if (status === "interview" && before?.status !== "interview") { const t = await interviewTrigger(tx, ws, actor, b.jobId, row); if (t) pending.push(t); }
  return { row: outJson(row), status: before ? "updated" : "created" };
}

const OutPatch = OutIn.partial().omit({ jobId: true, kind: true, personId: true });
export async function patchOutreach(tx: Tx, ws: string, actor: Actor, id: string, raw: unknown, pending: Pending[]) {
  const p = OutPatch.safeParse(raw);
  if (!p.success) throw new HttpError(400, "invalid outreach patch", { issues: p.error.issues });
  const b = p.data, before = (await tx.query("select * from outreach where id = $1 for update", [id])).rows[0];
  if (!before) throw new HttpError(404, `outreach ${id} not found`);
  const cfg = tenantConfig(await slugOf(ws)), job = await jobOf(tx, before.job_id);
  const merged = { kind: before.kind, channel: b.channel ?? before.channel, message: b.message ?? before.message, subject: b.subject ?? before.subject };
  if (b.status === "sent" && before.status !== "sent") { const why = await sendBlocker(tx, cfg, job, merged); if (why) throw new HttpError(422, why, { blocked: true }); }
  const sentAt = b.sentAt ?? (b.status === "sent" && !before.sent_at ? new Date().toISOString() : null);
  const row = (await tx.query(`update outreach set channel=$2, subject=$3, message=$4, status=$5, note=coalesce($6,note), due_at=coalesce($7,due_at), sent_at=coalesce($8,sent_at),
      provider_id=coalesce($9,provider_id), interview_at=coalesce($10,interview_at), prep=coalesce($11,prep) where id=$1 returning *`,
    [id, merged.channel, merged.subject, merged.message, b.status ?? before.status, b.note ?? null, b.dueAt ?? null, sentAt, b.providerId ?? null, b.interviewAt ?? null, b.prep ?? null])).rows[0];
  await emit(tx, { workspaceId: ws, actor, itemId: job.itemId, type: "outreach.updated", data: { job_id: before.job_id, kind: before.kind, status: row.status } });
  if (row.status === "interview" && before.status !== "interview") { const t = await interviewTrigger(tx, ws, actor, before.job_id, row); if (t) pending.push(t); }
  return outJson(row);
}

export async function listOutreach(tx: Tx, q: Record<string, string | undefined>) {
  const w: string[] = [], a: unknown[] = [];
  for (const [k, c] of [["jobId", "o.job_id"], ["status", "o.status"], ["personId", "o.person_id"], ["kind", "o.kind"]] as const) if (q[k]) { a.push(q[k]); w.push(`${c} = $${a.length}`); }
  const rows = (await tx.query(`select o.*, p.full_name, p.classification, p.close_friend from outreach o left join people p on p.id = o.person_id ${w.length ? "where " + w.join(" and ") : ""}
    order by coalesce(o.sent_at, o.due_at, o.created_at) asc limit ${Math.min(Number(q.limit) || 100, 500)}`, a)).rows;
  return { data: { outreach: rows.map(r => ({ ...outJson(r), person: r.full_name ? { fullName: r.full_name, classification: r.classification, closeFriend: r.close_friend } : null })) } };
}

// ---------- inbound ----------
const InIn = z.object({
  channel: z.enum(["email", "linkedin", "sms", "other"]), body: z.string().min(1).max(20000), receivedAt: ts.optional(), jobId: z.string().optional(),
  personId: z.string().uuid().optional(), linkedinUrl: z.string().optional(), sender: z.string().max(300).optional(), providerId: z.string().max(300).optional(),
  status: z.enum(IN_STATUS).optional(), interviewAt: ts.optional(), prep: z.string().max(2000).optional(),
});
async function personFor(tx: Tx, b: { personId?: string; linkedinUrl?: string; sender?: string }) {
  if (b.personId) return (await tx.query("select * from people where id = $1 and deleted_at is null", [b.personId])).rows[0] ?? null;
  if (b.linkedinUrl) { const r = (await tx.query("select * from people where deleted_at is null and lower(linkedin_url) like $1 limit 1", ["%" + normUrl(b.linkedinUrl) + "%"])).rows[0]; if (r) return r; }
  const email = b.sender?.match(/[^\s<>]+@[^\s<>]+/)?.[0]?.toLowerCase();
  if (email) return (await tx.query("select * from people where deleted_at is null and lower(email) = $1 limit 1", [email])).rows[0] ?? null;
  return null;
}
export async function receiveInbound(tx: Tx, ws: string, actor: Actor, raw: unknown, pending: Pending[]) {
  const p = InIn.safeParse(raw);
  if (!p.success) throw new HttpError(400, "invalid inbound", { issues: p.error.issues });
  const b = p.data, person = await personFor(tx, b);
  if (b.providerId) { const dup = (await tx.query("select id from inbound where channel = $1 and provider_id = $2", [b.channel, b.providerId])).rows[0]; if (dup) return { row: await inboundById(tx, dup.id), status: "unchanged" }; }
  // link to a job: explicit, else the person's latest outreach, else the latest job at the person's company
  let jobId = b.jobId ?? null, outreachId: string | null = null;
  if (person) {
    const o = (await tx.query(`select id, job_id from outreach where person_id = $1 and status in ('sent','replied','interview') ${jobId ? "and job_id = $2" : ""} order by sent_at desc nulls last limit 1`, jobId ? [person.id, jobId] : [person.id])).rows[0];
    if (o) { outreachId = o.id; jobId ??= o.job_id; }
    if (!jobId && person.company_id) jobId = (await tx.query(`select h.job_id from leads h join companies c on c.id = $1 where h.lead_source = 'application' and h.deleted_at is null and h.job_id is not null
        and ${COMPANY_SQL("h.target")} = ${COMPANY_SQL("c.name")} order by h.signal_at desc limit 1`, [person.company_id])).rows[0]?.job_id ?? null;
  }
  const job = jobId ? await jobOf(tx, jobId) : null;
  const at = b.receivedAt ?? new Date().toISOString();
  const row = (await tx.query(`insert into inbound (workspace_id, job_id, person_id, outreach_id, channel, sender, body, received_at, status, interview_at, prep, provider_id)
    values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) returning *`, [ws, jobId, person?.id ?? null, outreachId, b.channel, b.sender ?? null, b.body, at, b.status ?? "new", b.interviewAt ?? null, b.prep ?? null, b.providerId ?? null])).rows[0];
  if (outreachId) await tx.query("update outreach set status = 'replied' where id = $1 and status = 'sent'", [outreachId]);
  if (job) {
    // the application row shows the reply in Accounts ("Reply within 5 min") and on its timeline
    await tx.query("insert into replies (workspace_id, item_id, channel, body, received_at, provider_id) values ($1,$2,$3,$4,$5,$6) on conflict (workspace_id, channel, provider_id) do nothing",
      [ws, job.itemId, b.channel, b.body, at, b.providerId ?? `inbound:${row.id}`]);
    const ext = (await tx.query("select external_id, details from leads where id = $1", [job.itemId])).rows[0];
    if (!(ext.details?.timeline ?? []).some((x: any) => x.step === "replied")) {
      try { await applicationEvent(tx, ws, actor, { kind: "application", key: ext.external_id, company: job.company, role: job.role, event: "replied", at }); } catch { /* courtesy */ }
    }
  }
  await emit(tx, { workspaceId: ws, actor, itemId: job?.itemId ?? null, type: "inbound.received", data: { job_id: jobId, channel: b.channel, person_id: person?.id ?? null } });
  if (row.status === "interview" && jobId) { const t = await interviewTrigger(tx, ws, actor, jobId, row); if (t) pending.push(t); }
  return { row: await inboundById(tx, row.id), status: "created" };
}

const InPatch = z.object({ handled: z.boolean().optional(), status: z.enum(IN_STATUS).optional(), jobId: z.string().optional(), note: z.string().max(2000).optional(),
  handledBy: z.string().optional(), interviewAt: ts.optional(), prep: z.string().max(2000).optional() });
export async function patchInbound(tx: Tx, ws: string, actor: Actor, id: string, raw: unknown, pending: Pending[]) {
  const p = InPatch.safeParse(raw);
  if (!p.success) throw new HttpError(400, "invalid inbound patch", { issues: p.error.issues });
  const b = p.data, before = (await tx.query("select * from inbound where id = $1 for update", [id])).rows[0];
  if (!before) throw new HttpError(404, `inbound ${id} not found`);
  if (b.jobId) await jobOf(tx, b.jobId);
  const handled = b.handled ?? before.handled;
  const row = (await tx.query(`update inbound set job_id=coalesce($2,job_id), status=coalesce($3,status), note=coalesce($4,note), handled=$5,
      handled_at = case when $5 and not handled then now() when not $5 then null else handled_at end, handled_by = case when $5 then coalesce($6, handled_by, $7) else null end,
      interview_at=coalesce($8,interview_at), prep=coalesce($9,prep) where id=$1 returning *`,
    [id, b.jobId ?? null, b.status ?? null, b.note ?? null, handled, b.handledBy ?? null, actor.name, b.interviewAt ?? null, b.prep ?? null])).rows[0];
  await emit(tx, { workspaceId: ws, actor, type: "inbound.updated", data: { id, handled, status: row.status, job_id: row.job_id } });
  if (row.status === "interview" && before.status !== "interview" && row.job_id) { const t = await interviewTrigger(tx, ws, actor, row.job_id, row); if (t) pending.push(t); }
  return inboundById(tx, id);
}
async function inboundById(tx: Tx, id: string) { return (await inboundRows(tx, { id }))[0]; }
async function inboundRows(tx: Tx, q: { id?: string; handled?: string; jobId?: string; limit?: string }) {
  const w: string[] = [], a: unknown[] = [];
  if (q.id) { a.push(q.id); w.push(`i.id = $${a.length}`); }
  if (q.handled === "false" || q.handled === "true") { a.push(q.handled === "true"); w.push(`i.handled = $${a.length}`); }
  if (q.jobId) { a.push(q.jobId); w.push(`i.job_id = $${a.length}`); }
  const rows = (await tx.query(`select i.*, p.full_name, p.title, p.classification, p.close_friend, p.email as person_email, p.linkedin_url,
      h.target as company, h.details as jd from inbound i left join people p on p.id = i.person_id
      left join lateral (select target, details from leads where job_id = i.job_id and deleted_at is null order by (lead_source = 'application') desc limit 1) h on true
      ${w.length ? "where " + w.join(" and ") : ""} order by i.received_at asc, i.id limit ${Math.min(Number(q.limit) || 100, 500)}`, a)).rows;
  return rows.map(r => ({ id: r.id, jobId: r.job_id, outreachId: r.outreach_id, personId: r.person_id, channel: r.channel, sender: r.sender, body: r.body, receivedAt: iso(r.received_at),
    status: r.status, handled: r.handled, handledAt: iso(r.handled_at), handledBy: r.handled_by, note: r.note, interviewAt: iso(r.interview_at), prep: r.prep, providerId: r.provider_id,
    person: r.person_id ? { id: r.person_id, fullName: r.full_name, title: r.title, classification: r.classification, closeFriend: r.close_friend, email: r.person_email, linkedinUrl: r.linkedin_url } : null,
    job: r.job_id ? { jobId: r.job_id, company: r.company, role: r.jd?.role ?? null, jobLink: r.jd?.job_url ?? null } : null }));
}
export async function listInbound(tx: Tx, q: Record<string, string | undefined>) {
  return { data: { inbound: await inboundRows(tx, q) } };
}

// ---------- the interview text (after commit) ----------
export async function fireInterview(ws: string, actor: Actor, p: Pending, dryRun: boolean) {
  const cfg = tenantConfig(await slugOf(ws));
  // fleet#17290: the text goes through the hosted fleet's phone; a workspace with no interview.textTo in its tenant config (a self-host, a customer) has no
  // such hook at all: no command is built, no interview.text_* event is written, and the API answer carries no interviewText
  if (!cfg.interview?.textTo) return null;
  const res = await sendInterviewText(cfg, p, dryRun);
  await withWorkspace(ws, async tx => {
    await emit(tx, { workspaceId: ws, actor, itemId: p.itemId, type: res.sent ? "interview.texted" : res.dryRun ? "interview.text_dryrun" : "interview.text_failed", data: { job_id: p.jobId, to: res.to, body: res.body, error: res.error ?? null } });
    if (res.sent) await tx.query(`update leads set details = jsonb_set(coalesce(details,'{}'::jsonb), '{interview}', $2::jsonb) where id = $1`, [p.itemId, JSON.stringify({ texted_at: new Date().toISOString(), to: res.to })]);
  });
  return res;
}

// ---------- one job's whole story ----------
export async function jobTimeline(tx: Tx, jobId: string) {
  const job = await jobOf(tx, jobId);
  const o = (await listOutreach(tx, { jobId, limit: "500" })).data.outreach;
  const i = await inboundRows(tx, { jobId, limit: "500" });
  const events = [
    ...o.map(x => ({ at: x.sentAt ?? x.dueAt, type: "outreach", kind: x.kind, channel: x.channel, status: x.status, person: x.person?.fullName ?? null, message: x.message })),
    ...i.map(x => ({ at: x.receivedAt, type: "inbound", kind: "reply", channel: x.channel, status: x.status, person: x.person?.fullName ?? x.sender, message: x.body })),
  ].sort((a, b) => String(a.at ?? "~").localeCompare(String(b.at ?? "~")));
  return { job, events };
}

// ---------- the LinkedIn export ----------
export async function importLinkedin(tx: Tx, ws: string, actor: Actor, body: { connections?: string; messages?: string; self?: { name?: string; url?: string } }) {
  const cfg = tenantConfig(await slugOf(ws));
  const self = { name: body.self?.name ?? cfg.name, url: body.self?.url ?? cfg.crm?.selfUrl };
  const cc = { classmateKeywords: cfg.crm?.classmateKeywords, self };
  const conns = body.connections ? (() => { try { return parseConnections(body.connections!, cc); } catch (e: any) { throw new HttpError(400, "Connections.csv: " + e.message); } })() : { people: [], junk: 0 };
  let msgs: ReturnType<typeof parseMessages> = [];
  if (body.messages) try { msgs = parseMessages(body.messages); } catch (e: any) { throw new HttpError(400, "messages.csv: " + e.message); }
  const stats = messageStats(msgs, self);

  const existing = (await tx.query("select id, full_name, email, linkedin_url, company_id, close_friend from people where deleted_at is null")).rows;
  const byUrl = new Map(existing.filter(p => p.linkedin_url).map(p => [normUrl(p.linkedin_url), p])), byEmail = new Map(existing.filter(p => p.email).map(p => [p.email.toLowerCase(), p]));
  const companies = new Map<string, string | null>();   // per-import cache of name key -> company id
  const companyId = async (name: string | null) => {   // company-first (0056): the one resolver (name key; a LinkedIn export has no domain), never a raw insert
    if (!name) return null; const k = normCompany(name); if (!k) return null;
    if (!companies.has(k)) companies.set(k, await resolveCompanyId(tx, ws, { name }, "writer"));
    return companies.get(k) ?? null;
  };
  const statFor = new Map<string, any>(); const nameStat = new Map<string, any[]>();
  for (const [k, s] of stats) { if (k.startsWith("u:")) statFor.set(k, s); else (nameStat.get(k) ?? nameStat.set(k, []).get(k)!).push(s); }
  const used = new Set<any>();
  const statOf = (c: { url: string | null; fullName: string }) => {
    const u = c.url ? statFor.get("u:" + normUrl(c.url)) : null; if (u) { used.add(u); return u; }
    const n = nameStat.get("n:" + normName(c.fullName)); if (n?.length === 1) { used.add(n[0]); return n[0]; }
    return null;
  };
  let created = 0, updated = 0; const byClass: Record<string, number> = {}; let likely = 0;
  const upsert = async (c: { fullName: string; url: string | null; email: string | null; company: string | null; position: string | null; connectedOn: string | null; classification: string }, s: any) => {
    const ex = (c.url && byUrl.get(normUrl(c.url))) || (c.email && byEmail.get(c.email)) || null;
    const cid = await companyId(c.company), inn = s?.in ?? 0, out = s?.out ?? 0, lc = !(ex?.close_friend) && likelyClose(c.classification as any, inn, out);
    const email = c.email && (!byEmail.get(c.email) || byEmail.get(c.email) === ex) ? c.email : null;
    byClass[c.classification] = (byClass[c.classification] ?? 0) + 1; if (lc) likely++;
    if (ex) {
      await tx.query(`update people set full_name=$2, title=coalesce($3,title), company_id=coalesce($4,company_id), email=coalesce(email,$5), linkedin_url=coalesce(linkedin_url,$6), connected_on=coalesce($7,connected_on),
        classification=$8, likely_close=$9, source='linkedin_export', msgs_in=$10, msgs_out=$11, last_message_at=coalesce($12,last_message_at), updated_at=now() where id=$1`,
        [ex.id, c.fullName, c.position, cid, email, c.url, c.connectedOn, c.classification, lc, inn, out, s?.last || null]); updated++;
    } else {
      const r = (await tx.query(`insert into people (workspace_id, company_id, full_name, title, email, linkedin_url, connected_on, classification, likely_close, source, msgs_in, msgs_out, last_message_at)
        values ($1,$2,$3,$4,$5,$6,$7,$8,$9,'linkedin_export',$10,$11,$12) returning id, full_name, email, linkedin_url, company_id, close_friend`,
        [ws, cid, c.fullName, c.position, email, c.url, c.connectedOn, c.classification, lc, inn, out, s?.last || null])).rows[0];
      if (c.url) byUrl.set(normUrl(c.url), r); if (email) byEmail.set(email, r); created++;
    }
  };
  for (const c of conns.people) await upsert(c, statOf(c));
  // people who wrote to the owner but are not connections (InMail from recruiters): kept as "other" with their URL
  let fromMessages = 0;
  for (const s of stats.values()) if (!used.has(s) && s.url && s.in >= 1 && !byUrl.has(normUrl(s.url))) {
    await upsert({ fullName: s.name, url: s.url, email: null, company: null, position: null, connectedOn: null, classification: classify("", "") }, s); fromMessages++;
  }
  await emit(tx, { workspaceId: ws, actor, type: "linkedin.imported", data: { created, updated, junk: conns.junk, messages: msgs.length } });
  return { connections: conns.people.length, junk: conns.junk, created, updated, fromMessages, messages: msgs.length, conversationsMatched: used.size, byClassification: byClass, likelyClose: likely };
}
