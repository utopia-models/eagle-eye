// UTO-16974 causes 1, 4, 5: a stopped lead says Stopped + why; a Built stamp never follows Sent; an unsent lead's composed letter is readable.
import { test } from "node:test";
import assert from "node:assert/strict";
const { huntState } = await import("../src/hunt_state.ts");
const { draftLetter } = await import("../src/oneshot.ts");

test("built then stopped 'expired: not sent in window' is Stopped with the reason, not Building", () => {
  const s = huntState({ postedAt: "2026-12-10T10:00:00Z", builtAt: "2026-12-10T10:20:00Z", started: true, stoppedAt: "2026-12-11T12:00:00Z", stopReason: "expired: not sent in window" });
  assert.equal(s.state.label, "Stopped");
  assert.equal(s.state.why, "expired: not sent in window");
});
test("a sent lead stays Sent even with a stop on record", () => {
  const s = huntState({ postedAt: "2026-12-10T10:00:00Z", builtAt: "2026-12-10T10:20:00Z", started: true, trkSentAt: "2026-12-10T10:30:00Z", trkVsl: false, stopReason: "x" });
  assert.equal(s.state.key, "sent");
});
test("#583953: Built stamped after Sent shows the send time (first 200) as Built", () => {
  const s = huntState({ postedAt: "2026-12-12T22:09:37Z", builtAt: "2026-12-12T23:36:16Z", started: true, trkSentAt: "2026-12-12T22:46:51Z", trkVsl: false });
  assert.equal(s.built_at, "2026-12-12T22:46:51Z");
});
test("draftLetter joins the bid_letter lines", () => {
  assert.equal(draftLetter([{ text: "Hi" }, { text: "Bye" }]), "Hi\nBye");
  assert.equal(draftLetter(null), null);
});
// UTO-16805: a built lead the sender passed over (aged out, page unread) says Not sent + why, never Building with no reason
test("built, never sent, skipped by the sender: Not sent with the reason", () => {
  const s = huntState({ postedAt: "2026-12-12T07:30:00Z", builtAt: "2026-12-12T07:39:00Z", started: true, notSentWhy: "past the 60 min freshness window" });
  assert.equal(s.state.label, "Not sent");
  assert.equal(s.state.why, "past the 60 min freshness window");
  assert.equal(s.steps[1].state, "done");
});
test("a stop or a send outranks a skip", () => {
  assert.equal(huntState({ postedAt: "2026-12-12T07:30:00Z", started: true, notSentWhy: "x", stopReason: "expired" }).state.label, "Stopped");
  assert.equal(huntState({ postedAt: "2026-12-12T07:30:00Z", notSentWhy: "x", trkSentAt: "2026-12-12T08:00:00Z", trkVsl: false }).state.label, "Sent");
});
test("UTO-16805: the rebuilt timeline's skipped step makes a Building row Not sent + why", async () => {
  const { notSentState } = await import("../src/timeline_data.ts");
  const steps = [{ key: "posted" }, { key: "built" }, { key: "skipped", why: "Past the freshness window" }];
  assert.deepEqual(notSentState({ key: "building", label: "Building", why: null }, steps), { key: "building", label: "Not sent", why: "Past the freshness window" });
  assert.equal(notSentState({ key: "building", label: "Stopped", why: "expired" }, steps).label, "Stopped");
  assert.equal(notSentState({ key: "sent", label: "Sent", why: null }, steps).label, "Sent");
  assert.equal(notSentState({ key: "posted", label: "Posted", why: null }, [{ key: "posted" }]).label, "Posted");
});
test("UTO-16805: Will not be sent is Stopped + why; a day-old unsent Upwork post is Not sent", async () => {
  const { notSentState } = await import("../src/timeline_data.ts");
  const b = { key: "building", label: "Building", why: null };
  assert.deepEqual(notSentState(b, [{ key: "posted", at: "2026-12-12T00:00:00Z" }, { key: "stopped", why: "fit 40 below 70" }]), { ...b, label: "Stopped", why: "fit 40 below 70" });
  const now = Date.parse("2026-12-13T12:00:00Z");
  assert.equal(notSentState(b, [{ key: "posted", at: "2026-12-12T00:00:00Z" }, { key: "found" }, { key: "sent", state: "pending" }], "upwork", now).label, "Not sent");
  assert.equal(notSentState(b, [{ key: "posted", at: "2026-12-13T11:30:00Z" }, { key: "sent", state: "pending" }], "upwork", now).label, "Building");
  assert.equal(notSentState(b, [{ key: "posted", at: "2026-12-12T00:00:00Z" }, { key: "sent", state: "pending" }], "founder", now).label, "Building");
});
