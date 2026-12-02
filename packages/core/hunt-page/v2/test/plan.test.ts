import { resetDb, pool, token, api, asOwner } from "./helpers.ts";
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const { probe, loadConfig, buildPlan } = await import("../src/plan.ts");

before(async () => { await resetDb(); });
after(() => pool.end());

const fake = (status: number): typeof fetch => (async () => new Response("x", { status })) as any;

test("probe: 2xx/3xx is up, 5xx is down, a thrown fetch is down with the reason", async () => {
  assert.equal((await probe("https://a.test/", fake(200))).ok, true);
  const bad = await probe("https://a.test/", fake(503));
  assert.equal(bad.ok, false); assert.equal(bad.status, 503);
  const down = await probe("https://a.test/", (async () => { throw new Error("ECONNREFUSED"); }) as any);
  assert.equal(down.ok, false); assert.equal(down.status, null); assert.match(down.error!, /ECONNREFUSED/);
});

test("config: PLAN_CONFIG sets targets and pages; no file means the default page and no targets", () => {
  const f = join(mkdtempSync(join(tmpdir(), "plan-")), "c.json");
  writeFileSync(f, JSON.stringify({ targets: { touches_per_day: 30 }, pages: ["https://x.test/a", "https://x.test/b"] }));
  assert.deepEqual(loadConfig(f).pages, ["https://x.test/a", "https://x.test/b"]);
  assert.equal(loadConfig(f).targets.touches_per_day, 30);
  assert.deepEqual(loadConfig("/nonexistent/plan.json").targets, {});
  assert.equal(loadConfig("/nonexistent/plan.json").pages.length, 1);
});

test("/api/plan: empty store measures zeros (not invented rows); sends, cash, videos and people are counted from the ledgers", async () => {
  const cfg = { targets: { sends_per_day: 10 }, pages: ["https://x.test/"], tz: "UTC" };
  const empty = await buildPlan((await asOwner(tx => tx.query("select id from workspaces where slug = 'tyler'"))).rows[0].id, cfg, fake(200));
  assert.equal(empty.goals.sends.today, 0); assert.equal(empty.videos.planned, 0); assert.equal(empty.people.total, 0);
  assert.equal(empty.brand.ok, 1);

  const tok = await token();
  const a = (await api(tok, "POST", "/rest/huntItems?upsert=true", { huntType: "upwork", externalId: "~021plan1", target: "Plan co", signal: "s", signalAt: new Date().toISOString(), upwork: { title: "t", postedAt: new Date().toISOString() } })).body.data.createHuntItem;
  const t = await api(tok, "POST", "/rest/touches", { itemId: a.id, channel: "upwork", sentAt: new Date().toISOString(), providerId: "plan-t1" });
  assert.equal(t.status, 201, JSON.stringify(t.body));
  const r = await api(null, "GET", "/api/plan?workspace=tyler");
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.goals.sends.today, 1);
  assert.equal(r.body.goals.sends.by_channel[0].channel, "upwork");
  assert.equal(r.body.goals.touches.week, 1);
  assert.equal(r.body.brand.total, 1);
});
