// UTO-13003 (Architect decision #12880): Twenty is the single source of truth for deals, as it is for accounts and contacts.
// Eagle Eye keeps no deal values of its own: the Accounts list and /api/portfolio read each deal's amount and stage from Twenty
// through this read-through cache, keyed by the Twenty deal id.
//
// Copied from Twenty's own pattern (docs.twenty.com/developers/api-and-webhooks/webhooks + the REST API):
//   - a full read of GET /rest/deals (cursor paging: limit + starting_after, pageInfo.hasNextPage / endCursor), the same call
//     inbound/crm/crm.py and eagle/people/account_kind_sync.py make;
//   - a webhook per change: Twenty POSTs `{ event | eventName: "deal.created|updated|deleted", data | record, timestamp }` with
//     X-Twenty-Webhook-Timestamp and X-Twenty-Webhook-Signature = hex HMAC-SHA256(secret, "<timestamp>:<raw JSON body>");
//     a verified deal event upserts or drops that one deal in the cache;
//   - a 5-minute full refresh as the fallback when a webhook is missed (Twenty's delivery is best-effort).
// The API key: TWENTY_API_KEY, else the file TWENTY_API_KEY_FILE, else Infisical utopia/TWENTY_API_KEY through the fleet's own helper
// (~/.claude/scripts/infisical-get.sh, the route eagle/people/account_kind_sync.py already uses on Ra). It is never logged or printed.
// The webhook secret: TWENTY_WEBHOOK_SECRET, else Infisical utopia/TWENTY_WEBHOOK_SECRET. No secret: every webhook is refused (401).
import { createHmac, timingSafeEqual } from "node:crypto";
import { execFile } from "node:child_process";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { deploy } from "./deploy.ts";

/** One Twenty deal as Eagle reads it (inbound/crm/schema.py `deal`: stage, amountCents, source, externalId, kind, status, person). */
export type TwentyDeal = {
  id: string; personId: string | null; name: string; stage: string; amountCents: number | null;
  kind: string | null; source: string | null; status: string | null; updatedAt: string | null;
};

/** Twenty's deal stages that close a deal without money (inbound/crm/schema.py STAGES): never counted, never shown as an open deal. */
export const LOST_STAGES = new Set(["lost", "no_show"]);
/** Stages that mean the money landed or the engagement is signed and running. */
export const WON_STAGES = new Set(["paid", "active", "invoiced", "long_term"]);

export const REFRESH_MS = 5 * 60_000;
export const twentyUrl = () => (process.env.TWENTY_URL || deploy("twentyUrl", "http://127.0.0.1:3020")).replace(/\/+$/, "");   // Ra: eagle-server.service sets TWENTY_URL

/** A Twenty REST deal record -> TwentyDeal (amountCents may arrive as a string or a number; a deleted record is null). */
export function fromTwenty(r: any): TwentyDeal | null {
  if (!r || typeof r !== "object" || !r.id || r.deletedAt) return null;
  const amt = r.amountCents == null || r.amountCents === "" ? null : Number(r.amountCents);
  return {
    id: String(r.id), personId: r.personId ? String(r.personId) : null, name: String(r.name ?? ""), stage: String(r.stage ?? "").toLowerCase(),
    amountCents: amt != null && Number.isFinite(amt) ? Math.round(amt) : null,
    kind: r.kind ? String(r.kind).toLowerCase() : null, source: r.source ?? null, status: r.status ?? null, updatedAt: r.updatedAt ?? null,
  };
}

/** The cache: Twenty deal id -> deal. `loadedAt` null until the first full read lands. */
export class DealCache {
  deals = new Map<string, TwentyDeal>();
  loadedAt: number | null = null;
  lastError: string | null = null;
  private inflight: Promise<void> | null = null;
  private timer: NodeJS.Timeout | null = null;
  constructor(private fetchAll: () => Promise<any[]>) {}

  /** Replace the whole cache from one full read. A failed read keeps the last good cache (stale beats empty). */
  refresh(): Promise<void> {
    if (this.inflight) return this.inflight;
    this.inflight = (async () => {
      try {
        const next = new Map<string, TwentyDeal>();
        for (const r of await this.fetchAll()) { const d = fromTwenty(r); if (d) next.set(d.id, d); }
        this.deals = next; this.loadedAt = Date.now(); this.lastError = null;
      } catch (e) {
        this.lastError = String((e as Error)?.message ?? e).slice(0, 200);
        console.warn("twenty deals refresh failed:", this.lastError);
      } finally { this.inflight = null; }
    })();
    return this.inflight;
  }

  /** Read-through: the first read (or one older than the refresh window) waits for Twenty; later reads use the cache. */
  async all(): Promise<TwentyDeal[]> {
    if (this.loadedAt == null || Date.now() - this.loadedAt > REFRESH_MS * 2) await this.refresh();
    return [...this.deals.values()];
  }

  /** One webhook event: created/updated upserts the record, deleted (or a soft-deleted record) drops it. -> whether it was a deal event. */
  apply(event: string, record: any): boolean {
    const [obj, action] = String(event || "").toLowerCase().split(".");
    if (obj !== "deal" || !record?.id) return false;
    const d = action === "deleted" || action === "destroyed" ? null : fromTwenty(record);
    if (d) this.deals.set(d.id, d); else this.deals.delete(String(record.id));
    return true;
  }

  start(every = REFRESH_MS) {
    if (this.timer) return;
    void this.refresh();
    this.timer = setInterval(() => void this.refresh(), every);
    this.timer.unref();
  }
  stop() { if (this.timer) clearInterval(this.timer); this.timer = null; }
}

// ---------- the key (never printed) ----------
let keyMemo: Promise<string | null> | null = null;
function infisical(project: string, key: string): Promise<string | null> {
  const script = homedir() + "/.claude/scripts/infisical-get.sh";
  return new Promise(res => execFile("bash", [script, project, key], { timeout: 60_000 }, (err, out) => res(err ? null : String(out).trim() || null)));
}
export function twentyKey(): Promise<string | null> {
  if (process.env.TWENTY_API_KEY) return Promise.resolve(process.env.TWENTY_API_KEY);
  if (process.env.TWENTY_API_KEY_FILE) { try { return Promise.resolve(readFileSync(process.env.TWENTY_API_KEY_FILE, "utf8").trim() || null); } catch { return Promise.resolve(null); } }
  if (process.env.TWENTY_INFISICAL === "0") return Promise.resolve(null);
  return (keyMemo ??= infisical("utopia", "TWENTY_API_KEY").then(k => { if (!k) keyMemo = null; return k; }));
}
let secretMemo: Promise<string | null> | null = null;
export function webhookSecret(): Promise<string | null> {
  if (process.env.TWENTY_WEBHOOK_SECRET) return Promise.resolve(process.env.TWENTY_WEBHOOK_SECRET);
  if (process.env.TWENTY_INFISICAL === "0") return Promise.resolve(null);
  return (secretMemo ??= infisical("utopia", "TWENTY_WEBHOOK_SECRET").then(k => { if (!k) secretMemo = null; return k; }));
}

/** GET /rest/deals, every page. */
export async function fetchTwentyDeals(base = twentyUrl(), key?: string | null): Promise<any[]> {
  const tok = key ?? await twentyKey();
  if (!tok) throw new Error("no Twenty API key (TWENTY_API_KEY / TWENTY_API_KEY_FILE / Infisical utopia/TWENTY_API_KEY)");
  const out: any[] = [];
  let cursor: string | null = null;
  for (let page = 0; page < 200; page++) {
    const q = "limit=200" + (cursor ? "&starting_after=" + encodeURIComponent(cursor) : "");
    const r = await fetch(`${base}/rest/deals?${q}`, { headers: { authorization: "Bearer " + tok, accept: "application/json" }, signal: AbortSignal.timeout(30_000) });
    if (!r.ok) throw new Error(`twenty /rest/deals ${r.status}`);
    const b: any = await r.json();
    out.push(...(b?.data?.deals ?? []));
    const pi = b?.pageInfo ?? {};
    if (!pi.hasNextPage || !pi.endCursor) return out;
    cursor = pi.endCursor;
  }
  return out;
}

/** Twenty's webhook signature: hex HMAC-SHA256(secret, `${timestamp}:${body}`), compared in constant time. */
export function verifySignature(secret: string, timestamp: string | undefined, body: string, signature: string | undefined): boolean {
  if (!secret || !timestamp || !signature) return false;
  const want = createHmac("sha256", secret).update(`${timestamp}:${body}`).digest("hex");
  const a = Buffer.from(want), b = Buffer.from(signature.trim().toLowerCase());
  return a.length === b.length && timingSafeEqual(a, b);
}

/** The webhook body -> [event, record]: the documented shape {event, data} and the shape Twenty sends {eventName, record}. */
export function parseWebhook(body: any): [string, any] {
  return [String(body?.eventName ?? body?.event ?? ""), body?.record ?? body?.data ?? null];
}

/** The one cache the server uses (owner workspace: Twenty is the owner's CRM). Tests swap the fetcher with setDealSource. */
export let dealCache = new DealCache(() => fetchTwentyDeals());
export function setDealSource(fetchAll: () => Promise<any[]>) { dealCache.stop(); dealCache = new DealCache(fetchAll); return dealCache; }

/** Account-row shape (portfolio.ts AccountRow.deals) for one person: every deal except the lost ones, open deals first. */
export function dealsForPerson(deals: TwentyDeal[], twentyPersonId: string | null | undefined) {
  if (!twentyPersonId) return [];
  return deals.filter(d => d.personId === twentyPersonId && !LOST_STAGES.has(d.stage))
    .sort((a, b) => Number(WON_STAGES.has(a.stage)) - Number(WON_STAGES.has(b.stage)) || String(a.updatedAt ?? "").localeCompare(String(b.updatedAt ?? "")))
    .map(d => ({ id: d.id, pipeline: d.kind ?? "sales", stage: d.stage, title: d.name, amountCents: d.amountCents, source: "twenty" as const }));
}
