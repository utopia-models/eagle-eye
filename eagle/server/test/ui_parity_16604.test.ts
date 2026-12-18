import { test } from "node:test";
import assert from "node:assert/strict";
import { drift } from "../../mobile/scripts/parity-check.ts";
import { UI_CONTRACT } from "../src/ui_contract_data.ts";

test("drift names a label the phone does not render (the red example)", () => {
  const c = { ...UI_CONTRACT, navTabs: [...UI_CONTRACT.navTabs, { key: "x", label: "Pipeline board", platforms: ["web", "mobile"] }] };
  const web = "Pipeline board", mobile = "";
  assert.ok(drift(c, web, mobile).some(m => /"Pipeline board" is in the contract but mobile does not render it/.test(m)));
  assert.deepEqual(drift({ ...c, navTabs: [] , stages: [], journey: [], posted: [], leadTabs: [], families: [], campaignTypes: [], speedLabels: {} }, "", ""), []);
});
