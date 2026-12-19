// ACCOUNTS CRM (the owner 12-03: "let me see more data like copilot vs autopilot along with any other CRM data so that I can actually
// understand the architecture of our accounts system"). One record per account, keyed by its Twenty person id (the ONE account id,
// ACCOUNTS One ID fleet#10690). Design 7.9 (plan Task 16, Part of #2486): the person is READ FROM TWENTY (twenty_read.ts): the roster, kind,
// stage, last touch, open asks, module URL, paid and the timeline. No profile YAML is read any more. What stays here is the account
// system's own operational stores, read live and never copied into Eagle's DB (doctrine: status is derived):
//   hold      /var/lib/fleet-contacts/hold-directory.json  hold_ids + each account's names, phones and intake time (contact-agent hold-export)
//   ledger    fleet.account_events on Ra (fleet.events with payload.contact read as the Twenty id, migration 0094): contact_enrolled,
//             contact_intake, contact_draft/decision, contact_sent, contact_fact. The page shows it as a separate "agent activity" section
//             (an operational log, not account state, spec 7.4); fleet.message for the last inbound and outbound message on the thread
// A store that cannot be read gives null fields and names itself in `sources` (never a guessed value).
// Terms are ADR 0042: Account, Intake, Brief, Copilot, Autopilot, Hold, Reply card, Touch, Cadence, Channel, Account review.
import { readFileSync, existsSync } from "node:fs";
import pg from "pg";
import { twentyRead, kindOf, type AccountRow as TwentyAccount, type EventRow } from "./twenty_read.ts";
import { channelHistory, type ChannelHistory } from "./channel_history.ts";

export type AccountCrm = {
  contact: string; name: string | null; label: string | null; mode: "copilot" | "autopilot" | null;
  /** from Twenty (twenty_read.ts): the kind (relationship, else accountType), stage, last touch, open asks, module URL, paid. null = not written there yet */
  kind: string | null; lane: string | null; accountType: string | null; lifecycleStage: string | null; stageSince: string | null;
  lastInteractionAt: string | null; lastInteractionChannel: string | null; openAsks: number | null; oldestUnansweredAt: string | null;
  /** UTO-16810: Twenty's last-touch author, next step + date, account group (read by portfolio.ts) */
  lastInteractionBy?: string | null; nextAt?: string | null; nextStep?: string | null; group?: string | null;
  /** the owner 12-18: the person's Twenty brand tag (owner | utopia | both), null = not classified */
  brand?: string | null;
  moduleUrl: string | null; paidCents: number; connectionStrength: string | null;
  held: boolean; status: string | null; playbook: string | null;
  channel: string | null; line: string | null; cadence: string | null; maxPerDay: number | null; autoClasses: string[];
  intake: { at: string | null; by: string | null; note: string | null } | null;
  lastIn: string | null; lastOut: string | null; lastSaid: { dir: "in" | "out"; text: string; at: string } | null; cards: number; oldestCard: string | null; sent7d: number;
  next: string | null; goal: string | null; device: string | null; value: string | null;
  /** The money ledger (contact-agent money: bank credits, Stripe and ERPNext invoices, cli adds), summed; null when no money event is recorded. */
  money: { paid: number; owed: number | null; events: number } | null;
  brief: string | null; research: string | null; profile: string | null;
};
export type Accountsystem = {
  accounts: number; copilot: number; autopilot: number; held: number; cards: number; in24h: number; sent24h: number; drafts24h: number;
  channels: Record<string, number>; sources: Record<string, "ok" | "missing">;
};

const iso = (d: Date | string | null | undefined) => d ? new Date(d).toISOString().replace(/\.\d{3}Z$/, "Z") : null;
const pick = (...xs: (string | undefined)[]) => xs.find(x => x && existsSync(x));

type Directory = { hold_ids: string[]; hold_mtime: number | null; contacts: Record<string, { names: string[]; phones: string[]; intake_at: number; emails: string[] }>;
  /** the people the doors treat as autopilot (the Twenty flag, or an account group that sends on its own) and Twenty id -> account group */
  autopilot: { id?: string }[]; groups: Record<string, string> };
export function readDirectory(file?: string): Directory | null {
  const f = pick(file ?? process.env.CONTACTS_HOLD_DIRECTORY ?? "/var/lib/fleet-contacts/hold-directory.json");   // the named file or none: a missing one never falls back to the host's live directory
  if (!f) return null;
  try { const d = JSON.parse(readFileSync(f, "utf8")); return d && typeof d.contacts === "object"
    ? { hold_ids: d.hold_ids || [], hold_mtime: typeof d.hold_mtime === "number" ? d.hold_mtime : null, contacts: d.contacts,
        autopilot: Array.isArray(d.autopilot) ? d.autopilot : [], groups: d.groups && typeof d.groups === "object" ? d.groups : {} } : null; } catch { return null; }
}

/** The mode the doors give this Twenty person (control/contacts/hold_gate.py display_mode): autopilot when the directory's autopilot list has the person
 *  (the flag, or a group that sends on its own: hunt_reply, client), never for a family or ignored group; copilot otherwise. */
export const displayMode = (d: Pick<Directory, "autopilot" | "groups">, id: string): "copilot" | "autopilot" =>
  d.autopilot.some(e => e?.id === id) && !["family", "ignored"].includes(String(d.groups[id] ?? "")) ? "autopilot" : "copilot";

/** Held the way hold_gate.is_held reads it: the id is named, or `all` is named and no intake is newer than the hold.
 *  Both times are epoch seconds (the directory's contacts[id].intake_at and hold_mtime); an unknown hold start (null)
 *  lifts nothing, as in hold_gate (fleet#10615: the row used to pass intakeAt=0, so an intake after an `all` hold never showed). */
export const isHeld = (id: string, holdIds: string[], intakeAt: number | null | undefined, holdMtime: number | null | undefined) =>
  holdIds.includes(id) || (holdIds.includes("all") && !(holdMtime != null && Number(intakeAt || 0) > holdMtime));

let ledgerPool: pg.Pool | null = null;
const ledger = () => ledgerPool ??= new pg.Pool({ host: process.env.PGHOST || "/var/run/postgresql", database: process.env.FLEET_LEDGER_DB || "fleet",
  user: process.env.PG_USER || process.env.USER, ssl: false, max: 1, idleTimeoutMillis: 30_000, statement_timeout: 4000 } as pg.PoolConfig);

/** control/contacts/money.py summarize(), in TS: `money.<date>.<ref>` facts, payments sum to paid; owed is the invoices' outstanding (or invoiced minus
 *  applied), none when nothing was invoiced, and a tip on or after the last invoice closes the balance. Never an invented amount. */
export function summarizeMoney(facts: { k: string; v: string }[]): AccountCrm["money"] {
  const ev: { kind: string; date: string; amount: number; outstanding: number | null; applied: number | null; tip: number }[] = [];
  for (const f of facts) {
    if (!f.k.startsWith("money.")) continue;
    let d: any; try { d = JSON.parse(f.v); } catch { continue; }
    if (!d || (d.kind !== "payment" && d.kind !== "invoice")) continue;
    ev.push({ kind: d.kind, date: f.k.slice(6).split(".")[0], amount: Number(d.amount) || 0, outstanding: d.outstanding == null ? null : Number(d.outstanding),
      applied: d.applied == null ? null : Number(d.applied), tip: Number(d.tip) || 0 });
  }
  const pays = ev.filter(e => e.kind === "payment"), invs = ev.filter(e => e.kind === "invoice");
  if (!pays.length && !invs.length) return null;
  const r2 = (n: number) => Math.round(n * 100) / 100;
  const paid = r2(pays.reduce((n, p) => n + p.amount, 0));
  const applied = pays.reduce((n, p) => n + (p.applied != null ? p.applied : p.amount - p.tip), 0);
  let owed: number | null = null;
  if (invs.length) {
    owed = invs.every(i => i.outstanding != null) ? r2(invs.reduce((n, i) => n + (i.outstanding as number), 0)) : r2(Math.max(0, invs.reduce((n, i) => n + i.amount, 0) - applied));
    const last = invs.map(i => i.date).sort().pop()!;
    if (pays.some(p => p.tip > 0 && p.date >= last)) owed = 0;
  }
  return { paid, owed, events: ev.length };
}

const FACT_KEYS = ["device", "goal", "next", "value_delivered", "value", "price", "relation"];
async function readLedger(ids: string[], phones: Record<string, string[]>) {
  const q = (sql: string, args: unknown[] = []) => ledger().query(sql, args).then(r => r.rows);
  const enrolled = await q(`select distinct on (payload->>'contact') payload->>'contact' as c, payload->>'channel' as channel, payload->>'line' as line, payload->>'wa' as wa
      from fleet.account_events where kind = 'contact_enrolled' and payload->>'contact' = any($1) order by payload->>'contact', id desc`, [ids]);
  const intake = await q(`select distinct on (payload->>'contact') payload->>'contact' as c, at, payload->>'by' as by, payload->>'note' as note
      from fleet.account_events where kind = 'contact_intake' and payload->>'contact' = any($1) order by payload->>'contact', id desc`, [ids]);
  // a reply card is a card-mode draft with no decision yet (contact_decision closes it: approved, edited, rejected, superseded...)
  const cards = await q(`select d.payload->>'contact' as c, count(*)::int as n, min(d.at) as oldest from fleet.account_events d
      where d.kind = 'contact_draft' and d.payload->>'mode' = 'card' and d.payload->>'contact' = any($1)
        and not exists (select 1 from fleet.events x where x.kind = 'contact_decision' and x.payload->>'draft_id' = d.payload->>'draft_id')
      group by 1`, [ids]);
  const sent = await q(`select payload->>'contact' as c, max(at) as last, count(*) filter (where at > now() - interval '7 days')::int as n7
      from fleet.account_events where kind = 'contact_sent' and coalesce(payload->>'status', 'sent') = 'sent' and payload->>'contact' = any($1) group by 1`, [ids]);
  const facts = await q(`select distinct on (payload->>'contact', payload->>'key') payload->>'contact' as c, payload->>'key' as k, payload->>'value' as v
      from fleet.account_events where kind = 'contact_fact' and payload->>'key' = any($2) and payload->>'contact' = any($1) order by payload->>'contact', payload->>'key', id desc`, [ids, FACT_KEYS]);
  const moneyFacts = await q(`select distinct on (payload->>'contact', payload->>'key') payload->>'contact' as c, payload->>'key' as k, payload->>'value' as v
      from fleet.account_events where kind = 'contact_fact' and payload->>'key' like 'money.%' and payload->>'contact' = any($1) order by payload->>'contact', payload->>'key', id desc`, [ids]);
  const money = new Map<string, { k: string; v: string }[]>();
  for (const m of moneyFacts) money.set(m.c, [...(money.get(m.c) || []), { k: m.k, v: m.v }]);
  // WhatsApp LID threads carry no phone (wa:<line>:<lid>@lid): the fleet's own sends name the account in the request id
  // ("wa-UTO-6249:youssef:msg3") and the LID in `to`, which links the thread to the account
  // the send names the card it went out on; the card names the account by its Twenty id (fleet.account_events)
  const lids = await q(`select distinct c.payload->>'contact' as c, e.payload->>'to' as lid
      from fleet.events e join fleet.account_events c on c.kind = 'card_resolved' and c.id::text = e.payload->>'approval'
      where e.kind = 'contact_outbound' and e.payload->>'to' like '%@lid' and c.payload->>'contact' = any($1)`, [ids]);
  for (const l of lids) (phones[l.c] ??= []).push(l.lid);
  // the account's own thread: its phone (last 10 digits, so +20 WhatsApp and +1 SMS both match) or, for a number-less label
  // thread (sms:label:<name>), the thread's ledger person carrying the account's Twenty id (fleet.person.twenty_id)
  const keys: string[] = [], owner: string[] = [];
  for (const id of ids) for (const k of [...(phones[id] || []).map(p => p.replace(/\D/g, "").slice(-10)), "person:" + id]) { keys.push(k); owner.push(id); }
  const touch = await q(`with k as (select * from unnest($1::text[], $2::text[]) as k(key, c))
      select k.c, max(m.ts) filter (where m.direction = 'in') as last_in, max(m.ts) filter (where m.direction <> 'in') as last_out,
        (array_agg(m.body order by m.ts desc) filter (where m.direction = 'in' and coalesce(m.body, '') !~ '^\\[m\\.'))[1] as in_body,
        (array_agg(m.body order by m.ts desc) filter (where m.direction <> 'in' and coalesce(m.body, '') !~ '^\\[m\\.'))[1] as out_body
      from fleet.message m join fleet.thread t on t.id = m.thread_id left join fleet.person fp on fp.id = t.person_id
      join k on k.key = case when t.external_id like '%:label:%' then 'person:' || coalesce(fp.twenty_id, '') else right(regexp_replace(t.external_id, '\\D', '', 'g'), 10) end
      group by k.c`, [keys, owner]);
  const system = (await q(`select
      (select count(*)::int from fleet.message where direction = 'in' and ts > now() - interval '24 hours' and thread_id in (select id from fleet.thread where owner = 'accounts')) as in24h,
      (select count(*)::int from fleet.account_events where kind = 'contact_sent' and at > now() - interval '24 hours') as sent24h,
      (select count(*)::int from fleet.events where kind = 'contact_draft' and at > now() - interval '24 hours') as drafts24h`))[0];
  const by = <T extends { c: string }>(rows: T[]) => new Map(rows.map(r => [r.c, r]));
  const fact = new Map<string, Record<string, string>>();
  for (const f of facts) fact.set(f.c, { ...(fact.get(f.c) || {}), [f.k]: f.v });
  return { enrolled: by(enrolled), intake: by(intake), cards: by(cards), sent: by(sent), touch: by(touch), fact, money, system };
}

/** The account thread's latest message with text (the one-line quote on the row): theirs when it is the newer, else ours. */
export const lastSaid = (t: { last_in?: Date | string | null; last_out?: Date | string | null; in_body?: string | null; out_body?: string | null } | undefined): AccountCrm["lastSaid"] => {
  if (!t) return null;
  const inn = t.last_in && t.in_body ? { dir: "in" as const, text: t.in_body, at: iso(t.last_in)! } : null;
  const out = t.last_out && t.out_body ? { dir: "out" as const, text: t.out_body, at: iso(t.last_out)! } : null;
  return inn && out ? (Date.parse(inn.at) >= Date.parse(out.at) ? inn : out) : inn ?? out;
};
const later = (a: string | null, b: string | null) => !a ? b : !b ? a : (Date.parse(a) > Date.parse(b) ? a : b);

const cap = (s: string | null) => s ? s.charAt(0).toUpperCase() + s.slice(1).replace(/_/g, " ") : null;
const scopeClasses = (a: TwentyAccount): string[] => Array.isArray(a.autopilotScope?.classes) ? a.autopilotScope.classes.map(String) : [];

/** Every account (one per Twenty person with lane ACCOUNT), its CRM fields, and the counts for the system strip. `opts.accounts` stands in for the Twenty read (tests). */
export async function accountCrm(opts: { accounts?: TwentyAccount[]; directoryFile?: string; noLedger?: boolean } = {}) {
  let roster: TwentyAccount[] = opts.accounts ?? [], twentyOk = !!opts.accounts;
  if (!opts.accounts) try { roster = await twentyRead.accounts(); twentyOk = true; } catch (e) { console.error("account_crm: Twenty unreadable:", (e as Error).message); }
  const directory = readDirectory(opts.directoryFile);
  const byId = new Map(roster.map(a => [a.personId, a]));
  const ids = [...byId.keys()];
  const phones = Object.fromEntries(roster.map(a => [a.personId, [...(directory?.contacts[a.personId]?.phones ?? []), ...a.phones]]));
  let L: Awaited<ReturnType<typeof readLedger>> | null = null;
  if (!opts.noLedger) try { L = await readLedger(ids, phones); } catch (e) { console.error("account_crm: ledger unreadable:", (e as Error).message); }
  for (const id of ids) { const wa = L?.enrolled.get(id)?.wa; if (wa) phones[id].push(wa); }
  const rows: AccountCrm[] = roster.map(a => {
    const id = a.personId, en = L?.enrolled.get(id), it = L?.intake.get(id), f = L?.fact.get(id) || {}, t = L?.touch.get(id), s = L?.sent.get(id), cd = L?.cards.get(id);
    const intakeAt = it?.at ? iso(it.at) : directory?.contacts[id]?.intake_at ? iso(new Date(directory.contacts[id].intake_at * 1000)) : null;
    const ledgerMoney = summarizeMoney(L?.money.get(id) ?? []);
    return {
      contact: id, name: a.name, label: cap(a.accountType), mode: directory ? displayMode(directory, id) : a.autopilot ? "autopilot" : "copilot",   // the doors' own list; the flag alone when the directory is unreadable
      kind: kindOf(a), lane: a.lane, accountType: a.accountType, lifecycleStage: a.lifecycleStage, stageSince: a.stageSince,
      lastInteractionAt: a.lastInteractionAt, lastInteractionChannel: a.lastInteractionChannel, openAsks: a.openAsks, oldestUnansweredAt: a.oldestUnansweredAt,
      lastInteractionBy: a.lastInteractionBy ?? null, nextAt: a.nextInteractionAt ?? null, nextStep: a.nextStep ?? null, group: a.accountGroup ?? null, brand: a.brand ?? null,
      moduleUrl: a.moduleUrl, paidCents: a.paidCents, connectionStrength: a.connectionStrength,
      held: directory ? isHeld(id, directory.hold_ids, directory.contacts[id]?.intake_at, directory.hold_mtime) : false, status: a.lifecycleStage, playbook: a.playbook && a.playbook !== "none" ? a.playbook : null,
      channel: en?.channel || a.lastInteractionChannel, line: en?.line ?? null, cadence: null, maxPerDay: null, autoClasses: scopeClasses(a),
      intake: intakeAt || it ? { at: intakeAt, by: it?.by ?? null, note: it?.note ?? null } : null,
      lastIn: iso(t?.last_in), lastOut: later(iso(t?.last_out), iso(s?.last)),
      lastSaid: lastSaid(t), cards: cd?.n ?? 0, oldestCard: iso(cd?.oldest), sent7d: s?.n7 ?? 0,
      next: f.next ?? null, goal: f.goal ?? null, device: f.device ?? null, value: f.value ?? f.price ?? f.value_delivered ?? null,
      // paid is Twenty's (the earned `payment` Events); what is still owed is the ledger's invoices
      money: a.paidCents > 0 || ledgerMoney?.owed != null ? { paid: a.paidCents / 100, owed: ledgerMoney?.owed ?? null, events: ledgerMoney?.events ?? 0 } : null,
      // the research, brief and profile documents are not a source of account state any more (design 7.11): their facts live in Twenty
      brief: null, research: null, profile: null,
    };
  });
  const channels: Record<string, number> = {};
  for (const r of rows) if (r.channel) channels[r.channel] = (channels[r.channel] || 0) + 1;
  const system: Accountsystem = {
    accounts: rows.length, copilot: rows.filter(r => r.mode === "copilot").length, autopilot: rows.filter(r => r.mode === "autopilot").length,
    held: rows.filter(r => r.held).length, cards: rows.reduce((n, r) => n + r.cards, 0),
    in24h: L?.system.in24h ?? 0, sent24h: L?.system.sent24h ?? 0, drafts24h: L?.system.drafts24h ?? 0, channels,
    sources: { twenty: twentyOk ? "ok" : "missing", hold: directory ? "ok" : "missing", ledger: L ? "ok" : "missing" },
  };
  return { rows, system, names: (id: string) => [byId.get(id)?.name, ...(directory?.contacts[id]?.names ?? []), id].filter(Boolean) as string[] };
}

export type AccountEvent = { at: string; what: string; note?: string | null; bad?: boolean };
const RK: Record<string, string> = { contact_enrolled: "Enrolled", contact_intake: "Intake done", contact_draft: "Draft written", reply_card: "Reply card shown", contact_hold_release: "Hold released", contact_outbound: "Message out" };
/** One line of the account loop's own log (fleet.account_events) as an activity line (pure; the test reads it). Never carries a message body: only what happened, who, and when. */
export function accountEvent(r: { kind: string; at: Date | string; payload: any }): AccountEvent | null {
  const p = r.payload ?? {}, at = iso(r.at); if (!at) return null;
  const by = p.by ? String(p.by) : null;
  switch (r.kind) {
    case "contact_decision": case "reply_card_decision": return { at, what: "Decision" + (p.decision ? ": " + String(p.decision) : ""), note: by };
    case "contact_sent": return p.ok === false ? { at, what: "Send refused", note: "the line did not send it", bad: true } : { at, what: "Message sent", note: by };
    case "contact_mode": return { at, what: "Mode changed" + (p.was && p.mode ? ": " + p.was + " to " + p.mode : p.mode ? ": " + p.mode : ""), note: by };
    default: return RK[r.kind] ? { at, what: RK[r.kind], note: by } : null;
  }
}

/** One Twenty Event row as a line of the account timeline: what happened (by kind and direction), on which channel, and a short quote. */
export type TimelineRow = { id: string; at: string; what: string; kind: string; channel: string | null; direction: string | null; text: string | null; bad: boolean };
const KIND_LABEL: Record<string, string> = { call: "Call", meeting: "Meeting", booking: "Booking", send_error: "Send failed", bounce: "Bounced", module_send: "Module sent", video_send: "Video sent",
  module_view: "Module viewed", video_view: "Video viewed", hub_view: "Learning Hub viewed", hub_copy: "Learning Hub copy", offer: "Offer sent", payment: "Payment", referral: "Referral",
  thread_close: "Thread closed", stage_change: "Stage changed" };
export function timelineRow(e: EventRow): TimelineRow | null {
  if (!e.at) return null;
  const what = e.kind === "message" ? (e.direction === "in" ? "Message in" : e.direction === "out" ? "Message out" : "Message") : KIND_LABEL[e.kind] ?? e.kind;
  const text = e.text ? e.text.replace(/\s+/g, " ").trim().slice(0, 160) || null : null;
  return { id: e.id, at: e.at, what, kind: e.kind, channel: e.channel, direction: e.direction, text, bad: e.kind === "send_error" || e.kind === "bounce" };
}

/** fleet#10562, now Twenty (design 7.9): an account's timeline, the person's Event rows (chatMessage), oldest first, newest `limit` kept. A body is never copied (the mobile record). */
export async function accountTimeline(contact: string, opts: { limit?: number } = {}): Promise<AccountEvent[]> {
  const rows = (await twentyRead.timeline(contact, opts.limit ?? 20).catch(e => { console.error("account_crm: Twenty timeline unreadable:", (e as Error).message); return []; })).map(timelineRow).filter((x): x is TimelineRow => !!x);
  return rows.map(r => ({ at: r.at, what: r.what, note: r.channel, bad: r.bad })).reverse();
}

/** The account loop's own log for one person (fleet.account_events, a view over roost_events), newest first: shown as its own "agent activity" section, never inside the timeline. */
const ACTIVITY_KINDS = ["contact_enrolled", "contact_intake", "contact_draft", "reply_card", "contact_decision", "reply_card_decision", "contact_sent", "contact_outbound", "contact_hold_release", "contact_mode"];
export async function accountActivity(contact: string, q = (sql: string, args: unknown[]) => ledger().query(sql, args).then(r => r.rows), limit = 30): Promise<AccountEvent[]> {
  const rows = await q(`select at, kind, payload from fleet.account_events where payload->>'contact' = $1 and kind = any($2) order by at desc limit $3`, [contact, ACTIVITY_KINDS, limit]);
  return rows.map(accountEvent).filter((x): x is AccountEvent => !!x);
}

/** The account page payload (design 7.9): the Twenty timeline (newest first, duplicate legacy copies hidden and counted), the per-channel `history_from`, and the agent activity apart.
 *  A store that cannot be read says so (timelineError / activityError); it never reads as an empty history. The page polls every 10 s, so one answer is kept 15 s per person. */
const pageMemo = new Map<string, { at: number; v: Awaited<ReturnType<typeof buildPage>> }>();
async function buildPage(contact: string, deps: { q?: (sql: string, args: unknown[]) => Promise<any[]>; limit?: number; registry?: string }) {
  let timeline: TimelineRow[] = [], hidden = 0, more = 0, timelineError: string | null = null;
  const linked = !!contact;   // a person with no Twenty record has no timeline to read: said as "not linked", never an empty-looking history
  if (linked) try { const t = await twentyRead.timelineWithHidden(contact, deps.limit ?? 60); timeline = t.rows.map(timelineRow).filter((x): x is TimelineRow => !!x); hidden = t.hidden; more = t.more; }
  catch (e) { timelineError = String((e as Error).message ?? e).slice(0, 160); }
  let activity: AccountEvent[] = [], activityError: string | null = null;
  try { activity = await accountActivity(contact, deps.q); } catch (e) { activityError = String((e as Error).message ?? e).slice(0, 160); }
  const history: ChannelHistory[] = channelHistory(deps.registry);
  return { timeline, hidden, more, linked, history, activity, activityError, timelineError };
}
export async function accountPage(contact: string, deps: { q?: (sql: string, args: unknown[]) => Promise<any[]>; limit?: number; registry?: string } = {}) {
  if (deps.q || deps.limit || deps.registry) return buildPage(contact, deps);   // an injected store (tests) is never cached
  const hit = pageMemo.get(contact);
  if (hit && Date.now() - hit.at < 15_000) return hit.v;
  const v = await buildPage(contact, deps);
  if (!v.timelineError) pageMemo.set(contact, { at: Date.now(), v });
  return v;
}
