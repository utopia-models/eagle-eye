// the owner 12-18 brand tag (inbound/crm/brand_tag.py): the Accounts row carries the Twenty person's `brand` (owner | utopia | both), so the
// Eagle Eye Brand chips filter by it. Twenty is the one source (Architect 12-18): no Eagle Eye column. An unknown value is null, never guessed.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { accountCrm } from "../src/account_crm.ts";
import { brandOf, toAccountRow } from "../src/twenty_read.ts";

test("brandOf accepts owner, utopia and both in any case, and nothing else", () => {
  assert.equal(brandOf("OWNER"), "owner");
  assert.equal(brandOf("Utopia"), "utopia");
  assert.equal(brandOf("BOTH"), "both");
  assert.equal(brandOf("OWNER_YOUK"), null);
  assert.equal(brandOf(null), null);
});

test("accountCrm rows carry the brand from the Twenty person", async () => {
  const d = mkdtempSync(join(tmpdir(), "account-brand-"));
  const accounts = [["y", "UTOPIA"], ["t", "OWNER"], ["b", "BOTH"], ["n", null]].map(([id, brand]) => toAccountRow({ id, name: { firstName: id, lastName: "" }, lane: "ACCOUNT", brand }));
  const r = await accountCrm({ accounts, directoryFile: join(d, "none.json"), noLedger: true });
  assert.deepEqual(Object.fromEntries(r.rows.map(x => [x.contact, x.brand])), { y: "utopia", t: "owner", b: "both", n: null });
});
