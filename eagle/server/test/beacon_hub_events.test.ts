// Accounts one-record Task 15 (Part of #2486; design 7.4 row 'Module and page views'): the module and learn-hub beacon.
//   POST /api/e {e: view|copy|click, s: <token>, module, block, path, sid[, h]}; s = <person id>.<16 hex HMAC-SHA256(key, id)>.
// A forged token is refused, a raw person id is stored meta.unsigned=true, a bot user agent or X-Fleet-Test: 1 writes nothing, and a
// view is only ever written by the beacon script's POST (a page fetch writes nothing).
import { resetDb, pool, app, asOwner } from "./helpers.ts";
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";

process.env.BEACON_HMAC_KEY = "test-key-" + "a".repeat(32);
const PERSON = "7a1c2d3e-1111-4a4a-9b9b-123456789abc";   // a random test id: no Eagle Eye account row (a signed token needs none)
const KNOWN = "0d6f2c1e-3333-4a4a-9b9b-123456789abc";     // an account of the owner's workspace (for the unsigned path)
const sign = (id: string, key = process.env.BEACON_HMAC_KEY!) => `${id}.${createHmac("sha256", key).update(id).digest("hex").slice(0, 16)}`;
const post = (body: unknown, headers: Record<string, string> = {}) =>
  app.request("/api/e", { method: "POST", headers: { "content-type": "text/plain", "user-agent": "Mozilla/5.0 (X11; Linux x86_64) Chrome/130.0 Safari/537.36", ...headers }, body: JSON.stringify(body) });
const view = { e: "view", s: sign(PERSON), module: "amr-sherif", block: "page", path: "/", sid: "sess0123456789", h: "amr-sherif.utopiamodels.ai" };
const count = async () => (await asOwner(tx => tx.query("select count(*)::int as n from hub_events"))).rows[0].n;

before(async () => {
  await resetDb();
  await asOwner(tx => tx.query(`insert into people (workspace_id, full_name, twenty_id) select id, 'Kay Known', $1 from workspaces where slug = 'owner'`, [KNOWN]));
});
after(() => pool.end());

test("test_beacon_ignores_bots_and_fleet", async () => {
  for (const ua of ["Slackbot-LinkExtractor 1.0", "facebookexternalhit/1.1", "WhatsApp/2.23", "Mozilla/5.0 (compatible; Googlebot/2.1)", "LinkedInBot/1.0", "Twitterbot/1.0", "curl/8.5.0", "python-requests/2.31", "Mozilla/5.0 (X11; Linux x86_64) HeadlessChrome/130.0.0.0 Safari/537.36",
    "", "Slack-ImgProxy", "Mozilla/5.0 (compatible; Google-InspectionTool/1.0)", "Google-Read-Aloud", "Googleother", "Mozilla/5.0 (compatible; Iframely/1.3.1; +https://iframely.com/docs/about)",
    "Google (+https://developers.google.com/+/web/snippet/)"]) {
    const r = await post(view, { "user-agent": ua });
    assert.equal(r.status, 202, ua);
    assert.equal((await r.json()).recorded, false, ua);
  }
  const t = await post(view, { "x-fleet-test": "1" });
  assert.equal(t.status, 202);
  assert.deepEqual(await t.json(), { recorded: false, reason: "test" });
  assert.equal(await count(), 0, "nothing stored for a bot or the fleet's own readback");
  assert.equal((await (await post(view)).json()).recorded, true, "an ordinary browser is counted");
  await asOwner(tx => tx.query("delete from hub_events"));
});

test("test_view_requires_executed_beacon", async () => {
  assert.equal((await app.request("/api/e?e=view&s=" + sign(PERSON) + "&module=amr-sherif&sid=sess0123456789")).status >= 400, true, "a GET (a page or pixel fetch) writes nothing");
  assert.equal((await post({ ...view, sid: undefined })).status, 400, "no browser-made session id = the script did not run");
  assert.equal((await post({ ...view, sid: "x" })).status, 400);
  assert.equal(await count(), 0);
  const r = await post(view);
  assert.equal(r.status, 202);
  const row = (await asOwner(tx => tx.query("select e, kind, account_ref, module, meta from hub_events"))).rows[0];
  assert.deepEqual([row.e, row.kind, row.account_ref, row.module], ["view", "module_view", PERSON, "amr-sherif"]);
  assert.equal(row.meta.unsigned, undefined);
  assert.equal((await (await post(view)).json()).recorded, false, "one view per session and module");
  await asOwner(tx => tx.query("delete from hub_events"));
});

test("test_forged_token_rejected", async () => {
  const good = sign(PERSON);
  for (const s of [PERSON + "." + "0".repeat(16), good.slice(0, -1) + (good.endsWith("0") ? "1" : "0"), sign(PERSON, "another-key-" + "b".repeat(32)), sign(KNOWN).replace(KNOWN, PERSON), PERSON + ".", PERSON + ".zz", "x." + good.split(".")[1]]) {
    const r = await post({ ...view, s });
    assert.ok([400, 403].includes(r.status), `${s} -> ${r.status}`);
  }
  assert.equal(await count(), 0);
  delete process.env.BEACON_HMAC_KEY;
  assert.equal((await post({ ...view, s: good })).status, 403, "with no key configured nothing signed verifies");
  process.env.BEACON_HMAC_KEY = "test-key-" + "a".repeat(32);
  assert.equal(await count(), 0);
});

test("test_unsigned_id_never_moves_stage", async () => {
  const hubView = { e: "view", s: KNOWN, module: "credentials", block: "page", path: "/modules/credentials", sid: "sess9876543210", h: "learn.utopiamodels.ai" };
  assert.equal((await post(hubView)).status, 202);
  assert.equal((await post({ ...hubView, e: "copy", block: "2" })).status, 202);
  assert.equal((await post({ ...hubView, s: "0d6f2c1e-9999-4a4a-9b9b-123456789abc" })).status, 404, "an unsigned id that is no account is refused");
  const rows = (await asOwner(tx => tx.query("select e, kind, meta from hub_events order by at, e"))).rows;
  assert.deepEqual(rows.map((r: any) => [r.e, r.kind]).sort(), [["copy", "hub_copy"], ["view", "hub_view"]]);
  assert.ok(rows.every((r: any) => r.meta.unsigned === true), "a raw id is stored meta.unsigned=true (the relay carries it to the Event; the stage job ignores it)");
  assert.equal((await post({ ...hubView, s: sign(KNOWN), sid: "sess1111111111" })).status, 202);
  const signed = (await asOwner(tx => tx.query("select meta from hub_events where sid = 'sess1111111111'"))).rows[0];
  assert.equal(signed.meta.unsigned, undefined);
});

test("the learn hub's old /api/learn/e copy still lands, as an unsigned hub_copy", async () => {
  const r = await app.request("/api/learn/e", { method: "POST", headers: { "content-type": "text/plain" }, body: JSON.stringify({ e: "copy", s: KNOWN, module: "agents-24x7", block: 3, sid: "oldsess12345" }) });
  assert.equal(r.status, 202);
  const row = (await asOwner(tx => tx.query("select kind, meta from hub_events where sid = 'oldsess12345'"))).rows[0];
  assert.equal(row.kind, "hub_copy");
  assert.equal(row.meta.unsigned, true);
});

test("test_beacon_cap_per_person_per_hour", async () => {
  await asOwner(tx => tx.query("delete from hub_events"));
  const CAP = 200, p = "5b2c9d4e-2222-4a4a-9b9b-123456789abc";
  await asOwner(tx => tx.query(`insert into hub_events (workspace_id, account_ref, e, kind, module, block, sid, path, meta)
    select w.id, $1, 'view', 'module_view', 'amr-sherif', 'page', 'seed' || g, '/', '{}' from workspaces w, generate_series(1, $2) g where w.slug = 'owner'`, [p, CAP]));
  const over = await post({ ...view, s: sign(p), sid: "sessover12345" });
  assert.equal(over.status, 202);
  assert.deepEqual(await over.json(), { recorded: false, reason: "cap" });
  assert.equal((await post({ ...view, s: sign(PERSON), sid: "sessother12345" }).then(r => r.json())).recorded, true, "the cap is per person");
  await asOwner(tx => tx.query("update hub_events set at = now() - interval '2 hours' where account_ref = $1", [p]));
  assert.equal((await post({ ...view, s: sign(p), sid: "sessagain12345" }).then(r => r.json())).recorded, true, "a rolling hour: old rows do not count");
  await asOwner(tx => tx.query("delete from hub_events"));
});
