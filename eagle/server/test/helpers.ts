// Imported FIRST by every test file: points the pool at the throwaway eagleeye_test database before db.ts loads.
process.env.PG_DATABASE = process.env.PG_TEST_DATABASE || "eagleeye_test";
process.env.EAGLE_OPEN_READ = "owner";
process.env.EAGLE_IN_PROCESS_TRUSTED = "1";   // app.request has no socket: count it as a caller on the box (src/caller.ts; production fails closed)
process.env.EAGLE_INGEST = "0";
process.env.EAGLE_TENANTS_DIR = new URL("./fixtures/tenants", import.meta.url).pathname;   // fixture tenants only: no real tenant config is read by tests
process.env.EAGLE_PRIVATE_CONFIG = "/nonexistent";   // and the private (Osman) checkout is never read by tests
process.env.EAGLE_OWNER_WORKSPACE = "owner";
process.env.VSL_SHOTS = process.env.VSL_TEST_SHOTS || "/nonexistent/eagle-test-shots"; // feed labels never read the real hunts/ folder

const { pool, asOwner } = await import("../src/db.ts");
const { runMigrations } = await import("../src/migrate.ts");
const { loadColumns } = await import("../src/rest.ts");
const { mintKey } = await import("../src/keys.ts");
const { seedDir } = await import("../src/seed.ts");
const { buildApp } = await import("../src/app.ts");
const { buildConsoleApp } = await import("../src/console.ts");

/** Fresh schema per test file: drop everything, re-run the real migrations (0001 core + 0002 workspace/hunt types). */
export async function resetDb() {
  const c = await pool.connect();
  try {
    await c.query("set role eagleeye_owner");
    await c.query("drop schema if exists drizzle cascade; drop schema if exists pgboss cascade; drop schema public cascade; create schema public");
  } finally { c.release(); }
  await runMigrations({ host: process.env.PGHOST || "/var/run/postgresql", database: process.env.PG_DATABASE, user: process.env.USER, ssl: false });
  await loadColumns();
  await seedDir(new URL("./fixtures/seed", import.meta.url).pathname);   // the same seed command a real deployment runs, with fixture config
}

export async function token(scopes: string[] = ["*"], workspace = "owner") {
  return (await mintKey({ workspace, name: `test-${workspace}`, scopes, ttlSeconds: 600 })).token;
}

export const app = buildApp();
/** The internal console API (EAGLE_ROLE=console): the routes that moved out of the product (Eagle products step 3). */
export const consoleApp = buildConsoleApp();
export async function capi(tok: string | null, method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
  const res = await consoleApp.request(path, { method, headers: { ...(tok ? { authorization: `Bearer ${tok}` } : {}), "content-type": "application/json", ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, body: await res.json().catch(() => null) as any, headers: res.headers };
}
export async function api(tok: string | null, method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
  const res = await app.request(path, { method, headers: { ...(tok ? { authorization: `Bearer ${tok}` } : {}), "content-type": "application/json", ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, body: await res.json().catch(() => null) as any, headers: res.headers };
}

export const item = (o: Record<string, unknown> = {}) => ({
  leadSource: "upwork", externalId: "~0221000000000000000001", target: "Shopify replatform", signal: "Upwork job alert",
  signalAt: "2026-11-21T20:00:00Z", upwork: { title: "Shopify replatform", postedAt: "2026-11-21T20:00:00Z" }, ...o,
});

export { pool, asOwner };
