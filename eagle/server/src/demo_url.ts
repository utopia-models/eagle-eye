import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

/** Architect 12-05 (retired fleet mail 31275, overnight plan item 2): the owner clicks a hunt's demo page from its Eagle Eye row.
 *  The one-shot builder writes `demo_url` (example.com/for/<tag>/) into the job's state file, named by the job's own slug; only https demo hosts pass. */
const JOBS = process.env.EAGLE_JOBS_DIR || "/var/lib/eagle-eye/state/jobs";
const HTTPS = /^https:\/\/[a-z0-9.-]+\.[a-z]{2,}\//i;
const OLD_HOST = /^https:\/\/demos\.example\.com\/([0-9][0-9a-z-]{0,40})\/?/i;
const PROOF = /^https:\/\/example\.com\/p\/[A-Za-z0-9_-]{8,}\/?$/;
// the demo origin's root (oneshot/upwork/build/publish.py OWNER_ROOT): example.com/for/<tag>/ answers 200 only when <tag>/index.html is there; a pruned
// or never-built demo answers 503 "Demo is being refreshed", so the row shows no link instead (12-13: 154 of 553 row links were such tags)
const DEMO_ROOT = process.env.EAGLE_DEMO_ROOT || "/var/lib/eagle-eye/media/send/demos/example";
const TAG_PAGE = /^https:\/\/example\.com\/for\/([0-9][0-9a-z-]{0,40})\/?$/;
const built = (u: string | null, root: string): string | null => { const t = u ? TAG_PAGE.exec(u) : null; return !t || existsSync(join(root, t[1], "index.html")) ? u : null; };
const FOR_PAGE = /^https:\/\/example\.com\/for\/[a-z0-9][a-z0-9-]{0,80}\/?$/;

/** One-shot v2 (audit/oneshot-v2/h2-architecture.md): the row's link is the lead's public page, never demos.example.com (that host answers only with
 *  the site key and is being retired, step 5). Order: the Proof page (`proof_url`, example.com/p/<slug>) where one exists; else the lead's
 *  example.com/for/<slug> page (`for_page.url`); else the demo by its tag on the site, example.com/for/<tag>/ (worker/demos.ts in example-site
 *  serves a tag with no page there). Prior art: W3C capability URLs, https://www.w3.org/2001/tag/doc/capability-urls */
export function publicDemoUrl(job: any, demoRoot = DEMO_ROOT): string | null {
  return built(pick(job), demoRoot);
}
function pick(job: any): string | null {
  if (!job || typeof job !== "object") return null;
  if (typeof job.proof_url === "string" && PROOF.test(job.proof_url)) return job.proof_url;
  const u = job.demo_url;
  if (typeof u !== "string" || !HTTPS.test(u)) return null;
  if (!/^https:\/\/demos\.example\.com(\/|$)/i.test(u)) return u;
  const page = job.for_page?.url;
  if (typeof page === "string" && FOR_PAGE.test(page)) return page;
  const old = OLD_HOST.exec(u);
  return old ? `https://example.com/for/${old[1].toLowerCase()}/` : null;
}

/** UTO-17852 (the owner 12-13: "Demos are still using demos.example.com"): any demo link a row shows, whatever table it came from, never names the retired demos host. */
export function rewriteDemoHost(u: string | null | undefined): string | null {
  if (typeof u !== "string" || !u) return null;
  const m = OLD_HOST.exec(u);
  return m ? `https://example.com/for/${m[1].toLowerCase()}/` : /^https:\/\/demos\.example\.com(\/|$)/i.test(u) ? null : u;
}

export function demoUrlFor(slug: string | null | undefined, root = JOBS, demoRoot = DEMO_ROOT): string | null {
  if (typeof slug !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,120}$/.test(slug)) return null;
  try { return publicDemoUrl(JSON.parse(readFileSync(join(root, slug + ".json"), "utf8")), demoRoot); } catch { return null; }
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
