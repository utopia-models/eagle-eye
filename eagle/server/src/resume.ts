import { readFileSync } from "node:fs";
import { join } from "node:path";

/** UTO-5572 (the owner 12-02): the resume-only touch a founder one-shot sent (oneshot/founder/job_send.py resume_touch), read from <package>/resume.json
 *  (UTO-5785: its own file, written on every prepare tick, also while the touch is held) else <package>/founder-send.json "resume".
 *  Only the package folder named by the job's own slug is read; the VSL email's state rides along so the page says whether it is still held for his review.
 *  UTO-5785: the timings ride along too: post, the 5-minute due time, VSL ready, resume sent. */
const PKG_ROOT = process.env.EAGLE_PKG_ROOT || "/var/lib/fleet-oneshot/packages";
const read = (f: string) => { try { return JSON.parse(readFileSync(f, "utf8")); } catch { return null; } };
export function resumeFor(slug: string | null | undefined, root = PKG_ROOT) {
  if (typeof slug !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,120}$/.test(slug)) return null;
  const d = read(join(root, slug, "founder-send.json")) ?? {}, own = read(join(root, slug, "resume.json"));
  const r = own && typeof own === "object" ? own : d?.resume;
  if (!r || typeof r !== "object") return null;
  return { state: r.state ?? null, hold: r.hold ?? null, why: r.why ?? null, sent_at: r.sent_at ?? null, minutes_since_post: r.minutes_since_post ?? null,
    resume_url: r.resume_url ?? null, subject: r.subject ?? null, text: r.text ?? null, to: d.to ?? r.to ?? null, message_ref: r.message_ref ?? null,
    posted_at: r.posted_at ?? null, due_at: r.due_at ?? null, vsl_ready_at: r.vsl_ready_at ?? null, prepared_at: r.prepared_at ?? null,
    vsl_url: r.vsl_url ?? null, for_url: r.for_url ?? null,
    vsl_held: d.state !== "sent", vsl_state: d.state ?? null };
}
