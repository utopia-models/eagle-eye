// fleet#17532 T8: the Accounts tab shows one row per company with its people (the owner 12-20).
import { test } from "node:test";
import assert from "node:assert/strict";
import { byCompany } from "../src/accounts.ts";

const row = (id: string, name: string, crm: any, extra: any = {}) => ({ id, kind: "account", name, company: null, type: "warm_prospect", origin: null, status: "live",
  next: null, last: null, itemId: null, accountId: null, relationship: "warm_prospect", view: "hunts", crm, ...extra }) as any;

test("three people of one company fold into one company row naming them and their introducer", () => {
  const c = (stage: string, intro: string | null) => ({ companyId: "auc", companyName: "AUC Regional", stage, introducedBy: intro, source: "in_person" });
  const rows = [row("contact:h", "Hanan Morgan", c("account", "Abdul Rahman Abualsaud")), row("contact:s", "Sandra Emtenan", c("account", "Abdul Rahman Abualsaud")),
    row("contact:f", "Sarah El-Fiky", c("account", "Abdul Rahman Abualsaud")), row("contact:o", "Other Person", { companyId: "x", companyName: "X Co", stage: "lead" })];
  const out = byCompany(rows);
  assert.equal(out.length, 2);
  const auc = out.find(r => r.name === "AUC Regional")!;
  assert.equal(auc.view, "accounts"); assert.equal(auc.type, "account");
  assert.deepEqual(auc.people!.map(p => p.name), ["Hanan Morgan", "Sandra Emtenan", "Sarah El-Fiky"]);
  assert.equal(auc.company, "Hanan Morgan, Sandra Emtenan, Sarah El-Fiky · introduced by Abdul Rahman Abualsaud");
  assert.equal(out.find(r => r.id === "contact:o")!.name, "Other Person");   // a company of one keeps its person row
});
