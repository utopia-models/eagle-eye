// Follow-ups: the email steps of THE contact cadence (send/cadence.json; the owner's cards 12-10 ~20:25 Cairo, UTO-12691: 3 emails plus
// 2 LinkedIn touches over 7 days, then stop). The first email is the lane's head; fu_1 (day 3) and fu_2 (day 7, the last note) follow
// in its thread, each adding something NEW, never "just bumping". (Superseded: the 11-21 card's days 3, 7 and 14.) Structure copied from lemlist's "added value" sequence
// (https://www.lemlist.com/blog/cold-email-follow-up: "Email 1: ...helped a competitor solve the same issue. Email 2: Include
// a quick video explaining how you'd deal with it. ... Email 4: Send a case study of how you solved it for a similar
// company.") with lemlist's rule "Add new value with each email" (https://www.lemlist.com/blog/how-many-cold-email-follow-ups)
// and the last step framed as the break-up (https://www.lemlist.com/blog/cold-email-sequence step 14).
//
// Here: pg-boss schedules them. `followup-scan` (every 5 min) finds each prospect's first sent email (the head of its thread),
// writes the three touches (step fu_1|fu_2|fu_3, status queued, due_at) and one `followup-send` job per touch with
// startAfter = due_at. The job re-checks the stop rule, then runs send/followups.py, which has the backend agent write the
// follow-up through the copy gate in the owner's voice and sends it in-thread from owner@ (dryrun workspace: agent@ only).
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { PgBoss } from "pg-boss";
import { asOwner, type Tx } from "./db.ts";
import { OWNER } from "./owner.ts";

type CadenceTouch = { step: string; day: number; channel: "email" | "linkedin"; adds?: string; note?: string };
/** THE cadence (send/cadence.json): one file, read here and by send/hunt_send.py. */
// A public clone or self-host image has no send/ folder (private): no cadence file means no follow-ups, never a crash at start (UTO-19885).
export const CADENCE = (() => { try { return JSON.parse(readFileSync(new URL("../send/cadence.json", import.meta.url), "utf8")); } catch { return { days: 0, touches: [] }; } })() as { days: number; touches: CadenceTouch[] };
/** The in-thread email follow-ups: every cadence email after the head (fu_1 day 3 adds a fix, fu_2 day 7 adds the clip, last note). */
export const FOLLOWUPS = CADENCE.touches.filter(t => t.channel === "email" && t.day > 0).map(t => ({ step: t.step, day: t.day, adds: t.adds ?? "fix" }));
export type FollowupStep = string;

const DAY = 86_400_000;
const LIVE_REPLY = ["none", "opened", "watched"];   // reply_status values that still allow a follow-up

/** The three touches for a head email sent at `sentAt`. A step already overdue at `now` is cancelled when a LATER step is
 *  also overdue (a backfill never fires two follow-ups at once); the latest overdue one runs now. */
export function planFollowups(sentAt: Date, now: Date) {
  const plan = FOLLOWUPS.map(f => ({ ...f, dueAt: new Date(sentAt.getTime() + f.day * DAY), status: "queued" as "queued" | "cancelled", reason: null as string | null }));
  const overdue = plan.filter(p => p.dueAt <= now);
  for (const p of overdue.slice(0, -1)) { p.status = "cancelled"; p.reason = "overdue when scheduled; a later follow-up was also due"; }
  return plan;
}

/** Why a follow-up must not go (null = go). Any reply (incl. unsubscribe) on any lane from the same person or company (lead_replies,
 *  migration 0058), a real bounce (`touches.status = 'bounced'`, set from the provider's DSN), or a later stage stops it. */
export async function stopReason(tx: Tx, touchId: string): Promise<string | null> {
  const r = (await tx.query(`
    select t.status, t.item_id, t.workspace_id, i.reply_status, i.lead_source, i.stage, i.deleted_at,
           (select count(*) from lead_replies(t.workspace_id, t.item_id))::int as replies,
           (select string_agg(distinct coalesce(p.outcome, 'unclassified'), ',') from lead_replies(t.workspace_id, t.item_id) p) as outcomes,
           (select count(*) from touches x where x.item_id = t.item_id and x.channel = 'email' and x.status = 'bounced')::int as bounced
    from touches t join leads i on i.id = t.item_id where t.id = $1`, [touchId])).rows[0];
  if (!r) return "touch not found";
  if (r.status !== "queued" && r.status !== "error") return `touch is ${r.status}`;   // `error` = our failure, a retry is pending (7.7)
  if (r.deleted_at) return "item deleted";
  if (r.lead_source === "investor") return "investor sends are held (the owner 11-21)";
  if (r.bounced) return "bounce";   // only the provider's word stops the cadence; our own error never does (7.7)
  if (r.replies) return `reply received (${r.outcomes || "unclassified"})`;
  if (!LIVE_REPLY.includes(r.reply_status)) return `reply status ${r.reply_status}`;
  if (["converted", "passed"].includes(r.stage)) return `stage ${r.stage}`;
  return null;
}

/** Heads with no follow-ups yet -> the cadence's email follow-ups each. Returns how many prospects were planned. */
export async function planAll(tx: Tx, now = new Date()) {
  const heads = (await tx.query(`
    select distinct on (t.item_id) t.workspace_id, t.item_id, t.one_shot_id, t.sent_at, t.thread_id, t.id as head_id, (w.slug <> $2) as dry_run
    from touches t join leads i on i.id = t.item_id join workspaces w on w.id = t.workspace_id
    where t.channel = 'email' and t.status = 'sent' and t.thread_id is not null and coalesce(t.step, '') not like 'fu\\_%'
      and coalesce(t.details->>'via', '') <> 'google'   -- a Connect Google campaign carries its own follow-ups (google_connect.ts)
      and i.deleted_at is null and i.lead_source <> 'investor' and i.reply_status = any($1) and i.stage not in ('converted','passed')
      and not exists (select 1 from touches f where f.item_id = t.item_id and f.step like 'fu\\_%')
      and not exists (select 1 from lead_replies(t.workspace_id, t.item_id))
    order by t.item_id, t.sent_at`, [LIVE_REPLY, OWNER])).rows;
  for (const h of heads) {
    for (const p of planFollowups(new Date(h.sent_at), now)) {
      await tx.query(`insert into touches (workspace_id, item_id, one_shot_id, channel, status, step, sent_at, due_at, provider_id, thread_id, details)
        values ($1, $2, $3, 'email', $4, $5, now(), $6, $7, $8, $9) on conflict (workspace_id, channel, provider_id) do nothing`,
        [h.workspace_id, h.item_id, h.one_shot_id, p.status, p.step, p.dueAt, `fu:${h.item_id}:${p.step}`, h.thread_id,
         JSON.stringify({ runner: "boss", day: p.day, adds: p.adds, head: h.head_id, dry_run: !!h.dry_run, ...(p.reason ? { reason: p.reason } : {}) })]);
      await tx.query(`insert into events (workspace_id, item_id, type, actor, data) values ($1, $2, $3, $4, $5)`,
        [h.workspace_id, h.item_id, p.status === "queued" ? "touch.queued" : "touch.cancelled", JSON.stringify({ source: "SYSTEM", name: "followup-scan" }),
         JSON.stringify({ step: p.step, due_at: p.dueAt, adds: p.adds })]);
    }
  }
  return heads.length;
}

/** Email slots left for the touch's workspace now (send_limits per mailbox x mailboxes, minus touches sent in the last 24 h / 7 d);
 *  null = no limit row. */
export async function slotsLeft(tx: Tx, touchId: string): Promise<number | null> {
  const r = (await tx.query(`select send_slots_left(t.workspace_id, t.channel) as n from touches t where t.id = $1`, [touchId])).rows[0];
  return r?.n ?? null;
}

/** Queued fu touches with no job yet (details.job_id unset). */
export async function unscheduled(tx: Tx) {
  return (await tx.query(`select t.id, t.due_at, w.slug from touches t join workspaces w on w.id = t.workspace_id
    where t.status = 'queued' and t.step like 'fu\\_%' and not (t.details ? 'job_id') order by t.due_at`)).rows as { id: string; due_at: Date; slug: string }[];
}

/** `error` touches (a retry pending, details.retry_at set) whose retry time is 15+ minutes past. Legacy rows carry no retry_at and are never retried. */
export async function staleRetries(tx: Tx) {
  return (await tx.query(`select t.id, w.slug, coalesce((t.details->>'attempt')::int, 0) as attempt from touches t join workspaces w on w.id = t.workspace_id
    where t.status = 'error' and t.step like 'fu\\_%' and t.details ? 'retry_at' and (t.details->>'retry_at')::timestamptz < now() - interval '15 minutes'`)).rows as { id: string; slug: string; attempt: number }[];
}

const SENDER = fileURLToPath(new URL("../send/followups.py", import.meta.url));

/** Runs send/followups.py for one touch; resolves with its stdout, rejects on a non-zero exit. It runs in its own transient
 *  systemd unit (900M, like hunt-send.service): the model CLI it starts does not fit the server's 320M cgroup (the first live
 *  run was oom-killed together with the server, 2026-11-21 18:15). FOLLOWUP_SCOPE=0 (tests, no systemd) runs it directly. */
export function runSender(ws: string, touchId: string, bin = process.env.FOLLOWUP_SENDER || SENDER): Promise<string> {
  const argv = ["python3", bin, "send", "--ws", ws, "--touch", touchId];
  const [cmd, ...args] = process.env.FOLLOWUP_SCOPE === "0" ? argv
    : ["systemd-run", "--user", "--wait", "--pipe", "--collect", "--quiet", "-p", "MemoryMax=900M", `--unit=followup-${touchId.slice(-12)}-${Date.now() % 1e6}`, ...argv];
  return new Promise((res, rej) => {
    const p = spawn(cmd, args, { stdio: ["ignore", "pipe", "pipe"], timeout: 15 * 60_000 });
    let out = "", err = "";
    p.stdout.on("data", d => out += d);
    p.stderr.on("data", d => err += d);
    p.on("close", code => code === 0 ? res(out) : rej(new Error(`followups.py exit ${code}: ${(err || out).slice(-400)}`)));
  });
}

type SendJob = { ws: string; touchId: string };
/** F3 (design 7.7): our own send failure retries after 5 minutes, 1 hour, 6 hours; the FOURTH failure (first send plus these three retries) is `error_final`. */
export const RETRY_DELAYS_S = [300, 3600, 21_600];
/** The error class an alert is keyed on: a configuration error (missing token) is ONE alert for the class, not one per touch. */
export function errorClass(msg: string): string {
  if (/no API token/i.test(msg)) return "missing-token";
  if (/ETIMEDOUT|timed? ?out|ECONNRESET|ECONNREFUSED/i.test(msg)) return "timeout";
  if (/exit 137|oom|killed/i.test(msg)) return "oom";
  if (/copy gate refused/i.test(msg)) return "copy-gate";
  if (/google mint failed|invalid_grant|401|403/i.test(msg)) return "auth";
  return "other";
}
/** The notifier eagle-server runs: the repo's fleet-notify.sh under FLEET_REPO (default /opt/eagle-eye, where eagle-server.service runs from on Ra).
 *  EAGLE_ALERT_CMD overrides it (tests point it at a stub; "off" disables). */
export function alertBin(): string | null {
  const o = process.env.EAGLE_ALERT_CMD;
  if (o === "off") return null;
  return o || `${process.env.FLEET_REPO ?? "/opt/eagle-eye"}/lib/_infra/scripts/fleet-notify.sh`;
}
/** Runs `fleet-notify.sh --alert|--resolve <title> <file>` (upsert by title, as inbound_health.py does). */
export async function notifyAlert(mode: "--alert" | "--resolve", title: string, body: string): Promise<boolean> {
  const bin = alertBin();
  if (!bin) return false;
  const { execFile } = await import("node:child_process");
  const { mkdtempSync, writeFileSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const f = `${mkdtempSync(`${tmpdir()}/eagle-alert-`)}/body.md`;
  writeFileSync(f, body);
  return new Promise(res => execFile("bash", [bin, mode, title, f], { timeout: 240_000 }, err => res(!err)));
}
/** Records one failed send attempt: the touch becomes `error` (retry pending) with details.attempt, or `error_final` after the third,
 *  which also upserts the class alert (send_alerts) and writes a touch.error_final event. Returns the next retry time (null = final). */
export async function recordSendError(tx: Tx, touchId: string, message: string, now = new Date()) {
  const t = (await tx.query(`select workspace_id, item_id, coalesce((details->>'attempt')::int, 0) as attempt from touches where id = $1 and status in ('queued','error') for update`, [touchId])).rows[0];
  if (!t) return null;
  const attempt = t.attempt + 1, cls = errorClass(message), final = attempt > RETRY_DELAYS_S.length;
  const retryAt = final ? null : new Date(now.getTime() + RETRY_DELAYS_S[attempt - 1] * 1000);
  await tx.query(`update touches set status = $2, details = details || $3::jsonb where id = $1`,
    [touchId, final ? "error_final" : "error", JSON.stringify({ attempt, error: message.slice(0, 400), error_class: cls, retry_at: retryAt })]);
  // design 7.7: a send_error event on the timeline at every failure (the first one included), not only the last
  await tx.query(`insert into events (workspace_id, item_id, type, actor, data) values ($1, $2, 'send_error', $3, $4)`,
    [t.workspace_id, t.item_id, JSON.stringify({ source: "SYSTEM", name: "followup-send" }),
     JSON.stringify({ kind: "send_error", touch: touchId, attempt, final, error_class: cls, error: message.slice(0, 400), retry_at: retryAt })]);
  if (final) {
    await tx.query(`insert into send_alerts (class, workspace_id, last_touch, message) values ($1, $2, $3, $4)
      on conflict (class) do update set last_at = now(), count = send_alerts.count + 1, last_touch = excluded.last_touch, message = excluded.message, cleared_at = null`,
      [cls, t.workspace_id, touchId, message.slice(0, 400)]);
    await tx.query(`insert into events (workspace_id, item_id, type, actor, data) values ($1, $2, 'touch.error_final', $3, $4)`,
      [t.workspace_id, t.item_id, JSON.stringify({ source: "SYSTEM", name: "followup-send" }), JSON.stringify({ touch: touchId, error_class: cls, error: message.slice(0, 400) })]);
  }
  return { attempt, final, retryAt, errorClass: cls };
}
/** A send succeeded: the open alerts of every class clear (a configuration error is fixed when any send gets through). */
export async function clearSendAlerts(tx: Tx) {
  return (await tx.query(`update send_alerts set cleared_at = now() where cleared_at is null returning class`)).rows.map(r => r.class as string);
}

export async function registerFollowups(boss: PgBoss) {
  await boss.createQueue("followup-scan");
  await boss.createQueue("followup-send", { policy: "exclusive", retryLimit: 0 } as any);   // retries are ours (recordSendError): 5 min, 1 h, 6 h
  await boss.schedule("followup-scan", "*/5 * * * *");
  await boss.work("followup-scan", async () => {
    const planned = await asOwner(tx => planAll(tx));
    const todo = await asOwner(tx => unscheduled(tx));
    for (const t of todo) {
      const id = await boss.send("followup-send", { ws: t.slug, touchId: t.id } satisfies SendJob, { startAfter: new Date(t.due_at), singletonKey: t.id });
      if (id) await asOwner(tx => tx.query(`update touches set details = details || jsonb_build_object('job_id', $2::text) where id = $1`, [t.id, id]));
    }
    // an `error` touch whose retry time passed 15 minutes ago and has no job (the retry send was refused or lost) is queued again
    for (const t of await asOwner(tx => staleRetries(tx))) await boss.send("followup-send", { ws: t.slug, touchId: t.id } satisfies SendJob, { startAfter: new Date(), singletonKey: `${t.id}:retry${t.attempt}:scan` });
    if (planned || todo.length) console.log("followup-scan", JSON.stringify({ planned, scheduled: todo.length }));
  });
  await boss.work<SendJob>("followup-send", async jobs => {
    for (const j of jobs) {
      const { ws, touchId } = j.data;
      const why = await asOwner(tx => stopReason(tx, touchId));
      if (!why) {
        // sender limits (send_limits, migration 0058; Smartlead's per-mailbox cap): no slot left -> the touch stays queued and runs in an hour
        const left = await asOwner(tx => slotsLeft(tx, touchId));
        if (left !== null && left <= 0) {
          const id = await boss.send("followup-send", { ws, touchId } satisfies SendJob, { startAfter: new Date(Date.now() + 3_600_000), singletonKey: `${touchId}:${Math.floor(Date.now() / 3_600_000)}` });
          await asOwner(tx => tx.query(`update touches set details = details || jsonb_build_object('job_id', $2::text, 'deferred', 'email cap reached') where id = $1`, [touchId, id]));
          console.log("followup-send deferred", touchId, "email cap reached");
          continue;
        }
      }
      if (why) {
        await asOwner(tx => tx.query(`update touches set status = 'cancelled', details = details || jsonb_build_object('reason', $2::text)
          where id = $1 and status in ('queued', 'error')`, [touchId, why]));
        console.log("followup-send stop", touchId, why);
        continue;
      }
      try {
        console.log("followup-send", touchId, (await runSender(ws, touchId)).trim().split("\n").at(-1));
        for (const cls of await asOwner(tx => clearSendAlerts(tx))) await notifyAlert("--resolve", `eagle-send-error:${cls}`, "A follow-up send succeeded; the error class is clear.");
      } catch (e: any) {
        const r = await asOwner(tx => recordSendError(tx, touchId, String(e.message)));
        console.log("followup-send error", touchId, JSON.stringify(r));
        if (r?.retryAt) await boss.send("followup-send", { ws, touchId } satisfies SendJob, { startAfter: r.retryAt, singletonKey: `${touchId}:retry${r.attempt}` });
        else if (r?.final) await notifyAlert("--alert", `eagle-send-error:${r.errorClass}`, `Eagle Eye follow-up sends are failing with error class \`${r.errorClass}\` (${r.attempt} attempts, the last one final): ${String(e.message).slice(0, 300)}\n\nOpened once per class (touches.status=error_final, table send_alerts); closes when a send succeeds.`);
      }
    }
  });
}
