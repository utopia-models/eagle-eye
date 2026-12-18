// Task 16b (review defects D1, D3, D4 of PRs #14046 and #14049, Part of #2486): the account page and list read Twenty honestly.
// Isolated like account_reads_twenty.test.ts: a fake Twenty (setTwentySource), no profile YAML, no ledger, no database.
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const dir = mkdtempSync(join(tmpdir(), "t16b-"));
process.env.CONTACTS_HOLD_DIRECTORY = join(dir, "none.json");
process.env.FLEET_LEDGER_DB = "t16b_no_ledger";
process.env.TWENTY_INFISICAL = "0";
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { setTwentySource, accounts, accountIds, timelineWithHidden, paidDealCentsOf, type Source } from "../src/twenty_read.ts";
import { setIgnoredCheck, ignoredIds } from "../src/ignored.ts";
import { accountCrm, accountPage, displayMode } from "../src/account_crm.ts";
import { sinceLabel } from "../src/channel_history.ts";

const ONNA = "00000000-0000-4000-8000-0000000000a1", BOB = "00000000-0000-4000-8000-0000000000b2", MOH = "00000000-0000-4000-8000-0000000000c3";
const YUSUF = "00000000-0000-4000-8000-0000000000d4", MAX = "00000000-0000-4000-8000-0000000000e5", FAM = "00000000-0000-4000-8000-0000000000f6";
const person = (id: string, first: string, last: string, o: any = {}) => ({ id, name: { firstName: first, lastName: last }, deletedAt: null, lane: "ACCOUNT", autopilot: false,
  emails: { primaryEmail: "", additionalEmails: [] }, phones: { primaryPhoneNumber: "", primaryPhoneCallingCode: "", additionalPhones: [] }, ...o });
const PEOPLE = [
  person(ONNA, "Onna", "", { phones: { primaryPhoneNumber: "1276468652", primaryPhoneCallingCode: "+20", additionalPhones: [] } }),
  person(BOB, "Bob", "Builder", { lastIn: "2026-12-01T10:00:00Z", lastOut: "2026-12-03T10:00:00Z" }),             // lastInteractionAt not written: the later of the two
  person(MOH, "Mohamed", "Talat", { lastIn: "2026-11-25T03:17:00Z", lastOut: "2026-12-06T14:27:00Z" }),
  person(YUSUF, "Yusuf", "Zayan", { lastIn: "2026-12-01T10:00:00Z" }),                                               // only an inbound
  person(MAX, "Max", "Forbang"), person(FAM, "Fay", "Family"),
];
const deal = (id: string, personId: string, o: any) => ({ id, personId, name: id, stage: "PAID", kind: "MILESTONE", amountCents: 10000, deletedAt: null, updatedAt: "2026-11-30T00:00:00Z", ...o });
const DEALS = [
  deal("m1", MOH, {}), deal("m2", MOH, {}), deal("c1", MOH, { kind: "CONTRACT", amountCents: null }),                // two paid $100 milestones and their umbrella contract (no amount)
  deal("o1", BOB, { stage: "PROPOSAL", kind: "PROPOSAL", amountCents: 20000 }),                                     // an open proposal is never paid
];
const fake: Source = async (plural, q) => {
  if (plural === "people") return { rows: PEOPLE, next: null };
  if (plural === "deals") return { rows: DEALS.filter(d => !/stage\[eq\]:PAID/.test(q.filter ?? "") || d.stage === "PAID"), next: null };
  if (plural === "chatMessages") return { rows: [], next: null };
  throw new Error("unexpected " + plural);
};
before(() => { setTwentySource(fake); setIgnoredCheck(async people => new Set(people.filter(p => p.phones.some(x => x.endsWith("1276468652")) || /^onna\b/i.test(p.name)).map(p => p.id))); });
after(() => { setTwentySource(); setIgnoredCheck(); });

test("D1: an ignore-list person is not on Eagle's account list or its id set", async () => {
  const rows = await accounts();
  assert.ok(!rows.some(r => r.personId === ONNA), "Onna is off the account list");
  assert.ok(rows.some(r => r.personId === BOB));
  assert.ok(!(await accountIds()).has(ONNA));
  const crm = await accountCrm({ noLedger: true, directoryFile: join(dir, "none.json") });
  assert.ok(!crm.rows.some(r => r.contact === ONNA));
});

test("D1: the default ignore check is the doors' predicate (control/contacts/ignore_list.py): Onna by phone and by name", async () => {
  setIgnoredCheck();   // the real one
  try {
    const got = await ignoredIds([{ id: "1", name: "Someone", phones: ["+15555550123"], emails: [] }, { id: "2", name: "Onna K", phones: [], emails: [] }, { id: "3", name: "Donna Salem", phones: [], emails: [] }]);
    assert.deepEqual([...got].sort(), ["1", "2"]);
  } finally { setIgnoredCheck(async p => new Set(p.filter(x => /^onna\b/i.test(x.name)).map(x => x.id))); }
});

test("D3: last touch is the later of lastIn and lastOut when lastInteractionAt is not written (Twenty is never written)", async () => {
  const rows = await accounts();
  const by = (id: string) => rows.find(r => r.personId === id)!;
  assert.equal(by(BOB).lastInteractionAt, "2026-12-03T10:00:00Z");
  assert.equal(by(MOH).lastInteractionAt, "2026-12-06T14:27:00Z");
  assert.equal(by(YUSUF).lastInteractionAt, "2026-12-01T10:00:00Z");
  assert.equal(by(MAX).lastInteractionAt, null, "nothing recorded stays null, never a guess");
  const written = person("x", "W", "Written", { lastInteractionAt: "2026-12-09T00:00:00Z", lastIn: "2026-12-10T00:00:00Z" });   // the real attribute wins when Task 21 writes it
  const { toAccountRow } = await import("../src/twenty_read.ts");
  assert.equal(toAccountRow(written).lastInteractionAt, "2026-12-09T00:00:00Z");
  const crm = await accountCrm({ noLedger: true, directoryFile: join(dir, "none.json") });
  assert.equal(crm.rows.find(r => r.contact === MOH)!.lastInteractionAt, "2026-12-06T14:27:00Z");   // /api/accounts rows carry it
});

test("D3: paid reads the paid deal milestones when there are no payment Events (Mohamed: two $100 milestones)", async () => {
  assert.equal(paidDealCentsOf([deal("a", "p", {}), deal("b", "p", {}), deal("c", "p", { kind: "CONTRACT", amountCents: null })].map(d => ({ ...d, stage: "paid", kind: "milestone" }) as any).map((d, i) => i === 2 ? { ...d, kind: "contract", amountCents: null } : d)), 20000);
  assert.equal(paidDealCentsOf([{ stage: "proposal", kind: "proposal", amountCents: 20000, personId: "p" }] as any), 0, "an open deal is not money in");
  assert.equal(paidDealCentsOf([{ stage: "paid", kind: "contract", amountCents: 30000, personId: "p" }] as any), 30000, "a paid contract with an amount and no milestones counts");
  assert.equal(paidDealCentsOf([{ stage: "paid", kind: "contract", amountCents: 30000 }, { stage: "paid", kind: "milestone", amountCents: 10000 }] as any), 10000, "milestones stand for the contract, never added to it");
  const rows = await accounts();
  assert.equal(rows.find(r => r.personId === MOH)!.paidCents, 20000);
  assert.equal(rows.find(r => r.personId === BOB)!.paidCents, 0);
});

test("D4: the since label shows the year when it is not the current one", () => {
  const now = new Date("2026-12-12T00:00:00Z");
  assert.equal(sinceLabel("2024-07-31", now), "since Jul 2024");
  assert.equal(sinceLabel("2026-11-28", now), "since 11-28");
  assert.equal(sinceLabel("2025-01-02", now), "since Jan 2025");
  assert.equal(sinceLabel(null, now), "history start not known yet");
});

test("D4: the timeline says how many older rows are not shown", async () => {
  const many = Array.from({ length: 75 }, (_, i) => ({ id: "ev" + i, personId: BOB, deletedAt: null, channel: "sms", direction: "IN", kind: "MESSAGE", body: "m" + i, sentAt: new Date(Date.UTC(2026, 10, 1) + i * 3600_000).toISOString(), meta: {} }));
  setTwentySource(async (plural) => plural === "chatMessages" ? { rows: many, next: null } : { rows: [], next: null });
  try {
    const t = await timelineWithHidden(BOB, 60);
    assert.equal(t.rows.length, 60); assert.equal(t.more, 15);
    const page = await accountPage(BOB, { q: async () => [], limit: 60 });
    assert.equal(page.timeline.length, 60); assert.equal(page.more, 15);
    const small = await timelineWithHidden(BOB, 100); assert.equal(small.more, 0);
  } finally { setTwentySource(fake); }
});

test("D4: the page says when the person is not linked to a Twenty person (its ledger threads still show)", async () => {
  const none = await accountPage("", { q: async () => [] });
  assert.equal(none.linked, false); assert.deepEqual(none.timeline, []); assert.equal(none.timelineError, null);
  const some = await accountPage(BOB, { q: async () => [] });
  assert.equal(some.linked, true);
});

test("D4: Eagle's mode is the doors' mode: the directory's autopilot list (the flag or a group that sends on its own), family and ignored never", async () => {
  const d = { hold_ids: [], hold_mtime: null, contacts: {}, autopilot: [{ id: YUSUF }, { id: MAX }, { id: FAM }, { id: MOH }], groups: { [YUSUF]: "hunt_reply", [MAX]: "client", [FAM]: "family" } } as any;
  assert.equal(displayMode(d, YUSUF), "autopilot"); assert.equal(displayMode(d, MAX), "autopilot"); assert.equal(displayMode(d, MOH), "autopilot");
  assert.equal(displayMode(d, FAM), "copilot", "a family person is never autopilot at the doors"); assert.equal(displayMode(d, BOB), "copilot");
  const f = join(dir, "dir.json"); writeFileSync(f, JSON.stringify({ ...d, contacts: {} }));
  const crm = await accountCrm({ noLedger: true, directoryFile: f });
  const mode = (id: string) => crm.rows.find(r => r.contact === id)!.mode;
  assert.deepEqual([mode(YUSUF), mode(MAX), mode(MOH), mode(BOB), mode(FAM)], ["autopilot", "autopilot", "autopilot", "copilot", "copilot"]);
  assert.equal(crm.system.autopilot, 3);   // the doors' list, not the Twenty flag alone
});
