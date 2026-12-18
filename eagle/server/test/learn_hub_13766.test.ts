// UTO-13766 (Learning Hub v1): a student's Copy click on learn.utopiamodels.ai is a hub event on their Eagle Eye account. The hub's
// Worker forwards it to POST /api/learn/e (no token, as the watch beacon); it lands once per (account, session, module, block), shows
// on GET /api/v2/accounts/:id/hub and as a line of the account timeline. An id that is no account of the owner is refused.
import { resetDb, pool, token, app, asOwner } from "./helpers.ts";
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { parseHubEvent, hubLine, withHub } from "../src/learn_hub.ts";

const STUDENT = "0d6f2c1e-1111-4a4a-9b9b-123456789abc";
const hub = (body: unknown) => app.request("/api/learn/e", { method: "POST", headers: { "content-type": "text/plain" }, body: JSON.stringify(body) });
const copy = { e: "copy", s: STUDENT, module: "credentials", block: 1, agent: "codex", sid: "sess1", path: "/modules/credentials" };
let tok: string;
before(async () => {
  await resetDb(); tok = await token();
  await asOwner(tx => tx.query(`insert into people (workspace_id, full_name, twenty_id) select id, 'Stephen Student', $1 from workspaces where slug = 'owner'`, [STUDENT]));
});
after(() => pool.end());

test("parseHubEvent keeps only what the hub sends and refuses the rest", () => {
  assert.deepEqual(parseHubEvent({ ...copy, s: STUDENT.toUpperCase(), agent: "notepad", sid: "a b<c>" }),
    { e: "copy", s: STUDENT, module: "credentials", block: "1", agent: null, sid: "abc", path: "/modules/credentials" });
  assert.throws(() => parseHubEvent({ ...copy, e: "view" }), /e must be copy/);
  assert.throws(() => parseHubEvent({ ...copy, s: "stephen" }), /account id/);
  assert.throws(() => parseHubEvent({ ...copy, module: "../etc" }), /module/);
  assert.equal(hubLine({ at: "2026-12-11T10:00:00Z", module: "credentials", block: "2", agent: "codex" }).what, "Copied from the Learning Hub: credentials step 2");
  assert.deepEqual(withHub([{ at: "2026-12-11T09:00:00Z", what: "Enrolled" }], { rows: [{ at: "2026-12-11T10:00:00Z", module: "course", block: "1-2", agent: null }] }).map(x => x.what),
    ["Enrolled", "Copied from the Learning Hub: course lesson 1-2"]);
});

test("a Copy click lands once on the student's account and lists on the account, newest first", async () => {
  const r = await hub(copy);
  assert.equal(r.status, 202, await r.clone().text());
  assert.equal((await r.json()).recorded, true);
  assert.equal((await (await hub(copy)).json()).recorded, false, "same session + block = once");
  assert.equal((await hub({ ...copy, module: "agents-24x7", block: 3, agent: "claude-code" })).status, 202);
  const got = await (await app.request(`/api/v2/accounts/${STUDENT}/hub`, { headers: { authorization: `Bearer ${tok}` } })).json();
  assert.equal(got.summary.copies, 2);
  assert.deepEqual(got.summary.modules.sort(), ["agents-24x7", "credentials"]);
  assert.equal(got.rows[0].module, "agents-24x7");
  assert.equal(got.rows[1].agent, "codex");
});

test("an id that is no account, or a malformed event, writes nothing", async () => {
  assert.equal((await hub({ ...copy, s: "0d6f2c1e-2222-4a4a-9b9b-123456789abc" })).status, 404);
  assert.equal((await hub({ ...copy, e: "delete" })).status, 400);
  assert.equal((await app.request("/api/learn/e", { method: "POST", body: "not json" })).status, 400);
  const n = (await asOwner(tx => tx.query("select count(*)::int as n from hub_events"))).rows[0].n;
  assert.equal(n, 2);
});
