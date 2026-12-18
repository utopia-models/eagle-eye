// UTO-13617 (the owner 12-11, ask 9303: "And technically everything is active. As far as the state needs to reflect the new set of timelines.")
// A sent lead is still live: its state word is the timeline's furthest rung past the send (Replied, Interview, ...), not a flat "Sent". The key stays "sent".
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const STATE = mkdtempSync(join(tmpdir(), "uto13617-"));
process.env.FLEET_ONESHOT_STATE = STATE;
mkdirSync(join(STATE, "tenant_mail"), { recursive: true });
const ago = (h: number) => new Date(Date.now() - h * 3600e3).toISOString().replace(/\.\d{3}Z$/, "Z");
writeFileSync(join(STATE, "upwork-send.jsonl"), [
  JSON.stringify({ sent: true, slug: "up-replied-1", at: ago(20), arm: "text", proposal_id: "901" }),
  JSON.stringify({ sent: true, slug: "up-quiet-2", at: ago(20), arm: "text", proposal_id: "902" }),
].join("\n") + "\n");
writeFileSync(join(STATE, "tenant_mail", "sent.jsonl"), "");

const { withTimeline, PAST_SEND } = await import("../src/timeline_data.ts");

test("a sent lead that got a reply reads Replied (key stays sent); a quiet sent lead reads Sent; an unsent lead is untouched", async () => {
  const rows: any[] = [
    { id: "00000000-0000-0000-0000-000000013617", kind: "upwork", posted_at: ago(30), oneshot: { slug: "up-replied-1" }, outcome: { key: "replied", at: ago(2) },
      state: { key: "sent", label: "Sent", why: null, sent_at: ago(20) } },
    { id: "00000000-0000-0000-0000-000000013618", kind: "upwork", posted_at: ago(30), oneshot: { slug: "up-quiet-2" }, state: { key: "building", label: "Building", why: null, sent_at: null } },
    { id: "00000000-0000-0000-0000-000000013619", kind: "upwork", posted_at: ago(30), oneshot: { slug: "up-none-3" }, state: { key: "building", label: "Building", why: null, sent_at: null } },
  ];
  await withTimeline("owner-none", rows);
  assert.equal(rows[0].tl.status.key, "replied");
  assert.equal(rows[0].state.key, "sent"); assert.equal(rows[0].state.label, "Replied"); assert.equal(rows[0].state.stage, "replied");
  assert.equal(rows[1].state.key, "sent"); assert.equal(rows[1].state.label, "Sent"); assert.equal(rows[1].state.stage, undefined);
  assert.equal(rows[2].state.key, "building"); assert.equal(rows[2].state.label, "Building");
});

test("the rungs past the send are the ones the chip shows by name", () => {
  for (const k of ["viewed", "replied", "interview", "call", "offer", "hired", "paid"]) assert.ok(PAST_SEND.has(k), k);
  for (const k of ["found", "built", "applied", "sent", "stopped"]) assert.ok(!PAST_SEND.has(k), k);
});
