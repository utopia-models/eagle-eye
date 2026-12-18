// ACCOUNT VIDEO LOG (UTO-13607, the owner 12-11 13:57 Cairo: "Every video sent to an account is logged with channel + sent time and has
// view tracking (plays, watch %, last viewed), shown on the account page. I open Resul's account as account manager and see each
// video, how it went, and whether he watched it."). Copied from Loom / Vidyard per-viewer analytics
// (https://support.loom.com/hc/en-us/articles/360002208317): per video the views, plays, the furthest point watched and the last
// time it was viewed, and per viewer the same; a view is a notification.
//   * video_sends (migration 0066): one row per send. POST /rest/videoSends writes it (senders and the backfill), GET
//     /api/v2/accounts/:id/videos reads an account's log with stats.
//   * video_views: every watch beacon of a public viewer page, per session (viewer.ts recordWatch writes it). Stats are DERIVED
//     from these rows at read time (never a stored counter).
//   * tiers (the session-state system, UTO-13598): the first view of a sent video emits `video.viewed` tier LOW; a second viewer
//     (another session) or a full watch (100%) emits tier HIGH. One event per (slug, session, reason).
import { z } from "zod";
import { HttpError, type Tx } from "./db.ts";
import { emit } from "./rest.ts";
import type { Actor } from "./keys.ts";

const iso = (d: Date | string | null | undefined) => d ? new Date(d).toISOString().replace(/\.\d{3}Z$/, "Z") : null;
export const SEND_CHANNELS = ["email", "sms", "upwork", "linkedin", "x", "whatsapp", "call", "other"] as const;
const SLUG_RX = /^[a-z0-9][a-z0-9-]{3,80}$/;
const LINK_RX = /\/v\/([a-z0-9][a-z0-9-]{3,80})(?=[/?#]|$)/i;

/** The public viewer slug of a link (https://utopiamodels.ai/v/<slug>/, /v/<slug>), else null (an untracked link). */
export function slugOfUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  const m = String(url).trim().match(LINK_RX);
  return m && SLUG_RX.test(m[1].toLowerCase()) ? m[1].toLowerCase() : null;
}

export const VideoSendIn = z.object({
  accountRef: z.string().min(1).max(120), accountName: z.string().max(200).nullable().optional(),
  videoKey: z.string().max(300).nullable().optional(), title: z.string().min(1).max(300),
  url: z.string().max(2000).nullable().optional(), slug: z.string().regex(SLUG_RX).nullable().optional(),
  channel: z.enum(SEND_CHANNELS), sentAt: z.string().refine(s => !Number.isNaN(Date.parse(s)), "sentAt is an ISO time"),
  source: z.string().min(1).max(120), sourceRef: z.string().max(500).nullable().optional(), note: z.string().max(2000).nullable().optional(),
});

export type ViewRow = { sid: string; e: string; pct: number | null; watched_s: number | string | null; channel?: string | null; at: Date | string };
export type ViewerStat = { sid: string; firstAt: string | null; lastAt: string | null; played: boolean; watchPct: number | null; watchedS: number | null; channel: string | null };
export type VideoStats = { views: number; plays: number; watchPct: number | null; watchedS: number | null; firstViewed: string | null; lastViewed: string | null; watched: boolean; viewers: ViewerStat[] };

/** Loom's per-video numbers from the raw beacons: views = viewer sessions, plays = sessions that pressed play, watch % = the furthest
 *  milestone any viewer reached, last viewed = the newest beacon. Per viewer the same, newest viewer first. */
export function statsOf(rows: ViewRow[]): VideoStats {
  const by = new Map<string, ViewRow[]>();
  for (const r of rows) { const l = by.get(r.sid) ?? []; l.push(r); by.set(r.sid, l); }
  const viewers: ViewerStat[] = [...by.entries()].map(([sid, rs]) => {
    const ts = rs.map(r => new Date(r.at).getTime()).filter(Number.isFinite);
    const pcts = rs.map(r => r.pct).filter((p): p is number => p !== null && p !== undefined);
    const secs = rs.map(r => Number(r.watched_s)).filter(n => Number.isFinite(n) && n > 0);
    return { sid, firstAt: ts.length ? iso(new Date(Math.min(...ts))) : null, lastAt: ts.length ? iso(new Date(Math.max(...ts))) : null,
      played: rs.some(r => r.e === "play" || r.e === "progress"), watchPct: pcts.length ? Math.max(...pcts) : null,
      watchedS: secs.length ? Math.max(...secs) : null, channel: rs.find(r => r.channel)?.channel ?? null };
  }).sort((a, b) => String(b.lastAt).localeCompare(String(a.lastAt)));
  const pcts = viewers.map(v => v.watchPct).filter((p): p is number => p !== null);
  const secs = viewers.map(v => v.watchedS).filter((p): p is number => p !== null);
  const firsts = viewers.map(v => v.firstAt).filter(Boolean).sort() as string[];
  const lasts = viewers.map(v => v.lastAt).filter(Boolean).sort() as string[];
  return { views: viewers.length, plays: viewers.filter(v => v.played).length, watchPct: pcts.length ? Math.max(...pcts) : null,
    watchedS: secs.length ? Math.max(...secs) : null, firstViewed: firsts[0] ?? null, lastViewed: lasts.at(-1) ?? null,
    watched: viewers.some(v => v.played), viewers };
}

/** The notification tier of one new beacon, given the slug's beacons before it (UTO-13598): the first viewer's arrival is LOW,
 *  a second viewer (another session) or the first full watch (100%) of a session is HIGH; anything else is no event. */
export function viewTier(before: Pick<ViewRow, "sid" | "pct">[], b: { sid: string; pct: number | null }): { tier: "LOW" | "HIGH"; reason: "first view" | "second view" | "full watch" } | null {
  const mine = before.filter(r => r.sid === b.sid);
  if (!mine.length) return before.length ? { tier: "HIGH", reason: "second view" } : { tier: "LOW", reason: "first view" };
  if (b.pct === 100 && !mine.some(r => r.pct === 100)) return { tier: "HIGH", reason: "full watch" };
  return null;
}

const sendJson = (r: any, stats: VideoStats | null) => ({ id: r.id, accountRef: r.account_ref, accountName: r.account_name, videoKey: r.video_key, title: r.title,
  slug: r.slug, url: r.url, channel: r.channel, sentAt: iso(r.sent_at), source: r.source, sourceRef: r.source_ref, note: r.note,
  tracked: !!r.slug, stats });

/** Upsert one send by (workspace, account, link, channel, sent time): fields not sent keep their value. */
export async function writeVideoSend(tx: Tx, ws: string, actor: Actor, raw: unknown) {
  const p = VideoSendIn.safeParse(raw);
  if (!p.success) throw new HttpError(422, p.error.issues.map(i => `${i.path.join(".")}: ${i.message}`).join("; "));
  const b = p.data;
  const slug = b.slug ?? slugOfUrl(b.url);
  const row = (await tx.query(
    `insert into video_sends (workspace_id, account_ref, account_name, video_key, title, slug, url, channel, sent_at, source, source_ref, note)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
     on conflict (workspace_id, account_ref, (coalesce(url, title)), channel, sent_at) do update set
       account_name = coalesce(excluded.account_name, video_sends.account_name), video_key = coalesce(excluded.video_key, video_sends.video_key),
       title = excluded.title, slug = coalesce(excluded.slug, video_sends.slug), source = excluded.source,
       source_ref = coalesce(excluded.source_ref, video_sends.source_ref), note = coalesce(excluded.note, video_sends.note)
     returning *, (xmax = 0) as created`,
    [ws, b.accountRef, b.accountName ?? null, b.videoKey ?? null, b.title, slug, b.url ?? null, b.channel, new Date(b.sentAt), b.source, b.sourceRef ?? null, b.note ?? null])).rows[0];
  if (row.created) await emit(tx, { workspaceId: ws, actor, type: "video.sent", data: { id: row.id, account: row.account_ref, slug: row.slug, channel: row.channel, sentAt: iso(row.sent_at), title: row.title } });
  return sendJson(row, null);
}

/** Every video sent to any of the account's refs (Twenty id, accounts row id, name), newest send first, each with its view stats.
 *  A page sent twice (email and SMS) shares its beacons: each send's stats count the sessions whose link carried its channel, plus
 *  the sessions with no channel when it is the page's only send. */
export async function accountVideoLog(tx: Tx, refs: string[]) {
  const keys = [...new Set(refs.map(r => String(r || "").trim()).filter(Boolean))];
  if (!keys.length) return { rows: [], summary: { sent: 0, tracked: 0, watched: 0, lastViewed: null as string | null } };
  const sends = (await tx.query(`select * from video_sends where account_ref = any($1) or lower(account_name) = any($2) order by sent_at desc, id desc limit 500`,
    [keys, keys.map(k => k.toLowerCase())])).rows;
  const slugs = [...new Set(sends.map(s => s.slug).filter(Boolean))];
  const views = slugs.length ? (await tx.query(`select slug, sid, e, pct, watched_s, channel, at from video_views where slug = any($1) order by at`, [slugs])).rows : [];
  const sendsPerSlug = new Map<string, number>();
  for (const s of sends) if (s.slug) sendsPerSlug.set(s.slug, (sendsPerSlug.get(s.slug) ?? 0) + 1);
  const rows = sends.map(s => {
    if (!s.slug) return sendJson(s, null);
    const mine = views.filter(v => v.slug === s.slug && (sendsPerSlug.get(s.slug) === 1 || !v.channel || v.channel === s.channel));
    return sendJson(s, statsOf(mine));
  });
  const lasts = rows.map(r => r.stats?.lastViewed).filter(Boolean).sort() as string[];
  return { rows, summary: { sent: rows.length, tracked: rows.filter(r => r.tracked).length, watched: rows.filter(r => r.stats?.watched).length, lastViewed: lasts.at(-1) ?? null } };
}

/** The workspace and logged send of a slug with no viewers row (a client page such as resul-progress-7k3q). */
export async function sendOfSlug(tx: Tx, slug: string) {
  return (await tx.query(`select workspace_id, account_ref, account_name, title from video_sends where slug = $1 order by sent_at limit 1`, [slug])).rows[0] ?? null;
}

/** Store one beacon (once per slug, session, event, milestone) and emit its tier event. Returns null when it was already stored. */
export async function recordView(tx: Tx, ws: string, actor: Actor, slug: string, b: { sid: string; e: string; pct: number | null; watchedS: number | null; channel: string | null },
  ctx: { itemId?: string | null; account?: { account_ref: string; account_name: string | null; title: string } | null }) {
  const before = (await tx.query(`select sid, pct from video_views where slug = $1`, [slug])).rows;
  const ins = await tx.query(
    `insert into video_views (workspace_id, slug, sid, e, pct, watched_s, channel) values ($1, $2, $3, $4, $5, $6, $7)
     on conflict (slug, sid, e, (coalesce(pct, -1))) do nothing returning id`, [ws, slug, b.sid, b.e, b.pct, b.watchedS, b.channel]);
  if (!ins.rowCount) return null;
  const t = viewTier(before, { sid: b.sid, pct: b.pct });
  if (t) {
    const acct = ctx.account ?? (await tx.query(`select account_ref, account_name, title from video_sends where slug = $1 order by sent_at limit 1`, [slug])).rows[0] ?? null;
    await emit(tx, { workspaceId: ws, actor, itemId: ctx.itemId ?? null, type: "video.viewed",
      data: { tier: t.tier, reason: t.reason, slug, sid: b.sid, pct: b.pct, channel: b.channel, account: acct?.account_ref ?? null, accountName: acct?.account_name ?? null, title: acct?.title ?? null } });
  }
  return t ?? { tier: null };
}
