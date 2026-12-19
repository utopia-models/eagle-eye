// Ask 10776 (the owner 12-13, multi-threading: "emailing and LinkedIn connecting with as many people within target companies as possible"): the lead row shows
// EVERY person the fleet reaches at the company, each with their own timeline (Utopia email step 1 / 2 / 3, the LinkedIn connect and its result, a pause on reply).
// Source: company_campaign.contact.team, written by oneshot/founder/job_leads.py (team_send / team_li / team_li_sync); (the stored `primary` flag only says whose timeline sits in the row's columns sent_at, e2_at, e3_at, li_*, so it is read from there; it is never shown or ranked). Prior art: the Outreach / Apollo account view, one
// row per prospect with their own sequence steps. Read only; one query per page of rows.
import { withWorkspace } from "./db.ts";
import { ccJoin } from "./cc_join.ts";

export type PersonStep = { kind: "email_1" | "email_2" | "email_3" | "linkedin_connect" | "paused"; at: string | null; state: string | null };
export type CompanyPerson = { name: string; role: string | null; slot: string | null; email: string | null; linkedin: string | null;
  state: string | null; why: string | null; timeline: PersonStep[] };

const s = (v: unknown) => (v == null || v === "" ? null : String(v));

/** the owner 12-17: "There is no such thing as lead contact": people are ordered by relevance to the job (engineering leaders and engineers, then product / COO,
 *  other executives and recruiters, founders after them, the rest last), never by a primary. Mirrors oneshot/founder/contacts.py RELEVANCE. */
const TIERS: [string, RegExp][] = [
  ["hiring_manager", /hiring manager|\b(?:engineering|eng|software|development|dev)\s+manager\b|\b(?:tech|technical|team|engineering|eng)\s+lead\b|director.*eng/i],
  ["eng_leader", /\bcto\b|chief technology|\b(?:vp|svp|vice president|head)\b.*\b(?:eng\w*|technology|platform|software|ai|data)\b/i],
  ["engineer", /\b(?:engineer|developer|programmer)\b/i],
  ["product", /\bproduct\b|\bcoo\b|chief operating/i],
  ["exec", /\bc[oiprmd]o\b|\bchief\b|\bpresident\b|\b(?:vp|svp|vice president|head|director)\b|general manager|\bpartner\b|\bowner\b/i],
  ["recruiter", /recruit|\btalent\b|sourcer|head of people/i],
  ["founder", /founder|\bceo\b|chief executive/i],
];
const ORDER = ["hiring_manager", "eng_leader", "engineer", "product", "exec", "recruiter", "founder"];
export function relevanceRank(role: string | null, slot: string | null): number {
  const byRole = TIERS.find(([, rx]) => rx.test(role ?? ""))?.[0];
  const k = byRole ?? (slot && ORDER.includes(slot) ? slot : null);
  return k ? ORDER.indexOf(k) : ORDER.length;
}

/** One company_campaign row (contact jsonb + the first-stored person's columns) -> the people with their timelines, most relevant first. */
export function peopleOf(k: any): CompanyPerson[] {
  const c = k?.contact ?? {};
  const team: any[] = Array.isArray(c.team) ? c.team : [];
  const out: CompanyPerson[] = [];
  for (const m of team) {
    const prim = !!m.primary;
    const at = (step: string) => prim ? s(step === "e1" ? k.sent_at : k[`${step}_at`]) : s(m[`${step}_at`]);
    const tl: PersonStep[] = [];
    for (const [step, kind] of [["e1", "email_1"], ["e2", "email_2"], ["e3", "email_3"]] as const) { const t = at(step); if (t) tl.push({ kind, at: t, state: "sent" }); }
    const liOrder = prim && k.li_order && k.li_order !== "-" ? k.li_order : m.li_order;
    if (liOrder) tl.push({ kind: "linkedin_connect", at: s(prim && k.li_order && k.li_order !== "-" ? k.li_at : m.li_at), state: s(prim && k.li_order && k.li_order !== "-" ? k.li_state : m.li_state) });
    if (m.state === "paused") tl.push({ kind: "paused", at: null, state: s(m.why) });
    out.push({ name: String(m.name ?? ""), role: s(m.role), slot: s(m.slot), email: s(m.email), linkedin: s(m.linkedin), state: s(m.state), why: s(m.why), timeline: tl });
  }
  if (!out.length && c.person?.name)
    out.push({ name: String(c.person.name), role: s(c.person.role), slot: null, email: s(c.email), linkedin: s(c.person.linkedin), state: null, why: null,
      timeline: [k.sent_at && { kind: "email_1", at: s(k.sent_at), state: "sent" }, k.e2_at && { kind: "email_2", at: s(k.e2_at), state: "sent" },
        k.e3_at && { kind: "email_3", at: s(k.e3_at), state: "sent" }].filter(Boolean) as PersonStep[] });
  return out.map((p, i) => ({ p, i })).sort((a, b) => relevanceRank(a.p.role, a.p.slot) - relevanceRank(b.p.role, b.p.slot) || a.i - b.i).map(x => x.p);
}

/** Every row of the page gets `people` (the company's team, or [] when the lead has no company_campaign row). A failed read leaves the rows without it. */
export async function withPeople(ws: string, rows: any[]): Promise<void> {
  if (!rows.length) return;
  try {
    const rs = await withWorkspace(ws, async tx => (await tx.query(`select l.id, k.contact, k.sent_at, k.e2_at, k.e3_at, k.li_order, k.li_state, k.li_at
        from leads l ${ccJoin()} where l.id = any($1::uuid[]) and k.company_id is not null`, [rows.map(r => r.id)])).rows);
    const m = new Map(rs.map((r: any) => [r.id, peopleOf(r)]));
    for (const r of rows) r.people = m.get(r.id) ?? [];
  } catch { /* no company_campaign read on this login: rows go without people */ }
}
