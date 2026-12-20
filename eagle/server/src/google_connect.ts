// Connect Google (the owner card 12-19 ~19:30 Cairo, "Build Connect Google"): a workspace connects ONE Google mailbox, so Eagle Eye reads the replies
// to its leads into Accounts and agents send through that mailbox under the account's approval rule.
//
// How it is asked for (copied from Google's incremental authorization, https://developers.google.com/identity/protocols/oauth2/web-server#incrementalAuth,
// the way HubSpot "Connect your inbox", Attio and Folk "Connect Gmail" do it): sign-in stays openid/email/profile (auth.ts); the Connect Google
// button is a SEPARATE consent for gmail.readonly + gmail.send + calendar.readonly + contacts.readonly with include_granted_scopes=true and
// access_type=offline. The consent comes back to the redirect URI the deployment already registered for sign-in (/api auth callback google): a
// state that starts with STATE_PREFIX is ours, any other state is Better Auth's sign-in and is handed to it untouched. So a self-host user registers
// ONE redirect URI in their own Google OAuth client (README), and the hosted client needs no new URI.
// The refresh token is sealed (secrets.ts, AES-256-GCM) per workspace in google_connections (migration 0097) and is never sent to the browser.
//
// Sync (copied from Gmail's own "Synchronizing clients", https://developers.google.com/gmail/api/guides/sync): the first run lists INBOX mail of the
// last LOOKBACK_DAYS (at most FIRST_RUN_MAX), then each run reads users.history from the stored historyId (a 404 = cursor expired = list again). A message is a reply to a
// lead when its thread is one of our sent touches (touches.thread_id), else when its From address is a person in the workspace (people.email) with
// an account (-> replies.account_id) or a lead (-> replies.item_id; the connected rule, migration 0041, moves that lead to Accounts). Mail from
// anyone else is not stored: only the workspace's own people are logged, as HubSpot logs only known contacts.
//
// Send (the owner 12-20: "we want it to be as autonomous as possible... let their agent run autonomously and make all decisions for them"):
// POST /api/google/send makes a campaign touch (via google), optionally with in-thread follow-ups ({afterDays, body}) and a sendAt. Once the
// mailbox is connected it SENDS ON ITS OWN by default: the head goes now (or at sendAt), each follow-up goes afterDays after the head went, and
// the worker (every 5 min, after the sync) sends whatever is due. Nothing waits for a per-message press. The safety limits stay, checked at
// every send: the daily cap per mailbox (send_limits / send_slots_left, migration 0065; at the cap a touch stays queued for the next run),
// stop on reply (any reply from the lead or account since the campaign started cancels what is left), a bounce (a mailer-daemon/postmaster
// DSN in the thread marks the touch bounced and cancels the rest), and the bounce brake (3+ bounces that are 5%+ of the last 7 days' sends
// pause the whole mailbox until a person resumes it). A person can Pause / Resume sending (workspace_settings 'google_send'.paused).
// Manual review is an opt-in (workspace_settings 'google_send'.review, off by default): when on, every new touch is a draft until a
// signed-in person approves it (Settings, Connect Google). An agent key can draft or send; only a person approves, pauses or changes the rule.
// Prior art: Smartlead / Instantly campaigns (sequence steps with a wait in days, per-mailbox daily caps, stop on reply, bounce protection that
// auto-pauses a campaign, a campaign-level pause) | copy.
import type { Context, Hono } from "hono";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { withWorkspace, asOwner, HttpError, type Tx } from "./db.ts";
import { readWorkspace, need } from "./app.ts";
import { signedInEmail } from "./identity.ts";
import { partsModeTx } from "./service_parts.ts";
import { auth, BASE, googleClient } from "./auth.ts";
import { seal, open, vault } from "./secrets.ts";

export const SCOPES = [
  "https://www.googleapis.com/auth/gmail.readonly",
  "https://www.googleapis.com/auth/gmail.send",
  "https://www.googleapis.com/auth/calendar.readonly",
  "https://www.googleapis.com/auth/contacts.readonly",
];
const GMAIL_READ = SCOPES[0], GMAIL_SEND = SCOPES[1];
export const STATE_PREFIX = "eeg1.";
const NONCE_COOKIE = "ee_gconnect";
const LOOKBACK_DAYS = 7;
const FIRST_RUN_MAX = 100;   // the first sync reads at most this many recent INBOX messages; later runs read every history entry
// Gmail's per-user quota (https://developers.google.com/gmail/api/reference/quota): messages.get costs 5 units; one get per PACE_MS keeps a sync
// far under it. A quota error stops the run without moving the cursor, so the next run picks up the same messages (replies dedupe by provider id).
const PACE_MS = Number(process.env.EAGLE_GOOGLE_PACE_MS ?? 150);
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
export const REDIRECT = () => `${(process.env.BETTER_AUTH_URL || BASE).replace(/\/+$/, "")}/api/auth/callback/google`;

// tests swap the network (Google is never called from a test)
let http: typeof fetch = (...a) => fetch(...a);
export const setGoogleFetch = (f: typeof fetch) => { http = f; };

/** The OAuth client: the deployment's sign-in client (hosted: Utopia's; self-host: GOOGLE_CLIENT_ID/SECRET in .env). */
export function client() {
  const c = googleClient();
  if (c) return c;
  const id = process.env.GOOGLE_CLIENT_ID, secret = process.env.GOOGLE_CLIENT_SECRET;
  return id && secret ? { id, secret } : null;
}

// ---------- state: HMAC-signed, 10 minutes, bound to the person, the workspace and a nonce cookie ----------
async function stateKey() {
  const k = await vault("utopia", "EAGLE_SECRETS_KEY");
  if (!k) throw new HttpError(503, "EAGLE_SECRETS_KEY is not set: a Google connection cannot be stored");
  return createHmac("sha256", "eagle-google-connect-state").update(k).digest();
}
const b64u = (b: Buffer | string) => Buffer.from(b).toString("base64url");
export async function signState(o: { w: string; e: string; n: string }, now = Date.now()) {
  const body = b64u(JSON.stringify({ ...o, x: now + 10 * 60_000 }));
  return STATE_PREFIX + body + "." + b64u(createHmac("sha256", await stateKey()).update(body).digest());
}
export async function readState(s: string, now = Date.now()): Promise<{ w: string; e: string; n: string } | null> {
  if (!s.startsWith(STATE_PREFIX)) return null;
  const [body, sig] = s.slice(STATE_PREFIX.length).split(".");
  if (!body || !sig) return null;
  const want = createHmac("sha256", await stateKey()).update(body).digest(), got = Buffer.from(sig, "base64url");
  if (got.length !== want.length || !timingSafeEqual(got, want)) return null;
  const o = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
  return o.x > now ? { w: o.w, e: o.e, n: o.n } : null;
}

/** Google's consent URL: the four scopes as an incremental grant on top of sign-in. */
export function consentUrl(state: string, loginHint = "") {
  const c = client();
  if (!c) throw new HttpError(503, "Google is not set up on this server: add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET (README, Connect Google)");
  const u = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  u.search = new URLSearchParams({
    client_id: c.id, redirect_uri: REDIRECT(), response_type: "code", scope: SCOPES.join(" "),
    access_type: "offline", include_granted_scopes: "true", prompt: "consent", state, ...(loginHint ? { login_hint: loginHint } : {}),
  }).toString();
  return u.toString();
}

// ---------- tokens ----------
async function tokenCall(params: Record<string, string>) {
  const c = client();
  if (!c) throw new HttpError(503, "Google is not set up on this server");
  const r = await http("https://oauth2.googleapis.com/token", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: c.id, client_secret: c.secret, ...params }).toString() });
  const j: any = await r.json().catch(() => ({}));
  if (!r.ok) throw new HttpError(r.status === 400 ? 400 : 502, `Google token: ${j.error_description || j.error || r.status}`);
  return j as { access_token: string; refresh_token?: string; scope?: string; expires_in?: number };
}
async function gapi(token: string, url: string, init: RequestInit = {}) {
  const r = await http(url, { ...init, headers: { authorization: `Bearer ${token}`, ...(init.body ? { "content-type": "application/json" } : {}), ...(init.headers || {}) } });
  const j: any = await r.json().catch(() => ({}));
  if (!r.ok) { const e: any = new Error(`Google ${r.status}: ${j?.error?.message || r.statusText}`); e.status = r.status; throw e; }
  return j;
}
async function refreshToken(tx: Tx): Promise<{ row: any; token: string } | null> {
  const row = (await tx.query("select * from google_connections")).rows[0];
  if (!row) return null;
  const rt = await open({ ciphertext: row.ciphertext, iv: row.iv, tag: row.tag });
  const t = await tokenCall({ grant_type: "refresh_token", refresh_token: rt });
  return { row, token: t.access_token };
}

// ---------- mail parsing ----------
const header = (m: any, name: string) => (m.payload?.headers || []).find((h: any) => h.name.toLowerCase() === name.toLowerCase())?.value || "";
export const addressOf = (from: string) => (from.match(/<([^>]+)>/)?.[1] || from).trim().toLowerCase();
const decode = (d: string) => Buffer.from(d.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8");
export function plainBody(m: any): string {
  const walk = (p: any): string => {
    if (!p) return "";
    if (p.mimeType === "text/plain" && p.body?.data) return decode(p.body.data);
    for (const q of p.parts || []) { const t = walk(q); if (t) return t; }
    return "";
  };
  const t = walk(m.payload) || (m.payload?.body?.data && /text\/html/.test(m.payload?.mimeType || "") ? decode(m.payload.body.data).replace(/<[^>]+>/g, " ") : "");
  // keep the new text: cut the quoted thread ("On <date>, <who> wrote:" and "> " lines), as Gmail's own preview does
  const cut = (t || m.snippet || "").split(/\r?\n(?:On .{0,200}wrote:|-{2,} ?Original Message ?-{2,})/)[0];
  return cut.split(/\r?\n/).filter((l: string) => !/^\s*>/.test(l)).join("\n").trim().slice(0, 20_000) || String(m.snippet || "(no text)");
}

/** Which lead or account a message belongs to: its thread first (a touch we sent), else its From address (people.email). */
export async function matchMessage(tx: Tx, threadId: string, from: string) {
  const t = (await tx.query("select id, item_id, account_id from touches where thread_id = $1 order by sent_at desc limit 1", [threadId])).rows[0];
  if (t) return { touch_id: t.id, item_id: t.item_id, account_id: t.account_id };
  const p = (await tx.query("select id from people where lower(email) = $1 and deleted_at is null limit 1", [from])).rows[0];
  if (!p) return null;
  const a = (await tx.query("select id from accounts where person_id = $1 and deleted_at is null order by created_at desc limit 1", [p.id])).rows[0];
  if (a) return { touch_id: null, item_id: null, account_id: a.id };
  const l = (await tx.query("select id, account_id from leads where person_id = $1 and deleted_at is null order by signal_at desc nulls last limit 1", [p.id])).rows[0];
  return l ? { touch_id: null, item_id: l.id, account_id: l.account_id } : null;
}

/** One sync of one workspace's mailbox. Returns counts; errors are stored on the row (Settings shows them) and rethrown. */
export async function syncWorkspace(ws: string) {
  const out = { seen: 0, stored: 0, unmatched: 0, rematched: 0 };
  let row: any = null;
  try {
    const got = await withWorkspace(ws, refreshToken);
    if (!got) return out;
    row = got.row;
    const tok = got.token, G = "https://gmail.googleapis.com/gmail/v1/users/me";
    let ids: string[] = [];
    let history: string | null = row.history_id;
    if (history) {
      try {
        let page = "";
        do {
          const h = await gapi(tok, `${G}/history?startHistoryId=${history}&historyTypes=messageAdded&labelId=INBOX&maxResults=500${page ? `&pageToken=${page}` : ""}`);
          for (const x of h.history || []) for (const a of x.messagesAdded || []) ids.push(a.message.id);
          page = h.nextPageToken || "";
          if (h.historyId) history = String(h.historyId);
        } while (page);
      } catch (e: any) { if (e.status !== 404) throw e; history = null; }   // 404: the cursor is too old, list again
    }
    if (!history) {
      const after = Math.floor((Date.now() - LOOKBACK_DAYS * 86_400_000) / 1000);
      const l = await gapi(tok, `${G}/messages?q=${encodeURIComponent(`in:inbox after:${after}`)}&maxResults=${FIRST_RUN_MAX}`);
      ids = (l.messages || []).map((m: any) => m.id);
      history = String((await gapi(tok, `${G}/profile`)).historyId);
    }
    // re-match (fleet#17292): the cursor only shows NEW mail, so mail that came in before its sender became a person here (a lead or account added later)
    // would never be read again. People added or changed since the last sync get one search of the last LOOKBACK_DAYS of INBOX mail from them.
    if (row.history_id && row.last_sync_at) {
      const fresh = (await withWorkspace(ws, tx => tx.query(`select distinct lower(p.email) e from people p left join accounts a on a.person_id = p.id and a.deleted_at is null
        where p.email is not null and p.deleted_at is null and greatest(p.created_at, p.updated_at, coalesce(a.created_at, '-infinity')) > $1 limit 60`, [row.last_sync_at]))).rows.map(r => r.e as string).filter(e => /^[^\s"()]+@[^\s"()]+$/.test(e));
      for (let i = 0; i < fresh.length; i += 20) {
        const q = `in:inbox newer_than:${LOOKBACK_DAYS}d from:(${fresh.slice(i, i + 20).join(" OR ")})`;
        const l = await gapi(tok, `${G}/messages?q=${encodeURIComponent(q)}&maxResults=50`);
        for (const m of l.messages || []) ids.push(m.id);
        out.rematched += (l.messages || []).length;
      }
    }
    const me = String(row.google_email).toLowerCase();
    for (const id of [...new Set(ids)]) {
      out.seen++;
      if (PACE_MS) await sleep(PACE_MS);
      // headers first (who wrote it); the body is read only for a message that belongs to a lead or account
      const h = await gapi(tok, `${G}/messages/${id}?format=metadata&metadataHeaders=From&metadataHeaders=Subject`).catch((e: any) => { if (e.status === 404) return null; throw e; });
      if (!h || (h.labelIds || []).includes("SENT") || (h.labelIds || []).includes("DRAFT")) continue;
      const from = addressOf(header(h, "From"));
      if (!from || from === me) continue;
      const hit = await withWorkspace(ws, tx => matchMessage(tx, h.threadId, from));
      if (!hit) { out.unmatched++; continue; }
      const m = await gapi(tok, `${G}/messages/${id}?format=full`);
      // a mailer-daemon / postmaster DSN in one of our threads is the provider's bounce (as send/hunt_send.py reads it): the touch is bounced,
      // the reply is outcome bounce (never a reply), and the rest of that campaign is cancelled
      const dsn = !!hit.touch_id && /^(mailer-daemon|postmaster)@/.test(from);
      const stored = await withWorkspace(ws, async tx => {
        const r = await tx.query(`insert into replies (workspace_id, item_id, account_id, touch_id, channel, body, received_at, provider_id, thread_id, sender, subject, source, outcome)
          values ($1, $2, $3, $4, 'email', $5, $6, $7, $8, $9, $10, 'google', $11) on conflict (workspace_id, channel, provider_id) do nothing returning id`,
          [ws, hit.item_id, hit.account_id, hit.touch_id, plainBody(m), new Date(Number(m.internalDate) || Date.now()).toISOString(), `gmail:${m.id}`, m.threadId, from, header(m, "Subject").slice(0, 500), dsn ? "bounce" : null]);
        if (dsn && r.rowCount) {
          await tx.query("update touches set status = 'bounced' where id = $1 and status = 'sent'", [hit.touch_id]);
          await cancelCampaign(tx, hit.touch_id!, "bounce");
        }
        return !!r.rowCount;
      });
      stored ? out.stored++ : out.unmatched++;
    }
    await withWorkspace(ws, tx => tx.query("update google_connections set history_id = $1, last_sync_at = now(), last_error = null, replies_synced = replies_synced + $2", [history, out.stored]));
    return out;
  } catch (e: any) {
    if (row) await withWorkspace(ws, tx => tx.query("update google_connections set last_error = $1, last_sync_at = now()", [String(e.message).slice(0, 500)])).catch(() => {});
    throw e;
  }
}

/** Every connected workspace, one after another (the worker's job every 5 minutes). */
export async function syncAll() {
  const wss = (await asOwner(tx => tx.query("select workspace_id from google_connections"))).rows.map(r => r.workspace_id as string);
  const res: Record<string, unknown> = {};
  for (const ws of wss) res[ws] = await syncWorkspace(ws).catch(e => ({ error: e.message }));
  return res;
}

// ---------- send ----------
const enc = (s: string) => /^[\x20-\x7e]*$/.test(s) ? s : `=?UTF-8?B?${Buffer.from(s).toString("base64")}?=`;
export function rawMessage(o: { from: string; to: string; subject: string; body: string; inReplyTo?: string }) {
  const lines = [`From: ${o.from}`, `To: ${o.to}`, `Subject: ${enc(o.subject)}`, "MIME-Version: 1.0", "Content-Type: text/plain; charset=UTF-8", "Content-Transfer-Encoding: 8bit",
    ...(o.inReplyTo ? [`In-Reply-To: ${o.inReplyTo}`, `References: ${o.inReplyTo}`] : []), "", o.body];
  return Buffer.from(lines.join("\r\n"), "utf8").toString("base64url");
}
/** Sends one drafted/queued Google touch through the connected mailbox; the touch becomes sent with Gmail's ids (its thread is how replies match). */
export async function sendTouch(ws: string, touchId: string) {
  const got = await withWorkspace(ws, refreshToken);
  if (!got) throw new HttpError(409, "no Google mailbox is connected");
  if (!(got.row.scopes || []).includes(GMAIL_SEND)) throw new HttpError(409, "the connected mailbox did not grant Gmail send: connect Google again");
  const t = (await withWorkspace(ws, tx => tx.query("select id, status, details from touches where id = $1 and channel = 'email' and details->>'via' = 'google'", [touchId]))).rows[0];
  if (!t) throw new HttpError(404, "no such Google send");
  if (!["drafted", "queued"].includes(t.status)) throw new HttpError(409, `this send is ${t.status}`);
  const d = t.details;
  const sent = await gapi(got.token, "https://gmail.googleapis.com/gmail/v1/users/me/messages/send", { method: "POST",
    body: JSON.stringify({ raw: rawMessage({ from: got.row.google_email, to: d.to, subject: d.subject, body: d.body, inReplyTo: d.inReplyTo }), ...(d.threadId ? { threadId: d.threadId } : {}) }) });
  // the head's Message-ID, so each follow-up threads for the recipient too (In-Reply-To / References); best effort
  const mid = header(await gapi(got.token, `https://gmail.googleapis.com/gmail/v1/users/me/messages/${sent.id}?format=metadata&metadataHeaders=Message-ID`).catch(() => ({})), "Message-ID");
  await withWorkspace(ws, async tx => {
    await tx.query("update touches set status = 'sent', sent_at = now(), provider_id = $2, thread_id = $3, details = details || $4 where id = $1",
      [touchId, `gmail:${sent.id}`, sent.threadId, JSON.stringify({ from: got.row.google_email, ...(mid ? { messageId: mid } : {}) })]);
    // this touch's follow-ups: due afterDays from now, in this thread
    await tx.query(`update touches set due_at = now() + make_interval(days => (details->>'afterDays')::int),
        details = details || jsonb_build_object('threadId', $2::text) || (case when $3::text <> '' then jsonb_build_object('inReplyTo', $3::text) else '{}'::jsonb end)
      where details->>'head' = $1::text and status in ('queued', 'drafted') and details->>'via' = 'google'`, [touchId, sent.threadId, mid || ""]);
  });
  return { id: touchId, status: "sent", gmailId: sent.id, threadId: sent.threadId };
}

// ---------- autonomous sending: settings, guard, dispatcher ----------
export type SendSettings = { review: boolean; paused: boolean; pausedAt: string | null; reason: string | null };
export const SEND_DEFAULTS: SendSettings = { review: false, paused: false, pausedAt: null, reason: null };
export async function sendSettings(tx: Tx): Promise<SendSettings> {
  const v = (await tx.query("select value from workspace_settings where key = 'google_send'")).rows[0]?.value || {};
  return { review: v.review === true, paused: v.paused === true, pausedAt: v.paused === true && typeof v.pausedAt === "string" ? v.pausedAt : null,
    reason: v.paused === true && typeof v.reason === "string" ? v.reason.slice(0, 200) : null };
}
export async function saveSendSettings(tx: Tx, ws: string, patch: Partial<SendSettings>) {
  const cur = await sendSettings(tx), next = { ...cur, ...patch };
  if (patch.paused === true && !cur.paused) next.pausedAt = new Date().toISOString();
  if (next.paused === false) { next.pausedAt = null; next.reason = null; }
  await tx.query(`insert into workspace_settings (workspace_id, key, value) values ($1, 'google_send', $2::jsonb)
    on conflict (workspace_id, key) do update set value = excluded.value, updated_at = now()`, [ws, JSON.stringify(next)]);
  return next;
}
/** The bounce brake: 3+ bounced Google sends in 7 days that are 5%+ of that week's Google sends. */
export const BRAKE = { min: 3, rate: 0.05, days: 7 };
async function brakeReason(tx: Tx): Promise<string | null> {
  const r = (await tx.query(`select count(*) filter (where status = 'bounced')::int as b, count(*) filter (where status in ('sent', 'bounced'))::int as n
    from touches where channel = 'email' and details->>'via' = 'google' and sent_at > now() - make_interval(days => $1)`, [BRAKE.days])).rows[0];
  return r.b >= BRAKE.min && r.b >= BRAKE.rate * r.n ? `bounce brake: ${r.b} of ${r.n} sends bounced in ${BRAKE.days} days` : null;
}
/** Why a queued Google touch must not go now: { hold } stays queued for the next run, { stop } cancels it and the rest of its campaign; null = send. */
export async function sendGuard(tx: Tx, touchId: string): Promise<{ hold?: string; stop?: string; brake?: string } | null> {
  const t = (await tx.query(`select t.id, t.status, t.item_id, t.account_id, t.due_at, t.details, coalesce(h.sent_at, t.sent_at) as started, h.status as head_status,
      i.deleted_at as lead_deleted, i.reply_status, i.stage
    from touches t left join touches h on h.id::text = t.details->>'head' left join leads i on i.id = t.item_id
    where t.id = $1 and t.details->>'via' = 'google'`, [touchId])).rows[0];
  if (!t) return { stop: "no such Google send" };
  if (t.status !== "queued") return { stop: `this send is ${t.status}` };
  const s = await sendSettings(tx);
  if (s.paused) return { hold: `sending is paused${s.reason ? ` (${s.reason})` : ""}` };
  if (await partsModeTx(tx) === "auto_apply") return { hold: "Direct Outreach is off: this account runs Auto-Apply only" };   // service_parts.ts (the owner 12-20)
  if (t.details.paused) return { hold: "campaign paused" };
  if (t.details.head && t.head_status !== "sent") return t.head_status && t.head_status !== "queued" && t.head_status !== "drafted" ? { stop: `the first email is ${t.head_status}` } : { hold: "waiting for the first email" };
  if (t.due_at && new Date(t.due_at) > new Date()) return { hold: "scheduled" };
  if (t.lead_deleted) return { stop: "lead deleted" };
  const to = String(t.details.to || "").toLowerCase();
  const bounced = (await tx.query(`select 1 from touches where channel = 'email' and status = 'bounced' and (item_id = $1 or account_id = $2 or lower(details->>'to') = $3) limit 1`,
    [t.item_id, t.account_id, to])).rowCount;
  if (bounced) return { stop: "bounce" };
  // stop on reply: an answer the agent writes INTO a thread (inReplyTo on the head itself) is the reply's answer, never stopped by it
  const answering = !t.details.head && !!t.details.inReplyTo;
  if (!answering) {
    const rep = (await tx.query(`select coalesce(outcome, 'reply') as o from replies where coalesce(outcome, '') <> 'bounce' and received_at >= $3
        and ((item_id is not null and item_id = $1) or (account_id is not null and account_id = $2)) limit 1`, [t.item_id, t.account_id, t.started])).rows[0];
    if (rep) return { stop: `reply received (${rep.o})` };
    if (t.item_id && t.reply_status && !["none", "opened", "watched"].includes(t.reply_status)) return { stop: `reply status ${t.reply_status}` };
  }
  const brake = await brakeReason(tx);
  if (brake) return { hold: brake, brake };
  const left = (await tx.query("select send_slots_left(nullif(current_setting('app.workspace_id', true), '')::uuid, 'email') as n")).rows[0]?.n;
  if (left !== null && left !== undefined && left <= 0) return { hold: "daily cap reached for this mailbox" };
  return null;
}
async function cancelCampaign(tx: Tx, touchId: string, reason: string) {
  await tx.query(`update touches set status = 'cancelled', details = details || jsonb_build_object('reason', $2::text)
    where (id::text = $1::text or details->>'head' = $1::text or (details->>'head' is not null and details->>'head' = (select details->>'head' from touches where id::text = $1::text)))
      and status in ('queued', 'drafted') and details->>'via' = 'google'`, [touchId, reason]);
}
/** One queued Google touch through the guard: sent, held (stays queued, `held` says why) or stopped (cancelled with the rest of its campaign). */
export async function dispatchTouch(ws: string, touchId: string): Promise<{ id: string; status: string; held?: string; reason?: string; gmailId?: string; threadId?: string }> {
  const g = await withWorkspace(ws, tx => sendGuard(tx, touchId));
  if (g?.stop) { await withWorkspace(ws, tx => cancelCampaign(tx, touchId, g.stop!)); return { id: touchId, status: "cancelled", reason: g.stop }; }
  if (g?.brake) await withWorkspace(ws, tx => saveSendSettings(tx, ws, { paused: true, reason: g.brake }));
  if (g?.hold) { await withWorkspace(ws, tx => tx.query("update touches set details = details || jsonb_build_object('held', $2::text) where id = $1", [touchId, g.hold])); return { id: touchId, status: "queued", held: g.hold }; }
  // claim it, so two dispatchers (the worker and the send door) never send the same touch twice; a claim older than 10 minutes is stale
  const claimed = (await withWorkspace(ws, tx => tx.query(`update touches set details = (details - 'held') || jsonb_build_object('claim', now()) where id = $1 and status = 'queued'
    and (details->>'claim' is null or (details->>'claim')::timestamptz < now() - interval '10 minutes') returning id`, [touchId]))).rowCount;
  if (!claimed) return { id: touchId, status: "queued", held: "another run is sending it" };
  try { return await sendTouch(ws, touchId); }
  catch (e: any) {
    await withWorkspace(ws, tx => tx.query("update touches set details = details - 'claim' where id = $1", [touchId])).catch(() => {});
    // our side failed (token, network): it stays queued and is tried on the next runs; the fourth failure is error_final
    const n = await withWorkspace(ws, async tx => (await tx.query(`update touches set status = case when coalesce((details->>'attempt')::int, 0) >= 3 then 'error_final' else status end,
      details = details || jsonb_build_object('attempt', coalesce((details->>'attempt')::int, 0) + 1, 'error', $2::text) where id = $1 returning status`, [touchId, String(e.message).slice(0, 400)])).rows[0]);
    return { id: touchId, status: n?.status || "queued", held: `send failed: ${String(e.message).slice(0, 200)}` };
  }
}
/** Every due Google touch of one workspace (oldest first), through the guard. */
export async function dispatchDue(ws: string) {
  const ids = (await withWorkspace(ws, tx => tx.query(`select id from touches where channel = 'email' and status = 'queued' and details->>'via' = 'google'
    and (due_at <= now() or (due_at is null and details->>'head' is null)) order by coalesce(due_at, sent_at) limit 200`))).rows.map(r => r.id as string);
  const out = { sent: 0, held: 0, cancelled: 0 };
  for (const id of ids) {
    const r = await dispatchTouch(ws, id);
    if (r.status === "sent") out.sent++; else if (r.status === "cancelled") out.cancelled++; else out.held++;
    if (r.held && /^(sending is paused|bounce brake|daily cap)/.test(r.held)) break;   // the rest of this run would hit the same wall
  }
  return out;
}
export async function dispatchAll() {
  const wss = (await asOwner(tx => tx.query("select workspace_id from google_connections"))).rows.map(r => r.workspace_id as string);
  const res: Record<string, unknown> = {};
  for (const ws of wss) { const r = await dispatchDue(ws).catch(e => ({ error: e.message })); if ((r as any).error || (r as any).sent || (r as any).cancelled) res[ws] = r; }
  return res;
}

// ---------- routes ----------
const person = async (c: Context) => {
  const { ws, key } = await readWorkspace(c);
  const who = key ? "" : await signedInEmail(c);
  if (!who) throw new HttpError(403, "a signed-in person does this, not an API key");
  return { ws, who };
};
const cookieOf = (c: Context, n: string) => (c.req.header("cookie") || "").split(/;\s*/).find(x => x.startsWith(n + "="))?.slice(n.length + 1) || "";
const secureCookie = () => REDIRECT().startsWith("https:");

export function googleConnectRoutes(app: Hono<any>) {
  // the consent comes back on the sign-in redirect URI; any state that is not ours is Better Auth's own sign-in
  app.get("/api/auth/callback/google", async c => {
    const state = c.req.query("state") || "";
    if (!state.startsWith(STATE_PREFIX)) return auth().handler(c.req.raw);
    const back = (q: string) => { c.header("set-cookie", `${NONCE_COOKIE}=; Path=/api/auth/callback/google; Max-Age=0; HttpOnly; SameSite=Lax${secureCookie() ? "; Secure" : ""}`); return c.redirect(`/?view=settings&google=${q}`); };
    const st = await readState(state).catch(() => null);
    if (!st || !cookieOf(c, NONCE_COOKIE) || cookieOf(c, NONCE_COOKIE) !== st.n) return back("expired");
    if (c.req.query("error")) return back("denied");
    if ((await signedInEmail(c)) !== st.e) return back("signin");
    const t = await tokenCall({ grant_type: "authorization_code", code: c.req.query("code") || "", redirect_uri: REDIRECT() }).catch(() => null);
    if (!t?.refresh_token) return back("failed");
    const granted = (t.scope || "").split(/\s+/).filter(s => SCOPES.includes(s));
    if (!granted.includes(GMAIL_READ)) return back("scopes");
    const prof = await gapi(t.access_token, "https://gmail.googleapis.com/gmail/v1/users/me/profile").catch(() => null);
    if (!prof?.emailAddress) return back("failed");
    const s = await seal(t.refresh_token);
    await withWorkspace(st.w, tx => tx.query(`insert into google_connections (workspace_id, connected_by, google_email, scopes, ciphertext, iv, tag)
      values ($1,$2,$3,$4,$5,$6,$7) on conflict (workspace_id) do update set connected_by = excluded.connected_by, google_email = excluded.google_email, scopes = excluded.scopes,
      ciphertext = excluded.ciphertext, iv = excluded.iv, tag = excluded.tag, history_id = null, last_error = null, connected_at = now()`,
      [st.w, st.e, String(prof.emailAddress).toLowerCase(), granted, s.ciphertext, s.iv, s.tag]));
    void syncWorkspace(st.w).catch(e => console.error("google-sync first run", e.message));
    return back("connected");
  });

  app.get("/api/settings/google", async c => {
    const { ws } = await readWorkspace(c);
    const r = (await withWorkspace(ws, tx => tx.query("select google_email, scopes, connected_at, last_sync_at, last_error, replies_synced from google_connections"))).rows[0];
    const drafts = r ? (await withWorkspace(ws, tx => tx.query(`select id, details->>'to' as to, details->>'subject' as subject, details->>'body' as body, created_at
      from touches where channel = 'email' and status = 'drafted' and details->>'via' = 'google' order by created_at desc limit 20`))).rows : [];
    const sending = await withWorkspace(ws, async tx => ({ ...(await sendSettings(tx)),
      ...(await tx.query(`select count(*) filter (where status = 'queued')::int as queued, count(*) filter (where status = 'sent' and sent_at > now() - interval '24 hours')::int as "sentToday",
        send_slots_left(nullif(current_setting('app.workspace_id', true), '')::uuid, 'email') as "slotsLeft"
        from touches where channel = 'email' and details->>'via' = 'google'`)).rows[0] }));
    return c.json({ available: !!client(), redirectUri: REDIRECT(), scopes: SCOPES, connected: !!r,
      ...(r ? { email: r.google_email, granted: r.scopes, since: r.connected_at, lastSyncAt: r.last_sync_at, lastError: r.last_error, repliesSynced: r.replies_synced } : {}), sending, drafts });
  });
  // the sending rule: { paused } pauses or resumes every campaign on this mailbox; { review } is the opt-in manual review (off by default). A person only.
  app.put("/api/settings/google/sending", async c => {
    const { ws } = await person(c);
    const b: any = await c.req.json().catch(() => ({}));
    const patch: Partial<SendSettings> = {};
    if (typeof b.paused === "boolean") { patch.paused = b.paused; if (b.paused) patch.reason = typeof b.reason === "string" && b.reason.trim() ? b.reason.trim().slice(0, 200) : "paused by a person"; }
    if (typeof b.review === "boolean") patch.review = b.review;
    if (!Object.keys(patch).length) throw new HttpError(400, "paused and/or review (booleans) are required");
    const s = await withWorkspace(ws, tx => saveSendSettings(tx, ws, patch));
    return c.json(s);
  });
  // start: the page POSTs, gets Google's URL, and goes there (a POST so a view-only member is refused by readWorkspace)
  app.post("/api/settings/google/connect", async c => {
    const { ws, who } = await person(c);
    const n = randomBytes(16).toString("base64url");
    c.header("set-cookie", `${NONCE_COOKIE}=${n}; Path=/api/auth/callback/google; Max-Age=600; HttpOnly; SameSite=Lax${secureCookie() ? "; Secure" : ""}`);
    return c.json({ url: consentUrl(await signState({ w: ws, e: who, n }), who) });
  });
  app.post("/api/settings/google/sync", async c => { const { ws } = await person(c); return c.json(await syncWorkspace(ws)); });
  // disconnect: revoke at Google (https://developers.google.com/identity/protocols/oauth2/web-server#tokenrevoke), then forget the token
  app.delete("/api/settings/google", async c => {
    const { ws } = await person(c);
    const r = (await withWorkspace(ws, tx => tx.query("select ciphertext, iv, tag from google_connections"))).rows[0];
    let revoked = false;
    if (r) {
      const rt = await open(r).catch(() => "");
      if (rt) revoked = (await http("https://oauth2.googleapis.com/revoke", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ token: rt }).toString() }).catch(() => null))?.ok ?? false;
      await withWorkspace(ws, tx => tx.query("delete from google_connections"));
    }
    return c.json({ connected: false, revoked });
  });

  // the send door: an agent (key with touches:write) or a person starts a campaign touch with optional follow-ups; it sends on its own unless
  // the workspace opted into manual review (then it is a draft until a person approves it)
  app.post("/api/google/send", async c => {
    const { ws, key } = await readWorkspace(c);
    if (key) need(key, "touches", "write");
    const b: any = await c.req.json().catch(() => ({}));
    const to = String(b.to || "").trim(), subject = String(b.subject || "").trim(), body = String(b.body || "").trim();
    if (!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(to) || !subject || !body) throw new HttpError(400, "to (an email address), subject and body are required");
    if (!b.accountId && !b.leadId) throw new HttpError(400, "accountId or leadId is required: every send belongs to an account or a lead");
    const fus = Array.isArray(b.followups) ? b.followups : [];
    if (fus.length > 5) throw new HttpError(400, "at most 5 follow-ups");
    const steps = fus.map((f: any, i: number) => {
      const afterDays = Number(f?.afterDays), text = String(f?.body || "").trim();
      if (!Number.isInteger(afterDays) || afterDays < 1 || afterDays > 60 || !text) throw new HttpError(400, `followups[${i}]: afterDays (1-60 whole days) and body are required`);
      return { afterDays, body: text, subject: String(f?.subject || "").trim() || (/^re:/i.test(subject) ? subject : `Re: ${subject}`) };
    });
    const sendAt = b.sendAt ? new Date(b.sendAt) : null;
    if (sendAt && isNaN(sendAt.getTime())) throw new HttpError(400, "sendAt must be an ISO time");
    const by = key ? key.name : await signedInEmail(c);
    const row = await withWorkspace(ws, async tx => {
      if (!(await tx.query("select 1 from google_connections")).rowCount) throw new HttpError(409, "no Google mailbox is connected (Settings, Connect Google)");
      if (b.accountId && !(await tx.query("select 1 from accounts where id = $1 and deleted_at is null", [b.accountId])).rowCount) throw new HttpError(404, "no such account");
      if (b.leadId && !(await tx.query("select 1 from leads where id = $1 and deleted_at is null", [b.leadId])).rowCount) throw new HttpError(404, "no such lead");
      const status = (await sendSettings(tx)).review ? "drafted" : "queued";
      const head = (await tx.query(`insert into touches (workspace_id, account_id, item_id, channel, sent_at, due_at, status, step, details) values ($1,$2,$3,'email',now(),$4,$5,'g_1',$6) returning id, status`,
        [ws, b.accountId || null, b.leadId || null, sendAt, status, JSON.stringify({ via: "google", to, subject, body, inReplyTo: b.inReplyTo || undefined, threadId: b.threadId || undefined, by })])).rows[0];
      const followups: string[] = [];
      for (const [i, f] of steps.entries())
        followups.push((await tx.query(`insert into touches (workspace_id, account_id, item_id, channel, sent_at, status, step, details) values ($1,$2,$3,'email',now(),$4,$5,$6) returning id`,
          [ws, b.accountId || null, b.leadId || null, status, `g_${i + 2}`, JSON.stringify({ via: "google", to, subject: f.subject, body: f.body, afterDays: f.afterDays, head: head.id, by })])).rows[0].id);
      return { ...head, followups };
    });
    if (row.status === "drafted") return c.json({ id: row.id, status: "drafted", followups: row.followups, approve: `/api/google/send/${row.id}/approve` }, 202);
    const r = await dispatchTouch(ws, row.id);
    return c.json({ ...r, followups: row.followups }, r.status === "sent" ? 201 : 202);
  });
  // opt-in review: a person approves a draft; the first email goes now (through the same guard), a follow-up joins its schedule
  app.post("/api/google/send/:id/approve", async c => {
    const { ws } = await person(c);
    const id = c.req.param("id");
    const t = (await withWorkspace(ws, tx => tx.query("update touches set status = 'queued', details = details || jsonb_build_object('approvedAt', now()) where id = $1 and status = 'drafted' and details->>'via' = 'google' returning details->>'head' as head", [id]))).rows[0];
    if (!t) throw new HttpError(404, "no such draft");
    if (t.head) return c.json({ id, status: "queued" });
    const r = await dispatchTouch(ws, id);
    return c.json(r, r.status === "sent" ? 200 : 202);
  });
  app.post("/api/google/send/:id/discard", async c => {
    const { ws } = await person(c);
    const id = c.req.param("id");
    const r = await withWorkspace(ws, async tx => { const n = (await tx.query("select 1 from touches where id = $1 and status = 'drafted' and details->>'via' = 'google'", [id])).rowCount; if (n) await cancelCampaign(tx, id, "discarded by a person"); return n; });
    if (!r) throw new HttpError(404, "no such draft");
    return c.json({ id, status: "cancelled" });
  });
  // pause / resume ONE campaign (its first email and follow-ups): held touches stay queued and go on the worker's next run (5 min) after a resume
  app.post("/api/google/campaigns/:id/:act{pause|resume}", async c => {
    const { ws } = await person(c);
    const id = c.req.param("id"), paused = c.req.param("act") === "pause";
    const r = await withWorkspace(ws, tx => tx.query(`update touches set details = details || jsonb_build_object('paused', $2::boolean)
      where (id::text = $1::text or details->>'head' = $1::text) and details->>'via' = 'google' and status in ('queued', 'drafted')`, [id, paused]));
    if (!r.rowCount) throw new HttpError(404, "no such campaign with anything left to send");
    return c.json({ id, paused, touches: r.rowCount });
  });
}
