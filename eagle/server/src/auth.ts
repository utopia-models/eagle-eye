// Sign-in for real people (fleet#8893 step 1): Better Auth (MIT) on the same Postgres, Google first, an emailed magic link as the fallback, one session
// for the web app (cookie) and the phone app (bearer token). A first sign-in makes a workspace (ee_provision_workspace) and a 14-day Pro trial.
// Login asks only openid, email, profile: no Gmail scope (restricted scopes need a yearly security assessment; axis-04).
import { betterAuth } from "better-auth";
import { bearer } from "better-auth/plugins/bearer";
import { magicLink } from "better-auth/plugins/magic-link";
import { oneTimeToken } from "better-auth/plugins/one-time-token";
import type { Hono } from "hono";
import { pool, asApp } from "./db.ts";
import { sendMail } from "./mailer.ts";
import { vault } from "./secrets.ts";

export const BASE = process.env.BETTER_AUTH_URL || "https://app.eagleeye.sh";
// secrets: environment first (tests, self-host), else the vault through infisical-get.sh at start (the route twenty_deals.ts uses)
const T = process.env.EAGLE_AUTH_TEST === "1";
// Self-host (UTO-19885): EAGLE_LOCAL_SIGNIN=1 turns on email + password sign-in with sign-up closed; the one account is made at start
// from OWNER_EMAIL / OWNER_PASSWORD (local_owner.ts). No Google client and no mail sender needed.
export const LOCAL_SIGNIN = process.env.EAGLE_LOCAL_SIGNIN === "1";
const SECRET = T ? "" : await vault("utopia", "BETTER_AUTH_SECRET");
const G_ID = T ? "" : await vault("fleet-infra", "EAGLE_WEB_GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_ID");
const G_SECRET = T ? "" : await vault("fleet-infra", "EAGLE_WEB_GOOGLE_CLIENT_SECRET", "GOOGLE_CLIENT_SECRET");
/** The deployment's Google OAuth web client (hosted: Utopia's; self-host: the user's own GOOGLE_CLIENT_ID/SECRET), or null. Connect Google uses the same client. */
export const googleClient = () => (G_ID && G_SECRET ? { id: G_ID, secret: G_SECRET } : null);
let _auth: ReturnType<typeof make> | null = null;
function make() {
  const google = G_ID && G_SECRET
    ? { google: { clientId: G_ID, clientSecret: G_SECRET, scope: ["openid", "email", "profile"] } }
    : {};
  return betterAuth({
    appName: "Eagle Eye",
    baseURL: BASE,
    basePath: "/api/auth",
    secret: SECRET || (T ? "test-only-secret-test-only-secret-0000" : undefined),
    database: pool,
    user: { modelName: "ba_user" },
    session: { modelName: "ba_session", expiresIn: 60 * 60 * 24 * 30, updateAge: 60 * 60 * 24 },
    account: { modelName: "ba_account", accountLinking: { enabled: true, trustedProviders: ["google"] } },
    verification: { modelName: "ba_verification" },
    socialProviders: google,
    // tests, and a self-host with EAGLE_LOCAL_SIGNIN=1 (sign-up closed: only the owner account made at start can sign in); the hosted product stores no password
    emailAndPassword: T ? { enabled: true } : LOCAL_SIGNIN ? { enabled: true, disableSignUp: true, minPasswordLength: 12 } : { enabled: false },
    plugins: [
      bearer(),
      oneTimeToken({ expiresIn: 3 }),   // the phone hand-off: the signed-in web page mints one, the app trades it for a session token
      magicLink({
        expiresIn: 60 * 15,
        sendMagicLink: async ({ email, url }) => {
          await sendMail({ to: email, subject: "Your Eagle Eye sign-in link",
            text: `Sign in to Eagle Eye:\n\n${url}\n\nThe link works once and expires in 15 minutes. If you did not ask for it, ignore this message.\n\nEagle Eye by Utopia Models` });
        },
      }),
    ],
    databaseHooks: {
      user: { create: { after: async (u: any) => { await asApp(tx => tx.query("select ee_provision_workspace($1, $2)", [String(u.email), String(u.name || "")])); } } },
    },
    trustedOrigins: (process.env.BETTER_AUTH_ORIGINS || `${BASE},eagleeye://`).split(",").map(s => s.trim()).filter(Boolean),
  });
}
export const auth = () => (_auth ??= make());
/** What the sign-in page may offer on this deployment (the web app asks before drawing its buttons). */
export const signinOptions = () => ({ password: T || LOCAL_SIGNIN, google: !!(G_ID && G_SECRET), magicLink: !LOCAL_SIGNIN || !!(process.env.EAGLE_MAIL_CMD || process.env.EAGLE_MAIL_RELAY), selfHostUi: process.env.EAGLE_SELFHOST_UI === "1" });

export function authRoutes(app: Hono<any>) {
  app.on(["GET", "POST"], "/api/auth/*", c => auth().handler(c.req.raw));
}
