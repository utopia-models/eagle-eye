// UTO-19885: a self-host (EAGLE_LOCAL_SIGNIN=1) signs in with the owner's email + password from .env, with no vault script, no Google client
// and no mail sender; sign-up stays closed; the owner's workspace has the full plan for good; a restart keeps the account, a new password replaces it.
process.env.EAGLE_LOCAL_SIGNIN = "1";
process.env.EAGLE_NO_VAULT = "1";
process.env.BETTER_AUTH_SECRET = "self-host-test-secret-self-host-test-secret";
process.env.EAGLE_SECRETS_KEY = "self-host-sealing-key-self-host-sealing";
process.env.BETTER_AUTH_URL = "http://localhost:8798";
process.env.EAGLE_PUBLIC_HOSTS = "localhost";
process.env.OWNER_EMAIL = "Owner@Example.com";
process.env.OWNER_PASSWORD = "first-password-123";
const { resetDb, pool, app } = await import("./helpers.ts");
const { ensureLocalOwner } = await import("../src/local_owner.ts");
import { test, before, after } from "node:test";
import assert from "node:assert/strict";

before(resetDb);
after(() => pool.end());
const H = { origin: "http://localhost:8798", host: "localhost", "content-type": "application/json" };
const post = (path: string, body: unknown) => app.request(path, { method: "POST", headers: H, body: JSON.stringify(body) });
const cookieOf = (r: Response) => r.headers.getSetCookie().map(c => c.split(";")[0]).join("; ");

test("the sign-in page offers email + password only", async () => {
  assert.deepEqual(await (await app.request("/api/app/signin-options", { headers: H })).json(), { password: true, google: false, magicLink: false });
});

test("the owner account is made at start and signs in to a full-plan workspace; sign-up is closed", async () => {
  assert.equal(await ensureLocalOwner(), "created");
  assert.equal(await ensureLocalOwner(), "kept");
  assert.notEqual((await post("/api/auth/sign-up/email", { email: "stranger@example.com", password: "stranger-password-1", name: "x" })).status, 200);
  assert.equal((await post("/api/auth/sign-in/email", { email: "owner@example.com", password: "wrong-password-123" })).status, 401);
  const si = await post("/api/auth/sign-in/email", { email: "owner@example.com", password: "first-password-123" });
  assert.equal(si.status, 200);
  const st: any = await (await app.request("/api/app/state", { headers: { ...H, cookie: cookieOf(si) } })).json();
  assert.equal(st.email, "owner@example.com");
  assert.equal(st.plan.plan, "pro"); assert.equal(st.plan.status, "owner"); assert.equal(st.plan.trialEndsAt, null);
  assert.equal(st.leads, 0);
});

test("a changed OWNER_PASSWORD replaces the old one on the next start", async () => {
  process.env.OWNER_PASSWORD = "second-password-456";
  assert.equal(await ensureLocalOwner(), "updated");
  assert.equal((await post("/api/auth/sign-in/email", { email: "owner@example.com", password: "first-password-123" })).status, 401);
  assert.equal((await post("/api/auth/sign-in/email", { email: "owner@example.com", password: "second-password-456" })).status, 200);
});
