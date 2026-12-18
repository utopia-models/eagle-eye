// Hunt items: the typed write path. POST /rest/leads[?upsert=true] and POST /rest/batch/leads.
// Natural key (workspace_id, lead_source, external_id): an agent re-finding the same job/raise upserts, never duplicates.
import { z } from "zod";
import { drizzle } from "drizzle-orm/node-postgres";
import { sql, getTableName } from "drizzle-orm";
import { leads, fundingSignals, jobPosts, upworkJobs, investorSignals } from "./schema.ts";
import { HttpError, camelRow, type Tx } from "./db.ts";
import { emit, write, RESOURCES } from "./rest.ts";
import { resolveCompanyId } from "./company.ts";
import type { Actor } from "./keys.ts";
import { normalizeLeadSource } from "./lead_sources.ts";
import { adaptToUnified, kitRefsFromVersions, laneOfType, type Lane } from "./lane_adapters.ts";
import { isStartup } from "./lane_names.ts";   // fleet-brdqs: the startup lane under either name

const ts = z.string().refine(s => !Number.isNaN(Date.parse(s)), "must be an ISO timestamp");
const PersonIn = z.object({ fullName: z.string().min(1), email: z.string().email().optional(), title: z.string().optional(),
  linkedinUrl: z.string().optional(), handles: z.record(z.string(), z.unknown()).optional() });
const CompanyIn = z.object({ name: z.string().min(1), domain: z.string().optional(), linkedinUrl: z.string().optional() });

export const LeadIn = z.object({
  leadSource: z.string().min(1),
  externalId: z.string().min(1).max(500),
  target: z.string().min(1),
  signal: z.string().min(1),
  signalAt: ts,
  foundAt: ts.optional(), // when the hunter first saw it; insert only, clamped to now; default = ingest time
  fit: z.number().int().min(0).max(100).nullish(),
  stage: z.enum(["new", "qualified", "one_shot", "sent", "replied", "passed"]).optional(),
  vslStage: z.enum(["none", "scripted", "recorded", "rendered", "sent", "watched"]).optional(),
  replyStatus: z.enum(["none", "opened", "watched", "replied", "booked", "won", "lost"]).optional(),
  subtype: z.string().max(40).nullish(),
  // the one-shot SYSTEM inside the channel (upwork-intro-vsl, upwork-entire-vsl, funding-walkthrough, ...): a key of
  // one_shot_systems. Omitted = keep what the card has; the database derives the lane's default once a one-shot exists.
  oneShotSystem: z.string().max(64).nullish(),
  backendAgent: z.string().optional(),
  frontendAgent: z.string().optional(),
  personId: z.string().uuid().optional(),
  companyId: z.string().uuid().optional(),
  person: PersonIn.optional(),
  company: CompanyIn.optional(),
  details: z.record(z.string(), z.unknown()).optional(),
  funding: z.object({ kind: z.enum(["launch", "form_d", "news"]), round: z.string().min(1), amountUsd: z.number().nullish(),
    announcedOn: z.string(), leadInvestor: z.string().nullish(), sourceUrl: z.string().min(1) }).optional(),
  jobPost: z.object({ title: z.string().min(1), board: z.string().min(1), postedAt: ts, location: z.string().nullish(),
    salaryRange: z.string().nullish(), sourceUrl: z.string().min(1) }).optional(),
  upwork: z.object({ title: z.string().min(1), budgetType: z.enum(["fixed", "hourly"]).nullish(), budgetMinUsd: z.number().nullish(),
    budgetMaxUsd: z.number().nullish(), clientCountry: z.string().nullish(), clientSpendUsd: z.number().nullish(),
    clientHireRate: z.number().nullish(), proposalsBand: z.string().nullish(), postedAt: ts, jobUrl: z.string().nullish() }).optional(),
  investor: z.object({ investor: z.string().min(1), firm: z.string().nullish(), investorKind: z.enum(["fund", "angel", "program"]),
    lane: z.enum(["cold", "warm", "program", "mena", "skip"]).optional(), verified: z.boolean().optional(),
    dealCompany: z.string().nullish(), dealRound: z.string().nullish(), dealAmount: z.string().nullish(), dealDate: z.string().nullish(),
    dealUrl: z.string().nullish(), similarity: z.number().int().min(0).max(100).nullish(), checkMin: z.number().nullish(),
    checkMax: z.number().nullish(), coldRoute: z.string().nullish(), thesisQuote: z.string().nullish(), xHandle: z.string().nullish(),
    portfolioUrl: z.string().nullish(), score: z.number().int().min(0).max(100).nullish(),
    scoreParts: z.record(z.string(), z.number()).optional(), sourceUrl: z.string().min(1) }).optional(),

  // UTO-10904: the ONE Hunt record. All are optional on a write: when the writer omits them, the lane adapter
  // (lane_adapters.ts) fills them. When the writer sets them, its value wins.
  source: z.enum(["upwork", "ats", "cold", "funding", "investor", "manual", "linkedin", "greenhouse", "lever", "wwr", "import"]).nullish(),
  stopReason: z.enum(["filled", "closed", "held", "stopped", "declined", "out_of_scope", "egypt", "in_progress"]).nullish(),
  sends: z.number().int().min(0).nullish(),
  kitRefs: z.array(z.record(z.string(), z.unknown())).nullish(),
  video: z.string().nullish(),
  jobId: z.string().nullish(),
  lane: z.enum(["upwork", "founder", "startup", "cold_apps", "sprint", "investor"]).nullish(),   // startup = founder (fleet-brdqs)
});
export type LeadInput = z.infer<typeof LeadIn>;

const EXT = { sprint: "funding", founder: "jobPost", job_post: "jobPost", cold_apps: "jobPost", upwork: "upwork", investor: "investor" } as const;   // founder and cold_apps are job posts; sprint rows from the funding source carry a funding signal; the five hunt types (lead_sources.ts)

/** Decode HTML entities ONCE at ingest: Upwork alert mail and RSS titles arrive escaped ("AI &amp; Business") and the UI
 *  escapes on render, so a stored entity shows literally. Repeats while "&amp;amp;" nests. */
export function decodeEntities(s: string): string {
  let prev = "", out = s;
  while (out !== prev && /&(amp|lt|gt|quot|#\d+|#x[0-9a-f]+);/i.test(out)) {
    prev = out;
    out = out.replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d))
      .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&amp;/g, "&");
  }
  return out;
}

export async function upsertLead(tx: Tx, ws: string, actor: Actor, raw: unknown, upsert: boolean) {
  const p = LeadIn.safeParse(raw);
  if (!p.success) throw new HttpError(400, "invalid lead", { issues: p.error.issues });
  const b = p.data;
  b.target = decodeEntities(b.target); b.signal = decodeEntities(b.signal);
  if (b.upwork) b.upwork.title = decodeEntities(b.upwork.title);
  if (b.jobPost) b.jobPost.title = decodeEntities(b.jobPost.title);
  const db = drizzle(tx);

  await normalizeLeadSource(tx, b as any);   // a writer that still sends job_post / egypt_jobs / funding lands in the five types; a retired key is a 400
  const ht = (await tx.query("select id, key, extension_table from lead_sources where key = $1 and deleted_at is null", [b.leadSource])).rows[0];
  if (!ht) throw new HttpError(400, `unknown leadSource ${b.leadSource} (POST /rest/metadata/leadSources first)`);

  if (b.oneShotSystem) await assertOneShotSystem(tx, b.oneShotSystem);

  let companyId = b.companyId ?? null, personId = b.personId ?? null;
  // company-first (0056): an explicit company goes through the resolver (domain first, then name); with none given, the posting's own-domain
  // link and the target name resolve it here, the same call the leads trigger makes, so the id is known to the person write below.
  if (!companyId && b.company) companyId = (await write(tx, RESOURCES.companies, ws, actor, b.company, true)).row.id;
  if (!companyId) companyId = await resolveCompanyId(tx, ws, { name: b.target, domain: (b.details as any)?.domain, url: (b.details as any)?.link ?? (b.details as any)?.url }, "apply_url");
  if (!personId && b.person) personId = (await write(tx, RESOURCES.people, ws, actor, { ...b.person, companyId: companyId ?? undefined }, true)).row.id;

  // UTO-10904: the ONE Hunt record. Every lane runs its own small adapter over its extension row -> the unified fields
  // the UI reads without re-deriving them (lane_adapters.ts). An explicit input wins; the adapter fills the rest.
  // a sprint writer sends its funding row as `funding`; the type is founder now (lead_sources.ts normalizeLeadSource) and the row is a funding founder hunt
  const extKey = (b as any).funding && b.leadSource === "founder" ? "funding" as const : EXT[b.leadSource as keyof typeof EXT];
  const extInput = extKey ? (b as any)[extKey] : undefined;
  const lane = laneOfType(b.leadSource);
  const unified = lane ? adaptToUnified(extKey === "funding" ? "sprint" : b.leadSource, { lead_source: b.leadSource, details: b.details ?? {}, vsl_stage: b.vslStage, stage: b.stage }, extInput ?? null) : {};

  if (unified.lane === "sprint" || isStartup(unified.lane)) unified.lane = "founder";   // the sprint adapter fills source = funding; the lane is the type, and sprint is no type
  const values = {
    workspaceId: ws, leadSourceId: ht.id, leadSource: b.leadSource, externalId: b.externalId, personId, companyId,
    target: b.target, signal: b.signal, signalAt: new Date(b.signalAt).toISOString(), fit: b.fit ?? null,
    ...(b.foundAt ? { foundAt: new Date(Math.min(Date.parse(b.foundAt), Date.now())).toISOString() } : {}),
    stage: b.stage ?? "new", vslStage: b.vslStage ?? "none", replyStatus: b.replyStatus ?? "none",
    backendAgent: b.backendAgent ?? actor.name, frontendAgent: b.frontendAgent ?? null, details: b.details ?? {}, createdBy: actor,
    subtype: b.subtype ?? null,
    oneShotSystem: b.oneShotSystem ?? null,
    // the unified Hunt fields (UTO-10904): a write may set them directly on the body, else the lane's adapter fills them
    ...(b.source != null ? { source: b.source } : unified.source != null ? { source: unified.source } : {}),
    ...(b.stopReason !== undefined ? { stop_reason: b.stopReason } : unified.stop_reason !== undefined ? { stop_reason: unified.stop_reason } : {}),
    ...(b.sends != null ? { sends: b.sends } : {}),
    ...(b.kitRefs !== undefined ? { kit_refs: b.kitRefs } : unified.kit_refs !== undefined ? { kit_refs: unified.kit_refs } : {}),
    ...(b.video !== undefined ? { video: b.video } : unified.video !== undefined ? { video: unified.video } : {}),
    ...(b.jobId != null ? { job_id: b.jobId } : unified.job_id != null ? { job_id: unified.job_id } : {}),
    ...(lane ? { lane } : {}),
  };
  // ONE lead row per company (migration 0074, lead_merge): a posting at a company that already has its lead row adds a ROLE to it and returns that row, never a second row.
  const lead = (await tx.query("select * from lead_merge($1, $2::jsonb)", [ws, JSON.stringify(b)])).rows[0];
  if (lead) {
    const st = (await tx.query("select current_setting('app.lead_merge', true) as s")).rows[0].s as "updated" | "unchanged";
    if (st === "updated") await emit(tx, { workspaceId: ws, actor, itemId: lead.id, type: "item.updated", data: { role_added: b.signal } });
    return { row: lead, status: st };
  }
  const ins = db.insert(leads).values(values as any);
  const returning = { id: leads.id, inserted: sql<boolean>`(old is null)` };   // PG18 RETURNING old, not xmax: leads is a view since 0078 (UTO-15564)
  // On a re-find: refresh what the source says; pipeline fields (stage, VSL, reply) only ever move FORWARD on an upsert,
  // so a hunter re-sending "ready to record" never undoes what Eagle recorded or sent. PATCH sets them freely.
  const fwd = (col: string, order: string[], named: boolean) => named
    ? sql.raw(`case when array_position(array[${order.map(o => `'${o}'`).join(",")}]::text[], excluded.${col}) > array_position(array[${order.map(o => `'${o}'`).join(",")}]::text[], leads.${col}) then excluded.${col} else leads.${col} end`)
    : sql.raw(`leads.${col}`);
  const E = {
    target: sql`excluded.target`, signal: sql`excluded.signal`, signalAt: sql`excluded.signal_at`,
    fit: sql`coalesce(excluded.fit, leads.fit)`,
    personId: sql`coalesce(excluded.person_id, leads.person_id)`, companyId: sql`coalesce(excluded.company_id, leads.company_id)`,
    details: sql`leads.details || excluded.details`,
    stage: fwd("stage", ["new", "qualified", "one_shot", "sent", "replied"], !!b.stage),
    vslStage: fwd("vsl_stage", ["none", "scripted", "recorded", "rendered", "sent", "watched"], !!b.vslStage),
    replyStatus: fwd("reply_status", ["none", "opened", "watched", "replied", "booked", "won"], !!b.replyStatus),
    frontendAgent: b.frontendAgent ? sql`excluded.frontend_agent` : sql`leads.frontend_agent`,
    subtype: sql`coalesce(excluded.subtype, leads.subtype)`,
    oneShotSystem: sql`coalesce(excluded.one_shot_system, leads.one_shot_system)`,
  };
  const set = E;
  const changedWhere = sql`(leads.target, leads.signal, leads.signal_at, leads.fit, leads.person_id, leads.company_id, leads.details, leads.stage, leads.vsl_stage, leads.reply_status, leads.frontend_agent, leads.subtype, leads.one_shot_system)
    is distinct from (${E.target}, ${E.signal}, ${E.signalAt}, ${E.fit}, ${E.personId}, ${E.companyId}, ${E.details}, ${E.stage}, ${E.vslStage}, ${E.replyStatus}, ${E.frontendAgent}, ${E.subtype}, ${E.oneShotSystem})`;

  let id: string, status: "created" | "updated" | "unchanged";
  let before: any = null;
  if (upsert) {
    before = (await tx.query("select * from leads where lead_source = $1 and external_id = $2", [b.leadSource, b.externalId])).rows[0] ?? null;
    const r = await ins.onConflictDoUpdate({ target: [leads.workspaceId, leads.leadSource, leads.externalId], set: set as any, setWhere: changedWhere }).returning(returning);
    if (r[0]) { id = r[0].id; status = r[0].inserted ? "created" : "updated"; }
    else { id = before.id; status = "unchanged"; }
  } else {
    try {
      const r = await ins.returning(returning);
      id = r[0].id; status = "created";
    } catch (e: any) {
      if ((e.cause?.code ?? e.code) === "23505") throw new HttpError(409, `lead ${b.leadSource}/${b.externalId} exists (use ?upsert=true)`);
      throw e;
    }
  }

  // extension row for first-party types (class-table inheritance, 1:1 on item_id)
  const ext = extKey ? (b as any)[extKey] : undefined;
  let extChanged = false;
  if (ext) {
    const table = extKey === "funding" ? fundingSignals : ["founder", "cold_apps", "job_post"].includes(b.leadSource) ? jobPosts : b.leadSource === "investor" ? investorSignals : upworkJobs;
    const row: any = { itemId: id, workspaceId: ws, ...ext };
    for (const k of ["postedAt"]) if (row[k]) row[k] = new Date(row[k]).toISOString();
    for (const k of ["budgetMinUsd", "budgetMaxUsd", "clientSpendUsd", "clientHireRate"]) if (row[k] != null) row[k] = String(row[k]);
    if (row.amountUsd != null) row.amountUsd = Math.round(row.amountUsd);
    for (const k of ["checkMin", "checkMax"]) if (row[k] != null) row[k] = Math.round(row[k]);
    const cols = Object.keys(ext).map(k => (table as any)[k]).filter(Boolean);
    const setExt = Object.fromEntries(Object.keys(ext).filter(k => (table as any)[k]).map(k => [k, sql.raw(`excluded."${(table as any)[k].name}"`)]));
    const distinct = sql.raw(`(${cols.map((c: any) => `${getTableName(table)}."${c.name}"`).join(", ")}) is distinct from (${cols.map((c: any) => `excluded."${c.name}"`).join(", ")})`);
    const r = await db.insert(table).values(row).onConflictDoUpdate({ target: (table as any).itemId, set: setExt, setWhere: distinct }).returning({ itemId: (table as any).itemId });
    extChanged = r.length > 0;
  }
  if (status === "unchanged" && extChanged) status = "updated";

  const after = (await tx.query("select * from leads where id = $1", [id])).rows[0];
  const unifiedKeys = ["target", "signal", "signal_at", "fit", "stage", "vsl_stage", "reply_status", "person_id", "company_id", "one_shot_system",
    "source", "stop_reason", "sends", "kit_refs", "video", "job_id", "lane"];
  if (status === "created") {
    await emit(tx, { workspaceId: ws, actor, itemId: id, type: "item.found",
      data: { lead_source: b.leadSource, target: after.target, signal: after.signal, signal_at: after.signal_at, found_at: after.found_at } });
  } else if (status === "updated") {
    const diff = before ? Object.fromEntries(unifiedKeys.filter(k => JSON.stringify(before[k]) !== JSON.stringify(after[k])).map(k => [k, { from: before[k], to: after[k] }])) : {};
    const type = diff.stage && after.stage === "qualified" ? "item.qualified" : "item.updated";
    await emit(tx, { workspaceId: ws, actor, itemId: id, type, data: { ...diff, ...(extChanged ? { extension: extKey } : {}) } });
  }
  return { row: after, status };
}

/** A one-shot system key the workspace's catalog holds (one_shot_systems), else a 400 that lists the known ones. */
export async function assertOneShotSystem(tx: Tx, key: string) {
  const all = (await tx.query("select key from one_shot_systems where deleted_at is null order by sort, key")).rows.map(r => r.key as string);
  if (!all.includes(key)) throw new HttpError(400, `unknown oneShotSystem ${key} (POST /rest/oneShotSystems first)`, { known: all });
}

/** GET /rest/leads/:id?depth=1 -> item + extension row + one-shots (+ recordings) + touches + replies + events + speed. */
export async function leadDetail(tx: Tx, id: string, depth: number) {
  const item = (await tx.query("select * from leads where id = $1", [id])).rows[0];
  if (!item) throw new HttpError(404, `lead ${id} not found`);
  const out: any = camelRow(item);
  const speed = (await tx.query(`select min(sent_at) as first_sent_at,
      round(extract(epoch from (min(sent_at) - $2::timestamptz)) / 60.0, 1) as speed_to_lead_minutes,
      round(extract(epoch from ($3::timestamptz - $2::timestamptz)) / 60.0, 1) as find_lag_minutes
    from touches where item_id = $1 and status = 'sent'`, [id, item.signal_at, item.found_at])).rows[0];
  Object.assign(out, camelRow(speed));
  if (depth < 1) return out;
  const ext = (await tx.query("select extension_table from lead_sources where id = $1", [item.lead_source_id])).rows[0]?.extension_table;
  if (ext) out.extension = camelRow((await tx.query(`select * from ${ext} where item_id = $1`, [id])).rows[0] || {});
  const many = async (s: string) => (await tx.query(s, [id])).rows.map(camelRow);
  out.person = item.person_id ? camelRow((await tx.query("select * from people where id = $1", [item.person_id])).rows[0] || {}) : null;
  out.company = item.company_id ? camelRow((await tx.query("select * from companies where id = $1", [item.company_id])).rows[0] || {}) : null;
  out.oneShots = await many(`select o.*, coalesce((select json_agg(r order by r.recorded_at) from recordings r where r.one_shot_id = o.id and r.deleted_at is null), '[]') as recordings
                             from one_shots o where o.item_id = $1 and o.deleted_at is null order by o.id`);
  out.touches = await many("select * from touches where item_id = $1 order by sent_at");
  out.replies = await many("select * from replies where item_id = $1 order by received_at");
  out.events = await many("select * from events where item_id = $1 order by id");
  return out;
}
