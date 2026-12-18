// UTO-12811 (migration 0063): the lead campaign records Email 2 / 3 and the LinkedIn receipt, and company_coverage counts leads per hour and the sequence touches.
import { resetDb, pool, asOwner } from "./helpers.ts";
import { test, before, after } from "node:test";
import assert from "node:assert/strict";

before(resetDb);
after(() => pool.end());

const q = (sql: string, args: unknown[] = []) => asOwner(async tx => (await tx.query(sql, args)).rows);

test("company_coverage: leads made in the last hour and the sequence touches", async () => {
  const ws = (await q("select id from workspaces where slug = 'owner'"))[0].id as string;
  const a = (await q("select resolve_company($1, 'Peers', 'peers.com', null, 'writer') id", [ws]))[0].id as string;
  const b = (await q("select resolve_company($1, 'Tallyhq', 'tallyhq.com', null, 'writer') id", [ws]))[0].id as string;
  const now = new Date().toISOString().replace(/\.\d+Z$/, "Z");
  const old = new Date(Date.now() - 3 * 3600e3).toISOString().replace(/\.\d+Z$/, "Z");
  await q(`insert into company_campaign (company_id, company, role, status, created_at, sent_ref, e2_ref, e2_at, li_state, li_order, demo_url)
           values ($1, 'Peers', 'Engineer', 'sent', $2, '<m1>', '<m2>', $2, 'done', 'lead-peers-li1.json', 'https://example.com/for/peers/')`, [a, now]);
  await q("insert into company_campaign (company_id, company, role, source, created_at) values ($1, 'Tallyhq', 'Dev', 'upwork', $2)", [b, old]);
  const r = (await q(`select leads, leads_last_hour, leads_24h, leads_per_hour_24h::float8 as per_hour, leads_upwork, leads_e1_sent, leads_e2_sent, leads_e3_sent, leads_li_done
                      from company_coverage where slug = 'owner'`))[0];
  assert.deepEqual({ ...r }, { leads: "2", leads_last_hour: "1", leads_24h: "2", per_hour: 0.1, leads_upwork: "1", leads_e1_sent: "1", leads_e2_sent: "1", leads_e3_sent: "0", leads_li_done: "1" });
});
