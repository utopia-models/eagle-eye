import { resetDb, pool, token, api as _api, asOwner, item } from "./helpers.ts";
import { test, before, after } from "node:test";
import assert from "node:assert/strict";

// OPEN_READ is read once when app.ts loads and helpers.ts pins it to "owner". Production serves both tenants, so load a second
// instance of the app with both open (the query makes the loader treat it as a separate module; it sits in a variable so tsc
// does not try to resolve it).
process.env.EAGLE_OPEN_READ = "owner,guest";
const separate = "../src/app.ts?tenant-lock";
const { buildApp }: typeof import("../src/app.ts") = await import(separate);
const app = buildApp();

const H = "cf-access-authenticated-user-email";
const as = async (email: string, path: string) => {
  const res = await app.request(path, { headers: { [H]: email } });
  return { status: res.status, body: await res.json().catch(() => null) as any };
};
const GUEST = "guest@example.com", GUEST2 = "guest2@example.com", OWNER = "owner@example.com";

let tok: string;
before(async () => {
  await resetDb();
  tok = await token(["*"], "owner");
  await _api(tok, "POST", "/rest/huntItems?upsert=true", item({ externalId: "~owner-only-1", target: "the owner Only Co" }));
});
after(() => pool.end());

const names = (b: any) => JSON.stringify(b);

for (const email of [GUEST, GUEST2]) {
  test(`${email}: /api/feed with no ?workspace= is Guest's tenant, never the owner's rows`, async () => {
    const r = await as(email, "/api/feed");
    assert.equal(r.status, 200, names(r.body));
    assert.ok(!names(r.body).includes("the owner Only Co"), "the owner's row leaked into Guest's feed");
  });
  test(`${email}: /api/feed?workspace=owner is 403`, async () => {
    assert.equal((await as(email, "/api/feed?workspace=owner")).status, 403);
  });
  test(`${email}: /api/roosts with no ?workspace= is Guest's tenant, ?workspace=owner is 403`, async () => {
    const r = await as(email, "/api/roosts");
    assert.equal(r.status, 200, names(r.body));
    assert.ok(!names(r.body).includes("the owner Only Co"));
    assert.equal((await as(email, "/api/roosts?workspace=owner")).status, 403);
  });
}

test("a stranger's email is 403 on both routes", async () => {
  assert.equal((await as("stranger@example.com", "/api/feed?workspace=guest")).status, 403);
  assert.equal((await as("stranger@example.com", "/api/roosts?workspace=guest")).status, 403);
});

test("the owner's email reads both workspaces; his default is his own, and he sees his row", async () => {
  for (const path of ["/api/feed", "/api/roosts"]) {
    assert.equal((await as(OWNER, path + "?workspace=owner")).status, 200, path);
    assert.equal((await as(OWNER, path + "?workspace=guest")).status, 200, path);
  }
  assert.ok(names((await as(OWNER, "/api/feed")).body).includes("the owner Only Co"));
  assert.ok(!names((await as(OWNER, "/api/feed?workspace=guest")).body).includes("the owner Only Co"));
});
