// fleet#10562 (the owner 12-09 11:30 (4)): the headline at the top of Hunts: interviews and client calls booked THIS WEEK. Two sources, shown separately, never summed blindly:
// 1. the owner-present queue (`control.owner_present list --json --all`): items of kind interview or call, not cancelled, whose due_at falls in the Cairo week (Mon 00:00 to next Mon 00:00);
// 2. the jobhunt pipeline's own counts (GET /api/job-search summary stages: interviewing, screen_booked), the interview detector's output.
import { execFile } from "node:child_process";

export type PresentItem = { id: string; kind: string; title: string; due_at: string | null; status: string };
export type WeekOut = { week: { from: string; to: string }; owner_present: number; interviews: number; calls: number; items: { id: string; kind: string; title: string; due_at: string }[];
  interviewing: number | null; screen_booked: number | null; headline: string };

const CAIRO = "Africa/Cairo";
/** The Cairo week containing `now`: Monday 00:00 (as a UTC instant) to the next Monday 00:00. Cairo is UTC+2 in winter, +3 under Regional's summer time: read from Intl, never assumed. */
export function cairoWeek(now = new Date()): { from: Date; to: Date } {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: CAIRO, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", weekday: "short", hourCycle: "h23" }).formatToParts(now).map(p => [p.type, p.value]));
  const dow = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(parts.weekday);
  const sinceMonday = ((dow * 24 + +parts.hour) * 60 + +parts.minute) * 60 + +parts.second;
  const from = new Date(now.getTime() - (now.getTime() % 1000) - sinceMonday * 1000);
  // the next Monday 00:00 Cairo may sit across a clock change: 7 days later, corrected by the offset difference of the two instants
  const off = (d: Date) => { const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: CAIRO, hour: "2-digit", hourCycle: "h23", timeZoneName: "shortOffset" }).formatToParts(d).map(x => [x.type, x.value])); return +(String(p.timeZoneName).replace("GMT", "") || 0); };
  const to = new Date(from.getTime() + 7 * 864e5 - (off(new Date(from.getTime() + 7 * 864e5 + 3600e3)) - off(new Date(from.getTime() + 3600e3))) * 3600e3);
  return { from, to };
}

export function weekOf(items: PresentItem[], jobhunt: { stage: string; count: number }[] | null, now = new Date()): WeekOut {
  const { from, to } = cairoWeek(now);
  const inWeek = items.filter(x => (x.kind === "interview" || x.kind === "call") && x.status !== "cancelled" && x.due_at && Date.parse(x.due_at) >= +from && Date.parse(x.due_at) < +to)
    .sort((a, b) => Date.parse(a.due_at!) - Date.parse(b.due_at!));
  const stage = (k: string) => jobhunt ? jobhunt.find(s => s.stage === k)?.count ?? 0 : null;
  const interviews = inWeek.filter(x => x.kind === "interview").length, calls = inWeek.filter(x => x.kind === "call").length;
  const interviewing = stage("interviewing"), screen = stage("screen_booked");
  const headline = `This week: ${inWeek.length} interviews and calls` + (interviewing != null ? ` · ${interviewing} interviewing` : "") + (screen != null ? ` · ${screen} screen booked` : "");
  return { week: { from: from.toISOString(), to: to.toISOString() }, owner_present: inWeek.length, interviews, calls, items: inWeek.map(x => ({ id: x.id, kind: x.kind, title: x.title, due_at: x.due_at! })), interviewing, screen_booked: screen, headline };
}

const run = (cmd: string, args: string[], cwd: string) => new Promise<string>((res, rej) => execFile(cmd, args, { cwd, timeout: 15_000, maxBuffer: 4_000_000 }, (e, out) => e ? rej(e) : res(out)));
let cache: { at: number; v: WeekOut } | null = null;
/** GET /api/v2/week. Cached 60 s: the queue changes by the hour. A source that cannot be read leaves its numbers null/0, never a guess. */
export async function week(opts: { repo?: string; ui?: string; now?: Date } = {}): Promise<WeekOut> {
  const now = opts.now ?? new Date();
  if (!opts.now && cache && Date.now() - cache.at < 60_000) return cache.v;
  const repo = opts.repo ?? process.env.FLEET_REPO ?? "/opt/eagle-eye", ui = opts.ui ?? process.env.EAGLE_UI_URL ?? "http://127.0.0.1:8797";
  const [items, jh] = await Promise.all([
    run("python3", ["-m", "control.owner_present", "list", "--json", "--all"], repo).then(s => JSON.parse(s) as PresentItem[]).catch(() => [] as PresentItem[]),
    fetch(ui + "/api/job-search", { signal: AbortSignal.timeout(5000) }).then(r => r.json()).then((d: any) => (d?.summary?.stages ?? null) as { stage: string; count: number }[] | null).catch(() => null),
  ]);
  const v = weekOf(items, jh, now);
  if (!opts.now) cache = { at: Date.now(), v };
  return v;
}
