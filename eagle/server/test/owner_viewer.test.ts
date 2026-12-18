// UTO-19280: a viewer listed in the viewers file signs in with their own email, sees the owner's own page (forwarded as the owner), and can only read.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { mkdtempSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

const seen: { method: string; url: string; who: string; viewer: string }[] = [];
const edge = http.createServer((q, r) => { seen.push({ method: q.method!, url: q.url!, who: String(q.headers["cf-access-authenticated-user-email"] || ""), viewer: String(q.headers["x-eagle-viewer-email"] || "") }); r.end("owner page"); });
await new Promise<void>(ok => edge.listen(0, "127.0.0.1", ok));
const dir = mkdtempSync(join(tmpdir(), "viewers-"));
writeFileSync(join(dir, "viewers.txt"), "# view-only logins\nviewer@example.com   # a partner\n");
process.env.EAGLE_AUTH_TEST = "1";
process.env.EAGLE_PUBLIC_HOSTS = "app.test";
process.env.EAGLE_PROXY_KEY = "k".repeat(64);
process.env.EAGLE_OWNER_EMAILS = "owner@example.com";
process.env.EAGLE_OWNER_EDGE = `http://127.0.0.1:${(edge.address() as any).port}`;
process.env.EAGLE_VIEWERS_FILE = join(dir, "viewers.txt");
const { Hono } = await import("hono");
const { ownerGateway, parseViewers } = await import("../src/owner_gateway.ts");
const app = new Hono();
ownerGateway(app);
app.all("*", c => c.text("customer app"));
after(() => edge.close());
const as = (email: string, path: string, method = "GET") =>
  app.request(path, { method, headers: { host: "app.test", "x-eagle-proxy-key": "k".repeat(64), "x-eagle-proxy-email": email }, body: method === "GET" ? undefined : "{}" });

test("the viewers file: one email a line, comments dropped", () => {
  assert.deepEqual([...parseViewers("# x@example.com\na@example.com # note\n\nB@Example.com, c@example.com\n")], ["a@example.com", "b@example.com", "c@example.com"]);
});

test("a viewer reads the owner's own page, forwarded as the owner", async () => {
  const r = await as("viewer@example.com", "/api/lanes");
  assert.equal(r.status, 200);
  assert.equal(await r.text(), "owner page");
  assert.deepEqual(seen.at(-1), { method: "GET", url: "/api/lanes", who: "owner@example.com", viewer: "viewer@example.com" });
});

test("a viewer cannot write", async () => {
  const n = seen.length;
  for (const m of ["POST", "PUT", "PATCH", "DELETE"]) assert.equal((await as("viewer@example.com", "/api/take", m)).status, 403);
  assert.equal(seen.length, n, "no write reached the edge");
});

test("the owner still writes; a stranger still gets only the customer paths", async () => {
  assert.equal((await as("owner@example.com", "/api/take", "POST")).status, 200);
  assert.equal(seen.at(-1)!.viewer, "");
  assert.equal((await as("stranger@example.com", "/api/lanes")).status, 404);
  assert.equal(await (await as("stranger@example.com", "/")).text(), "customer app");
});
