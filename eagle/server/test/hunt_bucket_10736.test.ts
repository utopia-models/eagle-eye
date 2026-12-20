// UTO-10736: the hunt list shows only hunts planned to send + sent; everything else is Not sending with a plain reason.
import { test } from "node:test";
import assert from "node:assert/strict";
import { bucketOf, jobRef } from "../src/hunt_bucket.ts";

const base = { sent: false, type: "founder", fitOk: null, planned: true, stop: null };

test("a planned or sent hunt is sending", () => {
  assert.equal(bucketOf(base).bucket, "sending");
  assert.equal(bucketOf({ ...base, sent: true, stop: "x", fitOk: "false", planned: false }).bucket, "sending");
});
test("a refused application is not sending, with the ATS's own reason", () => {
  const r = bucketOf({ ...base, type: "cold_apps", outcome: { key: "applying", label: "Skipped", detail: "clearance required" } });
  assert.deepEqual(r, { bucket: "not_sending", reason: "Skipped: clearance required" });
  assert.equal(bucketOf({ ...base, outcome: { key: "applying", label: "Needs answers" } }).bucket, "sending");
});
test("stopped, declined, out of scope and held investor rows are not sending", () => {
  assert.deepEqual(bucketOf({ ...base, stop: "Not a fit" }), { bucket: "not_sending", reason: "Not a fit" });
  assert.equal(bucketOf({ ...base, fitOk: "false" }).reason, "Declined: failed the fit check");
  assert.equal(bucketOf({ ...base, planned: false }).bucket, "not_sending");
  assert.equal(bucketOf({ ...base, type: "investor" }).reason, "Held: investor sends are held");
});
test("job id: ATS candidate id for cold/founder, Upwork job id for Upwork", () => {
  assert.equal(jobRef({ kind: "cold_apps", external_id: "workday:46951" }), "workday:46951");
  assert.equal(jobRef({ kind: "upwork", job_id: "~0123456789012345", external_id: "x" }), "~0123456789012345");
});

// fleet#10562: the last 4 of the job id, and the job's own "will not send" verdict
import { jobId4, jobNotSending } from "../src/hunt_bucket.ts";
const ID = "01a200b7-3b53-7402-8ef4-05c701dbd916";
test("jobId4 samples (plan A2)", () => {
  assert.equal(jobId4({ kind: "upwork", external_id: "~022130566679272733269", id: ID }), "3269");
  assert.equal(jobId4({ kind: "founder", external_id: "https://boards.greenhouse.io/x/jobs/8466507", id: ID }), "6507");
  assert.equal(jobId4({ kind: "founder", external_id: "https://job-boards.greenhouse.io/affirm/jobs/8229177003", id: ID }), "7003");
  assert.equal(jobId4({ kind: "cold_apps", external_id: "https://micron.wd1.myworkdayjobs.com/en-US/External/job/Boise/Engineer_JR87668", id: ID }), "7668");
  assert.equal(jobId4({ kind: "cold_apps", external_id: "https://news.ycombinator.com/item?id=50654353", id: ID }), "4353");
  assert.equal(jobId4({ kind: "founder", external_id: "https://jobs.ashbyhq.com/x/2f26eaf3-114a-4282-ad23-8380e02a6541", id: ID }), "6541");
  assert.equal(jobId4({ kind: "founder", external_id: "https://himalayas.app/companies/x/jobs/backend-developer", id: "01a259bb-5fc5-7f86-a5bd-ce3c5d766382" }), "6382");
  assert.equal(jobId4({ kind: "investor", external_id: "investor:a15", id: ID }), "d916");
});
test("jobNotSending: skipped, send_off, stop_reason, blocked, Upwork fit under the floor", () => {
  assert.equal(jobNotSending("upwork", { state: "ready", fit: 90 }), null);
  assert.match(jobNotSending("upwork", { state: "skipped" })!, /^Skipped/);
  assert.equal(jobNotSending("upwork", { sendOff: "expired: not sent in window" }), "expired: not sent in window");
  assert.equal(jobNotSending("upwork", { sendOff: "stopped: stale: never built" }), "stale: never built");
  assert.match(jobNotSending("upwork", { state: "blocked" })!, /^Blocked/);
  assert.equal(jobNotSending("upwork", { state: "ready", fit: 55 }), "Fit 55, below the 70 floor");
  assert.equal(jobNotSending("founder", { state: "ready", fit: 55 }), null);
  assert.equal(bucketOf({ ...base, type: "upwork", job: { state: "skipped" } }).bucket, "not_sending");
  assert.equal(bucketOf({ ...base, sent: true, type: "upwork", job: { state: "skipped" } }).bucket, "sending");
});
test("jobNotSending: the application's own refusal, filtered-out and no-submitter boards", () => {
  assert.match(jobNotSending("cold_apps", { appStatus: "refused", appText: "Job rules (reasoned): not a fit" })!, /^Job rules/);
  assert.match(jobNotSending("cold_apps", { appStatus: "detected", appText: "Filtered out: the job does not fit" })!, /^Filtered out/);
  assert.match(jobNotSending("founder", { noSubmitter: "No submitter for this site: nothing can send an application to himalayas.app" })!, /^No submitter/);
  assert.equal(jobNotSending("cold_apps", { appStatus: "needs_answers", appText: "Needs answers to screening questions" }), null);
});

test("12-20: jobId4 reads ?gh_jid=, workday JR-, workable, gem and breezy ids, never the row uuid", async () => {
  const { jobId4 } = await import("../src/hunt_bucket.ts");
  const id = "01a28ac4-5dbf-7017-a1c9-b9335dc63af2";
  assert.equal(jobId4({ kind: "founder", url: "https://thinkofus.org/who-we-are/careers/job-position?gh_jid=4736229006", id }), "9006");
  assert.equal(jobId4({ kind: "founder", url: "https://equinix.wd1.myworkdayjobs.com/External/job/X/Principal-Engineer_JR-165318", id }), "5318");
  assert.equal(jobId4({ kind: "founder", url: "https://apply.workable.com/usemate/j/3F13BBF5B0/", id }), "f5b0");
  assert.equal(jobId4({ kind: "founder", url: "https://competitive-range-solutions-llc.breezy.hr/p/8e06c80e9eb6-software-engineer", id }), "9eb6");
  assert.equal(jobId4({ kind: "founder", url: "https://jobs.ashbyhq.com/fresnosummit/19a07e5f-e50e-4f4d-a22d-596be105cb70", id }), "cb70");
  assert.equal(jobId4({ kind: "founder", url: "https://himalayas.app/companies/x/jobs/ios-software-engineer", id }), "3af2");
});
