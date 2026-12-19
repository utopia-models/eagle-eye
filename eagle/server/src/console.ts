// The internal fleet-ops console's own API (Eagle products step 3, Part of #1970). Same code base and database as the product, a separate process
// (eagle-console-api.service, EAGLE_ROLE=console, the tailnet address :8794, no public name) that the console's page server (eagle/ui/server.py, EAGLE_ROLE=console) forwards to.
// None of these routes exist on the product's eagle-server (:8798, app.eagleeye.sh): they 404 there.
import { execFile } from "node:child_process";
import { type Context } from "hono";
import { HttpError, withWorkspace } from "./db.ts";
import { resolveKey, actorOf, type Actor } from "./keys.ts";
import { accessEmail } from "./identity.ts";
import { dropLight } from "./feed.ts";
import { dropClaims } from "./claims.ts";
import { changelog } from "./lead_sources_api.ts";
import { teardownList } from "./oneshot.ts";
import { speed } from "./speed.ts";
import { pipelineReview } from "./review.ts";
import { abArm, abResults, DEMO_EXPERIMENT } from "./ab.ts";
import { slugOf, tenantConfig } from "./tenant.ts";
import { oneshotChanges } from "./oneshot_changes.ts";
import { serveFile } from "./viewer.ts";
import { deploy } from "./deploy.ts";
import * as defaultApp from "./app.ts";
import type { Env } from "./app.ts";

/** `m` is app.ts; a test passes a second instance of it (a different EAGLE_OPEN_READ) the way tenant_lock.test.ts does for buildApp. */
export function buildConsoleApp(m: typeof defaultApp = defaultApp) {
  const { newApp, readWorkspace, recorderWs, passOn, takeApi, need, bearer } = m;
  const app = newApp();
  app.get("/healthz", c => c.json({ ok: true, role: "console", at: new Date().toISOString() }));
  // UTO-10212: the Eagle Live phone app (utopia-models/eagle-live mobile/) reaches Eagle Live on Ra (loopback :18787) through this host, tailnet IP or the public
  // origin behind Cloudflare Access: GET the queue (delta by rev) and the take log, POST its offline outbox (marks + take log). Nothing else of Eagle Live is exposed.
  const eagle_liveApi = () => "http://127.0.0.1:" + (process.env.EAGLE_LIVE_PORT || "18787");
  app.get("/api/eagle-live/:what{queue|take-log}", async c => {
    const r = await fetch(eagle_liveApi() + "/api/eagle-live/" + c.req.param("what") + new URL(c.req.url).search, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(20000) }).catch(() => null);
    if (!r) return c.json({ error: "eagle_live unreachable" }, 502);
    return new Response(await r.text(), { status: r.status, headers: { "content-type": "application/json" } });
  });
  app.post("/api/eagle-live/sync", async c => {
    const body = await c.req.text();
    if (body.length > 2_000_000) return c.json({ error: "batch too large" }, 413);
    const r = await fetch(eagle_liveApi() + "/api/eagle-live/sync", { method: "POST", headers: { "content-type": "application/json" }, body, signal: AbortSignal.timeout(20000) }).catch(() => null);
    if (!r) return c.json({ error: "eagle_live unreachable" }, 502);
    return new Response(await r.text(), { status: r.status, headers: { "content-type": "application/json" } });
  });
  // UTO-11765: the one Eagle Live app's Calls and Prep tabs (same phone app) use the same prefix: the live call state (/calls/wait is held open up to 25 s),
  // the Listen switch, mode and Used taps, the interview packs, and which tab/build is in front. An allow-list of exactly these, nothing else of Eagle Live.
  const eagle_liveGet = async (c: any) => {
    const u = new URL(c.req.url);
    const r = await fetch(eagle_liveApi() + u.pathname + u.search, { headers: { accept: "application/json", ...(c.req.header("x-eagle-live-listen") ? { "x-eagle-live-listen": c.req.header("x-eagle-live-listen")! } : {}) }, signal: AbortSignal.timeout(30000) }).catch(() => null);
    if (!r) return c.json({ error: "eagle_live unreachable" }, 502);
    return new Response(await r.text(), { status: r.status, headers: { "content-type": "application/json" } });
  };
  const eagle_livePost = async (c: any) => {
    const body = await c.req.text();
    if (body.length > 20_000) return c.json({ error: "body too large" }, 413);
    const r = await fetch(eagle_liveApi() + new URL(c.req.url).pathname, { method: "POST", headers: { "content-type": "application/json", ...(c.req.header("x-eagle-live-listen") ? { "x-eagle-live-listen": c.req.header("x-eagle-live-listen")! } : {}) }, body, signal: AbortSignal.timeout(20000) }).catch(() => null);
    if (!r) return c.json({ error: "eagle_live unreachable" }, 502);
    return new Response(await r.text(), { status: r.status, headers: { "content-type": "application/json" } });
  };
  // 12-18: the app's Calendar tab (GET /calendar, POST /calendar/join), Past calls (/calls/recordings, /calls/practice) and Session tab (/session, /session/rundown)
  // were 404 here while Eagle Live serves them under the same prefix; every path the app calls must be on this list (test/eagle_live_proxy.test.ts reads the app source).
  for (const p of ["/api/eagle-live/calls/state", "/api/eagle-live/calls/wait", "/api/eagle-live/calls/listen/check", "/api/eagle-live/prep", "/api/eagle-live/prep/:venue{[a-z0-9_-]+}",
    "/api/eagle-live/calendar", "/api/eagle-live/calls/recordings", "/api/eagle-live/calls/recordings/:id", "/api/eagle-live/calls/practice", "/api/eagle-live/calls/practice/:id",
    "/api/eagle-live/session", "/api/eagle-live/session/rundown"]) app.get(p, eagle_liveGet);
  for (const p of ["/api/eagle-live/calls/listen", "/api/eagle-live/calls/mode", "/api/eagle-live/calls/used", "/api/eagle-live/state/front", "/api/eagle-live/calendar/join"]) app.post(p, eagle_livePost);
  // UTO-16504: the mobile Eagle Live app reads /calls/briefs, /calls/media and /calls/policy. The legacy Eagle Live on Ra 404s them (docs/features/eagle/architecture.md),
  // so each answers 200 JSON here with a valid session: the upstream body when it has one, else an empty default. POST /calls/briefs keeps the list in memory per workspace.
  const callBriefs = new Map<string, any[]>();
  const callsDefaults: Record<string, any> = { briefs: { briefs: [] }, media: { call: null, room: null }, policy: { mode: "off", modes: ["full", "listen+build", "notes-only", "off"] } };
  app.get("/api/eagle-live/calls/:what{briefs|media|policy}", async c => {
    const { ws } = await readWorkspace(c);
    const what = c.req.param("what");
    const r = await fetch(eagle_liveApi() + "/calls/" + what + new URL(c.req.url).search, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(10000) }).catch(() => null);
    if (r && r.ok) { const j = await r.json().catch(() => null); if (j && typeof j === "object") return c.json(j); }
    if (what === "briefs") return c.json({ briefs: callBriefs.get(ws) || [], source: "hosted" });
    return c.json({ ...callsDefaults[what], source: "hosted-default" });
  });
  app.post("/api/eagle-live/calls/briefs", async c => {
    const { ws } = await readWorkspace(c);
    const body = await c.req.json().catch(() => null);
    if (!body || !Array.isArray(body.briefs) || body.briefs.length > 500) throw new HttpError(400, "briefs (array, max 500) is required");
    callBriefs.set(ws, body.briefs);
    return c.json({ ok: true, count: body.briefs.length });
  });
  // UTO-12691: the one A/B table of demo variants (245 a side). GET reads the counts; POST /api/ab/arm draws a lead's arm at its first touch.
  app.get("/api/ab", async c => { const { ws } = await readWorkspace(c); return c.json(await withWorkspace(ws, tx => abResults(tx, c.req.query("experiment") || DEMO_EXPERIMENT))); });
  app.post("/api/ab/arm", async c => {
    const { ws, key } = await readWorkspace(c);
    if (key) need(key, "leads", "write");
    const body = await c.req.json().catch(() => null);
    try { return c.json(await withWorkspace(ws, tx => abArm(tx, ws, body))); }
    catch (e: any) { if (e?.issues) throw new HttpError(400, "itemId (uuid) is required", { issues: e.issues }); throw e; }
  });
  // Agent chat (the owner 12-07, Osman): a person types to THEIR agent from their own workspace; the agent polls GET /api/agent/messages with its
  // workspace-scoped token and answers with POST /api/agent/reply. One workspace = one thread, stored as events (agent.message / agent.reply), so
  // it also rides the SSE stream. Session path: a signed-in member of the workspace (a viewer is refused by readWorkspace); token path: scope agent:read|write.
  const agentAuth = async (c: Context<Env>, mode: "read" | "write") => {
    const tok = bearer(c);
    if (tok) { const k = await resolveKey(tok); if (!k) throw new HttpError(401, "invalid, expired or revoked token"); need(k, "agent", mode); return { ws: k.workspaceId, actor: actorOf(k) as Actor, agent: true }; }
    const { ws } = await readWorkspace(c);
    const who = accessEmail(c) || "service";   // fleet-7syx2v.1: the Access header only where identity.ts believes it, never a forged name from the tailnet
    return { ws, actor: { source: "MANUAL", name: who } as Actor, agent: false };
  };
  const postAgent = async (c: Context<Env>, type: "agent.message" | "agent.reply") => {
    const a = await agentAuth(c, "write");
    if ((type === "agent.reply") !== a.agent) throw new HttpError(403, type === "agent.reply" ? "only the workspace's agent token replies" : "the agent token reads and replies; the person writes messages");
    const b: any = await c.req.json().catch(() => ({}));
    const text = String(b.text ?? "").trim();
    if (!text || text.length > 4000) throw new HttpError(400, "text is required (at most 4000 characters)");
    const id = await withWorkspace(a.ws, async tx => (await tx.query("insert into events (workspace_id, type, actor, data) values ($1, $2, $3, $4) returning id",
      [a.ws, type, JSON.stringify(a.actor), JSON.stringify({ text, from: a.actor.name, ...(b.replyTo ? { replyTo: String(b.replyTo) } : {}) })])).rows[0].id as string);
    // Interim answerer (Travis 12-07): a panel message becomes an inbound on its account (channel eagle-eye); the account drafts the reply. Fire and forget, never blocks the person.
    if (type === "agent.message") {
      const slug = await slugOf(a.ws);
      const p = execFile("contact-agent", ["ingest-eagle-eye", slug, id], { timeout: 60_000 }, () => undefined);
      p.stdin?.end(text);
    }
    return c.json({ id, type, text }, 201);
  };
  app.post("/api/agent/message", c => postAgent(c, "agent.message"));
  app.post("/api/agent/reply", c => postAgent(c, "agent.reply"));
  app.get("/api/agent/messages", async c => {
    const a = await agentAuth(c, "read");
    const after = c.req.query("after") || null;
    const rows = await withWorkspace(a.ws, async tx => (await tx.query(
      `select id, type, actor->>'name' as by, data->>'text' as text, data->>'replyTo' as reply_to, at from events
       where workspace_id = $1 and type in ('agent.message','agent.reply') and ($2::uuid is null or id > $2::uuid)
         and not exists (select 1 from events r where r.workspace_id = $1 and r.type = 'agent.retract' and r.data->'ids' ? events.id::text) order by id desc limit 200`, [a.ws, after])).rows);
    return c.json({ messages: rows.reverse().map(r => ({ id: r.id, from: r.type === "agent.reply" ? "agent" : "person", by: r.by, text: r.text, replyTo: r.reply_to, at: r.at })) });
  });
  // ask 5698 (the owner: "The last line, just like we have for me, have the tmux command for entering the tmux session"): the signed-in tenant's own tmux command
  app.get("/api/tmux", async c => { const { ws } = await readWorkspace(c); return c.json(tenantConfig(await slugOf(ws)).tmux ?? null); });
  app.get("/api/v2/teardowns", async c => { const { ws } = await readWorkspace(c); return c.json({ optional: true, gate: false, rows: await teardownList(ws, Number(c.req.query("limit") || 300)) }); });   // UTO-10776: the optional teardown list, never a gate
  app.get("/api/changelog", async c => { const { ws } = await readWorkspace(c); return c.json(await changelog(ws)); });
  // ---------- the speed panel (ADR 0029 item 3, fleet#2097): median and p90 per stage over the last 7 days of Upwork + founder hunts, against the targets ----------
  app.get("/api/v2/speed", async c => {
    const { ws } = await readWorkspace(c);
    return c.json(await speed(ws));
  });
  app.get("/api/vsl/version/:key/:n", async c => {
    await recorderWs(c);
    const pr = await pipelineReview(), v = pr.byKey.get(c.req.param("key"))?.versions.find(x => String(x.n) === c.req.param("n"));
    const root = (process.env.ONESHOT_PKG_ROOT || "/var/lib/eagle-eye/packages") + "/";
    if (!v?.mp4 || !v.mp4.startsWith(root) || v.mp4.includes("..") || !v.mp4.endsWith(".mp4")) throw new HttpError(404, "no such version");
    return serveFile(c, v.mp4);
  });
  // UTO-12833: every merged change to the Upwork and founder one-shots (and the engine both share), newest first, from the fleet repo's git history
  app.get("/api/v2/oneshot-changes", async c => { await readWorkspace(c); return c.json(await oneshotChanges({ days: Number(c.req.query("days") || 30), limit: Number(c.req.query("limit") || 300) })); });
  // the pipeline's take actions the Python console page server does not carry: reusable intro clips, approve and feedback on a version
  app.get("/api/vsl/clips", async c => { await recorderWs(c); return passOn(c, takeApi() + "/vsl/clips"); });
  app.post("/api/vsl/:action{approve|feedback}", async c => {
    const key = await recorderWs(c);
    if (key) need(key, "leads", "write");
    if (!(c.req.header("content-type") || "").startsWith("application/json")) throw new HttpError(415, "send application/json");
    const res = await passOn(c, takeApi() + "/vsl/" + c.req.param("action"), { method: "POST", headers: { "content-type": "application/json" }, body: await c.req.text() });
    dropClaims(); dropLight();
    return res;
  });
  return app;
}
