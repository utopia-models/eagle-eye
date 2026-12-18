// The ONE company resolver for server writers (company-first leads, migration 0056; Part of #11917).
// Domain first (explicit domain, else the own-domain host of the posting link), then the name key; job boards, ATS tenants and
// free-mail never become a company's domain. All of it is the SQL function resolve_company, so a poller, an API write and direct SQL
// land on the same row. Prior art: HubSpot company-domain dedupe + auto-association (knowledge.hubspot.com/records/deduplication-of-records).
import type { Tx } from "./db.ts";

export type CompanyRef = { name?: string | null; domain?: string | null; url?: string | null };

/** The company id for a target, or null when it is not a company (the anonymous Upwork client, a placeholder, no name and no own domain). */
export async function resolveCompanyId(tx: Tx, ws: string, c: CompanyRef, source = "writer"): Promise<string | null> {
  const name = (c.name ?? "").trim(), domain = (c.domain ?? "").trim(), url = (c.url ?? "").trim();
  if (!name && !domain && !url) return null;
  const r = await tx.query("select resolve_company($1::uuid, $2, $3, $4, $5) as id", [ws, name || null, domain || null, url || null, source]);
  return (r.rows[0]?.id as string | null) ?? null;
}

/** The domain of an email address when it can be a company's own (free-mail and boards excluded by the denylist); else null. */
export async function emailCompanyDomain(tx: Tx, email: string | null | undefined): Promise<string | null> {
  const at = (email ?? "").split("@")[1];
  if (!at) return null;
  const r = await tx.query("select case when host_is_denied(norm_domain($1)) then null else norm_domain($1) end as d", [at]);
  return (r.rows[0]?.d as string | null) ?? null;
}

/** True when the company row was created by this transaction (created_at = now()): the writer then emits company.created. */
export async function createdInThisTx(tx: Tx, id: string): Promise<boolean> {
  return !!(await tx.query("select 1 from companies where id = $1 and created_at = now()", [id])).rows[0];
}
