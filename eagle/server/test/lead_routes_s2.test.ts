// Rename S2 regression guard (#14394 once overwrote app.ts and dropped the route; the Android app calls /api/v2/leads).
import { resetDb, pool, token, api, item } from "./helpers.ts";
import { test, before, after } from "node:test";
import assert from "node:assert/strict";

let tok: string;
before(async () => { await resetDb(); tok = await token(); await api(tok, "POST", "/rest/leads?upsert=true", item({ externalId: "~s2-1" })); });
after(() => pool.end());

test("/api/v2/leads serves the list; the old /api/v2/hunts serves the same body and is counted", async () => {
  const n = await api(tok, "GET", "/api/v2/leads?limit=5");
  assert.equal(n.status, 200, JSON.stringify(n.body));
  const hits0 = (await api(tok, "GET", "/api/v2/legacy-hits")).body.hunts;
  const o = await api(tok, "GET", "/api/v2/hunts?limit=5");
  assert.equal(o.status, 200);
  assert.deepEqual(Object.keys(o.body).sort(), Object.keys(n.body).sort());
  assert.equal((await api(tok, "GET", "/api/v2/legacy-hits")).body.hunts, hits0 + 1);
});

test("/api/lead-sources is the name; /api/hunt-types still answers", async () => {
  const a = await api(tok, "GET", "/api/lead-sources"), b = await api(tok, "GET", "/api/hunt-types");
  assert.equal(a.status, 200); assert.equal(b.status, 200);
  assert.deepEqual(a.body, b.body);
});
