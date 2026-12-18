// UTO-12833 (the owner ask 6072, 2026-11-30: "more visibility in eagle eye ... based on all of the changes we are making to the upwork one shot and founder one shot"):
// every merged change to the Upwork one-shot, the founder one-shot and the one-shot engine both share, newest first, read from the fleet repo's git history.
// Copies GitHub's per-path commit history (`git log -- <paths>`): a change is a commit on main; its PR number and UTO issue are parsed from the subject.
// The paths are the ones the locked rules name for each system (.claude/rules/upwork-oneshot.md, founder-oneshot.md) plus the feature page.
import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { isAbsolute, join } from "node:path";

export type SystemKey = "upwork" | "founder" | "shared";
export const SYSTEMS: { key: SystemKey; label: string; paths: string[] }[] = [
  { key: "upwork", label: "Upwork Build", paths: [":(glob)oneshot/upwork/**", ":(glob)eagle/hunts/oneshots/**", ":(glob)docs/features/upwork-oneshot/**"] },
  { key: "founder", label: "FOR page build", paths: [":(glob)oneshot/founder/**", "oneshot/on_job.py", ":(glob)docs/features/founder-oneshot/**"] },
  // the engine both use (take judge, on_take, publish, engine/): everything under oneshot/ that is neither system's own folder
  { key: "shared", label: "Build engine (both)", paths: [":(glob)oneshot/**", ":(exclude,glob)oneshot/upwork/**", ":(exclude,glob)oneshot/founder/**", ":(exclude)oneshot/on_job.py"] },
];
export const REPO_URL = "https://github.com/utopia-models/fleet";

export type Change = { sha: string; at: string; author: string; subject: string; pr: number | null; pr_url: string | null; issue: string | null; files: string[] };
export type SystemChanges = { key: SystemKey; label: string; last_7d: number; last_30d: number; changes: Change[] };
export type OneshotChangesOut = { since_days: number; generated_at: string; head: string | null; shallow: boolean; systems: SystemChanges[] };

const RS = "\x1e", US = "\x1f";
export const FORMAT = `${RS}%H${US}%cI${US}%an${US}%s`;

/** Parse `git log --format=FORMAT --name-only` output into changes. A subject "... (#13072)" carries its PR; "UTO-12812: ..." its issue. */
export function parseLog(out: string): Change[] {
  return out.split(RS).map(b => b.trim()).filter(Boolean).map(b => {
    const [head, ...rest] = b.split("\n");
    const [sha, at, author, subject] = head.split(US);
    const pr = /\(#(\d+)\)\s*$/.exec(subject ?? "")?.[1];
    const issue = /\bUTO-\d+\b/.exec(subject ?? "")?.[0] ?? null;
    return { sha, at, author, subject: subject ?? "", pr: pr ? Number(pr) : null, pr_url: pr ? `${REPO_URL}/pull/${pr}` : null, issue, files: rest.map(f => f.trim()).filter(Boolean) };
  });
}

export function summarize(key: SystemKey, changes: Change[], now: Date): SystemChanges {
  const sys = SYSTEMS.find(s => s.key === key)!;
  const within = (d: number) => changes.filter(c => Date.parse(c.at) >= now.getTime() - d * 864e5).length;
  return { key, label: sys.label, last_7d: within(7), last_30d: within(30), changes };
}

export type Runner = (args: string[], cwd: string) => Promise<string>;
const git: Runner = (args, cwd) => new Promise((res, rej) => execFile("git", args, { cwd, timeout: 20_000, maxBuffer: 16 << 20 }, (e, out) => e ? rej(e) : res(out)));

let cache: { at: number; key: string; v: OneshotChangesOut } | null = null;
/** GET /api/v2/oneshot-changes?days=30&limit=300. Cached 120 s. A repo that cannot be read gives empty lists and head null, never a guess. */
export async function oneshotChanges(opts: { repo?: string; days?: number; limit?: number; now?: Date; run?: Runner } = {}): Promise<OneshotChangesOut> {
  const days = Math.min(Math.max(Math.floor(opts.days ?? 30), 1), 365), limit = Math.min(Math.max(Math.floor(opts.limit ?? 300), 1), 1000);
  const repo = opts.repo ?? process.env.FLEET_REPO ?? "/opt/eagle-eye", run = opts.run ?? git, now = opts.now ?? new Date();
  const ck = `${repo}|${days}|${limit}`;
  if (!opts.now && !opts.run && cache && cache.key === ck && Date.now() - cache.at < 120_000) return cache.v;
  const head = await run(["rev-parse", "--short", "HEAD"], repo).then(s => s.trim() || null).catch(() => null);
  // a shallow clone's boundary commit looks as if it added every file: it is dropped, and `shallow` says the history is cut there
  const shallowFile = await run(["rev-parse", "--git-path", "shallow"], repo).then(s => s.trim()).catch(() => "");
  const cut = new Set(shallowFile ? await readFile(isAbsolute(shallowFile) ? shallowFile : join(repo, shallowFile), "utf8").then(t => t.split("\n").map(x => x.trim()).filter(Boolean)).catch(() => []) : []);
  const systems = await Promise.all(SYSTEMS.map(async s => {
    const out = await run(["log", `--since=${days} days ago`, "-n", String(limit), `--format=${FORMAT}`, "--name-only", "--no-renames", "--", ...s.paths], repo).catch(() => "");
    return summarize(s.key, parseLog(out).filter(c => !cut.has(c.sha)), now);
  }));
  const v = { since_days: days, generated_at: now.toISOString(), head, shallow: cut.size > 0, systems };
  if (!opts.now && !opts.run) cache = { at: Date.now(), key: ck, v };
  return v;
}
