// UTO-8109: WARM = 2 separate demo opens OR a reply. The Architect's tracker writes hunt_items.details.warm = {at, why, opens};
// the fixture holds that agreed shape. warmOf reads it (and a reply on record); the Warm view lists warm hunts newest first; every row carries it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { warmOf, byWarmAt, WARM_OPENS } from "../src/warm.ts";
import { withWarm } from "../src/v2.ts";

const FIX: { id: string; stored: any; reply: string | null }[] = JSON.parse(readFileSync(new URL("./fixtures/warm_hunts_8109.json", import.meta.url), "utf8"));
const lights = FIX.map(f => ({ id: f.id, warm: warmOf(f.stored, f.reply) }));

test("2 separate opens is warm; 1 open is not; a reply is warm with or without the tracker", () => {
  assert.equal(WARM_OPENS, 2);
  const w = Object.fromEntries(lights.map(l => [l.id, l.warm]));
  assert.deepEqual(w["h-opens"], { at: "2026-12-05T14:00:00Z", why: "opens", opens: 2 });
  assert.equal(w["h-one-open"], null);
  assert.deepEqual(w["h-reply"], { at: "2026-12-05T16:30:00Z", why: "reply", opens: 0 });
  assert.deepEqual(w["h-arch-reply"], { at: "2026-12-04T09:00:00Z", why: "reply", opens: 0 });
  assert.equal(w["h-cold"], null);
});

test("1 open and a reply: warm by the reply, the open count kept", () => {
  assert.deepEqual(warmOf({ at: "2026-12-05T15:00:00Z", why: "opens", opens: 1 }, "2026-12-05T17:00:00.123Z"), { at: "2026-12-05T17:00:00Z", why: "reply", opens: 1 });
});

test("garbage in the field is never warm", () => {
  for (const s of [null, "x", 3, {}, { opens: 5 }, { at: "not a date", opens: 5 }]) assert.equal(warmOf(s, null), null);
});

test("the Warm view lists only warm hunts, newest warm first", () => {
  const view = lights.filter(l => l.warm).sort(byWarmAt).map(l => l.id);
  assert.deepEqual(view, ["h-reply", "h-opens", "h-arch-reply"]);
});

test("every v2 row carries its warm flag (the chip on any view)", () => {
  const rows = withWarm(FIX.map(f => ({ id: f.id } as { id: string; warm?: unknown })), lights);
  assert.deepEqual(rows.map(r => !!r.warm), [true, false, true, true, false]);
  assert.equal(withWarm([{ id: "unknown" } as { id: string; warm?: unknown }], lights)[0].warm, null);
});
