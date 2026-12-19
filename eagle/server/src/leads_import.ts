// The adapter feed: POST /api/v2/leads/import. Any agent, script or CSV export writes Leads through this one door.
// A row is {source, external_id, company, ...}; the key's workspace is the only workspace it can write; (workspace, source, external_id) is the idempotency key,
// so the same file posted twice changes nothing the second time. Rows go through the same typed write path every hunter uses (hunts.ts upsertLead).
import { HttpError, type Tx } from "./db.ts";
import { upsertLead } from "./hunts.ts";
import { parseCsv } from "./linkedin.ts";
import type { Actor } from "./keys.ts";

export const IMPORT_MAX = 1000;
export type ImportRow = { source: string; external_id: string; company: string; title?: string; url?: string; signal_at?: string; stage?: string; fit?: number | string; domain?: string;
  contact_name?: string; contact_email?: string; contact_title?: string; notes?: string; location?: string; description?: string; [k: string]: unknown };
export type ImportResult = { received: number; created: number; updated: number; unchanged: number; failed: number; rows: { index: number; status: string; id?: string; error?: string }[] };

const STAGES = new Set(["new", "qualified", "one_shot", "sent", "replied", "passed"]);
const ALIAS: Record<string, string> = { externalid: "external_id", id: "external_id", name: "company", company_name: "company", companyname: "company", role: "title", signal: "title", link: "url",
  signalat: "signal_at", posted_at: "signal_at", date: "signal_at", email: "contact_email", contact: "contact_name", person: "contact_name", fullname: "contact_name", full_name: "contact_name", website: "domain",
  desc: "description", job_description: "description", jobdescription: "description", loc: "location" };
const norm = (k: string) => { const x = k.trim().toLowerCase().replace(/[\s-]+/g, "_"); return ALIAS[x] ?? ALIAS[x.replace(/_/g, "")] ?? x.replace(/_([a-z])/g, (_, c) => "_" + c); };

/** A JSON body (an array, or {leads: []}) or a CSV with a header row (source, external_id, company, ...). Header names are case-insensitive. */
export function parseImportBody(contentType: string, text: string): Record<string, unknown>[] {
  const t = text.trim();
  if (!t) throw new HttpError(400, "empty body");
  if (/csv|text\/plain/i.test(contentType) || (!/json/i.test(contentType) && !/^[\[{]/.test(t))) {
    const rows = parseCsv(t);
    if (rows.length < 2) throw new HttpError(400, "a CSV needs a header row and at least one row");
    const head = rows[0].map(norm);
    return rows.slice(1).map(r => Object.fromEntries(head.map((k, i) => [k, (r[i] ?? "").trim()]).filter(([, v]) => v !== "")));
  }
  let j: unknown;
  try { j = JSON.parse(t); } catch { throw new HttpError(400, "body is neither JSON nor CSV"); }
  const arr = Array.isArray(j) ? j : Array.isArray((j as any)?.leads) ? (j as any).leads : null;
  if (!arr) throw new HttpError(400, "send a JSON array of leads, or {\"leads\": [...]}, or a CSV");
  return arr.map((o: any) => (o && typeof o === "object" ? Object.fromEntries(Object.entries(o).map(([k, v]) => [norm(k), v])) : o));
}

function toHuntItem(r: Record<string, any>, existingAt: Date | null) {
  const source = String(r.source ?? "").trim(), ext = String(r.external_id ?? "").trim(), company = String(r.company ?? "").trim();
  if (!source) throw new Error("source is required");
  if (!ext) throw new Error("external_id is required");
  if (!company) throw new Error("company is required");
  const at = r.signal_at ? new Date(r.signal_at) : existingAt ?? new Date();   // no date sent: a row seen before keeps its own date, so a re-import changes nothing
  if (Number.isNaN(+at)) throw new Error("signal_at must be a date");
  const stage = r.stage ? String(r.stage).toLowerCase() : undefined;
  if (stage && !STAGES.has(stage)) throw new Error(`stage must be one of ${[...STAGES].join(", ")}`);
  const fit = r.fit === undefined || r.fit === "" ? undefined : Number(r.fit);
  if (fit !== undefined && !(Number.isInteger(fit) && fit >= 0 && fit <= 100)) throw new Error("fit is a whole number 0 to 100");
  const title = String(r.title || "").trim() || `Lead from ${source}`, iso = at.toISOString();
  const email = r.contact_email ? String(r.contact_email).trim() : "";
  return {
    leadSource: "founder", externalId: `${source}:${ext}`.slice(0, 500), target: company, signal: title, signalAt: iso, source: "import", ...(stage ? { stage } : {}), ...(fit !== undefined ? { fit } : {}),
    company: { name: company, ...(r.domain ? { domain: String(r.domain).trim() } : {}) },
    ...(r.contact_name ? { person: { fullName: String(r.contact_name).trim(), ...(email ? { email } : {}), ...(r.contact_title ? { title: String(r.contact_title) } : {}) } } : {}),
    jobPost: { title, board: source, postedAt: iso, sourceUrl: String(r.url || `import:${source}:${ext}`), ...(r.location ? { location: String(r.location).trim().slice(0, 200) } : {}) },
    // location and description feed the job rules (Data > Jobs I look for) the same way a board poller's post does (job_rules.ts reads details.location / details.desc)
    details: { post: true, src: source, import: { source, external_id: ext }, ...(r.url ? { link: String(r.url) } : {}), ...(r.notes ? { notes: String(r.notes) } : {}),
      ...(r.location ? { location: String(r.location).trim().slice(0, 200) } : {}), ...(r.description ? { desc: String(r.description).slice(0, 20000) } : {}) },
  };
}

/** Write the rows into the workspace. A bad row is reported and skipped (its own savepoint); the rest still land. */
export async function importLeads(tx: Tx, ws: string, actor: Actor, raw: Record<string, unknown>[]): Promise<ImportResult> {
  if (raw.length > IMPORT_MAX) throw new HttpError(400, `at most ${IMPORT_MAX} rows per call`);
  // a workspace made after the seed has no lead type yet: give it the one the importer writes
  await tx.query(`insert into lead_sources (workspace_id, key, label, icon, version, extension_table, fields_schema, account_rules)
    values ($1, 'founder', 'Leads', 'job', '0.2.0', 'job_posts', '{}'::jsonb, '{"kind":"client","account_when":{"reply_status":"won"}}'::jsonb) on conflict (workspace_id, key) do nothing`, [ws]);
  const out: ImportResult = { received: raw.length, created: 0, updated: 0, unchanged: 0, failed: 0, rows: [] };
  for (let i = 0; i < raw.length; i++) {
    await tx.query("savepoint lead_row");
    try {
      const row: any = raw[i] ?? {};
      const key = `${String(row.source ?? "").trim()}:${String(row.external_id ?? "").trim()}`.slice(0, 500);
      const prev = (await tx.query("select signal_at from leads where lead_source = 'founder' and external_id = $1", [key])).rows[0];
      const r = await upsertLead(tx, ws, actor, toHuntItem(row, prev?.signal_at ?? null), true);
      await tx.query("release savepoint lead_row");
      const st = String((r as any).status ?? "updated");
      if (st === "created") out.created++; else if (st === "unchanged") out.unchanged++; else out.updated++;
      out.rows.push({ index: i, status: st, id: (r as any).row?.id });
    } catch (e: any) {
      await tx.query("rollback to savepoint lead_row");
      out.failed++;
      out.rows.push({ index: i, status: "failed", error: e instanceof HttpError ? (e.extra?.issues ? `${e.message}: ${JSON.stringify(e.extra.issues).slice(0, 200)}` : e.message) : String(e?.message ?? e).slice(0, 200) });
    }
  }
  return out;
}
