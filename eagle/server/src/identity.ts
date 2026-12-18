// Who is calling. Three doors: an API key (app.ts bearer, ee_...), a Cloudflare Access email (the internal hosts), a sign-in session (Better Auth cookie or bearer).
// The Access header is trusted ONLY off the public hosts: on app.eagleeye.sh nothing sits in front of the server, so anyone could send it (fleet#8893 step 1).
import type { Context } from "hono";
import { asApp } from "./db.ts";
import { auth } from "./auth.ts";
import { PROXY_KEY } from "./proxy_key.ts";
import { timingSafeEqual } from "node:crypto";
import { localCaller } from "./caller.ts";

const PUBLIC_HOSTS = new Set((process.env.EAGLE_PUBLIC_HOSTS ?? "app.eagleeye.sh").split(",").map(s => s.trim().toLowerCase()).filter(Boolean));
export function hostOf(c: Context): string {
  return (c.req.header("x-forwarded-host") || c.req.header("host") || "").split(",")[0].split(":")[0].trim().toLowerCase();
}
export const isPublicHost = (c: Context) => PUBLIC_HOSTS.has(hostOf(c));
/** The Access-verified email, or "" (always "" on a public host). fleet-7syx2v.1: believed only from a process on this box (caller.ts door 1); any tailnet
 *  node could send it to :8798 and read as the owner. The owner gateway proves itself with the proxy key instead (proxiedEmail). */
export const accessEmail = (c: Context) => isPublicHost(c) || !localCaller(c) ? "" : (c.req.header("cf-access-authenticated-user-email") || "").toLowerCase();

const hasSessionCredential = (c: Context) => {
  const a = c.req.header("authorization") || "";
  return /(^|[;\s])(__Secure-)?better-auth\.session_token=/.test(c.req.header("cookie") || "") || (/^Bearer\s+/i.test(a) && !/^Bearer\s+ee_/i.test(a));
};
/** The signed-in person's email from a Better Auth session cookie or session bearer, or "". */
export async function sessionEmail(c: Context): Promise<string> {
  if (!hasSessionCredential(c)) return "";
  const s = await auth().api.getSession({ headers: c.req.raw.headers }).catch(() => null);
  return s?.user?.emailVerified ? (s.user.email || "").toLowerCase() : "";
}
/** A request another Eagle server already authenticated (the public host forwarding the owner's own traffic here): the shared key proves it. */
export function proxiedEmail(c: Context): string {
  const key = PROXY_KEY, got = c.req.header("x-eagle-proxy-key") || "";
  if (!key || got.length !== key.length || !timingSafeEqual(Buffer.from(got), Buffer.from(key))) return "";
  return (c.req.header("x-eagle-proxy-email") || "").toLowerCase();
}
export async function signedInEmail(c: Context): Promise<string> {
  return accessEmail(c) || proxiedEmail(c) || (await sessionEmail(c));
}
/** A sign-in makes a workspace (idempotent per email; migration 0079 ee_provision_workspace). Returns its id. */
export async function ensureWorkspace(email: string, name = ""): Promise<string> {
  return asApp(async tx => (await tx.query("select ee_provision_workspace($1, $2) id", [email, name])).rows[0].id);
}
