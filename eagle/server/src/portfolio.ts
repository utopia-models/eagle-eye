// ACCOUNTS portfolio view (the owner 12-10: "We need better account management ... you keep saying the same names over and over"; UTO-12678).
// Copied from HubSpot's Customer Success workspace (knowledge.hubspot.com/customer-success/use-the-customer-success-workspace): one list of
// EVERY account with its health score, the at-risk share, and the tasks due today / overdue, sorted by priority. The score is a rules-based
// scorecard (Gainsight Scorecards: weighted measures rolled into one 0-100 score; bands green 75+, yellow 50-74, red < 50) and each account
// carries ONE next action typed like a Gainsight Cockpit CTA (Risk, Opportunity, Lifecycle, Objective). Spec: audit/account-management-1210.md s3.
//
// Pure: it reads the relationship rows the server already builds for the Accounts list (Eagle rows + the contact agent's own record + open
// deals) and derives the fields; nothing is stored (doctrine: status is derived). The daily account digest (control/contacts/account_review.py)
// reads this same list, so the phone and the digest card rank the book the same way.

/** The slice of a relationship row (server list rows) the scorecard reads. */
export type AccountRow = {
  id: string; kind: string; name: string; company?: string | null; type: string; origin?: string | null; status?: string | null; relationship?: string | null;
  twentyId?: string | null; accountType?: string | null;
  next?: { what: string; due: string | null; derived?: boolean } | null;
  last?: { said: string | null; at: string | null; channel?: string | null } | null;
  crm?: { label?: string | null; lastIn?: string | null; lastOut?: string | null; cards?: number; oldestCard?: string | null; value?: string | null;
    lastSaid?: { dir: "in" | "out"; text: string; at: string } | null;
    money?: { paid: number; owed: number | null; events?: number } | null;
    /** UTO-16810: Twenty's person record (stage.py): the latest touch and its author, the next step and its date, the account group */
    name?: string | null; lastInteractionAt?: string | null; lastInteractionBy?: string | null; nextAt?: string | null; nextStep?: string | null; group?: string | null } | null;
  /** Twenty's deals for this person (UTO-13003: Twenty is the single source of truth; `source: "twenty"` marks a deal read from it). */
  deals?: { id?: string; pipeline?: string; stage: string; title: string; amountCents: number | null; source?: "twenty" }[];
};

export type AccountType = "Prospect" | "Client" | "Partner" | "Internal" | "Friend" | "Family";
export type Band = "green" | "yellow" | "red";
export type CtaType = "Risk" | "Opportunity" | "Lifecycle" | "Objective";
export type Measures = { response: number; engagement: number; promises: number; sentiment: number; money: number };
export type Account = {
  id: string; twentyId: string | null; name: string; company: string | null;
  type: AccountType; tier: "high" | "mid" | "tech"; health: number; band: Band; measures: Measures;
  /** Real landed + signed money in USD, or null when no source holds one (the phone shows "—"; never a made-up number). */
  valueUsd: number | null; valueSource: "ledger" | "deal" | "ledger+deal" | "fact" | null; priority: number;
  lastIn: string | null; lastOut: string | null; lastTouch: string | null;
  next: { type: CtaType; what: string; due: string | null; overdue: boolean; dueToday: boolean } | null;
};
export type AccountSummary = {
  total: number; green: number; yellow: number; red: number; atRiskShare: number; dueToday: number; overdue: number;
  avgHealth: number; byType: Record<string, number>;
};

// The scorecard weights (spec s3 "Health measures"): response time vs SLO 30, engagement (inbound in 14 d) 20, open promises overdue 20,
// sentiment of the last inbound 15, money state (paid / owed / none) 15.
export const WEIGHTS = { response: 30, engagement: 20, promises: 20, sentiment: 15, money: 15 } as const;
export const SLO_MIN = 30;   // first-reply SLO (audit/accounts-inbound-review-1210.md: 44% inside 30 min today)
export const band = (h: number): Band => h >= 75 ? "green" : h >= 50 ? "yellow" : "red";

// Types Twenty holds wrong today (spec s1), corrected here until Twenty carries `accountType` (build task 1, Parallel Change).
// A row that carries `accountType` itself wins over this table.
export const TYPE_FIX: Record<string, AccountType> = {
  "919a69d8-26ce-4cd5-8d5c-068d6e917f99": "Partner",    // Corey: client at cost, the partner (contact agent PARTNER_ID)
  "1f43f4ed-2040-42f8-b0cf-1b5e1b2d0a21": "Partner",    // Max Forbang: client in Twenty, brief says "NOT a paying relationship ... partner"
  "56b405b9-8967-4e3a-8127-641d8e711121": "Prospect",   // Sebastian: free_friend in Twenty, a prospect (the owner card 12-03)
  "8afccf85-5c9d-4550-b643-a5fe38bff00f": "Internal",   // Osman Khalid: owner / 0.5% shareholder
};

const DAY = 86_400_000, MIN = 60_000;
const ms = (s: string | null | undefined) => (s ? Date.parse(s) : NaN);
const newer = (a: string | null | undefined, b: string | null | undefined) => {
  const x = ms(a), y = ms(b);
  return Number.isNaN(x) ? b ?? null : Number.isNaN(y) || x >= y ? a ?? null : b ?? null;
};

export function accountType(r: AccountRow): AccountType {
  const fixed = r.accountType ?? (r.twentyId ? TYPE_FIX[r.twentyId] : undefined);
  if (fixed) return fixed as AccountType;
  const label = `${r.crm?.label ?? ""} ${r.relationship ?? ""} ${r.type ?? ""}`.toLowerCase();
  if (/family/.test(label)) return "Family";
  if (/partner/.test(label)) return "Partner";
  if (/client|customer/.test(label)) return "Client";
  if (/owner|internal|shareholder/.test(label)) return "Internal";
  if (r.kind === "item" || /prospect|_reply\b|lead/.test(label) || (r.deals?.length ?? 0) > 0) return "Prospect";
  return "Friend";
}

/** An account is a person we have a relationship with: a relationship row, a contact-agent record, a reply, or an open deal.
 *  The LinkedIn export's classified people (no record, no deal, no step) are a contact list, not the book. */
export const isAccount = (r: AccountRow) => r.kind === "item" || !(r.origin === "linkedin" && r.relationship === "close_friend" && !r.crm && !r.deals?.length && !r.next);

const POS = /\b(thanks|thank you|great|perfect|sounds good|love|awesome|yes|booked|confirmed|let'?s do|happy to)\b/i;
const NEG = /\b(not interested|no longer|cancel|unfortunately|refund|disappointed|stop|unsubscribe|too expensive|frustrat)/i;
/** The last thing THEY said, read with two word lists (rules-based first, as Gainsight recommends): positive 15, neutral 8, negative 0. */
export function sentiment(said: string | null | undefined, theirs: boolean): number {
  if (!said || !theirs) return 8;
  if (NEG.test(said)) return 0;
  return POS.test(said) ? 15 : 8;
}

/** Landed + signed money in USD, from real records only, first source that exists:
 *  0. Twenty's priced deals (lost ones left out) when the account has any: Twenty is the single source of truth (UTO-13003),
 *  1. the money ledger (contact-agent money: paid + still-owed invoices) plus any deal amounts the row carries,
 *  2. else the first dollar amount on the account's value fact ("$1.2k retainer").
 *  Nothing recorded, or only a $0 ("$0 until priced"): null, which the phone shows as "—" and the ranking treats as unpriced. */
export function valueOf(r: AccountRow): { usd: number | null; source: Account["valueSource"] } {
  const round = (n: number) => Math.round(n * 100) / 100;
  // UTO-13003: Twenty is the single source of truth for deal values. When Twenty holds a priced deal for the account, its deals ARE the
  // value; the contact agent's ledger is the payment trail of that same money (Corey's $8.31 is both a Twenty deal and a Stripe payment),
  // so it is not added on top. The caller passes Twenty's deals with the lost ones already left out (twenty_deals.ts dealsForPerson).
  const twenty = (r.deals ?? []).filter(d => d.source === "twenty" && (d.amountCents ?? 0) > 0);
  if (twenty.length) return { usd: round(twenty.reduce((s, d) => s + d.amountCents! / 100, 0)), source: "deal" };
  const m = r.crm?.money, ledger = m ? (m.paid || 0) + (m.owed || 0) : 0;
  const deals = (r.deals ?? []).reduce((s, d) => s + (d.amountCents ? d.amountCents / 100 : 0), 0);
  if (ledger > 0 || deals > 0) return { usd: round(ledger + deals), source: ledger > 0 && deals > 0 ? "ledger+deal" : ledger > 0 ? "ledger" : "deal" };
  const f = (r.crm?.value ?? "").match(/\$\s?([\d,]+(?:\.\d+)?)\s*(k\b)?/i);
  const fact = f ? Number(f[1].replace(/,/g, "")) * (f[2] ? 1000 : 1) : 0;
  return fact > 0 ? { usd: round(fact), source: "fact" } : { usd: null, source: null };
}
export const valueUsd = (r: AccountRow): number | null => valueOf(r).usd;

/** Rank by type when no money is recorded (Client > Partner > Prospect > the rest). */
const TYPE_RANK: Record<AccountType, number> = { Client: 4, Partner: 3, Prospect: 2, Internal: 1, Friend: 0, Family: 0 };
/** One sortable number, higher = work it first. Priced accounts lead, by value x (100 - health); unpriced accounts follow, by type and then
 *  by risk (100 - health). The two bands never mix, so a $0 prospect cannot outrank a paying client. */
export const priorityOf = (value: number | null, type: AccountType, health: number) =>
  value != null ? Math.round(1e6 + value * (100 - health)) : TYPE_RANK[type] * 1000 + (100 - health);

const cairoDay = (t: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(t));

/** UTO-16810: Twenty's latest touch when it is ours (lastInteractionBy is an author, not the person's own name), else null. */
export function twentyOut(r: AccountRow): string | null {
  const by = (r.crm?.lastInteractionBy ?? "").trim().toLowerCase(), who = (r.crm?.name ?? r.name ?? "").trim().toLowerCase();
  return r.crm?.lastInteractionAt && by && by !== "them" && by !== who ? r.crm.lastInteractionAt : null;
}
/** UTO-16810: a hands-off account (Twenty accountGroup IGNORED) is out of the book: no next action, never counted overdue. */
export const handsOff = (r: AccountRow) => (r.crm?.group ?? "").toLowerCase() === "ignored";

export function scoreAccount(r: AccountRow, now: number): Account {
  const type = accountType(r);
  // UTO-16810: our own newer touch on Twenty (an Upwork room or LinkedIn message the ledger never saw) counts as our outbound, so an
  // account where our message is newest is not "they wrote last"
  const lastIn = newer(r.crm?.lastIn, r.last?.at), lastOut = newer(r.crm?.lastOut, twentyOut(r));
  const tIn = ms(lastIn), tOut = ms(lastOut);
  const waiting = !Number.isNaN(tIn) && (Number.isNaN(tOut) || tIn > tOut);
  const cards = r.crm?.cards ?? 0;
  const waitedMin = waiting ? (now - tIn) / MIN : cards && r.crm?.oldestCard ? (now - ms(r.crm.oldestCard)) / MIN : 0;
  // response vs the 30-min SLO: inside it full marks, then 20 / 10 / 0 at 2 h / 24 h / older
  const response = !(waiting || cards) || waitedMin <= SLO_MIN ? 30 : waitedMin <= 120 ? 20 : waitedMin <= 1440 ? 10 : 0;
  const inAge = Number.isNaN(tIn) ? Infinity : now - tIn;
  const engagement = inAge <= 14 * DAY ? 20 : inAge <= 30 * DAY ? 10 : 0;
  // a next_steps row is our promise; else Twenty's decided next step and date (stage.py, re-dated by a sent reply); a derived step is the touch log
  const tw = r.crm?.nextStep ? { what: r.crm.nextStep, due: r.crm.nextAt ?? null } : null;
  // a next_steps row due before our own newer outbound was met by that send (a "Reply" row the room reply answered): it no longer decides
  const met = !!(r.next?.due && /^reply\b/i.test(r.next.what) && !Number.isNaN(tOut) && ms(r.next.due) <= tOut);
  const step = r.next && !r.next.derived && !met ? r.next : tw;
  const promiseOverdue = !!(step?.due && ms(step.due) < now);
  const promises = promiseOverdue ? 0 : 20;
  const theirs = waiting || (!!r.crm?.lastSaid && r.crm.lastSaid.dir === "in") || (!!r.last?.said && !/^You:/.test(r.last.said));
  const sent = sentiment(r.crm?.lastSaid?.dir === "in" ? r.crm.lastSaid.text : r.last?.said, theirs);
  const stages = (r.deals ?? []).map(d => (d.stage || "").toLowerCase());
  const valueTxt = (r.crm?.value ?? "").toLowerCase();
  const owed = stages.some(s => /invoic|owed|due/.test(s)) || /\bowed?\b|unpaid|overdue/.test(valueTxt);
  const paid = !owed && (stages.some(s => /won|paid|closed/.test(s)) || /\bpaid\b|deposit/.test(valueTxt));
  const money = paid ? 15 : owed ? 5 : 10;
  const measures = { response, engagement, promises, sentiment: sent, money };
  const health = response + engagement + promises + sent + money;
  const { usd: value, source: valueSource } = valueOf(r);
  const hot = type === "Prospect" && (r.status === "booked" || (r.deals?.length ?? 0) > 0 || inAge <= 7 * DAY);
  const tier = type === "Client" || type === "Partner" || hot ? "high" : type === "Prospect" || type === "Internal" ? "mid" : "tech";

  // ONE next action, first rule that fits (Gainsight Cockpit CTA types; spec s3 "Next-best-action rules")
  let next: Account["next"] = null;
  const mk = (t: CtaType, what: string, due: string | null) => {
    const d = ms(due), today = cairoDay(now);
    // HubSpot's two task counts: due today (Cairo day) and overdue (past due on an earlier day)
    return { type: t, what, due, overdue: !Number.isNaN(d) && d < now && cairoDay(d) !== today, dueToday: !Number.isNaN(d) && cairoDay(d) === today };
  };
  const iso = (t: number) => new Date(t).toISOString().replace(/\.\d{3}Z$/, "Z");
  const tLast = Math.max(Number.isNaN(tIn) ? 0 : tIn, Number.isNaN(tOut) ? 0 : tOut);
  if (cards) next = mk("Risk", `Answer ${cards} reply card${cards > 1 ? "s" : ""}`, r.crm?.oldestCard ? iso(ms(r.crm.oldestCard) + SLO_MIN * MIN) : null);
  else if (waiting) next = mk("Risk", "Reply: they wrote last", iso(tIn + SLO_MIN * MIN));
  else if (promiseOverdue) next = mk("Risk", step!.what, step!.due);
  else if (r.status === "booked") next = mk("Opportunity", "Prepare the booked call", step?.due ?? r.next?.due ?? null);
  else if ((r.deals?.length ?? 0) > 0 && type !== "Family") next = mk("Opportunity", `Move ${r.deals![0].title || "the open deal"} (${r.deals![0].stage})`, step?.due ?? r.next?.due ?? null);
  else if (step) next = mk("Objective", step.what, step.due);
  else if (type === "Prospect" && !Number.isNaN(tOut) && (Number.isNaN(tIn) || tOut > tIn) && now - tOut >= 3 * DAY && now - tOut <= 14 * DAY)
    next = mk("Lifecycle", "Follow-up: a smaller next step (kit cold-instantly-sequence-cadence)", iso(tOut + 3 * DAY));
  else if ((type === "Client" || type === "Partner") && (!tLast || now - tLast > 30 * DAY))
    next = mk("Lifecycle", "Monthly results note", iso((tLast || now) + 30 * DAY));
  const priority = priorityOf(value, type, health);
  return { id: r.id, twentyId: r.twentyId ?? null, name: r.name || r.company || r.id, company: r.company ?? null, type, tier, health, band: band(health), measures,
    valueUsd: value, valueSource, priority, lastIn, lastOut, lastTouch: newer(lastIn, lastOut), next };
}

/** Every account: priced accounts first by value x (100 - health), then unpriced ones by type (client > partner > prospect) and risk; ties by the oldest touch. */
export function portfolioFrom(rows: AccountRow[], now = Date.now()): { accounts: Account[]; summary: AccountSummary } {
  // Family is personal (LIFE domain), not an account: out of the book, the ranking and the digests (HubSpot's exclude-contacts pattern; the owner 12-11)
  const accounts = rows.filter(isAccount).filter(r => accountType(r) !== "Family" && !handsOff(r)).map(r => scoreAccount(r, now))
    .sort((a, b) => b.priority - a.priority || (ms(a.lastTouch) || 0) - (ms(b.lastTouch) || 0) || a.name.localeCompare(b.name));
  const n = accounts.length, count = (f: (a: Account) => boolean) => accounts.filter(f).length;
  const byType: Record<string, number> = {};
  for (const a of accounts) byType[a.type] = (byType[a.type] ?? 0) + 1;
  const red = count(a => a.band === "red");
  return { accounts, summary: { total: n, green: count(a => a.band === "green"), yellow: count(a => a.band === "yellow"), red,
    atRiskShare: n ? Math.round((red / n) * 100) / 100 : 0, dueToday: count(a => !!a.next?.dueToday), overdue: count(a => !!a.next?.overdue),
    avgHealth: n ? Math.round(accounts.reduce((s, a) => s + a.health, 0) / n) : 0, byType } };
}
