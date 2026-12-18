// fleet-cqu (the owner 12-14 card "50+ per company over the campaign"): the plan line in Eagle Eye's campaign component, from the snapshot job_leads writes.
import { test } from "node:test";
import assert from "node:assert/strict";
import { planOf } from "../src/campaign_data.ts";

test("the overview carries companies at the floor and touches today", () => {
  const t = { plan: { min: 50, companies_at_min: 7, companies_total: 31, touches_today: 42, company_daily_cap: { email: 3, linkedin: 3 }, as_of: "2026-12-14T15:00:00Z", companies: {} } };
  assert.deepEqual(planOf(t), { min: 50, companies_at_min: 7, companies_total: 31, touches_today: 42, company_daily_cap: { email: 3, linkedin: 3 }, as_of: "2026-12-14T15:00:00Z" });
});

test("no plan or an unreadable one is null, never zeros", () => {
  assert.equal(planOf(null), null);
  assert.equal(planOf({}), null);
  assert.equal(planOf({ plan: { error: "KeyError" } }), null);
});
