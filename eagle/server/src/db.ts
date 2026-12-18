import pg from "pg";

// Ra: unix-socket peer auth as the OS user (no password exists to leak). Elsewhere: PG_DATABASE_URL.
export const PG_CONFIG: pg.ClientConfig = process.env.PG_DATABASE_URL
  ? { connectionString: process.env.PG_DATABASE_URL }
  : { host: process.env.PGHOST || "/var/run/postgresql", database: process.env.PG_DATABASE || "eagleeye", user: process.env.PG_USER || process.env.USER, ssl: false };

// Keep RAM low (Ra has ~1-2 GB free): a handful of connections is plenty for a few agents + one UI.
export const pool = new pg.Pool({ ...PG_CONFIG, max: Number(process.env.PG_POOL_MAX || 5), idleTimeoutMillis: 30_000,
  // A request query never holds a pool slot past 30 s (the unpaged feed build is 7-20 s on a loaded Ra); LISTEN, pg-boss and migrations use PG_CONFIG alone.
  statement_timeout: Number(process.env.PG_STATEMENT_TIMEOUT_MS || 30_000), query_timeout: Number(process.env.PG_STATEMENT_TIMEOUT_MS || 30_000) + 5_000,
  connectionTimeoutMillis: 10_000 });

export type Tx = pg.PoolClient;

export class HttpError extends Error {
  constructor(public status: number, message: string, public extra: Record<string, unknown> = {}) { super(message); }
}

/** One request = one transaction as role eagle_app, scoped to one workspace by RLS. */
export async function withWorkspace<T>(workspaceId: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
  const c = await pool.connect();
  try {
    await c.query("begin");
    await c.query("set local role eagle_app");
    await c.query("select set_config('app.workspace_id', $1, true)", [workspaceId]);
    const out = await fn(c);
    await c.query("commit");
    return out;
  } catch (e) {
    await c.query("rollback").catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}

/** Admin path (key minting, resolution, purge): the owner role, which has the owner_all policy. */
export async function asOwner<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
  const c = await pool.connect();
  try {
    await c.query("begin");
    await c.query("set local role eagleeye_owner");
    const out = await fn(c);
    await c.query("commit");
    return out;
  } catch (e) {
    await c.query("rollback").catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}

/** Request path with no workspace chosen yet: role eagle_app, so only the narrow ee_* functions (owner-defined, migration 0079) can see across workspaces. */
export async function asApp<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
  const c = await pool.connect();
  try {
    await c.query("begin");
    await c.query("set local role eagle_app");
    const out = await fn(c);
    await c.query("commit");
    return out;
  } catch (e) {
    await c.query("rollback").catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}

/** The product name of the owner's own workspace ("utopia") is an alias of its slug (OWNER). */
export const OWNER_ALIAS = "utopia";
export async function workspaceIdBySlug(slug: string): Promise<string | null> {
  const s = slug === OWNER_ALIAS ? (await import("./owner.ts")).OWNER : slug;
  return asApp(async tx => (await tx.query("select ee_workspace_id($1) id", [s])).rows[0]?.id ?? null);
}

/** A demo workspace (workspaces.is_demo): made-up rows, readable by anyone, never written through a session. */
const demoCache = new Map<string, { at: number; demo: boolean }>();   // read on every request: 60 s is plenty for a flag that changes by migration
export async function isDemoWorkspace(ws: string): Promise<boolean> {
  const hit = demoCache.get(ws);
  if (hit && Date.now() - hit.at < 60_000) return hit.demo;
  const demo = await asOwner(async tx => (await tx.query("select is_demo from workspaces where id = $1", [ws])).rows[0]?.is_demo === true);
  demoCache.set(ws, { at: Date.now(), demo });
  return demo;
}
export async function demoWorkspaces(): Promise<{ slug: string; name: string }[]> {
  return asOwner(async tx => (await tx.query("select slug, name from workspaces where is_demo and deleted_at is null order by slug")).rows);
}

export const snake = (s: string) => s.replace(/[A-Z]/g, c => "_" + c.toLowerCase());
export const camel = (s: string) => s.replace(/_([a-z0-9])/g, (_, c) => c.toUpperCase());
export function camelRow(r: Record<string, unknown>) {
  const o: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(r)) o[camel(k)] = v;
  return o;
}
