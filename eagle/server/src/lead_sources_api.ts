// docs/features/hunt-types.md section 7: the type, the two versions and the results, for /api/v2/leads, /api/lead-sources and /api/changelog.
import { withWorkspace } from "./db.ts";
import { TYPE_KEYS, VIDEO_KINDS, DEFAULT_TYPE, PARKED_TYPES } from "./lead_sources.ts";
import { typeLabel } from "./lead_label.ts";

export const TYPE_LABELS: Record<string, string> = { upwork: "Upwork", founder: "Job boards", cold_apps: "Job boards", investor: "Investor", gov_contract: "Contracts" };
/** The comparison floor of the changelog ("too few to compare"): a measured number to set once v1 data exists (design open question 5); until then every version shows its n and none is labelled. */
export const TOO_FEW_BELOW: number | null = null;

/** Each v2 row gets its type and its two versions: `type` (one of the keys), `build_v` and `video_v` (null = not built / no video). Never read by a status. */
export async function withTypes(ws: string, rows: any[]): Promise<void> {
  if (!rows.length) return;
  let by = new Map<string, any>();
  try {
    const r = await withWorkspace(ws, async tx => (await tx.query("select id, lead_source, build_version, video_version from leads where id = any($1::uuid[])", [rows.map(x => x.id)])).rows);
    by = new Map(r.map((x: any) => [x.id, x]));
  } catch { /* a row without its type keeps the legacy fields */ }
  for (const r of rows) {
    const d = by.get(r.id);
    r.type = d?.lead_source ?? null; r.type_label = d ? typeLabel(d.lead_source) : null;
    r.build_v = d?.build_version ?? null; r.video_v = d?.video_version ?? null;
  }
}

export type Results = { sends: number; replies: number; interviews: number; calls: number; hires: number; n: number; too_few: boolean | null };
const zero = (): Results => ({ sends: 0, replies: 0, interviews: 0, calls: 0, hires: 0, n: 0, too_few: null });
/** version_results rows summed per (type, kind, version). n = sends. */
async function resultsBy(tx: any): Promise<Map<string, Results>> {
  const out = new Map<string, Results>();
  const add = (k: string, r: any) => { const a = out.get(k) ?? zero(); a.sends += +r.sends; a.replies += +r.replies; a.interviews += +r.interviews; a.calls += +r.calls; a.hires += +r.hires; a.n = a.sends; out.set(k, a); };
  for (const r of (await tx.query("select lead_source, build_version, video_version, sends, replies, interviews, calls, hires from version_results")).rows) {
    if (r.build_version == null && r.video_version == null) add(`${r.lead_source}/none`, r);   // sends with no build behind them (a letter sent before its build record): no version, but they are sends
    if (r.build_version != null) add(`${r.lead_source}/build/${r.build_version}`, r);
    if (r.video_version != null) add(`${r.lead_source}/video/${r.video_version}`, r);
  }
  for (const a of out.values()) a.too_few = TOO_FEW_BELOW == null ? null : a.n < TOO_FEW_BELOW;
  return out;
}

/** GET /api/lead-sources: per type its labels, ladder, live build and video version, the count of hunts and the results of each version (`unversioned`: sends with no build or video stamped, so the versions plus this add up to every send). */
export async function leadSources(ws: string) {
  return withWorkspace(ws, async tx => {
    const res = await resultsBy(tx);
    const vers = (await tx.query("select lead_source, kind::text as kind, version, status, changelog, spec_path from type_versions order by lead_source, kind, version desc")).rows;
    const hunts = new Map<string, number>((await tx.query("select lead_source, count(*)::int n from leads where deleted_at is null group by 1")).rows.map((r: any) => [r.lead_source, r.n]));
    const ladders = new Map<string, string[]>((await tx.query("select distinct on (key) key, ladder from lead_sources where deleted_at is null and key = any($1::text[]) order by key, created_at", [TYPE_KEYS as unknown as string[]])).rows.map((r: any) => [r.key, r.ladder]));
    return { types: TYPE_KEYS.map(k => {
      const mine = vers.filter((v: any) => v.lead_source === k);
      const live = (kind: string) => mine.find((v: any) => v.kind === kind && v.status === "live") ?? null;
      const cur = (kind: string) => { const l = live(kind); return l ? l.version : mine.some((v: any) => v.kind === kind) ? 0 : null; };   // no live version yet: the legacy 0 is what new work gets
      return { key: k, label: TYPE_LABELS[k], video_kind: VIDEO_KINDS[k], ladder: ladders.get(k) ?? [], hunts: hunts.get(k) ?? 0, default: k === DEFAULT_TYPE, parked: (PARKED_TYPES as readonly string[]).includes(k), unversioned: res.get(`${k}/none`) ?? zero(),
        build: { current: cur("build"), live: live("build")?.version ?? null }, video: { current: cur("video"), live: live("video")?.version ?? null },
        versions: mine.map((v: any) => ({ kind: v.kind, version: v.version, status: v.status, changelog: v.changelog, results: res.get(`${k}/${v.kind}/${v.version}`) ?? zero() })) };
    }) };
  });
}

/** GET /api/changelog: every version, newest first, with its results; the live one first within its type. */
export async function changelog(ws: string) {
  return withWorkspace(ws, async tx => {
    const res = await resultsBy(tx);
    const rows = (await tx.query(`select lead_source, kind::text as kind, version, status, spec_path, changelog, created_at, live_at, retired_at, created_by from type_versions
      order by lead_source, kind, (status = 'live') desc, version desc`)).rows;
    const types = TYPE_KEYS.map(k => ({ key: k, label: TYPE_LABELS[k], versions: rows.filter((v: any) => v.lead_source === k).map((v: any) => ({
      kind: v.kind, version: v.version, status: v.status, spec_path: v.spec_path, changelog: v.changelog, created_at: v.created_at, live_at: v.live_at, retired_at: v.retired_at, created_by: v.created_by,
      results: res.get(`${k}/${v.kind}/${v.version}`) ?? zero() })) }));
    return { types, too_few_below: TOO_FEW_BELOW };
  });
}
