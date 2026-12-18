import { test } from "node:test";
import assert from "node:assert/strict";
import { parseGoogleCsv } from "../src/connect_parse.ts";

test("Google CSV: names, emails and titles parse, quoted commas survive, junk rows drop", () => {
  const csv = 'First Name,Last Name,E-mail 1 - Value,Organization Title\nJane,Roe,Jane@Acme.com,"VP, Eng"\n,,,\nBob,,not-an-email,\n';
  const r = parseGoogleCsv(csv);
  assert.equal(r.length, 2);
  assert.deepEqual(r[0], { fullName: "Jane Roe", email: "jane@acme.com", title: "VP, Eng", source: "google_contacts" });
  assert.equal(r[1].email, null);
});
