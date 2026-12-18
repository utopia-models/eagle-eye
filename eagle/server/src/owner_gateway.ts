// The owner's own Eagle Eye on https://app.eagleeye.sh (the owner 12-13: "Move our eagle eye to app.eagleeye.sh"; the old eagle host is gone).
// A signed-in owner (Better Auth session, email in EAGLE_OWNER_EMAILS) gets the full UI: every path goes to eagle-edge on this host (127.0.0.1:8788,
// the UI files plus the stale-while-revalidate API copy of Ra's data), with the verified email as the identity header the edge expects.
// Everyone else gets the customer app and only the paths it uses; the tunnel passes all paths here, so this is the allow-list (it replaces the tunnel's path rules).
// A viewer (UTO-19280, the owner 12-13: "If he logs in, then he literally views exactly what we view") signs in with their own email, listed one per line in
// eagle/host/owner-viewers.txt (the host's checkout; emails stay out of eagle/server, check_no_private_data.py) or EAGLE_VIEWER_EMAILS. Their reads go
// to the edge as the first owner, so the page is exactly the owner's; anything but GET/HEAD is refused (403), so a viewer never sends, edits or claims.
// Prior art: Cloudflare Access style identity header from a verifying proxy, https://developers.cloudflare.com/cloudflare-one/identity/authorization-cookie/
import type { Context, Hono } from "hono";
import { isPublicHost, signedInEmail } from "./identity.ts";
import { PROXY_KEY } from "./proxy_key.ts";
import { timingSafeEqual } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const EDGE = (process.env.EAGLE_OWNER_EDGE || "").replace(/\/+$/, "");
const OWNERS = new Set((process.env.EAGLE_OWNER_EMAILS || "").split(",").map(s => s.trim().toLowerCase()).filter(Boolean));
const emails = (s: string) => s.split(/[\s,]+/).map(x => x.replace(/#.*/, "").trim().toLowerCase()).filter(x => x.includes("@"));
/** One email per line (or comma separated); "#" starts a comment. */
export const parseViewers = (text: string) => new Set(text.split("\n").flatMap(l => emails(l.replace(/#.*/, ""))));
const VIEWERS_FILE = process.env.EAGLE_VIEWERS_FILE || fileURLToPath(new URL("../../host/owner-viewers.txt", import.meta.url));
let viewerCache = { at: 0, set: new Set<string>() };
/** The viewer list, re-read at most every 30 s so an edit to the file lands without a restart; an owner is never a viewer. */
export function viewers(now = Date.now()): Set<string> {
  if (now - viewerCache.at < 30_000) return viewerCache.set;
  let text = "";
  try { text = readFileSync(VIEWERS_FILE, "utf8"); } catch { /* no file: env only */ }
  const set = new Set([...parseViewers(text), ...emails(process.env.EAGLE_VIEWER_EMAILS || "")].filter(e => !OWNERS.has(e)));
  viewerCache = { at: now, set };
  return set;
}
/** A viewer reads only. */
export const viewerMay = (method: string) => method === "GET" || method === "HEAD";
export const PUBLIC_PATHS = [
  /^\/api\/(auth|app|onboarding|billing|settings|ai|stripe|call-link|lead-facts|me|v2|accounts|goals|stream|hunt-types|vsl|workspace)(\/|$)/,
  /^\/(healthz|app\.js|app\.css|sw\.js|manifest\.webmanifest|icon.*|favicon\.ico)$/,
  /^\/$/,
];
const DROP = new Set(["host", "connection", "content-length", "cookie", "authorization", "x-forwarded-host", "x-eagle-proxy-key", "x-eagle-proxy-email", "cf-access-authenticated-user-email", "cf-access-client-id", "cf-access-client-secret"]);

// The fleet's own scripts (comms-ingest, phone-gateway, eagle_eye_mark, oneshot, milli) called the old host with the Cloudflare Access service token (vault fleet-infra
// CF_ACCESS_PRIVATE_CLIENT_ID/_SECRET). The same pair, held in EAGLE_SVC_ID / EAGLE_SVC_SECRET on this host, is their key here: the owner's view, no cookie.
const SVC_ID = process.env.EAGLE_SVC_ID || "", SVC_SECRET = process.env.EAGLE_SVC_SECRET || "";
const same = (a: string, b: string) => !!a && a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
const serviceToken = (c: Context) => !!SVC_ID && same(c.req.header("cf-access-client-id") || "", SVC_ID) && same(c.req.header("cf-access-client-secret") || "", SVC_SECRET);

export function ownerGateway(app: Hono<any>) {
  if (!EDGE || !OWNERS.size) return;
  app.use("*", async (c: Context, next) => {
    if (!isPublicHost(c)) return next();
    const path = c.req.path;
    if (path.startsWith("/api/auth/") || path === "/healthz") return next();
    const signedIn = serviceToken(c) ? [...OWNERS][0] : await signedInEmail(c);
    const viewer = !!signedIn && !OWNERS.has(signedIn) && viewers().has(signedIn);
    if (!signedIn || (!OWNERS.has(signedIn) && !viewer)) return PUBLIC_PATHS.some(r => r.test(path)) ? next() : (c.header("cache-control", "no-store"), c.notFound());
    if (viewer && !viewerMay(c.req.method)) return c.json({ statusCode: 403, error: "view-only access: ask the owner to make this change" }, 403);
    const who = viewer ? [...OWNERS][0] : signedIn;   // a viewer sees the owner's own page
    const headers = new Headers();
    for (const [k, v] of c.req.raw.headers) if (!DROP.has(k.toLowerCase())) headers.set(k, v);
    headers.set("cf-access-authenticated-user-email", who);
    headers.set("x-eagle-proxy-key", PROXY_KEY); headers.set("x-eagle-proxy-email", who);
    if (viewer) headers.set("x-eagle-viewer-email", signedIn);   // who really asked, for the logs   // Ra's eagle-server trusts the shared key, never the Access header from a public host name
    const url = new URL(c.req.url);
    const hasBody = !["GET", "HEAD"].includes(c.req.method);
    const r = await fetch(EDGE + url.pathname + url.search, { method: c.req.method, headers, body: hasBody ? c.req.raw.body : undefined, ...(hasBody ? { duplex: "half" } : {}), redirect: "manual" } as any).catch(() => null);
    if (!r) return c.json({ statusCode: 502, error: "the owner view is unreachable, retry" }, 502);
    const out = new Headers(r.headers); out.delete("content-encoding"); out.delete("content-length"); out.delete("transfer-encoding");
    out.set("cache-control", "private, no-store");   // Cloudflare caches .js/.css by path whatever the cookie: the owner view and a visitor 404 on one path must never share an entry
    return new Response(r.body, { status: r.status, headers: out });
  });
}
