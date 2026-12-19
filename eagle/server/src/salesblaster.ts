// 12-13 (the owner ~09:45 Cairo: "We should have salesblaster wired to eagle eye systems"): SalesBlaster on the lead page. Read only.
//  - a SalesBlaster campaign row (leads.details.source 'salesblaster', kind 'campaign', written by eagle/hunts/salesblaster/salesblaster_reader.py):
//    its status, contacts, senders, sequence and the figures SalesBlaster reports; a figure it does not attribute stays null with its reason.
//  - a company lead (company_campaign, oneshot/founder/job_leads.py): every email step each person got, with the mailbox domain it left from and
//    whether that domain is one of SalesBlaster's warmed tenants (the fleet's tenant_mail sends from them, cold-stack.json warmup_owner 'max'),
//    plus any SalesBlaster inbox reply whose subject names the company.
// Prior art: Instantly / Outreach account view, the campaign and each prospect's steps on the account (https://developer.instantly.ai/api/v2/analytics).
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { withWorkspace } from "./db.ts";
import { ccJoin } from "./cc_join.ts";

export type SbSend = { name: string; step: "email_1" | "email_2" | "email_3"; at: string | null; domain: string | null; salesblaster: boolean };
export type SbReply = { sender: string; subject: string; text: string; at: string | null };

const s = (v: unknown) => (v == null || v === "" ? null : String(v));
const iso = (d: unknown) => d && !Number.isNaN(new Date(d as string).getTime()) ? new Date(d as string).toISOString().replace(/\.\d{3}Z$/, "Z") : null;

/** The mailbox domain of a sent ref (a Graph Message-ID "<...@example.com>"), or null. */
export const domainOf = (ref: unknown): string | null => { const m = /@([a-z0-9.-]+\.[a-z]{2,})>?\s*$/i.exec(String(ref ?? "")); return m ? m[1].toLowerCase() : null; };

/** SalesBlaster's tenant domains the fleet sends from: cold-stack.json domains with warmup_owner 'max' (Max's SalesBlaster tenants). */
export function maxDomains(path = fileURLToPath(new URL("../../../lib/net/work/outbound/cold-stack.json", import.meta.url))): Set<string> {
  try { const d = JSON.parse(readFileSync(path, "utf8")).domains ?? {}; return new Set(Object.entries(d).filter(([, v]: any) => v?.warmup_owner === "max").map(([k]) => k.toLowerCase())); }
  catch { return new Set(); }
}

/** One company_campaign row -> every email step each person got, primary first (the primary's steps are the row's columns). */
export function sendsOf(k: any, sb: Set<string>): SbSend[] {
  const out: SbSend[] = [];
  const add = (name: string, step: SbSend["step"], at: unknown, ref: unknown) => { if (!ref) return; const d = domainOf(ref); out.push({ name, step, at: s(at), domain: d, salesblaster: !!d && sb.has(d) }); };
  const c = typeof k?.contact === "string" ? JSON.parse(k.contact) : (k?.contact ?? {});
  const team: any[] = Array.isArray(c.team) ? c.team : [];
  const prim = team.find(m => m.primary)?.name ?? c.person?.name ?? "";
  add(prim, "email_1", k.sent_at, k.sent_ref); add(prim, "email_2", k.e2_at, k.e2_ref); add(prim, "email_3", k.e3_at, k.e3_ref);
  for (const m of team) if (!m.primary) { add(String(m.name ?? ""), "email_1", m.e1_at, m.e1_ref); add(String(m.name ?? ""), "email_2", m.e2_at, m.e2_ref); add(String(m.name ?? ""), "email_3", m.e3_at, m.e3_ref); }
  return out;
}

/** The follow-up day of each email step (job_leads.py FOLLOW_DAYS: e1 d0, e2 d3, e3 d7). */
const STEP_DAY = { email_1: 0, email_2: 3, email_3: 7 } as const;
const STEPS = ["email_1", "email_2", "email_3"] as const;

/** HubSpot's contact-record sequence card (enrolled sequence, current step, next step date): the lead's sends -> `Campaign: Utopia email · step N of M · next <date>`; null when the lead has no send (not enrolled).
 *  fleet-y9ndz: company_campaign sends are the fleet's OWN sequencer (job_leads.py through tenant_mail), even when the mailbox is one of SalesBlaster's warmed tenants;
 *  a campaign that runs inside SalesBlaster is a `campaigns` row, never this line. */
export function enrollmentOf(sends: SbSend[]) {
  const first = sends[0]?.name;
  const mine = sends.filter(x => x.name === first);   // the primary's steps; sendsOf lists the primary first
  if (!mine.length) return null;
  const n = Math.max(...mine.map(x => STEPS.indexOf(x.step) + 1));
  const e1 = mine.find(x => x.step === "email_1")?.at;
  const t = e1 ? new Date(e1).getTime() : NaN;
  const next = n < STEPS.length && !Number.isNaN(t) ? new Date(t + STEP_DAY[STEPS[n]] * 864e5).toISOString().slice(0, 10) : null;
  const line = `Campaign: Utopia email · step ${n} of ${STEPS.length}${next ? " · next " + next : n >= STEPS.length ? " · sequence complete" : ""}`;
  return { campaign: "Utopia email", step: n, of: STEPS.length, next, line };
}

/** The folded SalesBlaster row (Eagle Eye keeps ONE cold_apps lead per target: the reader writes every campaign into details.campaignList). */
export function campaignsOf(d: any) {
  return Array.isArray(d?.campaignList) ? d.campaignList.map(campaignOf) : (d?.kind === "campaign" ? [campaignOf(d)] : []);
}

/** A SalesBlaster leads.details -> what the lead page shows for it. */
export function campaignOf(d: any) {
  return { kind: s(d?.kind) ?? (d?.bookingTitle ? "booking" : d?.replySender ? "reply" : "dashboard"), name: s(d?.campaignName), label: s(d?.campaignLabel), status: s(d?.campaignStatus),
    contacts: d?.contacts ?? null, senders: d?.senders ?? null, steps: d?.steps ?? null, platform: s(d?.platform), note: s(d?.sequenceNote),
    sent: d?.sent ?? null, sent_why: s(d?.sentWhy), replies: d?.replies ?? null, replies_why: s(d?.repliesWhy), opens: d?.opens ?? null, opens_why: s(d?.opensWhy),
    last_sent_at: s(d?.lastSentAt), limits: d?.limits ?? null, running: d?.running ?? null, last_send: s(d?.lastSend), as_of: s(d?.asOf) };
}

/** Every row of the page gets `salesblaster` ({campaign, sends, replies}) when it is a SalesBlaster row or a company lead with sends. A failed read leaves rows without it. */
export async function withSalesBlaster(ws: string, rows: any[]): Promise<void> {
  if (!rows.length) return;
  try {
    const ids = rows.map(r => r.id);
    const sb = maxDomains();
    const q = await withWorkspace(ws, async tx => {
      const own = (await tx.query(`select id, details from leads where id = any($1::uuid[]) and details->>'source' = 'salesblaster'`, [ids])).rows;
      const co = (await tx.query(`select l.id, k.company, k.contact, k.sent_at, k.sent_ref, k.e2_at, k.e2_ref, k.e3_at, k.e3_ref
          from leads l ${ccJoin()} where l.id = any($1::uuid[]) and k.company_id is not null`, [ids])).rows;
      const names = [...new Set(co.map((r: any) => String(r.company ?? "").toLowerCase()).filter(Boolean))];
      const dash = names.length || own.length ? (await tx.query(`select details from leads where external_id = 'salesblaster_dashboard' and deleted_at is null limit 1`)).rows[0]?.details ?? null : null;
      const rep = (Array.isArray(dash?.replyList) ? dash.replyList : []).filter((x: any) => names.includes(String(x?.company ?? "").toLowerCase()));
      return { own, co, rep, dash };
    });
    for (const d of q.dash?.limits?.domains ?? []) sb.add(String(d).toLowerCase());
    const own = new Map(q.own.map((r: any) => [r.id, r.details]));
    const co = new Map(q.co.map((r: any) => [r.id, r]));
    for (const r of rows) {
      const k = co.get(r.id), d = own.get(r.id) ?? null, campaigns = d ? campaignsOf(d) : [];
      const sends = k ? sendsOf(k, sb) : [];
      const replies: SbReply[] = k ? q.rep.filter((x: any) => String(x?.company ?? "").toLowerCase() === String(k.company ?? "").toLowerCase())
        .map((x: any) => ({ sender: String(x.sender ?? ""), subject: String(x.subject ?? ""), text: String(x.text ?? ""), at: iso(x.at) })) : [];
      if (d && !campaigns.length && !Array.isArray(d.replyList)) continue;
      if (d || sends.length || replies.length) r.salesblaster = { enrolled: d ? null : enrollmentOf(sends), campaigns, sends, replies: d ? (d.replyList ?? []).map((x: any) => ({ ...x, at: iso(x.at) })) : replies,
        bookings: d?.bookingList ?? [], limits: d?.limits ?? q.dash?.limits ?? null, running: d?.running ?? null, last_send: s(d?.lastSend), as_of: s(d?.asOf) };
    }
  } catch { /* no SalesBlaster read on this login: rows go without it */ }
}
