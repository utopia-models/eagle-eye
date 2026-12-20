// Plan Task 16 (design 7.9, Part of #2486): the Eagle Eye account page reads the person from Twenty. Isolated: a fake Twenty
// (setTwentySource), no profile YAML, no ledger of the real fleet, no database. Read-only: the fake source has no write path.
import { mkdtempSync, writeFileSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const profiles = mkdtempSync(join(tmpdir(), "t16-profiles-"));
writeFileSync(join(profiles, "ghost.yaml"), "id: ghost\nname: Ghost Profile\nmode: autopilot\nlabel: Client\n");
process.env.FLEET_CONTACTS_PROFILES = profiles;                                       // a profile that must never be read
process.env.CONTACTS_HOLD_DIRECTORY = join(profiles, "none.json");
process.env.FLEET_LEDGER_DB = "t16_no_ledger";
process.env.TWENTY_INFISICAL = "0";
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { setTwentySource, accounts, timeline, hiddenDuplicates, type Source } from "../src/twenty_read.ts";
import { accountCrm, accountPage, accountTimeline } from "../src/account_crm.ts";
import { attachCrm, type AccountRow as PageRow } from "../src/accounts.ts";
import { parseConnectors, channelHistory, sinceLabel } from "../src/channel_history.ts";

const MOHAMED = "9c7b8843-f6a7-4be9-9b7e-f1b6debb799c", YUSUF = "c889610d-979d-4b49-93e7-1b2071e9fc64", NEW = "0f0f0f0f-0000-4000-8000-000000000001";
const person = (id: string, first: string, last: string, o: any = {}) => ({ id, name: { firstName: first, lastName: last }, deletedAt: null, lane: "ACCOUNT", autopilot: false,
  emails: { primaryEmail: "", additionalEmails: [] }, phones: { primaryPhoneNumber: "", primaryPhoneCallingCode: "", additionalPhones: [] }, ...o });
const PEOPLE = [
  person(MOHAMED, "Mohamed", "Talat", { accountType: "CLIENT", relationship: "CLIENT", lifecycleStage: "CUSTOMER", stageSince: "2026-11-01T00:00:00Z", lastInteractionAt: "2026-12-10T10:00:00Z",
    lastInteractionChannel: "upwork", openAsks: 2, oldestUnansweredAt: "2026-12-09T09:00:00Z", moduleUrl: "https://mohamed.example/", connectionStrength: "STRONG",
    phones: { primaryPhoneNumber: "2012345678", primaryPhoneCallingCode: "+20", additionalPhones: [] }, autopilot: true, autopilotScope: { classes: "standard", channels: ["upwork"] } }),
  person(YUSUF, "Yusuf", "Zayan", { accountType: "FRIEND", lifecycleStage: "KNOWN" }),                                   // clock and stage fields not written yet: all null
  person(NEW, "New", "Person", { accountType: "FAMILY" }),
];
const ev = (id: string, personId: string, o: any) => ({ id, personId, deletedAt: null, channel: "upwork", direction: "IN", kind: "MESSAGE", body: "hello " + id, sentAt: "2026-12-01T00:00:00Z", meta: {}, ...o });
const EVENTS = [
  ev("e1", MOHAMED, { sentAt: "2026-12-01T10:00:00Z", body: "first copy" }),
  ev("e2", MOHAMED, { sentAt: "2026-12-01T10:00:00Z", body: "first copy", meta: { legacy: true, legacy_dup_of: "fm:e1" } }),            // a duplicate legacy copy: hidden
  ev("e3", MOHAMED, { sentAt: "2026-12-05T10:00:00Z", direction: "OUT", kind: "MODULE_SEND", channel: "email", body: "module" }),
  ev("e4", MOHAMED, { sentAt: "2026-12-08T10:00:00Z", kind: "CALL", channel: "call", body: "" }),
  ev("p1", MOHAMED, { kind: "PAYMENT", channel: "payment", sentAt: "2026-11-20T00:00:00Z", meta: { class: "earned", amount_cents: 20000, refunded_cents: 500 } }),
  ev("p2", MOHAMED, { kind: "PAYMENT", channel: "payment", sentAt: "2026-11-21T00:00:00Z", meta: { class: "loan", amount_cents: 99999 } }),   // a loan is never paid
  ev("y1", YUSUF, { sentAt: "2026-12-02T00:00:00Z" }),
];
const calls: { plural: string; q: Record<string, string> }[] = [];
const fake: Source = async (plural, q) => {
  calls.push({ plural, q });
  if (plural === "people") return { rows: PEOPLE.filter(p => q.filter === "lane[eq]:ACCOUNT" && p.lane === "ACCOUNT"), next: null };
  if (plural === "chatMessages") {
    const m = /personId\[eq\]:"([^"]+)"/.exec(q.filter ?? "");
    let rows = EVENTS.filter(e => (m ? e.personId === m[1] : true) && (!/kind\[eq\]:PAYMENT/.test(q.filter ?? "") || e.kind === "PAYMENT"));
    if (/sentAt\[DescNullsLast\]/.test(q.order_by ?? "")) rows = [...rows].sort((a, b) => b.sentAt.localeCompare(a.sentAt));
    return { rows, next: null };
  }
  throw new Error("unexpected " + plural);
};
before(() => setTwentySource(fake));
after(() => setTwentySource());

test("test_account_page_rows_come_from_twenty", async () => {
  const rows = await accounts();
  assert.deepEqual(rows.map(r => r.name), ["Mohamed Talat", "New Person", "Yusuf Zayan"]);
  const m = rows.find(r => r.personId === MOHAMED)!;
  assert.deepEqual({ lane: m.lane, accountType: m.accountType, lifecycleStage: m.lifecycleStage, stageSince: m.stageSince, lastInteractionAt: m.lastInteractionAt,
    lastInteractionChannel: m.lastInteractionChannel, openAsks: m.openAsks, oldestUnansweredAt: m.oldestUnansweredAt, moduleUrl: m.moduleUrl, paidCents: m.paidCents, connectionStrength: m.connectionStrength },
    { lane: "account", accountType: "client", lifecycleStage: "customer", stageSince: "2026-11-01T00:00:00Z", lastInteractionAt: "2026-12-10T10:00:00Z", lastInteractionChannel: "upwork",
      openAsks: 2, oldestUnansweredAt: "2026-12-09T09:00:00Z", moduleUrl: "https://mohamed.example/", paidCents: 19500, connectionStrength: "strong" });   // 20000 - 500 refunded; the loan never counts
  const y = rows.find(r => r.personId === YUSUF)!;
  assert.deepEqual([y.stageSince, y.lastInteractionAt, y.openAsks, y.oldestUnansweredAt, y.moduleUrl, y.connectionStrength, y.paidCents], [null, null, null, null, null, null, 0]);   // Task 11 / 21 fill these later: null, never a guess

  const crm = await accountCrm({ noLedger: true, directoryFile: join(profiles, "none.json") });
  assert.deepEqual(crm.rows.map(r => r.contact).sort(), [MOHAMED, NEW, YUSUF].sort());
  const cm = crm.rows.find(r => r.contact === MOHAMED)!;
  assert.equal((cm as any).mode, undefined);                                 // fleet#17532 T8: mode is deleted
  assert.equal(crm.rows.find(r => r.contact === YUSUF)!.mode, "copilot");
  assert.deepEqual([cm.accountType, cm.lifecycleStage, cm.openAsks, cm.moduleUrl, cm.paidCents, cm.lastInteractionChannel], ["client", "customer", 2, "https://mohamed.example/", 19500, "upwork"]);
  assert.equal(cm.money?.paid, 195);
  assert.equal(crm.system.sources.twenty, "ok");
  assert.equal(crm.system.accounts, 3);

  // the page row: kind comes from Twenty (relationship CLIENT), not from the old accounts.kind cache; a Twenty person with no Eagle row gets a row of its own
  const eagle = [{ id: "acc-1", kind: "account", name: "Mohamed Talat", company: null, type: "friend", origin: "upwork", status: "friend", next: null, last: null, itemId: null, accountId: "acc-1",
    twentyId: MOHAMED, relationship: "friend", view: "accounts", deals: [] }] as unknown as PageRow[];
  const out = attachCrm(eagle, crm);
  const row = out.find(r => r.twentyId === MOHAMED)!;
  assert.equal(row.type, "client"); assert.equal(row.relationship, "client"); assert.equal((row as any).mode, undefined);
  assert.ok(out.some(r => r.twentyId === YUSUF && r.id === "contact:" + YUSUF), "an account person Eagle has no row for still shows");
  assert.ok(!out.some(r => r.name === "Ghost Profile"));
});

test("test_no_profile_yaml_read", async () => {
  for (const f of readdirSync(new URL("../src", import.meta.url))) {
    const t = readFileSync(new URL("../src/" + f, import.meta.url), "utf8");
    assert.ok(!/readProfiles|parseProfile|profileModes|\/var\/lib\/fleet-contacts\/profiles|FLEET_CONTACTS_PROFILES|control\/contacts\/profiles/.test(t), `${f} still reads the profile YAML directory`);
  }
  const crm = await accountCrm({ noLedger: true, directoryFile: join(profiles, "none.json") });
  assert.ok(!crm.rows.some(r => r.contact === "ghost" || r.name === "Ghost Profile"), "the profile in the directory is never read");
});

test("timeline: newest first, kinds shown, legacy duplicate copies hidden by default", async () => {
  const t = await timeline(MOHAMED, 10);
  assert.deepEqual(t.map(e => e.id), ["e4", "e3", "e1", "p2", "p1"]);
  assert.ok(!t.some(e => e.id === "e2"), "the duplicate copy is hidden");
  assert.deepEqual(t.slice(0, 3).map(e => e.kind), ["call", "module_send", "message"]);
  assert.ok((await timeline(MOHAMED, 10, { showDup: true })).some(e => e.id === "e2"));
  assert.equal(await hiddenDuplicates(MOHAMED), 1);
  assert.equal((await timeline(MOHAMED, 2)).length, 2);
  const legacy = await accountTimeline(MOHAMED);                               // the shape the mobile app reads: oldest first, no message body
  assert.ok(legacy.length >= 3 && Date.parse(legacy[0].at) <= Date.parse(legacy.at(-1)!.at));
  assert.ok(!JSON.stringify(legacy).includes("hello"));
});

test("test_history_from_shown", async () => {
  assert.equal(sinceLabel("2026-11-28"), "since 11-28");
  const rows = parseConnectors(`- channel: whatsapp\n  name: whatsapp-719\n  history_from: 2026-11-28\n  expected: true\n  note: "x: y"\n\n- channel: linkedin\n  name: linkedin\n  history_from: null\n  expected: false\n`);
  assert.deepEqual(rows.map(r => [r.name, r.from, r.since, r.expected]), [["whatsapp-719", "2026-11-28", "since 11-28", true], ["linkedin", null, "history start not known yet", false]]);
  const real = channelHistory();                                               // the real registry inbound/crm/connectors.yaml
  assert.ok(real.length >= 15, "the registry is read");
  assert.match(real.find(r => r.name === "whatsapp-719")!.since, /^since \d\d-\d\d$/);
  const page = await accountPage(MOHAMED, { q: async () => [] });
  assert.deepEqual(page.history.map(h => h.name), real.map(h => h.name));       // every connector shows its own start date on the page payload
});

test("test_agent_activity_section_reads_account_events_separately", async () => {
  const sql: string[] = [];
  const q = async (s: string, a: unknown[]) => { sql.push(s); return [{ at: "2026-12-09T01:00:00Z", kind: "contact_draft", payload: {} }, { at: "2026-12-09T00:00:00Z", kind: "contact_enrolled", payload: { by: "eagle" } }]; };   // the query orders newest first };
  const page = await accountPage(MOHAMED, { q });
  assert.ok(sql.length === 1 && /fleet\.account_events/.test(sql[0]) && !/fleet\.message/.test(sql[0]), "the activity is the account_events view only");
  assert.deepEqual(page.activity.map(a => a.what), ["Draft written", "Enrolled"]);                                // newest first, own section
  assert.ok(page.timeline.length > 0 && page.timeline.every(e => !["Draft written", "Enrolled"].includes(e.what)), "operational log lines are not in the account timeline");
  assert.ok(page.timeline.every(e => e.id.startsWith("e") || e.id.startsWith("p")), "the timeline rows are Twenty Event rows");
  const none = await accountPage(MOHAMED, { q: async () => { throw new Error("ledger down"); } });
  assert.deepEqual(none.activity, []); assert.equal(none.activityError, "ledger down");                       // an unreadable log is said, never an empty-looking success
});

test("Twenty unreadable: the page payload says so (timelineError), never an empty-looking success or a 500", async () => {
  setTwentySource(async () => { throw new Error("twenty /rest/chatMessages 500"); });
  try {
    const page = await accountPage(MOHAMED, { q: async () => [] });
    assert.deepEqual(page.timeline, []); assert.match(String(page.timelineError), /500/);
    assert.deepEqual(await accountTimeline(MOHAMED), []);
    const crm = await accountCrm({ noLedger: true, directoryFile: join(profiles, "none.json") });
    assert.equal(crm.system.sources.twenty, "missing"); assert.equal(crm.rows.length, 0);
  } finally { setTwentySource(fake); }
});

test("the Twenty base comes from deploy.json when the unit sets no TWENTY_URL (Ra has no Twenty on 127.0.0.1)", async () => {
  const { twentyUrl } = await import("../src/twenty_deals.ts");
  const had = process.env.TWENTY_URL; delete process.env.TWENTY_URL;
  try { assert.match(twentyUrl(), /^http:\/\/100\.\d+\.\d+\.\d+:3020$/); } finally { if (had) process.env.TWENTY_URL = had; }
});
