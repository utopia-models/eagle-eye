// The one join from a lead to its company campaign row (company_campaign, written by oneshot/founder/job_leads.py). Keyed by companies.id first; when the
// campaign row was made under another companies row of the same company (resolve_company matched a different record, 18 of 36 applied leads without a row
// on 12-19), the company NAME KEY joins it, the same key job_leads.key() writes into company_campaign.name_key (lowercase alphanumerics without the legal suffix).
// Readers: withCampaigns (campaign_data.ts), withPeople (company_people.ts), withSalesBlaster (salesblaster.ts). The SQL expects the lead aliased `l`.
// Prior art: HubSpot company dedupe by domain then name (https://knowledge.hubspot.com/records/deduplication-of-records) | copy

/** SQL: job_leads.key() of a text expression. */
export const nameKeySql = (expr: string) =>
  `regexp_replace(regexp_replace(lower(coalesce(${expr}, '')), '\\m(inc|llc|ltd|corp|corporation|co|gmbh|the|group|holdings|plc|sa|bv|ag)\\M\\.?', ' ', 'g'), '[^a-z0-9]', '', 'g')`;

/** JS twin of nameKeySql (tests and the network map reader). */
export const nameKey = (s: unknown) => String(s ?? "").toLowerCase().replace(/\b(inc|llc|ltd|corp|corporation|co|gmbh|the|group|holdings|plc|sa|bv|ag)\b\.?/g, " ").replace(/[^a-z0-9]/g, "");

/** `left join` of the lead `l` to ONE company_campaign row as `alias`: its own company id first, else the oldest row with the company's name key. */
export const ccJoin = (alias = "k") =>
  `left join companies ${alias}_co on ${alias}_co.id = l.company_id
   left join lateral (select ${nameKeySql(`${alias}_co.name`)} as nk) ${alias}_nk on true
   left join lateral (select u.* from (
       select k0.*, 0 as cc_o from company_campaign k0 where k0.company_id = l.company_id
       union all
       select k1.*, 1 as cc_o from company_campaign k1 where length(${alias}_nk.nk) >= 3 and k1.name_key = ${alias}_nk.nk
     ) u order by u.cc_o, u.created_at limit 1) ${alias} on true`;
