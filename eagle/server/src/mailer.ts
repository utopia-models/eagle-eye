// Outbound mail for the sign-in layer (magic links). One pluggable sender: EAGLE_MAIL_CMD is a program that reads {to, subject, text} as JSON on stdin and sends it
// (the fleet's is send/auth_mail.py: Gmail API as agent@example.com through the Workspace delegation). With none set the message is logged and kept in memory
// for tests; a deployment without a sender cannot send magic links, and says so in the response log rather than pretending.
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { timingSafeEqual } from "node:crypto";
import { fileURLToPath } from "node:url";
import { PROXY_KEY } from "./proxy_key.ts";

// the fleet's sender ships beside the server (send/auth_mail.py: Gmail API as agent@, gmail.send scope); tests and self-hosts without it log instead
const BUILTIN = fileURLToPath(new URL("../send/auth_mail.py", import.meta.url));

export type Mail = { to: string; subject: string; text: string };
export const outbox: Mail[] = [];   // the last messages, for tests and the live proof (never holds more than 50)
export async function sendMail(m: Mail): Promise<void> {
  outbox.push(m); if (outbox.length > 50) outbox.shift();
  // eagle-host has no Workspace delegation: it hands the message to Ra's server (the fleet's sender lives there) over the tailnet with the shared key
  const relay = (process.env.EAGLE_MAIL_RELAY || "").replace(/\/+$/, "");
  if (relay) {
    const r = await fetch(relay + "/internal/mail", { method: "POST", headers: { "content-type": "application/json", "x-eagle-proxy-key": PROXY_KEY }, body: JSON.stringify(m), signal: AbortSignal.timeout(30000) });
    if (!r.ok) throw new Error(`mail relay answered ${r.status}`);
    return;
  }
  const cmd = process.env.EAGLE_MAIL_CMD || (process.env.EAGLE_AUTH_TEST !== "1" && existsSync(BUILTIN) ? BUILTIN : "");
  if (!cmd) {
    console.warn(`mail not sent (no EAGLE_MAIL_CMD): to ${m.to}: ${m.subject}`);
    if (process.env.EAGLE_MAIL_LOG === "1") console.log(`--- mail to ${m.to} (EAGLE_MAIL_LOG=1, self-host without a sender) ---\n${m.text}\n---`);   // a local install reads its sign-in link from the log
    return;
  }
  await new Promise<void>((resolve, reject) => {
    const p = spawn(cmd, [], { stdio: ["pipe", "ignore", "pipe"] });
    let err = ""; p.stderr.on("data", d => { err += d; });
    p.on("error", reject);
    p.on("close", code => code === 0 ? resolve() : reject(new Error(`mail command exited ${code}: ${err.slice(0, 200)}`)));
    p.stdin.end(JSON.stringify(m));
  });
}

/** Ra side of the relay: only a caller holding the shared key (never reachable from the public hosts: the tunnel does not route /internal). */
export function mailRelayRoute(app: import("hono").Hono<any>) {
  app.post("/internal/mail", async c => {
    const key = c.req.header("x-eagle-proxy-key") || "";
    if (!PROXY_KEY || key.length !== PROXY_KEY.length || !timingSafeEqual(Buffer.from(key), Buffer.from(PROXY_KEY))) return c.json({ error: "no" }, 403);
    const b: any = await c.req.json().catch(() => ({}));
    if (typeof b.to !== "string" || !/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(b.to) || typeof b.subject !== "string" || typeof b.text !== "string" || b.text.length > 5000) return c.json({ error: "bad message" }, 400);
    if (!/sign-in link/i.test(b.subject)) return c.json({ error: "only sign-in mail is relayed" }, 400);   // the relay is for magic links, not a general sender
    await sendMail({ to: b.to, subject: b.subject.slice(0, 200), text: b.text });
    return c.json({ ok: true });
  });
}
