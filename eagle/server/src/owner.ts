// The OWNER workspace: the one deployment's own workspace (the rest are tenants). Which slug it is comes from config, never from code:
// EAGLE_OWNER_WORKSPACE, else the tenants/<slug>.json that says "owner": true, else "owner".
// The owner slug is also the voice/actor name the one-shot engine stores for the owner's own recordings (voice = OWNER).
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const TENANTS_DIR = process.env.EAGLE_TENANTS_DIR || fileURLToPath(new URL("../tenants", import.meta.url));

/** Private tenant config that is not in this repo (Osman's): a checkout of the private osman-config repo on Ra, `fleet-ra/tenants`. EAGLE_PRIVATE_CONFIG moves it. */
export const PRIVATE_TENANTS_DIR = (process.env.EAGLE_PRIVATE_CONFIG || "/opt/eagle-eye/private-config") + "/fleet-ra/tenants";

function resolveOwner(): string {
  if (process.env.EAGLE_OWNER_WORKSPACE) return process.env.EAGLE_OWNER_WORKSPACE;
  try {
    for (const f of readdirSync(TENANTS_DIR).sort()) {
      if (!f.endsWith(".json") || f.startsWith("_")) continue;
      try { if (JSON.parse(readFileSync(`${TENANTS_DIR}/${f}`, "utf8")).owner === true) return f.slice(0, -5); } catch { /* unreadable tenant file: skip */ }
    }
  } catch { /* no tenants dir */ }
  return "owner";
}
export const OWNER: string = resolveOwner();
