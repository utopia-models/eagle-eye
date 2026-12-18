import { test } from "node:test";
import assert from "node:assert/strict";
import { ruleFor, SETTABLE } from "../src/lead_type_rules.ts";
import { typeLabel } from "../src/lead_label.ts";

const rules = [{ by: "company" as const, value: "acme robotics", type: "gov_contract", at: "x" }, { by: "host" as const, value: "boards.greenhouse.io", type: "upwork", at: "x" }];
test("a rule matches by company name, case and spacing ignored", () => { assert.equal(ruleFor(rules, { client: "  ACME  Robotics " })?.type, "gov_contract"); });
test("a rule matches by posting host when no company rule does", () => { assert.equal(ruleFor(rules, { client: "Other", url: "https://boards.greenhouse.io/x/1" })?.type, "upwork"); });
test("no match is null", () => { assert.equal(ruleFor(rules, { client: "Other", url: "https://x.io/1" }), null); });
test("every settable type has a label", () => { for (const k of SETTABLE) assert.ok(typeLabel(k), k); });
