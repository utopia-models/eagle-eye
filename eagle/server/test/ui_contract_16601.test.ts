import { test } from "node:test";
import assert from "node:assert/strict";
import { UI_CONTRACT } from "../src/ui_contract_data.ts";

test("the contract carries the web's words and a stable version (#16601)", () => {
  assert.equal(UI_CONTRACT.stages.map(s => s.label).join(","), "Lead,Applied,Sent,Replied,Interview");
  assert.deepEqual(UI_CONTRACT.posted.map(p => p.label), ["Last 7 days", "Last 3 days", "Today", "Last hour", "All time"]);
  assert.deepEqual(UI_CONTRACT.campaignTypes.map(c => c.label), ["Utopia email", "SalesBlaster email", "LinkedIn"]);
  assert.match(UI_CONTRACT.version, /^[0-9a-f]{12}$/);
});
