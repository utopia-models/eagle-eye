// The ignore list (control/contacts/ignore_list.yaml; the owner 12-10 ask 8852, Onna): people the fleet completely ignores are no account, so Eagle Eye's
// account list and id set leave them out, as the send doors and the hold directory do (task 16b D1). The predicate is the doors' own:
// `ignore_list.py filter` (phone, email, LinkedIn, WhatsApp lid or name), one process per read, never a second copy of the rules.
// An unreadable list fails open here (nobody is hidden, an error is logged): the doors refuse an ignored person by do-not-contact whatever this says.
import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";

export type IgnoreCandidate = { id: string; name: string; phones: string[]; emails: string[]; linkedin?: string[]; lids?: string[] };
export type IgnoredCheck = (people: IgnoreCandidate[]) => Promise<Set<string>>;

const script = process.env.IGNORE_LIST_PY || fileURLToPath(new URL("../../../control/contacts/ignore_list.py", import.meta.url));
const python: IgnoredCheck = people => new Promise(res => {
  if (!people.length) return res(new Set());
  const p = execFile("python3", [script, "filter"], { timeout: 10_000, maxBuffer: 4_000_000 }, (err, out) => {
    if (err) { console.error("ignored: ignore_list.py filter failed (nobody hidden):", String(err.message).slice(0, 160)); return res(new Set()); }
    try { res(new Set((JSON.parse(String(out)) as unknown[]).map(String))); } catch { console.error("ignored: unreadable answer (nobody hidden)"); res(new Set()); }
  });
  p.stdin?.end(JSON.stringify(people));
});
let check: IgnoredCheck = python;
/** Tests swap the check; no argument restores the doors' own. */
export function setIgnoredCheck(c?: IgnoredCheck) { check = c ?? python; }
export const ignoredIds: IgnoredCheck = people => check(people);
