// UTO-19439 (fleet-8mr.5; the owner 12-14 via Travis: "Is an entire company in accounts?"): the account is the COMPANY (migration 0090). The account page
// reads the company's whole record in one call:
//   GET /api/v2/accounts/:id/company   :id = the Eagle account id, or any contact's person id / Twenty id (it resolves to the company's account)
//   -> { account, company, contacts[], builds[], forPages[], touches: { byChannel, rows[] }, replies[], timeline[], merged[] }
// contacts are account_contacts (every person the fleet reached at the company; primary = the first who replied); builds are the one-shot jobs of the
// account's leads; /for pages are the company campaign's page and each build's public demo page; touches and replies are the account's own plus
// every lead's; the timeline is the account's and its leads' events, newest first. Read only, one transaction.
// Prior art: HubSpot associated records (a company record with its contacts and their activity) | https://knowledge.hubspot.com/records/associate-records | copy
import type { Tx } from "./db.ts";
import { publicDemoUrl } from "./demo_url.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const iso = (d: Date | string | null | undefined) => d ? new Date(d).toISOString().replace(/\.\d{3}Z$/, "Z") : null;
const LIMIT = 200;

export type CompanyContact = { personId: string; name: string; email: string | null; title: string | null; twentyId: string | null; role: "primary" | "contact";
  source: string | null; firstTouchAt: string | null; repliedAt: string | null };
export type CompanyBuild = { slug: string; kind: string | null; leadId: string | null; lead: string | null; postedAt: string | null; readyAt: string | null; stoppedAt: string | null; url: string | null };
export type CompanyTouch = { id: string; channel: string; step: string | null; status: string | null; at: string | null; lead: string | null; contact: string | null };
export type CompanyReply = { id: string; channel: string; at: string | null; from: string | null; subject: string | null; outcome: string | null; body: string | null; lead: string | null };
export type CompanyEvent = { at: string | null; type: string; lead: string | null; data: Record<string, unknown> };
export type AccountCompany = {
  account: { id: string; kind: string; mode: string; stage: string | null; connectedAt: string | null; connectedVia: string | null; primary: string | null };
  company: { id: string; name: string; domain: string | null } | null;
  contacts: CompanyContact[]; builds: CompanyBuild[]; forPages: { url: string; source: string }[];
  touches: { byChannel: Record<string, number>; rows: CompanyTouch[] }; replies: CompanyReply[]; timeline: CompanyEvent[]; merged: string[];
};

/** The live account a ref names: an account id, or a person (Eagle id or Twenty id) who is a contact of one, else whose own account it is. */
export async function resolveAccount(tx: Tx, ref: string): Promise<string | null> {
  const r = String(ref || "").trim();
  if (!r) return null;
  const q = await tx.query(
    `select a.id from accounts a
      where a.deleted_at is null and (($2 and a.id = $1::uuid)
         or a.id in (select c.account_id from account_contacts c join people p on p.id = c.person_id
                      where ($2 and p.id = $1::uuid) or p.twenty_id = $3)
         or a.person_id in (select p.id from people p where p.twenty_id = $3))
      order by ($2 and a.id = $1::uuid) desc, a.created_at limit 1`,
    [UUID.test(r) ? r : "00000000-0000-0000-0000-000000000000", UUID.test(r), r]);
  return q.rows[0]?.id ?? null;
}

export async function accountCompany(tx: Tx, ref: string, demoUrl: (doc: any) => string | null = publicDemoUrl): Promise<AccountCompany | null> {
  const id = await resolveAccount(tx, ref);
  if (!id) return null;
  const a = (await tx.query(
    `select a.id, a.kind, a.mode, a.stage, a.connected_at, a.connected_via, a.company_id, p.full_name primary_name, co.name co_name, co.domain co_domain
       from accounts a left join people p on p.id = a.person_id left join companies co on co.id = a.company_id where a.id = $1`, [id])).rows[0];
  // the accounts merged into this one (0090): their events are append-only and stay on them, so the timeline reads them too
  const merged = (await tx.query(`with recursive m(id) as (select $1::uuid union select (e.data->>'from')::uuid from events e join m on e.account_id = m.id
                                    where e.type = 'account.merged' and e.data->>'from' is not null) select id from m`, [id])).rows.map((r: any) => r.id as string);
  // one pg client: the reads run one after another (a client runs one query at a time)
  const contacts = await tx.query(`select c.person_id, p.full_name, p.email, p.title, p.twenty_id, c.role, c.source, c.first_touch_at, c.replied_at
                from account_contacts c join people p on p.id = c.person_id
               where c.account_id = $1 order by (c.role = 'primary') desc, c.replied_at nulls last, c.first_touch_at nulls last, p.full_name`, [id]);
  const builds = await tx.query(`select o.slug, o.kind, o.lead_id, l.target, o.posted_at, o.ready_at, o.stopped_at, o.doc
                from oneshot_jobs o join leads l on l.id = o.lead_id where l.account_id = $1 and l.deleted_at is null
               order by coalesce(o.posted_at, o.created_at) desc limit ${LIMIT}`, [id]);
  const camp = a.company_id ? await tx.query(`select for_url, demo_url from company_campaign where company_id = $1`, [a.company_id]) : { rows: [] as any[] };
  const touches = await tx.query(`select t.id, t.channel, t.step, t.status, coalesce(t.sent_at, t.created_at) at, l.target, p.full_name
                from touches t left join leads l on l.id = t.item_id left join people p on p.id = l.person_id
               where t.account_id = $1 or t.item_id in (select id from leads where account_id = $1)
               order by coalesce(t.sent_at, t.created_at) desc limit ${LIMIT}`, [id]);
  const replies = await tx.query(`select r.id, r.channel, r.received_at, r.sender, r.subject, r.outcome, left(r.body, 600) body, l.target
                from replies r left join leads l on l.id = r.item_id
               where r.account_id = $1 or r.item_id in (select id from leads where account_id = $1)
               order by r.received_at desc limit ${LIMIT}`, [id]);
  const timeline = await tx.query(`select e.at, e.type, l.target, e.data from events e left join leads l on l.id = e.item_id
               where e.account_id = any($2::uuid[]) or e.item_id in (select id from leads where account_id = $1)
               order by e.at desc limit ${LIMIT}`, [id, merged]);
  const byChannel: Record<string, number> = {};
  for (const t of touches.rows) if ((t.status ?? "sent") === "sent") byChannel[t.channel] = (byChannel[t.channel] ?? 0) + 1;
  const builtRows: CompanyBuild[] = builds.rows.map((b: any) => ({ slug: b.slug, kind: b.kind ?? null, leadId: b.lead_id ?? null, lead: b.target ?? null,
    postedAt: iso(b.posted_at), readyAt: iso(b.ready_at), stoppedAt: iso(b.stopped_at), url: safeDemo(demoUrl, b.doc) }));
  const pages = new Map<string, string>();
  for (const c of camp.rows) { if (c.for_url) pages.set(c.for_url, "company_campaign"); if (c.demo_url && !pages.has(c.demo_url)) pages.set(c.demo_url, "company_campaign demo"); }
  for (const b of builtRows) if (b.url && !pages.has(b.url)) pages.set(b.url, `build ${b.slug}`);
  return {
    account: { id: a.id, kind: a.kind, mode: a.mode, stage: a.stage ?? null, connectedAt: iso(a.connected_at), connectedVia: a.connected_via ?? null, primary: a.primary_name ?? null },
    company: a.company_id ? { id: a.company_id, name: a.co_name, domain: a.co_domain ?? null } : null,
    contacts: contacts.rows.map((c: any) => ({ personId: c.person_id, name: c.full_name, email: c.email ?? null, title: c.title ?? null, twentyId: c.twenty_id ?? null,
      role: c.role, source: c.source ?? null, firstTouchAt: iso(c.first_touch_at), repliedAt: iso(c.replied_at) })),
    builds: builtRows,
    forPages: [...pages].map(([url, source]) => ({ url, source })),
    touches: { byChannel, rows: touches.rows.map((t: any) => ({ id: t.id, channel: t.channel, step: t.step ?? null, status: t.status ?? null, at: iso(t.at), lead: t.target ?? null, contact: t.full_name ?? null })) },
    replies: replies.rows.map((r: any) => ({ id: r.id, channel: r.channel, at: iso(r.received_at), from: r.sender ?? null, subject: r.subject ?? null, outcome: r.outcome ?? null,
      body: r.body ?? null, lead: r.target ?? null })),
    timeline: timeline.rows.map((e: any) => ({ at: iso(e.at), type: e.type, lead: e.target ?? null, data: e.data ?? {} })),
    merged: merged.filter(m => m !== id),
  };
}

function safeDemo(f: (doc: any) => string | null, doc: any): string | null {
  try { return f(doc); } catch { return null; }
}
