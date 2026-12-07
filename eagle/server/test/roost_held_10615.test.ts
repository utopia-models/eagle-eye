// fleet#10615: the Roosts "Held" flag reads an `all` hold the way hold_gate.is_held does: a roost with an intake newer than
// the hold (hold-directory hold_mtime) is not held; one with no intake, or an intake older than the hold, is.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { isHeld, roostCrm } from "../src/roost_crm.ts";

test("isHeld matches hold_gate.is_held", () => {
  assert.equal(isHeld("a", ["a"], 9e9, 1), true);                 // named: held whatever the intake
  assert.equal(isHeld("a", ["all"], 200, 100), false);            // intake after the `all` hold lifts it
  assert.equal(isHeld("a", ["all"], 50, 100), true);              // intake before the hold does not
  assert.equal(isHeld("a", ["all"], 0, 100), true);               // no intake
  assert.equal(isHeld("a", ["all"], 200, null), true);            // hold start unknown: nothing is lifted
  assert.equal(isHeld("a", [], 0, null), false);
});

test("roostCrm row: intake after an `all` hold shows not held", async () => {
  const d = mkdtempSync(join(tmpdir(), "roost-held-"));
  const profiles = join(d, "profiles"); mkdirSync(profiles);
  for (const id of ["fresh", "stale", "none"]) writeFileSync(join(profiles, `${id}.yaml`), `id: ${id}\nname: ${id}\nmode: copilot\n`);
  const dir = join(d, "hold-directory.json");
  writeFileSync(dir, JSON.stringify({ host: "ra", hold_ids: ["all"], hold_mtime: 1000, contacts: {
    fresh: { names: ["fresh"], phones: [], emails: [], intake_at: 2000 },
    stale: { names: ["stale"], phones: [], emails: [], intake_at: 500 },
    none: { names: ["none"], phones: [], emails: [], intake_at: 0 },
  } }));
  const r = await roostCrm({ profilesDir: profiles, directoryFile: dir, repoRoot: d, noLedger: true });
  const held = Object.fromEntries(r.rows.map(x => [x.contact, x.held]));
  assert.deepEqual(held, { fresh: false, stale: true, none: true });
});
