// UTO-10228: Better Auth sign-in for the people in workspace_members; a stranger cannot make an account; the session reads as /api/me.
process.env.EAGLE_AUTH_PASSWORD = "1";
const { resetDb, pool, app } = await import("./helpers.ts");
import { test, before, after } from "node:test";
import assert from "node:assert/strict";

before(resetDb);
after(() => pool.end());

const post = (path: string, body: unknown) => app.request(path, { method: "POST", headers: { "content-type": "application/json", origin: "https://eagle.utopiamodels.ai" }, body: JSON.stringify(body) });
const cookieOf = (r: Response) => r.headers.getSetCookie().map(c => c.split(";")[0]).join("; ");

test("a member signs up, signs in, and /api/me names them with their workspace", async () => {
  const up = await post("/api/auth/sign-up/email", { email: "guest@example.com", password: "correct-horse-battery-1", name: "Guest" });
  assert.equal(up.status, 200);
  const si = await post("/api/auth/sign-in/email", { email: "guest@example.com", password: "correct-horse-battery-1" });
  assert.equal(si.status, 200);
  const me = await app.request("/api/me", { headers: { cookie: cookieOf(si) } });
  const b: any = await me.json();
  assert.equal(b.email, "guest@example.com");
  assert.ok(b.workspaces.some((w: any) => w.slug === "guest"));
});

test("an email that is in no workspace cannot create an account", async () => {
  const up = await post("/api/auth/sign-up/email", { email: "stranger@example.com", password: "correct-horse-battery-1", name: "X" });
  assert.notEqual(up.status, 200);
  const n = (await pool.query("select count(*)::int n from ba_user where email = 'stranger@example.com'")).rows[0].n;
  assert.equal(n, 0);
});

test("no session and no Access header is nobody", async () => {
  const b: any = await (await app.request("/api/me")).json();
  assert.equal(b.email, null);
});
