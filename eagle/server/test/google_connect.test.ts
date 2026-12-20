// Connect Google (the owner card 12-19, migration 0097): a separate incremental consent, the refresh token sealed per workspace, replies from the
// workspace's own people pulled into Accounts, campaign sends that go on their own (the owner 12-20) with the cap, stop-on-reply, bounce and brake
// kept, the opt-in review that drafts until a person approves, and disconnect revokes. Google is faked here.
process.env.EAGLE_AUTH_TEST = "1";
process.env.EAGLE_SECRETS_KEY = "test-sealing-key-test-sealing-key";
process.env.EAGLE_PUBLIC_HOSTS = "app.test";
process.env.BETTER_AUTH_URL = "https://app.test";
process.env.GOOGLE_CLIENT_ID = "test-client.apps.googleusercontent.com";
process.env.GOOGLE_CLIENT_SECRET = "test-client-secret";
process.env.EAGLE_GOOGLE_PACE_MS = "0";
const { resetDb, pool, app, token } = await import("./helpers.ts");
const G = await import("../src/google_connect.ts");
import { test, before, after } from "node:test";
import assert from "node:assert/strict";

const H = { origin: "https://app.test", host: "app.test" };
const J = { "content-type": "application/json" };
const cookieOf = (r: Response) => r.headers.getSetCookie().map(c => c.split(";")[0]).join("; ");
const post = (path: string, body: unknown, h: Record<string, string> = {}) => app.request(path, { method: "POST", headers: { ...J, ...H, ...h }, body: JSON.stringify(body) });
async function signUp(email: string) {
  await post("/api/auth/sign-up/email", { email, password: "correct-horse-battery-1", name: email.split("@")[0] });
  await pool.query(`update ba_user set "emailVerified" = true where email = $1`, [email]);
  return cookieOf(await post("/api/auth/sign-in/email", { email, password: "correct-horse-battery-1" }));
}
const req = (method: string, path: string, cookie: string, body?: unknown) => app.request(path, { method, headers: { cookie, ...J, ...H }, body: body === undefined ? undefined : JSON.stringify(body) });

// ---- the fake Google
const calls: { url: string; body?: string }[] = [];
let inbox: any[] = [], sends = 0, threadSeq = 0;
const b64 = (s: string) => Buffer.from(s).toString("base64url");
G.setGoogleFetch((async (input: any, init: any = {}) => {
  const url = String(input), body = init.body ? String(init.body) : undefined;
  calls.push({ url, body });
  const ok = (j: unknown) => new Response(JSON.stringify(j), { status: 200, headers: J });
  if (url.startsWith("https://oauth2.googleapis.com/token")) {
    const p = new URLSearchParams(body);
    if (p.get("grant_type") === "authorization_code") return ok({ access_token: "at-1", refresh_token: "rt-SECRET-123", expires_in: 3599, scope: G.SCOPES.join(" ") + " openid" });
    return ok({ access_token: "at-2", expires_in: 3599 });
  }
  if (url.startsWith("https://oauth2.googleapis.com/revoke")) return ok({});
  if (url.endsWith("/users/me/profile")) return ok({ emailAddress: "Mailbox@Example.com", historyId: "500" });
  if (url.includes("/users/me/messages?")) return ok({ messages: inbox.map(m => ({ id: m.id })) });
  if (url.includes("/users/me/history?")) return ok({ historyId: "501", history: [] });
  if (url.endsWith("/users/me/messages/send")) { sends++; const tid = JSON.parse(body!).threadId || (sends === 1 ? "thr-sent" : `thr-${++threadSeq}`); return ok({ id: `sent-${sends}`, threadId: tid }); }
  const m = url.match(/\/users\/me\/messages\/([^?]+)\?format=(full|metadata)/);
  if (m) { const x = inbox.find(y => y.id === m[1]); return x ? ok(x) : new Response("{}", { status: 404 }); }
  return new Response("{}", { status: 404 });
}) as typeof fetch);
const mail = (id: string, from: string, text: string, labels = ["INBOX"]) => ({ id, threadId: "thr-" + id, labelIds: labels, internalDate: String(Date.parse("2026-12-19T18:00:00Z")),
  snippet: text.slice(0, 50), payload: { mimeType: "multipart/alternative", headers: [{ name: "From", value: from }, { name: "Subject", value: "Re: your note" }],
    parts: [{ mimeType: "text/plain", body: { data: b64(text) } }] } });

let cookie = "", ws = "", leadId = "";
before(async () => {
  await resetDb();
  cookie = await signUp("ann@example.com");
  ws = (await pool.query("select workspace_id w from workspace_members where email = 'ann@example.com'")).rows[0].w;
  const ls = (await pool.query("select id from lead_sources where workspace_id = $1 and key = 'cold_apps'", [ws])).rows[0].id;
  const p = (await pool.query("insert into people (workspace_id, full_name, email) values ($1, 'Pat Lead', 'Pat@Example.org') returning id", [ws])).rows[0].id;
  leadId = (await pool.query(`insert into leads (workspace_id, lead_source_id, lead_source, external_id, target, signal, signal_at, lane, person_id)
    values ($1,$2,'cold_apps','g1','Acme','Engineer', now(), 'cold_apps', $3) returning id`, [ws, ls, p])).rows[0].id;
});
after(() => pool.end());

async function connect() {
  const r = await req("POST", "/api/settings/google/connect", cookie);
  assert.equal(r.status, 200);
  const nonce = cookieOf(r);
  const u = new URL(((await r.json()) as any).url);
  return { u, nonce };
}

test("consent: the four scopes as a separate incremental, offline grant on the sign-in redirect URI; sign-in itself still asks only openid/email/profile", async () => {
  const { u } = await connect();
  assert.equal(u.origin + u.pathname, "https://accounts.google.com/o/oauth2/v2/auth");
  assert.deepEqual(u.searchParams.get("scope")!.split(" "), G.SCOPES);
  assert.equal(u.searchParams.get("include_granted_scopes"), "true");
  assert.equal(u.searchParams.get("access_type"), "offline");
  assert.equal(u.searchParams.get("redirect_uri"), "https://app.test/api/auth/callback/google");
  assert.ok(u.searchParams.get("state")!.startsWith(G.STATE_PREFIX));
  const src = await import("node:fs").then(f => f.readFileSync(new URL("../src/auth.ts", import.meta.url), "utf8"));
  assert.match(src, /scope: \["openid", "email", "profile"\]/);
});

test("callback: a forged state or a missing nonce cookie stores nothing; a state that is not ours goes to Better Auth", async () => {
  const { u } = await connect();
  const noCookie = await app.request(`/api/auth/callback/google?code=c&state=${encodeURIComponent(u.searchParams.get("state")!)}`, { headers: { cookie, ...H } });
  assert.match(noCookie.headers.get("location") || "", /google=expired/);
  const forged = await app.request(`/api/auth/callback/google?code=c&state=${G.STATE_PREFIX}abc.def`, { headers: { cookie, ...H } });
  assert.match(forged.headers.get("location") || "", /google=expired/);
  const theirs = await app.request(`/api/auth/callback/google?code=c&state=better-auth-state`, { headers: { cookie, ...H } });
  assert.doesNotMatch(theirs.headers.get("location") || "", /google=/);
  assert.equal((await pool.query("select count(*)::int n from google_connections")).rows[0].n, 0);
});

test("connect stores the refresh token sealed (never in plain text), then the sync puts a lead's email reply in Accounts and skips strangers", async () => {
  inbox = [mail("m1", "Pat Lead <pat@example.org>", "Yes, let's talk Tuesday.\n\nOn Mon, Dec 14, 2026 Ann wrote:\n> hello"), mail("m2", "Spam <noise@example.net>", "Buy now")];
  const { u, nonce } = await connect();
  const r = await app.request(`/api/auth/callback/google?code=c1&state=${encodeURIComponent(u.searchParams.get("state")!)}`, { headers: { cookie: cookie + "; " + nonce, ...H } });
  assert.match(r.headers.get("location") || "", /google=connected/);
  const row = (await pool.query("select google_email, scopes, ciphertext from google_connections where workspace_id = $1", [ws])).rows[0];
  assert.equal(row.google_email, "mailbox@example.com");
  assert.deepEqual(row.scopes, G.SCOPES);
  assert.ok(!row.ciphertext.toString("utf8").includes("rt-SECRET-123"), "the refresh token is sealed");
  calls.length = 0;
  const s = await req("POST", "/api/settings/google/sync", cookie);
  const sTxt = await s.text(); assert.equal(s.status, 200, sTxt);
  const rep = (await pool.query("select item_id, account_id, channel, body, sender, source from replies where provider_id = 'gmail:m1'")).rows[0];
  assert.equal(rep.channel, "email"); assert.equal(rep.sender, "pat@example.org"); assert.equal(rep.source, "google");
  assert.equal(rep.body, "Yes, let's talk Tuesday.");
  assert.equal(rep.item_id, leadId);
  const lead = (await pool.query("select stage, account_id from leads where id = $1", [leadId])).rows[0];
  assert.equal(lead.stage, "converted", "the reply moved the lead to Accounts (connected rule)");
  assert.ok(lead.account_id);
  assert.equal((await pool.query("select count(*)::int n from replies where provider_id = 'gmail:m2'")).rows[0].n, 0, "a stranger's mail is not stored");
  assert.ok(!calls.some(c => c.url.includes("/messages/m2?format=full")), "a stranger's body is never read (headers only)");
  const st: any = await (await req("GET", "/api/settings/google", cookie)).json();
  assert.equal(st.connected, true); assert.equal(st.email, "mailbox@example.com"); assert.equal(st.repliesSynced, 1);
  assert.equal(JSON.stringify(st).includes("rt-SECRET"), false);
  // a second sync reads history from the stored cursor, not the inbox again
  calls.length = 0;
  await req("POST", "/api/settings/google/sync", cookie);
  assert.ok(calls.some(c => c.url.includes("/history?startHistoryId=500")));
});

test("re-match: a lead added after the first sync gets its earlier mail read (the history cursor alone would never show it)", async () => {
  inbox.push(mail("m3", "Lee Late <lee@example.org>", "Saw your note last week, still keen."));
  await req("POST", "/api/settings/google/sync", cookie);   // m3 is not new history and Lee is not a person yet: nothing stored
  assert.equal((await pool.query("select count(*)::int n from replies where provider_id = 'gmail:m3'")).rows[0].n, 0);
  const ls = (await pool.query("select id from lead_sources where workspace_id = $1 and key = 'cold_apps'", [ws])).rows[0].id;
  const p = (await pool.query("insert into people (workspace_id, full_name, email) values ($1, 'Lee Late', 'lee@example.org') returning id", [ws])).rows[0].id;
  await pool.query(`insert into leads (workspace_id, lead_source_id, lead_source, external_id, target, signal, signal_at, lane, person_id) values ($1,$2,'cold_apps','g3','Late Co','Engineer', now(), 'cold_apps', $3)`, [ws, ls, p]);
  calls.length = 0;
  const r: any = await (await req("POST", "/api/settings/google/sync", cookie)).json();
  assert.ok(calls.some(c => decodeURIComponent(c.url).includes("from:(lee@example.org)")), "one search for the new person's mail");
  assert.equal(r.stored, 1);
  assert.equal((await pool.query("select body from replies where provider_id = 'gmail:m3'")).rows[0].body, "Saw your note last week, still keen.");
});

test("send: once the mailbox is connected a campaign touch sends on its own, with no press (the owner 12-20, autonomous by default)", async () => {
  const acct = (await pool.query("select account_id from leads where id = $1", [leadId])).rows[0].account_id;
  const tok = await token(["touches:write", "leads:read"], (await pool.query("select slug from workspaces where id = $1", [ws])).rows[0].slug);
  calls.length = 0;
  const d = await app.request("/api/google/send", { method: "POST", headers: { authorization: `Bearer ${tok}`, ...J, ...H }, body: JSON.stringify({ to: "pat@example.org", subject: "Re: your note", body: "Tuesday 10:00 works.", accountId: acct }) });
  const dTxt = await d.text(); assert.equal(d.status, 201, dTxt);
  const id = JSON.parse(dTxt).id;
  const sent = calls.find(c => c.url.endsWith("/messages/send"))!;
  assert.ok(sent, "an agent key's send went out with no person pressing anything");
  const raw = Buffer.from(JSON.parse(sent.body!).raw, "base64url").toString("utf8");
  assert.match(raw, /^From: mailbox@example\.com\r\nTo: pat@example\.org\r\n/);
  const t = (await pool.query("select status, thread_id, provider_id from touches where id = $1", [id])).rows[0];
  assert.deepEqual(t, { status: "sent", thread_id: "thr-sent", provider_id: "gmail:sent-1" });
  const st: any = await (await req("GET", "/api/settings/google", cookie)).json();
  assert.equal(st.sending.review, false, "manual review is off by default");
  assert.equal(st.sending.paused, false);
});

test("campaign: the first email and its follow-ups go on schedule; a reply stops the rest; the daily cap holds; pause holds; a bounce stops and brakes", async () => {
  const slug = (await pool.query("select slug from workspaces where id = $1", [ws])).rows[0].slug;
  const tok = await token(["touches:write", "leads:read"], slug);
  const ls = (await pool.query("select id from lead_sources where workspace_id = $1 and key = 'cold_apps'", [ws])).rows[0].id;
  const mkLead = async (n: string) => {
    const p = (await pool.query("insert into people (workspace_id, full_name, email) values ($1, $2, $3) returning id", [ws, n, `${n}@example.com`])).rows[0].id;
    return (await pool.query(`insert into leads (workspace_id, lead_source_id, lead_source, external_id, target, signal, signal_at, lane, person_id)
      values ($1,$2,'cold_apps',$3,$5,'Engineer', now(), 'cold_apps', $4) returning id`, [ws, ls, `c-${n}`, p, `Co ${n}`])).rows[0].id;
  };
  const start = (lead: string, n: string) => app.request("/api/google/send", { method: "POST", headers: { authorization: `Bearer ${tok}`, ...J, ...H },
    body: JSON.stringify({ to: `${n}@example.com`, subject: "Quick idea", body: "Hi, one idea for your team.", leadId: lead, followups: [{ afterDays: 3, body: "One more fix." }, { afterDays: 7, body: "Last note." }] }) });
  const sendsNow = () => calls.filter(c => c.url.endsWith("/messages/send")).length;

  // 1. the fixture campaign: email 1 sends at once, follow-ups are scheduled in its thread and go when due, all with no press
  const l1 = await mkLead("fx1");
  calls.length = 0;
  const r1: any = await (await start(l1, "fx1")).json();
  assert.equal(r1.status, "sent"); assert.equal(r1.followups.length, 2); assert.equal(sendsNow(), 1);
  const fu = (await pool.query("select id, status, step, due_at, details->>'threadId' as th from touches where details->>'head' = $1 order by step", [r1.id])).rows;
  assert.deepEqual(fu.map(f => [f.status, f.step, f.th]), [["queued", "g_2", r1.threadId], ["queued", "g_3", r1.threadId]]);
  assert.ok(new Date(fu[0].due_at).getTime() > Date.now() + 2.9 * 86_400_000, "follow-up 1 is due 3 days after email 1");
  assert.deepEqual(await G.dispatchDue(ws), { sent: 0, held: 0, cancelled: 0 }, "nothing is due yet");
  await pool.query("update touches set due_at = now() - interval '1 minute' where id = $1", [fu[0].id]);
  calls.length = 0;
  assert.equal((await G.dispatchDue(ws)).sent, 1, "follow-up 1 went on its own when due");
  assert.equal(JSON.parse(calls.find(c => c.url.endsWith("/messages/send"))!.body!).threadId, r1.threadId, "in the same thread");

  // 2. stop on reply: the lead answers, follow-up 2 is cancelled when due
  await pool.query(`insert into replies (workspace_id, item_id, channel, body, received_at, provider_id, sender) values ($1, $2, 'email', 'Interested', now(), 'r-fx1', 'fx1@example.com')`, [ws, l1]);
  await pool.query("update touches set due_at = now() - interval '1 minute' where id = $1", [fu[1].id]);
  calls.length = 0;
  await G.dispatchDue(ws);   // the reply itself already cancels the queued step (stop on reply, migration 0058); the guard re-checks at send time
  assert.equal(sendsNow(), 0);
  const c2 = (await pool.query("select status, details->>'reason' r from touches where id = $1", [fu[1].id])).rows[0];
  assert.equal(c2.status, "cancelled"); assert.match(c2.r, /reply received/);

  // 3. the daily cap per mailbox: at the cap a new campaign stays queued, and goes once a slot frees
  await pool.query("update send_limits set per_day = (select count(*) from touches where status = 'sent' and channel = 'email' and sent_at > now() - interval '24 hours') where workspace_id = $1 and channel = 'email'", [ws]);
  const l2 = await mkLead("fx2");
  const r2: any = await (await start(l2, "fx2")).json();
  assert.equal(r2.status, "queued"); assert.match(r2.held, /daily cap/);
  await pool.query("update send_limits set per_day = 25 where workspace_id = $1 and channel = 'email'", [ws]);

  // 4. a person pauses: nothing goes; resume lets it go
  const p = await req("PUT", "/api/settings/google/sending", cookie, { paused: true });
  assert.equal(p.status, 200);
  assert.equal((await G.dispatchDue(ws)).sent, 0);
  const keyPause = await app.request("/api/settings/google/sending", { method: "PUT", headers: { authorization: `Bearer ${tok}`, ...J, ...H }, body: JSON.stringify({ paused: false }) });
  assert.equal(keyPause.status, 403, "an API key cannot change the sending rule");
  assert.equal((await req("PUT", "/api/settings/google/sending", cookie, { paused: false })).status, 200);
  calls.length = 0;
  assert.equal((await G.dispatchDue(ws)).sent, 1, "the held campaign went after resume");

  // 5. a bounce DSN in the thread: touch bounced, rest cancelled; three bounces in a week brake the mailbox (paused with the reason)
  const r2t = (await pool.query("select thread_id from touches where id = $1", [r2.id])).rows[0].thread_id;
  inbox = [{ ...mail("dsn1", "Mail Delivery Subsystem <mailer-daemon@example.com>", "Address not found"), threadId: r2t }];
  await pool.query("update google_connections set history_id = null");
  await G.syncWorkspace(ws);
  assert.equal((await pool.query("select status from touches where id = $1", [r2.id])).rows[0].status, "bounced");
  assert.deepEqual((await pool.query("select distinct status from touches where details->>'head' = $1", [r2.id])).rows.map(r => r.status), ["cancelled"]);
  assert.equal((await pool.query("select outcome from replies where provider_id = 'gmail:dsn1'")).rows[0].outcome, "bounce");
  await pool.query("update touches set status = 'bounced' where id in (select id from touches where details->>'via' = 'google' and status = 'sent' and step = 'g_1' and id <> $1 limit 2)", [r2.id]);
  const l3 = await mkLead("fx3");
  const r3: any = await (await start(l3, "fx3")).json();
  assert.equal(r3.status, "queued"); assert.match(r3.held, /bounce brake/);
  const s: any = await (await req("GET", "/api/settings/google", cookie)).json();
  assert.equal(s.sending.paused, true); assert.match(s.sending.reason, /bounce brake/);
  await req("PUT", "/api/settings/google/sending", cookie, { paused: false });
  await pool.query("update touches set status = 'sent' where status = 'bounced' and id <> $1", [r2.id]);
});

test("opt-in review: with review on a send is a draft until a signed-in person approves it; an API key cannot approve", async () => {
  const acct = (await pool.query("select account_id from leads where id = $1", [leadId])).rows[0].account_id;
  const tok = await token(["touches:write", "leads:read"], (await pool.query("select slug from workspaces where id = $1", [ws])).rows[0].slug);
  assert.equal((await req("PUT", "/api/settings/google/sending", cookie, { review: true })).status, 200);
  const d = await app.request("/api/google/send", { method: "POST", headers: { authorization: `Bearer ${tok}`, ...J, ...H }, body: JSON.stringify({ to: "pat@example.org", subject: "Agenda", body: "Agenda below.", accountId: acct }) });
  const dTxt = await d.text(); assert.equal(d.status, 202, dTxt);
  const id = JSON.parse(dTxt).id;
  calls.length = 0;
  const byKey = await app.request(`/api/google/send/${id}/approve`, { method: "POST", headers: { authorization: `Bearer ${tok}`, ...J, ...H } });
  assert.equal(byKey.status, 403);
  assert.equal(calls.filter(c => c.url.endsWith("/messages/send")).length, 0, "nothing sent without a person while review is on");
  const ok = await req("POST", `/api/google/send/${id}/approve`, cookie);
  assert.equal(ok.status, 200, await ok.text());
  assert.equal((await pool.query("select status from touches where id = $1", [id])).rows[0].status, "sent");
  await req("PUT", "/api/settings/google/sending", cookie, { review: false });
});

test("disconnect revokes the token at Google and forgets it", async () => {
  calls.length = 0;
  const r: any = await (await req("DELETE", "/api/settings/google", cookie)).json();
  assert.equal(r.revoked, true);
  assert.equal(new URLSearchParams(calls.find(c => c.url.startsWith("https://oauth2.googleapis.com/revoke"))!.body).get("token"), "rt-SECRET-123");
  assert.equal((await pool.query("select count(*)::int n from google_connections")).rows[0].n, 0);
});

test("linkedinContacts keeps an email message's channel (the Module 2 gap: every reply was stored as linkedin)", async () => {
  const slug = (await pool.query("select slug from workspaces where id = $1", [ws])).rows[0].slug;
  const tok = await token(["applicationEvents:write"], slug);
  const r = await app.request("/rest/linkedinContacts", { method: "POST", headers: { authorization: `Bearer ${tok}`, ...J, ...H }, body: JSON.stringify({ name: "Eve Mail", email: "eve@example.org",
    message: { id: "<msg-1@example.org>", at: "2026-12-19T18:00:00Z", body: "Sounds good.", direction: "in", channel: "email" } }) });
  assert.equal(r.status, 200);
  assert.equal((await pool.query("select channel from replies where provider_id = '<msg-1@example.org>'")).rows[0].channel, "email");
});
