// The paid product's own API (fleet#8893): onboarding, plan and credits, settings, the customer's model key, "book a call", and the web app shell on the public host.
// Everything here runs in the caller's workspace through withWorkspace (RLS), after readWorkspace has named the person and their role.
import type { Context, Hono } from "hono";
import { readFileSync, existsSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { withWorkspace, asApp, HttpError } from "./db.ts";
import { readWorkspace, passOn } from "./app.ts";
import { productExtraRoutes } from "./product_extra.ts";
import { jobRulesRoutes } from "./job_rules.ts";
import { leadTypeRoutes } from "./lead_type_rules.ts";
import { uiContractRoutes } from "./ui_contract.ts";
import { applicationFactsRoutes } from "./application_facts.ts";
import { connectRoutes } from "./connect.ts";
import { slugOf } from "./tenant.ts";
import { OWNER } from "./owner.ts";
import { deploy } from "./deploy.ts";
import { signedInEmail, isPublicHost, hostOf, sessionEmail } from "./identity.ts";
import { entitlements } from "./entitlements.ts";
import { signinOptions } from "./auth.ts";

export const CALL_URL = "https://utopiamodels.ai/call";
export const callLink = (src: string) => `${CALL_URL}?c=eagle-eye&src=${encodeURIComponent(src.replace(/[^a-z0-9_-]/gi, "").slice(0, 40) || "app")}`;
export const TYPES = ["cold_apps", "founder", "upwork"] as const;
export const LABEL: Record<string, string> = { cold_apps: "Jobs", founder: "Startups hiring", upwork: "Upwork alerts" };

export const origin = (c: Context) => { const h = hostOf(c); return isPublicHost(c) || /\.(sh|ai)$/.test(h) ? `https://${h}` : new URL(c.req.url).origin; };
export async function settingsOf(ws: string): Promise<Record<string, any>> {
  return withWorkspace(ws, async tx => Object.fromEntries((await tx.query("select key, value from workspace_settings")).rows.map((r: any) => [r.key, r.value])));
}
export const put = (ws: string, key: string, value: unknown) => withWorkspace(ws, tx => tx.query(
  "insert into workspace_settings (workspace_id, key, value) values ($1,$2,$3::jsonb) on conflict (workspace_id, key) do update set value = excluded.value, updated_at = now()", [ws, key, JSON.stringify(value)]));

export function productRoutes(app: Hono<any>) {
  productExtraRoutes(app);
  jobRulesRoutes(app);
  leadTypeRoutes(app);
  uiContractRoutes(app);
  applicationFactsRoutes(app);
  connectRoutes(app);
  // ---- which sign-in buttons this deployment has (no identity needed; a self-host with EAGLE_LOCAL_SIGNIN=1 shows email + password only)
  app.get("/api/app/signin-options", c => c.json(signinOptions()));
  // ---- who am I + plan (one call the apps make on start)
  app.get("/api/app/state", async c => {
    const { ws } = await readWorkspace(c);
    const [ent, s] = await Promise.all([entitlements(ws), settingsOf(ws)]);
    const slug = (await asApp(tx => tx.query("select ee_workspace_slug($1) s", [ws]))).rows[0].s;
    const mine = await withWorkspace(ws, async tx => (await tx.query("select count(*)::int n from leads where deleted_at is null")).rows[0].n);
    return c.json({ email: await signedInEmail(c), workspace: slug, plan: ent, onboarded: !!s.onboarding?.done || ent.status === "owner", profile: s.profile ?? null, leadTypes: s.lead_types?.types ?? (ent.status === "owner" ? await withWorkspace(ws, async tx => (await tx.query("select key from lead_sources where deleted_at is null order by key")).rows.map((r: any) => r.key)) : []), leads: mine,
      hasModelKey: !!(await withWorkspace(ws, tx => tx.query("select 1 from workspace_secrets where name = 'model_key'"))).rowCount,
      call: { settings: callLink("settings"), empty: callLink("empty-leads"), pricing: callLink("pricing") }, types: TYPES.map(k => ({ key: k, label: LABEL[k], available: k !== "upwork" || true })) });
  });

  // the phone app's record fields (last touch, next step, who viewed): the owner's come from the UI server on the box; any other workspace has none yet
  app.get("/api/lead-facts", async (c, next) => {
    if (!isPublicHost(c)) return next();
    const { ws } = await readWorkspace(c);
    if ((await slugOf(ws)) === OWNER) return passOn(c, deploy("uiLocal", "http://127.0.0.1:8797") + "/api/lead-facts");
    return c.json({ built: "", window_days: 0, tracker: "", leads: {}, tags: {}, accounts: {}, views: {} });
  });

  // ---- the Leads list the web app shows (any workspace: RLS gives each its own rows)
  app.get("/api/app/leads", async c => {
    const { ws } = await readWorkspace(c);
    const type = c.req.query("type") || "", limit = Math.min(100, Number(c.req.query("limit")) || 50), offset = Math.max(0, Number(c.req.query("offset")) || 0);
    const rows = await withWorkspace(ws, async tx => {
      const w = "deleted_at is null and stage <> 'passed' and ($1 = '' or lead_source = $1)";
      const total = (await tx.query(`select count(*)::int n from leads where ${w}`, [type])).rows[0].n;
      const list = (await tx.query(`select id, lead_source, target, signal, signal_at, fit, stage, details->>'reason' reason, details->>'url' url, details->>'loc' loc, details->>'comp' comp, details->>'src' src
        from leads where ${w} order by signal_at desc, id desc limit $2 offset $3`, [type, limit, offset])).rows;
      return { total, rows: list.map((r: any) => ({ ...r, type: LABEL[r.lead_source] ?? r.lead_source })) };
    });
    return c.json(rows);
  });

  // ---- the web app shell (public host, and /app on any host): static files from web/
  const ROOT = fileURLToPath(new URL("../web", import.meta.url));
  const TYPE: Record<string, string> = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json", ".webmanifest": "application/manifest+json", ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon" };
  const serve = (c: Context, rel: string) => {
    const p = normalize(join(ROOT, rel === "" || rel === "/" ? "index.html" : rel));
    if (!p.startsWith(ROOT) || !existsSync(p)) return null;
    const ext = extname(p);
    return new Response(readFileSync(p), { headers: { "content-type": TYPE[ext] ?? "application/octet-stream", "cache-control": [".html", ".js", ".css", ".webmanifest"].includes(ext) ? "no-cache" : "public, max-age=3600",
      "x-content-type-options": "nosniff", ...(ext === ".html" ? { "content-security-policy": "default-src 'self'; img-src 'self' data: https:; style-src 'self' 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'" } : {}) } });
  };
  app.get("/app", c => c.redirect("/app/"));
  app.get("/app/*", c => serve(c, c.req.path.slice(5)) ?? c.notFound());
  // Self-host (EAGLE_SELFHOST_UI=1, eagle/self-host): the one sign-in page shows until someone is signed in, then / is the full Eagle Eye UI (EAGLE_UI_DIR).
  const shell = async (c: Context) => isPublicHost(c) || (process.env.EAGLE_SELFHOST_UI === "1" && !(await sessionEmail(c)));
  const tagged = (r: Response | null) => { if (r && process.env.EAGLE_SELFHOST_UI === "1") { r.headers.set("vary", "Cookie"); r.headers.set("cache-control", "no-store"); } return r; };   // the same URL answers differently signed in and out
  app.get("/", async (c, next) => (await shell(c)) ? (tagged(serve(c, "")) ?? c.notFound()) : next());
  for (const f of ["app.js", "app.css", "manifest.webmanifest", "sw.js", "icon.svg", "icon-192.png", "icon-512.png", "icon-maskable.png", "favicon.ico"])
    app.get("/" + f, async (c, next) => (await shell(c)) ? (tagged(serve(c, f)) ?? c.notFound()) : next());
  app.get("/healthz", (c, next) => isPublicHost(c) ? c.text("ok") : next());
  // UTO-20291: Android verifies the App Links filter (eagle/mobile/app.config.ts) against this file on the public host. It was a 404 here, so the
  // phone marked app.eagleeye.sh unverified and every card link (?lead=, /account/) opened Chrome on the Leads tab instead of the app's record.
  // One source of truth: eagle/ui/static/.well-known/assetlinks.json (the package and the vaulted signing key's SHA-256).
  const ASSETLINKS = fileURLToPath(new URL("../../ui/static/.well-known/assetlinks.json", import.meta.url));
  app.get("/.well-known/assetlinks.json", (c, next) => !isPublicHost(c) ? next() : existsSync(ASSETLINKS)
    ? new Response(readFileSync(ASSETLINKS), { headers: { "content-type": "application/json", "cache-control": "public, max-age=3600" } }) : c.notFound());
}
