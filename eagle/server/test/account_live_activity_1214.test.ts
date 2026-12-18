// the owner 12-14 "leads and accounts seem to not be worked at all": Max's row read Last said 12-02 and Reply due 12-02 while his thread had a send today.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fillSaid } from "../src/accounts.ts";

const row = (o: any = {}) => ({ id: "a", kind: "account", name: "Max Forbang", last: { said: "Just saw your company list", at: "2026-12-02T19:11:46Z", channel: "sms" },
  next: { what: "Reply", due: "2026-12-02T19:16:46Z", owner: "comms", derived: true }, ...o }) as any;
const crm = (o: any = {}) => ({ channel: "sms", lastIn: "2026-12-14T04:11:55Z", lastOut: "2026-12-14T07:00:29Z", lastSaid: { dir: "out", text: "Sent the 3 examples", at: "2026-12-14T07:00:29Z" }, ...o });

test("the live thread's newer message replaces a stale Eagle quote, and a later send answers a derived Reply", () => {
  const r = row({ crm: crm() });
  fillSaid(r);
  assert.equal(r.last.at, "2026-12-14T07:00:29Z");
  assert.equal(r.last.said, "You: Sent the 3 examples");
  assert.equal(r.next.what, "Follow up");
  assert.equal(r.next.due, "2026-12-17T07:00:29Z");
});

test("a newer inbound keeps the Reply owed", () => {
  const r = row({ crm: crm({ lastIn: "2026-12-14T08:00:00Z", lastOut: "2026-12-14T07:00:29Z", lastSaid: { dir: "in", text: "any update?", at: "2026-12-14T08:00:00Z" } }) });
  fillSaid(r);
  assert.equal(r.last.said, "any update?");
  assert.equal(r.next.what, "Reply");
});

test("an older thread never overwrites a newer Eagle reply, and a non-derived step is left alone", () => {
  const r = row({ last: { said: "newer", at: "2026-12-14T09:00:00Z", channel: "sms" }, next: { what: "Reply", due: "2026-12-14T09:05:00Z", owner: "travis-reply", derived: false }, crm: crm() });
  fillSaid(r);
  assert.equal(r.last.said, "newer");
  assert.equal(r.next.what, "Reply");
});

test("no thread text: the quote is filled as before", () => {
  const r = row({ last: null, next: null, crm: crm() });
  fillSaid(r);
  assert.equal(r.last.said, "You: Sent the 3 examples");
  assert.equal(r.next, null);
});

// fleet-46oea (12-14): "17 replies owed, the oldest 19 days (Tom Rose on Upwork)": his Reply row (11-25) was met by our room replies (12-01).
test("a non-derived Reply row is met by our later room send (Twenty lastInteractionBy owner)", () => {
  const r = row({ name: "Tom Rose", last: { said: "upwork message", at: "2026-11-25T18:12:04Z", channel: "upwork" },
    next: { what: "Reply", due: "2026-11-25T18:17:04Z", owner: "travis-reply", derived: false },
    crm: { channel: "upwork", lastIn: null, lastOut: null, lastSaid: null, lastInteractionAt: "2026-12-01T20:32:00.000Z", lastInteractionBy: "owner",
      nextStep: "One short follow-up in the Upwork room 12-15", nextAt: "2026-12-15T09:00:00.000Z" } });
  fillSaid(r);
  assert.equal(r.next.what, "One short follow-up in the Upwork room 12-15");
  assert.equal(r.next.due, "2026-12-15T09:00:00.000Z");
});

test("the person's own Twenty touch never counts as ours, and a hands-off account owes no reply", () => {
  const theirs = row({ crm: { channel: "rcs", lastIn: null, lastOut: null, lastSaid: null, lastInteractionAt: "2026-12-06T15:46:22Z", lastInteractionBy: "Sebastian Bedoya Bueno" } });
  fillSaid(theirs);
  assert.equal(theirs.next.what, "Reply");
  const off = row({ crm: { channel: "whatsapp", lastIn: "2026-12-06T12:21:23Z", lastOut: null, lastSaid: null, group: "IGNORED" } });
  fillSaid(off);
  assert.equal(off.next, null);
});
