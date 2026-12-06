// The first interview texts the tenant's owner (fleet#6125): company, role, time and prep, through the fleet's 571 line:
//   phone --device <device> text <number> "<body>"
// Wired as a hook on an outreach / inbound status change to 'interview' (crm.ts). dryRun builds the text and the exact command and sends nothing.
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { Tenant } from "./tenant.ts";

/** The process runner; tests replace it so no test ever reaches a phone. */
export const runner = { run: (bin: string, args: string[]) => promisify(execFile)(bin, args, { timeout: 60_000 }).then(r => r.stdout) };

export type InterviewInfo = { jobId: string; company: string; role: string; jobLink: string | null; interviewAt: string | null; prep: string | null };

export function interviewText(cfg: Tenant, i: InterviewInfo): string {
  const tz = (cfg.outreach?.cadence?.timezone as string) || "America/New_York";
  const when = i.interviewAt
    ? new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: tz, timeZoneName: "short" }).format(new Date(i.interviewAt))
    : "time to be confirmed";
  const prep = i.prep || cfg.interview?.prepDefault || "";
  return [`Interview: ${i.company}, ${i.role}`, `When: ${when}`, prep && `Prep: ${prep}`, i.jobLink && `Job: ${i.jobLink}`, `Job ID: ${i.jobId}`].filter(Boolean).join("\n");
}

export type TextResult = { sent: boolean; dryRun: boolean; to: string | null; body: string; command: string[]; error?: string };
export async function sendInterviewText(cfg: Tenant, i: InterviewInfo, dryRun: boolean): Promise<TextResult> {
  const to = cfg.interview?.textTo ?? null, body = interviewText(cfg, i);
  const bin = cfg.interview?.phoneBin || "phone";
  const command = [bin, "--device", cfg.interview?.phoneDevice || "horus", "text", to ?? "", body];
  if (!to) return { sent: false, dryRun, to, body, command, error: "tenant has no interview.textTo" };
  if (dryRun) return { sent: false, dryRun: true, to, body, command };
  try { await runner.run(bin, command.slice(1)); return { sent: true, dryRun: false, to, body, command }; }
  catch (e: any) { return { sent: false, dryRun: false, to, body, command, error: String(e?.message || e).slice(0, 300) }; }
}
