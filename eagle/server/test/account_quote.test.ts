// UTO-6263: the account thread's latest text is the one-line quote on the row (theirs when newer, else ours; file stubs never)
import { test } from "node:test";
import assert from "node:assert/strict";
import { lastSaid } from "../src/account_crm.ts";

test("lastSaid: the newer side wins, nothing when the thread is unknown", () => {
  assert.equal(lastSaid(undefined), null);
  assert.deepEqual(lastSaid({ last_in: "2026-12-02T10:00:00Z", in_body: "thanks", last_out: "2026-12-02T11:00:00Z", out_body: "sent" }), { dir: "out", text: "sent", at: "2026-12-02T11:00:00Z" });
  assert.deepEqual(lastSaid({ last_in: "2026-12-02T12:00:00Z", in_body: "thanks", last_out: "2026-12-02T11:00:00Z", out_body: "sent" })?.dir, "in");
  assert.equal(lastSaid({ last_in: "2026-12-02T12:00:00Z", in_body: null, last_out: null, out_body: null }), null);
});
