// The three parts on every job lead (the owner 12-20): Auto-Apply, Direct Outreach, Personalized URL, and the Auto-Apply-only setting.
import { test } from "node:test";
import assert from "node:assert/strict";
import { autoApplyPart, outreachPart, urlPart, partsOf, modeOf, PART_LABELS } from "../src/service_parts.ts";

test("the three standard names, in order", () => {
  assert.deepEqual(partsOf({}).map(p => p.label), ["Auto-Apply", "Direct Outreach", "Personalized URL"]);
  assert.deepEqual(Object.values(PART_LABELS), ["Auto-Apply", "Direct Outreach", "Personalized URL"]);
});

test("Auto-Apply reads the outcome: submitted, proposal sent, applying, new, stopped", () => {
  assert.deepEqual([autoApplyPart({ key: "submitted", label: "Submitted", at: "2026-12-19T10:00:00Z" }).state, autoApplyPart({ key: "submitted", at: "2026-12-19T10:00:00Z" }).why], ["sent", "Applied 2026-12-19"]);
  assert.equal(autoApplyPart({ key: "sent", label: "Proposal sent", at: null }).why, "Proposal sent");
  assert.equal(autoApplyPart({ key: "applying", label: "Filling the form" }).state, "queued");
  assert.equal(autoApplyPart({ key: "replied" }).state, "replied");
  assert.equal(autoApplyPart(null).why, "Not applied yet");
  assert.equal(autoApplyPart({ key: "new", stop_reason: "Login wall" }).state, "blocked");
});

test("Direct Outreach rolls up the 4 dots: replied > sent > queued > waiting > blocked, and keeps the dots", () => {
  const d = (s: string[]) => ["utopia_email", "salesblaster_email", "linkedin", "network_map"].map((key, i) => ({ key, state: s[i], why: "x" }));
  assert.equal(outreachPart(d(["sent", "waiting", "queued", "blocked"])).state, "sent");
  assert.equal(outreachPart(d(["sent", "waiting", "queued", "blocked"])).why, "2 of 4 campaigns running");
  assert.equal(outreachPart(d(["blocked", "replied", "queued", "blocked"])).state, "replied");
  assert.equal(outreachPart(d(["blocked", "blocked", "blocked", "blocked"])).state, "blocked");
  assert.equal(outreachPart(d(["sent", "sent", "sent", "sent"])).dots?.length, 4);
  assert.equal(outreachPart(null).state, "waiting");
});

test("Personalized URL: live with its https link, else the build lane's reason in the new name", () => {
  const live = urlPart([{ key: "build", state: "live", text: "/for page live", url: "https://example.com/for/acme", at: "2026-12-18T00:00:00Z" }]);
  assert.equal(live.state, "live"); assert.equal(live.url, "https://example.com/for/acme"); assert.equal(live.why, "Live since 2026-12-18");
  assert.equal(urlPart([{ key: "build", state: "waiting", text: "The /for page is not built yet" }]).why, "The Personalized URL is not built yet");
  assert.equal(urlPart([{ key: "build", state: "live", text: "", url: "javascript:x" }]).url, null);
  assert.equal(urlPart(null).state, "waiting");
});

test("Auto-Apply only: Direct Outreach and Personalized URL read Off, Auto-Apply keeps its state", () => {
  const p = partsOf({ outcome: { key: "submitted", at: "2026-12-19T10:00:00Z" }, dots: [{ key: "linkedin", state: "sent", why: "" }], lanes: [{ key: "build", state: "live", text: "", url: "https://x.io/for/a" }] }, "auto_apply");
  assert.deepEqual(p.map(x => x.state), ["sent", "off", "off"]);
  assert.equal(modeOf({ mode: "auto_apply" }), "auto_apply");
  assert.equal(modeOf(null), "all");   // default: all three
  assert.equal(modeOf({ mode: "junk" }), "all");
});
