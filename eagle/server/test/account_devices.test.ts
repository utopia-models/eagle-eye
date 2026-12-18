// An account builds systems (ask 5126) and its devices are registered from tailnet device events.
import { resetDb, pool, token, api } from "./helpers.ts";
import { test, before, after } from "node:test";
import assert from "node:assert/strict";

let tok: string;
before(async () => { await resetDb(); tok = await token(); });
after(() => pool.end());

test("account -> system -> tailnet device, upserted by node id", async () => {
  const p = (await api(tok, "POST", "/rest/people", { fullName: "Mohamed" })).body.data.createPerson;
  const ro = (await api(tok, "POST", "/rest/accounts?upsert=true", { personId: p.id, kind: "client", stage: "contract" })).body.data.createAccount;
  const s = await api(tok, "POST", "/rest/accountSystems?upsert=true", { accountId: ro.id, key: "intake-bot", name: "Intake bot", status: "building" });
  assert.ok(s.status < 300, JSON.stringify(s.body));
  const sys = s.body.data.createAccountSystem;
  const dev = { accountId: ro.id, systemId: sys.id, tailnetNodeId: "nABC123", hostname: "mohamed-pi", tailnetIp: "192.0.2.7", status: "online" };
  const d1 = await api(tok, "POST", "/rest/accountDevices?upsert=true", dev);
  assert.ok(d1.status < 300, JSON.stringify(d1.body));
  const d2 = await api(tok, "POST", "/rest/accountDevices?upsert=true", { ...dev, status: "offline" });
  assert.ok(d2.status < 300, JSON.stringify(d2.body));
  const list = await api(tok, "GET", "/rest/accountDevices");
  assert.equal(list.body.data.accountDevices.length, 1);
  assert.equal(list.body.data.accountDevices[0].status, "offline");
  assert.equal(list.body.data.accountDevices[0].systemId, sys.id);
});
