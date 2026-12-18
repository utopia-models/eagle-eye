import "./helpers.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { edit, guard, storedOf, FACT_KEYS } from "../src/application_facts.ts";

const realGuard = guard.current;
const fake = (reject: Record<string, string> = {}) => { guard.current = async (k, v) => reject[k] ? { ok: false, reason: reject[k] } : { ok: true, value: typeof v === "string" ? v.trim() : v }; };

test("an edit is stored with its time, an empty store reads as no facts", async () => {
  fake(); assert.deepEqual(storedOf({}), { facts: {} });
  const n = await edit({ facts: {} }, "location", " Austin, TX ", new Date("2026-12-16T10:00:00Z"));
  assert.deepEqual(n.facts.location, { value: "Austin, TX", at: "2026-12-16T10:00:00.000Z" });
});
test("a value the guard refuses is a 422 with its reason and nothing is stored", async () => {
  fake({ salary_floor: "no answer may state under $150,000 a year" });
  await assert.rejects(() => edit({ facts: {} }, "salary_floor", 90000), (e: any) => e.status === 422 && /150,000/.test(e.message));
});
test("null goes back to the file value, other facts stay", async () => {
  fake(); const cur = await edit(await edit({ facts: {} }, "location", "Austin, TX"), "current_title", "Engineer");
  const n = await edit(cur, "location", null); assert.equal(n.facts.location, undefined); assert.equal(n.facts.current_title?.value, "Engineer");
});
test("an unknown key is a 400", async () => { fake(); await assert.rejects(() => edit({ facts: {} }, "bogus", "x"), (e: any) => e.status === 400); assert.equal(FACT_KEYS.length, 6); });
test("the real guard (python) refuses a salary under the floor and accepts one above", async () => {
  guard.current = realGuard;
  const bad = await realGuard("salary_text", "$100K base salary"); assert.equal(bad.ok, false);
  const ok = await realGuard("salary_text", "$180K+ base salary"); assert.equal(ok.ok, true);
  const ny = await realGuard("location", "I am looking for a role in New York"); assert.equal(ny.ok, false);
});
