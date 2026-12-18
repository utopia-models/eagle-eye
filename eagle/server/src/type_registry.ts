// docs/features/hunt-types.md section 4.2: the version registry. One live version per (type, kind); a hunt is stamped with the version that is live when its
// build is made or its video is rendered, and with 0 (legacy) when none is live yet. Reading it never changes a status: a version is a label, not a gate.
import type { Tx } from "./db.ts";
import type { LeadSourceKey } from "./lead_sources.ts";

export type VersionKind = "build" | "video";

/** The version a thing made now gets: the live one, else 0 (legacy). null when the type has no such kind (no video for investor). */
export async function stampVersion(tx: Tx, type: string, kind: VersionKind): Promise<number | null> {
  if (kind === "video") {
    const has = (await tx.query("select 1 from type_versions where lead_source = $1 and kind = 'video' limit 1", [type])).rows.length;   // the registry says which types own a video
    if (!has) return null;
  }
  const r = (await tx.query("select version from type_versions where lead_source = $1 and kind = $2::version_kind and status = 'live'", [type, kind])).rows[0];
  return r ? r.version : 0;
}

export type TypeVersion = { lead_source: LeadSourceKey; kind: VersionKind; version: number; status: string; spec_path: string; changelog: string; created_at: string; live_at: string | null; retired_at: string | null };
export async function listVersions(tx: Tx): Promise<TypeVersion[]> {
  return (await tx.query(`select lead_source, kind::text as kind, version, status, spec_path, changelog, created_at, live_at, retired_at from type_versions
    order by lead_source, kind, version desc`)).rows;
}
