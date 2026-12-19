// eagle key mint <name> --scopes leads:write,people:write [--ttl 3600] [--workspace owner] [--kind agent_backend]
// eagle key revoke <id>
// The token is printed once, to stdout, for the caller to put in Infisical (infisical-set.sh reads STDIN).
import { mintKey, revokeKey } from "./keys.ts";
import { pool, asOwner } from "./db.ts";
import { OWNER } from "./owner.ts";

const [cmd, arg] = process.argv.slice(2);
/** fleet#17273: on a self-host (EAGLE_LOCAL_SIGNIN=1) the default workspace is the one OWNER_EMAIL signs in to, so `mint my-agent --scopes leads:write` needs no slug. */
async function localOwnerSlug(): Promise<string | null> {
  const email = (process.env.OWNER_EMAIL || "").trim().toLowerCase();
  if (process.env.EAGLE_LOCAL_SIGNIN !== "1" || !email) return null;
  const { ensureWorkspace } = await import("./identity.ts");
  const ws = await ensureWorkspace(email, process.env.OWNER_NAME || "");
  return (await asOwner(async tx => (await tx.query("select slug from workspaces where id = $1", [ws])).rows[0]?.slug)) ?? null;
}
const opt = (k: string, d?: string) => { const i = process.argv.indexOf("--" + k); return i > 0 ? process.argv[i + 1] : d; };

try {
  if (cmd === "mint" && arg) {
    const k = await mintKey({ workspace: opt("workspace") ?? (await localOwnerSlug()) ?? OWNER, name: arg, actorKind: opt("kind", "agent_backend"),
      scopes: (opt("scopes", "") || "").split(",").filter(Boolean), ttlSeconds: Number(opt("ttl", String(90 * 86400))) });
    process.stderr.write(`minted key ${k.id} (${arg}) for workspace ${opt("workspace") ?? (await localOwnerSlug()) ?? OWNER}, expires ${k.expiresAt.toISOString()}\n`);
    process.stdout.write(k.token);
  } else if (cmd === "revoke" && arg) {
    await revokeKey(arg);
    process.stderr.write(`revoked ${arg}\n`);
  } else {
    process.stderr.write("usage: key mint <name> --scopes a:write,b:read [--ttl s] [--workspace slug] [--kind k] | key revoke <id>\n");
    process.exitCode = 2;
  }
} finally {
  await pool.end();
}
