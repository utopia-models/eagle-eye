// Realtime: INSERT events -> trigger pg_notify('eagle_events', {w, id}) -> ONE LISTEN connection here ->
// fan-out to the SSE clients of that workspace. NOTIFY carries only the cursor (8,000-byte cap); the row is read here.
// Reconnects send Last-Event-ID (= events.id, uuidv7, time-ordered) and get a replay of everything after it.
import pg from "pg";
import { PG_CONFIG, withWorkspace, camelRow } from "./db.ts";

export type StreamMsg = { id: string; type: string; data: unknown };
type Sub = (m: StreamMsg) => void;
const subs = new Map<string, Set<Sub>>();
let listener: pg.Client | null = null;
let stopping = false;

async function hydrate(ws: string, ids: string[]): Promise<StreamMsg[]> {
  return withWorkspace(ws, async tx => {
    const ev = (await tx.query("select * from events where id = any($1::uuid[]) order by id", [ids])).rows;
    const itemIds = [...new Set(ev.map(e => e.item_id).filter(Boolean))];
    const rows = itemIds.length ? (await tx.query("select * from feed_rows where id = any($1::uuid[])", [itemIds])).rows : [];
    const byId = new Map(rows.map(r => [r.id, camelRow(r)]));
    return ev.map(e => ({ id: e.id, type: e.type, data: { ...camelRow(e), item: e.item_id ? byId.get(e.item_id) ?? null : null } }));
  });
}

export async function replay(ws: string, after: string | null, limit = 500): Promise<StreamMsg[]> {
  if (!after) return [];
  const ids = await withWorkspace(ws, async tx => (await tx.query("select id from events where id > $1 order by id limit $2", [after, limit])).rows.map(r => r.id));
  return ids.length ? hydrate(ws, ids) : [];
}

// One drain loop per workspace: a burst of NOTIFYs (one transaction can write dozens of events) is hydrated in a single
// query and dispatched in id order. Hydrating each notification concurrently let a later id overtake an earlier one,
// and clients (which skip ids <= the last one sent) dropped the earlier event.
const pending = new Map<string, string[]>();
const draining = new Set<string>();
async function drain(w: string) {
  if (draining.has(w)) return;
  draining.add(w);
  try {
    for (let ids = pending.get(w) ?? []; ids.length; ids = pending.get(w) ?? []) {
      pending.set(w, []);
      const msgs = await hydrate(w, ids.sort());
      const set = subs.get(w);
      if (set) for (const m of msgs) for (const s of set) s(m);
    }
  } catch (e) { console.error("stream drain", e); }
  finally { draining.delete(w); }
}

// Reconnect (fleet#10614): any loss of the LISTEN connection (end/error) or a failed connect retries with capped
// exponential backoff (1 s -> 15 s, jittered) until it is back, re-LISTENs, and tells every open stream to resync
// (replay what it missed while the listener was down, then a "resync" frame so the page re-reads its feed).
const resyncs = new Set<() => void>();
export const onResync = (fn: () => void) => { resyncs.add(fn); return () => { resyncs.delete(fn); }; };
const log = (msg: string) => console.log(`${new Date().toISOString()} stream-listener ${msg}`);
let retry: NodeJS.Timeout | null = null;
let attempts = 0;
let everUp = false;

async function connectOnce() {
  const c = new pg.Client(PG_CONFIG);
  let dead = false;
  const lost = (why: string) => {
    if (dead) return; dead = true;
    if (listener === c) listener = null;
    c.removeAllListeners(); c.on("error", () => {}); c.end().catch(() => {});
    if (!stopping) { log(`connection lost (${why}); reconnecting`); schedule(); }
  };
  c.on("error", e => lost(e.message));
  c.on("end", () => lost("ended"));
  c.on("notification", n => {
    try {
      const { w, id } = JSON.parse(n.payload || "{}");
      if (!subs.get(w)?.size) return;
      (pending.get(w) ?? pending.set(w, []).get(w)!).push(id);
      void drain(w);
    } catch (e) { console.error("stream notify", e); }
  });
  try {
    await c.connect();
    await c.query("listen eagle_events");
  } catch (e) { dead = true; c.removeAllListeners(); c.on("error", () => {}); c.end().catch(() => {}); throw e; }
  if (stopping) { dead = true; await c.end().catch(() => {}); return; }
  listener = c;
}

function schedule() {
  if (stopping || retry) return;
  const delay = Math.round(Math.min(15_000, 1000 * 2 ** Math.min(attempts, 4)) * (0.75 + Math.random() * 0.5));
  attempts++;
  retry = setTimeout(async () => {
    retry = null;
    try {
      await connectOnce();
      if (stopping) return;
      log(`reconnected after ${attempts} attempt(s); LISTEN eagle_events restored; resyncing ${subscriberCount()} open stream(s)`);
      attempts = 0;
      for (const fn of [...resyncs]) { try { fn(); } catch (e) { console.error("stream resync", e); } }
    } catch (e) { log(`reconnect attempt ${attempts} failed: ${(e as Error).message}`); schedule(); }
  }, delay);
}

export async function startListener() {
  stopping = false;
  try { await connectOnce(); everUp = true; attempts = 0; }
  catch (e) { if (!everUp && process.env.NODE_ENV === "test") throw e; log(`initial connect failed: ${(e as Error).message}`); schedule(); }
}

export async function stopListener() { stopping = true; if (retry) clearTimeout(retry); retry = null; const l = listener; listener = null; await l?.end().catch(() => {}); }

export function subscribe(ws: string, fn: Sub) {
  let set = subs.get(ws);
  if (!set) subs.set(ws, (set = new Set()));
  set.add(fn);
  return () => { set!.delete(fn); };
}

export const subscriberCount = () => [...subs.values()].reduce((n, s) => n + s.size, 0);
