// The Goals strip never turns an unreadable or odd status into green (fleet#6125). No database needed.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { goalsStrip, writeGoals } from "../src/goals.ts";
import { tenantConfig } from "../src/tenant.ts";

test("goals strip: statuses, unreadable file, hidden when missing", () => {
  const dir = mkdtempSync(join(tmpdir(), "goals-"));
  const f = join(dir, "goals-status.json");
  const guest = tenantConfig("guest"), owner = tenantConfig("owner");
  const saved = [guest.goalsStatus, owner.goalsStatus];
  try {
    guest.goalsStatus = f; owner.goalsStatus = join(dir, "none.json");
    assert.equal(goalsStrip("owner").available, false);                       // our own file missing: strip hidden
    const missing = goalsStrip("guest");                                      // the tenant's file missing: unknown, not hidden
    assert.deepEqual([missing.available, missing.unreadable], [true, true]);
    writeFileSync(f, "{not json");
    assert.equal(goalsStrip("guest").unreadable, true);
    writeFileSync(f, JSON.stringify({ tracks: ["jobs-now"], at: "2026-11-29T20:00:00Z", checks: {
      J01: { status: "red", summary: "12 of 40", value: 12, threshold: 40 }, J02: { status: "green", summary: "ok", value: 200, threshold: 300 },
      J03: { status: "unknown", why: "timeout" }, J04: { status: "pass" }, J05: {} } }));
    const g = goalsStrip("guest");
    assert.deepEqual(g.checks.map(c => c.status), ["red", "green", "unknown", "unknown", "unknown"]);
    assert.deepEqual(g.counts, { green: 1, red: 1, unknown: 3 });
    assert.deepEqual(g.tracks, ["jobs-now"]);
  } finally { [guest.goalsStatus, owner.goalsStatus] = saved; }
});

test("writeGoals: validates and writes the tenant's file, read back by the strip", () => {
  const dir = mkdtempSync(join(tmpdir(), "goals-w-")), guest = tenantConfig("guest"), saved = guest.goalsStatus;
  try {
    guest.goalsStatus = join(dir, "a", "goals-status.json");
    assert.throws(() => writeGoals("guest", { tracks: [] }), /checks/);
    writeGoals("guest", { at: "2026-11-29T21:00:00Z", tracks: ["t"], checks: { J01: { status: "green", summary: "ok", value: 1, threshold: 1 } } });
    assert.deepEqual(goalsStrip("guest").counts, { green: 1, red: 0, unknown: 0 });
  } finally { guest.goalsStatus = saved; }
});
