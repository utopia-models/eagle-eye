// A tenant's job hunt (fleet#6125): jobs + hiring managers (Hunts), applications (one-shots, with a status timeline) and LinkedIn contacts (Roosts).
// POST /rest/applicationEvents and /rest/linkedinContacts write; the MAIN Eagle Eye app reads them through /api/feed and /api/roosts
// (feed.ts merges tenantFeed()); there is no separate page. Real data only: nothing is seeded.
import { z } from "zod";
import { HttpError, camelRow, type Tx } from "./db.ts";
import { emit } from "./rest.ts";
import type { Actor } from "./keys.ts";

// Per-tenant settings (roles, locations, filters, resume folder, campaign) live in tenants/<workspace slug>.json, never in code.
import { readFileSync } from "node:fs";
import { asOwner } from "./db.ts";
import { TENANTS_DIR } from "./owner.ts";
export type Tenant = { owner?: boolean; name?: string; title?: string; roles: string[]; boards?: string[]; resumes?: Record<string, { name?: string; url?: string }>; locations?: { remote?: boolean; onsite?: string[] };
  filters?: { clearance?: boolean; usCitizenship?: boolean; reason?: string }; resumeFolder?: { name?: string; driveFolderId?: string }; campaign?: Record<string, unknown>;
  crm?: { classmateKeywords?: string[]; selfUrl?: string };
  interview?: { textTo?: string; phoneDevice?: string; phoneBin?: string; prepDefault?: string };
  weekly?: { built?: string[]; next?: string[] };   // the weekly update's prose (tenants/<slug>.json); its numbers are counted
  goalsStatus?: string; goalsHideWhenMissing?: boolean;   // path of the tenant goals loop's goals-status.json (goals.ts); hidden while missing when goalsHideWhenMissing
  outreach?: any };   // outreach: copy, cadence and limits (tenants/<slug>.json); read by crm.ts
const tenants = new Map<string, Tenant>();
export function tenantConfig(slug: string): Tenant {
  if (!/^[a-z0-9-]+$/.test(slug)) return { roles: [] };
  if (!tenants.has(slug)) {
    try { tenants.set(slug, JSON.parse(readFileSync(`${TENANTS_DIR}/${slug}.json`, "utf8"))); } catch { tenants.set(slug, { roles: [] }); }
  }
  return tenants.get(slug)!;
}
const slugs = new Map<string, string>();
export async function slugOf(ws: string): Promise<string> {
  if (!slugs.has(ws)) slugs.set(ws, (await asOwner(async tx => (await tx.query("select slug from workspaces where id = $1", [ws])).rows[0]))?.slug ?? "");
  return slugs.get(ws)!;
}
export const STEPS = ["found", "applied", "emailed", "replied", "screen", "technical", "offer", "rejected"] as const;
const ts = z.string().refine(s => !Number.isNaN(Date.parse(s)), "must be an ISO timestamp");

/** A posting the tenant cannot take: clearance / US-citizenship wording when the tenant's filters say so, or an on-site location outside its list. */
const CLEARANCE = /\b(security clearance|clearance required|secret clearance|top secret|ts\/sci|public trust|polygraph|dod 8570|itar)\b|\bclearance\b/i;
const CITIZEN = /\b(u\.?s\.? citizen(ship)?|citizenship required|must be a (u\.?s\.? )?citizen)/i;
export function blockedReason(t: Tenant, text: (string | null | undefined)[], location?: string | null): string | null {
  const body = text.filter(Boolean).join(" | "), why = t.filters?.reason ? ` (${t.filters.reason})` : "";
  if ((t.filters?.clearance && CLEARANCE.test(body)) || (t.filters?.usCitizenship && CITIZEN.test(body))) return "clearance or US-citizenship job: filtered out" + why;
  const loc = (location || "").toLowerCase();
  if (loc && t.locations && !/\bremote\b|anywhere/.test(loc)) {
    const on = (t.locations.onsite ?? []).map(x => x.toLowerCase());
    if (on.length && !on.some(x => loc.includes(x))) return `location "${location}" is outside this tenant's locations`;
  }
  return null;
}

export const EventIn = z.object({
  kind: z.enum(["application", "job", "manager"]).default("application"),
  key: z.string().min(1).max(300).optional(),          // natural key; default = company + role + (jobUrl)
  company: z.string().min(1), role: z.string().min(1),
  track: z.string().max(80).optional(),                // one of the tenant's roles (tenants/<slug>.json)
  event: z.enum(STEPS).optional(),                     // the step that just happened (application kind)
  at: ts.optional(), note: z.string().max(1000).optional(),
  jobUrl: z.string().optional(), jobId: z.string().max(200).optional(), board: z.string().optional(), location: z.string().optional(), salary: z.string().optional(),
  jobDescription: z.string().max(20000).optional(),    // scanned for clearance / citizenship; not stored
  resumeVersion: z.string().optional(), resumeFileId: z.string().optional(),
  hiringManager: z.object({ name: z.string().optional(), title: z.string().optional(), email: z.string().email().optional(),
    emailStatus: z.enum(["guessed", "verified", "bounced"]).optional(), verifiedBy: z.string().optional(), linkedinUrl: z.string().optional() }).optional(),
  coldEmail: z.object({ subject: z.string().optional(), body: z.string().optional(), sentAt: ts.optional(), messageId: z.string().optional() }).optional(),
  vslSent: z.boolean().optional(), vslUrl: z.string().optional(), vslName: z.string().max(200).optional(),   // the video sent with the application (shown on its row)
  method: z.enum(["bot", "cursor"]).optional(),         // how the application was submitted: the bot, or the cursor fallback
  emailArm: z.string().max(40).optional(),               // the cold-email A/B arm
});
export type EventInput = z.infer<typeof EventIn>;

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 120);
const STAGE: Record<string, [string, string]> = { // step -> [hunt_items.stage, reply_status]
  found: ["new", "none"], applied: ["sent", "none"], emailed: ["sent", "opened"], replied: ["replied", "replied"],
  screen: ["replied", "booked"], technical: ["replied", "booked"], offer: ["replied", "won"], rejected: ["replied", "lost"] };

export async function applicationEvent(tx: Tx, ws: string, actor: Actor, raw: unknown) {
  const cfg = tenantConfig(await slugOf(ws));
  const p = EventIn.safeParse(raw);
  if (!p.success) throw new HttpError(400, "invalid applicationEvent", { issues: p.error.issues });
  const b = p.data;
  if (b.track && cfg.roles.length && !cfg.roles.includes(b.track)) throw new HttpError(400, `track must be one of: ${cfg.roles.join(", ")}`);
  if (b.kind === "job" && b.board && cfg.boards?.length && !cfg.boards.some(x => x.toLowerCase() === b.board!.toLowerCase())) throw new HttpError(400, `board must be one of: ${cfg.boards.join(", ")}`);
  const why = blockedReason(cfg, [b.role, b.company, b.jobDescription, b.note], b.location);
  if (why) throw new HttpError(422, why, { filtered: true });
  const huntType = b.kind === "job" ? "job_post" : b.kind === "manager" ? "hiring_manager" : "application";
  const ht = (await tx.query("select id from hunt_types where key = $1 and deleted_at is null", [huntType])).rows[0];
  if (!ht) throw new HttpError(400, `workspace has no hunt type ${huntType}`);
  const ext = b.key || slug(b.company + " " + b.role + (b.kind === "manager" ? " " + (b.hiringManager?.email || b.hiringManager?.name || "") : ""));
  const at = new Date(b.at || Date.now()).toISOString();
  const prev = (await tx.query("select * from hunt_items where hunt_type = $1 and external_id = $2 for update", [huntType, ext])).rows[0] ?? null;
  const revived = !!prev?.deleted_at;   // a row soft-deleted through the API comes back fresh, never with its old timeline
  const d: any = revived ? {} : { ...(prev?.details ?? {}) };
  const set = (k: string, v: unknown) => { if (v !== undefined) d[k] = v; };
  d.company = b.company; d.role = b.role;
  set("track", b.track); set("job_url", b.jobUrl); set("job_id", b.jobId); set("board", b.board); set("location", b.location); set("salary", b.salary);
  set("method", b.method); set("email_arm", b.emailArm);
  set("resume_version", b.resumeVersion); set("resume_file_id", b.resumeFileId); set("vsl_url", b.vslUrl); set("vsl_name", b.vslName);
  if (b.vslSent !== undefined) d.vsl_sent = b.vslSent;
  if (b.hiringManager) d.hiring_manager = { ...(d.hiring_manager ?? {}), ...Object.fromEntries(Object.entries({ name: b.hiringManager.name, title: b.hiringManager.title,
    email: b.hiringManager.email, email_status: b.hiringManager.emailStatus, verified_by: b.hiringManager.verifiedBy, linkedin_url: b.hiringManager.linkedinUrl }).filter(([, v]) => v !== undefined)) };
  if (b.coldEmail) d.cold_email = { ...(d.cold_email ?? {}), ...Object.fromEntries(Object.entries({ subject: b.coldEmail.subject, body: b.coldEmail.body,
    sent_at: b.coldEmail.sentAt, message_id: b.coldEmail.messageId }).filter(([, v]) => v !== undefined)) };
  let step = b.event ?? (prev && !revived ? null : "found");
  if (b.kind === "application" && step) {
    const tl: any[] = (d.timeline ?? []).filter((x: any) => x.step !== step);   // re-posting a step replaces it (idempotent)
    tl.push({ step, at, ...(b.note ? { note: b.note } : {}) });
    d.timeline = tl.sort((x, y) => (x.at < y.at ? -1 : 1));
  }
  const far = (d.timeline ?? []).map((x: any) => STEPS.indexOf(x.step)).reduce((m: number, i: number) => Math.max(m, i), -1);
  const [stage, reply] = b.kind === "application" && far >= 0 ? STAGE[STEPS[far]] : ["new", "none"];
  const signal = b.kind === "application" ? (far >= 0 ? STEPS[far] : "found") + " · " + b.role : b.role;
  // ONE job id per natural key: the application, its job post and its hiring-manager rows share it
  const jobId: string = prev?.job_id ?? (await tx.query("select job_id from hunt_items where external_id = $1 and job_id is not null limit 1", [ext])).rows[0]?.job_id
    ?? (await tx.query("select 'J-' || nextval('job_id_seq') as id")).rows[0].id;
  let row: any, status: "created" | "updated";
  if (prev) {
    row = (await tx.query(`update hunt_items set target=$2, signal=$3, signal_at=$4, stage=$5, reply_status=$6, details=$7, vsl_stage=$8, deleted_at=null, job_id=$9 where id=$1 returning *`,
      [prev.id, b.company, signal, at, stage, reply, d, d.vsl_sent ? "sent" : "none", jobId])).rows[0]; status = revived ? "created" : "updated";
  } else {
    row = (await tx.query(`insert into hunt_items (workspace_id, hunt_type_id, hunt_type, external_id, target, signal, signal_at, stage, reply_status, vsl_stage, details, created_by, backend_agent, job_id)
      values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) returning *`,
      [ws, ht.id, huntType, ext, b.company, signal, at, stage, reply, d.vsl_sent ? "sent" : "none", d, JSON.stringify(actor), actor.name, jobId])).rows[0]; status = "created";
  }
  await emit(tx, { workspaceId: ws, actor, itemId: row.id, type: status === "created" ? "item.found" : "item.updated",
    data: { hunt_type: huntType, target: row.target, signal: row.signal, step: step ?? null } });
  return { row, status };
}

/** A LinkedIn contact (the Roosts of a tenant): one person, how they relate (connection | recruiter | hiring_manager), and optionally one message.
 *  Written by the tenant's LinkedIn agent; the Roosts tab shows everyone who wrote back. Same key = same person (idempotent). */
export const ContactIn = z.object({
  name: z.string().min(1), headline: z.string().max(300).optional(), company: z.string().optional(), linkedinUrl: z.string().optional(), email: z.string().email().optional(),
  relation: z.enum(["connection", "recruiter", "hiring_manager"]).default("connection"),
  message: z.object({ id: z.string().min(1), at: ts, body: z.string().min(1).max(5000), direction: z.enum(["in", "out"]).default("in") }).optional(),
});
export async function linkedinContact(tx: Tx, ws: string, actor: Actor, raw: unknown) {
  const p = ContactIn.safeParse(raw);
  if (!p.success) throw new HttpError(400, "invalid linkedinContact", { issues: p.error.issues });
  const b = p.data;
  let co: any = null;
  if (b.company) co = (await tx.query("select id from companies where workspace_id = $1 and lower(name) = lower($2) and deleted_at is null limit 1", [ws, b.company])).rows[0]
    ?? (await tx.query("insert into companies (workspace_id, name) values ($1, $2) returning id", [ws, b.company])).rows[0];
  let person = b.linkedinUrl ? (await tx.query("select * from people where workspace_id = $1 and linkedin_url = $2 and deleted_at is null", [ws, b.linkedinUrl])).rows[0] : null;
  if (person) person = (await tx.query("update people set full_name=$2, title=coalesce($3,title), company_id=coalesce($4,company_id), email=coalesce($5,email), updated_at=now() where id=$1 returning *",
    [person.id, b.name, b.headline ?? null, co?.id ?? null, b.email ?? null])).rows[0];
  else person = (await tx.query("insert into people (workspace_id, company_id, full_name, title, email, linkedin_url) values ($1,$2,$3,$4,$5,$6) returning *",
    [ws, co?.id ?? null, b.name, b.headline ?? null, b.email ?? null, b.linkedinUrl ?? null])).rows[0];
  const note = [b.relation.replace("_", " "), b.headline].filter(Boolean).join(" · ");
  let roost = (await tx.query("select * from roosts where workspace_id = $1 and person_id = $2 and deleted_at is null", [ws, person.id])).rows[0];
  if (roost) await tx.query("update roosts set notes = $2, updated_at = now() where id = $1", [roost.id, note]);
  else roost = (await tx.query("insert into roosts (workspace_id, person_id, company_id, kind, notes) values ($1,$2,$3,'network',$4) returning *", [ws, person.id, co?.id ?? null, note])).rows[0];
  let reply = false;
  if (b.message?.direction === "in") {
    const r = await tx.query("insert into replies (workspace_id, roost_id, channel, body, received_at, provider_id) values ($1,$2,'linkedin',$3,$4,$5) on conflict (workspace_id, channel, provider_id) do nothing", [ws, roost.id, b.message.body, b.message.at, b.message.id]);
    reply = !!r.rowCount;
  } else if (b.message) {
    await tx.query("insert into touches (workspace_id, roost_id, channel, sent_at, provider_id) values ($1,$2,'linkedin',$3,$4) on conflict do nothing", [ws, roost.id, b.message.at, b.message.id]);
  }
  await emit(tx, { workspaceId: ws, actor, roostId: roost.id, type: "roost.updated", data: { relation: b.relation } });
  return { personId: person.id, roostId: roost.id, reply };
}
