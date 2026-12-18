// WARM (UTO-8109, the owner warm-funnel cards 12-05, Travis retired fleet mail 31578; copy DocSend / Loom view alerts): a hunt is warm after
// 2 separate demo opens OR a reply. A warm hunt is queued for the owner's personal video in Eagle Live (eagle/recorder/feed.py warm_items);
// every other hunt keeps its Auto version only (UTO-7704).
//
// The Architect's per-link view tracker (demos.example.com and /for/ pages, one token per send, our own checks ignored) writes the
// agreed shape onto the hunt: leads.details.warm = {at, why: 'opens' | 'reply', opens: N}. This module only READS that field; it is
// never a second tracker. Until his tracker writes a reply, a reply already on record (the replies table) makes the hunt warm too.

export type Warm = { at: string; why: "opens" | "reply"; opens: number };

export const WARM_OPENS = 2;   // two separate opens

const isoOf = (v: unknown): string | null => {
  if (v == null || v === "") return null;
  const t = Date.parse(String(v));
  return Number.isFinite(t) ? new Date(t).toISOString().replace(/\.\d{3}Z$/, "Z") : null;
};

/** The hunt's warm flag from its stored field (details.warm) and its first reply on record; null when it is not warm. */
export function warmOf(stored: unknown, firstReplyAt?: unknown): Warm | null {
  const s = stored && typeof stored === "object" ? stored as Record<string, unknown> : null;
  const opens = Math.max(0, Math.floor(Number(s?.opens) || 0));
  const at = isoOf(s?.at);
  if (s && at && (s.why === "reply" || opens >= WARM_OPENS)) return { at, why: s.why === "reply" ? "reply" : "opens", opens };
  const replied = isoOf(firstReplyAt);
  if (replied) return { at: replied, why: "reply", opens };
  return null;
}

/** Warm hunts newest first (the Warm view's order). */
export const byWarmAt = <T extends { warm: Warm | null }>(a: T, b: T) => String(b.warm?.at ?? "").localeCompare(String(a.warm?.at ?? ""));
