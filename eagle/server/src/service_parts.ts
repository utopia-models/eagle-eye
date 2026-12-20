// THE THREE PARTS (the owner 12-20 ~21:15 Cairo: "let's standardize these terms and make it clear in Eagle Eye as well... for job boards, each of these running.
// For some people, they may only need Auto-Apply."). The standard names, used everywhere in Eagle Eye (app, eagleeye.sh, docs):
//   Auto-Apply        Eagle Eye applies to the job-board post (applications.db / the lead's outcome: submitted, proposal sent, applying)
//   Direct Outreach   the 4 hiring-team campaigns: Utopia Email, SalesBlaster Email, LinkedIn, Network Map (campaign_strip.ts dots)
//   Personalized URL  the FOR page with a demo, built for the role (company_campaign.for_url; campaign_data.ts lanes "build")
// Each job lead carries `parts` (one chip each with its real state); the per-account setting (workspace_settings 'service_parts': { mode }) is "all"
// (the default, Full Service) or "auto_apply" (a self-serve account that only wants Auto-Apply): Direct Outreach and Personalized URL then read "Off"
// and the account's Google sends hold (google_connect.ts sendGuard). Read only otherwise.
// Prior art: Teal / Simplify job tracker status chips per application, Outreach per-prospect sequence state | copy
import type { Hono } from "hono";
import { withWorkspace, HttpError, type Tx } from "./db.ts";
import { readWorkspace } from "./app.ts";
import { signedInEmail } from "./identity.ts";

export type PartKey = "auto_apply" | "direct_outreach" | "personalized_url";
export type PartsMode = "all" | "auto_apply";
export type PartState = "replied" | "sent" | "live" | "queued" | "waiting" | "blocked" | "off";
export type Part = { key: PartKey; label: string; state: PartState; why: string; at?: string | null; url?: string | null; dots?: any[] };
export const PART_KEYS: PartKey[] = ["auto_apply", "direct_outreach", "personalized_url"];
export const PART_LABELS: Record<PartKey, string> = { auto_apply: "Auto-Apply", direct_outreach: "Direct Outreach", personalized_url: "Personalized URL" };
export const MODES: PartsMode[] = ["all", "auto_apply"];
const OFF = "Off: this account runs Auto-Apply only";
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const day = (t: unknown) => { const d = t ? new Date(String(t)) : null; return d && !Number.isNaN(d.getTime()) ? `${d.getUTCDate()} ${MON[d.getUTCMonth()]}` : ""; };   // "20 Dec"

/** Auto-Apply from the lead's outcome (outcome.ts outcomeOf). */
export function autoApplyPart(o: { key?: string; label?: string; at?: string | null; stop_reason?: string | null } | null | undefined): Part {
  const b = { key: "auto_apply" as const, label: PART_LABELS.auto_apply };
  const k = o?.key ?? "new";
  if (k === "replied") return { ...b, state: "replied", why: "Applied, they replied", at: o?.at ?? null };
  if (k === "submitted" || k === "sent") return { ...b, state: "sent", why: `${k === "sent" && o?.label && o.label !== "Sent" ? o.label : "Applied"}${o?.at ? " " + day(o.at) : ""}`, at: o?.at ?? null };
  if (k === "applying") return { ...b, state: "queued", why: o?.label || "Applying" };
  if (o?.stop_reason) return { ...b, state: "blocked", why: String(o.stop_reason).slice(0, 80) };
  return { ...b, state: "waiting", why: "Not applied yet" };
}

/** Direct Outreach from the 4 campaign dots (campaign_strip.ts withDots): replied > sent > queued > waiting > blocked. */
export function outreachPart(dots: { key: string; label?: string; state: string; why: string }[] | null | undefined, mode: PartsMode = "all"): Part {
  const b = { key: "direct_outreach" as const, label: PART_LABELS.direct_outreach };
  if (mode === "auto_apply") return { ...b, state: "off", why: OFF };
  if (!dots?.length) return { ...b, state: "waiting", why: "No hiring-team campaign yet; the next leads pass makes it" };
  const n = (s: string) => dots.filter(d => d.state === s).length;
  const state: PartState = n("replied") ? "replied" : n("sent") ? "sent" : n("queued") ? "queued" : n("waiting") ? "waiting" : "blocked";
  const running = dots.filter(d => ["sent", "replied", "queued"].includes(d.state)).length;
  const why = state === "replied" ? "They replied" : state === "blocked" ? `Blocked: ${dots[0]?.why ?? "no contact"}` : `${running} of ${dots.length} running`;
  return { ...b, state, why, dots };
}

/** Personalized URL from the lead's build lane (campaign_data.ts lanesOf, key "build"). */
export function urlPart(lanes: { key: string; state: string; text: string; url?: string | null; at?: string | null }[] | null | undefined, mode: PartsMode = "all"): Part {
  const b = { key: "personalized_url" as const, label: PART_LABELS.personalized_url };
  if (mode === "auto_apply") return { ...b, state: "off", why: OFF };
  const l = lanes?.find(x => x.key === "build");
  if (!l) return { ...b, state: "waiting", why: "Not built yet" };
  if (l.state === "live" && l.url) return { ...b, state: "live", why: `Live${l.at ? " since " + day(l.at) : ""}`, url: /^https:\/\//.test(l.url) ? l.url : null, at: l.at ?? null };
  return { ...b, state: l.state === "blocked" ? "blocked" : "waiting", why: /not built yet/i.test(String(l.text)) ? "Not built yet" : String(l.text || "Not built yet").replace(/\/for page/g, "Personalized URL") };
}

export function partsOf(r: any, mode: PartsMode = "all"): Part[] {
  return [autoApplyPart(r.outcome), outreachPart(r.dots, mode), urlPart(r.lanes, mode)];
}

export const modeOf = (v: any): PartsMode => (v?.mode === "auto_apply" ? "auto_apply" : "all");
/** The account's setting, inside a workspace transaction. */
export async function partsModeTx(tx: Tx): Promise<PartsMode> {
  return modeOf((await tx.query("select value from workspace_settings where key = 'service_parts'")).rows[0]?.value);
}
export async function partsMode(ws: string): Promise<PartsMode> {
  try { return await withWorkspace(ws, partsModeTx); } catch { return "all"; }
}

/** Each lead row gets `parts` (after withOutcome, withCampaigns and withDots ran) and `parts_mode`. */
export async function withParts(ws: string, rows: any[]): Promise<void> {
  if (!rows.length) return;
  const mode = await partsMode(ws);
  for (const r of rows) { r.parts = partsOf(r, mode); r.parts_mode = mode; }
}

/** GET/PUT /api/settings/parts: { mode: "all" | "auto_apply" }. */
export function partsRoutes(app: Hono<any>) {
  app.get("/api/settings/parts", async c => {
    const { ws } = await readWorkspace(c);
    return c.json({ mode: await partsMode(ws), labels: PART_LABELS, modes: MODES });
  });
  app.put("/api/settings/parts", async c => {   // a signed-in person only (same rule as the Google sending switch), never an API key or the open read
    const { ws, key } = await readWorkspace(c);
    if (key || !(await signedInEmail(c))) throw new HttpError(403, "a signed-in person changes this, not an API key");
    const b: any = await c.req.json().catch(() => ({}));
    if (!MODES.includes(b.mode)) throw new HttpError(400, `mode must be one of ${MODES.join(", ")}`);
    await withWorkspace(ws, tx => tx.query(`insert into workspace_settings (workspace_id, key, value) values ($1, 'service_parts', $2::jsonb)
      on conflict (workspace_id, key) do update set value = excluded.value, updated_at = now()`, [ws, JSON.stringify({ mode: b.mode })]));
    return c.json({ mode: b.mode });
  });
}
