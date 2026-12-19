// The shared public feed (fleet#8893 step 3): ONE poller per lead type, every workspace is a filter over it. Sources are public, no login, no scraping of a
// platform that forbids it: Remotive API, We Work Remotely RSS, Himalayas API (jobs); HN "Who is hiring" and the public Greenhouse / Lever / Ashby posting APIs
// of the company boards in oneshot/founder/ats_boards.tsv (startups hiring). Never LinkedIn, Upwork or YC (axis-06, axis-11).
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { asOwner, withWorkspace } from "./db.ts";
import { scoreFit, type Profile } from "./profile.ts";
import { entitlements } from "./entitlements.ts";
import { pausedTypes } from "./sources.ts";

type P = { source: string; externalId: string; kind: "job" | "startup"; company: string; title: string; url: string; location?: string | null; remote?: boolean | null; salary?: string | null; description?: string | null; tags?: string[]; postedAt: Date };
const UA = "EagleEye/1.0 (+https://eagleeye.sh; public job feeds)";
const get = async (url: string, as: "json" | "text" = "json", ms = 15000): Promise<any> => {
  const r = await fetch(url, { headers: { "user-agent": UA, accept: as === "json" ? "application/json" : "*/*" }, signal: AbortSignal.timeout(ms) });
  if (!r.ok) throw new Error(`${url.slice(0, 60)} -> ${r.status}`);
  return as === "json" ? r.json() : r.text();
};
const strip = (h: string) => h.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&#x2F;/g, "/").replace(/\s+/g, " ").trim();
const asDate = (v: unknown, fallback = new Date()) => { const d = new Date(v as any); return Number.isNaN(+d) ? fallback : d; };

async function remotive(): Promise<P[]> {
  const d = await get("https://remotive.com/api/remote-jobs?limit=200");
  return (d.jobs ?? []).map((j: any): P => ({ source: "remotive", externalId: String(j.id), kind: "job", company: j.company_name, title: j.title, url: j.url, location: j.candidate_required_location, remote: true,
    salary: j.salary || null, description: strip(j.description ?? "").slice(0, 3000), tags: j.tags ?? [], postedAt: asDate(j.publication_date) }));
}
async function himalayas(): Promise<P[]> {
  const out: P[] = []; let cursor = "";
  for (let i = 0; i < 3; i++) {
    const d = await get("https://himalayas.app/jobs/api?limit=100" + (cursor ? "&cursor=" + encodeURIComponent(cursor) : ""));
    for (const j of d.jobs ?? []) out.push({ source: "himalayas", externalId: String(j.guid || j.applicationLink || j.title + j.companyName), kind: "job", company: j.companyName, title: j.title,
      url: j.applicationLink || j.guid, location: (j.locationRestrictions ?? []).join(", ") || "Worldwide", remote: true,
      salary: j.minSalary ? `${j.minSalary}-${j.maxSalary} ${j.currency ?? ""}`.trim() : null, description: strip(j.description ?? j.excerpt ?? "").slice(0, 3000),
      tags: [...(j.categories ?? []), ...(j.seniority ?? [])], postedAt: asDate(typeof j.pubDate === "number" ? j.pubDate * 1000 : j.pubDate) });
    cursor = d.nextCursor || ""; if (!cursor) break;
  }
  return out;
}
async function remoteok(): Promise<P[]> {
  const d = await get("https://remoteok.com/api");
  return (Array.isArray(d) ? d : []).filter((j: any) => j.id && j.position).map((j: any): P => ({ source: "remoteok", externalId: String(j.id), kind: "job", company: j.company, title: j.position, url: j.url || j.apply_url,
    location: j.location || "Remote", remote: true, salary: j.salary_min ? `${j.salary_min}-${j.salary_max} USD` : null, description: strip(j.description ?? "").slice(0, 3000), tags: j.tags ?? [], postedAt: asDate(j.date) }));
}
async function arbeitnow(): Promise<P[]> {
  const d = await get("https://www.arbeitnow.com/api/job-board-api");
  return (d.data ?? []).map((j: any): P => ({ source: "arbeitnow", externalId: String(j.slug), kind: "job", company: j.company_name, title: j.title, url: j.url, location: j.location, remote: !!j.remote,
    description: strip(j.description ?? "").slice(0, 3000), tags: j.tags ?? [], postedAt: asDate(typeof j.created_at === "number" ? j.created_at * 1000 : j.created_at) }));
}
async function jobicy(): Promise<P[]> {
  const d = await get("https://jobicy.com/api/v2/remote-jobs?count=100");
  return (d.jobs ?? []).map((j: any): P => ({ source: "jobicy", externalId: String(j.id), kind: "job", company: j.companyName, title: j.jobTitle, url: j.url, location: Array.isArray(j.jobGeo) ? j.jobGeo.join(", ") : j.jobGeo, remote: true,
    description: strip(j.jobDescription ?? j.jobExcerpt ?? "").slice(0, 3000), tags: [].concat(j.jobIndustry ?? [], j.jobLevel ?? []), postedAt: asDate(j.pubDate) }));
}
const WWR = ["remote-programming-jobs", "remote-back-end-programming-jobs", "remote-full-stack-programming-jobs", "remote-front-end-programming-jobs", "remote-devops-sysadmin-jobs", "remote-product-jobs", "remote-design-jobs", "remote-sales-and-marketing-jobs", "remote-customer-support-jobs", "all-other-remote-jobs"];
async function wwr(): Promise<P[]> {
  const out: P[] = [];
  for (const cat of WWR) {
    const x: string = await get(`https://weworkremotely.com/categories/${cat}.rss`, "text").catch(() => "");
    for (const m of x.matchAll(/<item>([\s\S]*?)<\/item>/g)) {
      const f = (t: string) => (new RegExp(`<${t}>(?:<!\\[CDATA\\[)?([\\s\\S]*?)(?:\\]\\]>)?</${t}>`).exec(m[1])?.[1] ?? "").trim();
      const full = strip(f("title")), i = full.indexOf(":"), link = f("link") || f("guid");
      if (!link) continue;
      out.push({ source: "wwr", externalId: link, kind: "job", company: i > 0 ? full.slice(0, i) : "Unknown", title: i > 0 ? full.slice(i + 1).trim() : full, url: link,
        location: f("region") || "Remote", remote: true, description: strip(f("description")).slice(0, 3000), tags: [cat.replace(/^remote-|-jobs$/g, "")], postedAt: asDate(f("pubDate")) });
    }
  }
  return out;
}
async function hnHiring(): Promise<P[]> {
  const s = await get("https://hn.algolia.com/api/v1/search_by_date?tags=story,author_whoishiring&hitsPerPage=6");
  const story = (s.hits ?? []).find((h: any) => /Who is hiring/i.test(h.title));
  if (!story) return [];
  const out: P[] = [];
  for (let page = 0; page < 3; page++) {
    const d = await get(`https://hn.algolia.com/api/v1/search?tags=comment,story_${story.objectID}&hitsPerPage=200&page=${page}`);
    for (const h of d.hits ?? []) {
      if (h.parent_id !== Number(story.objectID) && String(h.parent_id) !== String(story.objectID)) continue;   // top-level comments are the postings
      const raw: string = h.comment_text ?? "";
      const text = strip(raw);
      const first = strip(raw.split(/<p>/i)[0]); const parts = first.split("|").map((x: string) => x.trim()).filter(Boolean);   // the posting's header line: Company | Role | Location | ...
      if (parts.length < 2 || parts[0].length > 60 || first.length > 400) continue;
      const company = parts[0].slice(0, 80), title = (parts.find((x: string, i: number) => i > 0 && /engineer|developer|designer|manager|scientist|analyst|sre|devops|founding|lead|head/i.test(x)) ?? parts[1]).slice(0, 120);
      const remote = /remote/i.test(first);
      out.push({ source: "hn-whoishiring", externalId: String(h.objectID), kind: "startup", company, title, url: `https://news.ycombinator.com/item?id=${h.objectID}`,
        location: parts.find((x: string) => /remote|onsite|hybrid|, [A-Z]{2}|usa|europe|london|berlin|san francisco|new york/i.test(x)) ?? null, remote, description: text.slice(0, 3000), tags: [], postedAt: asDate(h.created_at) });
    }
    if ((d.hits ?? []).length < 200) break;
  }
  return out;
}

// ATS boards: a rotating slice of the board list each tick (the whole list is 7k boards; one tick reads BOARDS_PER_TICK of them, 5 at a time)
const BOARD_FILE = process.env.EAGLE_ATS_BOARDS || fileURLToPath(new URL("../../../oneshot/founder/ats_boards.tsv", import.meta.url));
let boards: { ats: string; slug: string; company: string }[] | null = null; let cursor = Math.floor(Math.random() * 1000);
const loadBoards = () => boards ??= (() => { try { return readFileSync(BOARD_FILE, "utf8").split("\n").slice(1).map(l => l.split("\t")).filter(a => a.length >= 3 && /^[a-z0-9_-]+$/i.test(a[1])).map(a => ({ ats: a[0], slug: a[1], company: a[2] })); } catch { return []; } })();
async function board(b: { ats: string; slug: string; company: string }): Promise<P[]> {
  if (b.ats === "greenhouse") {
    const d = await get(`https://boards-api.greenhouse.io/v1/boards/${b.slug}/jobs`, "json", 10000);
    return (d.jobs ?? []).map((j: any): P => ({ source: "greenhouse", externalId: `${b.slug}/${j.id}`, kind: "startup", company: b.company, title: j.title, url: j.absolute_url, location: j.location?.name ?? null, postedAt: asDate(j.updated_at ?? j.first_published) }));
  }
  if (b.ats === "lever") {
    const d = await get(`https://api.lever.co/v0/postings/${b.slug}?mode=json`, "json", 10000);
    return (Array.isArray(d) ? d : []).map((j: any): P => ({ source: "lever", externalId: `${b.slug}/${j.id}`, kind: "startup", company: b.company, title: j.text, url: j.hostedUrl, location: j.categories?.location ?? null,
      remote: /remote/i.test(j.workplaceType ?? ""), description: String(j.descriptionPlain ?? "").slice(0, 3000), postedAt: asDate(j.createdAt) }));
  }
  if (b.ats === "ashby") {
    const d = await get(`https://api.ashbyhq.com/posting-api/job-board/${b.slug}`, "json", 10000);
    return (d.jobs ?? []).filter((j: any) => j.isListed !== false).map((j: any): P => ({ source: "ashby", externalId: `${b.slug}/${j.id}`, kind: "startup", company: b.company, title: j.title, url: j.jobUrl, location: j.location ?? null,
      remote: !!j.isRemote, description: String(j.descriptionPlain ?? "").slice(0, 3000), postedAt: asDate(j.publishedAt) }));
  }
  return [];
}
async function atsSlice(n: number): Promise<P[]> {
  const all = loadBoards(); if (!all.length) return [];
  const slice = Array.from({ length: n }, (_, i) => all[(cursor + i) % all.length]); cursor = (cursor + n) % all.length;
  const out: P[] = [];
  for (let i = 0; i < slice.length; i += 6) out.push(...(await Promise.all(slice.slice(i, i + 6).map(b => board(b).catch(() => [])))).flat());
  return out;
}

export async function store(rows: P[]): Promise<number> {
  let n = 0;
  await asOwner(async tx => {
    for (const r of rows) {
      if (!r.company || !r.title || !r.url || !/^https?:\/\//.test(r.url)) continue;
      const res = await tx.query(`insert into public_postings (source, external_id, kind, company, title, url, location, remote, salary, description, tags, posted_at)
        values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) on conflict (source, external_id) do nothing`,
        [r.source, r.externalId.slice(0, 300), r.kind, r.company.slice(0, 200), r.title.slice(0, 300), r.url.slice(0, 1000), r.location?.slice(0, 200) ?? null, r.remote ?? null, r.salary ?? null, r.description ?? null, r.tags ?? [], r.postedAt]);
      n += res.rowCount ?? 0;
    }
  });
  return n;
}
const guard = async (name: string, f: () => Promise<P[]>) => f().catch(e => { console.warn(`feed ${name}: ${String(e.message ?? e).slice(0, 120)}`); return [] as P[]; });
/** One poll of every public source. Returns new postings stored per source. */
export async function pollFeeds(opts: { ats?: number } = {}): Promise<Record<string, number>> {
  const sets: [string, Promise<P[]>][] = [["remotive", guard("remotive", remotive)], ["himalayas", guard("himalayas", himalayas)], ["wwr", guard("wwr", wwr)], ["remoteok", guard("remoteok", remoteok)], ["arbeitnow", guard("arbeitnow", arbeitnow)], ["jobicy", guard("jobicy", jobicy)], ["hn", guard("hn", hnHiring)], ["ats", guard("ats", () => atsSlice(opts.ats ?? 60))]];
  const out: Record<string, number> = {};
  for (const [k, pr] of sets) out[k] = await store(await pr);
  return out;
}

const WANT: Record<string, "job" | "startup"> = { cold_apps: "job", founder: "startup" };
/** Match the shared feed to one workspace's profile and write the fitting postings as that workspace's leads (through withWorkspace: RLS keeps them its own). */
export async function matchWorkspace(wsId: string, opts: { limit?: number; sinceDays?: number } = {}): Promise<{ added: number; skipped: string | null }> {
  const settings = await withWorkspace(wsId, async tx => Object.fromEntries((await tx.query("select key, value from workspace_settings")).rows.map((r: any) => [r.key, r.value])));
  const ent = await entitlements(wsId);
  // fleet#17273: a self-host (and the deployment owner) skips onboarding, so it has no lead_types setting: it gets the job-board types, as /api/app/state shows it
  const profile = settings.profile as Profile | undefined, types: string[] = settings.lead_types?.types ?? (ent.status === "owner" ? ["cold_apps", "founder"] : []);
  if (!profile || !types.length) return { added: 0, skipped: "no profile or no lead types yet" };
  let room = opts.limit ?? 60;
  const month = (await withWorkspace(wsId, tx => tx.query("select count(*)::int n from leads where created_at >= date_trunc('month', now()) and (details->>'feed') = 'public'"))).rows[0].n;
  if (ent.limits.leadsPerMonth !== null) room = Math.min(room, Math.max(0, ent.limits.leadsPerMonth - month));
  if (room <= 0) return { added: 0, skipped: "monthly lead limit reached on the Free plan" };
  let added = 0;
  const paused = await pausedTypes(wsId);   // a paused family (Settings > Job boards and filters) gets no new leads; existing rows stay
  for (const key of types.filter(t => WANT[t] && !paused.has(t)).slice(0, ent.limits.leadTypes)) {
    const posts = (await asOwner(tx => tx.query(`select * from public_postings where kind = $1 and posted_at > now() - make_interval(days => $2) order by posted_at desc limit 4000`, [WANT[key], opts.sinceDays ?? 30]))).rows;
    const scored = posts.map((p: any) => ({ p, s: scoreFit(profile, { title: p.title, company: p.company, location: p.location, remote: p.remote, description: p.description, tags: p.tags }) }))
      .filter((x: any) => x.s && x.s.fit >= 40).sort((a: any, b: any) => b.s.fit - a.s.fit || +b.p.posted_at - +a.p.posted_at).slice(0, room);
    await withWorkspace(wsId, async tx => {
      const ls = (await tx.query("select id from lead_sources where key = $1 and deleted_at is null", [key])).rows[0];
      if (!ls) return;
      for (const { p, s } of scored) {
        const r = await tx.query(`insert into leads (workspace_id, lead_source_id, lead_source, external_id, target, signal, signal_at, fit, lane, source, details, created_by)
          values ($1,$2,$3,$4,$5,$6,$7,$8,$3,$9,$10::jsonb,'{"source":"SYSTEM","name":"public-feed"}'::jsonb) on conflict do nothing returning id`,
          [wsId, ls.id, key, p.url, p.company, p.title, p.posted_at, s!.fit, ["greenhouse", "lever"].includes(p.source) ? p.source : p.source === "wwr" ? "wwr" : "ats",
            JSON.stringify({ feed: "public", src: p.source, fit: s!.fit, reason: s!.reason, loc: p.location, remote: p.remote, comp: p.salary, desc: p.description?.slice(0, 600), url: p.url })]);
        if (r?.rowCount) {
          await tx.query("insert into job_posts (item_id, workspace_id, title, board, posted_at, location, salary_range, source_url) values ($1,$2,$3,$4,$5,$6,$7,$8) on conflict do nothing",
            [r.rows[0].id, wsId, p.title, p.source, p.posted_at, p.location, p.salary, p.url]).catch(() => null);
          added++; room--;
        }
      }
    });
  }
  return { added, skipped: null };
}
/** Every workspace with a profile (the worker tick after a poll). */
export async function matchAll(): Promise<Record<string, number>> {
  const ids = (await asOwner(tx => tx.query("select distinct workspace_id from workspace_settings where key = 'profile'"))).rows.map((r: any) => r.workspace_id as string);
  const out: Record<string, number> = {};
  for (const id of ids) out[id] = (await matchWorkspace(id, { limit: 40 }).catch(() => ({ added: -1 }))).added;
  return out;
}
