import { readFileSync } from "node:fs";
import { join } from "node:path";

/** Architect 12-05 (fleetmail 31275, overnight plan item 2): the owner clicks a hunt's demo page from its Eagle Eye row.
 *  The one-shot builder writes `demo_url` (demos.tyleryouk.com/<tag>/) into the job's state file, named by the job's own slug; only https demo hosts pass. */
const JOBS = process.env.EAGLE_JOBS_DIR || "/var/lib/fleet-oneshot/state/jobs";
export function demoUrlFor(slug: string | null | undefined, root = JOBS): string | null {
  if (typeof slug !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,120}$/.test(slug)) return null;
  try {
    const u = JSON.parse(readFileSync(join(root, slug + ".json"), "utf8"))?.demo_url;
    return typeof u === "string" && /^https:\/\/[a-z0-9.-]+\.[a-z]{2,}\//i.test(u) ? u : null;
  } catch { return null; }
}

/** UTO-8118: "viewed demo" as a warm-lead signal. demo_views.py (oneshot/upwork) writes `demo_views` {first_at, last_at, count} on the job record each time the
 *  demo page is opened (demo_server.py logs the views); the row shows it next to the demo link. */
export type DemoViews = { first_at: string; last_at: string; count: number };
export function demoViewsFor(slug: string | null | undefined, root = JOBS): DemoViews | null {
  if (typeof slug !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,120}$/.test(slug)) return null;
  try {
    const v = JSON.parse(readFileSync(join(root, slug + ".json"), "utf8"))?.demo_views;
    return v && typeof v.first_at === "string" && typeof v.last_at === "string" && Number.isFinite(v.count) ? { first_at: v.first_at, last_at: v.last_at, count: v.count } : null;
  } catch { return null; }
}
