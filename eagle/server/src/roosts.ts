// ROOSTS view (the owner card 11-21 ~8:50 PM): a row = someone who replied or booked. Each row leads with the next step + when,
// its owner (a job name, never a person) and the last thing they said, sorted by due soonest. Real rows only: hunt items with a
// reply/booking that are not roosted yet, plus every roost (clients like Mohamed). The next step is the earliest open
// next_steps row; without one it is derived from the touch log (their message is newer than ours -> Reply within 5 min;
// we answered -> Follow up 3 days later; booked -> Call).
import { readFileSync, existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { withWorkspace, type Tx } from "./db.ts";
import { roostCrm, type RoostCrm, type RoostSystem } from "./roost_crm.ts";
import { OWNER } from "./owner.ts";

// T-004186: the resource kit is code. map.yaml of utopia-models/resource-kit (gitops checkout /srv/resource-kit) `copy_kinds` names the copy entry each client message kind copies;
// every roost row cites the entry id of the next step's kind. A missing map gives null (never a silent fake id).
export function copyKinds(file?: string): Record<string, string> {
  const f = [file, process.env.FLEET_RESOURCE_KIT, "/srv/resource-kit/map.yaml"].find(x => x && existsSync(x));
  if (!f) { console.error("roosts: resource kit map.yaml not found ($FLEET_RESOURCE_KIT, /srv/resource-kit/map.yaml): roost rows carry no copy entry"); return {}; }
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

// ADR 0037 (UTO-5950): each roost profile carries `mode: copilot|autopilot` (control/contacts/profiles, live copies in the
// eagle-owned data dir on Ra). The row shows it: copilot = the owner sends every text from a card; autopilot = the fleet sends.
export type RoostMode = "copilot" | "autopilot";
export function profileModes(dir?: string): { byName: Map<string, RoostMode>; byId: Map<string, RoostMode>; byFirst: Map<string, RoostMode | null> } {
  const byName = new Map<string, RoostMode>(), byId = new Map<string, RoostMode>(), byFirst = new Map<string, RoostMode | null>();
  const d = [dir, process.env.FLEET_CONTACTS_PROFILES, "/var/lib/fleet-contacts/profiles", "/srv/utopia-fleet/control/contacts/profiles"].find(x => x && existsSync(x));
  if (!d) return { byName, byId, byFirst };
  for (const f of readdirSync(d)) {
    if (!f.endsWith(".yaml") || f.startsWith("fixture-") || f.startsWith(".")) continue;
    let t = "";
    try { t = readFileSync(join(d, f), "utf8"); } catch { continue; }
    const field = (k: string) => (t.match(new RegExp(`^${k}:[ \\t]*["']?([^"'#\\n]*?)["']?[ \\t]*(?:#.*)?$`, "m"))?.[1] ?? "").trim();
    const mode = field("mode"), id = field("id") || f.replace(/\.yaml$/, ""), name = field("name");
    if (mode !== "copilot" && mode !== "autopilot") continue;
    byId.set(id, mode);
    if (name) {
      byName.set(name.toLowerCase(), mode);
      const first = name.toLowerCase().split(/\s+/)[0];   // two profiles with one first name: ambiguous, never guessed
      byFirst.set(first, byFirst.has(first) ? null : mode);
    }
  }
  return { byName, byId, byFirst };
}
/** The row's mode: the profile whose id is the row's Twenty person id (the ONE roost id, ROOSTS One ID fleet#10690); a row with
 *  no Twenty id yet: its full name equals a profile's name, or a one-word row name ("Mirwais") is the first name of exactly one
 *  profile ("Mirwais Noory"). Else null (no profile). */
export function modeOf(name: string | null | undefined, modes = profileModes(), twentyId?: string | null): RoostMode | null {
  if (twentyId && modes.byId.has(twentyId)) return modes.byId.get(twentyId)!;
  if (!name) return null;
  const n = name.trim().toLowerCase();
  return modes.byName.get(n) ?? (/\s/.test(n) ? null : modes.byFirst.get(n) ?? null) ?? null;
}

const iso = (d: Date | string | null | undefined) => d ? new Date(d).toISOString().replace(/\.\d{3}Z$/, "Z") : null;
// Upwork notification mail carries no message text ("View your message and send a reply."): a time, never "what they said".
const NO_TEXT = /^\s*View your message and send a reply/i;
const STOP_OUTCOMES = ["negative", "unsubscribe", "bounce"];
// The Upwork reply chain is Travis's routine now (UTO-4076 "catch and classify"); the old Upwork agents are retired and own nothing.
export const REPLY_OWNER = "travis-reply";
export const ownerName = (o: string): string => /^\s*upwork(-send)?\s*$/i.test(o) ? REPLY_OWNER : o;
/** A person shows once: the same person id, else the same name. Roost rows beat hunt items; the survivor keeps the other's last-said and next step when it has none. */
export function dedupeRows(rows: RoostRow[], personOf: (r: RoostRow) => string | null): RoostRow[] {
  const byKey = new Map<string, RoostRow>(), out: RoostRow[] = [];
  for (const r of rows) {
    const pid = personOf(r), keys = [pid && "p:" + pid, r.name && "n:" + r.name.trim().toLowerCase()].filter(Boolean) as string[];
    const hit = keys.map(k => byKey.get(k)).find(Boolean);
    if (!hit) { for (const k of keys) byKey.set(k, r); out.push(r); continue; }
    const keep = hit.kind === "roost" || r.kind !== "roost" ? hit : r, drop = keep === hit ? r : hit;
    if (!keep.last?.said && drop.last?.said) keep.last = drop.last; else if (!keep.last && drop.last) keep.last = drop.last;
    if (!keep.next && drop.next) keep.next = drop.next;
    if (keep !== hit) out[out.indexOf(hit)] = keep;
    for (const k of keys) byKey.set(k, keep);
  }
  return out;
}

export type NextStep = { what: string; due: string | null; owner: string; derived: boolean };
export type RoostRow = {
  id: string; kind: "item" | "roost"; name: string; company: string | null; type: string; origin: string | null;
  status: string; next: NextStep | null; last: { said: string | null; at: string | null; channel: string | null } | null;
  itemId: string | null; roostId: string | null;
  twentyId?: string | null; // ROOSTS One ID (fleet#10690): the person's Twenty id, the ONE roost id every reader keys on
  mode?: RoostMode | null; // ADR 0037: copilot | autopilot from the roost's contacts profile; null = no profile
  copyEntry?: string | null; // T-004186: the resource-kit entry id the next step's message copies
  person?: { id: string; classification: string | null; closeFriend: boolean; likelyClose: boolean; title: string | null } | null;
  // CRM model (the owner 12-02): the person's relationship, the ONE view they show in, and their open deals
  // fleet#9128: the person's finished VSL, published to Eagle Eye (videos row whose usedIn names this roost): it plays on the row and its page
  video?: { key: string; title: string; status: string | null; url: string } | null;
  // the owner 12-03: the roost system's own record for this person (profile, hold, intake, ledger touches, reply cards); null = no roost profile
  crm?: RoostCrm | null;
  relationship: string; view: "roosts" | "hunts"; deals?: { pipeline: string; stage: string; title: string; amountCents: number | null }[];
  // the owner card 12-04 (HubSpot "Connected"): they replied or a call was held -> a Roost, whatever their relationship; their hunts closed as roosted
  connected?: { at: string | null; via: string | null } | null;
};

/** A person shows ONCE (the owner 12-02): Roosts if client, owner, close friend or friend (network/partner are the tenant workspaces' own labels), else Hunts.
 *  A warm prospect is a Roost once connected (viewOf's second argument, migration 0041). */
export const ROOST_RELATIONSHIPS = ["client", "owner", "close_friend", "friend", "network", "partner"];
/** the owner card 12-04, copied from HubSpot's lead status "Connected": first reply or a held call = roost (migration 0041 stamps roosts.connected_at). */
export const viewOf = (relationship: string, connected = false): "roosts" | "hunts" => connected || ROOST_RELATIONSHIPS.includes(relationship) ? "roosts" : "hunts";
/** A connected prospect's status reads "roosted" (its hunt closed); a client, owner or friend keeps its own status. */
export const roostStatus = (relationship: string, stageOrStatus: string, connected = false) =>
  connected && !ROOST_RELATIONSHIPS.includes(relationship) ? "roosted" : String(stageOrStatus).split(":")[0];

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

export function sortRows(rows: RoostRow[]) {
  // due soonest first; a step with no date after dated ones; no step last; ties: most recent message first
  const rank = (r: RoostRow) => r.next ? (r.next.due ? 0 : 1) : 2;
  const due = (r: RoostRow) => r.next?.due ? Date.parse(r.next.due) : 0;
  const at = (r: RoostRow) => r.last?.at ? Date.parse(r.last.at) : 0;
  return rows.sort((a, b) => rank(a) - rank(b) || due(a) - due(b) || at(b) - at(a));
}

export async function roostRows(tx: Tx): Promise<RoostRow[]> {
  const steps = (await tx.query(`select distinct on (coalesce(item_id, roost_id)) coalesce(item_id, roost_id) as k, what, due_at, owner
      from next_steps where done_at is null order by coalesce(item_id, roost_id), due_at asc nulls last, created_at`)).rows;
  const stepOf = new Map(steps.map(s => [s.k, { what: s.what, due: iso(s.due_at), owner: ownerName(s.owner), derived: false } as NextStep]));
  const lastSaid = async (col: "item_id" | "roost_id") => new Map((await tx.query(`select distinct on (${col}) ${col} as k, body, received_at, channel
      from replies where ${col} is not null and coalesce(outcome, '') <> 'bounce' and body !~* '^\\s*View your message and send a reply'
      order by ${col}, received_at desc`)).rows.map(r => [r.k, r]));
  const lastIn = async (col: "item_id" | "roost_id") => new Map((await tx.query(`select ${col} as k, max(received_at) as at, (array_agg(channel order by received_at desc))[1] as channel
      from replies where ${col} is not null and coalesce(outcome, '') <> 'bounce' group by ${col}`)).rows.map(r => [r.k, r]));
  const lastOut = async (col: "item_id" | "roost_id") => new Map((await tx.query(`select ${col} as k, max(sent_at) as at from touches
      where ${col} is not null and status = 'sent' group by ${col}`)).rows.map(r => [r.k, r.at as Date]));

  // a notice with no text still says something happened: "<channel> message" (Last said is never empty once they have written)
  const said = (s: any, inn: any) => s?.body ? short(s.body) : inn ? `${inn.channel || ""} message`.trim() : null;
  const out: RoostRow[] = [];
  const items = (await tx.query(`select i.id, i.target, i.hunt_type, i.reply_status, i.stage, i.backend_agent, i.person_id, p.full_name, p.twenty_id, c.name as company,
        (select outcome from replies r where r.item_id = i.id and r.outcome is not null order by received_at desc limit 1) as outcome
      from hunt_items i left join people p on p.id = i.person_id left join companies c on c.id = i.company_id
      where i.deleted_at is null and i.roost_id is null and i.reply_status in ('replied','booked','won')`)).rows
    .filter(i => !STOP_OUTCOMES.includes(i.outcome));
  const iSaid = await lastSaid("item_id"), iIn = await lastIn("item_id"), iOut = await lastOut("item_id");
  for (const i of items) {
    const sa = iSaid.get(i.id), inn = iIn.get(i.id);
    out.push({ id: i.id, kind: "item", name: i.full_name || i.target, company: i.company || (i.full_name ? i.target : null), type: i.hunt_type, origin: i.hunt_type,
      status: i.reply_status, itemId: i.id, roostId: null, twentyId: i.twenty_id ?? null, relationship: "prospect", view: "hunts",
      next: stepOf.get(i.id) ?? deriveNext({ replyStatus: i.reply_status, lastIn: inn?.at ?? null, lastOut: iOut.get(i.id) ?? null, owner: ownerName(i.backend_agent || "eagle") }),
      last: { said: said(sa, inn), at: iso(sa?.received_at ?? inn?.at), channel: sa?.channel ?? inn?.channel ?? null } });
    (out[out.length - 1] as any)._person = i.person_id;
  }
  const roosts = (await tx.query(`select r.id, r.kind, r.stage, r.origin, r.status, r.connected_at, r.connected_via, p.full_name, c.name as company, p.id as person_id, p.twenty_id, p.classification, p.close_friend, p.likely_close, p.title as person_title
      from roosts r left join people p on p.id = r.person_id left join companies c on c.id = r.company_id where r.deleted_at is null`)).rows;
  const rSaid = await lastSaid("roost_id"), rIn = await lastIn("roost_id"), rOut = await lastOut("roost_id");
  const vids = new Map<string, any>();
  for (const v of (await tx.query(`select v.key, v.title, v.status, v.published_url, u->>'roostId' as roost_id from videos v, jsonb_array_elements(coalesce(v.used_in, '[]'::jsonb)) u
      where u ? 'roostId' order by v.updated_at desc`)).rows) if (!vids.has(v.roost_id)) vids.set(v.roost_id, { key: v.key, title: v.title, status: v.status, url: v.published_url || "/api/vsl/file/" + v.key });
  for (const r of roosts) {
    const sa = rSaid.get(r.id), inn = rIn.get(r.id);
    // the owner is the JOB acting for the person (inbound/roosts/friends.json): Upwork clients -> upwork-send, anyone else -> comms
    const owner = r.origin === "upwork" ? REPLY_OWNER : "comms";
    out.push({ id: r.id, kind: "roost", name: r.full_name || r.company, company: r.full_name ? r.company : null, type: r.kind, origin: r.origin, relationship: r.kind, view: viewOf(r.kind, !!r.connected_at),
      status: roostStatus(r.kind, r.stage || r.status, !!r.connected_at), itemId: null, roostId: r.id, twentyId: r.twenty_id ?? null, video: vids.get(r.id) ?? null,
      connected: r.connected_at ? { at: iso(r.connected_at), via: r.connected_via } : null,
      person: r.classification ? { id: r.person_id, classification: r.classification, closeFriend: r.close_friend, likelyClose: r.likely_close, title: r.person_title } : null,
      next: stepOf.get(r.id) ?? deriveNext({ replyStatus: "replied", lastIn: inn?.at ?? null, lastOut: rOut.get(r.id) ?? null, owner }),
      last: sa || inn ? { said: said(sa, inn), at: iso(sa?.received_at ?? inn?.at), channel: sa?.channel ?? inn?.channel ?? null } : null });
    (out[out.length - 1] as any)._person = r.person_id;
  }
  // the CRM people (the LinkedIn export): everyone classified who has no roost row of their own; the close-friend flag stays false until the owner marks it
  const have = new Set(roosts.map((r: any) => r.person_id).filter(Boolean));
  const crm = (await tx.query(`select p.id, p.full_name, p.twenty_id, p.title, p.classification, p.close_friend, p.likely_close, p.last_message_at, c.name as company
      from people p left join companies c on c.id = p.company_id where p.deleted_at is null and p.classification is not null and p.close_friend
      order by p.close_friend desc, p.likely_close desc, (p.classification in ('recruiter','hiring_manager')) desc, p.last_message_at desc nulls last, p.full_name limit 1500`)).rows;
  for (const p of crm) if (!have.has(p.id)) out.push({ id: p.id, kind: "roost", name: p.full_name, company: p.company, type: "close_friend", relationship: "close_friend", view: "roosts", origin: "linkedin", status: p.classification,
    next: null, last: p.last_message_at ? { said: null, at: iso(p.last_message_at), channel: "linkedin" } : null, itemId: null, roostId: null, twentyId: p.twenty_id ?? null,
    person: { id: p.id, classification: p.classification, closeFriend: p.close_friend, likelyClose: p.likely_close, title: p.title }, _person: p.id } as RoostRow);
  // a person shows ONCE: Tom as a hunt item and a roost, or two hunt items -> one row (roost rows first so they win)
  const uniq = dedupeRows([...out.filter(r => r.kind === "roost"), ...out.filter(r => r.kind !== "roost")], r => (r as any)._person ?? null);
  out.length = 0; out.push(...uniq);
  for (const r of out) delete (r as any)._person;
  const kinds = copyKinds(), modes = profileModes();
  for (const r of out) { r.copyEntry = copyEntryFor(r.next?.what, kinds); r.mode = r.kind === "roost" ? modeOf(r.name, modes, r.twentyId) : null; }
  // open deals by person (stored deals only: the hunt rows are their own Hunts list)
  const deals = (await tx.query(`select d.person_id, d.pipeline, d.stage, d.title, d.amount_cents from deal_rows d where d.origin = 'deal' and d.open and d.person_id is not null order by d.opened_at`)).rows;
  for (const r of out) { const pid = r.person?.id ?? roosts.find((x: any) => x.id === r.roostId)?.person_id; r.deals = deals.filter((d: any) => d.person_id === pid).map((d: any) => ({ pipeline: d.pipeline, stage: d.stage, title: d.title, amountCents: d.amount_cents == null ? null : Number(d.amount_cents) })); }
  return sortRows(out);
}

/** The row's one-line quote (the owner 12-03): when Eagle has no text for the last message, the roost thread's own latest text stands in. */
const quote = (s: { dir: "in" | "out"; text: string }) => (s.dir === "out" ? "You: " : "") + short(s.text, 140);
function fillSaid(r: RoostRow) {
  const s = r.crm?.lastSaid;
  if (!s || r.last?.said) return;
  r.last = { said: quote(s), at: r.last?.at ?? s.at, channel: r.last?.channel ?? r.crm?.channel ?? null };
}

/** the owner 12-03: each Eagle row gets its roost record; a roost with a profile but no Eagle row (Youssef on WhatsApp) gets a row of its own. */
export function attachCrm(rows: RoostRow[], crm: { rows: RoostCrm[]; names: (id: string) => string[] }) {
  const key = (s: string) => s.trim().toLowerCase();
  const byName = new Map<string, RoostCrm | null>(), byFirst = new Map<string, RoostCrm | null>();
  for (const c of crm.rows) for (const n of crm.names(c.contact)) {
    const k = key(n), first = k.split(/\s+/)[0];
    byName.set(k, byName.has(k) && byName.get(k) !== c ? null : c);
    byFirst.set(first, byFirst.has(first) && byFirst.get(first) !== c ? null : c);   // two roosts with one first name: never guessed
  }
  const used = new Set<string>(), byId = new Map(crm.rows.map(c => [c.contact, c] as [string, RoostCrm]));
  for (const r of rows) {
    if (r.kind !== "roost" || !r.name) { r.crm = null; continue; }
    // the roost record whose id is the row's Twenty person id (ROOSTS One ID, fleet#10690); a row with no Twenty id: its name
    const k = key(r.name), c = r.twentyId ? byId.get(r.twentyId) ?? null : byName.get(k) ?? (/\s/.test(k) ? null : byFirst.get(k) ?? null) ?? null;
    r.crm = c && !used.has(c.contact) ? c : null;
    if (r.crm) { used.add(r.crm.contact); r.mode = r.crm.mode ?? r.mode ?? null; fillSaid(r); }
  }
  for (const c of crm.rows) if (!used.has(c.contact)) {
    // the profile label is written from Twenty's relationship (profile_store.py pull): a prospect is a hunt, never a close friend (UTO-6876)
    const rel = /client/i.test(c.label || "") ? "client" : /owner/i.test(c.label || "") ? "owner" : /prospect/i.test(c.label || "") ? "warm_prospect" : /^\s*friend\b/i.test(c.label || "") ? "friend" : "close_friend";
    rows.push({ id: "contact:" + c.contact, kind: "roost", name: c.name || c.contact, company: null, type: rel, origin: c.channel, status: c.status || "live", twentyId: c.contact,
      next: null, last: c.lastSaid ? { said: quote(c.lastSaid), at: c.lastSaid.at, channel: c.channel } : c.lastIn ? { said: null, at: c.lastIn, channel: c.channel } : null, itemId: null, roostId: null, mode: c.mode, crm: c,
      relationship: rel, view: viewOf(rel), deals: [] });
  }
  return sortRows(rows);
}

/** The pipelines with their open and total deals (stored deals plus the Upwork / job hunt rows they stand for). */
export async function pipelineCounts(tx: Tx) {
  return (await tx.query(`select p.key, p.label, count(d.id) filter (where d.open) as open, count(d.id) as total
      from pipelines p left join deal_rows d on d.pipeline = p.key group by p.key, p.label, p.position order by p.position`)).rows
    .map((r: any) => ({ key: r.key, label: r.label, open: Number(r.open), total: Number(r.total) }));
}
/** Writes the per-stage counts back to the stage_counts domain records (fleet#10557) and returns what was stored, read back from the table. */
export async function writeBackStageCounts(tx: Tx) {
  await tx.query(`insert into stage_counts (workspace_id, pipeline, stage, open_n, total_n, written_at)
      select nullif(current_setting('app.workspace_id', true), '')::uuid, s.pipeline, s.stage, count(d.id) filter (where d.open), count(d.id), now()
      from pipeline_stages s left join deal_rows d on d.pipeline = s.pipeline and d.stage = s.stage group by s.pipeline, s.stage
      on conflict (workspace_id, pipeline, stage) do update set open_n = excluded.open_n, total_n = excluded.total_n, written_at = excluded.written_at`);
  return readStageCounts(tx);
}
export async function readStageCounts(tx: Tx) {
  return (await tx.query(`select c.pipeline, c.stage, c.open_n, c.total_n, c.written_at from stage_counts c join pipeline_stages s using (pipeline, stage)
      join pipelines p on p.key = c.pipeline order by p.position, s.position`)).rows
    .map((r: any) => ({ pipeline: r.pipeline, stage: r.stage, open: r.open_n, total: r.total_n, writtenAt: iso(new Date(r.written_at)) }));
}
export async function buildRoosts(ws: string) {
  return withWorkspace(ws, async tx => {
    const self = (await tx.query("select slug from workspaces where id = $1", [ws])).rows[0]?.slug ?? null;
    const rows = await roostRows(tx), pipelines = await pipelineCounts(tx), stageCounts = await writeBackStageCounts(tx);
    // the roost system (profiles, hold, ledger) is the owner's own fleet on Ra: other tenants get their rows without it
    let system: RoostSystem | null = null;
    if (self === OWNER) { const crm = await roostCrm(); attachCrm(rows, crm); system = crm.system; }
    return { rows, pipelines, stageCounts, system, built: iso(new Date()), self };
  });
}
