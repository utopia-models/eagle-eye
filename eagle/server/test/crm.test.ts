import { resetDb, pool, token, api } from "./helpers.ts";
import { test, before, after } from "node:test";
import assert from "node:assert/strict";

const { parseConnections, parseMessages, classify, parseCsv } = await import("../src/linkedin.ts");
const { runner } = await import("../src/interview.ts");
const { tenantConfig } = await import("../src/tenant.ts");
const { nextMorning } = await import("../src/crm.ts");

// LinkedIn's real export shape: a Notes preamble, then the header row (current Connections.csv)
const CONNECTIONS = `Notes:
"When exporting your connection data, you may notice that some of the email addresses are missing. You will only see email addresses for connections who have chosen to allow their contacts to see or download their email address."

First Name,Last Name,URL,Email Address,Company,Position,Connected On
Jane,Roe,https://www.linkedin.com/in/janeroe,,"Acme, Inc.",Senior Technical Recruiter,12 Mar 2025
Sam,Lee,https://www.linkedin.com/in/samlee,,Acme,Director of Engineering,03 Jan 2024
Bob,Kim,https://www.linkedin.com/in/bobkim,bob@example.com,ACME,Software Engineer,15 Aug 2022
Cara,Diaz,https://www.linkedin.com/in/caradiaz,,George Mason University,Graduate Student,01 Sep 2023
Dan,Stone,https://www.linkedin.com/in/danstone,,Globex,Account Executive,20 May 2021
,,,,,,
LinkedIn,Member,,,,,01 Feb 2020
Nope,NoUrl,,,Initech,Analyst,01 Feb 2020
Guest,Person,https://www.linkedin.com/in/guest-profile,,Self,Engineer,01 Feb 2020
`;
const MESSAGES = `CONVERSATION ID,CONVERSATION TITLE,FROM,SENDER PROFILE URL,TO,RECIPIENT PROFILE URLS,DATE,SUBJECT,CONTENT,FOLDER,IS MESSAGE DRAFT
c1,,Bob Kim,https://www.linkedin.com/in/bobkim,Guest Person,https://www.linkedin.com/in/guest-profile,2025-10-01 14:00:00 UTC,,"Hey, long time",INBOX,No
c1,,Guest Person,https://www.linkedin.com/in/guest-profile,Bob Kim,https://www.linkedin.com/in/bobkim,2025-10-01 15:00:00 UTC,,"Good to hear from you
how is Acme?",SENT,No
c1,,Bob Kim,https://www.linkedin.com/in/bobkim,Guest Person,https://www.linkedin.com/in/guest-profile,2025-10-02 14:00:00 UTC,,Great,INBOX,No
c1,,Guest Person,https://www.linkedin.com/in/guest-profile,Bob Kim,https://www.linkedin.com/in/bobkim,2025-10-02 15:00:00 UTC,,Nice,SENT,No
c2,,Jane Roe,https://www.linkedin.com/in/janeroe,Guest Person,https://www.linkedin.com/in/guest-profile,2025-11-01 14:00:00 UTC,,We have a role,INBOX,No
c3,,Pat Out,https://www.linkedin.com/in/patout,Guest Person,https://www.linkedin.com/in/guest-profile,2025-11-02 14:00:00 UTC,,InMail hello,INBOX,No
`;

let tok: string, stub: string[][] = [];
before(async () => {
  await resetDb(); tok = await token(["*"], "guest");
  runner.run = async (bin: string, args: string[]) => { stub.push([bin, ...args]); return "ok"; };   // no test ever reaches a phone
});
after(() => pool.end());

test("parser: LinkedIn column names, preamble, quotes, junk, dates, classes", () => {
  assert.equal(parseCsv('a,"b ""q"" c\nd",e\n')[0][1], 'b "q" c\nd');
  const { people, junk } = parseConnections(CONNECTIONS, { self: { name: "Guest Person" } });
  assert.equal(junk, 3);   // (an empty line is not a row) LinkedIn Member, no URL and no email, the owner
  assert.deepEqual(people.map(p => [p.fullName, p.classification]), [["Jane Roe", "recruiter"], ["Sam Lee", "hiring_manager"], ["Bob Kim", "other"], ["Cara Diaz", "classmate"], ["Dan Stone", "other"]]);
  assert.equal(people[0].connectedOn, "2025-03-12");
  assert.equal(parseMessages(MESSAGES).length, 6);
  assert.equal(parseMessages(MESSAGES)[1].content, "Good to hear from you\nhow is Acme?");
  assert.equal(classify("Talent Acquisition Partner", ""), "recruiter");
  assert.equal(classify("VP of Sales", ""), "hiring_manager");
  assert.throws(() => parseConnections("x,y\n1,2\n"));
});

test("nextMorning is 08:00 the next day in Guest Person timezone", () => {
  assert.equal(nextMorning(new Date("2025-11-29T20:00:00Z"), "America/New_York", 8).toISOString(), "2025-11-30T13:00:00.000Z");
});

test("import -> classify -> close friend -> plan -> send rules -> inbound -> interview text (dry run, then stubbed send)", async () => {
  const imp = await api(tok, "POST", "/rest/linkedinImport", { connections: CONNECTIONS, messages: MESSAGES });
  assert.equal(imp.status, 200, JSON.stringify(imp.body));
  assert.deepEqual({ ...imp.body.data, byClassification: undefined }, { connections: 5, junk: 3, created: 6, updated: 0, fromMessages: 1, messages: 6, conversationsMatched: 2, byClassification: undefined, likelyClose: 1 });
  const again = await api(tok, "POST", "/rest/linkedinImport", { connections: CONNECTIONS, messages: MESSAGES });
  assert.equal(again.body.data.created, 0, "re-import is idempotent");
  const people = (await api(tok, "GET", "/rest/people?limit=100")).body.data.people;
  assert.equal(people.length, 6);
  assert.ok(people.every((p: any) => p.closeFriend === false), "close_friend stays false until marked");
  const bob = people.find((p: any) => p.fullName === "Bob Kim");
  assert.equal(bob.likelyClose, true); assert.equal(bob.msgsIn, 2); assert.equal(bob.msgsOut, 2);
  const jane = people.find((p: any) => p.fullName === "Jane Roe"), sam = people.find((p: any) => p.fullName === "Sam Lee");
  assert.equal((await api(tok, "GET", "/rest/people?filter=likelyClose[eq]:true,closeFriend[eq]:false")).body.data.people.length, 1);
  assert.equal((await api(tok, "PATCH", `/rest/people/${bob.id}`, { closeFriend: true })).status, 200);

  // the application, with its direct link
  const ev = await api(tok, "POST", "/rest/applicationEvents", { company: "Acme", role: "Solutions Architect", track: "solutions architect", event: "applied", jobUrl: "https://boards.greenhouse.io/acme/jobs/1" });
  assert.equal(ev.status, 200, JSON.stringify(ev.body));
  const hunt = (await api(tok, "GET", "/rest/huntItems?limit=5")).body.data.huntItems[0];
  const jobId = hunt.jobId; assert.match(jobId, /^J-\d+$/);
  await api(tok, "POST", "/rest/applicationEvents", { company: "Acme", role: "Solutions Architect", event: "emailed" });
  assert.equal((await api(tok, "GET", "/rest/huntItems?limit=5")).body.data.huntItems[0].jobId, jobId, "the job id is stable");

  // plan: friend -> referral ask; recruiter and manager -> connect + DM + cold email (skipped: unverified) + two follow-ups; every message carries the link
  const plan = (await api(tok, "POST", `/rest/jobs/${jobId}/plan`, { jobDetail: "pipeline reliability" })).body.data;
  assert.equal(plan.outreach.length, 1 + 2 * 5);
  const link = "https://boards.greenhouse.io/acme/jobs/1";
  assert.ok(plan.outreach.every((o: any) => o.message.includes(link)), "every message has the direct job link");
  const ref = plan.outreach.find((o: any) => o.kind === "referral_ask");
  assert.match(ref.message, /^Hey Bob, I just applied to Solutions Architect at Acme: https/);
  assert.ok(plan.outreach.find((o: any) => o.kind === "connect").message.length <= 200);
  const ce = plan.outreach.find((o: any) => o.kind === "cold_email" && o.person.fullName === "Jane Roe");
  assert.equal(ce.status, "skipped"); assert.match(ce.note, /no email/);
  assert.match(ref.blockedBy, /proof is empty/, "sends are blocked while the owner has not supplied Proof");
  const rep = (await api(tok, "POST", `/rest/jobs/${jobId}/plan`, {})).body.data;
  assert.equal(rep.outreach.length, plan.outreach.length, "planning twice does not duplicate");

  // send rules
  assert.equal((await api(tok, "PATCH", `/rest/outreach/${ref.id}`, { status: "sent" })).status, 422);
  tenantConfig("guest").outreach.vars.proof = "I built a pipeline that cut a weekly report from 6 hours to 20 minutes";
  assert.equal((await api(tok, "PATCH", `/rest/outreach/${ref.id}`, { status: "sent" })).status, 200);
  const dm = plan.outreach.find((o: any) => o.kind === "dm" && o.person.fullName === "Jane Roe");
  assert.equal((await api(tok, "PATCH", `/rest/outreach/${dm.id}`, { status: "sent", message: "no link here" })).status, 422);
  // email verified -> plan again -> cold email becomes queued
  await api(tok, "PATCH", `/rest/people/${jane.id}`, { email: "jane@acme.com", emailStatus: "verified" });
  const re = (await api(tok, "POST", `/rest/jobs/${jobId}/plan`, { jobDetail: "pipeline reliability" })).body.data.outreach.find((o: any) => o.kind === "cold_email" && o.person.fullName === "Jane Roe");
  assert.equal(re.status, "queued"); assert.match(re.message, /pipeline reliability/);
  assert.equal((await api(tok, "PATCH", `/rest/outreach/${re.id}`, { status: "sent" })).status, 200);
  assert.equal(sam.classification, "hiring_manager");

  // inbound: an email reply from Jane lands on the job and is read as handled=false
  const inb = await api(tok, "POST", "/rest/inbound", { channel: "email", sender: "Jane Roe <jane@acme.com>", body: "Thanks Guest, can you talk Tuesday?", providerId: "m-1" });
  assert.equal(inb.status, 201, JSON.stringify(inb.body));
  assert.equal(inb.body.data.inbound[0].jobId, jobId);
  assert.equal((await api(tok, "POST", "/rest/inbound", { channel: "email", sender: "jane@acme.com", body: "dup", providerId: "m-1" })).body.data.statuses[0], "unchanged");
  const open = (await api(tok, "GET", "/rest/inbound?handled=false")).body.data.inbound;
  assert.equal(open.length, 1); assert.equal(open[0].person.fullName, "Jane Roe"); assert.equal(open[0].job.company, "Acme");

  // the UI data: job id chip and the outreach timeline on the application row; people in Roosts
  const feed = JSON.stringify((await api(tok, "GET", "/api/feed")).body);
  assert.ok(feed.includes(`"job id","${jobId}"`) && feed.includes("Outreach and replies") && feed.includes("Referral ask · LinkedIn") && feed.includes("Reply · Email"));
  const roosts = (await api(tok, "GET", "/api/roosts")).body.rows;
  assert.ok(roosts.find((r: any) => r.name === "Bob Kim")?.person.closeFriend === true);
  assert.equal(roosts.find((r: any) => r.name === "Cara Diaz")?.person.classification, "classmate");

  // the interview hook: dry run texts nobody
  stub = [];
  const dry = await api(tok, "PATCH", `/rest/inbound/${open[0].id}?dryRun=true`, { status: "interview", interviewAt: "2025-12-02T20:00:00Z", prep: "Review the posting" });
  assert.equal(dry.status, 200, JSON.stringify(dry.body));
  assert.equal(dry.body.interviewText.dryRun, true); assert.equal(dry.body.interviewText.sent, false);
  assert.match(dry.body.interviewText.body, /Interview: Acme, Solutions Architect\nWhen: Tue, Dec 2, 3:00 PM EST\nPrep: Review the posting/);
  assert.deepEqual(dry.body.interviewText.command.slice(0, 4), ["phone", "--device", "horus", "text"]);
  assert.equal(dry.body.interviewText.to, "+15555550123");
  assert.equal(stub.length, 0, "dry run never runs the phone");
  // the same change on an outreach row, stubbed sender: one text, then never again for this job
  const o2 = await api(tok, "PATCH", `/rest/outreach/${re.id}`, { status: "interview", interviewAt: "2025-12-02T20:00:00Z" });
  assert.equal(o2.body.interviewText.sent, true);
  assert.deepEqual(stub[0].slice(0, 5), ["phone", "--device", "horus", "text", "+15555550123"]);
  const o3 = await api(tok, "PATCH", `/rest/outreach/${ref.id}`, { status: "interview" });
  assert.equal(o3.body.interviewText, undefined, "the first interview only"); assert.equal(stub.length, 1);
  // handled
  assert.equal((await api(tok, "PATCH", `/rest/inbound/${open[0].id}`, { handled: true })).body.data.inbound.handled, true);
  assert.equal((await api(tok, "GET", "/rest/inbound?handled=false")).body.data.inbound.length, 0);
  const tl = (await api(tok, "GET", `/rest/jobs/${jobId}`)).body.data;
  assert.ok(tl.events.some((e: any) => e.type === "inbound") && tl.events.some((e: any) => e.kind === "referral_ask"));
});

test("tenant isolation: another workspace sees none of it", async () => {
  const t = await token(["*"], "owner");
  assert.equal((await api(t, "GET", "/rest/inbound")).body.data.inbound.length, 0);
  assert.equal((await api(t, "GET", "/rest/outreach")).body.data.outreach.length, 0);
});
