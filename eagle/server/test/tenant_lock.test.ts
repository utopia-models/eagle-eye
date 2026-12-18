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
const appMod: typeof import("../src/app.ts") = await import(separate);
const { buildConsoleApp } = await import("../src/console.ts");
const capp = buildConsoleApp(appMod);   // /api/agent/* moved to the internal console (Eagle products step 3), same OPEN_READ instance

const H = "cf-access-authenticated-user-email";
const as = async (email: string, path: string) => {
  const res = await (path.startsWith("/api/agent") ? capp : app).request(path, { headers: { [H]: email } });
  return { status: res.status, body: await res.json().catch(() => null) as any };
};
const GUEST = "guest@example.com", GUEST2 = "guest2@example.com", OWNER = "owner@example.com";

let tok: string;
before(async () => {
  await resetDb();
  tok = await token(["*"], "owner");
  await _api(tok, "POST", "/rest/leads?upsert=true", item({ externalId: "~owner-only-1", target: "the owner Only Co" }));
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
  test(`${email}: /api/accounts with no ?workspace= is Guest's tenant, ?workspace=owner is 403`, async () => {
    const r = await as(email, "/api/accounts");
    assert.equal(r.status, 200, names(r.body));
    assert.ok(!names(r.body).includes("the owner Only Co"));
    assert.equal((await as(email, "/api/accounts?workspace=owner")).status, 403);
  });
}

test("a stranger's email is 403 on both routes", async () => {
  assert.equal((await as("stranger@example.com", "/api/feed?workspace=guest")).status, 403);
  assert.equal((await as("stranger@example.com", "/api/accounts?workspace=guest")).status, 403);
});

test("the owner's email reads both workspaces; his default is his own, and he sees his row", async () => {
  for (const path of ["/api/feed", "/api/accounts"]) {
    assert.equal((await as(OWNER, path + "?workspace=owner")).status, 200, path);
    assert.equal((await as(OWNER, path + "?workspace=guest")).status, 200, path);
  }
  assert.ok(names((await as(OWNER, "/api/feed")).body).includes("the owner Only Co"));
  assert.ok(!names((await as(OWNER, "/api/feed?workspace=guest")).body).includes("the owner Only Co"));
});

// Osman 12-07: a viewer reads his own workspace and every write through his signed-in session is refused (403), tokens unaffected.
test("a viewer member reads but cannot write: POST /api/review/<slug>/answer is 403", async () => {
  const VIEWER = "owner@example.com";   // fixture: a viewer member of the guest workspace
  const read = await as(VIEWER, "/api/feed?workspace=guest");
  assert.equal(read.status, 200, names(read.body));
  const res = await app.request("/api/review/x/answer?workspace=guest", { method: "POST", headers: { [H]: VIEWER, "content-type": "application/json" }, body: JSON.stringify({ answer: "send" }) });
  assert.equal(res.status, 403);
  assert.match(JSON.stringify(await res.json()), /view-only/);
});

// Osman 12-07 (the owner: "he should be able to communicate with his agent"): an owner member writes in his own workspace, the agent token reads and answers,
// and nothing crosses into the other tenant.
const post = (email: string, path: string, body: unknown) => (path.startsWith("/api/agent") ? capp : app).request(path, { method: "POST", headers: { [H]: email, "content-type": "application/json" }, body: JSON.stringify(body) });
test("an owner member POSTs to his own workspace (agent message 201, listed back); the same POST to the owner workspace is 403", async () => {
  const w = await post(GUEST, "/api/agent/message?workspace=guest", { text: "add a Data Engineer hunt for fintech" });
  assert.equal(w.status, 201, JSON.stringify(await w.clone().json()));
  const mine = await as(GUEST, "/api/agent/messages?workspace=guest");
  assert.equal(mine.status, 200);
  assert.ok(mine.body.messages.some((m: any) => m.text === "add a Data Engineer hunt for fintech" && m.from === "person"));
  assert.equal((await post(GUEST, "/api/agent/message?workspace=owner", { text: "x" })).status, 403);
  assert.equal((await as(GUEST, "/api/feed?workspace=owner")).status, 403);
  assert.equal((await post(GUEST, "/api/review/x/answer?workspace=owner", { answer: "send" })).status, 403);
});

test("the agent token is one workspace: reads the thread, replies, writes leads in guest; ?workspace=owner is 403 with the same token", async () => {
  const gtok = await token(["*"], "guest");
  const bearerH = { authorization: `Bearer ${gtok}`, "content-type": "application/json" };
  const msgs = await (await capp.request("/api/agent/messages", { headers: bearerH })).json() as any;
  const last = msgs.messages.at(-1);
  const rep = await capp.request("/api/agent/reply", { method: "POST", headers: bearerH, body: JSON.stringify({ text: "done, hunt added", replyTo: last.id }) });
  assert.equal(rep.status, 201);
  const after = await (await capp.request("/api/agent/messages", { headers: bearerH })).json() as any;
  assert.ok(after.messages.some((m: any) => m.from === "agent" && m.replyTo === last.id));
  const w = await app.request("/rest/leads?upsert=true", { method: "POST", headers: bearerH, body: JSON.stringify({ leadSource: "application", externalId: "~guest-agent-1", target: "Guest Agent Co", signal: "agent", signalAt: "2026-12-07T20:00:00Z" }) });
  assert.ok([200, 201].includes(w.status), JSON.stringify(await w.json()));
  assert.equal((await app.request("/rest/leads?workspace=owner", { headers: bearerH })).status, 403);
  assert.equal((await capp.request("/api/agent/messages?workspace=owner", { headers: bearerH })).status, 403);
  // a person cannot post as the agent, and the viewer cannot message at all
  assert.equal((await post(GUEST, "/api/agent/reply?workspace=guest", { text: "x" })).status, 403);
  assert.equal((await post(OWNER, "/api/agent/message?workspace=guest", { text: "x" })).status, 403);
});

test("a retracted agent message and reply drop out of GET /api/agent/messages; the event rows stay (append-only), the rest of the thread is untouched", async () => {
  const { retractAgentEvents } = await import("../src/agent_retract.ts");
  const gtok = await token(["*"], "guest");
  const bearerH = { authorization: `Bearer ${gtok}`, "content-type": "application/json" };
  const keep = (await (await post(GUEST, "/api/agent/message?workspace=guest", { text: "real question" })).json()) as any;
  const junk = (await (await post(GUEST, "/api/agent/message?workspace=guest", { text: "TEST proof message" })).json()) as any;
  const jr = (await (await capp.request("/api/agent/reply", { method: "POST", headers: bearerH, body: JSON.stringify({ text: "TEST reply", replyTo: junk.id }) })).json()) as any;
  const ws = (await pool.query("select id from workspaces where slug = 'guest'")).rows[0].id;
  assert.deepEqual((await retractAgentEvents(ws, [junk.id, jr.id])).sort(), [junk.id, jr.id].sort());
  const mine = await as(GUEST, "/api/agent/messages?workspace=guest");
  assert.ok(mine.body.messages.some((m: any) => m.id === keep.id));
  assert.ok(!mine.body.messages.some((m: any) => m.id === junk.id || m.id === jr.id));
  assert.equal((await pool.query("select count(*)::int n from events where id = any($1::uuid[])", [[junk.id, jr.id]])).rows[0].n, 2);
});
