// VIDEOS (fleet#6125): the Videos tab. One row per video: title, family (VSL role family / weekly short / reel), status, script and Drive links,
// where it is used (applications and outreach that link it) and views. Generic and tenant-keyed; the tenant's video agent writes through
// POST /rest/videos (eagle/server/PERSON-API.md), the UI reads GET /api/videos. Real rows only: nothing is seeded.
import { z } from "zod";
import { HttpError, type Tx } from "./db.ts";
import { emit } from "./rest.ts";
import type { Actor } from "./keys.ts";

const iso = (d: Date | string | null | undefined) => d ? new Date(d).toISOString().replace(/\.\d{3}Z$/, "Z") : null;
export const FAMILIES = ["vsl", "weekly_short", "reel"] as const;
export const VIDEO_STATUS = ["script_ready", "recorded", "edited", "published"] as const;
const url = z.string().max(2000).nullable().optional();

export const VideoIn = z.object({
  key: z.string().min(1).max(300), title: z.string().min(1).max(300),
  family: z.enum(FAMILIES), roleFamily: z.string().max(120).nullable().optional(),
  status: z.enum(VIDEO_STATUS).optional(),
  scriptUrl: url, driveUrl: url, publishedUrl: url,
  usedIn: z.array(z.object({ kind: z.enum(["application", "outreach", "other"]), jobId: z.string().max(100).optional(), accountId: z.string().uuid().optional(), label: z.string().max(300).optional(), url: url })).max(500).optional(),
  views: z.number().int().min(0).optional(),
});

const rowJson = (r: any) => ({ id: r.id, key: r.key, title: r.title, family: r.family, roleFamily: r.role_family, status: r.status,
  scriptUrl: r.script_url, driveUrl: r.drive_url, publishedUrl: r.published_url, usedIn: r.used_in ?? [], views: r.views, createdAt: iso(r.created_at), updatedAt: iso(r.updated_at) });

export async function listVideos(tx: Tx) {
  const rows = (await tx.query(`select * from videos order by updated_at desc, id desc limit 1000`)).rows;
  return { rows: rows.map(rowJson), built: iso(new Date()) };
}

/** Upsert by (workspace, key): fields not sent keep their value. */
export async function writeVideo(tx: Tx, ws: string, actor: Actor, raw: unknown) {
  const p = VideoIn.safeParse(raw);
  if (!p.success) throw new HttpError(422, p.error.issues.map(i => `${i.path.join(".")}: ${i.message}`).join("; "));
  const b = p.data;
  const cols: [string, unknown][] = [["title", b.title], ["family", b.family], ["role_family", b.roleFamily], ["status", b.status], ["script_url", b.scriptUrl], ["drive_url", b.driveUrl],
    ["published_url", b.publishedUrl], ["used_in", b.usedIn === undefined ? undefined : JSON.stringify(b.usedIn)], ["views", b.views]];
  const set = cols.filter(([, v]) => v !== undefined);
  const names = ["workspace_id", "key", ...set.map(([k]) => k)];
  const vals = [ws, b.key, ...set.map(([, v]) => v)];
  const row = (await tx.query(
    `insert into videos (${names.join(", ")}) values (${vals.map((_, i) => "$" + (i + 1)).join(", ")})
     on conflict (workspace_id, key) do update set ${set.map(([k]) => `${k} = excluded.${k}`).join(", ")} returning *, (xmax = 0) as created`, vals)).rows[0];
  await emit(tx, { workspaceId: ws, actor, type: row.created ? "video.created" : "video.updated", data: { id: row.id, key: row.key } });
  return rowJson(row);
}
