// THE CAMPAIGN STRIP (the owner 12-20 ~02:40 Cairo: "I liked the view in leads we had before where the campaigns (which are 4 now) at the top of the leads so I can see
// all 4 campaigns and status across all leads, then as I click into each lead I see specifics"; card answers 12-20 ~02:50: exactly 4 cards, Utopia Email,
// SalesBlaster Email, LinkedIn, Network Map; Build is a step, not a campaign). One state per company per campaign, counted over EVERY company with a campaign
// row (not the 7-day list window): replied > sent > queued > waiting (reason) > blocked (reason). The same states drive the 4 dots on every lead row and the
// list filter (?lane=linkedin:waiting). Read only, cached 60 s (one pass is ~1 s on Ra).
// Sources: company_campaign (status/why, li_state/li_result, contact.team e1..e3 and li_* per person; written by oneshot/founder/job_leads.py), the touches and
// replies ledgers, the SalesBlaster daily handoff ledger (salesblaster_daily.py daily-sent.jsonl: domains handed to Max's agent) and the SalesBlaster
// dashboard reply list, the referral network map files (campaign_data.ts readNetwork), applications.db application_timing (the "last applied" line).
// Prior art: Outreach sequences overview (per sequence: active, paused, finished, bounced, replied; https://support.outreach.io/hc/en-us/articles/360032539033) and
// Apollo sequences list (https://knowledge.apollo.io/hc/en-us/articles/4409237165837) | copy
import { existsSync, readFileSync, statSync } from "node:fs";
import { withWorkspace } from "./db.ts";
import { nameKey, nameKeySql } from "./cc_join.ts";
import { readNetwork } from "./campaign_data.ts";
import { APPS_DB } from "./outcome.ts";
import { email1Counts, type Email1 } from "./email1.ts";

export type StripKey = "utopia_email" | "salesblaster_email" | "linkedin" | "network_map";
export type StripState = "replied" | "sent" | "queued" | "waiting" | "blocked";
export type Dot = { state: StripState; why: string; at?: string | null };
export type CompanyLanes = { cid: string; company: string; lanes: Record<StripKey, Dot>; last_touch: string | null; replied_at: string | null };
export const STRIP_KEYS: StripKey[] = ["utopia_email", "salesblaster_email", "linkedin", "network_map"];
export const STRIP_LABELS: Record<StripKey, string> = { utopia_email: "Utopia Email", salesblaster_email: "SalesBlaster Email", linkedin: "LinkedIn", network_map: "Network Map" };
const STATES: StripState[] = ["sent", "queued", "waiting", "blocked", "replied"];

const SB_DAILY = () => process.env.SALESBLASTER_DAILY_LEDGER || "";   // set by the drop-in eagle/deploy/eagle-server-salesblaster.conf (no home path in the public mirror); unset = no SalesBlaster sends read
const iso = (t: unknown) => { if (t == null || t === "") return null; const d = new Date(t as string); return Number.isNaN(d.getTime()) ? null : d.toISOString().replace(/\.\d{3}Z$/, "Z"); };
const later = (a: string | null, b: string | null) => (!a ? b : !b ? a : a > b ? a : b);
const dom = (d: unknown) => String(d ?? "").toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/.*$/, "") || null;

/** Domains handed to SalesBlaster (Max's agent sequences them), with the day of the handoff. */
export function sbHanded(path = SB_DAILY()): Map<string, string> {
  const m = new Map<string, string>();
  try { for (const l of readFileSync(path, "utf8").split("\n")) { if (!l.trim()) continue; const r = JSON.parse(l); if (!r.sent) continue; for (const d of r.domains ?? []) m.set(String(d).toLowerCase(), r.at ?? r.day ?? null); } } catch { /* no ledger: nothing handed */ }
  return m;
}

const reasonOf = (status: string, why: string | null): string => {
  const w = String(why ?? "").trim();
  if (status === "nocontact") return "No contact found";
  if (status === "excluded") return "Excluded" + (w ? ": " + w.split(/[.;]/)[0].slice(0, 60) : "");
  if (status === "held") { const k = w.split(":")[0].trim(); return "Held: " + (k ? k.slice(0, 50) : "no reason recorded"); }
  return w ? w.slice(0, 60) : status;
};
/** A bounce, an auto-reply or an out-of-office filed as a reply is not a reply (the replies ledger classes some of them "other"). */
const AUTO_RE = /mailer-daemon|postmaster|no-?reply@|^(undeliverable|delivery status notification|mail delivery failed|automatic reply|auto(matic)?[- ]?reply|out of (the )?office|returned mail)/i;
export const realReply = (r: { outcome?: unknown; reply_class?: unknown; sender?: unknown; subject?: unknown }) =>
  !["bounce", "unsubscribe"].includes(String(r.outcome ?? "")) && String(r.reply_class ?? "") !== "ooo" && !AUTO_RE.test(String(r.sender ?? "")) && !AUTO_RE.test(String(r.subject ?? "").trim());
const LI_WAIT: Record<string, string> = { waiting_cap: "LinkedIn daily cap", waiting_profile: "Finding the LinkedIn profile", waiting_busy: "LinkedIn desk busy", retry: "Desk retry", waiting_accept: "Waiting for accept" };

/** One company's 4 lanes (pure: the test reads it). */
export function lanesFor(k: any, x: { touches: any[]; replies: any[]; sbHanded: Map<string, string>; sbReplied: Set<string>; net: { state: string; person: string | null; at: string | null } | null }): CompanyLanes {
  const team: any[] = Array.isArray(k.team) ? k.team : [];
  const named = team.filter(m => m?.name);
  const status = String(k.status ?? "new");
  const replies = x.replies.filter(realReply);
  const emailReplies = replies.filter(r => r.channel === "email");
  const sbRep = emailReplies.filter(r => String(r.source ?? "").startsWith("fleet.message/salesblaster"));
  const utRep = emailReplies.filter(r => !String(r.source ?? "").startsWith("fleet.message/salesblaster"));
  const liRep = replies.filter(r => r.channel === "linkedin");
  const first = (rs: any[]) => rs.map(r => iso(r.received_at)).filter(Boolean).sort()[0] ?? null;
  const T = (ch: string, st: string[]) => x.touches.filter(t => t.channel === ch && st.includes(t.status));
  const maxAt = (ts: any[]) => ts.map(t => iso(t.sent_at)).filter(Boolean).sort().at(-1) ?? null;
  let last: string | null = null;

  // Utopia email: the company's own sequence (primary + team e1..e3, the email touches)
  const sentAts = [iso(k.sent_at), iso(k.e2_at), iso(k.e3_at), ...team.flatMap(m => [iso(m.e1_at), iso(m.e2_at), iso(m.e3_at)])].filter(Boolean) as string[];
  const eSent = T("email", ["sent", "bounced"]);
  const eLast = later(sentAts.sort().at(-1) ?? null, maxAt(eSent));
  last = later(last, eLast);
  const nSent = sentAts.length + eSent.length;
  const eQueued = T("email", ["queued", "drafted"]);
  const blockedWhy = reasonOf(status, k.why);
  const ut: Dot = utRep.length ? { state: "replied", why: `Replied ${String(first(utRep)).slice(0, 10)}`, at: first(utRep) }
    : nSent || k.sent_ref || status === "sent" ? { state: "sent", why: `${Math.max(nSent, 1)} sent${eLast ? ", last " + eLast.slice(0, 10) : ""}`, at: eLast }
    : eQueued.length ? { state: "queued", why: "Email 1 queued", at: iso(eQueued[0].due_at) }
    : status === "contacted" ? { state: "queued", why: "Contact found, Email 1 next send window" }
    : ["nocontact", "held", "excluded"].includes(status) ? { state: "blocked", why: blockedWhy }
    : { state: "waiting", why: "Finding contacts" };

  // SalesBlaster email: the company handed to Max's agent (daily handoff by domain); replies from its inbox
  const d = dom(k.domain), handed = d ? x.sbHanded.get(d) ?? null : null;
  const sbRepAny = sbRep.length || x.sbReplied.has(String(k.company ?? "").toLowerCase());
  const sb: Dot = sbRepAny ? { state: "replied", why: "Replied in SalesBlaster", at: first(sbRep) }
    : handed ? { state: "sent", why: `Handed to SalesBlaster ${String(handed).slice(0, 10)}`, at: iso(handed) }
    : status === "excluded" ? { state: "blocked", why: blockedWhy }
    : !d ? { state: "blocked", why: "No company domain" }
    : { state: "waiting", why: "Next SalesBlaster daily handoff" };

  // LinkedIn: the primary's connect order + every team member's, the linkedin touches
  const liStates = [k.li_state, ...team.map(m => m?.li_state)].filter(Boolean).map(String);
  const lSent = T("linkedin", ["sent"]);
  const lLast = maxAt(lSent);
  last = later(last, lLast);
  const nDone = liStates.filter(s => s === "done").length + lSent.length;
  const lQueued = liStates.filter(s => s === "queued").length + T("linkedin", ["queued", "drafted"]).length;
  const wait = liStates.find(s => LI_WAIT[s]);
  const li: Dot = liRep.length ? { state: "replied", why: "Replied on LinkedIn", at: first(liRep) }
    : nDone ? { state: "sent", why: `${nDone} connect${nDone === 1 ? "" : "s"} sent`, at: lLast }
    : lQueued ? { state: "queued", why: `${lQueued} connect${lQueued === 1 ? "" : "s"} at the desk` }
    : wait ? { state: "waiting", why: LI_WAIT[wait] }
    : status === "excluded" || status === "held" ? { state: "blocked", why: blockedWhy }
    : k.li_state === "not_queued" ? { state: "blocked", why: String(k.li_result || "Not queued").replace(/^founder contact: email leads, no LinkedIn order$/, "Founder contact, no order").slice(0, 60) }
    : liStates.some(s => s === "failed" || s === "cancelled") ? { state: "blocked", why: "Refused by the desk" }
    : !named.length ? { state: "blocked", why: "No contact found" }
    : { state: "waiting", why: "Next leads pass queues the connects" };

  // Network map: a 1st-degree connection at the company (referral ask)
  const n = x.net;
  const nm: Dot = n?.state === "sent" ? { state: "sent", why: `Referral ask sent to ${n.person ?? "a connection"}`, at: n.at }
    : n?.state === "queued" ? { state: "queued", why: `Referral ask to ${n.person ?? "a connection"} at the desk`, at: n.at }
    : n?.state === "match" ? { state: "waiting", why: `${n.person ?? "A connection"} works here` }
    : { state: "blocked", why: "No 1st-degree connection here" };
  if (n?.state === "sent") last = later(last, iso(n.at));

  const replied_at = [ut, sb, li].filter(l => l.state === "replied").map(l => l.at ?? null).filter(Boolean).sort()[0] ?? (ut.state === "replied" || sb.state === "replied" || li.state === "replied" ? "replied" : null);
  return { cid: k.company_id, company: String(k.company ?? ""), lanes: { utopia_email: ut, salesblaster_email: sb, linkedin: li, network_map: nm }, last_touch: last, replied_at };
}

export type StripCard = { key: StripKey; label: string; companies: number; counts: Record<StripState, number>; waiting_why: { why: string; n: number }[]; blocked_why: { why: string; n: number }[] };
export type Applications = { last_at: string | null; today: number; day24: number; detected: number; refused: number; as_of: string } | null;
export type Strip = { as_of: string; companies: number; leads: number; email1: Email1 | null; cards: StripCard[]; applications: Applications; personalized_urls: number; ms: number };
type Built = { strip: Strip; byLead: Map<string, CompanyLanes>; ids: Map<string, Set<string>> };

/** applications.db: the last submit, submits since Cairo midnight and in 24 h, detected not yet applied (24 h), refused (24 h). */
export async function applicationsLine(db = APPS_DB, now = Date.now()): Promise<Applications> {
  if (!existsSync(db)) return null;
  try {
    const { DatabaseSync } = await import("node:sqlite");
    const c = new DatabaseSync(db, { readOnly: true });
    try {
      const cairo = new Date(new Date(now).toLocaleString("en-US", { timeZone: "Africa/Cairo" }));
      const off = cairo.getTime() - now;   // Cairo offset in ms
      const mid = new Date(cairo); mid.setHours(0, 0, 0, 0);
      const midUtc = new Date(mid.getTime() - off).toISOString();
      const d24 = new Date(now - 864e5).toISOString();
      const r = c.prepare(`select max(submitted_at) as last_at, sum(case when submitted_at >= ? then 1 else 0 end) as today, sum(case when submitted_at >= ? then 1 else 0 end) as day24,
        sum(case when submitted_at is null and status in ('detected', 'prepared', 'retry_on_desk', 'needs_answers') and first_seen_at >= ? then 1 else 0 end) as detected,
        sum(case when status = 'refused' and first_seen_at >= ? then 1 else 0 end) as refused from application_timing`).get(midUtc, d24, d24, d24) as any;
      return { last_at: iso(r?.last_at), today: Number(r?.today ?? 0), day24: Number(r?.day24 ?? 0), detected: Number(r?.detected ?? 0), refused: Number(r?.refused ?? 0), as_of: new Date(now).toISOString() };
    } finally { c.close(); }
  } catch { return null; }
}

async function build(ws: string): Promise<Built> {
  const t0 = Date.now();
  const q = await withWorkspace(ws, async tx => ({
    k: (await tx.query(`select company_id, company, domain, status, why, li_state, li_result, sent_ref, sent_at, e2_at, e3_at, (for_url is not null and for_url <> '') as has_url,
        case when jsonb_typeof(contact->'team') = 'array' then contact->'team' else '[]'::jsonb end as team from company_campaign`)).rows,
    map: (await tx.query(`select distinct on (l.id) l.id, coalesce(k1.company_id, k2.company_id) as cid from leads l
        left join company_campaign k1 on k1.company_id = l.company_id
        left join companies co on co.id = l.company_id
        left join company_campaign k2 on k1.company_id is null and length(k2.name_key) >= 3 and k2.name_key = ${nameKeySql("co.name")}
        where l.deleted_at is null and coalesce(k1.company_id, k2.company_id) is not null order by l.id, (k1.company_id is null), k2.created_at`)).rows,
    touches: (await tx.query(`select item_id, channel, status, sent_at, due_at from touches where channel in ('email', 'linkedin') and status in ('sent', 'bounced', 'queued', 'drafted')`)).rows,
    replies: (await tx.query(`select item_id, channel, outcome, reply_class, sender, subject, received_at, source from replies where channel in ('email', 'linkedin') and item_id is not null`)).rows,
    dash: (await tx.query(`select details->'replyList' as rl from leads where external_id = 'salesblaster_dashboard' and deleted_at is null limit 1`)).rows[0]?.rl ?? null,
    email1: await email1Counts(tx).catch(() => null),
  }));
  const cidOf = new Map<string, string>(q.map.map((r: any) => [r.id, r.cid]));
  const leadsOf = new Map<string, string[]>();
  for (const [lid, cid] of cidOf) { if (!leadsOf.has(cid)) leadsOf.set(cid, []); leadsOf.get(cid)!.push(lid); }
  const group = (xs: any[]) => { const m = new Map<string, any[]>(); for (const x of xs) { const c = cidOf.get(x.item_id); if (!c) continue; if (!m.has(c)) m.set(c, []); m.get(c)!.push(x); } return m; };
  const T = group(q.touches), R = group(q.replies);
  const handed = sbHanded(), net = readNetwork();
  const sbReplied = new Set<string>((Array.isArray(q.dash) ? q.dash : []).map((x: any) => String(x?.company ?? "").toLowerCase()).filter(Boolean));
  const cards = new Map<StripKey, StripCard>(STRIP_KEYS.map(key => [key, { key, label: STRIP_LABELS[key], companies: 0, counts: { sent: 0, queued: 0, waiting: 0, blocked: 0, replied: 0 }, waiting_why: [], blocked_why: [] }]));
  const why = new Map<string, Map<string, number>>();
  const ids = new Map<string, Set<string>>(), byLead = new Map<string, CompanyLanes>();
  for (const k of q.k) {
    const cl = lanesFor(k, { touches: T.get(k.company_id) ?? [], replies: R.get(k.company_id) ?? [], sbHanded: handed, sbReplied, net: net.get(nameKey(k.company)) ?? null });
    const lids = leadsOf.get(k.company_id) ?? [];
    for (const l of lids) byLead.set(l, cl);
    for (const key of STRIP_KEYS) {
      const d = cl.lanes[key], c = cards.get(key)!;
      c.companies++; c.counts[d.state]++;
      if (d.state === "waiting" || d.state === "blocked") { const wk = key + ":" + d.state; if (!why.has(wk)) why.set(wk, new Map()); const w = why.get(wk)!; w.set(d.why, (w.get(d.why) ?? 0) + 1); }
      for (const s of [d.state, "all"]) { const ik = `${key}:${s}`; if (!ids.has(ik)) ids.set(ik, new Set()); const set = ids.get(ik)!; for (const l of lids) set.add(l); }
    }
  }
  const top = (wk: string) => [...(why.get(wk) ?? new Map()).entries()].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([w, n]) => ({ why: w, n }));
  for (const c of cards.values()) { c.waiting_why = top(c.key + ":waiting"); c.blocked_why = top(c.key + ":blocked"); }
  const strip: Strip = { as_of: new Date().toISOString().replace(/\.\d{3}Z$/, "Z"), companies: q.k.length, leads: cidOf.size, email1: q.email1, cards: [...cards.values()], applications: await applicationsLine(), personalized_urls: q.k.filter((k: any) => k.has_url).length, ms: Date.now() - t0 };
  return { strip, byLead, ids };
}

const TTL = 60_000;
const cache = new Map<string, { at: number; p: Promise<Built> }>();
/** The built strip for a workspace, 60 s cache with stale-while-revalidate (a failed build is not cached). */
export function stripBuilt(ws: string): Promise<Built> {
  const c = cache.get(ws), now = Date.now();
  if (c && now - c.at < TTL) return c.p;
  const p = build(ws);
  p.then(() => cache.set(ws, { at: Date.now(), p }), () => { if (cache.get(ws)?.p === p) cache.delete(ws); });
  if (c) { p.catch(() => {}); return c.p; }   // stale while the new one builds
  cache.set(ws, { at: now, p });
  return p;
}

export const STRIP_STATES = STATES;
/** GET /api/campaigns/strip */
export async function campaignStrip(ws: string): Promise<Strip> { return (await stripBuilt(ws)).strip; }

/** The lead ids of one lane state ("linkedin:waiting", "network_map:sent"); null = not a valid lane filter. */
export async function laneIds(ws: string, lane: string | undefined): Promise<Set<string> | null> {
  if (!lane || !/^(utopia_email|salesblaster_email|linkedin|network_map):(sent|queued|waiting|blocked|replied|all)$/.test(lane)) return null;
  return (await stripBuilt(ws)).ids.get(lane) ?? new Set();
}

/** Each row gets `dots` (the 4 lanes, state + reason), `last_touch` and `replied_at` of its company; a row with no campaign row gets none. */
export async function withDots(ws: string, rows: any[]): Promise<void> {
  if (!rows.length) return;
  try {
    const b = await stripBuilt(ws);
    for (const r of rows) { const cl = b.byLead.get(r.id); if (!cl) continue; r.dots = STRIP_KEYS.map(key => ({ key, label: STRIP_LABELS[key], ...cl.lanes[key] })); r.last_touch = cl.last_touch; r.replied_at = cl.replied_at; }
  } catch { /* rows go without dots */ }
}

/** Replied companies' leads first (the list sort: replies first, then newest). */
export async function repliedIds(ws: string): Promise<Set<string>> {
  try { const b = await stripBuilt(ws); const s = new Set<string>(); for (const [l, cl] of b.byLead) if (cl.replied_at) s.add(l); return s; } catch { return new Set(); }
}

// ---- THE INBOX (the owner 12-20: "every reply from any campaign, newest first, each with its drafted answer ready"): the replies ledger on campaign leads (email, LinkedIn),
// out-of-office, bounces and unsubscribes left out; `draft` is the answer drafted for it (eagle/replywatch/campaign_reply_drafts.py, every 5 min: drafts.json keyed by
// replies.id; nothing is sent, a send goes through the owner's exact-text approval); `draft_why` says why when no reply is needed or the draft is still coming.
export type InboxItem = { id: string; lead_id: string | null; account_id: string | null; company: string | null; title: string | null; campaign: string; sender: string | null; subject: string | null; text: string | null;
  reply_class: string | null; positive: boolean; at: string | null; draft: string | null; draft_why: string | null };
const DRAFTS = () => process.env.REPLY_DRAFTS || "/var/lib/eagle-reply-drafts/drafts.json";
let draftCache: { m: number; d: Record<string, any> } | null = null;
/** drafts.json (campaign_reply_drafts.py), read once per change. */
/** The line a draft-less item shows: the facts pass's own words (v2: "Accepted on calendar: ...", "No reply needed: availability submitted ..."), else why no reply. */
export function whyOf(d: any): string | null {
  if (!d) return "Draft not ready yet";
  if (d.draft) return null;
  if (d.action === "accepted" || d.action === "accept_invite" || /^No reply needed/.test(String(d.why ?? ""))) return String(d.why ?? "");
  return d.reply_needed === false ? "No reply needed: " + String(d.why ?? "") : "Draft not ready yet";
}
export function readDrafts(path = DRAFTS()): Record<string, any> {
  try { const m = statSync(path).mtimeMs; if (draftCache?.m === m) return draftCache.d; draftCache = { m, d: JSON.parse(readFileSync(path, "utf8")) }; return draftCache.d; } catch { return {}; }
}
export async function campaignInbox(ws: string, n = 30): Promise<{ items: InboxItem[]; total: number }> {
  const rows = await withWorkspace(ws, async tx => (await tx.query(`select r.id, r.item_id, r.channel, r.sender, r.subject, left(r.body, 1200) as body, r.reply_class, r.outcome, r.received_at, r.source,
      case when l.stage = 'converted' then coalesce(l.account_id, r.account_id) end as account_id, coalesce(l.details->>'title', l.details->>'role', l.target) as title, coalesce(c.name, l.details->>'company', l.target) as company
      from replies r left join leads l on l.id = r.item_id left join companies c on c.id = l.company_id
      where r.channel in ('email', 'linkedin') and coalesce(r.outcome, '') not in ('bounce', 'unsubscribe') and coalesce(r.reply_class, '') <> 'ooo' and r.item_id is not null
      order by r.received_at desc nulls last limit 300`)).rows.filter(realReply));
  const seen = new Set<string>();   // the same reply read by two mail paths (one with the display name) is one reply
  const uniq = rows.filter((r: any) => { const k = `${r.item_id}|${iso(r.received_at)}|${String(r.subject ?? "").toLowerCase()}`; if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, n);
  const POS = new Set(["hiring", "project-need", "positive", "booked", "hired"]);
  const drafts = readDrafts();
  const items = uniq.map((r: any): InboxItem => ({ id: String(r.id), lead_id: r.item_id ?? null, account_id: r.account_id ? String(r.account_id) : null, company: r.company ?? null, title: r.title ?? null,
    campaign: r.channel === "linkedin" ? "LinkedIn" : String(r.source ?? "").startsWith("fleet.message/salesblaster") ? "SalesBlaster Email" : "Utopia Email",
    sender: r.sender ?? null, subject: r.subject ?? null, text: r.body ?? null, reply_class: r.reply_class ?? null, positive: POS.has(String(r.reply_class ?? "")) || POS.has(String(r.outcome ?? "")),
    at: iso(r.received_at), draft: drafts[String(r.id)]?.draft ?? null,
    draft_why: whyOf(drafts[String(r.id)]) }));
  return { items, total: items.length };
}
