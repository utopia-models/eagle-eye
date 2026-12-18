// 12-13 (UTO-17759): the enrollment line on a lead row, HubSpot's contact-record sequence card.
import { test } from "node:test";
import assert from "node:assert/strict";
import { enrollmentOf } from "../src/salesblaster.ts";

test("a lead's enrollment reads Campaign: Utopia email · step N of M · next <date>; no send reads null", () => {
  const e = enrollmentOf([{ name: "A", step: "email_1", at: "2026-12-01T10:00:00Z", domain: null, salesblaster: true }]);
  assert.equal(e?.line, "Campaign: Utopia email · step 1 of 3 · next 2026-12-04");
  assert.equal(enrollmentOf([]), null);
});
