import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { E1_SQL, email1Counts } from "../src/email1.ts";

test("Email 1 predicate is the one lead_counts.py defines (company_campaign.sent_at)", () => {
  const py = readFileSync(new URL("../../leads/lead_counts.py", import.meta.url), "utf8");
  assert.ok(py.includes(`"e1": "sent_at"`));
  assert.equal(E1_SQL, "coalesce(sent_at,'') <> ''");
});

test("email1Counts: company-level from company_campaign, people from contact.team as a sub-count, windowed on send time", async () => {
  const qs: string[] = [];
  const tx = { query: async (q: string) => { qs.push(q); return { rows: [q.includes("lateral") ? { n: 9, n7: 4 } : { n: 6, n7: 3 }] }; } };
  const e = await email1Counts(tx, 7);
  assert.deepEqual([e.companies, e.companies_7d, e.people, e.people_7d, e.basis], [6, 3, 9, 4, "sent"]);
  assert.match(qs[0], /company_campaign/); assert.doesNotMatch(qs[0], /touches|first_seen/);
  assert.match(qs[0], /nullif\(sent_at,''\)::timestamptz >= now\(\) - interval '7 days'/);
  assert.match(qs[1], /e1_at/);
  assert.match(e.label, /by send time/);
});
