// Review gate for the app (the owner 12-03: every video is held for his review; fleet#10270: every KIND of video, plus "change <note>"). The card in Travis's queue carries
// https://eagle.utopiamodels.ai/api/vsl/file/review-video-<key>; the native app opens that link on a Review screen with Approve / Decline.
// READ: the item's one record (oneshot/review_gate.py writes <state_dir>/video--<key>.json).
// ANSWER: review_gate.py approve | decline on this box (Ra, where the state lives and where every publish/send path reads it: the item is released or held at once).
// The queue is on nova and this server (user eagle) cannot reach it, so the card is closed to match by card-queue's own tick (bin/card-queue reconcile_reviews, every 5 min).
import { readFileSync, readdirSync } from "node:fs";
import { spawn } from "node:child_process";
import { join } from "node:path";
import { HttpError } from "./db.ts";
import { OWNER } from "./owner.ts";

const SAFE = /[^A-Za-z0-9._-]+/g;
export const REVIEW_PREFIX = "review-";
// every kind the gate holds (fleet#10270: the app answers every kind, not only `video`); longest first so founder-video is not read as kind "founder"
export const REVIEW_KINDS = ["linkedin-post", "founder-video", "hunt-video", "app-video", "teardown", "employer", "library", "video"];
const stateDir = () => process.env.REVIEW_GATE_DIR || "/var/lib/fleet-oneshot/state/review";
const gateCmd = () => process.env.REVIEW_GATE_CMD || "python3 /srv/utopia-fleet/oneshot/review_gate.py";

export type ReviewState = { slug: string; kind: string; key: string; title: string; state: string; card: string | null; reason: string | null; note: string | null; decided_at: string | null; video: string };

export function readReview(slug: string): ReviewState {
  if (!slug.startsWith(REVIEW_PREFIX)) throw new HttpError(404, "not a review video");
  const rest = slug.slice(REVIEW_PREFIX.length).toLowerCase();
  const kind = REVIEW_KINDS.find(k => rest.startsWith(k + "-"));
  if (!kind) throw new HttpError(404, "not a review video");
  const key = rest.slice(kind.length + 1);
  // review_gate._file() keeps the original key's case, and the slug is the lower-cased key: look the record up by that, else by a case-insensitive match
  const want = `${kind}--${key.replace(SAFE, "_").slice(0, 150)}.json`;
  let rec: any = null;
  try { rec = JSON.parse(readFileSync(join(stateDir(), want), "utf8")); } catch {
    try { const f = readdirSync(stateDir()).find(n => n.toLowerCase() === want); if (f) rec = JSON.parse(readFileSync(join(stateDir(), f), "utf8")); } catch { /* none */ }
  }
  if (!rec) throw new HttpError(404, "no review item for this video");
  return { slug, kind, key: rec.key, title: rec.title ?? rec.key, state: rec.state, card: rec.card ?? null, reason: rec.reason ?? null, note: rec.note ?? null, decided_at: rec.decided_at ?? null, video: slug };
}

type Run = (argv: string[]) => Promise<{ code: number; out: string }>;
const run: Run = argv => new Promise(res => {
  const p = spawn(argv[0], argv.slice(1), { stdio: ["ignore", "pipe", "pipe"] });
  let out = ""; const t = setTimeout(() => { p.kill(); res({ code: 124, out: out + " (timed out)" }); }, 120_000);
  p.stdout.on("data", d => out += d); p.stderr.on("data", d => out += d);
  p.on("error", e => { clearTimeout(t); res({ code: 127, out: String(e) }); });
  p.on("close", code => { clearTimeout(t); res({ code: code ?? 1, out }); });
});

/** Approve or Decline. A decided item answers 409 with its state; a failure to run the gate is a 502 and nothing changes. */
export async function answerReview(slug: string, answer: string, reason: string | undefined, exec: Run = run): Promise<ReviewState> {
  if (answer !== "approve" && answer !== "decline" && answer !== "change") throw new HttpError(400, "answer is approve, decline or change");
  const cur = readReview(slug);
  if (cur.state !== "in_review") throw new HttpError(409, `already ${cur.state}`);
  const why = (reason ?? "").replace(/\s+/g, "_").slice(0, 80);   // review_gate takes the reason as one argv token
  const r = await exec([...gateCmd().split(/\s+/), answer, cur.kind, cur.key, "--by", OWNER,
    ...(answer === "decline" ? ["--reason", why || "declined_in_app"] : answer === "change" ? ["--note", why || "changes_requested_in_app"] : [])]);
  if (r.code) throw new HttpError(502, "the review gate did not take the answer: " + r.out.trim().slice(-200));
  return readReview(slug);
}
