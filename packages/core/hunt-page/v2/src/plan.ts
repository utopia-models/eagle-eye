// PLAN tab (Tyler cards 12-01 ~22:15 ET, UTO-4447): four blocks from live data, never invented.
//   goals    December cash, outreach touches/day, funding applications/week, sends  (measured from touches + opportunities)
//   videos   today's videos: planned vs recorded vs sent                              (one_shots, recordings, touches)
//   brand    the tyleryouk.com pages, each with a live HTTP check                    (probed here, 5 s timeout)
//   people   the People list in numbers: roosts, clients, next steps due             (roostRows)
// Targets and the page list are config (PLAN_CONFIG = path to JSON {targets:{...}, pages:[url,...]}); a missing target shows no bar.
import { readFileSync } from "node:fs";
import { withWorkspace, type Tx } from "./db.ts";
import { roostRows } from "./roosts.ts";

export type Probe = { url: string; ok: boolean; status: number | null; ms: number | null; error?: string; at: string };
export type PlanConfig = { targets: { cash_cents?: number; touches_per_day?: number; funding_per_week?: number; sends_per_day?: number }; pages: string[]; tz: string };

const DEFAULT_PAGES = ["https://tyleryouk.com/"];

export function loadConfig(path = process.env.PLAN_CONFIG): PlanConfig {
  let j: any = {};
  if (path) { try { j = JSON.parse(readFileSync(path, "utf8")); } catch { /* absent config = defaults */ } }
  return { targets: j.targets ?? {}, pages: Array.isArray(j.pages) && j.pages.length ? j.pages.map(String) : DEFAULT_PAGES, tz: j.tz || "America/New_York" };
}

/** One live check: GET (HEAD is refused by some hosts), follow redirects, 5 s budget. ok = a 2xx/3xx final status. */
export async function probe(url: string, f: typeof fetch = fetch, timeoutMs = 5000): Promise<Probe> {
  const t0 = Date.now(), at = new Date().toISOString();
  try {
    const r = await f(url, { method: "GET", redirect: "follow", signal: AbortSignal.timeout(timeoutMs), headers: { "user-agent": "eagle-eye-plan-probe" } });
    try { await r.body?.cancel(); } catch { /* body already closed */ }
    return { url, ok: r.status >= 200 && r.status < 400, status: r.status, ms: Date.now() - t0, at };
  } catch (e: any) {
    return { url, ok: false, status: null, ms: null, error: String(e?.name === "TimeoutError" ? "timeout" : e?.message || e).slice(0, 120), at };
  }
}

let cache: { at: number; pages: Probe[] } | null = null;
export async function probePages(pages: string[], f: typeof fetch = fetch, ttlMs = 30_000): Promise<Probe[]> {
  if (cache && Date.now() - cache.at < ttlMs && cache.pages.map(p => p.url).join() === pages.join()) return cache.pages;
  const out = await Promise.all(pages.map(u => probe(u, f)));
  cache = { at: Date.now(), pages: out };
  return out;
}

const n = (v: unknown) => Number(v ?? 0) || 0;

export async function planNumbers(tx: Tx, tz: string) {
  const one = async (sql: string, args: unknown[] = []) => (await tx.query(sql, args)).rows[0] ?? {};
  // "today" / "this month" in the plan's own zone, so a send at 11 pm ET counts for that day
  const t = await one(`select
      count(*) filter (where sent_at >= date_trunc('day', now() at time zone $1) at time zone $1) as today,
      count(*) filter (where sent_at >= now() - interval '7 days') as week,
      count(*) filter (where sent_at >= date_trunc('day', now() at time zone $1) at time zone $1 and channel = 'sms') as sms_today
    from touches`, [tz]);
  const byChannel = (await tx.query(`select channel, count(*) filter (where sent_at >= date_trunc('day', now() at time zone $1) at time zone $1) as today,
      count(*) filter (where sent_at >= now() - interval '7 days') as week from touches group by channel order by 3 desc`, [tz])).rows
    .map(r => ({ channel: r.channel as string, today: n(r.today), week: n(r.week) }));
  const funding = await one(`select count(distinct i.id) as apps from touches t join hunt_items i on i.id = t.item_id
      where t.sent_at >= now() - interval '7 days' and i.hunt_type in ('funding','investor') and i.deleted_at is null`);
  const cash = await one(`select
      coalesce(sum(amount_cents) filter (where stage = 'paid' and updated_at >= date_trunc('month', now() at time zone $1) at time zone $1), 0) as paid,
      coalesce(sum(amount_cents) filter (where stage = 'won'  and updated_at >= date_trunc('month', now() at time zone $1) at time zone $1), 0) as won,
      coalesce(sum(amount_cents) filter (where stage in ('open','proposal')), 0) as pipeline,
      count(*) filter (where stage in ('open','proposal')) as open_n
    from opportunities where deleted_at is null`, [tz]);
  const v = await one(`select
      (select count(*) from one_shots where deleted_at is null and kind in ('vsl','loom','demo') and created_at >= date_trunc('day', now() at time zone $1) at time zone $1) as planned,
      (select count(*) from recordings where deleted_at is null and recorded_at >= date_trunc('day', now() at time zone $1) at time zone $1) as recorded,
      (select count(distinct one_shot_id) from touches where one_shot_id is not null and sent_at >= date_trunc('day', now() at time zone $1) at time zone $1) as sent`, [tz]);
  const ppl = await roostRows(tx);
  const now = Date.now();
  return {
    goals: {
      touches: { today: n(t.today), week: n(t.week), per_day_7d: Math.round((n(t.week) / 7) * 10) / 10 },
      funding: { week: n(funding.apps) },
      sends: { today: n(t.today), week: n(t.week), by_channel: byChannel },
      cash: { paid_cents: n(cash.paid), won_cents: n(cash.won), pipeline_cents: n(cash.pipeline), open_opportunities: n(cash.open_n) },
    },
    videos: { planned: n(v.planned), recorded: n(v.recorded), sent: n(v.sent) },
    people: {
      total: ppl.length,
      roosts: ppl.filter(p => p.lifecycle === "roost" || p.lifecycle === "engaged").length,
      clients: ppl.filter(p => p.lifecycle === "customer" || p.lifecycle === "advocate").length,
      due: ppl.filter(p => p.next?.due && Date.parse(p.next.due) <= now).length,
      next: ppl.filter(p => p.next).slice(0, 6).map(p => ({ name: p.name, what: p.next!.what, due: p.next!.due, owner: p.next!.owner, lifecycle: p.lifecycle })),
    },
  };
}

export async function buildPlan(ws: string, cfg = loadConfig(), f: typeof fetch = fetch) {
  const [nums, pages] = await Promise.all([withWorkspace(ws, tx => planNumbers(tx, cfg.tz)), probePages(cfg.pages, f)]);
  return { ...nums, targets: cfg.targets, brand: { pages, ok: pages.filter(p => p.ok).length, total: pages.length }, tz: cfg.tz, built: new Date().toISOString() };
}
