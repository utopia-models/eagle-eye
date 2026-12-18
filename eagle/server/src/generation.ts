// The generation record of one Upwork one-shot (oneshot/upwork/generation_record.py writes <package>/generation.json): how its script, intro, voice,
// MVP, diagram and sentence-to-browser table were made. Eagle Eye's hunt page reads it in the "Data" panel (the owner 12-01 ~23:25 ET).
import { execFile } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = process.env.ONESHOT_PKG_ROOT || "/var/lib/eagle-eye/packages";

const RECORD_PY = process.env.GENERATION_RECORD_PY || "/opt/eagle-eye/oneshot/upwork/generation_record.py";
const live = new Map<string, { at: number; rec: unknown }>();

/** The package folder for a hunt key: the slug itself, the trailing job tag ("2394" -> up-...-2394), or the Upwork job id (~02...) found in urls.json.
 *  A folder counts once it holds a generation.json or at least its action-script.json (the record is then built from the files, never a 500). */
function packageDir(key: string): string | null {
  if (!/^[~\w-]{3,120}$/.test(key) || !existsSync(ROOT)) return null;
  const has = (n: string) => existsSync(join(ROOT, n, "generation.json")) || existsSync(join(ROOT, n, "action-script.json"));
  if (has(key)) return join(ROOT, key);
  let names: string[];
  try { names = readdirSync(ROOT); } catch { return null; }   // UTO-12667: an unlistable package root (EACCES, ENOTDIR) is "no package", never a 500 on the lead page's Data panel
  const tag = names.find(n => n.endsWith("-" + key) && has(n));
  if (tag) return join(ROOT, tag);
  if (key.startsWith("~")) for (const n of names) {
    try { if (readFileSync(join(ROOT, n, "urls.json"), "utf8").includes(key) && has(n)) return join(ROOT, n); } catch { /* no urls.json */ }
  }
  return null;
}

/** null = no package for this key ("not built yet"); otherwise the package's record: generation.json, or one built now from the package files. */
export async function generationFor(key: string): Promise<unknown | null> {
  const d = packageDir(key);
  if (!d) return null;
  try { return JSON.parse(readFileSync(join(d, "generation.json"), "utf8")); } catch { /* missing or half-written: build from the files */ }
  const hit = live.get(d);
  if (hit && Date.now() - hit.at < 60_000) return hit.rec;
  const rec = await new Promise<unknown>(res => execFile("python3", [RECORD_PY, "--print", "--backfilled", d], { timeout: 20_000, maxBuffer: 8 << 20 },
    (err, out) => { try { res(err ? null : JSON.parse(out)); } catch { res(null); } }));
  if (rec) live.set(d, { at: Date.now(), rec });
  return rec;
}
