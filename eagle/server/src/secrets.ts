// Secrets: the deployment's own (Stripe keys, the sealing key) come from the environment, else the vault through infisical-get.sh (the route twenty_deals.ts uses);
// a customer's model key is sealed here with AES-256-GCM and only its last 4 characters are ever shown again.
import { createCipheriv, createDecipheriv, randomBytes, createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { homedir } from "node:os";
import { existsSync } from "node:fs";

// Self-host (UTO-19885): a machine without the fleet's vault script reads the environment only; nothing is ever spawned there.
const VAULT_SCRIPT = homedir() + "/.claude/scripts/infisical-get.sh";

const memo = new Map<string, Promise<string | null>>();
export function vault(project: string, key: string, env = key): Promise<string | null> {
  if (process.env[env]) return Promise.resolve(process.env[env]!);
  if (process.env.EAGLE_NO_VAULT === "1" || !existsSync(VAULT_SCRIPT)) return Promise.resolve(null);
  if (!memo.has(env)) memo.set(env, new Promise(res => execFile(VAULT_SCRIPT, [project, key, "prod"], { timeout: 15000 }, (e, out) => {
    const v = e ? "" : out.trim(); if (!v) memo.delete(env); res(v || null);
  })));
  return memo.get(env)!;
}
async function sealKey(): Promise<Buffer> {
  const k = await vault("utopia", "EAGLE_SECRETS_KEY");
  if (!k) throw new Error("EAGLE_SECRETS_KEY is not set: model keys cannot be stored");
  return createHash("sha256").update(k).digest();
}
export async function seal(plain: string) {
  const iv = randomBytes(12), c = createCipheriv("aes-256-gcm", await sealKey(), iv);
  const ciphertext = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return { ciphertext, iv, tag: c.getAuthTag(), last4: plain.slice(-4) };
}
export async function open(o: { ciphertext: Buffer; iv: Buffer; tag: Buffer }): Promise<string> {
  const d = createDecipheriv("aes-256-gcm", await sealKey(), o.iv); d.setAuthTag(o.tag);
  return Buffer.concat([d.update(o.ciphertext), d.final()]).toString("utf8");
}
