// ROOSTS CRM (the owner 12-03: "let me see more data like copilot vs autopilot along with any other CRM data so that I can actually
// understand the architecture of our roosts system"). One record per roost, keyed by its Twenty person id (the ONE roost id,
// ROOSTS One ID fleet#10690), read live from the roost system's own
// stores, never copied into Eagle's DB (doctrine: status is derived):
//   profile   /var/lib/fleet-contacts/profiles/<id>.yaml  label, mode, playbook, send line, cadence, auto classes, research doc
//   hold      /var/lib/fleet-contacts/hold-directory.json  hold_ids + each roost's names, phones and intake time (contact-agent hold-export)
//   ledger    fleet.roost_events on Ra (fleet.events with payload.contact read as the Twenty id, migration 0094): contact_enrolled,
//             contact_intake, contact_draft/decision, contact_sent, contact_fact
//             fleet.message for the last inbound and outbound message on the roost's own thread
// A store that cannot be read gives null fields and names itself in `sources` (never a guessed value).
// Terms are ADR 0042: Roost, Intake, Brief, Copilot, Autopilot, Hold, Reply card, Touch, Cadence, Channel, Roost review.
import { readFileSync, existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import pg from "pg";

export type RoostCrm = {
  contact: string; name: string | null; label: string | null; mode: "copilot" | "autopilot" | null;
  held: boolean; status: string | null; playbook: string | null;
  channel: string | null; line: string | null; cadence: string | null; maxPerDay: number | null; autoClasses: string[];
  intake: { at: string | null; by: string | null; note: string | null } | null;
  lastIn: string | null; lastOut: string | null; lastSaid: { dir: "in" | "out"; text: string; at: string } | null; cards: number; oldestCard: string | null; sent7d: number;
  next: string | null; goal: string | null; device: string | null; value: string | null;
  brief: string | null; research: string | null; profile: string | null;
};
export type RoostSystem = {
  roosts: number; copilot: number; autopilot: number; held: number; cards: number; in24h: number; sent24h: number; drafts24h: number;
  channels: Record<string, number>; sources: Record<string, "ok" | "missing">;
};

const REPO = "https://github.com/utopia-models/fleet/blob/main/";
const DOCS = "docs/features/roosts/";
const iso = (d: Date | string | null | undefined) => d ? new Date(d).toISOString().replace(/\.\d{3}Z$/, "Z") : null;
const pick = (...xs: (string | undefined)[]) => xs.find(x => x && existsSync(x));

/** The flat fields of a roost profile (the profiles are hand-written YAML with trailing # notes; only top-level scalars and
 *  `classes.auto` are read, so no YAML library is needed). */
export function parseProfile(t: string) {
  const field = (k: string) => (t.match(new RegExp(`^${k}:[ \\t]*["']?([^"'#\\n]*?)["']?[ \\t]*(?:#.*)?$`, "m"))?.[1] ?? "").trim() || null;
  const autoLine = t.match(/^classes:[^\n]*\n(?:[ \t]+[^\n]*\n)*?[ \t]+auto:[ \t]*\[([^\]]*)\]/m)?.[1];
  const autoBlock = !autoLine ? t.match(/^classes:[^\n]*\n(?:[ \t]+[^\n]*\n)*?[ \t]+auto:[ \t]*\n((?:[ \t]+-[^\n]*\n)+)/m)?.[1] : null;
  const auto = autoLine != null ? autoLine.split(",").map(s => s.trim().replace(/^["']|["']$/g, "")).filter(Boolean)
    : (autoBlock || "").split("\n").map(s => s.replace(/^\s*-\s*/, "").trim().replace(/^["']|["']$/g, "")).filter(Boolean);
  const intakeNote = t.match(/^intake:\s*\{[^}]*note:\s*"([^"]*)"/m)?.[1] ?? null;
  return { id: field("id"), name: field("name"), label: field("label"), playbook: field("playbook"), status: field("status"), mode: field("mode"),
    sendLine: field("send_line"), cadence: field("cadence"), maxPerDay: field("max_out_per_day"), research: field("research"), auto, intakeNote };
}

export function readProfiles(dir?: string) {
  const d = pick(dir, process.env.FLEET_CONTACTS_PROFILES, "/var/lib/fleet-contacts/profiles", "/srv/utopia-fleet/control/contacts/profiles");
  const out = new Map<string, ReturnType<typeof parseProfile>>();
  if (!d) return { dir: null, profiles: out };
  for (const f of readdirSync(d)) {
    if (!f.endsWith(".yaml") || f.startsWith("fixture-") || f.startsWith(".") || f.startsWith("test-")) continue;
    try { const p = parseProfile(readFileSync(join(d, f), "utf8")); out.set(p.id || f.replace(/\.yaml$/, ""), p); } catch { /* unreadable profile: skipped */ }
  }
  return { dir: d, profiles: out };
}

type Directory = { hold_ids: string[]; hold_mtime: number | null; contacts: Record<string, { names: string[]; phones: string[]; intake_at: number; emails: string[] }> };
export function readDirectory(file?: string): Directory | null {
  const f = pick(file, process.env.CONTACTS_HOLD_DIRECTORY, "/var/lib/fleet-contacts/hold-directory.json");
  if (!f) return null;
  try { const d = JSON.parse(readFileSync(f, "utf8")); return d && typeof d.contacts === "object"
    ? { hold_ids: d.hold_ids || [], hold_mtime: typeof d.hold_mtime === "number" ? d.hold_mtime : null, contacts: d.contacts } : null; } catch { return null; }
}

/** Held the way hold_gate.is_held reads it: the id is named, or `all` is named and no intake is newer than the hold.
 *  Both times are epoch seconds (the directory's contacts[id].intake_at and hold_mtime); an unknown hold start (null)
 *  lifts nothing, as in hold_gate (fleet#10615: the row used to pass intakeAt=0, so an intake after an `all` hold never showed). */
export const isHeld = (id: string, holdIds: string[], intakeAt: number | null | undefined, holdMtime: number | null | undefined) =>
  holdIds.includes(id) || (holdIds.includes("all") && !(holdMtime != null && Number(intakeAt || 0) > holdMtime));

let ledgerPool: pg.Pool | null = null;
const ledger = () => ledgerPool ??= new pg.Pool({ host: process.env.PGHOST || "/var/run/postgresql", database: process.env.FLEET_LEDGER_DB || "fleet",
  user: process.env.PG_USER || process.env.USER, ssl: false, max: 1, idleTimeoutMillis: 30_000, statement_timeout: 4000 } as pg.PoolConfig);

const FACT_KEYS = ["device", "goal", "next", "value_delivered", "value", "price", "relation"];
async function readLedger(ids: string[], phones: Record<string, string[]>) {
  const q = (sql: string, args: unknown[] = []) => ledger().query(sql, args).then(r => r.rows);
  const enrolled = await q(`select distinct on (payload->>'contact') payload->>'contact' as c, payload->>'channel' as channel, payload->>'line' as line, payload->>'wa' as wa
      from fleet.roost_events where kind = 'contact_enrolled' and payload->>'contact' = any($1) order by payload->>'contact', id desc`, [ids]);
  const intake = await q(`select distinct on (payload->>'contact') payload->>'contact' as c, at, payload->>'by' as by, payload->>'note' as note
      from fleet.roost_events where kind = 'contact_intake' and payload->>'contact' = any($1) order by payload->>'contact', id desc`, [ids]);
  // a reply card is a card-mode draft with no decision yet (contact_decision closes it: approved, edited, rejected, superseded...)
  const cards = await q(`select d.payload->>'contact' as c, count(*)::int as n, min(d.at) as oldest from fleet.roost_events d
      where d.kind = 'contact_draft' and d.payload->>'mode' = 'card' and d.payload->>'contact' = any($1)
        and not exists (select 1 from fleet.events x where x.kind = 'contact_decision' and x.payload->>'draft_id' = d.payload->>'draft_id')
      group by 1`, [ids]);
  const sent = await q(`select payload->>'contact' as c, max(at) as last, count(*) filter (where at > now() - interval '7 days')::int as n7
      from fleet.roost_events where kind = 'contact_sent' and coalesce(payload->>'status', 'sent') = 'sent' and payload->>'contact' = any($1) group by 1`, [ids]);
  const facts = await q(`select distinct on (payload->>'contact', payload->>'key') payload->>'contact' as c, payload->>'key' as k, payload->>'value' as v
      from fleet.roost_events where kind = 'contact_fact' and payload->>'key' = any($2) and payload->>'contact' = any($1) order by payload->>'contact', payload->>'key', id desc`, [ids, FACT_KEYS]);
  // WhatsApp LID threads carry no phone (wa:<line>:<lid>@lid): the fleet's own sends name the roost in the request id
  // ("wa-UTO-6249:youssef:msg3") and the LID in `to`, which links the thread to the roost
  // the send names the card it went out on; the card names the roost by its Twenty id (fleet.roost_events)
  const lids = await q(`select distinct c.payload->>'contact' as c, e.payload->>'to' as lid
      from fleet.events e join fleet.roost_events c on c.kind = 'card_resolved' and c.id::text = e.payload->>'approval'
      where e.kind = 'contact_outbound' and e.payload->>'to' like '%@lid' and c.payload->>'contact' = any($1)`, [ids]);
  for (const l of lids) (phones[l.c] ??= []).push(l.lid);
  // the roost's own thread: its phone (last 10 digits, so +20 WhatsApp and +1 SMS both match) or, for a number-less label
  // thread (sms:label:<name>), the thread's ledger person carrying the roost's Twenty id (fleet.person.twenty_id)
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
      (select count(*)::int from fleet.message where direction = 'in' and ts > now() - interval '24 hours' and thread_id in (select id from fleet.thread where owner = 'roosts')) as in24h,
      (select count(*)::int from fleet.roost_events where kind = 'contact_sent' and at > now() - interval '24 hours') as sent24h,
      (select count(*)::int from fleet.events where kind = 'contact_draft' and at > now() - interval '24 hours') as drafts24h`))[0];
  const by = <T extends { c: string }>(rows: T[]) => new Map(rows.map(r => [r.c, r]));
  const fact = new Map<string, Record<string, string>>();
  for (const f of facts) fact.set(f.c, { ...(fact.get(f.c) || {}), [f.k]: f.v });
  return { enrolled: by(enrolled), intake: by(intake), cards: by(cards), sent: by(sent), touch: by(touch), fact, system };
}

const docLink = (path: string | null | undefined, repoRoot?: string) => {
  if (!path) return null;
  const root = repoRoot ?? pick(process.env.FLEET_REPO, "/srv/utopia-fleet") ?? null;
  if (root && !existsSync(join(root, path))) return null;   // a profile naming a doc that is not in the repo links nowhere
  return REPO + path;
};

/** The roost thread's latest message with text (the one-line quote on the row): theirs when it is the newer, else ours. */
export const lastSaid = (t: { last_in?: Date | string | null; last_out?: Date | string | null; in_body?: string | null; out_body?: string | null } | undefined): RoostCrm["lastSaid"] => {
  if (!t) return null;
  const inn = t.last_in && t.in_body ? { dir: "in" as const, text: t.in_body, at: iso(t.last_in)! } : null;
  const out = t.last_out && t.out_body ? { dir: "out" as const, text: t.out_body, at: iso(t.last_out)! } : null;
  return inn && out ? (Date.parse(inn.at) >= Date.parse(out.at) ? inn : out) : inn ?? out;
};
const later = (a: string | null, b: string | null) => !a ? b : !b ? a : (Date.parse(a) > Date.parse(b) ? a : b);

/** Every roost (one per contact id with a profile), its CRM fields, and the counts for the system strip. */
export async function roostCrm(opts: { profilesDir?: string; directoryFile?: string; repoRoot?: string; noLedger?: boolean } = {}) {
  const { dir, profiles } = readProfiles(opts.profilesDir);
  const directory = readDirectory(opts.directoryFile);
  const ids = [...profiles.keys()];
  const phones = Object.fromEntries(ids.map(id => [id, directory?.contacts[id]?.phones ?? []]));
  let L: Awaited<ReturnType<typeof readLedger>> | null = null;
  if (!opts.noLedger) try { L = await readLedger(ids, phones); } catch (e) { console.error("roost_crm: ledger unreadable:", (e as Error).message); }
  for (const id of ids) { const wa = L?.enrolled.get(id)?.wa; if (wa) phones[id].push(wa); }
  const rows: RoostCrm[] = ids.map(id => {
    const p = profiles.get(id)!, en = L?.enrolled.get(id), it = L?.intake.get(id), f = L?.fact.get(id) || {}, t = L?.touch.get(id), s = L?.sent.get(id), cd = L?.cards.get(id);
    const intakeAt = it?.at ? iso(it.at) : directory?.contacts[id]?.intake_at ? iso(new Date(directory.contacts[id].intake_at * 1000)) : null;
    const channel = en?.channel || (p.sendLine ? p.sendLine.split(":")[0] : null);
    return {
      contact: id, name: p.name, label: p.label, mode: p.mode === "copilot" || p.mode === "autopilot" ? p.mode : null,
      held: directory ? isHeld(id, directory.hold_ids, directory.contacts[id]?.intake_at, directory.hold_mtime) : false, status: p.status, playbook: p.playbook && p.playbook !== "none" ? p.playbook : null,
      channel, line: p.sendLine?.split(":")[1] ?? en?.line ?? null, cadence: p.cadence, maxPerDay: p.maxPerDay == null ? null : Number(p.maxPerDay), autoClasses: p.auto,
      intake: intakeAt || it || p.intakeNote ? { at: intakeAt, by: it?.by ?? null, note: it?.note ?? p.intakeNote } : null,
      lastIn: iso(t?.last_in), lastOut: later(iso(t?.last_out), iso(s?.last)),
      lastSaid: lastSaid(t), cards: cd?.n ?? 0, oldestCard: iso(cd?.oldest), sent7d: s?.n7 ?? 0,
      next: f.next ?? null, goal: f.goal ?? null, device: f.device ?? null, value: f.value ?? f.price ?? f.value_delivered ?? null,
      // the brief sits beside the research doc under the same name (docs/features/roosts/{research,briefs}/<name>.md)
      brief: docLink(p.research ? `${DOCS}briefs/${p.research.split("/").pop()}` : null, opts.repoRoot), research: docLink(p.research, opts.repoRoot),
      profile: docLink(`control/contacts/profiles/${id}.yaml`, opts.repoRoot),
    };
  });
  const channels: Record<string, number> = {};
  for (const r of rows) if (r.channel) channels[r.channel] = (channels[r.channel] || 0) + 1;
  const system: RoostSystem = {
    roosts: rows.length, copilot: rows.filter(r => r.mode === "copilot").length, autopilot: rows.filter(r => r.mode === "autopilot").length,
    held: rows.filter(r => r.held).length, cards: rows.reduce((n, r) => n + r.cards, 0),
    in24h: L?.system.in24h ?? 0, sent24h: L?.system.sent24h ?? 0, drafts24h: L?.system.drafts24h ?? 0, channels,
    sources: { profiles: dir ? "ok" : "missing", hold: directory ? "ok" : "missing", ledger: L ? "ok" : "missing" },
  };
  return { rows, system, names: (id: string) => [profiles.get(id)?.name, ...(directory?.contacts[id]?.names ?? []), id].filter(Boolean) as string[] };
}
