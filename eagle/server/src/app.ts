import { accountTimeline, accountPage } from "./account_crm.ts";
import { partsRoutes } from "./service_parts.ts";
import { week } from "./week.ts";
import { Hono, type Context } from "hono";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { cors } from "hono/cors";
import { compress } from "hono/compress";
import { streamSSE } from "hono/streaming";
import { HttpError, withWorkspace, workspaceIdBySlug, isDemoWorkspace, demoWorkspaces, camelRow, type Tx } from "./db.ts";
import { resolveKey, allowed, actorOf, sha256, type ApiKey, type Actor } from "./keys.ts";
import { RESOURCES, emit, list, getOne, groupBy, write, patch, softDelete, type Resource } from "./rest.ts";
import { upsertLead, leadDetail, assertOneShotSystem } from "./hunts.ts";
import { legacyRest } from "./legacy_names.ts";
import { applyFact } from "./events.ts";
import { buildFeed, buildFeedPage, feedBody, parseHas, dropLight } from "./feed.ts";
import { clearLeadCache } from "./job_rules.ts";
import { accountData } from "./account_data.ts";
import { v2Hunts, v2Hunt } from "./v2.ts";
import { leadSources } from "./lead_sources_api.ts";
import { isPaused } from "./sources.ts";
import { isStartup } from "./lane_names.ts";
import { storedKind } from "./lead_label.ts";
import { versionMp4 } from "./oneshot.ts";
import { reviewQueue, stopRow, iterateRow, noteRow, pressRow, resumeRow, dropQueue, type QueueRow } from "./review.ts";
import { buildAccounts } from "./accounts.ts";
import { portfolioFrom } from "./portfolio.ts";
import { dealCache, parseWebhook, verifySignature, webhookSecret } from "./twenty_deals.ts";
import { campaignCounts } from "./campaigns.ts";
import { campaignsOverview } from "./campaign_data.ts";
import { campaignInbox, campaignStrip } from "./campaign_strip.ts";
import { applicationEvent, linkedinContact, slugOf } from "./tenant.ts";
import { listVideos, writeVideo } from "./videos.ts";
import { accountVideoLog, writeVideoSend } from "./video_log.ts";
import { accountCalls } from "./call_log.ts";
import { generationFor } from "./generation.ts";
import { goalsStrip, writeGoals } from "./goals.ts";
import { writeOutreach, patchOutreach, listOutreach, receiveInbound, patchInbound, listInbound, planJob, jobTimeline, importLinkedin, fireInterview, type Pending } from "./crm.ts";
import { asApp } from "./db.ts";
import { memberList } from "./workspace_list.ts";
import { signedInEmail, isPublicHost, sessionEmail, ensureWorkspace } from "./identity.ts";
import { trustedCaller } from "./caller.ts";
import { authRoutes } from "./auth.ts";
import { googleConnectRoutes } from "./google_connect.ts";
import { productRoutes } from "./product.ts";
import { ownerGateway } from "./owner_gateway.ts";
import { mailRelayRoute } from "./mailer.ts";
/** The signed-in person's role in a workspace (owner | member | viewer), or null when they are not a member. Owner-defined function, role eagle_app (migration 0079). */
const memberRole = async (ws: string, email: string): Promise<string | null> => (await asApp(async tx => (await tx.query("select ee_member_role($1, $2) role", [ws, email])).rows[0]))?.role ?? null;
import { subscribe, onResync, replay, subscriberCount, type StreamMsg } from "./stream.ts";
import { viewerRoutes, serveFile } from "./viewer.ts";
import { recordHubEvent, recordBeacon, accountHub, withHub } from "./learn_hub.ts";
import { accountCompany } from "./account_company.ts";
import { sendFileUrl, SEND_DIR, huntTakeFile, VIDEO_SLUG } from "./feed.ts";
import { join } from "node:path";
import { existsSync } from "node:fs";
import { OWNER } from "./owner.ts";
import { deploy } from "./deploy.ts";
import { parseImportBody, importLeads } from "./leads_import.ts";
import { openapi, docsPage } from "./openapi.ts";
/** fleet#9128: finished VSLs published to Eagle Eye (one <slug>.mp4 each; oneshot/video_publish.py writes here). */
export const VSL_DIR = process.env.EAGLE_VSL_DIR || "/var/lib/eagle-vsl";

export type Env = { Variables: { key: ApiKey } };

// Workspaces readable without a token (the feed, item detail, SSE). Ra binds the Tailscale IP only; in front of the public
// hostname this becomes Cloudflare Access + a member session. Comma list of slugs; empty = token required everywhere.
/** The tenants a signed-in person belongs to, the owner's own first, never a demo workspace (workspace_list.ts): the UI at / shows the first (Guest: only his). */
async function memberWorkspaces(email: string): Promise<{ slug: string; name: string }[]> {
  // membership is the gate (not EAGLE_OPEN_READ): a signed-in member reads their own workspaces; RLS still scopes every query to one workspace.
  const rows = await asApp(async tx => (await tx.query("select slug, name from ee_member_workspaces($1)", [email])).rows);
  return memberList(rows, await demoWorkspaces(), OWNER);   // the owner 12-13: no demo workspace for a signed-in member (workspace_list.ts)
}
const OPEN_READ = new Set((process.env.EAGLE_OPEN_READ ?? "").split(",").map(s => s.trim()).filter(Boolean));

/** An API key (ee_...) from Authorization or ?token=. Any other Bearer value is a sign-in session token (Better Auth bearer plugin) and is read by identity.ts. */
export const bearer = (c: Context) => { const t = (c.req.header("authorization") || "").replace(/^Bearer\s+/i, "") || c.req.query("token") || ""; return t.startsWith("ee_") ? t : ""; };

function resource(name: string): Resource {
  const r = RESOURCES[name];
  if (!r) throw new HttpError(404, `unknown object ${name}`);
  return r;
}
export function need(k: ApiKey, res: string, mode: "read" | "write") {
  if (!allowed(k.scopes, res, mode)) throw new HttpError(403, `token ${k.name} lacks ${res}:${mode}`);
}

/** Stripe-style Idempotency-Key: same key + same body replays the stored response; same key + new body is a 422. */
async function idempotent(c: Context<Env>, tx: Tx, run: () => Promise<{ status: number; body: unknown }>) {
  const key = c.req.header("idempotency-key");
  if (!key) return run();
  const hash = sha256(c.req.method + " " + c.req.path + "?" + new URL(c.req.url).search + "\n" + (await c.req.text()));
  const ins = await tx.query("insert into idempotency_keys (workspace_id, key, request_sha256) values ($1, $2, $3) on conflict do nothing returning key",
    [c.get("key").workspaceId, key, hash]);
  if (!ins.rowCount) {
    const prev = (await tx.query("select request_sha256, status_code, response from idempotency_keys where key = $1", [key])).rows[0];
    if (!prev.request_sha256.equals(hash)) throw new HttpError(422, "Idempotency-Key reused with a different request");
    return { status: prev.status_code, body: prev.response, replayed: true };
  }
  const out = await run();
  await tx.query("update idempotency_keys set status_code = $2, response = $3 where key = $1", [key, out.status, JSON.stringify(out.body)]);
  return out;
}

export async function readWorkspace(c: Context): Promise<{ ws: string; key: ApiKey | null }> {
  const tok = bearer(c);
  if (tok) {
    const k = await resolveKey(tok);
    if (!k) throw new HttpError(401, "invalid, expired or revoked token");
    need(k, "leads", "read");
    return { ws: k.workspaceId, key: k };
  }
  // identity: a Cloudflare Access email (never on a public host: anyone can forge the header there) or a sign-in session (cookie or bearer)
  const who = await signedInEmail(c);
  // no ?workspace= : a signed-in person gets their own tenant; only a request on the tailnet / behind Access with no identity at all gets the open-read default
  // fleet-7syx2v.1: the open-read default only for a caller on this box or the owner's own tailnet login through tailscale serve (caller.ts), never any tailnet node
  const open = !isPublicHost(c) && trustedCaller(c);
  if (who && !(await memberWorkspaces(who)).length && (await sessionEmail(c)) === who) await ensureWorkspace(who);   // a first sign-in makes its workspace
  const slug = c.req.query("workspace") || (who ? (await memberWorkspaces(who))[0]?.slug : "") || (open ? ([...OPEN_READ][0] ?? "") : "");
  // a demo workspace (made-up rows) is readable by anyone, on any host, and writable by no session: GET only, no identity needed
  const ws0 = slug ? await workspaceIdBySlug(slug) : null;
  if (ws0 && await isDemoWorkspace(ws0)) {
    if (!["GET", "HEAD", "OPTIONS"].includes(c.req.method)) throw new HttpError(403, `workspace ${slug} is a read-only demo`);
    return { ws: ws0, key: null };
  }
  // a workspace outside EAGLE_OPEN_READ needs an identity (or a bearer token above); on a public host nothing is open
  if (!slug || ((!open || !OPEN_READ.has(slug)) && !who)) throw new HttpError(401, "sign in, or Authorization: Bearer <token>");
  const ws = ws0;
  if (!ws) throw new HttpError(404, `no workspace ${slug}`);
  // they read only workspaces they are a member of (the owner: all of his). A service token has no email header and passes as before.
  const role = who ? await memberRole(ws, who) : null;
  if (who && !role) throw new HttpError(403, `${who} is not a member of workspace ${slug}`);
  // a viewer reads and never writes: every non-read method through a signed-in session is refused
  if (who && role === "viewer" && !["GET", "HEAD", "OPTIONS"].includes(c.req.method)) throw new HttpError(403, `${who} is a view-only member of workspace ${slug}`);
  return { ws, key: null };
}

/** T-005173: the owner's own recording data (take_api on Ra loopback); only his workspace. Shared by the product's UI_ONLY passthroughs and the internal console. */
export const recorderWs = async (c: Context) => {
  const { ws, key } = await readWorkspace(c);
  if ((await slugOf(ws)) !== OWNER) throw new HttpError(403, "recording belongs to another workspace");
  return key;
};
export const passOn = async (c: Context, url: string, init: RequestInit = {}) => {
  const r = await fetch(url, { ...init, signal: AbortSignal.timeout(90000) }).catch(() => null);
  if (!r) return c.json({ error: "take api unreachable" }, 502);
  const headers: Record<string, string> = {};
  for (const h of ["content-type", "content-length", "content-range", "accept-ranges"]) { const v = r.headers.get(h); if (v) headers[h] = v; }
  return new Response(r.body, { status: r.status, headers });
};
export const takeApi = () => "http://127.0.0.1:" + (process.env.TAKE_API_PORT || "8817");

/** The app shell both roles share: error mapping and the one-workspace-per-token guard. buildApp() adds the product routes, console.ts the internal ones. */
export function newApp() {
  const app = new Hono<Env>();

  app.onError((e, c) => {
    if (e instanceof HttpError) return c.json({ statusCode: e.status, error: e.message, ...e.extra }, e.status as any);
    const code = (e as any).cause?.code ?? (e as any).code;
    const msg = (e as any).cause?.message ?? e.message;
    if (code === "23505") return c.json({ statusCode: 409, error: msg }, 409);
    if (["23502", "23503", "23514", "22P02", "22007", "22008", "42703"].includes(code)) return c.json({ statusCode: 400, error: msg }, 400);
    if (/after calling end on the pool/.test(String((e as any)?.message))) return c.json({ statusCode: 503, error: "restarting, retry" }, 503);   // the old process draining while a deploy restarts it
    console.error(e);
    return c.json({ statusCode: 500, error: "internal error" }, 500);
  });

  // A token is bound to ONE workspace. Naming another with ?workspace= is a refusal, never a silent fallback to its own (Osman's agent token vs the owner's data, 12-07).
  app.use("*", async (c, next) => {
    const tok = bearer(c), want = c.req.query("workspace");
    if (tok && want) {
      const k = await resolveKey(tok);
      if (k && (await workspaceIdBySlug(want)) !== k.workspaceId) throw new HttpError(403, `this token is not for workspace ${want}`);
    }
    await next();
  });
  return app;
}

export function buildApp() {
  const app = newApp();
  legacyRest(app);   // the old REST names (huntItems, huntTypes) for one release, counted at /api/legacy-hits

  // sign-in (Better Auth under /api/auth/*), the product API (onboarding, plan, credits, settings, model key) and the web app shell
  googleConnectRoutes(app);   // Connect Google (migration 0097): before authRoutes, so its own consent callback is answered here and every other state goes to Better Auth
  authRoutes(app);
  ownerGateway(app);   // eagle-host only: the signed-in owner gets the full UI through eagle-edge (EAGLE_OWNER_EDGE); everyone else only the customer paths
  productRoutes(app);
  partsRoutes(app);   // the owner 12-20: Auto-Apply only, or all three (Auto-Apply, Direct Outreach, Personalized URL)
  mailRelayRoute(app);

  // ---------- public one-shot viewer + watch beacon (no token; see viewer.ts) ----------
  app.route("/", viewerRoutes());
  // UTO-13766: a student's Copy click on the Learning Hub (learn.utopiamodels.ai's Worker forwards it; no token, see learn_hub.ts)
  app.post("/api/learn/e", async c => {
    const raw = await c.req.text();
    if (raw.length > 4096) throw new HttpError(413, "body too large");
    let body: unknown;
    try { body = JSON.parse(raw || "{}"); } catch { throw new HttpError(400, "body is JSON"); }
    return c.json(await recordHubEvent(body), 202);
  });

  // Task 15: the module and learn-hub beacon (sites beacon/beacon.js through the page's own /api/e). No bearer token: the token is the signed `s`.
  app.post("/api/e", async c => {
    const raw = await c.req.text();
    if (raw.length > 4096) throw new HttpError(413, "body too large");
    let body: unknown;
    try { body = JSON.parse(raw || "{}"); } catch { throw new HttpError(400, "body is JSON"); }
    return c.json(await recordBeacon(body, c.req.raw.headers), 202);
  });

  // UTO-13003: Twenty's webhook (docs.twenty.com/developers/api-and-webhooks/webhooks). No bearer token: Twenty signs the body
  // (X-Twenty-Webhook-Signature = HMAC-SHA256 of "<X-Twenty-Webhook-Timestamp>:<body>" with the webhook secret). A deal event updates
  // the deal cache at once; anything else is acknowledged and ignored. An unsigned or wrongly signed call is refused, nothing changes.
  app.post("/api/twenty/webhook", async c => {
    const body = await c.req.text();
    if (body.length > 1_000_000) return c.json({ error: "body too large" }, 413);
    const secret = await webhookSecret();
    if (!secret || !verifySignature(secret, c.req.header("x-twenty-webhook-timestamp"), body, c.req.header("x-twenty-webhook-signature")))
      return c.json({ error: "bad signature" }, 401);
    let parsed: any;
    try { parsed = JSON.parse(body); } catch { return c.json({ error: "not json" }, 400); }
    const [event, record] = parseWebhook(parsed);
    return c.json({ ok: true, event, applied: dealCache.apply(event, record) });
  });

  // T-005038: the Clients tab (living client plans) and the the owner records queue -> eagle/clients/clients.py on Ra loopback :8099.
  // the owner's own business: only his workspace reads it; any other tenant gets an empty view.
  app.use("/api/clients/*", cors({ origin: "*", allowMethods: ["GET", "POST"], allowHeaders: ["Content-Type"], exposeHeaders: ["Content-Type"] }));
  app.on(["GET", "POST"], ["/api/clients", "/api/clients/take"], async c => {
    const { ws } = await readWorkspace(c);
    if ((await slugOf(ws)) !== OWNER) return c.json({ plans: [], owner_records: [], owner_waiting: [], slots: 2 });
    const path = new URL(c.req.url).pathname;
    if ((c.req.method === "POST") !== (path === "/api/clients/take")) return c.json({ error: "not found" }, 404);
    const r = await fetch("http://127.0.0.1:" + (process.env.CLIENTS_API_PORT || "8099") + path, { method: c.req.method, headers: { "content-type": "application/json" }, body: c.req.method === "POST" ? await c.req.text() : undefined, signal: AbortSignal.timeout(20000) }).catch(() => null);
    if (!r) return c.json({ error: "clients api unreachable" }, 502);
    return new Response(await r.text(), { status: r.status, headers: { "content-type": "application/json" } });
  });
  // fleet#10586: the public hostname sends every /api/ path here, but these live only in the UI server (eagle/ui/server.py, :8797), so the Active view, Money, Job hunt,
  // Calls, the health strip, Systems, Playbooks and the sent-resume links answered 404 on app.eagleeye.sh. They are the owner's own data: his workspace only.
  const uiLocal = () => process.env.EAGLE_UI_LOCAL || deploy("uiLocal", "http://127.0.0.1:8797");
  const UI_ONLY = ["/api/active", "/api/money", "/api/job-search", "/api/jobhunt", "/api/calls", "/api/slo", "/api/systems", "/api/kit", "/api/live_submission"];   // fleet#10617: /api/record/queue (the /record ranking, the gold chip on hunt rows)
  app.get("/api/resume/pdf/:file", async c => {
    const h = c.req.param("file").match(/^([0-9a-f]{12})(?:\.pdf)?$/)?.[1];
    if (!h) throw new HttpError(404, "not found");
    await recorderWs(c);
    return passOn(c, uiLocal() + "/api/resume/pdf/" + h + ".pdf");
  });
  for (const p of UI_ONLY) app.get(p, async c => { await recorderWs(c); return passOn(c, uiLocal() + p + new URL(c.req.url).search); });
  // fleet-dsw3z (the owner 12-14: "I also want to monitor Max's messages"): the account's live thread, every channel (eagle/ui account_page.build), for the
  // app's account screen. The owner's own data: his workspace only.
  // fleet#17290: the account page's data on a self-host (EAGLE_SELFHOST_UI=1), from this server's own tables (account_data.ts). The hosted app's Python
  // UI server answers /account-data with the owner's live threads, so off a self-host this stays a 404 here.
  const selfHostUi = () => process.env.EAGLE_SELFHOST_UI === "1";
  app.get("/account-data/_list", async c => { if (!selfHostUi()) return c.json({ error: "not found" }, 404); await readWorkspace(c); return c.json({ rows: [] }); });
  app.get("/account-data/:ref", async c => {
    if (!selfHostUi()) return c.json({ error: "not found" }, 404);
    const { ws } = await readWorkspace(c);
    const d = await accountData(ws, c.req.param("ref"));
    return d ? c.json(d) : c.json({ error: "no account " + c.req.param("ref") }, 404);
  });
  app.get("/api/account-thread/:ref", async c => { await recorderWs(c); return passOn(c, uiLocal() + "/account-data/" + encodeURIComponent(c.req.param("ref"))); });
  app.use("/api/*", cors({ origin: "*", allowMethods: ["GET"], exposeHeaders: ["Content-Type"] }));

  // knowledge#19636: every one-shot send with viewed / replied / interview and the counts (take_api.py /readout, read only).
  app.get("/api/readout", async c => {
    await recorderWs(c);   // fleet-7syx2v.1: the owner's sends and who viewed them; it answered any tailnet node with no login
    const r = await fetch("http://127.0.0.1:" + (process.env.TAKE_API_PORT || "8817") + "/readout", { signal: AbortSignal.timeout(20000) }).catch(() => null);
    if (!r) return c.json({ error: "take api unreachable" }, 502);
    return new Response(await r.text(), { status: r.status, headers: { "content-type": "application/json" } });
  });

  app.get("/healthz", async c => {
    const ws = await workspaceIdBySlug(OWNER);
    return c.json({ ok: true, workspace: !!ws, sse_clients: subscriberCount(), at: new Date().toISOString() });
  });

  // ---------- read side for the UI ----------
  // ?page=&size= (default size 10) + kind=upwork|founder|job, state=posted|building|recorded|sent (the owner 12-01), posted=hour|today|week (since=<ISO start of the viewer's today>), q= -> one page and its total;
  // all=1 keeps the posts the list hides (declined/unfit), rejected=1 adds the fit-rejected rows (fleet#2022: the upwork intake and feed pollers read pages, not the 9.5 MB whole feed);
  // without page it is the whole feed (the stuck alarm reads that)
  app.get("/api/feed", async c => {
    const { ws } = await readWorkspace(c);
    const g = (k: string) => c.req.query(k) || undefined, pg = Number(c.req.query("page"));
    if (!pg) {
      const body = feedBody(ws);
      if (body) return c.body(body, 200, { "content-type": "application/json" });
      return c.json(await buildFeed(ws));
    }
    return c.json(await buildFeedPage(ws, { page: pg, size: Number(c.req.query("size")) || 10, kind: storedKind(g("kind")), market: g("market"), state: g("state"), posted: g("posted"), since: g("since"), q: g("q"), all: g("all") === "1", rejected: g("rejected") === "1" }));
  });
  // knowledge#19850: send / reply / call counts of one campaign hunt (campaigns.ts)
  // fleet-u79fj: the campaigns overview (Utopia email, SalesBlaster email, LinkedIn: totals over 7 days + the daily series), campaign_data.ts
  app.get("/api/campaigns/inbox", async c => { const { ws } = await readWorkspace(c); return c.json(await campaignInbox(ws)); });   // the owner 12-20: every campaign reply, newest first
  app.get("/api/campaigns/strip", async c => { const { ws } = await readWorkspace(c); return c.json(await campaignStrip(ws)); });   // the owner 12-20: the 4 campaign cards over all leads
  app.get("/api/campaigns/overview", async c => { const { ws } = await readWorkspace(c); return c.json(await campaignsOverview(ws)); });
  app.get("/api/campaigns", async c => { const { ws } = await readWorkspace(c); return c.json(await withWorkspace(ws, tx => campaignCounts(tx, c.req.query()))); });
  // the sent VSL file itself (knowledge#18576): one data path for the hunt detail page; only a *.mp4 that sits in the sender's own folder
  // fleet#9128 + T-100187 (study fix D, RC4): ONE route for every finished VSL, byte ranges. A VSL published to Eagle Eye (VSL_DIR/<slug>.mp4, written by
  // oneshot/video_publish.py: client VSLs on an account row) first; else take_api resolves the job record's full_mp4, then the send file, then the hunt take,
  // then the intro render (a claimed client VSL: its vsl_mode record); a hunt take take_api cannot read is served from this box's public hunts folder.
  app.get("/api/vsl/file/:slug", async c => {
    await readWorkspace(c);
    const slug = c.req.param("slug");
    if (!VIDEO_SLUG.test(slug)) throw new HttpError(404, "not found");
    const own = join(VSL_DIR, slug.replace(/\.mp4$/, "") + ".mp4");
    if (existsSync(own)) return serveFile(c, own);
    const range = c.req.header("range");
    const r = await fetch(takeApi() + "/vsl/video?job=" + encodeURIComponent(slug), { headers: range ? { range } : {}, signal: AbortSignal.timeout(90000) }).catch(() => null);
    if (r && (r.status === 200 || r.status === 206 || r.status === 416)) {
      const headers: Record<string, string> = { "cache-control": "public, max-age=300" };
      for (const h of ["content-type", "content-length", "content-range", "accept-ranges"]) { const v = r.headers.get(h); if (v) headers[h] = v; }
      return new Response(r.body, { status: r.status, headers });
    }
    await r?.body?.cancel().catch(() => undefined);
    const take = huntTakeFile(slug);
    if (!take) throw new HttpError(404, "no video");
    return serveFile(c, take);
  });
  // fleet#10617: only a *.mp4 name; a bare "/api/vsl/:file" also caught /api/vsl/review and /api/vsl/videos (registered later or not at all) and answered 404
  app.get("/api/vsl/:file{[A-Za-z0-9][A-Za-z0-9._-]{0,80}\\.mp4}", async c => { const u = sendFileUrl(c.req.param("file")); if (!u) throw new HttpError(404, "not found"); return serveFile(c, join(SEND_DIR, u.slice("/api/vsl/".length))); });
  // who is signed in (Cloudflare Access) and which tenants they may switch between; the one UI at / filters by this (fleet#6125)
  const meHandler = async (c: Context) => {
    const email = await signedInEmail(c);
    if (email && !(await memberWorkspaces(email)).length && (await sessionEmail(c)) === email) await ensureWorkspace(email);
    const workspaces = email ? await memberWorkspaces(email) : await demoWorkspaces();   // a visitor with no identity still sees the open demo workspace
    const want = c.req.query("workspace");
    return c.json({ email: email || null, workspaces, current: (want && workspaces.some(w => w.slug === want) ? want : email ? workspaces[0]?.slug : null) ?? null });
  };
  app.get("/api/me", meHandler);
  app.get("/api/v2/me", meHandler);
  // fleet#6125: the tenant's videos (a hunt row shows its own; the rest list under Clips) and the Goals strip (generic: whoever the workspace is)
  app.get("/api/videos", async c => { const { ws } = await readWorkspace(c); return c.json(await withWorkspace(ws, tx => listVideos(tx))); });
  // how a hunt's one-shot and VSL were generated (the Data panel under VSL on the hunt page): the package's generation.json, 200 with {} (not built yet) when the hunt has no package; a package without generation.json gets its record built from its files
  app.get("/api/generation/:key", async c => { const { ws } = await readWorkspace(c); if ((await slugOf(ws)) !== OWNER) throw new HttpError(403, "generation records belong to another workspace"); const g = await generationFor(c.req.param("key")); if (!g) return c.json({}); return c.json(g); });   // no package yet is an answer (200, empty), not a 404: the browser logs every 404 as a console error on the hunt page (crawl rule console)
  app.get("/api/goals", async c => { const { ws } = await readWorkspace(c); return c.json(goalsStrip(await slugOf(ws))); });
  app.get("/api/accounts", async c => { const { ws } = await readWorkspace(c); return c.json(await buildAccounts(ws, parseHas(c.req.query("has")))); });   // UTO-17236: ?has=video,demo
  // UTO-12678: the Accounts tab's Book view (HubSpot Customer Success workspace): every account scored, band, value, last touch, next action, sorted by
  // value x (100 - health), plus the book summary (bands, at-risk share, due today / overdue). The account digest (account_review.py) reads the same list.
  // UTO-13003: the Twenty deal cache as the server holds it (owner workspace only): every deal, when it was last read in full, the last error.
  app.get("/api/twenty/deals", async c => {
    const { ws } = await readWorkspace(c);
    if ((await slugOf(ws)) !== OWNER) return c.json({ deals: [], loadedAt: null, lastError: null });
    const deals = await dealCache.all();
    return c.json({ deals, loadedAt: dealCache.loadedAt ? new Date(dealCache.loadedAt).toISOString() : null, lastError: dealCache.lastError });
  });
  app.get("/api/portfolio", async c => { const { ws } = await readWorkspace(c); return c.json({ ...portfolioFrom((await buildAccounts(ws)).rows), built: new Date().toISOString() }); });
  app.get("/api/items", async c => {
    const { ws } = await readWorkspace(c);
    const limit = Math.min(Number(c.req.query("limit")) || 100, 500);
    const before = c.req.query("before");
    const rows = await withWorkspace(ws, async tx => (await tx.query(
      `select * from feed_rows ${before ? "where (signal_at, id) < (select signal_at, id from leads where id = $2)" : ""} order by signal_at desc, id desc limit $1`,
      before ? [limit, before] : [limit])).rows);
    return c.json({ data: { items: rows.map(camelRow) } });
  });
  app.get("/api/items/:id", async c => {
    const { ws } = await readWorkspace(c);
    return c.json({ data: { item: await withWorkspace(ws, tx => leadDetail(tx, c.req.param("id"), 1)) } });
  });
  const streamHandler = async (c: Context) => {
    const { ws } = await readWorkspace(c);
    const last = c.req.header("last-event-id") || c.req.query("last_event_id") || null;
    return streamSSE(c, async s => {
      let sent = last || "";
      const queue: StreamMsg[] = [];
      let wake: (() => void) | null = null;
      const off = subscribe(ws, m => { queue.push(m); wake?.(); });
      let resync = false;
      const offResync = onResync(() => { resync = true; wake?.(); });
      s.onAbort(() => { off(); offResync(); wake?.(); });
      const send = async (m: StreamMsg) => { if (m.id <= sent) return; sent = m.id; await s.writeSSE({ id: m.id, event: m.type, data: JSON.stringify(m.data) }); };
      await s.writeSSE({ event: "ready", data: JSON.stringify({ workspace: ws, replay_from: last }) });
      for (const m of await replay(ws, last)) await send(m);
      const hb = setInterval(() => { s.write(": hb\n\n").catch(() => {}); }, 25_000);
      try {
        while (!s.aborted) {
          while (queue.length) await send(queue.shift()!);
          if (resync) {   // the LISTEN connection was down: replay what it missed, then tell the page to re-read its feed
            resync = false;
            if (sent) for (const m of await replay(ws, sent)) await send(m);
            await s.writeSSE({ event: "resync", data: JSON.stringify({ at: new Date().toISOString() }) });
            continue;
          }
          let t: NodeJS.Timeout | undefined;
          await new Promise<void>(r => { wake = r; t = setTimeout(r, 30_000); });
          clearTimeout(t);
          wake = null;
        }
      } finally { clearInterval(hb); off(); offResync(); }
    });
  };
  app.get("/api/stream", streamHandler);

  // ---------- /api/v2: the one paged API (web page and Expo app); docs/features/eagle-upgrades/api-v2.md ----------
  app.use("/api/v2/queue", compress());     // the app reads the whole queue on roaming data: 462 KB of JSON shrinks ~8x
  const legacyHits = { hunts: 0, since: new Date().toISOString() };
  app.get("/api/v2/legacy-hits", c => c.json(legacyHits));   // the readback for the contract step: calls to the old /api/v2/hunts name since this process started
  // Rename S2 (fleet#14328, Parallel Change): /api/v2/leads is the name; /api/v2/hunts is the same handler kept until the access log shows no caller (counted below)
  for (const base of ["leads", "hunts"] as const) {
    if (base === "hunts") { const hit = async (c: any, next: any) => { legacyHits.hunts++; await next(); }; app.use("/api/v2/hunts/*", hit); }
    app.use(`/api/v2/${base}`, compress());     // fleet#2097: the owner reads this on per-MB roaming data; 77 KB of JSON shrinks ~8x
    app.use(`/api/v2/${base}/:id`, compress());
    app.get(`/api/v2/${base}`, async c => {
      const { ws } = await readWorkspace(c);
      const g = (k: string) => c.req.query(k) || undefined;
      return c.json(await v2Hunts(ws, { cursor: g("cursor"), limit: Number(c.req.query("limit")) || 10, kind: storedKind(g("kind")), market: g("market"), state: g("state"), posted: g("posted"), since: g("since"), q: g("q"), warm: c.req.query("warm") === "1", active: c.req.query("active") === "1", open: c.req.query("open") === "1", recorded: c.req.query("video") === "recorded", has: parseHas(c.req.query("has")), bucket: ["sending", "not_sending"].includes(c.req.query("bucket") ?? "") ? c.req.query("bucket") as "sending" | "not_sending" : undefined, lane: g("lane") }));
    });
    // the type registry and the versions (docs/features/hunt-types.md section 7): per type the live build and video version, the hunts, the results per version; and the changelog, newest first
    if (base === "leads") for (const p of ["/api/lead-sources", "/api/hunt-types"]) app.get(p, async c => { const { ws } = await readWorkspace(c); return c.json(await leadSources(ws)); });
    app.get(`/api/v2/${base}/:id`, async c => {
      const { ws } = await readWorkspace(c);
      const h = await v2Hunt(ws, c.req.param("id"));
      if (!h) throw new HttpError(404, "no such hunt");
      return c.json(h);
    });
    // one version of the hunt's one-shot video (fleet#2097): the hunt page plays each version from here, byte ranges for Safari
    app.get(`/api/v2/${base}/:id/versions/:n/video`, async c => {
      const { ws } = await readWorkspace(c);
      const id = c.req.param("id"), n = Number(c.req.param("n"));
      if (!/^[0-9a-f-]{36}$/i.test(id) || !Number.isInteger(n)) throw new HttpError(404, "no such version");
      const f = await versionMp4(ws, id, n);
      if (!f) throw new HttpError(404, "no video for this version");
      return serveFile(c, f);
    });
    // a founder hunt row's script (fleet#2066): the package's entire-script.md, named by the slug the founder build stamped on the row
    app.get(`/api/v2/${base}/:id/script`, async c => {
      const { ws } = await readWorkspace(c);
      const h = await v2Hunt(ws, c.req.param("id"));
      const slug = h?.founder?.script_slug;
      if (!slug || !/^fd-[a-z0-9-]+$/.test(slug)) throw new HttpError(404, "no script on this hunt");
      const f = join(process.env.ONESHOT_PKG_ROOT || join(homedir(), "oneshot/packages"), slug, "entire-script.md");
      if (!existsSync(f)) throw new HttpError(404, "script not on this host");
      return c.text(readFileSync(f, "utf8"));
    });
    // the founder lane records which resume file went out on a hunt and when (ADR 0029 item 1)
    app.post(`/api/v2/${base}/:id/resume`, async c => {
      const key = await recorderWs(c);
      if (key) need(key, "leads", "write");
      if (!(c.req.header("content-type") || "").startsWith("application/json")) throw new HttpError(415, "send application/json");
      const { ws } = await readWorkspace(c), id = c.req.param("id");
      const b: any = await c.req.json().catch(() => ({}));
      const file = String(b.file ?? "").trim();
      if (!file || file.length > 300) throw new HttpError(400, "file: the resume file name that was sent (1-300 chars)");
      const at = b.sent_at ? String(b.sent_at) : new Date().toISOString();
      if (Number.isNaN(Date.parse(at))) throw new HttpError(400, "sent_at must be an ISO timestamp");
      try { await resumeRow(ws, id, file, new Date(at).toISOString(), String(b.by ?? "founder").slice(0, 40)); }
      catch (e: any) { if (e.status === 404) throw new HttpError(404, "no such hunt"); throw e; }
      return c.json({ ok: true, file, sent_at: new Date(at).toISOString() });
    });
  }
  // ---------- the VSL review queue (the owner 12-01, fleet#2097): one list, ordered only by status; Send / Iterate / Stop / note on a row ----------
  app.get("/api/v2/queue", async c => {
    const { ws } = await readWorkspace(c);
    const items = await reviewQueue(ws);
    const counts: Record<string, number> = {}; for (const r of items) counts[r.status] = (counts[r.status] ?? 0) + 1;
    return c.json({ items, counts, at: new Date().toISOString() });
  });
  app.get("/api/v2/queue/:id", async c => {
    const { ws } = await readWorkspace(c);
    const r = (await reviewQueue(ws)).find(x => x.id === c.req.param("id"));
    if (!r) throw new HttpError(404, "no such row in the queue");
    return c.json(r);
  });
  app.post("/api/v2/queue/:id/:action{send|iterate|stop|note|apply}", async c => {
    const key = await recorderWs(c);
    if (key) need(key, "leads", "write");
    if (!(c.req.header("content-type") || "").startsWith("application/json")) throw new HttpError(415, "send application/json");
    const { ws } = await readWorkspace(c), id = c.req.param("id"), action = c.req.param("action");
    const b: any = await c.req.json().catch(() => ({}));
    dropQueue();
    const row: QueueRow | undefined = (await reviewQueue(ws)).find(x => x.id === id);
    if (!row) throw new HttpError(404, "no such row in the queue");
    const text = String(b.feedback ?? b.reason ?? "").trim().slice(0, 4000);
    const job = row.job_ref ?? row.id;
    const toPipeline = async (path: string, body: object) => {   // the pipeline answers 409 + {ok:false,error} when it refuses (nothing sent)
      const r = await fetch(takeApi() + path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ job, id: row.id, kind: row.kind, by: OWNER, ...body }), signal: AbortSignal.timeout(60000) }).catch(() => null);
      return { status: r?.status ?? 0, body: r ? await r.json().catch(() => ({})) : { error: "take api unreachable" } };
    };
    if (action === "stop") {
      if (!text) throw new HttpError(400, "Stop needs a reason");
      await stopRow(ws, id, text);
      const p = await toPipeline("/vsl/stop", { reason: text });
      return c.json({ ok: true, status: "stopped", pipeline: p.status === 404 ? "no stop entry yet: the row is stopped here and never sent from here" : p });
    }
    if (action === "note") {
      if (!text) throw new HttpError(400, "a note needs text");
      await noteRow(ws, id, Number(b.v) || row.version || 1, text);
      return c.json({ ok: true });
    }
    if (row.status === "stopped" || row.status === "dropped") throw new HttpError(409, `this row is ${row.status}: it is never rebuilt or sent`);
    if (action === "iterate") {
      if (!text) throw new HttpError(400, "Iterate needs feedback");
      await iterateRow(ws, id, row.version || 1, text);
      let p = await toPipeline("/vsl/iterate", { feedback: text, text, from_version: row.version });
      if (p.status === 404) p = await toPipeline("/vsl/feedback", { text });   // until the iterate entry point lands, the existing per-video feedback is saved on the job
      return c.json({ ok: p.status >= 200 && p.status < 300, status: "building", pipeline: p }, p.status >= 200 && p.status < 300 ? 200 : 502);
    }
    if (action === "apply") {   // the owner's Send on a row whose ATS application is prepared (ats_intake.py), whether or not its video is ready: submits THAT one application, nothing else
      if (!/^prepared/.test(String(row.application?.state ?? "")) || row.application?.submitted) throw new HttpError(409, "no prepared application on this row (or it was already submitted)");
      const p = await toPipeline("/vsl/apply", {});
      await pressRow(ws, id, "review.apply", { pipeline: p.status });
      return c.json({ ok: p.status >= 200 && p.status < 300, pipeline: p }, p.status >= 200 && p.status < 300 ? 200 : 502);
    }
    if (row.status !== "ready") throw new HttpError(409, `only a Ready row can be sent (this one is ${row.status})`);
    const ver = Number(b.version) || undefined;   // the version the owner is looking at (several AI variants side by side): that file goes out, never "the latest"
    let p = await toPipeline("/vsl/send", ver ? { version: ver } : {});
    if (p.status === 404) p = await toPipeline("/vsl/approve", {});   // until the send-one entry point lands, the existing approve releases this one job's video
    await pressRow(ws, id, "review.send", { pipeline: p.status });
    return c.json({ ok: p.status >= 200 && p.status < 300, pipeline: p }, p.status >= 200 && p.status < 300 ? 200 : 502);
  });
  // the pipeline's own review view (take API), and one kept version of a video by its number (the owner sees every version with his note on it)
  app.get("/api/v2/stream", streamHandler);

  // ---------- the documented product API (OpenAPI 3.1) and the adapter feed ----------
  app.get("/api/v2/openapi.json", c => c.json(openapi(new URL(c.req.url).origin)));
  app.get("/api/v2/docs", c => c.html(docsPage()));
  // POST /api/v2/leads/import: a JSON array or a CSV of Leads from any source, written into the KEY's workspace, idempotent by (workspace, source, external_id)
  app.post("/api/v2/leads/import", async c => {
    const tok = bearer(c), k = tok ? await resolveKey(tok) : null;
    if (!k) throw new HttpError(401, tok ? "invalid, expired or revoked token" : "Authorization: Bearer <token> required");
    need(k, "leads", "write");
    const text = await c.req.text();
    if (text.length > 5_000_000) throw new HttpError(413, "body too large");
    const rows = parseImportBody(c.req.header("content-type") || "", text);
    const out = await withWorkspace(k.workspaceId, tx => importLeads(tx, k.workspaceId, actorOf(k), rows));
    if (out.created || out.updated) { dropLight(); clearLeadCache(); }   // fleet#17273: the Leads list and the Data counts show the import at once, not after their cache window
    return c.json(out, out.created || out.updated || out.unchanged || !out.failed ? 200 : 422);
  });

  // ---------- REST (token required) ----------
  app.use("/rest/*", async (c, next) => {
    const tok = bearer(c);
    const k = tok ? await resolveKey(tok) : null;
    if (!k) throw new HttpError(401, tok ? "invalid, expired or revoked token" : "Authorization: Bearer <token> required");
    c.set("key", k);
    await next();
  });

  const ctx = (c: Context<Env>) => { const k = c.get("key"); return { k, ws: k.workspaceId, actor: actorOf(k) as Actor }; };
  const writeOne = (tx: Tx, name: string, ws: string, actor: Actor, body: any, upsert: boolean) =>
    name === "leads" ? upsertLead(tx, ws, actor, body, upsert) : write(tx, resource(name), ws, actor, body, upsert);
  /** A paused source family writes no new lead (Settings > Job boards and filters; the matcher and product_extra already honor it): true when this lead body names a paused type. The type is normalized the way the write path does (startup is founder); an unknown type is never paused here and fails the write's own 400. */
  const pausedLead = async (ws: string, b: any) => { const raw = typeof b?.leadSource === "string" ? b.leadSource.trim() : null, t = raw && (isStartup(raw) || ["sprint", "funding", "job_post", "egypt_jobs"].includes(raw) ? "founder" : raw); return !!t && await isPaused(ws, t); };
  const respond = (c: Context, out: { status: number; body: unknown; replayed?: boolean }) => {
    if (out.replayed) c.header("Idempotent-Replayed", "true");
    return c.json(out.body as any, out.status as any);
  };

  // ---------- CRM (eagle/server/PERSON-API.md): outreach, inbound, the plan per job, the LinkedIn export ----------
  // Registered before the generic /rest/:obj routes. An interview status change texts the owner AFTER the commit (interview.ts); ?dryRun=true (or EAGLE_INTERVIEW_DRYRUN=1) texts nobody.
  const dry = (c: Context) => c.req.query("dryRun") === "true" || c.req.header("x-dry-run") === "1" || process.env.EAGLE_INTERVIEW_DRYRUN === "1";
  const crm = async (c: Context<Env>, res: string, mode: "read" | "write", fn: (tx: Tx, ws: string, actor: Actor, pending: Pending[]) => Promise<any>, status = 200) => {
    const { k, ws, actor } = ctx(c); need(k, res, mode);
    const pending: Pending[] = [];
    const out = await withWorkspace(ws, tx => fn(tx, ws, actor, pending));
    const texts = []; for (const p of pending) { const t = await fireInterview(ws, actor, p, dry(c)); if (t) texts.push(t); }
    return c.json(texts.length ? { ...out, interviewText: texts[0] } : out, status as any);
  };
  const many = (b: any) => { const a = Array.isArray(b) ? b : [b]; if (a.length > 200) throw new HttpError(400, "at most 200 per call"); return a; };
  app.get("/rest/inbound", c => crm(c, "inbound", "read", tx => listInbound(tx, c.req.query())));
  app.post("/rest/inbound", async c => { const b = many(await c.req.json()); return crm(c, "inbound", "write", async (tx, ws, a, p) => { const r = []; for (const x of b) r.push(await receiveInbound(tx, ws, a, x, p)); return { data: { inbound: r.map(x => x.row), statuses: r.map(x => x.status) } }; }, 201); });
  app.patch("/rest/inbound/:id", async c => { const b = await c.req.json(); return crm(c, "inbound", "write", async (tx, ws, a, p) => ({ data: { inbound: await patchInbound(tx, ws, a, c.req.param("id"), b, p) } })); });
  app.post("/rest/goals", async c => { const b = await c.req.json(); return crm(c, "goals", "write", async (_tx, ws) => ({ data: writeGoals(await slugOf(ws), b) }), 200); });
  app.get("/rest/videos", c => crm(c, "videos", "read", async tx => ({ data: await listVideos(tx) })));
  // UTO-13607: the account video log. POST one or many sends ({accountRef, title, url, channel, sentAt, source, ...}); GET an account's
  // sends with Loom-style stats (views, plays, watch %, last viewed, per viewer). ?also=<ref,ref> adds the account's other ids/name.
  app.post("/rest/videoSends", async c => { const b = many(await c.req.json()); return crm(c, "videos", "write", async (tx, ws, a) => { const r = []; for (const x of b) r.push(await writeVideoSend(tx, ws, a, x)); return { data: { videoSends: r } }; }, 200); });
  app.get("/rest/accounts/:id/calls", c => crm(c, "touches", "read", async tx => ({ data: await accountCalls(tx, [c.req.param("id"), ...String(c.req.query("also") || "").split(",")]) })));
  app.get("/rest/accounts/:id/videos", c => crm(c, "videos", "read", async tx => ({ data: await accountVideoLog(tx, [c.req.param("id"), ...String(c.req.query("also") || "").split(",")]) })));
  app.post("/rest/videos", async c => { const b = many(await c.req.json()); return crm(c, "videos", "write", async (tx, ws, a) => { const r = []; for (const x of b) r.push(await writeVideo(tx, ws, a, x)); return { data: { videos: r } }; }, 200); });
  app.get("/rest/outreach", c => crm(c, "outreach", "read", tx => listOutreach(tx, c.req.query())));
  app.post("/rest/outreach", async c => { const b = many(await c.req.json()); return crm(c, "outreach", "write", async (tx, ws, a, p) => { const r = []; for (const x of b) r.push(await writeOutreach(tx, ws, a, x, p)); return { data: { outreach: r.map(x => x.row), statuses: r.map(x => x.status) } }; }, 201); });
  app.patch("/rest/outreach/:id", async c => { const b = await c.req.json(); return crm(c, "outreach", "write", async (tx, ws, a, p) => ({ data: { outreach: await patchOutreach(tx, ws, a, c.req.param("id"), b, p) } })); });
  app.get("/rest/jobs/:jobId", c => crm(c, "outreach", "read", async tx => ({ data: await jobTimeline(tx, c.req.param("jobId")) })));
  app.post("/rest/jobs/:jobId/plan", async c => { const b = await c.req.json().catch(() => ({})); return crm(c, "outreach", "write", async (tx, ws, a) => ({ data: await planJob(tx, ws, a, c.req.param("jobId"), { jobDetail: b.jobDetail }) })); });
  app.post("/rest/linkedinImport", async c => { const b = await c.req.json(); return crm(c, "people", "write", async (tx, ws, a) => ({ data: await importLinkedin(tx, ws, a, b) })); });

  // metadata (eagle hunt publish)
  app.get("/rest/metadata/leadSources", async c => { const { k, ws } = ctx(c); need(k, "leadSources", "read"); return c.json(await withWorkspace(ws, tx => list(tx, RESOURCES.leadSources, c.req.query()))); });
  app.post("/rest/metadata/leadSources", async c => {
    const { k, ws, actor } = ctx(c); need(k, "leadSources", "write");
    const body = await c.req.json();
    return respond(c, await withWorkspace(ws, tx => idempotent(c, tx, async () => {
      const r = await write(tx, RESOURCES.leadSources, ws, actor, body, true);
      return { status: r.status === "created" ? 201 : 200, body: { data: { createLeadSource: camelRow(r.row) }, status: r.status } };
    })));
  });

  app.post("/rest/batch/:obj", async c => {
    const name = c.req.param("obj"); resource(name);
    const { k, ws, actor } = ctx(c); need(k, name, "write");
    const body = await c.req.json();
    if (!Array.isArray(body) || body.length > 200) throw new HttpError(400, "batch body is an array of at most 200 records");
    const upsert = c.req.query("upsert") === "true";
    const plural = resource(name).plural;
    let skip: boolean[] = body.map(() => false);
    if (name === "leads") { const seen = new Map<string, boolean>(); skip = []; for (const b of body) { const k2 = JSON.stringify(b?.leadSource ?? null); if (!seen.has(k2)) seen.set(k2, await pausedLead(ws, b)); skip.push(seen.get(k2)!); } }   // one lookup per distinct type, not per record   // read before the write transaction
    return respond(c, await withWorkspace(ws, tx => idempotent(c, tx, async () => {
      const rows: any[] = [], counts: Record<string, number> = { created: 0, updated: 0, unchanged: 0 };
      for (const [i, b] of body.entries()) { if (skip[i]) { counts.skipped = (counts.skipped ?? 0) + 1; rows.push({ _status: "skipped" }); continue; } const r = await writeOne(tx, name, ws, actor, b, upsert); counts[r.status]++; rows.push({ ...camelRow(r.row), _status: r.status }); }
      return { status: 201, body: { data: { ["create" + plural[0].toUpperCase() + plural.slice(1)]: rows }, counts } };
    })));
  });

  app.get("/rest/:obj", async c => {
    const name = c.req.param("obj"), r = resource(name); const { k, ws } = ctx(c); need(k, name, "read");
    if (name === "events" && c.req.query("starting_after") && !c.req.query("order_by")) {
      // replay: GET /rest/events?starting_after=<uuidv7> (the SSE cursor), oldest first
      const after = c.req.query("starting_after")!;
      const limit = Math.min(Number(c.req.query("limit")) || 200, 1000);
      const rows = await withWorkspace(ws, async tx => (await tx.query("select * from events where id > $1 order by id limit $2", [after, limit])).rows);
      return c.json({ data: { events: rows.map(camelRow) }, pageInfo: { hasNextPage: rows.length === limit, endCursor: rows.at(-1)?.id ?? null } });
    }
    return c.json(await withWorkspace(ws, tx => list(tx, r, c.req.query())));
  });
  app.get("/rest/:obj/groupBy", async c => {
    const name = c.req.param("obj"), r = resource(name); const { k, ws } = ctx(c); need(k, name, "read");
    return c.json(await withWorkspace(ws, tx => groupBy(tx, r, c.req.query("field"), c.req.query("filter"))));
  });
  // plan Task 16: the account timeline is the person's Twenty Event rows, keyed by its Twenty id
  app.get("/rest/accounts/:id/timeline", async c => {
    const { k } = ctx(c); need(k, "accounts", "read");
    const { ws } = ctx(c); const hub = await withWorkspace(ws, tx => accountHub(tx, [c.req.param("id")]));
    return c.json({ data: { timeline: withHub(await accountTimeline(c.req.param("id")), hub) } });
  });
  app.get("/api/v2/week", async c => { const { ws } = await readWorkspace(c); if ((await slugOf(ws)) !== OWNER) return c.json({ headline: "", items: [], interviews: 0, calls: 0, owner_present: 0, interviewing: null, screen_booked: null }); return c.json(await week()); });   // the owner's own calendar: another workspace has none   // fleet#10562: interviews and calls this week (the Hunts headline)
  app.get("/api/v2/accounts/:id/videos", async c => { const { ws } = await readWorkspace(c); return c.json(await withWorkspace(ws, tx => accountVideoLog(tx, [c.req.param("id"), ...String(c.req.query("also") || "").split(",")]))); });
  app.get("/api/v2/accounts/:id/calls", async c => { const { ws } = await readWorkspace(c); return c.json(await withWorkspace(ws, tx => accountCalls(tx, [c.req.param("id"), ...String(c.req.query("also") || "").split(",")]))); });
  app.get("/api/v2/accounts/:id/timeline", async c => { const { ws } = await readWorkspace(c);
    const hub = await withWorkspace(ws, tx => accountHub(tx, [c.req.param("id"), ...String(c.req.query("also") || "").split(",")]));
    // plan Task 16: `timeline` keeps the mobile shape; `rows` are the person's Twenty Event rows (newest first, duplicate legacy copies hidden and counted in `hidden`),
    // `history` the per-channel history_from, `activity` the agent activity (fleet.account_events) as its own section
    const id = c.req.param("id"), page = await accountPage(id);
    return c.json({ timeline: withHub(await accountTimeline(id), hub), rows: page.timeline, hidden: page.hidden, more: page.more, history: page.history, activity: page.activity, activityError: page.activityError, error: page.timelineError }); });
  // UTO-13766: the account's Learning Hub copies (what the student copied, from which module, with which agent), newest first
  // UTO-19439: the account is the company: its contacts, builds, /for pages, touches by channel, replies and timeline in one read (account_company.ts)
  app.get("/api/v2/accounts/:id/company", async c => { const { ws } = await readWorkspace(c);
    const d = await withWorkspace(ws, tx => accountCompany(tx, c.req.param("id")));
    return d ? c.json(d) : c.json({ error: "no account for this id" }, 404); });
  app.get("/api/v2/accounts/:id/hub", async c => { const { ws } = await readWorkspace(c); return c.json(await withWorkspace(ws, tx => accountHub(tx, [c.req.param("id"), ...String(c.req.query("also") || "").split(",")]))); });
  app.get("/rest/:obj/:id", async c => {
    const name = c.req.param("obj"), r = resource(name); const { k, ws } = ctx(c); need(k, name, "read");
    if (name === "leads") return c.json({ data: { lead: await withWorkspace(ws, tx => leadDetail(tx, c.req.param("id"), Number(c.req.query("depth") || 0))) } });
    return c.json({ data: { [r.singular]: camelRow(await withWorkspace(ws, tx => getOne(tx, r, c.req.param("id")))) } });
  });
  app.post("/rest/leads/:id/account", async c => {
    const { k, ws, actor } = ctx(c); need(k, "leads", "write"); need(k, "accounts", "write");
    const body = await c.req.json().catch(() => ({}));
    const kind = body.kind || "client";
    return respond(c, await withWorkspace(ws, tx => idempotent(c, tx, async () => {
      const accountId = (await tx.query("select account_item($1, $2, $3::jsonb) as id", [c.req.param("id"), kind, JSON.stringify(actor)])).rows[0].id;
      return { status: 200, body: { data: { accountLead: { accountId, itemId: c.req.param("id"), kind } } } };
    })));
  });
  // outward-send facts (events.ts): one fact or an array of at most 200, each applied forward-only and idempotent by key
  // fleet#6125: one application/job/hiring-manager event (eagle/server/PERSON-API.md); idempotent per key + step
  app.post("/rest/applicationEvents", async c => {
    const { k, ws, actor } = ctx(c); need(k, "applicationEvents", "write");
    const body = await c.req.json();
    const evs = Array.isArray(body) ? body : [body];
    if (evs.length > 200) throw new HttpError(400, "at most 200 events per call");
    const out = await withWorkspace(ws, async tx => { const r = []; for (const e of evs) { const x = await applicationEvent(tx, ws, actor, e); r.push({ id: x.row.id, key: x.row.external_id, status: x.status, stage: x.row.stage }); } return r; });
    return c.json({ data: { applicationEvents: out } }, 200);
  });
  app.post("/rest/linkedinContacts", async c => {
    const { k, ws, actor } = ctx(c); need(k, "applicationEvents", "write");
    const body = await c.req.json();
    const cs = Array.isArray(body) ? body : [body];
    if (cs.length > 200) throw new HttpError(400, "at most 200 contacts per call");
    const out = await withWorkspace(ws, async tx => { const r = []; for (const x of cs) r.push(await linkedinContact(tx, ws, actor, x)); return r; });
    return c.json({ data: { linkedinContacts: out } }, 200);
  });
  app.post("/rest/events", async c => {
    const { k, ws, actor } = ctx(c); need(k, "events", "write");
    const body = await c.req.json();
    const facts = Array.isArray(body) ? body : [body];
    if (facts.length > 200) throw new HttpError(400, "at most 200 facts per call");
    const results = await withWorkspace(ws, async tx => { const out = []; for (const f of facts) out.push(await applyFact(tx, ws, actor, f)); return out; });
    return c.json({ data: { applyFacts: results } }, 200);
  });
  app.post("/rest/:obj", async c => {
    const name = c.req.param("obj"), r = resource(name); const { k, ws, actor } = ctx(c); need(k, name, "write");
    const body = await c.req.json();
    const upsert = c.req.query("upsert") === "true";
    if (name === "leads" && await pausedLead(ws, body)) return c.json({ data: null, status: "skipped", paused: true, note: "This source family is paused for this workspace; no lead was written" }, 200);
    return respond(c, await withWorkspace(ws, tx => idempotent(c, tx, async () => {
      const out = await writeOne(tx, name, ws, actor, body, upsert);
      return { status: out.status === "created" ? 201 : 200, body: { data: { ["create" + r.singular[0].toUpperCase() + r.singular.slice(1)]: camelRow(out.row) }, status: out.status } };
    })));
  });
  app.patch("/rest/:obj/:id/restore", async c => {
    const name = c.req.param("obj"), r = resource(name); const { k, ws, actor } = ctx(c); need(k, name, "write");
    return c.json({ data: { ["restore" + r.singular[0].toUpperCase() + r.singular.slice(1)]: camelRow(await withWorkspace(ws, tx => softDelete(tx, r, ws, actor, c.req.param("id"), true))) } });
  });
  app.patch("/rest/:obj/:id", async c => {
    const name = c.req.param("obj"), r = resource(name); const { k, ws, actor } = ctx(c); need(k, name, "write");
    if (name === "leads") {
      const body = await c.req.json();
      if ("stage" in body && body.stage === "converted") throw new HttpError(400, "use POST /rest/leads/:id/account");
    }
    const body = await c.req.json();
    return respond(c, await withWorkspace(ws, tx => idempotent(c, tx, async () => {
      if (name === "leads" && body.oneShotSystem) await assertOneShotSystem(tx, body.oneShotSystem);
      const out = await patch(tx, r, ws, actor, c.req.param("id"), body);
      return { status: 200, body: { data: { ["update" + r.singular[0].toUpperCase() + r.singular.slice(1)]: camelRow(out.row) }, status: out.status } };
    })));
  });
  app.delete("/rest/:obj/:id", async c => {
    const name = c.req.param("obj"), r = resource(name); const { k, ws, actor } = ctx(c); need(k, name, "write");
    const row = await withWorkspace(ws, tx => softDelete(tx, r, ws, actor, c.req.param("id"), false, c.req.query("cascade") === "true"));
    return c.json({ data: { ["delete" + r.singular[0].toUpperCase() + r.singular.slice(1)]: { id: row.id } } });
  });

  // The UI itself, from the same process (a fresh clone: EAGLE_UI_DIR=../ui/static). Off unless set; /api, /rest and /v are never served from disk.
  const UI_DIR = process.env.EAGLE_UI_DIR ? join(process.cwd(), process.env.EAGLE_UI_DIR) : "";
  if (UI_DIR) app.get("*", c => {
    const p = new URL(c.req.url).pathname;
    if (/^\/(api|rest|v)\//.test(p)) throw new HttpError(404, "not found");
    const file = join(UI_DIR, p.endsWith("/") ? p + "index.html" : p);
    if (!file.startsWith(UI_DIR + "/")) throw new HttpError(404, "not found");
    return serveFile(c, file);
  });

  return app;
}
