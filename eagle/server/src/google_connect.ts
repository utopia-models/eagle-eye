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
// Send: POST /api/google/send makes an email touch (via google). The approval rule is the account's mode (migration 0089): autopilot sends now,
// copilot (the default, fail closed) leaves it drafted until a signed-in person approves it (Settings, Connect Google). An agent key can draft;
// only a person can approve.
import type { Context, Hono } from "hono";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { withWorkspace, asOwner, HttpError, type Tx } from "./db.ts";
import { readWorkspace, need } from "./app.ts";
import { signedInEmail } from "./identity.ts";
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
      const stored = await withWorkspace(ws, async tx => {
        const r = await tx.query(`insert into replies (workspace_id, item_id, account_id, touch_id, channel, body, received_at, provider_id, thread_id, sender, subject, source)
          values ($1, $2, $3, $4, 'email', $5, $6, $7, $8, $9, $10, 'google') on conflict (workspace_id, channel, provider_id) do nothing returning id`,
          [ws, hit.item_id, hit.account_id, hit.touch_id, plainBody(m), new Date(Number(m.internalDate) || Date.now()).toISOString(), `gmail:${m.id}`, m.threadId, from, header(m, "Subject").slice(0, 500)]);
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
  await withWorkspace(ws, tx => tx.query("update touches set status = 'sent', sent_at = now(), provider_id = $2, thread_id = $3, details = details || $4 where id = $1",
    [touchId, `gmail:${sent.id}`, sent.threadId, JSON.stringify({ from: got.row.google_email })]));
  return { id: touchId, status: "sent", gmailId: sent.id, threadId: sent.threadId };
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
    return c.json({ available: !!client(), redirectUri: REDIRECT(), scopes: SCOPES, connected: !!r,
      ...(r ? { email: r.google_email, granted: r.scopes, since: r.connected_at, lastSyncAt: r.last_sync_at, lastError: r.last_error, repliesSynced: r.replies_synced } : {}), drafts });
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

  // the send door: an agent (key with touches:write) or a person drafts; the account's mode decides whether it goes now
  app.post("/api/google/send", async c => {
    const { ws, key } = await readWorkspace(c);
    if (key) need(key, "touches", "write");
    const b: any = await c.req.json().catch(() => ({}));
    const to = String(b.to || "").trim(), subject = String(b.subject || "").trim(), body = String(b.body || "").trim();
    if (!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(to) || !subject || !body) throw new HttpError(400, "to (an email address), subject and body are required");
    if (!b.accountId && !b.leadId) throw new HttpError(400, "accountId or leadId is required: every send belongs to an account or a lead");
    const row = await withWorkspace(ws, async tx => {
      if (!(await tx.query("select 1 from google_connections")).rowCount) throw new HttpError(409, "no Google mailbox is connected (Settings, Connect Google)");
      const acct = b.accountId ? (await tx.query("select id, mode from accounts where id = $1 and deleted_at is null", [b.accountId])).rows[0] : null;
      if (b.accountId && !acct) throw new HttpError(404, "no such account");
      if (b.leadId && !(await tx.query("select 1 from leads where id = $1 and deleted_at is null", [b.leadId])).rowCount) throw new HttpError(404, "no such lead");
      const status = acct?.mode === "autopilot" ? "queued" : "drafted";
      return (await tx.query(`insert into touches (workspace_id, account_id, item_id, channel, sent_at, status, details) values ($1,$2,$3,'email',now(),$4,$5) returning id, status`,
        [ws, b.accountId || null, b.leadId || null, status, JSON.stringify({ via: "google", to, subject, body, inReplyTo: b.inReplyTo || undefined, threadId: b.threadId || undefined, by: key ? key.name : await signedInEmail(c) })])).rows[0];
    });
    if (row.status === "queued") return c.json(await sendTouch(ws, row.id), 201);
    return c.json({ id: row.id, status: "drafted", approve: `/api/google/send/${row.id}/approve` }, 202);
  });
  app.post("/api/google/send/:id/approve", async c => { const { ws } = await person(c); return c.json(await sendTouch(ws, c.req.param("id"))); });
  app.post("/api/google/send/:id/discard", async c => {
    const { ws } = await person(c);
    const r = await withWorkspace(ws, tx => tx.query("update touches set status = 'cancelled' where id = $1 and status = 'drafted' and details->>'via' = 'google'", [c.req.param("id")]));
    if (!r.rowCount) throw new HttpError(404, "no such draft");
    return c.json({ id: c.req.param("id"), status: "cancelled" });
  });
}
