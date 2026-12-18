// Eagle products step 5(f): api_keys held one row per ingest run (15,937 rows). An identity now keeps one key per process; old rows keep working.
import "./helpers.ts";
import { test, before } from "node:test";
import assert from "node:assert/strict";
import { resetDb } from "./helpers.ts";
import { asOwner } from "../src/db.ts";
import { identityKey, mintKey, resolveKey } from "../src/keys.ts";

before(resetDb);
const count = (name: string) => asOwner(async tx => Number((await tx.query("select count(*) from api_keys where name = $1", [name])).rows[0].count));

test("an identity key is minted once and reused on every later call", async () => {
  const o = { workspace: "owner", name: "ingest-live@test", scopes: ["leads:write"] };
  const a = await identityKey(o), b = await identityKey(o), c = await identityKey({ ...o, scopes: [...o.scopes] });
  assert.equal(a.token, b.token); assert.equal(a.token, c.token);
  assert.equal(await count(o.name), 1);
  assert.ok(await resolveKey(a.token), "the held token authenticates");
});

test("a different identity (scopes or name) gets its own key", async () => {
  const a = await identityKey({ workspace: "owner", name: "k-a", scopes: ["people:read"] });
  const b = await identityKey({ workspace: "owner", name: "k-a", scopes: ["people:write"] });
  assert.notEqual(a.token, b.token);
  assert.equal(await count("k-a"), 2);
});

test("keys minted the old way (one row per mint) still resolve and are never deleted", async () => {
  const before = await count("legacy-agent");
  const old = await mintKey({ workspace: "owner", name: "legacy-agent", scopes: ["*"], ttlSeconds: 600 });
  assert.equal(await count("legacy-agent"), before + 1);
  assert.ok(await resolveKey(old.token));
  await identityKey({ workspace: "owner", name: "legacy-agent", scopes: ["*"] });
  assert.equal(await count("legacy-agent"), before + 2, "reusing an identity key adds one row, removes none");
});
