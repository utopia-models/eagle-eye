// Better Auth sign-in (UTO-10228; Tyler 12-07 "Better Auth (Recommended)"). Docs: https://www.better-auth.com/docs
// Who may sign in is workspace_members (the same table that decides which tenant a person sees): the owner and the tenant's own
// people (Osman: OWNER of his 'osman' workspace, fleet#11620). Nobody else can create an account (databaseHooks.user.create.before).
// Sign-in methods: Google (also the one grant for Contacts + Gmail READ-ONLY, so one consent screen does both; accessType offline
// keeps a refresh token) and, only when EAGLE_AUTH_PASSWORD=1 (tests, break-glass), email + password.
// Cloudflare Access stays in front of the host; a signed-in person is the Access email header OR a Better Auth session.
import { betterAuth } from "better-auth";
import { magicLink } from "better-auth/plugins";
import type { Context } from "hono";
import { pool, asOwner } from "./db.ts";

/** Read-only scopes only; adding a write scope here needs Tyler (and Google app verification). */
export const GOOGLE_SCOPES = [
  "https://www.googleapis.com/auth/contacts.readonly",
  "https://www.googleapis.com/auth/gmail.readonly",
];

export async function isMemberEmail(email: string): Promise<boolean> {
  const r = await asOwner(tx => tx.query("select 1 from workspace_members where lower(email) = $1 and deleted_at is null limit 1", [email.toLowerCase()]));
  return !!r.rowCount;
}

/** Magic-link delivery (self-host, UTO-19441): SMTP when SMTP_HOST is set, else the link is printed to the server log, so a
 *  fresh `docker compose up` can sign in with no mail server (`docker compose logs eagle | grep magic`). */
export async function sendMagicLinkMail(email: string, url: string) {
  if (!process.env.SMTP_HOST) {
    console.log(`[auth] magic sign-in link for ${email} (SMTP_HOST unset, so it is printed here): ${url}`);
    return;
  }
  const { createTransport } = await import("nodemailer");
  const port = Number(process.env.SMTP_PORT || 587);
  await createTransport({
    host: process.env.SMTP_HOST, port, secure: port === 465,
    auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS || "" } : undefined,
  }).sendMail({
    from: process.env.SMTP_FROM || process.env.SMTP_USER || "eagle-eye@localhost", to: email,
    subject: "Your Eagle Eye sign-in link", text: `Sign in to Eagle Eye: ${url}\n\nThe link works once and expires in 15 minutes.`,
  });
}

let _auth: ReturnType<typeof make> | null = null;
function make() {
  const g = process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET
    ? { google: { clientId: process.env.GOOGLE_CLIENT_ID, clientSecret: process.env.GOOGLE_CLIENT_SECRET, scope: GOOGLE_SCOPES, accessType: "offline" as const, prompt: "consent" as const } }
    : {};
  return betterAuth({
    appName: "Eagle Eye",
    baseURL: process.env.BETTER_AUTH_URL || "https://app.eagleeye.sh",
    basePath: "/api/auth",
    secret: process.env.BETTER_AUTH_SECRET || (process.env.EAGLE_AUTH_PASSWORD === "1" ? "test-only-secret-test-only-secret-0000" : undefined),
    database: pool,
    user: { modelName: "ba_user" },
    session: { modelName: "ba_session", expiresIn: 60 * 60 * 24 * 30 },
    account: { modelName: "ba_account", accountLinking: { trustedProviders: ["google"] } },
    verification: { modelName: "ba_verification" },
    socialProviders: g,
    emailAndPassword: { enabled: process.env.EAGLE_AUTH_PASSWORD === "1", disableSignUp: false },
    databaseHooks: {
      user: { create: { before: async (u: any) => { if (!(await isMemberEmail(String(u.email)))) return false; } } },
    },
    // magic link: off unless EAGLE_AUTH_MAGIC_LINK=1 (the self-host module turns it on); sign-up stays members-only via the hook above
    plugins: process.env.EAGLE_AUTH_MAGIC_LINK === "1"
      ? [magicLink({ expiresIn: 15 * 60, sendMagicLink: async ({ email, url }) => { if (await isMemberEmail(email)) await sendMagicLinkMail(email, url); } })]
      : [],
    trustedOrigins: (process.env.BETTER_AUTH_ORIGINS || "https://app.eagleeye.sh").split(",").map(s => s.trim()).filter(Boolean),
  });
}
export const auth = () => (_auth ??= make());

/** The signed-in person's email from a Better Auth session cookie / bearer, or "". */
export async function sessionEmail(c: Context): Promise<string> {
  if (!/(^|[;\s])(__Secure-)?better-auth\.session_token=/.test(c.req.header("cookie") || "")) return "";
  const s = await auth().api.getSession({ headers: c.req.raw.headers }).catch(() => null);
  return (s?.user?.email || "").toLowerCase();
}

/** Cloudflare Access email first (it already authenticated the request at the edge), then a Better Auth session. */
export async function signedInEmail(c: Context): Promise<string> {
  return (c.req.header("cf-access-authenticated-user-email") || "").toLowerCase() || (await sessionEmail(c));
}
