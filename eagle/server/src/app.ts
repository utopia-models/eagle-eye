import { Hono, type Context } from "hono";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { cors } from "hono/cors";
import { compress } from "hono/compress";
import { streamSSE } from "hono/streaming";
import { HttpError, withWorkspace, workspaceIdBySlug, camelRow, type Tx } from "./db.ts";
import { resolveKey, allowed, actorOf, sha256, type ApiKey, type Actor } from "./keys.ts";
import { RESOURCES, list, getOne, groupBy, write, patch, softDelete, type Resource } from "./rest.ts";
import { upsertHuntItem, huntItemDetail, assertOneShotSystem } from "./hunts.ts";
import { applyFact } from "./events.ts";
import { buildFeed, buildFeedPage, dropLight } from "./feed.ts";
import { dropClaims } from "./claims.ts";
import { v2Hunts, v2Hunt } from "./v2.ts";
import { versionMp4 } from "./oneshot.ts";
import { speed } from "./speed.ts";
import { readReview, answerReview } from "./reviewgate.ts";
import { pipelineReview, reviewQueue, stopRow, iterateRow, noteRow, pressRow, dropQueue, type QueueRow } from "./review.ts";
import { buildRoosts, readStageCounts, writeBackStageCounts } from "./roosts.ts";
import { campaignCounts } from "./campaigns.ts";
import { applicationEvent, linkedinContact, slugOf } from "./tenant.ts";
import { listVideos, writeVideo } from "./videos.ts";
import { generationFor } from "./generation.ts";
import { goalsStrip, writeGoals } from "./goals.ts";
import { writeOutreach, patchOutreach, listOutreach, receiveInbound, patchInbound, listInbound, planJob, jobTimeline, importLinkedin, fireInterview, type Pending } from "./crm.ts";
import { asOwner } from "./db.ts";
const isMember = async (ws: string, email: string) => !!(await asOwner(async tx => (await tx.query("select 1 from workspace_members where workspace_id = $1 and lower(email) = $2 and deleted_at is null", [ws, email])).rows[0]));
import { subscribe, onResync, replay, subscriberCount, type StreamMsg } from "./stream.ts";
import { viewerRoutes, serveFile } from "./viewer.ts";
import { sendFileUrl, SEND_DIR, huntTakeFile, VIDEO_SLUG } from "./feed.ts";
import { join } from "node:path";
import { existsSync } from "node:fs";
import { OWNER } from "./owner.ts";
import { deploy } from "./deploy.ts";
import { publicKit } from "./kit.ts";
import { auth, signedInEmail } from "./auth.ts";
import { planOutreach } from "./email_guess.ts";
/** fleet#9128: finished VSLs published to Eagle Eye (one <slug>.mp4 each; oneshot/video_publish.py writes here). */
export const VSL_DIR = process.env.EAGLE_VSL_DIR || "/var/lib/eagle-vsl";

type Env = { Variables: { key: ApiKey } };

// Workspaces readable without a token (the feed, item detail, SSE). Ra binds the Tailscale IP only; in front of the public
// hostname this becomes Cloudflare Access + a member session. Comma list of slugs; empty = token required everywhere.
/** The tenants a signed-in person belongs to, the owner's own first: the UI at / shows the first (Guest: only his) and a switcher when there are several. */
async function memberWorkspaces(email: string): Promise<{ slug: string; name: string }[]> {
  const rows = await asOwner(async tx => (await tx.query(`select w.slug, w.name from workspace_members m join workspaces w on w.id = m.workspace_id
    where lower(m.email) = $1 and m.deleted_at is null order by (w.slug = $2) desc, w.slug`, [email, OWNER])).rows);
  return rows.filter((r: any) => OPEN_READ.has(r.slug)).map((r: any) => ({ slug: r.slug, name: r.name }));
}
const OPEN_READ = new Set((process.env.EAGLE_OPEN_READ ?? "").split(",").map(s => s.trim()).filter(Boolean));
// Self-host (UTO-19441): EAGLE_REQUIRE_SIGNIN=1 makes the OPEN_READ workspaces readable only by a signed-in member (or a token),
// and /api/me names the sign-in page the UI sends a signed-out visitor to.
const REQUIRE_SIGNIN = process.env.EAGLE_REQUIRE_SIGNIN === "1";

const bearer = (c: Context) => (c.req.header("authorization") || "").replace(/^Bearer\s+/i, "") || c.req.query("token") || "";

function resource(name: string): Resource {
  const r = RESOURCES[name];
  if (!r) throw new HttpError(404, `unknown object ${name}`);
  return r;
}
function need(k: ApiKey, res: string, mode: "read" | "write") {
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

async function readWorkspace(c: Context): Promise<{ ws: string; key: ApiKey | null }> {
  const tok = bearer(c);
  if (tok) {
    const k = await resolveKey(tok);
    if (!k) throw new HttpError(401, "invalid, expired or revoked token");
    need(k, "huntItems", "read");
    return { ws: k.workspaceId, key: k };
  }
  const who0 = await signedInEmail(c);
  if (REQUIRE_SIGNIN && !who0) throw new HttpError(401, "sign in required", { signIn: "/signin.html" });
  // no ?workspace= : a signed-in person gets their own tenant (Guest: his, never the owner's); a service token gets the default
  const slug = c.req.query("workspace") || (who0 ? (await memberWorkspaces(who0))[0]?.slug : "") || ([...OPEN_READ][0] ?? "");
  if (!slug || !OPEN_READ.has(slug)) throw new HttpError(401, "Authorization: Bearer <token> required");
  const ws = await workspaceIdBySlug(slug);
  if (!ws) throw new HttpError(404, `no workspace ${slug}`);
  // Cloudflare Access names the signed-in person; they read only workspaces they are a member of (the owner: both; Guest: his).
  // A service token has no email header and passes as before.
  const who = who0;
  if (who && !(await isMember(ws, who))) throw new HttpError(403, `${who} is not a member of workspace ${slug}`);
  return { ws, key: null };
}

export function buildApp() {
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

  // UTO-10228: Better Auth (sign-in, session, sign-out) under /api/auth/*
  app.on(["GET", "POST"], "/api/auth/*", c => auth().handler(c.req.raw));

  // ---------- public one-shot viewer + watch beacon (no token; see viewer.ts) ----------
  app.route("/", viewerRoutes());

  // knowledge#18939: the hunt page's FULL VSL / INTRO VSL tap -> take_api.py on Ra (loopback, user upwork). Registered before the GET-only cors below.
  app.use("/api/take", cors({ origin: "*", allowMethods: ["GET", "POST"], allowHeaders: ["Content-Type"], exposeHeaders: ["Content-Type"] }));
  app.all("/api/take", async c => {
    const url = "http://127.0.0.1:" + (process.env.TAKE_API_PORT || "8817") + "/take" + new URL(c.req.url).search;
    const r = await fetch(url, { method: c.req.method, headers: { "content-type": "application/json" }, body: c.req.method === "POST" ? await c.req.text() : undefined, signal: AbortSignal.timeout(20000) }).catch(() => null);
    if (!r) return c.json({ error: "take api unreachable" }, 502);
    return new Response(await r.text(), { status: r.status, headers: { "content-type": "application/json" } });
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
  // T-005173: each hunt row's video: claim, record, undo and the reusable intro clips (take_api.py on Ra). The public hostname sends /api/ here,
  // so these must answer on this server. the owner's own recording queue: only his workspace, a token needs huntItems:write to change it, and a
  // write must be JSON (a cross-site form cannot send that). A claim goes through the UI server, which attaches a non-Upwork hunt's script.
  const recorderWs = async (c: Context) => {
    const { ws, key } = await readWorkspace(c);
    if ((await slugOf(ws)) !== OWNER) throw new HttpError(403, "recording belongs to another workspace");
    return key;
  };
  const passOn = async (c: Context, url: string, init: RequestInit = {}) => {
    const r = await fetch(url, { ...init, signal: AbortSignal.timeout(90000) }).catch(() => null);
    if (!r) return c.json({ error: "take api unreachable" }, 502);
    const headers: Record<string, string> = {};
    for (const h of ["content-type", "content-length", "content-range", "accept-ranges"]) { const v = r.headers.get(h); if (v) headers[h] = v; }
    return new Response(r.body, { status: r.status, headers });
  };
  const takeApi = () => "http://127.0.0.1:" + (process.env.TAKE_API_PORT || "8817");
  app.get("/api/vsl/all", async c => { await recorderWs(c); return passOn(c, takeApi() + "/vsl/all"); });
  app.get("/api/vsl/clips", async c => { await recorderWs(c); return passOn(c, takeApi() + "/vsl/clips"); });
  // fleet#10617: every job's playable video {job id | hunt slug: {slug, kind, at}} (take_api GET /vsl/videos); was served only by the UI server (:8797), so it 404d on the public hostname
  app.get("/api/vsl/videos", async c => { await recorderWs(c); return passOn(c, takeApi() + "/vsl/videos"); });
  app.get("/api/vsl/clip/:name", async c => {
    await recorderWs(c);
    const id = c.req.param("name").match(/^(C\d{1,3})\.mp4$/)?.[1];
    if (!id) throw new HttpError(404, "not found");
    const range = c.req.header("range");
    return passOn(c, takeApi() + "/vsl/clip?id=" + id, { headers: range ? { range } : {} });
  });
  // fleet#2022 steps 27-28 (the owner 12-01 ~19:50 ET): the Claim picker's MY-VOICE rows with the recommended first, and the Auto-claim switch (Postgres settings.auto_claim, read and written by take_api)
  app.get("/api/vsl/claim-options", async c => { await recorderWs(c); return passOn(c, takeApi() + "/vsl/claim-options" + new URL(c.req.url).search); });
  app.get("/api/vsl/auto-claim", async c => { await recorderWs(c); return passOn(c, takeApi() + "/vsl/auto-claim"); });
  app.post("/api/vsl/auto-claim", async c => {
    const key = await recorderWs(c);
    if (key) need(key, "huntItems", "write");
    if (!(c.req.header("content-type") || "").startsWith("application/json")) throw new HttpError(415, "send application/json");
    const res = await passOn(c, takeApi() + "/vsl/auto-claim", { method: "POST", headers: { "content-type": "application/json" }, body: await c.req.text() });
    dropClaims(); dropLight();
    return res;
  });
  app.post("/api/vsl/:action{claim|unclaim|record|approve|feedback}", async c => {
    const key = await recorderWs(c);
    if (key) need(key, "huntItems", "write");
    if (!(c.req.header("content-type") || "").startsWith("application/json")) throw new HttpError(415, "send application/json");
    const action = c.req.param("action");
    const base = action === "claim" ? (process.env.EAGLE_UI_LOCAL || deploy("uiLocal", "http://127.0.0.1:8797")) + "/api/vsl/claim" : takeApi() + "/vsl/" + action;
    const res = await passOn(c, base, { method: "POST", headers: { "content-type": "application/json" }, body: await c.req.text() });
    dropClaims(); dropLight();   // UTO-4758: the row's one state reads the claim; the next /api/v2/hunts read must not serve the cached one
    return res;
  });
  // fleet#10586: the public hostname sends every /api/ path here, but these live only in the UI server (eagle/ui/server.py, :8797), so the Active view, Money, Job hunt,
  // Calls, the health strip, Playbooks and the sent-resume links answered 404 on app.eagleeye.sh. They are the owner's own data: his workspace only.
  const uiLocal = () => process.env.EAGLE_UI_LOCAL || deploy("uiLocal", "http://127.0.0.1:8797");
  const UI_ONLY = ["/api/active", "/api/money", "/api/jobhunt", "/api/calls", "/api/slo", "/api/kit", "/api/live_submission", "/api/record/queue"];   // fleet#10617: /api/record/queue (the /record ranking, the gold chip on hunt rows)
  app.get("/api/resume/pdf/:file", async c => {
    const h = c.req.param("file").match(/^([0-9a-f]{12})(?:\.pdf)?$/)?.[1];
    if (!h) throw new HttpError(404, "not found");
    await recorderWs(c);
    return passOn(c, uiLocal() + "/api/resume/pdf/" + h + ".pdf");
  });
  for (const p of UI_ONLY.filter(p => p !== "/api/kit")) app.get(p, async c => { await recorderWs(c); return passOn(c, uiLocal() + p + new URL(c.req.url).search); });
  // UTO-13260 (ask 6081): the resource kit is public (utopia-models/resource-kit, Apache-2.0) and given to roosts as free value: no workspace is gated out of Playbooks.
  // The owner gets the kit with the hunts and roosts that used each entry; any other workspace gets the same entries with the usage stripped (that is the owner's own data).
  app.get("/api/kit", async c => {
    const { ws } = await readWorkspace(c);
    const owner = (await slugOf(ws)) === OWNER;
    const r = await passOn(c, uiLocal() + "/api/kit" + new URL(c.req.url).search);
    if (owner || r.status !== 200) return r;
    return c.json(publicKit(await r.json()));
  });
  app.post("/api/calls/action", async c => {
    const key = await recorderWs(c);
    if (key) need(key, "huntItems", "write");
    if (!(c.req.header("content-type") || "").startsWith("application/json")) throw new HttpError(415, "send application/json");
    return passOn(c, uiLocal() + "/api/calls/action", { method: "POST", headers: { "content-type": "application/json" }, body: await c.req.text() });
  });
  app.use("/api/*", cors({ origin: "*", allowMethods: ["GET"], exposeHeaders: ["Content-Type"] }));

  // knowledge#19636: every one-shot send with viewed / replied / interview and the counts (take_api.py /readout, read only).
  app.get("/api/readout", async c => {
    const r = await fetch("http://127.0.0.1:" + (process.env.TAKE_API_PORT || "8817") + "/readout", { signal: AbortSignal.timeout(20000) }).catch(() => null);
    if (!r) return c.json({ error: "take api unreachable" }, 502);
    return new Response(await r.text(), { status: r.status, headers: { "content-type": "application/json" } });
  });

  // UTO-13077 (ask 6635): the Plan view's brand hub. One live check per page of the personal brand site (tyleryouk.com), read server-side
  // because the site sends no CORS headers; a page that does not answer 2xx says so, never a guess.
  const BRAND_SITE = "https://tyleryouk.com";
  const BRAND_PAGES: [string, string][] = [["Home", "/"], ["Writing", "/writing"], ["Work and case studies", "/work"], ["Book a call", "/call"], ["Agent index", "/llms.txt"]];
  app.get("/api/brand", async c => {
    const pages = await Promise.all(BRAND_PAGES.map(async ([name, path]) => {
      const t0 = Date.now();
      const r = await fetch(BRAND_SITE + path, { redirect: "follow", signal: AbortSignal.timeout(8000) }).catch(() => null);
      return { name, path, url: BRAND_SITE + path, status: r ? r.status : null, ok: !!r && r.ok, ms: Date.now() - t0 };
    }));
    return c.json({ site: BRAND_SITE, checked_at: new Date().toISOString(), pages });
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
    if (!pg) return c.json(await buildFeed(ws));
    return c.json(await buildFeedPage(ws, { page: pg, size: Number(c.req.query("size")) || 10, kind: g("kind"), market: g("market"), state: g("state"), posted: g("posted"), since: g("since"), q: g("q"), all: g("all") === "1", planned: g("planned") !== "0", rejected: g("rejected") === "1" }));
  });
  // knowledge#19850: send / reply / call counts of one campaign hunt (campaigns.ts)
  app.get("/api/campaigns", async c => { const { ws } = await readWorkspace(c); return c.json(await withWorkspace(ws, tx => campaignCounts(tx, c.req.query()))); });
  // the sent VSL file itself (knowledge#18576): one data path for the hunt detail page; only a *.mp4 that sits in the sender's own folder
  // fleet#9128 + T-100187 (study fix D, RC4): ONE route for every finished VSL, byte ranges. A VSL published to Eagle Eye (VSL_DIR/<slug>.mp4, written by
  // oneshot/video_publish.py: client VSLs on a roost row) first; else take_api resolves the job record's full_mp4, then the send file, then the hunt take,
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
  // Review gate (the owner 12-03): the app's Review screen for a card's review-video-<key> link. Reads the item; answers the SAME card through card-queue (reviewgate.ts).
  app.get("/api/review/:slug", async c => { await readWorkspace(c); return c.json(readReview(c.req.param("slug"))); });
  app.post("/api/review/:slug/answer", async c => {
    await readWorkspace(c);
    const b: any = await c.req.json().catch(() => ({}));
    return c.json(await answerReview(c.req.param("slug"), String(b.answer ?? ""), typeof b.reason === "string" ? b.reason : undefined));
  });
  // fleet#10617: only a *.mp4 name; a bare "/api/vsl/:file" also caught /api/vsl/review and /api/vsl/videos (registered later or not at all) and answered 404
  app.get("/api/vsl/:file{[A-Za-z0-9][A-Za-z0-9._-]{0,80}\\.mp4}", async c => { const u = sendFileUrl(c.req.param("file")); if (!u) throw new HttpError(404, "not found"); return serveFile(c, join(SEND_DIR, u.slice("/api/vsl/".length))); });
  // who is signed in (Cloudflare Access) and which tenants they may switch between; the one UI at / filters by this (fleet#6125)
  const meHandler = async (c: Context) => {
    const email = await signedInEmail(c);
    const workspaces = email ? await memberWorkspaces(email) : [];
    const want = c.req.query("workspace");
    return c.json({ email: email || null, workspaces, current: (want && workspaces.some(w => w.slug === want) ? want : workspaces[0]?.slug) ?? null,
      ...(REQUIRE_SIGNIN ? { signIn: "/signin.html" } : {}) });
  };
  app.get("/api/me", meHandler);
  app.get("/api/v2/me", meHandler);
  // fleet#6125: the tenant's videos (a hunt row shows its own; the rest list under Clips) and the Goals strip (generic: whoever the workspace is)
  app.get("/api/videos", async c => { const { ws } = await readWorkspace(c); return c.json(await withWorkspace(ws, tx => listVideos(tx))); });
  // how a hunt's one-shot and VSL were generated (the Data panel under VSL on the hunt page): the package's generation.json, 404 (not built yet) when the hunt has no package; a package without generation.json gets its record built from its files
  app.get("/api/generation/:key", async c => { const { ws } = await readWorkspace(c); if ((await slugOf(ws)) !== OWNER) throw new HttpError(403, "generation records belong to another workspace"); const g = await generationFor(c.req.param("key")); if (!g) throw new HttpError(404, "not built yet"); return c.json(g); });
  app.get("/api/goals", async c => { const { ws } = await readWorkspace(c); return c.json(goalsStrip(await slugOf(ws))); });
  // fleet#10557: the stage counts stored on the domain records; POST recomputes and writes them back, GET reads what is stored
  app.get("/api/stage-counts", async c => { const { ws } = await readWorkspace(c); return c.json({ stageCounts: await withWorkspace(ws, readStageCounts) }); });
  app.post("/api/stage-counts/refresh", async c => { const { ws } = await readWorkspace(c); return c.json({ stageCounts: await withWorkspace(ws, writeBackStageCounts) }); });
  app.get("/api/roosts", async c => { const { ws } = await readWorkspace(c); return c.json(await buildRoosts(ws)); });
  app.get("/api/items", async c => {
    const { ws } = await readWorkspace(c);
    const limit = Math.min(Number(c.req.query("limit")) || 100, 500);
    const before = c.req.query("before");
    const rows = await withWorkspace(ws, async tx => (await tx.query(
      `select * from feed_rows ${before ? "where (signal_at, id) < (select signal_at, id from hunt_items where id = $2)" : ""} order by signal_at desc, id desc limit $1`,
      before ? [limit, before] : [limit])).rows);
    return c.json({ data: { items: rows.map(camelRow) } });
  });
  app.get("/api/items/:id", async c => {
    const { ws } = await readWorkspace(c);
    return c.json({ data: { item: await withWorkspace(ws, tx => huntItemDetail(tx, c.req.param("id"), 1)) } });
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
  app.use("/api/v2/hunts", compress());     // fleet#2097: the owner reads this on per-MB roaming data; 77 KB of JSON shrinks ~8x
  app.use("/api/v2/hunts/:id", compress());
  app.use("/api/v2/queue", compress());     // the app reads the whole queue on roaming data: 462 KB of JSON shrinks ~8x
  app.get("/api/v2/hunts", async c => {
    const { ws } = await readWorkspace(c);
    const g = (k: string) => c.req.query(k) || undefined;
    return c.json(await v2Hunts(ws, { cursor: g("cursor"), limit: Number(c.req.query("limit")) || 10, kind: g("kind"), market: g("market"), state: g("state"), posted: g("posted"), since: g("since"), q: g("q"), warm: c.req.query("warm") === "1", planned: c.req.query("planned") !== "0" }));
  });
  app.get("/api/v2/hunts/:id", async c => {
    const { ws } = await readWorkspace(c);
    const h = await v2Hunt(ws, c.req.param("id"));
    if (!h) throw new HttpError(404, "no such hunt");
    return c.json(h);
  });
  // one version of the hunt's one-shot video (fleet#2097): the hunt page plays each version from here, byte ranges for Safari
  app.get("/api/v2/hunts/:id/versions/:n/video", async c => {
    const { ws } = await readWorkspace(c);
    const id = c.req.param("id"), n = Number(c.req.param("n"));
    if (!/^[0-9a-f-]{36}$/i.test(id) || !Number.isInteger(n)) throw new HttpError(404, "no such version");
    const f = await versionMp4(ws, id, n);
    if (!f) throw new HttpError(404, "no video for this version");
    return serveFile(c, f);
  });
  // a founder hunt row's script (fleet#2066): the package's entire-script.md, named by the slug the founder build stamped on the row
  app.get("/api/v2/hunts/:id/script", async c => {
    const { ws } = await readWorkspace(c);
    const h = await v2Hunt(ws, c.req.param("id"));
    const slug = h?.founder?.script_slug;
    if (!slug || !/^fd-[a-z0-9-]+$/.test(slug)) throw new HttpError(404, "no script on this hunt");
    const f = join(process.env.ONESHOT_PKG_ROOT || join(homedir(), "oneshot/packages"), slug, "entire-script.md");
    if (!existsSync(f)) throw new HttpError(404, "script not on this host");
    return c.text(readFileSync(f, "utf8"));
  });
  // ---------- the speed panel (ADR 0029 item 3, fleet#2097): median and p90 per stage over the last 7 days of Upwork + founder hunts, against the targets ----------
  app.get("/api/v2/speed", async c => {
    const { ws } = await readWorkspace(c);
    return c.json(await speed(ws));
  });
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
    if (key) need(key, "huntItems", "write");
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
  app.get("/api/vsl/review", async c => { await recorderWs(c); return passOn(c, takeApi() + "/vsl/review"); });
  app.get("/api/vsl/version/:key/:n", async c => {
    await recorderWs(c);
    const pr = await pipelineReview(), v = pr.byKey.get(c.req.param("key"))?.versions.find(x => String(x.n) === c.req.param("n"));
    const root = (process.env.ONESHOT_PKG_ROOT || "/var/lib/fleet-oneshot/packages") + "/";
    if (!v?.mp4 || !v.mp4.startsWith(root) || v.mp4.includes("..") || !v.mp4.endsWith(".mp4")) throw new HttpError(404, "no such version");
    return serveFile(c, v.mp4);
  });
  app.get("/api/v2/stream", streamHandler);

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
    name === "huntItems" ? upsertHuntItem(tx, ws, actor, body, upsert) : write(tx, resource(name), ws, actor, body, upsert);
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
    const texts = []; for (const p of pending) texts.push(await fireInterview(ws, actor, p, dry(c)));
    return c.json(texts.length ? { ...out, interviewText: texts[0] } : out, status as any);
  };
  const many = (b: any) => { const a = Array.isArray(b) ? b : [b]; if (a.length > 200) throw new HttpError(400, "at most 200 per call"); return a; };
  app.get("/rest/inbound", c => crm(c, "inbound", "read", tx => listInbound(tx, c.req.query())));
  app.post("/rest/inbound", async c => { const b = many(await c.req.json()); return crm(c, "inbound", "write", async (tx, ws, a, p) => { const r = []; for (const x of b) r.push(await receiveInbound(tx, ws, a, x, p)); return { data: { inbound: r.map(x => x.row), statuses: r.map(x => x.status) } }; }, 201); });
  app.patch("/rest/inbound/:id", async c => { const b = await c.req.json(); return crm(c, "inbound", "write", async (tx, ws, a, p) => ({ data: { inbound: await patchInbound(tx, ws, a, c.req.param("id"), b, p) } })); });
  app.post("/rest/goals", async c => { const b = await c.req.json(); return crm(c, "goals", "write", async (_tx, ws) => ({ data: writeGoals(await slugOf(ws), b) }), 200); });
  app.get("/rest/videos", c => crm(c, "videos", "read", async tx => ({ data: await listVideos(tx) })));
  app.post("/rest/videos", async c => { const b = many(await c.req.json()); return crm(c, "videos", "write", async (tx, ws, a) => { const r = []; for (const x of b) r.push(await writeVideo(tx, ws, a, x)); return { data: { videos: r } }; }, 200); });
  app.get("/rest/outreach", c => crm(c, "outreach", "read", tx => listOutreach(tx, c.req.query())));
  app.post("/rest/outreach", async c => { const b = many(await c.req.json()); return crm(c, "outreach", "write", async (tx, ws, a, p) => { const r = []; for (const x of b) r.push(await writeOutreach(tx, ws, a, x, p)); return { data: { outreach: r.map(x => x.row), statuses: r.map(x => x.status) } }; }, 201); });
  app.patch("/rest/outreach/:id", async c => { const b = await c.req.json(); return crm(c, "outreach", "write", async (tx, ws, a, p) => ({ data: { outreach: await patchOutreach(tx, ws, a, c.req.param("id"), b, p) } })); });
  app.get("/rest/jobs/:jobId", c => crm(c, "outreach", "read", async tx => ({ data: await jobTimeline(tx, c.req.param("jobId")) })));
  app.post("/rest/jobs/:jobId/plan", async c => { const b = await c.req.json().catch(() => ({})); return crm(c, "outreach", "write", async (tx, ws, a) => ({ data: await planJob(tx, ws, a, c.req.param("jobId"), { jobDetail: b.jobDetail }) })); });
  app.post("/rest/linkedinImport", async c => { const b = await c.req.json(); return crm(c, "people", "write", async (tx, ws, a) => ({ data: await importLinkedin(tx, ws, a, b) })); });

  // metadata (eagle hunt publish)
  app.get("/rest/metadata/huntTypes", async c => { const { k, ws } = ctx(c); need(k, "huntTypes", "read"); return c.json(await withWorkspace(ws, tx => list(tx, RESOURCES.huntTypes, c.req.query()))); });
  app.post("/rest/metadata/huntTypes", async c => {
    const { k, ws, actor } = ctx(c); need(k, "huntTypes", "write");
    const body = await c.req.json();
    return respond(c, await withWorkspace(ws, tx => idempotent(c, tx, async () => {
      const r = await write(tx, RESOURCES.huntTypes, ws, actor, body, true);
      return { status: r.status === "created" ? 201 : 200, body: { data: { createHuntType: camelRow(r.row) }, status: r.status } };
    })));
  });

  app.post("/rest/batch/:obj", async c => {
    const name = c.req.param("obj"); resource(name);
    const { k, ws, actor } = ctx(c); need(k, name, "write");
    const body = await c.req.json();
    if (!Array.isArray(body) || body.length > 200) throw new HttpError(400, "batch body is an array of at most 200 records");
    const upsert = c.req.query("upsert") === "true";
    const plural = resource(name).plural;
    return respond(c, await withWorkspace(ws, tx => idempotent(c, tx, async () => {
      const rows: any[] = [], counts = { created: 0, updated: 0, unchanged: 0 };
      for (const b of body) { const r = await writeOne(tx, name, ws, actor, b, upsert); counts[r.status]++; rows.push({ ...camelRow(r.row), _status: r.status }); }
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
  app.get("/rest/roosts/:id/timeline", async c => {
    const { k, ws } = ctx(c); need(k, "roosts", "read");
    const rows = await withWorkspace(ws, async tx => (await tx.query("select * from roost_timeline where roost_id = $1 order by id", [c.req.param("id")])).rows);
    return c.json({ data: { timeline: rows.map(camelRow) } });
  });
  app.get("/rest/:obj/:id", async c => {
    const name = c.req.param("obj"), r = resource(name); const { k, ws } = ctx(c); need(k, name, "read");
    if (name === "huntItems") return c.json({ data: { huntItem: await withWorkspace(ws, tx => huntItemDetail(tx, c.req.param("id"), Number(c.req.query("depth") || 0))) } });
    return c.json({ data: { [r.singular]: camelRow(await withWorkspace(ws, tx => getOne(tx, r, c.req.param("id")))) } });
  });
  app.post("/rest/huntItems/:id/roost", async c => {
    const { k, ws, actor } = ctx(c); need(k, "huntItems", "write"); need(k, "roosts", "write");
    const body = await c.req.json().catch(() => ({}));
    const kind = body.kind || "client";
    return respond(c, await withWorkspace(ws, tx => idempotent(c, tx, async () => {
      const roostId = (await tx.query("select roost_item($1, $2, $3::jsonb) as id", [c.req.param("id"), kind, JSON.stringify(actor)])).rows[0].id;
      return { status: 200, body: { data: { roostHuntItem: { roostId, itemId: c.req.param("id"), kind } } } };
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
  // Email discovery (UTO-19782): LinkedIn names + a company domain (+ any known addresses) -> ranked email guesses. Stateless; guesses, verify before send.
  app.post("/rest/emailGuess", async c => {
    const { k } = ctx(c); need(k, "applicationEvents", "write");
    const b = await c.req.json();
    if (!b?.domain || !Array.isArray(b.people)) throw new HttpError(400, "domain and people[] required");
    if (b.people.length > 500) throw new HttpError(400, "at most 500 people per call");
    return c.json({ data: planOutreach(String(b.domain), b.people, Array.isArray(b.known) ? b.known : []) }, 200);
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
    if (name === "huntItems") {
      const body = await c.req.json();
      if ("stage" in body && body.stage === "roosted") throw new HttpError(400, "use POST /rest/huntItems/:id/roost");
    }
    const body = await c.req.json();
    return respond(c, await withWorkspace(ws, tx => idempotent(c, tx, async () => {
      if (name === "huntItems" && body.oneShotSystem) await assertOneShotSystem(tx, body.oneShotSystem);
      const out = await patch(tx, r, ws, actor, c.req.param("id"), body);
      return { status: 200, body: { data: { ["update" + r.singular[0].toUpperCase() + r.singular.slice(1)]: camelRow(out.row) }, status: out.status } };
    })));
  });
  app.delete("/rest/:obj/:id", async c => {
    const name = c.req.param("obj"), r = resource(name); const { k, ws, actor } = ctx(c); need(k, name, "write");
    const row = await withWorkspace(ws, tx => softDelete(tx, r, ws, actor, c.req.param("id")));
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
