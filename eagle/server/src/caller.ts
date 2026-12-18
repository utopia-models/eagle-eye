// Who may read the owner's workspace with no login (EAGLE_OPEN_READ) and whose Cloudflare Access header is believed. fleet-7syx2v.1: Ra's eagle-server
// (tailnet :8798) answered /api/accounts, /api/money and the rest of the owner's workspace to any tailnet node, shared nodes included, and believed a
// cf-access-authenticated-user-email header from any of them. The same three doors as the UI server's eagle/ui/caller_auth.py (#16420):
//   1. a process on this box, called directly: loopback or this server's own address, with no proxy headers (account-review, the UI server, local jobs);
//      a request with no socket is refused unless EAGLE_IN_PROCESS_TRUSTED=1 (test/helpers.ts: app.request has no socket);
//   2. the signed-in owner gateway: x-eagle-proxy-key (identity.ts proxiedEmail), which names the person, so it never needs the open-read default;
//   3. `tailscale serve` on this box (:8451) forwarding a peer whose verified tailnet login is the owner's (Tailscale-User-Login, which serve overwrites).
// Everything else is a stranger: no open read, no Access header, so 401 unless it brings a token or a session.
// Prior art: Supabase self-hosting, every service behind the one authenticating gateway, https://supabase.com/docs/guides/self-hosting;
// Tailscale serve identity headers, https://tailscale.com/kb/1312/serve#identity-headers
import type { Context } from "hono";
import { getConnInfo } from "@hono/node-server/conninfo";
import { deploy } from "./deploy.ts";

// the address server.ts binds (the same EAGLE_HOST || deploy.json "host" fallback), so a job on this box calling that address is local
const BIND = process.env.EAGLE_HOST || deploy("host", "127.0.0.1");
const OWN = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1", BIND, "::ffff:" + BIND]);
// headers a proxy on this box adds (tailscale serve, Funnel, cloudflared, Caddy, nginx): such a request came from elsewhere, so the local door does not apply
const PROXIED = ["tailscale-headers-info", "tailscale-user-login", "tailscale-funnel-request", "x-forwarded-for", "x-forwarded-host", "x-forwarded-proto",
  "x-real-ip", "via", "cf-connecting-ip", "cf-ray", "forwarded"];
const OWNER_LOGINS = new Set((process.env.EAGLE_TAILNET_OWNERS || "owner@example.com").split(",").map(s => s.trim().toLowerCase()).filter(Boolean));
// a request with no socket (app.request in tests) counts as local only where the test helpers say so; in production it fails closed
const IN_PROCESS_OK = process.env.EAGLE_IN_PROCESS_TRUSTED === "1";

/** The TCP peer's address, or null when there is no Node socket (an in-process request). */
export function peerAddress(c: Context): string | null {
  try { return getConnInfo(c).remote.address || null; } catch { return null; }
}
const isLocal = (ip: string | null) => ip === null ? IN_PROCESS_OK : (OWN.has(ip) || ip.startsWith("127.") || ip.startsWith("::ffff:127."));
const proxied = (c: Context) => PROXIED.some(h => !!c.req.header(h));

/** Door 1: a process on this box (or, in tests, in this process) that came through no proxy. */
export const localCaller = (c: Context) => isLocal(peerAddress(c)) && !proxied(c);
/** Door 3: tailscale serve on this box vouching for the owner's own tailnet login. */
export const tailnetOwner = (c: Context) => peerAddress(c) !== null && isLocal(peerAddress(c)) && !!c.req.header("tailscale-headers-info")
  && OWNER_LOGINS.has((c.req.header("tailscale-user-login") || "").toLowerCase());
/** May this request get the EAGLE_OPEN_READ default with no identity? (Door 2 carries its own identity.) */
export const trustedCaller = (c: Context) => localCaller(c) || tailnetOwner(c);
