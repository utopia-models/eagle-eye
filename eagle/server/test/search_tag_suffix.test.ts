import { test } from "node:test";
import assert from "node:assert/strict";
import { qMatches } from "../src/feed.ts";

// the owner 12-04: he types the last four digits of a job (6203, 1429); a founder tag has six digits (596203, 671429).
const row = (tag: string) => ({ tag, id_digits: "0000", text: "senior full stack engineer" }) as any;

test("the last four digits of a six-digit founder tag find it", () => {
  assert.equal(qMatches(row("596203"), "6203"), true);
  assert.equal(qMatches(row("671429"), "1429"), true);
});

test("a number that is not the end of the tag does not match", () => {
  assert.equal(qMatches(row("596203"), "5962"), false);
});
