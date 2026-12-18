// UTO-13766 (Learning Hub v1): a student's Copy clicks on the hub (learn.utopiamodels.ai) land as hub events on their Eagle Eye account.
//   POST /api/learn/e   {e: "copy", s, module, block, agent, sid, path}. No bearer token: the hub's Worker (utopia-models/sites
//                       learn-site/worker.js) forwards it through Cloudflare Access with the service token, as the one-shot viewer's
//                       beacon does (viewer.ts). `s` is the account id the student's hub link carried (?s=<Twenty person id>); an id
//                       that is no account of the owner's workspace is refused (404), so a stranger cannot write onto anyone's account.
//                       Each (account, session, module, block) is stored once; a repeat answers recorded: false.
//   GET /api/v2/accounts/:id/hub   the account's hub events, newest first, and a summary (copies, modules, last copy).
// The account timeline (GET /api/v2/accounts/:id/timeline) shows each one as "Copied from the Learning Hub: <module> step <n>".
import { createHmac, timingSafeEqual } from "node:crypto";
import { execFile } from "node:child_process";
import { homedir } from "node:os";
import { asOwner, withWorkspace, HttpError, type Tx } from "./db.ts";
import { OWNER } from "./owner.ts";
import type { AccountEvent } from "./account_crm.ts";
import { twentyRead } from "./twenty_read.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const SLUG = /^[a-z0-9][a-z0-9-]{0,59}$/;
const BLOCK = /^[A-Za-z0-9][A-Za-z0-9-]{0,19}$/;
export const HUB_AGENTS = ["claude-code", "codex", "opencode"];

// ---------- Task 15 (accounts one-record, Part of #2486): the module and learn-hub beacon, POST /api/e ----------
//   {e: view|copy|click, s, module, block, path, sid, h}. `s` is `<person id>.<16 hex>` = the id plus HMAC-SHA256(BEACON_HMAC_KEY, id)[0..16]
//   (Infisical utopia/BEACON_HMAC_KEY). A signature that does not verify is a 403; a raw id (the hub's old links) is stored meta.unsigned=true.
//   Nothing is stored for a bot / link-preview user agent or for `X-Fleet-Test: 1` (the fleet's own readbacks). A view is only ever written by
//   this POST, which the beacon script makes after it has run in a browser and made its own session id: a page fetch writes nothing.
const BOT_UA = /headlesschrome|bot\b|crawl|spider|slurp|preview|facebookexternalhit|embedly|whatsapp|telegram|discord|skype|pinterest|vkshare|quora|lighthouse|pagespeed|uptime|monitor|curl\/|wget\/|python-requests|python-urllib|go-http-client|node-fetch|axios\/|okhttp|libwww|java\/|^$|slack-imgproxy|google-?(other|inspectiontool|read)|iframely|developers\.google\.com\/\+\/web\/snippet/i;
/** 200 rows per person per hour: a real reader makes a view plus a handful of copies per module (a hundred or so an hour at the very most). */
export const BEACON_CAP_PER_HOUR = 200;
const HUB_HOST = "learn.utopiamodels.ai";
let keyMemo: Promise<string | null> | null = null;
function infisicalKey(): Promise<string | null> {
  const script = homedir() + "/.claude/scripts/infisical-get.sh";
  return new Promise(res => execFile("bash", [script, "utopia", "BEACON_HMAC_KEY"], { timeout: 60_000 }, (err, out) => res(err ? null : String(out).trim() || null)));
}
/** The HMAC key, read at call time: BEACON_HMAC_KEY (env) or Infisical utopia/BEACON_HMAC_KEY (memoised once found). Never printed. */
export function beaconKey(): Promise<string | null> {
  if (process.env.BEACON_HMAC_KEY) return Promise.resolve(process.env.BEACON_HMAC_KEY);
  if (process.env.BEACON_INFISICAL === "0") return Promise.resolve(null);
  return (keyMemo ??= infisicalKey().then(k => { if (!k) keyMemo = null; return k; }));
}
export const beaconSig = (id: string, key: string) => createHmac("sha256", key).update(id).digest("hex").slice(0, 16);

/** `<id>.<sig>` -> {id, signed: true} when the signature verifies; a bare id -> {id, signed: false}; anything else throws 400 / 403. */
export function parseToken(raw: unknown, key: string | null): { id: string; signed: boolean } {
  const s = String(raw ?? "").trim().toLowerCase();
  const [id, sig, ...rest] = s.split(".");
  if (!UUID.test(id ?? "") || rest.length) throw new HttpError(400, "s must be a person id or a signed token");
  if (sig === undefined) return { id, signed: false };
  if (!key || !/^[0-9a-f]{16}$/.test(sig)) throw new HttpError(403, "bad token");
  const want = Buffer.from(beaconSig(id, key)), got = Buffer.from(sig);
  if (want.length !== got.length || !timingSafeEqual(want, got)) throw new HttpError(403, "bad token");
  return { id, signed: true };
}

export type BeaconEvent = { e: "view" | "copy" | "click"; s: string; signed: boolean; module: string; block: string; path: string | null; sid: string; kind: string; agent: string | null };
const KIND: Record<string, [string, string]> = { view: ["module_view", "hub_view"], copy: ["module_copy", "hub_copy"], click: ["module_click", "hub_click"] };

/** The beacon body as an event (pure): a 400 names what is wrong, a 403 is a token that does not verify. */
export function parseBeacon(b: any, key: string | null): BeaconEvent {
  if (!b || typeof b !== "object") throw new HttpError(400, "body is a JSON object");
  if (!["view", "copy", "click"].includes(b.e)) throw new HttpError(400, "e must be view, copy or click");
  const t = parseToken(b.s, key);
  const module = String(b.module ?? "");
  if (!SLUG.test(module)) throw new HttpError(400, "module must be a module slug");
  const block = String(b.block ?? (b.e === "view" ? "page" : ""));
  if (!BLOCK.test(block)) throw new HttpError(400, "block must be a step number, lesson id or page");
  const sid = String(b.sid ?? "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 40);
  if (sid.length < 8) throw new HttpError(400, "sid is the id the beacon script makes in the browser");
  const path = typeof b.path === "string" && /^\/[A-Za-z0-9/_.-]{0,120}$/.test(b.path) ? b.path : null;
  const hub = String(b.h ?? "").toLowerCase() === HUB_HOST;
  const agent = HUB_AGENTS.includes(String(b.agent)) ? String(b.agent) : null;
  return { e: b.e, s: t.id, signed: t.signed, module, block, path, sid, kind: KIND[b.e][hub ? 1 : 0], agent };
}

export async function recordBeacon(body: unknown, headers: { get(k: string): string | null | undefined }, opts: { key?: string | null; profiles?: () => Map<string, unknown> } = {}) {
  if (headers.get("x-fleet-test")) return { recorded: false, reason: "test" };
  if (BOT_UA.test((headers.get("user-agent") || "").trim())) return { recorded: false, reason: "bot" };   // an empty UA is a bot too (a real browser always sends one)
  const ev = parseBeacon(body, opts.key === undefined ? await beaconKey() : opts.key);
  let ws: string;
  if (ev.signed) {   // the signature is the proof the id is one we issued: no Eagle Eye account row is needed (a module person lives in Twenty)
    const w = await asOwner(async tx => (await tx.query("select id from workspaces where slug = $1", [OWNER])).rows[0]?.id as string | undefined);
    if (!w) throw new HttpError(404, "no workspace");
    ws = w;
  } else {
    const acct = await ownerAccount(ev.s, opts.profiles as any);
    if (!acct) throw new HttpError(404, "no such account");
    ws = acct.ws;
  }
  return withWorkspace(ws, async tx => {
    // D4 (12-12 review): a leaked or replayed token cannot flood the person's timeline: at most BEACON_CAP_PER_HOUR rows per person per rolling hour
    const used = (await tx.query("select count(*)::int as n from hub_events where account_ref = $1 and at > now() - interval '1 hour'", [ev.s])).rows[0].n;
    if (used >= BEACON_CAP_PER_HOUR) return { recorded: false, reason: "cap" };
    const r = await tx.query(
      `insert into hub_events (workspace_id, account_ref, e, kind, module, block, agent, sid, path, meta) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       on conflict (workspace_id, account_ref, sid, e, module, block) do nothing returning id`,
      [ws, ev.s, ev.e, ev.kind, ev.module, ev.block, ev.agent, ev.sid, ev.path, JSON.stringify(ev.signed ? {} : { unsigned: true })]);
    return r.rowCount ? { recorded: true, id: r.rows[0].id, kind: ev.kind } : { recorded: false, reason: "duplicate" };
  });
}

export type HubEvent = { e: "copy"; s: string; module: string; block: string; agent: string | null; sid: string; path: string | null };

/** The beacon body as a hub event, or a 400 naming what is wrong (pure; the test reads it). */
export function parseHubEvent(b: any): HubEvent {
  if (!b || typeof b !== "object") throw new HttpError(400, "body is a JSON object");
  if (b.e !== "copy") throw new HttpError(400, "e must be copy");
  const s = String(b.s ?? "").trim().toLowerCase();
  if (!UUID.test(s)) throw new HttpError(400, "s must be the student's account id (a Twenty person id)");
  const module = String(b.module ?? "");
  if (!SLUG.test(module)) throw new HttpError(400, "module must be a module slug");
  const block = String(b.block ?? "");
  if (!BLOCK.test(block)) throw new HttpError(400, "block must be a step number or lesson id");
  const agent = HUB_AGENTS.includes(String(b.agent)) ? String(b.agent) : null;
  const sid = String(b.sid ?? "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 40) || "anon";
  const path = typeof b.path === "string" && /^\/[A-Za-z0-9/_.-]{0,120}$/.test(b.path) ? b.path : null;
  return { e: "copy", s, module, block, agent, sid, path };
}

/** The owner workspace and whether `ref` is one of its accounts: an account person in Twenty (lane ACCOUNT) or a person
 *  row with that Twenty id. Students are accounts of the owner's own fleet, as the account system is (accounts.ts buildAccounts). */
const twentyAccountIds = () => twentyRead.accountIds();
async function ownerAccount(ref: string, profiles: () => Map<string, unknown> | Promise<Map<string, unknown>> = twentyAccountIds): Promise<{ ws: string } | null> {
  return asOwner(async tx => {
    const ws = (await tx.query("select id from workspaces where slug = $1", [OWNER])).rows[0]?.id;
    if (!ws) return null;
    if ((await profiles()).has(ref)) return { ws };
    const p = await tx.query("select 1 from people where workspace_id = $1 and twenty_id = $2 and deleted_at is null limit 1", [ws, ref]);
    return p.rowCount ? { ws } : null;
  });
}

export async function recordHubEvent(body: unknown, opts: { profiles?: () => Map<string, unknown> } = {}) {
  const ev = parseHubEvent(body);
  const acct = await ownerAccount(ev.s, opts.profiles as any);
  if (!acct) throw new HttpError(404, "no such account");
  return withWorkspace(acct.ws, async tx => {
    const r = await tx.query(
      `insert into hub_events (workspace_id, account_ref, e, kind, module, block, agent, sid, path, meta) values ($1, $2, $3, 'hub_copy', $4, $5, $6, $7, $8, '{"unsigned": true}')
       on conflict (workspace_id, account_ref, sid, e, module, block) do nothing returning id`,
      [acct.ws, ev.s, ev.e, ev.module, ev.block, ev.agent, ev.sid, ev.path]);
    return r.rowCount ? { recorded: true, id: r.rows[0].id } : { recorded: false, reason: "duplicate" };
  });
}

const iso = (d: Date | string) => new Date(d).toISOString();
/** One hub event as a timeline line (pure). */
export function hubLine(r: { at: Date | string; module: string; block: string; agent: string | null }): AccountEvent {
  return { at: iso(r.at), what: `Copied from the Learning Hub: ${r.module === "course" ? "course lesson" : r.module} ${r.module === "course" ? r.block : "step " + r.block}`, note: r.agent };
}

export async function accountHub(tx: Tx, refs: string[]) {
  const keys = [...new Set(refs.map(r => String(r || "").trim().toLowerCase()).filter(Boolean))];
  if (!keys.length) return { rows: [], summary: { copies: 0, modules: [] as string[], lastCopy: null as string | null } };
  const rows = (await tx.query(`select at, module, block, agent, path from hub_events where account_ref = any($1) and kind = 'hub_copy' order by at desc limit 500`, [keys])).rows;
  return {
    rows: rows.map((r: any) => ({ at: iso(r.at), module: r.module, block: r.block, agent: r.agent, path: r.path })),
    summary: { copies: rows.length, modules: [...new Set(rows.map((r: any) => r.module as string))], lastCopy: rows[0] ? iso(rows[0].at) : null },
  };
}

/** The account's timeline plus its hub events, oldest first, newest `limit` kept (as accountTimeline returns it). */
export function withHub(timeline: AccountEvent[], hub: { rows: { at: string; module: string; block: string; agent: string | null }[] }, limit = 20): AccountEvent[] {
  return [...timeline, ...hub.rows.map(hubLine)].sort((a, b) => Date.parse(a.at) - Date.parse(b.at)).slice(-limit);
}
