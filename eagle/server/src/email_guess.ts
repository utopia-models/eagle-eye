// Email discovery from LinkedIn names + a company's email pattern (UTO-19782, ask 11680).
// Tyler: "use the exact same name on LinkedIn and email them through their company domain and their email standards."
// Pure functions, no network: the pattern is learned from the company's known addresses (or defaults to the
// market-common order), then applied to a LinkedIn name. Guesses are guesses: verify (SMTP/provider) before send.

export type PatternId = "first.last" | "first" | "flast" | "firstl" | "first_last" | "firstlast" | "f.last" | "last" | "last.first" | "lastf" | "first-last";

type Parts = { first: string; last: string };
const FORMS: Record<PatternId, (p: Parts) => string> = {
  "first.last": p => `${p.first}.${p.last}`,
  first: p => p.first,
  flast: p => `${p.first[0]}${p.last}`,
  firstl: p => `${p.first}${p.last[0]}`,
  first_last: p => `${p.first}_${p.last}`,
  firstlast: p => `${p.first}${p.last}`,
  "f.last": p => `${p.first[0]}.${p.last}`,
  last: p => p.last,
  "last.first": p => `${p.last}.${p.first}`,
  lastf: p => `${p.last}${p.first[0]}`,
  "first-last": p => `${p.first}-${p.last}`,
};
/** Prior order when a company has no known address: the common B2B startup standards first. */
export const DEFAULT_ORDER: PatternId[] = ["first", "first.last", "flast", "firstlast", "firstl", "f.last", "first_last", "last", "last.first", "lastf", "first-last"];

const SUFFIX = /\b(jr|sr|ii|iii|iv|phd|md|mba|cpa|pmp|esq|cfa)\b\.?/gi;
const ascii = (s: string) => s.normalize("NFKD").replace(/[̀-ͯ]/g, "");

/** LinkedIn display name -> lowercase ascii first/last. Drops credentials, suffixes, parentheticals, emoji; first token + last token. */
export function nameParts(display: string): Parts | null {
  const s = ascii(display || "").replace(/\([^)]*\)/g, " ").replace(/,.*$/, " ").replace(SUFFIX, " ")
    .replace(/[^A-Za-z'\- ]/g, " ").replace(/['’]/g, "").trim();
  const t = s.split(/\s+/).filter(Boolean).map(x => x.toLowerCase().replace(/^-+|-+$/g, "")).filter(Boolean);
  if (t.length < 2) return null;
  return { first: t[0], last: t[t.length - 1] };
}

/** Domain from a URL, a bare host, or an address. */
export function domainOf(x: string): string | null {
  const m = /^(?:[^@\s]*@)?(?:https?:\/\/)?(?:www\.)?([a-z0-9-]+(?:\.[a-z0-9-]+)+)/i.exec((x || "").trim());
  return m ? m[1].toLowerCase() : null;
}

/** Which pattern produced `email` for the person `name`, or null (role/alias mailbox, nickname, unknown form). */
export function detectPattern(name: string, email: string): PatternId | null {
  const p = nameParts(name); const local = /^([^@]+)@/.exec((email || "").trim().toLowerCase())?.[1]?.replace(/\+.*$/, "");
  if (!p || !local) return null;
  for (const id of DEFAULT_ORDER) if (FORMS[id](p) === local) return id;
  return null;
}

export type Known = { name: string; email: string };
export type Learned = { domain: string; pattern: PatternId | null; counts: Partial<Record<PatternId, number>>; samples: number };
/** Learn a domain's pattern from known (name, email) pairs on that domain. Majority wins; a tie goes to DEFAULT_ORDER. */
export function learnPattern(domain: string, known: Known[]): Learned {
  const d = domainOf(domain)!; const counts: Partial<Record<PatternId, number>> = {}; let samples = 0;
  for (const k of known) {
    if (domainOf(k.email) !== d) continue;
    const id = detectPattern(k.name, k.email); if (!id) continue;
    counts[id] = (counts[id] ?? 0) + 1; samples++;
  }
  const pattern = DEFAULT_ORDER.filter(id => counts[id]).sort((a, b) => counts[b]! - counts[a]!)[0] ?? null;
  return { domain: d, pattern, counts, samples };
}

export type Guess = { email: string; pattern: PatternId; confidence: "learned" | "default" };
/** Candidates for a LinkedIn name at a domain, best first. A learned pattern leads alone-with-fallbacks; otherwise the default order. */
export function guessEmails(displayName: string, domain: string, learned?: Learned | null, limit = 4): Guess[] {
  const p = nameParts(displayName), d = domainOf(domain);
  if (!p || !d) return [];
  const order = learned?.pattern ? [learned.pattern, ...DEFAULT_ORDER.filter(x => x !== learned.pattern)] : DEFAULT_ORDER;
  const seen = new Set<string>(), out: Guess[] = [];
  for (const id of order) {
    const e = `${FORMS[id](p)}@${d}`;
    if (seen.has(e)) continue; seen.add(e);
    out.push({ email: e, pattern: id, confidence: learned?.pattern === id ? "learned" : "default" });
  }
  return out.slice(0, learned?.pattern ? Math.min(limit, 2) : limit);
}

export type Person = { name: string; linkedinUrl?: string; company?: string; domain?: string };
export type Plan = { name: string; linkedinUrl: string | null; domain: string; guesses: Guess[]; skipped?: string };
/** Whole flow over a company's LinkedIn people: learn from any with a known email, then guess for the rest. */
export function planOutreach(domain: string, people: Person[], known: Known[] = []): { learned: Learned; plan: Plan[] } {
  const learned = learnPattern(domain, known);
  const plan = people.map(p => {
    const d = domainOf(p.domain || domain)!; const guesses = guessEmails(p.name, d, d === learned.domain ? learned : null);
    return { name: p.name, linkedinUrl: p.linkedinUrl ?? null, domain: d, guesses, ...(guesses.length ? {} : { skipped: "name has no first and last" }) };
  });
  return { learned, plan };
}
