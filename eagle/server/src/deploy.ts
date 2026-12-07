// Deployment settings that name a machine (bind address, sibling-service URLs, data folders) come from env, else from deploy.json beside package.json
// (one deployment's own file, never in the public tree), else from a local-only default. Env always wins.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

type Cfg = Record<string, string>;
const DEPLOY: Cfg = (() => {
  try { return JSON.parse(readFileSync(process.env.EAGLE_DEPLOY_CONFIG || fileURLToPath(new URL("../deploy.json", import.meta.url)), "utf8")); } catch { return {}; }
})();
/** deploy("host", "127.0.0.1"): the deploy.json value for the key, else the local-only default. */
export const deploy = (key: string, fallback: string): string => DEPLOY[key] ?? fallback;
