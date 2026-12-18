// UTO-16810: an account where our message is newest is not overdue. Replay of the 12-13 audit: Mohamed (Upwork room, the owner 12-06) showed
// "Reply: they wrote last" due 11-30 because the ledger never saw the room message; Twenty's lastInteractionBy=the owner now counts as our outbound,
// Twenty's decided next step and date are the step, and a hands-off account (accountGroup IGNORED) leaves the book.
import { test } from "node:test";
import assert from "node:assert/strict";
import { portfolioFrom, scoreAccount, twentyOut, type AccountRow } from "../src/portfolio.ts";

const NOW = Date.parse("2026-12-13T12:00:00Z");
const row = (o: Partial<AccountRow> & { name: string }): AccountRow => ({ id: o.name.toLowerCase(), kind: "account", type: "client", relationship: "client", origin: "upwork", status: "live", ...o });
const mohamed = (crm: NonNullable<AccountRow["crm"]>) => row({ name: "Mohamed", crm: { lastIn: "2026-11-30T20:40:05Z", lastOut: null, name: "Mohamed Talat", ...crm } });

test("our newer Twenty touch clears 'they wrote last' and Twenty's dated step is the next action", () => {
  const before = scoreAccount(mohamed({}), NOW);
  assert.equal(before.next?.what, "Reply: they wrote last");
  assert.ok(before.next?.overdue);
  const after = scoreAccount(mohamed({ lastInteractionAt: "2026-12-06T14:27:00Z", lastInteractionBy: "owner", nextStep: "He posts his approved review; check 12-14", nextAt: "2026-12-14T09:00:00Z" }), NOW);
  assert.equal(after.next?.what, "He posts his approved review; check 12-14");
  assert.equal(after.next?.overdue, false);
});

test("their own newer message on Twenty is not our outbound", () => {
  assert.equal(twentyOut(mohamed({ lastInteractionAt: "2026-12-06T14:27:00Z", lastInteractionBy: "Mohamed Talat" })), null);
  assert.equal(twentyOut(mohamed({ lastInteractionAt: "2026-12-06T14:27:00Z", lastInteractionBy: "them" })), null);
  assert.equal(scoreAccount(mohamed({ lastInteractionAt: "2026-11-30T20:40:05Z", lastInteractionBy: "Mohamed Talat" }), NOW).next?.what, "Reply: they wrote last");
});

test("a hands-off account (accountGroup ignored) is out of the book and its overdue count", () => {
  const omar = row({ name: "Omar", type: "close_friend", relationship: "friend", crm: { lastIn: "2026-12-06T12:21:23Z", group: "ignored" } });
  const { accounts, summary } = portfolioFrom([omar, mohamed({})], NOW);
  assert.deepEqual(accounts.map(a => a.name), ["Mohamed"]);
  assert.equal(summary.overdue, 1);
});

test("an open next_steps row due before our newer outbound is met: Twenty's step decides", () => {
  const r = mohamed({ lastInteractionAt: "2026-12-06T14:27:00Z", lastInteractionBy: "owner", nextStep: "He posts his approved review; check 12-14", nextAt: "2026-12-14T09:00:00Z" });
  r.next = { what: "Reply", due: "2026-11-22T13:06:04Z" };
  const a = scoreAccount(r, NOW);
  assert.equal(a.next?.what, "He posts his approved review; check 12-14");
  assert.equal(a.measures.promises, 20);
  r.next = { what: "Send the invoice", due: "2026-12-12T09:00:00Z" };
  assert.equal(scoreAccount(r, NOW).next?.what, "Send the invoice");
});
