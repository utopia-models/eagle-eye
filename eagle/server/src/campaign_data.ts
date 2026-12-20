// fleet-u79fj (the owner 12-14: "For email and LinkedIn campaigns we are going to be doing way more than a couple emails so just have a component to show data for
// Utopia Email Campaign, Salesblaster Email Campaign, and LinkedIn Campaign"). THE CAMPAIGN CARDS: one aggregate per campaign type per lead, instead of a list of
// every email, plus the same three as a 7-day overview. Each card: people reached, touches sent, bounced, opened (null = not tracked), replied, positive,
// last touch, next touch; it expands to the per-person, per-touch detail.
// Sources (read only, nothing guessed; a source that cannot be read leaves its numbers out, never zero):
//   Utopia email        the unified scoreboard (oneshot/founder/campaign_track.py -> campaigns/track.json: `ledger` = every tenant_mail send per recipient,
//                       `utopia.daily` = the 7-day series), the company's people (company_campaign.contact.team: names, Utopia email step 1-3 times), the touches ledger
//                       (email touches: queued = next, bounced, failed), the replies table (email; positive = reply_class hiring / project-need or outcome positive).
//   SalesBlaster email  the SalesBlaster reader's campaign rows on the lead (salesblaster.ts) and the scoreboard's `salesblaster` totals.
//   LinkedIn            the touches ledger, channel linkedin: only `sent` is a touch (fleet-y9ndz.1: a desk order is `drafted` until the desk reports it done,
//                       a refusal is `cancelled`, so a refused touch is never counted as sent), plus the company campaign's own LinkedIn connect orders
//                       (company_campaign li_state: done = sent, queued / waiting_cap = next, failed / cancelled = refused); replies on channel linkedin.
// Prior art: Outreach sequence stats on the account (people, delivered, bounced, opened, replied per sequence; https://support.outreach.io/hc/en-us/articles/
// 360032539033), HubSpot sequence performance (enrolled, replied, meetings, bounced; https://knowledge.hubspot.com/sequences/analyze-sequence-performance),
// Apollo sequence analytics (https://knowledge.apollo.io/hc/en-us/articles/4409237165837). Pure builders + one read per page of rows.
import { wsRunsBuildPipeline } from "./tenant.ts";
import { readFileSync, statSync } from "node:fs";
import { withWorkspace, type Tx } from "./db.ts";
import { ccJoin, nameKey } from "./cc_join.ts";
import { email1Counts, type Email1 } from "./email1.ts";

export type CType = "utopia_email" | "salesblaster_email" | "linkedin";
export type CTouchState = "sent" | "bounced" | "queued" | "at_desk" | "refused" | "failed";
export type CTouch = { step: string; label: string; at: string | null; state: CTouchState; note?: string | null; text?: string | null };
export type CPerson = { name: string; handle: string | null; touches: CTouch[]; replied: boolean; positive: boolean; bounced: boolean; replies?: { at: string | null; text: string | null }[] };
export type CStat = { type: CType; label: string; people: number; touches: number; bounced: number; opened: number | null; opened_why: string | null; replied: number;
  positive: number | null; refused: number; pending: number; last_at: string | null; next_at: string | null; persons: CPerson[]; source: string };

export const LABELS: Record<CType, string> = { utopia_email: "Utopia email", salesblaster_email: "SalesBlaster email", linkedin: "LinkedIn" };
const STEP: Record<string, string> = { e1: "Utopia email step 1", e2: "Utopia email step 2", e3: "Utopia email step 3", "email-1": "Utopia email step 1", "email-2": "Utopia email step 2", "email-3": "Utopia email step 3", email_1: "Utopia email step 1", email_2: "Utopia email step 2",
  email_3: "Utopia email step 3", resume: "Resume email", "email-resume": "Resume email", offer: "Offer email", fu_1: "Follow-up 1", fu_2: "Follow-up 2", fu_3: "Follow-up 3", bump: "Bump",
  breakup: "Last note", message: "Message", li_connect: "Connect", li_engage: "Engage", li_dm: "Message", li_dm_vsl: "Video message", li_visit: "Profile visit", linkedin_connect: "Connect" };
const CANON: Record<string, string> = { "email-1": "e1", email_1: "e1", "email-2": "e2", email_2: "e2", "email-3": "e3", email_3: "e3", "email-resume": "resume", linkedin_connect: "li_connect" };
const POSITIVE = new Set(["hiring", "project-need", "positive", "booked", "hired"]);
const EMAIL_RE = /[\w.+'-]+@[\w-]+(?:\.[\w-]+)+/;

const iso = (t: unknown) => { if (t == null || t === "") return null; const d = new Date(t as string); return Number.isNaN(d.getTime()) ? null : d.toISOString().replace(/\.\d{3}Z$/, "Z"); };
const ms = (t: string | null) => (t ? Date.parse(t) : NaN);
const canon = (s: string) => CANON[s] ?? s;
const label = (s: string) => STEP[s] ?? s.replace(/_/g, " ");
const emailOf = (s: unknown) => { const m = EMAIL_RE.exec(String(s ?? "")); return m ? m[0].toLowerCase() : null; };

/** A touches-ledger status -> the card's touch state; null = not shown (a cancelled email or a draft is not a touch). */
export function touchState(channel: string, status: string): CTouchState | null {
  if (status === "sent") return "sent";
  if (status === "bounced") return "bounced";
  if (status === "queued") return "queued";
  if (status === "error" || status === "error_final") return channel === "linkedin" ? "refused" : "failed";
  if (channel === "linkedin" && status === "drafted") return "at_desk";
  if (channel === "linkedin" && status === "cancelled") return "refused";
  return null;
}

type Raw = { channel: string; step: string | null; status: string; sent_at: unknown; due_at: unknown; created_at?: unknown; person?: string | null; to?: string | null; profile?: string | null; why?: string | null; text?: string | null };
type Reply = { channel: string; sender: string | null; reply_class: string | null; outcome: string | null; received_at: unknown; source?: string | null; body?: string | null };
type Ledger = { people?: Record<string, { touch: string; at: string; campaign?: string }[]>; bounced?: string[] } | null;
export type CampaignInput = { people?: any[]; ledger?: Ledger; touches?: Raw[]; replies?: Reply[]; salesblaster?: any };

class Book {
  m = new Map<string, CPerson>();
  get(key: string, name: string, handle: string | null): CPerson {
    const k = key.toLowerCase();
    let p = this.m.get(k);
    if (!p) { p = { name, handle, touches: [], replied: false, positive: false, bounced: false }; this.m.set(k, p); }
    if ((!p.name || p.name === p.handle) && name) p.name = name;
    if (!p.handle && handle) p.handle = handle;
    return p;
  }
  /** One touch; the same step to the same person within an hour is the same send (two ledgers saw it). */
  add(p: CPerson, t: CTouch) {
    const dup = p.touches.find(x => x.step === t.step && (x.at == null || t.at == null ? x.state === t.state : Math.abs(ms(x.at) - ms(t.at)) < 3_600_000));
    if (dup) { if (t.state === "bounced" || (dup.state !== "sent" && t.state === "sent")) dup.state = t.state; if (!dup.at && t.at) dup.at = t.at; return; }
    p.touches.push(t);
  }
}

function finish(type: CType, book: Book, source: string, extra: Partial<CStat> = {}): CStat | null {
  const persons = [...book.m.values()].filter(p => p.touches.length || p.replied);
  // a queued touch for a step this person already got is a stale queue row (the send went through another ledger), never the next touch
  for (const p of persons) { const done = new Set(p.touches.filter(t => t.state === "sent" || t.state === "bounced").map(t => t.step)); p.touches = p.touches.filter(t => t.state !== "queued" || !done.has(t.step)); }
  for (const p of persons) p.touches.sort((a, b) => (ms(a.at ?? null) || Infinity) - (ms(b.at ?? null) || Infinity));
  const all = persons.flatMap(p => p.touches);
  if (!all.length && !persons.some(p => p.replied)) return null;
  const sent = all.filter(t => t.state === "sent" || t.state === "bounced");
  const next = all.filter(t => t.state === "queued" && t.at).map(t => t.at!).sort((a, b) => ms(a) - ms(b))[0] ?? null;
  persons.sort((a, b) => Number(b.replied) - Number(a.replied) || b.touches.length - a.touches.length || a.name.localeCompare(b.name));
  return { type, label: LABELS[type], people: persons.filter(p => p.touches.some(t => t.state === "sent" || t.state === "bounced")).length, touches: sent.length,
    bounced: persons.filter(p => p.bounced).length, opened: null, opened_why: null, replied: persons.filter(p => p.replied).length, positive: persons.filter(p => p.positive).length,
    refused: all.filter(t => t.state === "refused").length, pending: all.filter(t => t.state === "at_desk").length,
    last_at: sent.map(t => t.at!).filter(Boolean).sort((a, b) => ms(b) - ms(a))[0] ?? null, next_at: next, persons, source, ...extra };
}

/** Replies of one channel onto the people they came from; a reply from someone the campaign never reached is still the company's reply (its own row). */
function addReplies(book: Book, replies: Reply[], channel: string, keyOf: (r: Reply) => { key: string; name: string; handle: string | null }) {
  for (const r of replies) {
    if (r.channel !== channel || ["bounce", "unsubscribe"].includes(String(r.outcome ?? ""))) continue;
    const k = keyOf(r), p = book.get(k.key, k.name, k.handle);
    p.replied = true;
    (p.replies ??= []).push({ at: iso(r.received_at), text: r.body ? String(r.body).slice(0, 2000) : null });
    if (POSITIVE.has(String(r.reply_class ?? "")) || POSITIVE.has(String(r.outcome ?? ""))) p.positive = true;
  }
}

/** Utopia email: the scoreboard ledger (every tenant_mail send) + the company's people (Utopia email step 1-3) + the touches ledger + email replies. */
export function utopiaOf(x: CampaignInput): CStat | null {
  const book = new Book(), byName = new Map<string, string>();
  for (const pp of x.people ?? []) if (pp?.email) byName.set(String(pp.email).toLowerCase(), String(pp.name ?? ""));
  const who = (email: string | null, name: string | null) => email ? book.get(email, name || byName.get(email) || email, email) : book.get("name:" + (name ?? "unknown"), name ?? "Unknown", null);
  for (const [to, sends] of Object.entries(x.ledger?.people ?? {})) {
    const p = who(to.toLowerCase(), null);
    for (const s of sends) book.add(p, { step: canon(s.touch), label: label(canon(s.touch)), at: iso(s.at), state: "sent", note: s.campaign ?? null });
  }
  for (const b of x.ledger?.bounced ?? []) { const p = who(b.toLowerCase(), null); p.bounced = true; const t = p.touches.at(-1); if (t) t.state = "bounced"; }
  for (const pp of x.people ?? []) {
    const p = who(pp.email ? String(pp.email).toLowerCase() : null, String(pp.name ?? ""));
    for (const st of pp.timeline ?? []) if (/^email_\d$/.test(st.kind) && st.at) book.add(p, { step: canon(st.kind), label: label(canon(st.kind)), at: iso(st.at), state: "sent", note: "startup sequence" });
  }
  for (const t of x.touches ?? []) {
    if (t.channel !== "email" || !t.step || t.step === "investor_path") continue;
    const st = touchState("email", t.status); if (!st) continue;
    const p = who(emailOf(t.to), t.person ?? null);
    const at = st === "queued" ? iso(t.due_at) : iso(t.sent_at);
    book.add(p, { step: canon(t.step), label: label(canon(t.step)), at, state: st, note: st === "failed" ? t.why ?? null : null, text: t.text ?? null });
    if (st === "bounced") p.bounced = true;
  }
  addReplies(book, (x.replies ?? []).filter(r => !String(r.source ?? "").startsWith("fleet.message/salesblaster")), "email", r => {
    const e = emailOf(r.sender); return { key: e ?? "name:" + String(r.sender ?? "reply"), name: (e && byName.get(e)) || String(r.sender ?? "").replace(/<.*>/, "").trim() || e || "Reply", handle: e };
  });
  const sb = x.salesblaster?.enrolled;
  const c = finish("utopia_email", book, "Utopia send ledger (campaign_track) + company people + touches + replies", { opened_why: "Not tracked: no open pixel (it hurts deliverability)" });
  if (c && !c.next_at && sb?.next && !c.persons.some(p => p.replied)) c.next_at = iso(sb.next);
  return c;
}

/** SalesBlaster email: the campaigns SalesBlaster runs for this lead (its own counts) and the replies its inbox saw. */
export function salesblasterOf(x: CampaignInput): CStat | null {
  const camps = (x.salesblaster?.campaigns ?? []).filter((c: any) => c && c.kind === "campaign");
  const replies = (x.salesblaster?.campaigns?.length ? x.salesblaster?.replies : []) ?? [];
  if (!camps.length && !replies.length) return null;
  const n = (v: unknown) => (typeof v === "number" ? v : v && typeof v === "object" && typeof (v as any).total === "number" ? (v as any).total : null);
  const sum = (k: string) => { const v = camps.map((c: any) => n(c[k])).filter((v: number | null) => v != null); return v.length ? v.reduce((a: number, b: number) => a + b, 0) : null; };
  const book = new Book();
  for (const c of camps) if ((n(c.sent) ?? 0) > 0) book.add(book.get("campaign:" + (c.name ?? c.label), String(c.label || c.name || "SalesBlaster campaign"), null),
    { step: "campaign", label: `${n(c.sent)} sent${c.status ? " · " + c.status : ""}`, at: iso(c.last_sent_at), state: "sent" });
  for (const r of replies) { const e = emailOf(r.sender); const p = book.get(e ?? "name:" + String(r.sender ?? "reply"), String(r.sender ?? "Reply").replace(/<.*>/, "").trim() || "Reply", e); p.replied = true; }
  const people = sum("contacts"), sent = sum("sent"), opens = sum("opens"), rep = sum("replies"), bounced = sum("bounced");
  const c = finish("salesblaster_email", book, "SalesBlaster reader (campaign rows + inbox)") ?? { type: "salesblaster_email" as const, label: LABELS.salesblaster_email, people: 0, touches: 0, bounced: 0,
    opened: null, opened_why: null, replied: 0, positive: null, refused: 0, pending: 0, last_at: null, next_at: null, persons: [], source: "SalesBlaster reader" };
  if (people != null) c.people = people;
  if (sent != null) c.touches = sent;
  c.opened = opens; c.opened_why = opens == null ? "SalesBlaster did not report opens for this campaign" : null;
  if (rep != null) c.replied = Math.max(c.replied, rep);
  if (bounced != null) c.bounced = bounced;
  c.positive = null;
  c.last_at = camps.map((x: any) => iso(x.last_sent_at)).filter(Boolean).sort((a: string, b: string) => ms(b) - ms(a))[0] ?? c.last_at;
  return c;
}

/** LinkedIn: the touches ledger (only `sent` counts; drafted = at the desk, cancelled / error = refused) + the company campaign's connect orders + LinkedIn replies. */
export function linkedinOf(x: CampaignInput): CStat | null {
  const book = new Book();
  const who = (name: string | null, profile: string | null) => book.get(profile ? "li:" + profile : "name:" + (name ?? "unknown"), name ?? profile ?? "Unknown", profile);
  for (const t of x.touches ?? []) {
    if (t.channel !== "linkedin" || !t.step) continue;
    const st = touchState("linkedin", t.status); if (!st) continue;
    const at = st === "queued" ? iso(t.due_at) : st === "sent" ? iso(t.sent_at) : iso(t.sent_at ?? t.created_at);
    book.add(who(t.person ?? null, t.profile ?? null), { step: t.step, label: label(t.step), at, state: st, note: st === "refused" ? t.why ?? "Refused by the desk" : st === "at_desk" ? "Ordered, the desk has not reported it done" : null, text: t.text ?? null });
  }
  for (const pp of x.people ?? []) for (const s of pp.timeline ?? []) {
    if (s.kind !== "linkedin_connect") continue;
    const st: CTouchState = s.state === "done" ? "sent" : s.state === "failed" || s.state === "cancelled" ? "refused" : "queued";
    const p = [...book.m.values()].find(q => q.name && q.name.toLowerCase() === String(pp.name ?? "").toLowerCase()) ?? who(String(pp.name ?? ""), pp.linkedin ? String(pp.linkedin) : null);
    if (p.touches.some(t => t.step === "li_connect")) continue;   // the touches ledger already has this connect
    p.touches.push({ step: "li_connect", label: "Connect", at: iso(s.at), state: st, note: s.state === "waiting_cap" ? "Waiting for the daily LinkedIn cap" : s.state === "failed" || s.state === "cancelled" ? "Refused: " + s.state : null });
  }
  addReplies(book, x.replies ?? [], "linkedin", r => ({ key: "name:" + String(r.sender ?? "reply"), name: String(r.sender ?? "Reply"), handle: null }));
  return finish("linkedin", book, "LinkedIn ledger (touches; refused never counted) + company campaign connects + replies", { opened_why: "LinkedIn has no opens" });
}

/** The three campaign cards of one lead, in a fixed order; a type the lead is not in is left out. */
export function campaignsOf(x: CampaignInput): CStat[] {
  return [utopiaOf(x), salesblasterOf(x), linkedinOf(x)].filter((c): c is CStat => !!c);
}

/** Why a lead has no touches, from real fields only (company_campaign.status, its people, the LinkedIn week budget): the exact reason and the next step.
 *  `liCap` mirrors LI_WEEK_CAP in oneshot/founder/job_leads.py (a display of the budget, never a setting). */
export const LI_WEEK_CAP = 100;
export type Why = { status: string | null; email: string[]; linkedin: string[]; next_email: string; next_linkedin: string };
export function whyNoTouches(x: { status?: string | null; people?: any[]; liWeek?: number | null; hasCampaign?: boolean }): Why {
  const st = x.status ?? null, ppl = (x.people ?? []).filter(p => p?.name);
  if (!x.hasCampaign) { const r = ["No company campaign row exists for this lead"], n = "Waiting for the next leads pass to join it to its company"; return { status: null, email: r, linkedin: r, next_email: n, next_linkedin: n }; }
  const email: string[] = [], linkedin: string[] = [], noEmail = ppl.filter(p => !p.email).length, noLi = ppl.filter(p => !p.linkedin).length;
  const over = x.liWeek != null && x.liWeek >= LI_WEEK_CAP;
  if (!ppl.length) { email.push("No named people at the company yet"); linkedin.push("No named people at the company yet"); }
  else {
    if (noEmail) email.push(noEmail === ppl.length ? `No email address for any of ${ppl.length} named ${ppl.length === 1 ? "person" : "people"}` : `${noEmail} of ${ppl.length} people without an email address`);
    if (noLi) linkedin.push(noLi === ppl.length ? `${noLi} ${noLi === 1 ? "person has" : "people have"} no LinkedIn profile yet` : `${noLi} of ${ppl.length} people without a LinkedIn profile`);
  }
  if (over) linkedin.push(`LinkedIn weekly budget used ${x.liWeek} of ${LI_WEEK_CAP}`);
  const blocked = st === "held" || st === "excluded";
  if (st && st !== "nocontact") { email.unshift(`Campaign status: ${st}`); linkedin.unshift(`Campaign status: ${st}`); }
  const paused = blocked;
  const next_email = paused ? `Next: nothing sends while the campaign is ${st}` : !ppl.length ? "Waiting for the next leads pass to find people" : noEmail ? "Next: the next leads pass looks for the missing email addresses" : "Waiting for the next leads pass to queue email 1";
  const next_linkedin = paused ? `Next: nothing sends while the campaign is ${st}` : !ppl.length ? "Waiting for the next leads pass to find people"
    : over ? "Next: LinkedIn connects resume when the weekly budget frees up" : noLi ? "Next: the profile finder looks up the missing LinkedIn profiles, then the next leads pass queues the connects" : "Waiting for the next leads pass to queue the connects";
  return { status: st, email: email.length ? email : ["Nothing is queued yet"], linkedin: linkedin.length ? linkedin : ["Nothing is queued yet"], next_email, next_linkedin };
}

// ---- the lanes (the owner 12-17/12-19: "every applied job gets 4 campaigns ... plus a build"): one line per lane on the row and the lead page, read only.
// Utopia email, SalesBlaster email and LinkedIn from the campaign cards above; Network map from the referral network map (outbound/referrals/network_referral.py:
// asked.json = an ask queued at the desk, sent.csv = the desk reported it done, matches.csv = a 1st-degree connection works there); Build from the company
// campaign's /for page (company_campaign.for_url / page_at, written by the page builder; only read here). Prior art: Outreach sequence state per prospect
// (active / paused / finished with the reason; https://support.outreach.io/hc/en-us/articles/360032539033) | copy
export type LaneKey = "utopia_email" | "salesblaster_email" | "linkedin" | "network_map" | "build";
export type LaneState = "sent" | "queued" | "waiting" | "blocked" | "none" | "live";
export type Lane = { key: LaneKey; label: string; state: LaneState; text: string; url?: string | null; at?: string | null };
export type NetState = { state: "sent" | "queued" | "match"; person: string | null; at: string | null };
export const LANE_LABELS: Record<LaneKey, string> = { utopia_email: "Utopia email", salesblaster_email: "SalesBlaster email", linkedin: "LinkedIn", network_map: "Network map", build: "Personalized URL" };   // the owner 12-20: the FOR page is the Personalized URL
const dayOf = (t: string | null | undefined) => (t ? String(t).slice(0, 10) : "");

export function lanesOf(x: { campaigns?: CStat[] | null; why?: Why | null; salesblaster?: any; hasCampaign: boolean; status?: string | null;
  build?: { for_url: string | null; page_at: string | null; demo_url?: string | null } | null; network?: NetState | null }): Lane[] {
  const by = new Map((x.campaigns ?? []).map(c => [c.type, c]));
  const w = x.why ?? null, held = x.status === "held" || x.status === "excluded";
  const reason = (rs: string[] | undefined, next: string | undefined) => [rs?.[0], next].filter(Boolean).join(" · ") || "Nothing queued yet";
  const fromCard = (key: CType, rs: string[] | undefined, next: string | undefined): Lane => {
    const c = by.get(key), label = LANE_LABELS[key];
    if (c && c.touches > 0) return { key, label, state: "sent", text: `${c.touches} sent to ${c.people} ${c.people === 1 ? "person" : "people"}${c.replied ? `, ${c.replied} replied` : ""}`, at: c.last_at };
    if (c && (c.next_at || c.pending)) return { key, label, state: "queued", text: c.next_at ? `First touch queued for ${dayOf(c.next_at)}` : `${c.pending} at the desk`, at: c.next_at };
    if (held) return { key, label, state: "blocked", text: reason(rs, next) };
    return { key, label, state: "waiting", text: reason(rs, next) };
  };
  const out: Lane[] = [fromCard("utopia_email", w?.email, w?.next_email)];
  const sb = fromCard("salesblaster_email", w?.email, w?.next_email);
  if (sb.state === "waiting" && x.salesblaster?.enrolled) out.push({ ...sb, state: "queued", text: String(x.salesblaster.enrolled.line ?? `Enrolled, step ${x.salesblaster.enrolled.step} of ${x.salesblaster.enrolled.of}`) });
  else out.push(sb);
  out.push(fromCard("linkedin", w?.linkedin, w?.next_linkedin));
  const n = x.network;
  out.push(n?.state === "sent" ? { key: "network_map", label: LANE_LABELS.network_map, state: "sent", text: `Referral ask sent to ${n.person ?? "a 1st-degree connection"}`, at: n.at }
    : n?.state === "queued" ? { key: "network_map", label: LANE_LABELS.network_map, state: "queued", text: `Referral ask to ${n.person ?? "a 1st-degree connection"} at the desk`, at: n.at }
    : n?.state === "match" ? { key: "network_map", label: LANE_LABELS.network_map, state: "waiting", text: `${n.person ?? "A 1st-degree connection"} works here; ask not sent yet (asked only on the day of an application)` }
    : { key: "network_map", label: LANE_LABELS.network_map, state: "none", text: "No 1st-degree connection works here" });
  const b = x.build;
  out.push(b?.for_url ? { key: "build", label: LANE_LABELS.build, state: "live", text: `Personalized URL live${b.page_at ? " since " + dayOf(b.page_at) : ""}`, url: b.for_url, at: b.page_at }
    : !x.hasCampaign ? { key: "build", label: LANE_LABELS.build, state: "waiting", text: "No company campaign row yet; the next leads pass makes it" }
    : { key: "build", label: LANE_LABELS.build, state: held ? "blocked" : "waiting", text: held ? `Campaign status: ${x.status}` : "The Personalized URL is not built yet" });
  return out;
}

// ---- the referral network map's state files (network_referral.py, run as user eagle: the same user as this server), read once per change
const NET_DIR = () => process.env.REFERRAL_DIR || "/var/tmp/claude-1005/referrals";
let netCache: { key: string; data: Map<string, NetState> } | null = null;
export function networkFrom(asked: Record<string, any> | null, sent: string | null, matches: string | null): Map<string, NetState> {
  const m = new Map<string, NetState>();
  const csv = (t: string | null) => { const ls = (t ?? "").split(/\r?\n/).filter(Boolean); const h = (ls.shift() ?? "").split(","); return ls.map(l => Object.fromEntries(l.split(",").map((v, i) => [h[i], v.replace(/^"|"$/g, "")]))); };
  for (const r of csv(matches)) { const k = nameKey(r.company); if (k && !m.has(k)) m.set(k, { state: "match", person: r.connection || null, at: null }); }
  for (const a of Object.values(asked ?? {})) { const k = nameKey(a?.company); if (k) m.set(k, { state: "queued", person: a.person ?? null, at: a.queued_at ?? null }); }
  for (const r of csv(sent)) { const k = nameKey(r.company); if (k) m.set(k, { state: "sent", person: r.person || null, at: r.time || null }); }
  return m;
}
export function readNetwork(dir = NET_DIR()): Map<string, NetState> {
  const f = (n: string) => { try { const st = statSync(`${dir}/${n}`); return { t: readFileSync(`${dir}/${n}`, "utf8"), m: st.mtimeMs }; } catch { return { t: null, m: 0 }; } };
  const a = f("asked.json"), s = f("sent.csv"), x = f("matches.csv"), key = `${dir}:${a.m}:${s.m}:${x.m}`;
  if (netCache?.key === key) return netCache.data;
  let asked: Record<string, any> | null = null; try { asked = a.t ? JSON.parse(a.t) : null; } catch { asked = null; }
  netCache = { key, data: networkFrom(asked, s.t, x.t) };
  return netCache.data;
}

// ---- the scoreboard snapshot (campaign_track.py --write), read once per change of the file
const TRACK = () => process.env.CAMPAIGN_TRACK || `${process.env.ONESHOT_AUTO_DIR || "/var/lib/eagle-eye/state"}/campaigns/track.json`;
let cache: { path: string; mtime: number; data: any } | null = null;
export function readTrack(path = TRACK()): any | null {
  try {
    const m = statSync(path).mtimeMs;
    if (cache && cache.path === path && cache.mtime === m) return cache.data;
    cache = { path, mtime: m, data: JSON.parse(readFileSync(path, "utf8")) };
    return cache.data;
  } catch { return null; }
}

/** Every row of a page gets `campaigns` (CStat[]) after withPeople + withSalesBlaster. One read per page; a failed read leaves the rows without it. */
export async function withCampaigns(ws: string, rows: any[]): Promise<void> {
  if (!rows.length) return;
  try {
    const ids = rows.map(r => r.id);
    const q = await withWorkspace(ws, async tx => ({
      dom: (await tx.query(`select l.id, coalesce(k.domain, c.domain) as domain, k.status as cstatus, (k.company_id is not null) as has_k, k.for_url, k.page_at, k.demo_url,
          coalesce(k.company, c.name, l.target) as company from leads l left join companies c on c.id = l.company_id
          ${ccJoin()} where l.id = any($1::uuid[])`, [ids])).rows,
      touches: (await tx.query(`select item_id, channel, step, status, sent_at, due_at, created_at, details->>'person' as person, details->>'to' as "to",
          coalesce(details->>'profile', details->>'linkedin') as profile, coalesce(details->>'error', details->>'result', details->>'cancelled') as why,
          left(coalesce(nullif(details->>'body', ''), nullif(details->>'note', ''), details->>'subject'), 2000) as text
          from touches where item_id = any($1::uuid[]) and channel in ('email', 'linkedin')`, [ids])).rows,
      replies: (await tx.query(`select r.item_id, l.id as lead_id, r.channel, r.sender, r.reply_class, r.outcome, r.received_at, r.source, left(r.body, 2000) as body from replies r
          join leads l on (l.id = r.item_id or (l.account_id is not null and l.account_id = r.account_id)) where l.id = any($1::uuid[]) and r.channel in ('email', 'linkedin')`, [ids])).rows,
    }));
    const since = new Date(Date.now() - 7 * 864e5).toISOString().replace(/\.\d{3}Z$/, "Z");
    // the week's connect orders, the same count as job_leads._li_week (team members with li_order + li_at in the window, plus a company's own order); optional: a failure leaves the budget unknown
    const liWeek: number | null = await withWorkspace(ws, async tx => (await tx.query(`select
        (select count(*) from company_campaign k, jsonb_array_elements(case when jsonb_typeof(k.contact->'team') = 'array' then k.contact->'team' else '[]'::jsonb end) m
           where coalesce(m->>'li_order', '') <> '' and m->>'li_at' >= $1)
      + (select count(*) from company_campaign k where k.li_at::text >= $1 and coalesce(k.li_order, '-') not in ('-', ''))) as n`, [since])).rows[0]?.n).then(n => (n == null ? null : Number(n))).catch(() => null);
    const track = readTrack(), led = track?.ledger ?? {}, pipe = await wsRunsBuildPipeline(ws), net = readNetwork();
    const kst = new Map(q.dom.map((r: any) => [r.id, r]));
    const dom = new Map(q.dom.map((r: any) => [r.id, r.domain ? String(r.domain).toLowerCase().replace(/^www\./, "") : null]));
    const by = <T extends Record<string, any>>(xs: T[], k: string) => { const m = new Map<string, T[]>(); for (const x of xs) { const v = x[k]; if (!m.has(v)) m.set(v, []); m.get(v)!.push(x); } return m; };
    const T = by(q.touches, "item_id"), R = by(q.replies, "lead_id");
    for (const r of rows) {
      const d = dom.get(r.id);
      // fleet-cqu: the company's planned touches against the floor ("planned touches N/50"), from the plan job_leads.sends_pass writes into the snapshot
      const pl = d ? track?.plan?.companies?.[d] : null;
      r.campaign_plan = pl ? { planned: pl.planned, min: pl.min, short: pl.short, people: pl.people, configured: pl.configured, today: pl.today ?? null } : null;
      r.campaigns = campaignsOf({ people: r.people ?? [], ledger: d ? led[d] ?? null : null, touches: T.get(r.id) ?? [], replies: R.get(r.id) ?? [], salesblaster: r.salesblaster ?? null });
      const k = kst.get(r.id);
      // fleet#17273: a workspace without the build pipeline owes no company campaign row, so a lead with none says nothing (was: "Utopia email: waiting: No company campaign row")
      r.campaign_why = pipe || k?.has_k ? whyNoTouches({ status: k?.cstatus ?? null, people: r.people ?? [], liWeek, hasCampaign: !!k?.has_k }) : null;
      r.lanes = pipe || k?.has_k ? lanesOf({ campaigns: r.campaigns, why: r.campaign_why, salesblaster: r.salesblaster ?? null, hasCampaign: !!k?.has_k, status: k?.cstatus ?? null,
        build: k ? { for_url: k.for_url ?? null, page_at: k.page_at ?? null, demo_url: k.demo_url ?? null } : null, network: net.get(nameKey(k?.company ?? r.client)) ?? null }) : null;
    }
  } catch (e) { if (process.env.CAMPAIGN_DEBUG) console.error("withCampaigns", e); /* no campaign read on this login: rows keep their journey */ }
}

// ---- the overview: totals per campaign type over the window, and the 7-day series
export type OverviewType = { type: CType; label: string; people: number | null; companies: number | null; touches: number | null; bounced: number | null; opened: number | null;
  opened_why: string | null; replied: number | null; positive: number | null; refused: number | null; pending: number | null; daily: { day: string; sent: number }[] | null;
  daily_why: string | null; as_of: string | null; error: string | null };

const days = (n: number, now = Date.now()) => Array.from({ length: n + 1 }, (_, i) => new Date(now - (n - i) * 864e5).toISOString().slice(0, 10));

export async function overviewLinkedIn(tx: Tx, n = 7, now = Date.now()): Promise<OverviewType> {
  const since = new Date(now - n * 864e5).toISOString();
  const s = (await tx.query(`select count(*) filter (where status = 'sent' and sent_at >= $1)::int as sent,
      count(distinct coalesce(details->>'person', item_id::text)) filter (where status = 'sent' and sent_at >= $1)::int as people,
      count(distinct item_id) filter (where status = 'sent' and sent_at >= $1)::int as companies,
      count(*) filter (where status in ('cancelled', 'error', 'error_final') and coalesce(sent_at, created_at) >= $1)::int as refused,
      count(*) filter (where status = 'drafted')::int as at_desk
      from touches where channel = 'linkedin'`, [since])).rows[0];
  const d = (await tx.query(`select to_char(sent_at at time zone 'UTC', 'YYYY-MM-DD') as day, count(*)::int as n from touches where channel = 'linkedin' and status = 'sent' and sent_at >= $1 group by 1`, [since])).rows;
  const r = (await tx.query(`select count(distinct coalesce(sender, id::text))::int as replied, count(distinct coalesce(sender, id::text)) filter (where reply_class in ('hiring', 'project-need') or outcome in ('positive', 'booked', 'hired'))::int as positive
      from replies where channel = 'linkedin' and received_at >= $1 and coalesce(outcome, '') not in ('bounce', 'unsubscribe')`, [since])).rows[0];
  const m = new Map(d.map((x: any) => [x.day, x.n]));
  return { type: "linkedin", label: LABELS.linkedin, people: s.people, companies: s.companies, touches: s.sent, bounced: null, opened: null, opened_why: "LinkedIn has no opens",
    replied: r.replied, positive: r.positive, refused: s.refused, pending: s.at_desk, daily: days(n, now).map(day => ({ day, sent: m.get(day) ?? 0 })), daily_why: null,
    as_of: new Date(now).toISOString().replace(/\.\d{3}Z$/, "Z"), error: null };
}

/** Utopia + SalesBlaster from the scoreboard snapshot; null fields say what could not be read. */
export function overviewFromTrack(t: any): OverviewType[] {
  const blank = (type: CType, error: string): OverviewType => ({ type, label: LABELS[type], people: null, companies: null, touches: null, bounced: null, opened: null, opened_why: null,
    replied: null, positive: null, refused: null, pending: null, daily: null, daily_why: null, as_of: null, error });
  if (!t) return [blank("utopia_email", "Scoreboard snapshot unreadable (campaigns/track.json)"), blank("salesblaster_email", "Scoreboard snapshot unreadable (campaigns/track.json)")];
  const u = t.utopia?.totals, sb = t.salesblaster;
  const ut: OverviewType = u ? { type: "utopia_email", label: LABELS.utopia_email, people: u.recipients ?? null, companies: t.utopia?.leads ? Object.keys(t.utopia.leads).length : null,
    touches: u.sent, bounced: u.bounced, opened: null, opened_why: "Not tracked: no open pixel (it hurts deliverability)", replied: u.replied, positive: u.positive, refused: null, pending: null,
    daily: Array.isArray(t.utopia?.daily) ? t.utopia.daily : null, daily_why: Array.isArray(t.utopia?.daily) ? null : "The scoreboard has no daily series yet", as_of: t.as_of ?? null,
    error: (t.errors ?? []).filter((e: string) => /Utopia|bounce|replies|campaign store/.test(e)).join("; ") || null } : blank("utopia_email", "No Utopia totals in the snapshot");
  const st = sb && !sb.error ? sb.totals : null;
  // 12-14: with no campaign in the app (Max's run in ManyReach) the totals come from the campaign mailboxes in Graph (salesblaster_mailbox.py): replies and
  // bounces read, sends null with sent_why, people = the contacts the vendor reported (track.salesblaster.reported names the source).
  const rep = sb?.reported ?? null;
  const sbt: OverviewType = st ? { type: "salesblaster_email", label: LABELS.salesblaster_email, people: st.contacts ?? null, companies: null, touches: st.sent ?? null, bounced: st.bounced, opened: st.opened ?? null,
    opened_why: st.opened == null ? "SalesBlaster did not report opens" : null, replied: st.replied, positive: st.positive, refused: null, pending: null, daily: null,
    daily_why: st.sent == null && st.sent_why
      ? `${st.campaigns_live ?? 0} campaign${st.campaigns_live === 1 ? "" : "s"} live${rep?.source ? ` (reported: ${rep.source})` : ""}; replies and bounces read from ${sb.mailbox?.mailboxes ?? "the"} campaign mailboxes; sends not readable: ${st.sent_why}`
      : `SalesBlaster reports lifetime totals only; ${st.campaigns_live ?? 0} campaign${st.campaigns_live === 1 ? "" : "s"} live`, as_of: sb.as_of ?? t.as_of ?? null, error: null }
    : blank("salesblaster_email", `SalesBlaster not readable (${sb?.error ?? "no snapshot"})`);
  return [ut, sbt];
}

/** fleet-cqu: the campaign plan line: companies at the planned-touches floor and touches today (both channels), from the snapshot; null = not written yet. */
export type PlanSummary = { min: number; companies_at_min: number; companies_total: number; touches_today: number; company_daily_cap: Record<string, number> | null; as_of: string | null };
export function planOf(t: any): PlanSummary | null {
  const p = t?.plan;
  if (!p || p.error || p.min == null) return null;
  return { min: p.min, companies_at_min: p.companies_at_min, companies_total: p.companies_total, touches_today: p.touches_today, company_daily_cap: p.company_daily_cap ?? null, as_of: p.as_of ?? null };
}

export async function campaignsOverview(ws: string, n = 7): Promise<{ days: number; types: OverviewType[]; plan: PlanSummary | null; email1: Email1 | null }> {
  const t = readTrack();
  const [ut, sbt] = overviewFromTrack(t);
  let li: OverviewType;
  try { li = await withWorkspace(ws, tx => overviewLinkedIn(tx, n)); }
  catch (e: any) { li = { ...overviewFromTrack(null)[0], type: "linkedin", label: LABELS.linkedin, error: `LinkedIn ledger unreadable (${e?.code ?? e?.message ?? "error"})` }; }
  // UTO-23458: the one Email 1 (company_campaign.sent_at, lead_counts.py), people from contact.team as its labeled sub-count; the utopia card's touches/people stay the ledger's own
  const email1 = await withWorkspace(ws, tx => email1Counts(tx, n)).catch(() => null);
  return { days: t?.days ?? n, types: [ut, sbt, li], plan: planOf(t), email1 };
}
