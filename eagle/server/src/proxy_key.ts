// The key the public host and the owner's server share (vault utopia/EAGLE_PROXY_KEY); empty in tests unless the env sets it. Its own module: identity, mailer and the proxy all need it.
import { vault } from "./secrets.ts";
export const PROXY_KEY: string = process.env.EAGLE_AUTH_TEST === "1" ? (process.env.EAGLE_PROXY_KEY || "") : (await vault("utopia", "EAGLE_PROXY_KEY")) || "";
