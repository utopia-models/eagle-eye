import "./helpers.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { whyLead, sanitizeFilters, sanitizeClasses, checkFilter, classOf, countLeads, defaultRules, parseFiltersYaml, parseDriveLink, salaryTop, renderYaml, drift, type Lead } from "../src/job_rules.ts";

const lead = (o: Partial<Lead> = {}): Lead => ({ id: "x", company: "Acme", title: "Senior Backend Engineer", location: "Remote (US)", text: "We use Python and Postgres. $140,000 - $180,000", comp: "", fitReason: "", rejectReason: "", board: "Ashby", anywhere: null, ...o });

test("defaults: remote on, the rest off, all three company classes refused", () => {
  const d = defaultRules(); assert.equal(d.filters.remote.enabled, true); assert.equal(d.filters.role.enabled, false); assert.deepEqual(d.excluded_classes, ["big_tech", "defense_clearance", "staffing"]);
});
test("validation names the field", () => {
  assert.throws(() => sanitizeFilters({ bogus: {} }), /unknown filter/); assert.throws(() => sanitizeFilters({ role: { any_of: "x" } }), /role/);
  assert.throws(() => sanitizeFilters({ salary_floor: { usd_per_year: -1 } }), /salary_floor/); assert.throws(() => sanitizeClasses(["nope"]), /excluded_classes/);
});
test("role, location, stack, salary, remote semantics mirror lead_filters.py", () => {
  const f = sanitizeFilters({ role: { enabled: true, any_of: ["backend"] }, location: { enabled: true, any_of: ["United States"] }, stack: { enabled: true, any_of: ["rust"] }, salary_floor: { enabled: true, usd_per_year: 200000 } });
  assert.equal(checkFilter("role", f, lead()).state, "pass");
  assert.equal(checkFilter("location", f, lead()).state, "fail");
  assert.equal(checkFilter("location", f, lead({ location: "" })).state, "unknown");
  assert.equal(checkFilter("stack", f, lead()).state, "fail");
  assert.equal(checkFilter("salary_floor", f, lead()).state, "fail");
  assert.equal(checkFilter("salary_floor", f, lead({ text: "no pay" })).state, "pass");
  assert.equal(checkFilter("remote", f, lead({ location: "Hybrid, NYC" })).state, "fail");
  assert.equal(checkFilter("remote", f, lead({ location: "" , title: "Engineer"})).state, "unknown");
  assert.equal(salaryTop("$120k to $150k"), 150000);
});
test("company classes", () => {
  assert.equal(classOf(lead({ company: "Google" }))?.key, "big_tech");
  assert.equal(classOf(lead({ company: "Acme", text: "Active TS/SCI clearance required" }))?.key, "defense_clearance");
  assert.equal(classOf(lead({ company: "Apex Staffing Group" }))?.key, "staffing");
  assert.equal(classOf(lead({ company: "Palantir Startup" })), null);
});
test("counts add up and a skipped class removes leads from kept", () => {
  const r = defaultRules(), c = countLeads(r, [lead(), lead({ company: "Google" }), lead({ location: "Hybrid" })]);
  assert.equal(c.total, 3); assert.equal(c.classes.big_tech, 1); assert.equal(c.kept, 1);
  for (const k of Object.values(c.filters)) assert.equal(k.include + k.exclude + k.unknown, 3);
});
test("yaml parse and render round trip; drift names the differing rule", () => {
  const y = parseFiltersYaml("filters:\n  role:   # c\n    enabled: false\n    any_of: []\n  remote:\n    enabled: true    # why\n    remote_only: true\n")!;
  assert.equal((y as any).remote.enabled, true);
  const f = sanitizeFilters(y as any, false); assert.deepEqual(drift(f, f), []);
  const g = sanitizeFilters({ role: { enabled: true, any_of: ["ai"] } }); assert.deepEqual(drift(g, f), ["role"]);
  assert.match(renderYaml(g), /any_of: \["ai"\]/);
});
test("drive links: only google hosts and a valid id", () => {
  assert.deepEqual(parseDriveLink("https://drive.google.com/file/d/1AbCdEfGhIjKlMnOp/view?usp=sharing"), { id: "1AbCdEfGhIjKlMnOp", kind: "file" });
  assert.equal(parseDriveLink("https://docs.google.com/document/d/1AbCdEfGhIjKlMnOp/edit")?.kind, "doc");
  assert.equal(parseDriveLink("https://evil.example.com/file/d/1AbCdEfGhIjKlMnOp"), null);
  assert.equal(parseDriveLink("http://drive.google.com/file/d/1AbCdEfGhIjKlMnOp"), null);
});

test("#16384: the why card carries the intake pipeline's own per-rule results and the model suggestion", () => {
  const checks = [{ rule: "remote", state: "unknown", detail: "marked remote, but the text also says 'relocat'", source: "x", enforced: true }];
  const w: any = whyLead(defaultRules(), lead({ ruleChecks: checks, modelSuggestion: { role: "suggestion", apply: false, reason: "office role" } }), null);
  assert.deepEqual(w.intake_rules.checks, checks); assert.equal(w.intake_rules.model_suggestion.role, "suggestion");
  assert.equal((whyLead(defaultRules(), lead(), null) as any).intake_rules, null);      // a lead stored before the pipeline recorded rules
});
