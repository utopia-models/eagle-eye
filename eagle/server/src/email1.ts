// Email 1 for the Eagle Eye strip + campaigns overview (UTO-23458). Prior art: HubSpot single object model | https://knowledge.hubspot.com/records/understand-objects | copy
/** UTO-23458: Email 1 as eagle/leads/lead_counts.py defines it: company-level = company_campaign.sent_at non-empty (one per company), windowed on SEND time;
 *  people = team members (contact.team) with e1_at, a labeled sub-count of the same rows, never a second Email 1. */
export type Email1 = { companies: number; companies_7d: number; people: number; people_7d: number; basis: "sent"; label: string };
export const E1_SQL = "coalesce(sent_at,'') <> ''";   // = lead_counts.done("e1"); eagle/leads/test_lead_counts.py pins both strings
export const E1_LABEL = "Email 1 sent, one per company (people = team members emailed)";
export async function email1Counts(tx: { query: (q: string, a?: any[]) => Promise<{ rows: any[] }> }, days = 7): Promise<Email1> {
  const d = Math.max(1, Math.floor(Number(days) || 7));
  const win = `nullif(sent_at,'')::timestamptz >= now() - interval '${d} days'`;
  const c = (await tx.query(`select count(*) filter (where ${E1_SQL})::int as n, count(*) filter (where ${E1_SQL} and ${win})::int as n7 from company_campaign`)).rows[0];
  const m = `jsonb_array_elements(case when jsonb_typeof(contact->'team') = 'array' then contact->'team' else '[]'::jsonb end) t`;
  const p = (await tx.query(`select count(*) filter (where coalesce(t->>'e1_at','') <> '')::int as n, count(*) filter (where coalesce(t->>'e1_at','') <> '' and ${win})::int as n7 from company_campaign cross join lateral ${m}`)).rows[0];
  return { companies: c.n, companies_7d: c.n7, people: p.n, people_7d: p.n7, basis: "sent", label: `${E1_LABEL}, last ${d} days by send time` };
}
