// fleet#17290 (self-host course Module 5: the account page answered 404): GET /account-data/:ref, the data the account page (ui/account-web, served at
// /account/?a=<ref>) reads, built from this server's own tables. On the hosted app the Python UI server answers this path with the owner's live phone,
// WhatsApp and Gmail threads (eagle/ui/account_page.py); a self-host has none of those, so its threads are the workspace's own replies and touches
// (what Connect Google and the agents' POST /rest/replies and /rest/touches write), its company card is accountCompany, and its Prep is account_interviews.
// Same JSON shape as account_page.build, so the one page renders both. Prior art: Front / HubSpot contact timeline (one thread per channel plus all) | copy.
import { withWorkspace, type Tx } from "./db.ts";
import { buildAccounts } from "./accounts.ts";
import { accountCompany } from "./account_company.ts";

const LABEL: Record<string, string> = { email: "Email", linkedin: "LinkedIn", sms: "SMS", rcs: "SMS", whatsapp: "WhatsApp", call: "Calls", phone: "Calls", upwork: "Upwork" };
const iso = (d: unknown) => (d ? new Date(d as string).toISOString() : null);
type Msg = { id: string; dir: "in" | "out"; text: string; at: string; sender: { name: string; kind: string }; state: string | null; att: unknown[]; via: string; subject?: string | null; source?: string | null };

/** The workspace's account rows the page matches a ref against (the same rule as account_page.build: id, Twenty id, name, or a name prefix). */
export function findAccount(rows: any[], ref: string): any | null {
  const r = ref.toLowerCase();
  return rows.find(x => [x.id, x.accountId, x.twentyId, x.name].includes(ref)) ?? rows.find(x => String(x.name ?? "").toLowerCase().startsWith(r)) ?? null;
}

async function threadsOf(tx: Tx, row: any, first: string): Promise<{ id: string; label: string; messages: Msg[]; latest: Msg | null; live: boolean; order?: "newest" }[]> {
  const acc = row.accountId ?? null, item = row.itemId ?? null;
  const where = "(($1::uuid is not null and account_id = $1) or ($2::uuid is not null and item_id = $2))";
  const ins = (await tx.query(`select id, channel, body, received_at, sender, subject, source from replies where ${where} order by received_at`, [acc, item])).rows;
  const outs = (await tx.query(`select id, channel, coalesce(sent_at, due_at, created_at) as at, status, details from touches where ${where} order by 3`, [acc, item])).rows;
  const msgs: Msg[] = [
    ...ins.map((r: any): Msg => ({ id: "r" + r.id, dir: "in", text: r.body ?? "", at: iso(r.received_at)!, sender: { name: r.sender || first, kind: "contact" }, state: null, att: [], via: r.channel, subject: r.subject ?? null, source: r.source ?? null })),
    ...outs.map((t: any): Msg => ({ id: "t" + t.id, dir: "out", text: String(t.details?.body ?? t.details?.text ?? t.details?.subject ?? t.details?.step ?? ""), at: iso(t.at)!, sender: { name: String(t.details?.from ?? t.details?.by ?? "You"), kind: t.details?.agent ? "agent" : "human" },
      state: t.status ?? null, att: [], via: t.channel, subject: t.details?.subject ?? null })),
  ].filter(m => m.at);
  const by = new Map<string, Msg[]>();
  for (const m of msgs) { const k = LABEL[m.via] ? (m.via === "rcs" ? "sms" : m.via === "phone" ? "call" : m.via) : m.via; (by.get(k) ?? by.set(k, []).get(k)!).push(m); }
  type T = { id: string; label: string; messages: Msg[]; latest: Msg | null; live: boolean; order?: "newest" };
  const threads: T[] = [...by.entries()].map(([k, ms]) => { ms.sort((a, b) => a.at.localeCompare(b.at)); return { id: k, label: LABEL[k] ?? k, messages: ms, latest: ms.at(-1) ?? null, live: true }; });
  if (!threads.some(t => t.id === "email")) threads.push({ id: "email", label: "Email", messages: [], latest: null, live: true });
  const merged = msgs.slice().sort((a, b) => b.at.localeCompare(a.at));
  if (merged.length) threads.unshift({ id: "all", label: "All channels", messages: merged, latest: merged[0], live: true, order: "newest" });
  return threads;
}

const list = (v: unknown): any[] => (Array.isArray(v) ? v : []);
/** An agent writes whatever prep it has; the page reads every list field, so a missing one is an empty list (a partial pack blanked the page). */
export function prepOf(p: any, r: any = {}) {
  if (!p || typeof p !== "object") return null;
  const co = p.company && typeof p.company === "object" ? p.company : {};
  return { ...p, title: String(p.title ?? r.title ?? r.role ?? "Interview"), role: String(p.role ?? r.role ?? ""), format: String(p.format ?? r.format ?? ""), rules: String(p.rules ?? ""),
    company: { what: String(co.what ?? ""), stage: String(co.stage ?? ""), products: list(co.products) },
    questions: list(p.questions).map((q: any) => ({ ...q, q: String(q?.q ?? ""), a: String(q?.a ?? ""), ...(q?.outline ? { outline: list(q.outline) } : {}) })),
    ask: list(p.ask), doDont: list(p.doDont ?? p.dont), tips: list(p.tips), sources: list(p.sources) };
}

async function interviewsOf(tx: Tx, row: any, company: string | null) {
  const rs = (await tx.query(`select id, company, title, role, format, starts_at, venue, prep, source from account_interviews
      where ($1::uuid is not null and account_id = $1) or ($2::text is not null and lower(company) = lower($2)) order by starts_at desc nulls last, created_at desc limit 20`, [row.accountId ?? null, company])).rows;
  return rs.map((r: any) => ({ id: r.id, company: r.company, title: r.title, role: r.role, format: r.format, startsAt: iso(r.starts_at), venue: r.venue, prep: prepOf(r.prep, r), source: r.source ?? null }));
}

/** The account page's data for one ref in one workspace, or null when no account matches. */
export async function accountData(ws: string, ref: string) {
  const book = await buildAccounts(ws);
  const row = findAccount(book.rows, ref);
  if (!row) return null;
  return withWorkspace(ws, async tx => {
    const first = String(row.name ?? "").split(/\s+/)[0] || "Contact";
    let company: any = null, companyError: string | null = null;
    if (row.accountId) { try { company = await accountCompany(tx, row.accountId); } catch (e: any) { companyError = String(e?.message ?? e).slice(0, 160); } }
    const coName = company?.company?.name ?? row.company ?? (row.person ? null : row.name) ?? null;
    return {
      account: { id: row.id, name: row.name, relationship: row.relationship, type: row.type ?? null, status: row.status ?? null, mode: row.mode ?? null, next: row.next ?? null, twentyId: row.twentyId ?? null },
      threads: await threadsOf(tx, row, first), videos: row.videos ?? [], student: null, hub: null, twenty: null, linked: false, readAt: new Date().toISOString(),
      sources: [], sends: [], youtube: [], youtubeError: null, activity: [], activityError: null, company, companyError,
      interviews: await interviewsOf(tx, row, coName),
    };
  });
}
