import { test } from "node:test";
import assert from "node:assert/strict";
import { nameParts, domainOf, detectPattern, learnPattern, guessEmails, planOutreach } from "../src/email_guess.ts";

test("nameParts strips credentials, suffixes, parentheticals, accents", () => {
  assert.deepEqual(nameParts("Tyler Youk, MBA"), { first: "tyler", last: "youk" });
  assert.deepEqual(nameParts("José A. García-López Jr. (he/him)"), { first: "jose", last: "garcia-lopez" });
  assert.equal(nameParts("Cher"), null);
});
test("domainOf", () => {
  assert.equal(domainOf("https://www.kratos.com/careers"), "kratos.com");
  assert.equal(domainOf("a@b.io"), "b.io");
});
test("detectPattern", () => {
  assert.equal(detectPattern("Tyler Youk", "tyler.youk@kratos.com"), "first.last");
  assert.equal(detectPattern("Tyler Youk", "tyouk@kratos.com"), "flast");
  assert.equal(detectPattern("Tyler Youk", "tyleryouk@x.com"), "firstlast");
  assert.equal(detectPattern("Tyler Youk", "tyoung@x.com"), null);
});
test("learned pattern leads; default order otherwise", () => {
  const l = learnPattern("kratos.com", [{ name: "A Bee", email: "a.bee@kratos.com" }, { name: "C Dee", email: "c.dee@kratos.com" }, { name: "E Eff", email: "eeff@kratos.com" }, { name: "X Y", email: "x.y@other.com" }]);
  assert.equal(l.pattern, "first.last"); assert.equal(l.samples, 3);
  assert.equal(guessEmails("Tyler Youk", "kratos.com", l)[0].email, "tyler.youk@kratos.com");
  assert.equal(guessEmails("Tyler Youk", "kratos.com", l)[0].confidence, "learned");
  const d = guessEmails("Tyler Youk", "kratos.com");
  assert.deepEqual(d.slice(0, 3).map(g => g.email), ["tyler@kratos.com", "tyler.youk@kratos.com", "tyouk@kratos.com"]);
});
test("planOutreach", () => {
  const { learned, plan } = planOutreach("acme.io", [{ name: "Ann Lee" }, { name: "Bo" }], [{ name: "Cy Do", email: "cdo@acme.io" }]);
  assert.equal(learned.pattern, "flast");
  assert.equal(plan[0].guesses[0].email, "alee@acme.io");
  assert.ok(plan[1].skipped);
});
