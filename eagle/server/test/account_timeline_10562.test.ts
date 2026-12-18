// fleet#10562: the account timeline lines (account_crm.ts accountEvent). A line never carries a message body.
import { test } from "node:test";
import assert from "node:assert/strict";
import { accountEvent } from "../src/account_crm.ts";
const at = "2026-12-08T23:37:37Z";
test("ledger kinds become timeline lines; a refused send is red; a body is never copied", () => {
  assert.equal(accountEvent({ kind: "contact_enrolled", at, payload: { name: "X", notes: "secret notes" } })!.what, "Enrolled");
  assert.equal(accountEvent({ kind: "contact_intake", at, payload: { by: "eagle", note: "private" } })!.note, "eagle");
  assert.equal(accountEvent({ kind: "contact_decision", at, payload: { decision: "edited", body: "hi there", by: "chief" } })!.what, "Decision: edited");
  assert.equal(accountEvent({ kind: "contact_mode", at, payload: { was: "copilot", mode: "autopilot", by: "chief" } })!.what, "Mode changed: copilot to autopilot");
  const bad = accountEvent({ kind: "contact_sent", at, payload: { ok: false, body: "Thank you, and I would like your help", out: "REFUSED" } })!;
  assert.equal(bad.bad, true);
  assert.ok(!JSON.stringify(bad).includes("Thank you"));
  assert.equal(accountEvent({ kind: "contact_sent", at, payload: { ok: true, body: "x" } })!.what, "Message sent");
  assert.equal(accountEvent({ kind: "airbnb_notif", at, payload: {} }), null);
});
