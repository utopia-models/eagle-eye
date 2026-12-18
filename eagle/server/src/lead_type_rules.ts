// Ask 12126 (the owner 12-17: "review every application and lead that comes in to optimize the lead type on the spot"): change one lead's type from its row and save it as a rule,
// so every later lead of the same company (or job-board host) reads the new type. The type words are the existing ones (typeLabel: Job boards, Upwork, Investor, Contracts).
// Store: workspace setting `lead_type_rules` next to `job_rules` (RLS, same API door); read at list time, so a saved rule shows on the next page load with no restart.
// Prior art: Gmail filters (one criteria block per rule, "also apply to matching") | https://support.google.com/mail/answer/6579 | copy
import type { Context, Hono } from "hono";
import { withWorkspace, HttpError } from "./db.ts";
import { readWorkspace, need } from "./app.ts";
import { settingsOf, put } from "./product.ts";
import { typeLabel, leadType } from "./lead_label.ts";

export type TypeRule = { by: "company" | "host"; value: string; type: string; at: string };
/** The stored kinds a row may be moved to (one per label in lead_label.typeLabel). */
export const SETTABLE: readonly string[] = ["founder", "upwork", "investor", "gov_contract"];
const hostOf = (u: unknown) => { try { return new URL(String(u)).host.replace(/^www\./, "").toLowerCase(); } catch { return ""; } };
const co = (v: unknown) => String(v ?? "").replace(/\s+/g, " ").trim().toLowerCase();

/** Reads throw on a DB fault: a save must never rewrite the list from an empty read. List-time callers catch (withTypeRules). */
export async function typeRulesOf(ws: string): Promise<TypeRule[]> {
  const r = (await settingsOf(ws)).lead_type_rules?.rules; return Array.isArray(r) ? r.filter((x: any) => x && SETTABLE.includes(x.type) && (x.by === "company" || x.by === "host") && x.value) : [];
}
/** The first rule that matches a row (company name, else the posting's host). */
export const ruleFor = (rules: TypeRule[], row: { client?: unknown; url?: unknown }): TypeRule | null =>
  rules.find(r => r.by === "company" && r.value === co(row.client)) ?? rules.find(r => r.by === "host" && r.value === hostOf(row.url)) ?? null;

/** Rows keep their stored kind; the label and lead_type follow the saved rule, with `type_rule` saying which rule did it. */
export async function withTypeRules(ws: string, rows: any[]): Promise<void> {
  const rules = await typeRulesOf(ws).catch(() => [] as TypeRule[]); if (!rules.length) return;
  for (const r of rows) { const m = ruleFor(rules, r); if (m) { r.type_label = typeLabel(m.type); r.lead_type = leadType(m.type); r.type_rule = { by: m.by, value: m.value, type: m.type, at: m.at }; } }
}

export function leadTypeRoutes(app: Hono<any>) {
  app.get("/api/workspace/lead-type", async c => { const { ws } = await readWorkspace(c); return c.json({ rules: await typeRulesOf(ws), types: SETTABLE.map(k => ({ key: k, label: typeLabel(k) })) }); });
  app.post("/api/workspace/lead-type", async (c: Context) => {
    const { ws, key } = await readWorkspace(c); if (key) need(key, "leads", "write");
    const b = (await c.req.json().catch(() => ({}))) as any, id = String(b.lead ?? ""), type = String(b.type ?? "");
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) throw new HttpError(400, "lead: a lead id is needed");
    if (!SETTABLE.includes(type)) throw new HttpError(400, `type: one of ${SETTABLE.join(", ")}`);
    const l = await withWorkspace(ws, async tx => (await tx.query("select target, coalesce(details->>'link', details->>'url') as url from leads where id = $1 and deleted_at is null", [id])).rows[0]);
    if (!l) throw new HttpError(404, "no such lead");
    const company = co(l.target), host = hostOf(l.url);
    const rule: TypeRule | null = company ? { by: "company", value: company, type, at: new Date().toISOString() } : host ? { by: "host", value: host, type, at: new Date().toISOString() } : null;
    if (!rule) throw new HttpError(400, "this lead has no company or job-board host to match on");
    const rest = (await typeRulesOf(ws)).filter(r => !(r.by === rule.by && r.value === rule.value));
    await put(ws, "lead_type_rules", { rules: [rule, ...rest].slice(0, 500) });
    return c.json({ rule, type_label: typeLabel(type), lead_type: leadType(type) });
  });
}
