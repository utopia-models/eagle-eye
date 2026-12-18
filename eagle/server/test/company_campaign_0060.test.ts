// Job-post leads (migration 0060): one campaign row per company = lead; the workspace follows the company; one row per lead.
import { resetDb, pool, asOwner } from "./helpers.ts";
import { test, before, after } from "node:test";
import assert from "node:assert/strict";

before(resetDb);
after(() => pool.end());

const q = (sql: string, args: unknown[] = []) => asOwner(async tx => (await tx.query(sql, args)).rows);

test("company_campaign: workspace comes from the company, one row per lead, status is closed set", async () => {
  const ws = (await q("select id from workspaces where slug = 'owner'"))[0].id as string;
  const cid = (await q("select resolve_company($1, 'Peers, Inc.', 'peers.com', null, 'writer') id", [ws]))[0].id as string;
  await q("insert into company_campaign (company_id, company, role) values ($1, 'Peers', 'Engineer')", [cid]);
  const row = (await q("select workspace_id, status, band from company_campaign where company_id = $1", [cid]))[0];
  assert.deepEqual(row, { workspace_id: ws, status: "new", band: null });
  const again = (await q("select resolve_company($1, 'peers', null, null, 'writer') id", [ws]))[0].id;
  assert.equal(again, cid);
  await assert.rejects(q("insert into company_campaign (company_id, company) values ($1, 'x')", [cid]));
  await assert.rejects(q("update company_campaign set status = 'bogus' where company_id = $1", [cid]));
});
