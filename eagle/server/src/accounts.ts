// ACCOUNTS view (the owner card 11-21 ~8:50 PM): a row = someone who replied or booked. Each row leads with the next step + when,
// its owner (a job name, never a person) and the last thing they said, sorted by due soonest. Real rows only: hunt items with a
// reply/booking that are not converted yet, plus every account (clients like Mohamed). The next step is the earliest open
// next_steps row; without one it is derived from the touch log (their message is newer than ours -> Reply within 5 min;
// we answered -> Follow up 3 days later; booked -> Call).
import { readFileSync, existsSync } from "node:fs";
import { withWorkspace, type Tx } from "./db.ts";
import { accountCrm, type AccountCrm, type Accountsystem } from "./account_crm.ts";
import { OWNER } from "./owner.ts";
import { jobId4 } from "./hunt_bucket.ts";
import { lightRows, videoSent, demoSent, type Has } from "./feed.ts";
import { dealCache, dealsForPerson, type TwentyDeal } from "./twenty_deals.ts";

// T-004186: the resource kit is code. map.yaml of utopia-models/resource-kit (gitops checkout /opt/resource-kit) `copy_kinds` names the copy entry each client message kind copies;
// every account row cites the entry id of the next step's kind. A missing map gives null (never a silent fake id).
export function copyKinds(file?: string): Record<string, string> {
  const f = [file, process.env.FLEET_RESOURCE_KIT, "/opt/resource-kit/map.yaml"].find(x => x && existsSync(x));
  if (!f) { console.error("accounts: resource kit map.yaml not found ($FLEET_RESOURCE_KIT, /opt/resource-kit/map.yaml): account rows carry no copy entry"); return {}; }
  const m = readFileSync(f, "utf8").match(/^copy_kinds:\n((?:  [a-z_]+: \S+\n)+)/m);
  return Object.fromEntries((m?.[1] ?? "").trim().split("\n").map(l => l.trim().split(/:\s+/) as [string, string]));
}
/** The kind of client message a next step is, for citing its copy entry. */
export function copyKindOf(what: string | null | undefined): string | null {
  const w = (what || "").toLowerCase();
  if (/pay|invoice/.test(w)) return "payment_ask";
  if (/propos|quote/.test(w)) return "proposal";
  if (/onboard|kick ?off/.test(w)) return "onboarding";
  if (/call|book|schedul|meeting/.test(w)) return "scheduling";
  if (/follow|reply|bump|nudge/.test(w)) return "follow_up";
  return null;
}
export function copyEntryFor(what: string | null | undefined, kinds = copyKinds()): string | null {
  const k = copyKindOf(what);
  return k ? kinds[k] ?? null : null;
}

// fleet#17532 T8 (the owner 12-20): mode is deleted; every message is one tap, so a row carries no copilot/autopilot mode.

const iso = (d: Date | string | null | undefined) => d ? new Date(d).toISOString().replace(/\.\d{3}Z$/, "Z") : null;
// Upwork notification mail carries no message text ("View your message and send a reply."): a time, never "what they said".
const NO_TEXT = /^\s*View your message and send a reply/i;
const STOP_OUTCOMES = ["negative", "unsubscribe", "bounce"];
// The Upwork reply chain is Travis's routine now (UTO-4076 "catch and classify"); the old Upwork agents are retired and own nothing.
export const REPLY_OWNER = "travis-reply";
export const ownerName = (o: string): string => /^\s*upwork(-send)?\s*$/i.test(o) ? REPLY_OWNER : o;
/** A person shows once: the same person id, else the same name. Account rows beat hunt items; the survivor keeps the other's last-said and next step when it has none. */
export function dedupeRows(rows: AccountRow[], personOf: (r: AccountRow) => string | null): AccountRow[] {
  const byKey = new Map<string, AccountRow>(), out: AccountRow[] = [];
  for (const r of rows) {
    const pid = personOf(r), keys = [pid && "p:" + pid, r.name && "n:" + r.name.trim().toLowerCase()].filter(Boolean) as string[];
    const hit = keys.map(k => byKey.get(k)).find(Boolean);
    if (!hit) { for (const k of keys) byKey.set(k, r); out.push(r); continue; }
    const keep = hit.kind === "account" || r.kind !== "account" ? hit : r, drop = keep === hit ? r : hit;
    if (!keep.last?.said && drop.last?.said) keep.last = drop.last; else if (!keep.last && drop.last) keep.last = drop.last;
    if (!keep.next && drop.next) keep.next = drop.next;
    if (keep !== hit) out[out.indexOf(hit)] = keep;
    for (const k of keys) byKey.set(k, keep);
  }
  return out;
}

export type NextStep = { what: string; due: string | null; owner: string; derived: boolean };
export type AccountRow = {
  id: string; kind: "item" | "account"; name: string; company: string | null; type: string; origin: string | null;
  status: string; next: NextStep | null; last: { said: string | null; at: string | null; channel: string | null } | null;
  itemId: string | null; accountId: string | null;
  twentyId?: string | null; // ACCOUNTS One ID (fleet#10690): the person's Twenty id, the ONE account id every reader keys on
  copyEntry?: string | null; // T-004186: the resource-kit entry id the next step's message copies
  person?: { id: string; classification: string | null; closeFriend: boolean; likelyClose: boolean; title: string | null } | null;
  // CRM model (the owner 12-02): the person's relationship, the ONE view they show in, and their open deals
  // fleet#9128: the person's finished VSL, published to Eagle Eye (videos row whose usedIn names this account): it plays on the row and its page
  video?: { key: string; title: string; status: string | null; url: string } | null;
  // UTO-10877: every video attached to the account, newest first (the Videos section of the detail page; never on list rows); `video` stays the newest
  videos?: { key: string; title: string; status: string | null; url: string; at: string | null }[];
  // the owner 12-03: the account system's own record for this person (profile, hold, intake, ledger touches, reply cards); null = no account profile
  crm?: AccountCrm | null;
  // the owner 12-18 brand tag: the Twenty person's brand (owner | utopia | both), read through crm; null = not classified. The Brand chips filter on it.
  brand?: string | null;
  // UTO-17145 (the owner ask 10099, 12-09: "the job ID, just the last 4 digits, on every row ... top right"): the last 4 of the job this row came from, the same number the
  // Leads row shows (hunt_bucket.ts jobId4); an account carries its newest converted lead's; null = the person never came from a job (a contact or friend)
  job_id4?: string | null;
  // fleet#17532 T8: a company row holds its people (the owner 12-20: one row per company with its people); stage from Twenty
  people?: { id: string; name: string; stage: string | null; source: string | null; introducedBy: string | null }[]; companyId?: string | null; stage?: string | null;
  relationship: string; view: "accounts" | "hunts"; deals?: { id?: string; pipeline: string; stage: string; title: string; amountCents: number | null; source?: "twenty" }[];
  // the owner card 12-04 (HubSpot "Connected"): they replied or a call was held -> an Account, whatever their relationship; their hunts closed as converted
  connected?: { at: string | null; via: string | null } | null;
  has?: { video: boolean; demo: boolean };   // UTO-17236: a video / a demo SENT to this person (filter chips Videos recorded / Demos built)
};

/** A person shows ONCE (the owner 12-02): Accounts if client, owner, close friend or friend (network/partner are the tenant workspaces' own labels), else Hunts.
 *  A warm prospect is an Account once connected (viewOf's second argument, migration 0041). */
export const ACCOUNT_RELATIONSHIPS = ["client", "owner", "close_friend", "friend", "network", "partner"];
/** the owner card 12-04, copied from HubSpot's lead status "Connected": first reply or a held call = account (migration 0041 stamps accounts.connected_at). */
export const viewOf = (relationship: string, connected = false): "accounts" | "hunts" => connected || ACCOUNT_RELATIONSHIPS.includes(relationship) ? "accounts" : "hunts";
/** A connected prospect's status reads "converted" (its hunt closed); a client, owner or friend keeps its own status. */
export const accountstatus = (relationship: string, stageOrStatus: string, connected = false) =>
  connected && !ACCOUNT_RELATIONSHIPS.includes(relationship) ? "converted" : String(stageOrStatus).split(":")[0];

export function short(s: string | null | undefined, n = 90) {
  if (!s) return null;
  const body = s.replace(/\r/g, "").split(/\n(?=On .{5,200}wrote:)/)[0].replace(/^\s*(hi|hey|hello|dear)\b(?:[ \t]+\w+)?[ \t]*(?:[,!]|(?=\n))[ \t]*/i, "");
  const line = (body.split(/\n\s*\n/).map(p => p.trim()).find(Boolean) || "").replace(/\s+/g, " ").trim();
  return line.length > n ? line.slice(0, n - 1).replace(/\s+\S*$/, "") + "…" : line;
}

/** The next step when no open next_steps row exists, from the touch log. */
export function deriveNext(o: { replyStatus: string; lastIn: Date | null; lastOut: Date | null; owner: string }): NextStep | null {
  if (o.replyStatus === "booked") return { what: "Call", due: null, owner: "call-operator", derived: true };
  if (o.lastIn && (!o.lastOut || o.lastIn > o.lastOut)) return { what: "Reply", due: iso(new Date(o.lastIn.getTime() + 5 * 60_000)), owner: o.owner, derived: true };
  if (o.lastOut && o.lastIn) return { what: "Follow up", due: iso(new Date(o.lastOut.getTime() + 3 * 86_400_000)), owner: o.owner, derived: true };
  return null;
}

export function sortRows(rows: AccountRow[]) {
  // due soonest first; a step with no date after dated ones; no step last; ties: most recent message first
  const rank = (r: AccountRow) => r.next ? (r.next.due ? 0 : 1) : 2;
  const due = (r: AccountRow) => r.next?.due ? Date.parse(r.next.due) : 0;
  const at = (r: AccountRow) => r.last?.at ? Date.parse(r.last.at) : 0;
  return rows.sort((a, b) => rank(a) - rank(b) || due(a) - due(b) || at(b) - at(a));
}

export async function accountRows(tx: Tx): Promise<AccountRow[]> {
  const steps = (await tx.query(`select distinct on (coalesce(item_id, account_id)) coalesce(item_id, account_id) as k, what, due_at, owner
      from next_steps where done_at is null order by coalesce(item_id, account_id), due_at asc nulls last, created_at`)).rows;
  const stepOf = new Map(steps.map(s => [s.k, { what: s.what, due: iso(s.due_at), owner: ownerName(s.owner), derived: false } as NextStep]));
  // a bounce, an out-of-office, an auto-reply or a "no longer with" notice is not a message to answer: never a "Reply" next step (EAGLE-EYE-1220 #2; Replies owed was 69)
  const REAL = `coalesce(outcome, '') not in ('bounce', 'unsubscribe') and coalesce(reply_class, '') <> 'ooo'
      and coalesce(sender, '') !~* '(mailer-daemon|postmaster|no-?reply@)'
      and coalesce(subject, '') !~* '^\\s*(undeliverable|delivery status notification|mail delivery failed|automatic reply|auto(matic)?[- ]?reply|out of (the )?office|returned mail)'
      and coalesce(subject, '') !~* '(is no longer with|former employee|no longer (works|employed))'`;
  const lastSaid = async (col: "item_id" | "account_id") => new Map((await tx.query(`select distinct on (${col}) ${col} as k, body, received_at, channel
      from replies where ${col} is not null and ${REAL} and body !~* '^\\s*View your message and send a reply'
      order by ${col}, received_at desc`)).rows.map(r => [r.k, r]));
  const lastIn = async (col: "item_id" | "account_id") => new Map((await tx.query(`select ${col} as k, max(received_at) as at, (array_agg(channel order by received_at desc))[1] as channel
      from replies where ${col} is not null and ${REAL} group by ${col}`)).rows.map(r => [r.k, r]));
  const lastOut = async (col: "item_id" | "account_id") => new Map((await tx.query(`select ${col} as k, max(sent_at) as at from touches
      where ${col} is not null and status = 'sent' group by ${col}`)).rows.map(r => [r.k, r.at as Date]));

  // a notice with no text still says something happened: "<channel> message" (Last said is never empty once they have written)
  const said = (s: any, inn: any) => s?.body ? short(s.body) : inn ? `${inn.channel || ""} message`.trim() : null;
  const out: AccountRow[] = [];
  const items = (await tx.query(`select i.id, i.target, i.lead_source, i.reply_status, i.stage, i.backend_agent, i.person_id, p.full_name, p.twenty_id, c.name as company,
        i.external_id, i.details->>'link' as link, (select u.job_url from upwork_jobs u where u.item_id = i.id limit 1) as job_url,
        (select outcome from replies r where r.item_id = i.id and r.outcome is not null order by received_at desc limit 1) as outcome
      from leads i left join people p on p.id = i.person_id left join companies c on c.id = i.company_id
      where i.deleted_at is null and i.account_id is null and i.reply_status in ('replied','booked','won')`)).rows
    .filter(i => !STOP_OUTCOMES.includes(i.outcome));
  const iSaid = await lastSaid("item_id"), iIn = await lastIn("item_id"), iOut = await lastOut("item_id");
  for (const i of items) {
    const sa = iSaid.get(i.id), inn = iIn.get(i.id);
    out.push({ id: i.id, kind: "item", name: i.full_name || i.target, company: i.company || (i.full_name ? i.target : null), type: i.lead_source, origin: i.lead_source,
      status: i.reply_status, itemId: i.id, accountId: null, twentyId: i.twenty_id ?? null, relationship: "prospect", view: "hunts",
      job_id4: jobId4({ kind: i.lead_source, url: i.job_url ?? i.link, external_id: i.external_id, id: i.id }),
      next: stepOf.get(i.id) ?? deriveNext({ replyStatus: i.reply_status, lastIn: inn?.at ?? null, lastOut: iOut.get(i.id) ?? null, owner: ownerName(i.backend_agent || "eagle") }),
      last: { said: said(sa, inn), at: iso(sa?.received_at ?? inn?.at), channel: sa?.channel ?? inn?.channel ?? null } });
    (out[out.length - 1] as any)._person = i.person_id;
  }
  const accounts = (await tx.query(`select r.id, r.kind, r.stage, r.origin, r.status, r.connected_at, r.connected_via, p.full_name, c.name as company, p.id as person_id, p.twenty_id, p.classification, p.close_friend, p.likely_close, p.title as person_title
      from accounts r left join people p on p.id = r.person_id left join companies c on c.id = r.company_id where r.deleted_at is null`)).rows;
  const rSaid = await lastSaid("account_id"), rIn = await lastIn("account_id"), rOut = await lastOut("account_id");
  // UTO-17145: the job an account came from (its newest lead, the one converted when they replied); no lead -> no job id on the row
  const accJob = new Map<string, string>();
  for (const l of (await tx.query(`select distinct on (i.account_id) i.account_id, i.id, i.lead_source, i.external_id, i.details->>'link' as link,
        (select u.job_url from upwork_jobs u where u.item_id = i.id limit 1) as job_url
      from leads i where i.account_id is not null and i.deleted_at is null order by i.account_id, i.signal_at desc nulls last, i.id desc`)).rows)
    accJob.set(l.account_id, jobId4({ kind: l.lead_source, url: l.job_url ?? l.link, external_id: l.external_id, id: l.id }));
  const vids = new Map<string, any[]>();
  for (const v of (await tx.query(`select v.key, v.title, v.status, v.published_url, v.updated_at, u->>'accountId' as account_id from videos v, jsonb_array_elements(coalesce(v.used_in, '[]'::jsonb)) u
      where u ? 'accountId' order by v.updated_at desc, v.id desc`)).rows) {
    const l = vids.get(v.account_id) ?? []; vids.set(v.account_id, l);
    l.push({ key: v.key, title: v.title, status: v.status, url: v.published_url || "/api/vsl/file/" + v.key, at: iso(v.updated_at) });
  }
  // UTO-10929: a video's usedIn.accountId is the person's Twenty id (ACCOUNTS One ID) or the account row id; accept both, newest first
  const vidsOf = (r: any): any[] => [...(vids.get(r.id) ?? []), ...(r.twenty_id && r.twenty_id !== r.id ? vids.get(r.twenty_id) ?? [] : [])].sort((x, y) => String(y.at).localeCompare(String(x.at)));
  for (const r of accounts) {
    const sa = rSaid.get(r.id), inn = rIn.get(r.id);
    // the owner is the JOB acting for the person (inbound/accounts/friends.json): Upwork clients -> upwork-send, anyone else -> comms
    const owner = r.origin === "upwork" ? REPLY_OWNER : "comms";
    out.push({ id: r.id, kind: "account", name: r.full_name || r.company, company: r.full_name ? r.company : null, type: r.kind, origin: r.origin, relationship: r.kind, view: viewOf(r.kind, !!r.connected_at),
      status: accountstatus(r.kind, r.stage || r.status, !!r.connected_at), itemId: null, accountId: r.id, twentyId: r.twenty_id ?? null, video: vidsOf(r)[0] ?? null, videos: vidsOf(r),
      job_id4: accJob.get(r.id) ?? null,
      connected: r.connected_at ? { at: iso(r.connected_at), via: r.connected_via } : null,
      person: r.classification ? { id: r.person_id, classification: r.classification, closeFriend: r.close_friend, likelyClose: r.likely_close, title: r.person_title } : null,
      next: stepOf.get(r.id) ?? deriveNext({ replyStatus: "replied", lastIn: inn?.at ?? null, lastOut: rOut.get(r.id) ?? null, owner }),
      last: sa || inn ? { said: said(sa, inn), at: iso(sa?.received_at ?? inn?.at), channel: sa?.channel ?? inn?.channel ?? null } : null });
    (out[out.length - 1] as any)._person = r.person_id;
  }
  // the CRM people (the LinkedIn export): everyone classified who has no account row of their own; the close-friend flag stays false until the owner marks it
  const have = new Set(accounts.map((r: any) => r.person_id).filter(Boolean));
  const crm = (await tx.query(`select p.id, p.full_name, p.twenty_id, p.title, p.classification, p.close_friend, p.likely_close, p.last_message_at, c.name as company
      from people p left join companies c on c.id = p.company_id where p.deleted_at is null and p.classification is not null and p.close_friend
      order by p.close_friend desc, p.likely_close desc, (p.classification in ('recruiter','hiring_manager')) desc, p.last_message_at desc nulls last, p.full_name limit 1500`)).rows;
  for (const p of crm) if (!have.has(p.id)) out.push({ id: p.id, kind: "account", name: p.full_name, company: p.company, type: "close_friend", relationship: "close_friend", view: "accounts", origin: "linkedin", status: p.classification,
    next: null, last: p.last_message_at ? { said: null, at: iso(p.last_message_at), channel: "linkedin" } : null, itemId: null, accountId: null, twentyId: p.twenty_id ?? null,
    person: { id: p.id, classification: p.classification, closeFriend: p.close_friend, likelyClose: p.likely_close, title: p.title }, _person: p.id } as AccountRow);
  // a person shows ONCE: Tom as a hunt item and an account, or two hunt items -> one row (account rows first so they win)
  const uniq = dedupeRows([...out.filter(r => r.kind === "account"), ...out.filter(r => r.kind !== "account")], r => (r as any)._person ?? null);
  out.length = 0; out.push(...uniq);
  for (const r of out) delete (r as any)._person;
  const kinds = copyKinds();
  for (const r of out) { r.copyEntry = copyEntryFor(r.next?.what, kinds); }
  // UTO-13003: deals are Twenty's (the single source of truth); Eagle keeps none. buildAccounts attaches them from the Twenty cache.
  for (const r of out) r.deals = [];
  return sortRows(out);
}

/** The row's one-line quote (the owner 12-03): when Eagle has no text for the last message, the account thread's own latest text stands in. */
const quote = (s: { dir: "in" | "out"; text: string }) => (s.dir === "out" ? "You: " : "") + short(s.text, 140);
// the owner 12-14 ("leads and accounts seem to not be worked at all"): Eagle's own `replies` rows only hold inbound messages the account loop matched, and
// no SMS / WhatsApp / email send writes a touch, so a row read "Last said 12-02" and "Reply due 12-02" for Max although the thread had a send at 07:00
// today. The account thread (fleet.message, crm.lastSaid / lastIn / lastOut) is the live record: its newer message wins the quote and the sort, and
// a derived "Reply" is answered once the thread has a later outbound. Prior art: HubSpot "Last activity date" (any logged email, call or message, in
// or out), https://knowledge.hubspot.com/records/understand-the-last-activity-date-property
const t = (s?: string | null) => (s ? Date.parse(s) : NaN) || 0;
export function fillSaid(r: AccountRow) {
  const s = r.crm?.lastSaid;
  if (s && (!r.last?.said || t(s.at) > t(r.last?.at))) r.last = { said: quote(s), at: s.at, channel: r.crm?.channel ?? r.last?.channel ?? null };
  const out = Math.max(t(r.crm?.lastOut), t(ourTouch(r))), inn = Math.max(t(r.crm?.lastIn), t(r.next?.derived && r.next.what === "Reply" ? r.next.due : null) - 5 * 60_000);
  if (r.next?.derived && r.next.what === "Reply" && out && out >= inn)
    r.next = { what: "Follow up", due: iso(new Date(out + 3 * 86_400_000)), owner: r.next.owner, derived: true };
  // fleet-46oea (12-14): Eagle's stats read "17 replies owed, the oldest 19 days (Tom Rose on Upwork)", but our room replies to Tom Rose
  // (12-01), Mohamed, Robert Zhang, SULAIMAN, Harp and Niko were newer than their "Reply" next_steps rows, which nothing closed: a
  // non-derived Reply is met by our later send (the room message lands in Twenty as lastInteractionBy the owner, not in crm.lastOut).
  // Same rule as portfolio.ts `met`. A hands-off account (accountGroup IGNORED) owes no reply at all.
  else if (r.next && !r.next.derived && /^reply$/i.test(r.next.what) && out && r.next.due && out >= t(r.next.due) - 5 * 60_000)
    r.next = { what: r.crm?.nextStep || "Follow up", due: r.crm?.nextAt ?? iso(new Date(out + 3 * 86_400_000)), owner: r.next.owner, derived: true };
  if (r.next && /^reply\b/i.test(r.next.what) && (r.crm?.group ?? "").toLowerCase() === "ignored") r.next = null;
}

/** Twenty's last touch when a fleet author wrote it (the owner, travis, eagle...): our room or LinkedIn send that fleet.message never saw.
 *  An allowlist, not "anyone but the person's name": Twenty writes the person's full name ("Sebastian Bedoya Bueno") where Eagle has "Sebastian". */
const OUR_AUTHORS = new Set([OWNER, "travis", "eagle", "fleet", "comms", "architect", "chief"]);
export function ourTouch(r: AccountRow): string | null {
  const by = (r.crm?.lastInteractionBy ?? "").trim().toLowerCase();
  return r.crm?.lastInteractionAt && OUR_AUTHORS.has(by) ? r.crm.lastInteractionAt : null;
}

/** the owner 12-03: each Eagle row gets its account record; an account with a profile but no Eagle row (Youssef on WhatsApp) gets a row of its own. */
export function attachCrm(rows: AccountRow[], crm: { rows: AccountCrm[]; names: (id: string) => string[] }) {
  const key = (s: string) => s.trim().toLowerCase();
  const byName = new Map<string, AccountCrm | null>(), byFirst = new Map<string, AccountCrm | null>();
  for (const c of crm.rows) for (const n of crm.names(c.contact)) {
    const k = key(n), first = k.split(/\s+/)[0];
    byName.set(k, byName.has(k) && byName.get(k) !== c ? null : c);
    byFirst.set(first, byFirst.has(first) && byFirst.get(first) !== c ? null : c);   // two accounts with one first name: never guessed
  }
  const used = new Set<string>(), byId = new Map(crm.rows.map(c => [c.contact, c] as [string, AccountCrm]));
  for (const r of rows) {
    if (r.kind !== "account" || !r.name) { r.crm = null; continue; }
    // the account record whose id is the row's Twenty person id (ACCOUNTS One ID, fleet#10690); a row with no Twenty id: its name
    const k = key(r.name), c = r.twentyId ? byId.get(r.twentyId) ?? null : byName.get(k) ?? (/\s/.test(k) ? null : byFirst.get(k) ?? null) ?? null;
    r.crm = c && !used.has(c.contact) ? c : null;
    if (r.crm) {
      used.add(r.crm.contact); r.brand = r.crm.brand ?? null; fillSaid(r);
      // plan Task 16: the kind is Twenty's (relationship, else accountType), not the accounts.kind cache; accounts.kind stays as it is until the contract task
      if (r.crm.kind) { r.type = r.crm.kind; r.relationship = r.crm.kind; r.view = viewOf(r.crm.kind, !!r.connected); r.status = accountstatus(r.crm.kind, r.status, !!r.connected); }
    }
  }
  for (const c of crm.rows) if (!used.has(c.contact)) {
    // the kind is Twenty's: a prospect is a hunt, never a close friend (UTO-6876)
    const rel = c.kind ?? "close_friend";
    rows.push({ id: "contact:" + c.contact, kind: "account", name: c.name || c.contact, company: c.companyName ?? null, type: rel, origin: c.channel, status: c.status || "live", twentyId: c.contact,
      next: null, last: c.lastSaid ? { said: quote(c.lastSaid), at: c.lastSaid.at, channel: c.channel } : c.lastIn ? { said: null, at: c.lastIn, channel: c.channel } : null, itemId: null, accountId: null, crm: c, brand: c.brand ?? null,
      relationship: rel, view: viewOf(rel), deals: [] });
  }
  return sortRows(rows);
}

/** UTO-13003: each account row's deals, read from Twenty (by the row's Twenty person id), lost deals left out. */
export function attachTwentyDeals(rows: AccountRow[], deals: TwentyDeal[]) {
  for (const r of rows) r.deals = dealsForPerson(deals, r.twentyId);
  return rows;
}

/** The pipelines with their open and total deals (stored deals plus the Upwork / job hunt rows they stand for). */
export async function pipelineCounts(tx: Tx) {
  return (await tx.query(`select p.key, p.label, count(d.id) filter (where d.open) as open, count(d.id) as total
      from pipelines p left join deal_rows d on d.pipeline = p.key group by p.key, p.label, p.position order by p.position`)).rows
    .map((r: any) => ({ key: r.key, label: r.label, open: Number(r.open), total: Number(r.total) }));
}
/** UTO-17236: each row's `has` = a video / a demo SENT to this person, read from the person's leads (the row's own lead, or every lead converted into the account). */
export async function attachHas(ws: string, tx: Tx, rows: AccountRow[]) {
  const light = new Map((await lightRows(ws)).map(l => [l.id, l])), byAccount = new Map<string, string[]>();
  for (const l of (await tx.query("select id, account_id from leads where account_id is not null and deleted_at is null")).rows) byAccount.set(l.account_id, [...(byAccount.get(l.account_id) ?? []), l.id]);
  for (const r of rows) {
    const ls = [r.itemId, ...(r.accountId ? byAccount.get(r.accountId) ?? [] : [])].map(id => id ? light.get(id) : undefined).filter(Boolean) as any[];
    r.has = { video: ls.some(videoSent) || (r.videos ?? []).length > 0, demo: ls.some(demoSent) };
  }
}
export const accountHasOk = (r: AccountRow, h?: Has) => !h || ((!h.video || !!r.has?.video) && (!h.demo || !!r.has?.demo));
const PERSONAL = new Set(["friend", "close_friend"]);
/** fleet#17532 T8 (the owner 12-20): "one row per company with its people". The stage is Twenty's (lead | account | customer): an account or
 *  customer shows in Accounts whatever the older kind says. Two or more rows of one Twenty company fold into ONE row named for the company;
 *  its subtitle lists the people (and who introduced them), `people` carries each one, and the row opens the first person's record.
 *  Copied from Close (a lead = a company holding its contacts) and HubSpot's company record with associated contacts. */
export function byCompany(rows: AccountRow[]): AccountRow[] {
  for (const r of rows) {
    const st = r.crm?.stage ?? null;
    if (st) { r.stage = st; if (st === "account" || st === "customer") { r.view = "accounts"; r.type = st; } }
    if (r.crm?.companyId) r.companyId = r.crm.companyId;
  }
  const groups = new Map<string, AccountRow[]>();
  for (const r of rows) if (r.companyId) groups.set(r.companyId, [...(groups.get(r.companyId) ?? []), r]);
  const drop = new Set<AccountRow>();
  for (const [cid, g] of groups) {
    if (g.length < 2) continue;
    const rank = (x: AccountRow) => ["customer", "account", "lead"].indexOf(x.stage ?? "lead");
    g.sort((a, z) => rank(a) - rank(z) || a.name.localeCompare(z.name));
    const head = g[0], people = g.map(x => ({ id: x.id, name: x.name, stage: x.stage ?? null, source: x.crm?.source ?? null, introducedBy: x.crm?.introducedBy ?? null }));
    const intro = [...new Set(people.map(p => p.introducedBy).filter(Boolean))];
    const latest = g.map(x => x.last).filter(Boolean).sort((a, z) => Date.parse(z!.at || "0") - Date.parse(a!.at || "0"))[0] ?? null;
    const co = head.crm?.companyName || head.company || cid;
    head.name = co;
    head.company = people.map(p => p.name).join(", ") + (intro.length ? " · introduced by " + intro.join(", ") : "");
    head.people = people; head.last = latest; head.companyId = cid;
    for (const x of g.slice(1)) drop.add(x);
  }
  return rows.filter(r => !drop.has(r));
}

const TEST_ROW = /\bfleet test\b|\be2e\b.*\btest\b|knowledge#\d+|\[fleet test/i;
export async function buildAccounts(ws: string, has?: Has) {
  return withWorkspace(ws, async tx => {
    const self = (await tx.query("select slug from workspaces where id = $1", [ws])).rows[0]?.slug ?? null;
    const rows = await accountRows(tx), pipelines = await pipelineCounts(tx);
    // the account system (profiles, hold, ledger) is the owner's own fleet on Ra: other tenants get their rows without it
    let system: Accountsystem | null = null;
    if (self === OWNER) { const crm = await accountCrm(); attachCrm(rows, crm); system = crm.system; attachTwentyDeals(rows, await dealCache.all()); }
    await attachHas(ws, tx, rows).catch(() => {});   // no lead data: every row reads has none
    // EAGLE-EYE-1220 #3: Eagle Eye is a product, not his address book: personal friends and the fleet's test rows ("Fleet Test", "E2E ... Test", knowledge#) leave the list,
    // and every count on the page is this one list's length (total = rows.length)
    const work = byCompany(rows.filter(r => !PERSONAL.has(String(r.relationship ?? "")) && !TEST_ROW.test(`${r.name ?? ""} ${r.company ?? ""}`)));
    const shown = has ? work.filter(r => accountHasOk(r, has)) : work;
    return { rows: shown, total: shown.length, pipelines, system, built: iso(new Date()), self };
  });
}
