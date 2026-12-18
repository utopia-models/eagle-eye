// Self-host (UTO-19885): the one email + password account of a local install, made at start from OWNER_EMAIL / OWNER_PASSWORD.
// Sign-up stays closed (auth.ts disableSignUp), so this is the only way an account appears; the address is marked verified because the
// operator typed it into their own .env. The user-create hook in auth.ts gives it its workspace (ee_provision_workspace) and trial.
// A changed OWNER_PASSWORD in .env replaces the stored hash on the next start.
import { auth, LOCAL_SIGNIN } from "./auth.ts";
import { ensureWorkspace } from "./identity.ts";
import { asOwner } from "./db.ts";

/** The self-hoster runs their own copy: their workspace has every feature for good (status 'owner', no trial end), like the deployment owner's. */
async function fullPlan(email: string, name: string) {
  const ws = await ensureWorkspace(email, name);
  await asOwner(tx => tx.query(`insert into workspace_billing (workspace_id, plan, status) values ($1, 'pro', 'owner')
    on conflict (workspace_id) do update set plan = 'pro', status = 'owner', trial_ends_at = null`, [ws]));
  return ws;
}

export async function ensureLocalOwner(env = process.env): Promise<"off" | "created" | "updated" | "kept"> {
  if (!LOCAL_SIGNIN) return "off";
  const r = await ensureAccount(env);
  const ws = await fullPlan((env.OWNER_EMAIL || "").trim().toLowerCase(), env.OWNER_NAME || "");
  if (env.EAGLE_SAMPLE_DATA !== "0") await (await import("./demo.ts")).seedSample(ws).catch(e => console.warn("sample leads not added:", String(e).slice(0, 200)));   // a first screen with made-up rows; EAGLE_SAMPLE_DATA=0 starts empty
  return r;
}
async function ensureAccount(env: NodeJS.ProcessEnv): Promise<"created" | "updated" | "kept"> {
  const email = (env.OWNER_EMAIL || "").trim().toLowerCase(), password = env.OWNER_PASSWORD || "";
  if (!email || !/^[^\s@]+@[^\s@]+$/.test(email)) throw new Error("EAGLE_LOCAL_SIGNIN=1 needs OWNER_EMAIL");
  if (password.length < 12) throw new Error("EAGLE_LOCAL_SIGNIN=1 needs OWNER_PASSWORD of 12+ characters (self-host/init.sh writes one)");
  const ctx = await auth().$context;
  const hash = await ctx.password.hash(password);
  const found = await ctx.internalAdapter.findUserByEmail(email, { includeAccounts: true });
  if (!found) {
    const user = await ctx.internalAdapter.createUser({ email, name: env.OWNER_NAME || email.split("@")[0], emailVerified: true }, { method: "admin" });
    await ctx.internalAdapter.linkAccount({ userId: user.id, providerId: "credential", accountId: user.id, password: hash });
    return "created";
  }
  const cred = found.accounts.find(a => a.providerId === "credential");
  if (!cred) {
    await ctx.internalAdapter.linkAccount({ userId: found.user.id, providerId: "credential", accountId: found.user.id, password: hash });
    return "updated";
  }
  if (cred.password && await ctx.password.verify({ password, hash: cred.password })) return "kept";
  await ctx.internalAdapter.updatePassword(found.user.id, hash);
  return "updated";
}
