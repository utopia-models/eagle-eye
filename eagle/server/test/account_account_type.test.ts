// Accounts domain (Travis 12-10): the Accounts row carries the Twenty `accountType`, so the Eagle Eye chips can filter by type.
// An unknown or missing type is null, never guessed. Plan Task 16: the type is read from the Twenty person, not from a directory file.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { accountCrm } from "../src/account_crm.ts";
import { accountTypeOf, toAccountRow } from "../src/twenty_read.ts";

test("accountTypeOf accepts the five types, any case, and nothing else", () => {
  for (const t of ["client", "partner", "prospect", "internal", "friend", "family"]) assert.equal(accountTypeOf(t.toUpperCase()), t);
  assert.equal(accountTypeOf("hunt_reply"), null);
  assert.equal(accountTypeOf(undefined), null);
});

test("accountCrm rows carry the type from the Twenty person", async () => {
  const d = mkdtempSync(join(tmpdir(), "account-type-"));
  const accounts = [["c", "CLIENT"], ["p", "PARTNER"], ["u", "bogus"]].map(([id, accountType]) => toAccountRow({ id, name: { firstName: id, lastName: "" }, lane: "ACCOUNT", accountType }));
  const r = await accountCrm({ accounts, directoryFile: join(d, "none.json"), noLedger: true });
  assert.deepEqual(Object.fromEntries(r.rows.map(x => [x.contact, x.accountType])), { c: "client", p: "partner", u: null });
});
