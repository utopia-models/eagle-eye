// Eagle Eye reads the person from Twenty (design 7.9, plan Task 16; Part of #2486). Read-only: this file has no write call.
// Twenty is the one record of an account: the roster (lane = ACCOUNT), kind (accountType), stage, last touch, open asks, module URL,
// paid and the timeline (the chatMessage "Event" rows). Same bearer and base as twenty_deals.ts. The page never decides a stage: it
// shows lifecycleStage as stage.py (plan Task 21) writes it; the clock fields (lastInteractionAt, openAsks, oldestUnansweredAt) are
// written by reply_clock.py (Task 11). A field not written yet reads as null, never as a guess.
import { twentyKey, twentyUrl } from "./twenty_deals.ts";
import { ignoredIds, type IgnoreCandidate } from "./ignored.ts";

/** One account person as the Eagle Eye account page needs it. */
export type AccountRow = {
  personId: string; name: string; lane: string | null; accountType: string | null; lifecycleStage: string | null; stageSince: string | null;
  lastInteractionAt: string | null; lastInteractionChannel: string | null; openAsks: number | null; oldestUnansweredAt: string | null;
  moduleUrl: string | null; paidCents: number; connectionStrength: string | null;
  emails: string[]; phones: string[]; playbook: string | null;
  /** Twenty's `relationship` (the label the old accounts.kind cache copied); null when not set */
  relationship: string | null;
  /** UTO-16810: who wrote the latest touch (stage.py: the author of our outbound, the person's name for theirs), the next step and its date,
   *  and the account group (IGNORED = hands-off). null when not written. */
  lastInteractionBy?: string | null; nextInteractionAt?: string | null; nextStep?: string | null; accountGroup?: string | null;
  /** the owner 12-18 brand tag (inbound/crm/brand_tag.py): Twenty person.brand, owner | utopia | both; null = not classified yet */
  brand?: BrandTag | null;
  /** fleet#17532 T8: the one stage (lead | account | customer | advocate | not_business), where they came from, who introduced them,
   *  and their Twenty company (Twenty is the one source of truth; the Accounts tab shows one row per company with its people) */
  stage?: string | null; source?: string | null; introducedBy?: string | null; companyId?: string | null; companyName?: string | null;
};
export type BrandTag = "owner" | "utopia" | "both";
/** Twenty `brand` (OWNER / UTOPIA / BOTH) -> the brand word; anything else -> null (never a guess). */
export const brandOf = (v: unknown): BrandTag | null => { const b = String(v ?? "").trim().toLowerCase(); return b === "owner" || b === "utopia" || b === "both" ? b : null; };
/** One Event row (chatMessage) of a person's timeline. */
export type EventRow = {
  id: string; at: string | null; kind: string; channel: string | null; direction: string | null; text: string | null; author: string | null;
  line: string | null; legacy: boolean; legacyDupOf: string | null; needsReply: boolean;
};

/** One page of a Twenty list: the rows and the cursor of the next page (null when it was the last). */
export type Page = { rows: any[]; next: string | null };
export type Source = (plural: string, q: Record<string, string>) => Promise<Page>;

const PAGE_CAP = 200;
/** The live source: GET /rest/<plural>?<q> with the bearer of twenty_deals.ts. */
export const httpSource: Source = async (plural, q) => {
  const tok = await twentyKey();
  if (!tok) throw new Error("no Twenty API key (TWENTY_API_KEY / TWENTY_API_KEY_FILE / Infisical utopia/TWENTY_API_KEY)");
  const qs = new URLSearchParams({ limit: "200", ...q }).toString();
  const r = await fetch(`${twentyUrl()}/rest/${plural}?${qs}`, { headers: { authorization: "Bearer " + tok, accept: "application/json" }, signal: AbortSignal.timeout(30_000) });
  if (!r.ok) throw new Error(`twenty /rest/${plural} ${r.status}`);
  const b: any = await r.json();
  const pi = b?.pageInfo ?? {};
  return { rows: b?.data?.[plural] ?? [], next: pi.hasNextPage && pi.endCursor ? String(pi.endCursor) : null };
};
let source: Source = httpSource;
/** Tests swap the source (a fake Twenty); no argument restores the live one. */
export function setTwentySource(s?: Source) { source = s ?? httpSource; idMemo = null; }

async function all(plural: string, q: Record<string, string>): Promise<any[]> {
  const out: any[] = [];
  let after: string | null = null;
  for (let i = 0; i < PAGE_CAP; i++) {
    const p = await source(plural, after ? { ...q, starting_after: after } : q);
    out.push(...p.rows);
    if (!p.next) break;
    after = p.next;
  }
  return out;
}

/** The account type, one of the six (any case); anything else is null, never guessed. */
export const ACCOUNT_TYPES = ["prospect", "client", "partner", "internal", "friend", "family"];
export const accountTypeOf = (v: unknown): string | null => { const x = String(v ?? "").toLowerCase(); return ACCOUNT_TYPES.includes(x) ? x : null; };

const s = (v: unknown): string | null => v == null || v === "" ? null : String(v);
const lower = (v: unknown): string | null => { const x = s(v); return x ? x.toLowerCase() : null; };
const num = (v: unknown): number | null => { if (v == null || v === "") return null; const n = Number(v); return Number.isFinite(n) ? n : null; };
const fullName = (n: any) => [n?.firstName, n?.lastName].map(x => String(x ?? "").trim()).filter(Boolean).join(" ");
const phoneOf = (p: any): string[] => {
  const ph = p?.phones ?? {};
  const raw = [[ph.primaryPhoneCallingCode, ph.primaryPhoneNumber], ...(Array.isArray(ph.additionalPhones) ? ph.additionalPhones.map((x: any) => [x?.callingCode, x?.number]) : [])];
  return raw.filter(([, n]) => n).map(([c, n]) => (String(c ?? "").startsWith("+") ? String(c) : c ? "+" + c : "") + String(n).replace(/\D/g, ""));
};
const emailOf = (p: any): string[] => {
  const e = p?.emails ?? {};
  return [e.primaryEmail, ...(Array.isArray(e.additionalEmails) ? e.additionalEmails : [])].map(x => String(x ?? "").trim().toLowerCase()).filter(Boolean);
};

/** What the person paid: the `payment` Events the books classifier called `earned` (loans, personal money and transfers never count; spec 7.4). */
export function paidCentsOf(events: any[]): number {
  let n = 0;
  for (const e of events) {
    const m = e?.meta && typeof e.meta === "object" ? e.meta : {};
    if (lower(e?.kind) !== "payment" || lower(m.class) !== "earned" || e.deletedAt) continue;
    n += (num(m.amount_cents) ?? 0) - (num(m.refunded_cents) ?? 0);
  }
  return Math.max(0, Math.round(n));
}

/** What the person paid per the Twenty deals: the paid milestones (they stand for their contract), else every paid deal that carries an amount. Open and lost deals never count. */
export function paidDealCentsOf(deals: any[]): number {
  const paid = deals.map(d => ({ stage: lower(d?.stage), kind: lower(d?.kind), amount: num(d?.amountCents) ?? 0, gone: !!d?.deletedAt })).filter(d => d.stage === "paid" && !d.gone && d.amount > 0);
  const milestones = paid.filter(d => d.kind === "milestone");
  return Math.max(0, Math.round((milestones.length ? milestones : paid).reduce((n, d) => n + d.amount, 0)));
}

/** The later of two instants (ISO strings); null when neither is a date. */
const later = (a: unknown, b: unknown): string | null => {
  const x = s(a), y = s(b), tx = x ? Date.parse(x) : NaN, ty = y ? Date.parse(y) : NaN;
  return Number.isNaN(tx) ? (Number.isNaN(ty) ? null : y) : Number.isNaN(ty) || tx >= ty ? x : y;
};

/** A Twenty person record -> AccountRow (paid is filled by accounts()). Last touch is lastInteractionAt, or the later of lastIn and lastOut
 *  until the clock writes it (Task 21); read-side only, Twenty is never written. */
export function toAccountRow(p: any, paidCents = 0): AccountRow {
  return {
    personId: String(p.id), name: fullName(p.name) || String(p.id), lane: lower(p.lane), accountType: accountTypeOf(p.accountType), lifecycleStage: lower(p.lifecycleStage),
    stageSince: s(p.stageSince), lastInteractionAt: s(p.lastInteractionAt) ?? later(p.lastIn, p.lastOut), lastInteractionChannel: s(p.lastInteractionChannel), openAsks: num(p.openAsks),
    oldestUnansweredAt: s(p.oldestUnansweredAt), moduleUrl: s(p.moduleUrl), paidCents, connectionStrength: lower(p.connectionStrength),
    emails: emailOf(p), phones: phoneOf(p), playbook: s(p.playbook), relationship: lower(p.relationship),
    lastInteractionBy: s(p.lastInteractionBy), nextInteractionAt: s(p.nextInteractionAt),
    nextStep: s(p.decisionNextStep && typeof p.decisionNextStep === "object" ? p.decisionNextStep.value : p.decisionNextStep), accountGroup: lower(p.accountGroup),
    brand: brandOf(p.brand),
    stage: lower(p.stage), source: lower(p.source), introducedBy: s(p.introducedBy), companyId: s(p.companyId),
    companyName: s(p.company && typeof p.company === "object" ? p.company.name : null),
  };
}

/** Twenty `relationship` -> the kind word Eagle shows (the vocabulary of eagle/people/account_kind_sync.py KINDS, migration 0042). */
const KINDS: Record<string, string> = { client: "client", owner: "owner", close_friend: "close_friend", friend: "friend", warm_prospect: "warm_prospect", prospect: "warm_prospect",
  investor: "investor", candidate: "candidate", partner: "partner" };
/** accountType, the fallback when `relationship` is not set (family and friend people were close friends of the account system). */
const TYPE_KINDS: Record<string, string> = { client: "client", prospect: "warm_prospect", partner: "partner", internal: "owner", friend: "friend", family: "close_friend" };
/** The one kind of an account person: Twenty's relationship, else its accountType; null when neither is set. */
export const kindOf = (a: Pick<AccountRow, "relationship" | "accountType">): string | null =>
  (a.relationship && KINDS[a.relationship]) || (a.accountType && TYPE_KINDS[a.accountType]) || null;

const candidate = (p: any): IgnoreCandidate => ({ id: String(p.id), name: fullName(p.name), phones: phoneOf(p), emails: emailOf(p),
  lids: (Array.isArray(p.handles) ? p.handles : []).map((h: any) => String(h?.value ?? "")).filter((v: string) => v.endsWith("@lid")) });
/** The account roster: lane = ACCOUNT, not deleted, and not on the ignore list (task 16b D1: the doors' own predicate). */
async function roster(): Promise<any[]> {
  const people = (await all("people", { filter: "lane[eq]:ACCOUNT" })).filter(p => !p.deletedAt);
  const skip = await ignoredIds(people.map(candidate));
  return people.filter(p => !skip.has(String(p.id)));
}

/** Every account person: lane = ACCOUNT, with the money they paid (the `payment` Events, else the paid deal milestones). Sorted by name. A Twenty that cannot be read throws. */
export async function accounts(): Promise<AccountRow[]> {
  const people = await roster();
  const pay = await all("chatMessages", { filter: "kind[eq]:PAYMENT" }).catch(() => [] as any[]);   // money is a column of the row: an unreadable payment list leaves it 0, not the page
  const paidDeals = await all("deals", { filter: "stage[eq]:PAID" }).catch(() => [] as any[]);
  const paid = new Map<string, any[]>(), dealsOf = new Map<string, any[]>();
  for (const e of pay) if (e.personId) paid.set(String(e.personId), [...(paid.get(String(e.personId)) ?? []), e]);
  for (const d of paidDeals) if (d.personId) dealsOf.set(String(d.personId), [...(dealsOf.get(String(d.personId)) ?? []), d]);
  // one money: a person's payment Events and their paid deals describe the same money, so the larger of the two stands (never the sum)
  const cents = (id: string) => Math.max(paidCentsOf(paid.get(id) ?? []), paidDealCentsOf(dealsOf.get(id) ?? []));
  // fleet#17532 T8: the company name for the one-row-per-company Accounts view (the people list carries only companyId)
  const cids = [...new Set(people.map(p => p.companyId).filter(Boolean).map(String))];
  const names = new Map<string, string>();
  for (let i = 0; i < cids.length; i += 50) {
    const part = cids.slice(i, i + 50);
    const rows = await all("companies", { filter: `id[in]:[${part.map(c => JSON.stringify(c)).join(",")}]` }).catch(() => [] as any[]);
    for (const c of rows) if (c?.id && c?.name) names.set(String(c.id), String(c.name));
  }
  for (const p of people) if (p.companyId && !p.company && names.has(String(p.companyId))) p.company = { name: names.get(String(p.companyId)) };
  return people.map(p => toAccountRow(p, cents(String(p.id)))).sort((a, b) => a.name.localeCompare(b.name));
}

let idMemo: { at: number; ids: Map<string, true> } | null = null;
/** The ids of every account person (lane ACCOUNT), read at most once a minute: the hub beacon asks on every copy click. Twenty unreadable -> empty (the caller falls back to Eagle's own people table). */
export async function accountIds(): Promise<Map<string, true>> {
  if (idMemo && Date.now() - idMemo.at < 60_000) return idMemo.ids;
  try {
    const ids = new Map((await roster()).map(p => [String(p.id), true as const]));
    idMemo = { at: Date.now(), ids };
    return ids;
  } catch { return new Map(); }
}

/** A chatMessage -> EventRow. `legacy_dup_of` is the kept-copy marker of the Upwork backfill (dedupe_events.py): the later copies carry it. */
export function toEventRow(e: any): EventRow {
  const m = e?.meta && typeof e.meta === "object" ? e.meta : {};
  return { id: String(e.id), at: s(e.sentAt) ?? s(e.createdAt), kind: lower(e.kind) ?? "message", channel: s(e.channel), direction: lower(e.direction),
    text: s(e.body), author: s(e.author), line: s(e.line), legacy: m.legacy === true, legacyDupOf: s(m.legacy_dup_of), needsReply: e.needsReply === true };
}

/** The person's timeline in one pass over their Event rows (newest first): the first `limit` shown rows and how many duplicate legacy copies (`meta.legacy_dup_of`)
 *  were hidden. Twenty cannot filter inside `meta`, so the duplicates are told apart here. `showDup` keeps them in the rows. */
export async function timelineWithHidden(personId: string, limit = 50, opts: { showDup?: boolean } = {}): Promise<{ rows: EventRow[]; hidden: number; more: number }> {
  const rows: EventRow[] = [];
  let hidden = 0, more = 0, after: string | null = null;
  for (let i = 0; i < PAGE_CAP; i++) {
    const q: Record<string, string> = { filter: `personId[eq]:"${String(personId).replace(/["\\]/g, "")}"`, order_by: "sentAt[DescNullsLast]" };
    if (after) q.starting_after = after;
    const p = await source("chatMessages", q);
    for (const e of p.rows) {
      if (e.deletedAt) continue;
      const r = toEventRow(e);
      if (r.legacyDupOf && !opts.showDup) { hidden++; continue; }
      if (rows.length < limit) rows.push(r); else more++;   // task 16b D4: the rows past the cap are counted, never silent
    }
    if (!p.next) break;
    after = p.next;
  }
  return { rows: rows.sort((a, b) => Date.parse(b.at ?? "") - Date.parse(a.at ?? "") || 0), hidden, more };
}

/** The person's timeline, newest first, `limit` rows; duplicate legacy copies hidden unless `showDup`. */
export async function timeline(personId: string, limit = 50, opts: { showDup?: boolean } = {}): Promise<EventRow[]> {
  const out: EventRow[] = [];
  let after: string | null = null;
  for (let i = 0; i < PAGE_CAP && out.length < limit; i++) {
    const q: Record<string, string> = { filter: `personId[eq]:"${String(personId).replace(/["\\]/g, "")}"`, order_by: "sentAt[DescNullsLast]" };
    if (after) q.starting_after = after;
    const p = await source("chatMessages", q);
    for (const e of p.rows) {
      if (e.deletedAt) continue;
      const r = toEventRow(e);
      if (r.legacyDupOf && !opts.showDup) continue;
      out.push(r);
      if (out.length >= limit) break;
    }
    if (!p.next) break;
    after = p.next;
  }
  return out.sort((a, b) => Date.parse(b.at ?? "") - Date.parse(a.at ?? "") || 0).slice(0, limit);
}

/** How many rows of the person are hidden as duplicate copies (shown on the page so a hidden copy is never silent). */
export async function hiddenDuplicates(personId: string): Promise<number> { return (await timelineWithHidden(personId, 0)).hidden; }

export const twentyRead = { accounts, timeline, timelineWithHidden, hiddenDuplicates, accountIds };
