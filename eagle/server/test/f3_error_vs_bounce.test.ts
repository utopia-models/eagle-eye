// F3 (accounts one record, design 7.7): `fu_2` failed on a missing workspace token and the cadence treated it as a bounce, never retried.
// Our own failure is `error` (retried 5 min, 1 h, 6 h; the third is `error_final` with ONE alert per error class); only `bounced` stops.
import { resetDb, pool, token, api, asOwner, item } from "./helpers.ts";
import { test, before, after } from "node:test";
import assert from "node:assert/strict";

const { planAll, stopReason, recordSendError, RETRY_DELAYS_S, errorClass, staleRetries, alertBin, notifyAlert } = await import("../src/followups.ts");

let tok: string;
before(async () => { await resetDb(); tok = await token(); });
after(() => pool.end());

const fund = (n: number) => item({ leadSource: "sprint", externalId: `f3:${n}`, target: `F3Co${n}`, signal: "seed", upwork: undefined,
  funding: { kind: "launch", round: "seed", announcedOn: "2026-11-20", sourceUrl: "https://x.test" } });
async function planned(n: number) {
  const it = (await api(tok, "POST", "/rest/leads?upsert=true", fund(n))).body.data.createLead;
  const h = await api(tok, "POST", "/rest/touches?upsert=true", { itemId: it.id, channel: "email", status: "sent", step: "offer", sentAt: new Date().toISOString(), providerId: `f3-${n}`, threadId: `th-f3-${n}`, details: {} });
  assert.equal(h.status, 201, JSON.stringify(h.body));
  await asOwner(tx => planAll(tx));
  const id = (await asOwner(async tx => (await tx.query("select id from touches where item_id = $1 and step = 'fu_2'", [it.id])).rows[0].id)) as string;
  return { item: it.id as string, fu2: id };
}
const row = (id: string) => asOwner(async tx => (await tx.query("select status, details from touches where id = $1", [id])).rows[0]);
const MISSING = "followups.py exit 1: no API token for workspace owner (/path/to/hunt-send/owner.token)";

test("(a) a send error is `error`, the cadence stays go, and a retry is due in 5 minutes", async () => {
  const { fu2 } = await planned(1);
  const now = new Date("2026-12-11T12:00:00Z");
  const r = await asOwner(tx => recordSendError(tx, fu2, MISSING, now));
  assert.equal(r!.final, false);
  assert.equal(r!.retryAt!.getTime() - now.getTime(), 300_000);
  assert.deepEqual(RETRY_DELAYS_S, [300, 3600, 21600]);
  const t = await row(fu2);
  assert.equal(t.status, "error");
  assert.equal(t.details.error_class, "missing-token");
  assert.equal(await asOwner(tx => stopReason(tx, fu2)), null, "an error is not a bounce: the cadence still goes");
});

test("(b) a bounced touch on the item stops the cadence with \"bounce\"", async () => {
  const { item: it, fu2 } = await planned(2);
  await asOwner(tx => tx.query("update touches set status = 'bounced' where item_id = $1 and step = 'offer'", [it]));
  assert.equal(await asOwner(tx => stopReason(tx, fu2)), "bounce");
});

test("(b2) an error_final head does not read as a bounce", async () => {
  const { item: it, fu2 } = await planned(3);
  await asOwner(tx => tx.query("update touches set status = 'error_final' where item_id = $1 and step = 'offer'", [it]));
  assert.equal(await asOwner(tx => stopReason(tx, fu2)), null);
});

test("(c) the original failure plus three failed retries (5 min, 1 h, 6 h) end error_final and write ONE alert row per error class", async () => {
  const a = await planned(4), b = await planned(5);
  const t0 = new Date("2026-12-11T12:00:00Z");
  const r1 = await asOwner(tx => recordSendError(tx, a.fu2, MISSING, t0));
  const r2 = await asOwner(tx => recordSendError(tx, a.fu2, MISSING, t0));
  assert.deepEqual([r1!.retryAt!.getTime() - t0.getTime(), r2!.retryAt!.getTime() - t0.getTime()], [300_000, 3_600_000]);
  const r3 = await asOwner(tx => recordSendError(tx, a.fu2, MISSING, t0));
  assert.equal(r3!.retryAt!.getTime() - t0.getTime(), 21_600_000);
  assert.equal(r3!.final, false);
  const r4 = await asOwner(tx => recordSendError(tx, a.fu2, MISSING, t0));
  assert.equal(r4!.final, true);
  assert.equal((await row(a.fu2)).status, "error_final");
  for (let i = 0; i < 4; i++) await asOwner(tx => recordSendError(tx, b.fu2, MISSING, t0));
  const alerts = await asOwner(async tx => (await tx.query("select class, count from send_alerts")).rows);
  assert.deepEqual(alerts.map(x => [x.class, x.count]), [["missing-token", 2]], "two touches, one class, one alert row");
  assert.equal((await asOwner(async tx => (await tx.query("select count(*)::int n from events where type = 'touch.error_final'")).rows[0])).n, 2);
});

test("error classes and the stale-retry scan", async () => {
  assert.equal(errorClass("spawn ETIMEDOUT"), "timeout");
  assert.equal(errorClass("something odd"), "other");
  const { fu2 } = await planned(6);
  await asOwner(tx => recordSendError(tx, fu2, "boom", new Date(Date.now() - 3_600_000)));   // retry was due an hour ago
  assert.ok((await asOwner(tx => staleRetries(tx))).some(t => t.id === fu2));
  await asOwner(tx => tx.query("update touches set details = details - 'retry_at' where id = $1", [fu2]));   // a legacy row has no retry_at
  assert.ok(!(await asOwner(tx => staleRetries(tx))).some(t => t.id === fu2));
});

test("the migration maps `failed` to `error` and the old value is no longer allowed", async () => {
  const { fu2 } = await planned(7);
  await assert.rejects(asOwner(tx => tx.query("update touches set status = 'failed' where id = $1", [fu2])));
});

// D2 (Task 4 review): the alert had no command to run (EAGLE_ALERT_CMD was never set), and design 7.7 wants a send_error event on the timeline.
test("a send_error event lands at the FIRST failure, with attempt and final flags", async () => {
  const { item: it, fu2 } = await planned(8);
  await asOwner(tx => recordSendError(tx, fu2, MISSING, new Date()));
  const ev = await asOwner(async tx => (await tx.query("select data from events where item_id = $1 and type = 'send_error'", [it])).rows);
  assert.equal(ev.length, 1);
  assert.deepEqual([ev[0].data.kind, ev[0].data.attempt, ev[0].data.final, ev[0].data.error_class], ["send_error", 1, false, "missing-token"]);
});

test("the alert command defaults to the repo's fleet-notify.sh and runs `<mode> <title> <body-file>` (stub, nothing is filed)", async () => {
  const saved = process.env.EAGLE_ALERT_CMD, savedRepo = process.env.FLEET_REPO;
  try {
    delete process.env.EAGLE_ALERT_CMD; delete process.env.FLEET_REPO;
    assert.equal(alertBin(), "/opt/eagle-eye/lib/_infra/scripts/fleet-notify.sh");
    process.env.FLEET_REPO = "/x/repo";
    assert.equal(alertBin(), "/x/repo/lib/_infra/scripts/fleet-notify.sh");
    process.env.EAGLE_ALERT_CMD = "off";
    assert.equal(alertBin(), null);
    assert.equal(await notifyAlert("--alert", "t", "b"), false);
    const { mkdtempSync, writeFileSync, readFileSync } = await import("node:fs");
    const dir = mkdtempSync("/var/tmp/alert-stub-"), stub = `${dir}/stub.sh`, log = `${dir}/log`;
    writeFileSync(stub, `printf '%s|%s|' "$1" "$2" > ${log}; cat "$3" >> ${log}\n`);
    process.env.EAGLE_ALERT_CMD = stub;
    assert.equal(await notifyAlert("--alert", "eagle-send-error:missing-token", "body text"), true);
    assert.equal(readFileSync(log, "utf8"), "--alert|eagle-send-error:missing-token|body text");
    assert.equal(await notifyAlert("--resolve", "eagle-send-error:missing-token", "clear"), true);
    assert.equal(readFileSync(log, "utf8"), "--resolve|eagle-send-error:missing-token|clear");
  } finally {
    if (saved === undefined) delete process.env.EAGLE_ALERT_CMD; else process.env.EAGLE_ALERT_CMD = saved;
    if (savedRepo === undefined) delete process.env.FLEET_REPO; else process.env.FLEET_REPO = savedRepo;
  }
});
