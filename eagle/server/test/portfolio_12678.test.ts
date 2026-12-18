// UTO-12678: the Accounts portfolio view (HubSpot Customer Success workspace): every account scored, banded and sorted by value x (100 - health).
// Pure: no database.
import { test } from "node:test";
import { summarizeMoney } from "../src/account_crm.ts";
import assert from "node:assert/strict";
import { portfolioFrom, accountType, band, isAccount, scoreAccount, sentiment, valueUsd, valueOf, priorityOf, type AccountRow } from "../src/portfolio.ts";

const NOW = Date.parse("2026-12-10T12:00:00Z");
const ago = (h: number) => new Date(NOW - h * 3_600_000).toISOString();
const row = (o: Partial<AccountRow> & { name: string }): AccountRow => ({ id: o.name.toLowerCase(), kind: "account", type: "close_friend", relationship: "close_friend", origin: "sms", status: "live", ...o });

test("bands follow the Gainsight cut-offs: green 75+, yellow 50-74, red under 50", () => {
  assert.deepEqual([band(100), band(75), band(74), band(50), band(49), band(0)], ["green", "green", "yellow", "yellow", "red", "red"]);
});

test("type: the four wrong Twenty types are corrected, labels map to the six account types", () => {
  assert.equal(accountType(row({ name: "Max", relationship: "client", twentyId: "1f43f4ed-2040-42f8-b0cf-1b5e1b2d0a21" })), "Partner");
  assert.equal(accountType(row({ name: "Osman", twentyId: "8afccf85-5c9d-4550-b643-a5fe38bff00f" })), "Internal");
  assert.equal(accountType(row({ name: "Seb", twentyId: "56b405b9-8967-4e3a-8127-641d8e711121" })), "Prospect");
  assert.equal(accountType(row({ name: "Dad", crm: { label: "family" } })), "Family");
  assert.equal(accountType(row({ name: "Yusuf", relationship: "client", type: "client" })), "Client");
  assert.equal(accountType(row({ name: "Kyle", kind: "item", relationship: "prospect", type: "jobhunt" })), "Prospect");
  assert.equal(accountType(row({ name: "Pal", crm: { label: "free_friend" } })), "Friend");
  assert.equal(accountType(row({ name: "Lead", crm: { label: "hunt_reply" } })), "Prospect");
  assert.equal(accountType(row({ name: "Own", accountType: "Client", relationship: "close_friend" })), "Client");
});

test("the LinkedIn export is a contact list, not the book", () => {
  assert.equal(isAccount(row({ name: "Stranger", origin: "linkedin" })), false);
  assert.equal(isAccount(row({ name: "Dealt", origin: "linkedin", deals: [{ stage: "proposal", title: "x", amountCents: 100 }] })), true);
  assert.equal(isAccount(row({ name: "Replied", kind: "item", origin: "linkedin" })), true);
});

test("a fresh, answered, paid client is green; an unanswered inbound past the SLO with an overdue promise is red", () => {
  const good = scoreAccount(row({ name: "Good", relationship: "client", crm: { lastIn: ago(30), lastOut: ago(29), value: "paid $1,200" } }), NOW);
  assert.equal(good.band, "green");
  assert.equal(good.health, 30 + 20 + 20 + 8 + 15);
  const bad = scoreAccount(row({ name: "Bad", relationship: "client", crm: { lastIn: ago(30), lastOut: ago(40), value: "owed $500" },
    next: { what: "Send the invoice", due: ago(48), derived: false } }), NOW);
  assert.deepEqual(bad.measures, { response: 0, engagement: 20, promises: 0, sentiment: 8, money: 5 });
  assert.equal(bad.band, "red");
  assert.equal(bad.next?.type, "Risk");
  assert.equal(bad.next?.what, "Reply: they wrote last");
  assert.equal(bad.next?.overdue, true);
});

test("a derived follow-up is not a broken promise; a quiet prospect inside the 3-14 day window gets a smaller next step", () => {
  const a = scoreAccount(row({ name: "Resul", kind: "item", relationship: "prospect", last: { said: null, at: ago(24 * 10) }, crm: { lastIn: ago(24 * 10), lastOut: ago(24 * 4) },
    next: { what: "Follow up", due: ago(24), derived: true } }), NOW);
  assert.equal(a.measures.promises, 20);
  assert.equal(a.next?.type, "Lifecycle");
  assert.match(a.next!.what, /smaller next step/);
});

test("value: the money ledger plus open Twenty deals; the value fact only when neither exists; nothing recorded is null, never $0", () => {
  assert.equal(valueUsd(row({ name: "V", deals: [{ stage: "proposal", title: "Stock feed", amountCents: 50_000 }], crm: { value: "$1.2k retainer" } })), 500);
  assert.equal(valueUsd(row({ name: "F", crm: { value: "$1.2k retainer" } })), 1200);
  assert.deepEqual(valueOf(row({ name: "L", crm: { money: { paid: 350, owed: 0 } } })), { usd: 350, source: "ledger" });
  assert.deepEqual(valueOf(row({ name: "LD", crm: { money: { paid: 100, owed: 40 } }, deals: [{ stage: "x", title: "y", amountCents: 10_000 }] })), { usd: 240, source: "ledger+deal" });
  assert.equal(valueUsd(row({ name: "Z", crm: { value: "$0 until priced" } })), null);
  assert.equal(valueUsd(row({ name: "N" })), null);
  assert.equal(sentiment("Not interested, thanks", true), 0);
  assert.equal(sentiment("Sounds good, booked", true), 15);
  assert.equal(sentiment("Sounds good", false), 8);
});

test("money ledger facts sum like control/contacts/money.py: payments are paid, invoices' outstanding (or invoiced minus applied) is owed, a tip closes it", () => {
  const f = (k: string, v: object) => ({ k, v: JSON.stringify(v) });
  assert.deepEqual(summarizeMoney([]), null);
  assert.deepEqual(summarizeMoney([f("money.2026-12-08.stripe", { kind: "payment", amount: 8.31 })]), { paid: 8.31, owed: null, events: 1 });
  // Yusuf: $40 invoice + $250 Zelle (applied 40, tip 210) + $100 prepaid both ways
  const y = summarizeMoney([f("money.2026-11-28.inv", { kind: "invoice", amount: 40 }), f("money.2026-11-28.zelle", { kind: "payment", amount: 250, applied: 40, tip: 210 }),
    f("money.2026-11-16.inv", { kind: "invoice", amount: 100 }), f("money.2026-11-16.zelle", { kind: "payment", amount: 100 }), f("note", { x: 1 })]);
  assert.deepEqual(y, { paid: 350, owed: 0, events: 4 });
  assert.equal(summarizeMoney([f("money.2026-12-01.inv", { kind: "invoice", amount: 90, outstanding: 90 })])?.owed, 90);
});

test("ranking: priced accounts lead by value x risk; with no money the type decides (client > partner > prospect) ahead of health", () => {
  const rows = [
    row({ name: "Tom Rose", kind: "item", relationship: "prospect", crm: { lastIn: ago(200), lastOut: ago(300) } }),          // $0 prospect, worst health
    row({ name: "Partner", relationship: "client", twentyId: "1f43f4ed-2040-42f8-b0cf-1b5e1b2d0a21", crm: { lastIn: ago(2), lastOut: ago(1) } }),
    row({ name: "Unpriced client", relationship: "client", crm: { lastIn: ago(2), lastOut: ago(1) } }),
    row({ name: "Yusuf", relationship: "client", crm: { lastIn: ago(2), lastOut: ago(1), money: { paid: 350, owed: 0 } } }),
    row({ name: "Corey", relationship: "client", twentyId: "919a69d8-26ce-4cd5-8d5c-068d6e917f99", crm: { lastIn: ago(2), lastOut: ago(1), money: { paid: 8.31, owed: null } } }),
  ];
  const { accounts } = portfolioFrom(rows, NOW);
  assert.deepEqual(accounts.map(a => a.name), ["Yusuf", "Corey", "Unpriced client", "Partner", "Tom Rose"]);
  assert.equal(accounts.find(a => a.name === "Tom Rose")!.valueUsd, null);
  assert.ok(priorityOf(1, "Friend", 0) > priorityOf(null, "Client", 0));
});

test("the list is sorted by value x (100 - health) and the summary carries bands, at-risk share and due today / overdue", () => {
  const rows = [
    row({ name: "Quiet friend", crm: { lastIn: ago(24 * 41), lastOut: ago(24 * 40) } }),
    row({ name: "Rich client", relationship: "client", crm: { lastIn: ago(2), lastOut: ago(1), value: "$500" } }),
    row({ name: "Waiting prospect", kind: "item", relationship: "prospect", deals: [{ stage: "proposal", title: "Offer", amountCents: 50_000 }], crm: { lastIn: ago(26), lastOut: ago(50) } }),
    row({ name: "Stranger", origin: "linkedin" }),
  ];
  const { accounts, summary } = portfolioFrom(rows, NOW);
  assert.deepEqual(accounts.map(a => a.name), ["Waiting prospect", "Rich client", "Quiet friend"]);   // $500 deal / $500 fact first, the unpriced friend last
  for (let i = 1; i < accounts.length; i++) assert.ok(accounts[i - 1].priority >= accounts[i].priority);
  assert.equal(accounts[0].priority, 1e6 + 500 * (100 - accounts[0].health));
  assert.equal(summary.total, 3);
  assert.equal(summary.green + summary.yellow + summary.red, 3);
  assert.equal(summary.overdue, 1);   // the prospect's reply was due 25.5 h ago
  assert.deepEqual(summary.byType, { Prospect: 1, Client: 1, Friend: 1 });
  assert.equal(summary.atRiskShare, Math.round((summary.red / 3) * 100) / 100);
});

test("family is personal (LIFE domain): out of the book, the ranking and the summary (the owner 12-11)", () => {
  const { accounts, summary } = portfolioFrom([row({ name: "Dad", crm: { label: "family" } }), row({ name: "Yusuf", relationship: "client", type: "client" })], NOW);
  assert.deepEqual(accounts.map(a => a.name), ["Yusuf"]);
  assert.equal(summary.total, 1);
  assert.equal(summary.byType.Family, undefined);
});
