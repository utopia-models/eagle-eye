import { resetDb, pool, asOwner } from "./helpers.ts";
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const MIGRATION = readFileSync(new URL("../migrations/0025_reply_roosts_warm_prospect.sql", import.meta.url), "utf8");

before(resetDb);
after(() => pool.end());

test("0025: a reply-only 'client' account becomes a prospect (0027 stores the old word as the new one); a paid client stays a client", async () => {
  const kinds = await asOwner(async tx => {
    const ws = (await tx.query("select id from workspaces where slug = 'owner'")).rows[0].id;
    // both rows carry a 'prospect:' stage, so the money on record is the only thing that tells them apart
    for (const [name, paid] of [["Reply Only", null], ["Paid Client", 10000]] as const) {
      const person = (await tx.query("insert into people (workspace_id, full_name) values ($1, $2) returning id", [ws, name])).rows[0].id;
      await tx.query("insert into accounts (workspace_id, person_id, kind, stage, paid_cents) values ($1, $2, 'client', 'prospect: replied on Upwork', $3)", [ws, person, paid]);
    }
    await tx.query(MIGRATION);
    return (await tx.query("select p.full_name, r.kind from accounts r join people p on p.id = r.person_id order by p.full_name")).rows;
  });
  assert.deepEqual(kinds, [{ full_name: "Paid Client", kind: "client" }, { full_name: "Reply Only", kind: "warm_prospect" }]);
});
