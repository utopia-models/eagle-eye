// A roost builds systems (ask 5126) and its devices are registered from tailnet device events.
import { resetDb, pool, token, api } from "./helpers.ts";
import { test, before, after } from "node:test";
import assert from "node:assert/strict";

let tok: string;
before(async () => { await resetDb(); tok = await token(); });
after(() => pool.end());

test("roost -> system -> tailnet device, upserted by node id", async () => {
  const p = (await api(tok, "POST", "/rest/people", { fullName: "Mohamed" })).body.data.createPerson;
  const ro = (await api(tok, "POST", "/rest/roosts?upsert=true", { personId: p.id, kind: "client", stage: "contract" })).body.data.createRoost;
  const s = await api(tok, "POST", "/rest/roostSystems?upsert=true", { roostId: ro.id, key: "intake-bot", name: "Intake bot", status: "building" });
  assert.ok(s.status < 300, JSON.stringify(s.body));
  const sys = s.body.data.createRoostSystem;
  const dev = { roostId: ro.id, systemId: sys.id, tailnetNodeId: "nABC123", hostname: "mohamed-pi", tailnetIp: "192.0.2.7", status: "online" };
  const d1 = await api(tok, "POST", "/rest/roostDevices?upsert=true", dev);
  assert.ok(d1.status < 300, JSON.stringify(d1.body));
  const d2 = await api(tok, "POST", "/rest/roostDevices?upsert=true", { ...dev, status: "offline" });
  assert.ok(d2.status < 300, JSON.stringify(d2.body));
  const list = await api(tok, "GET", "/rest/roostDevices");
  assert.equal(list.body.data.roostDevices.length, 1);
  assert.equal(list.body.data.roostDevices[0].status, "offline");
  assert.equal(list.body.data.roostDevices[0].systemId, sys.id);
});
