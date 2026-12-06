// The Full VSL claims, from their ONE store: the vsl_mode record, served by take_api (GET /vsl/all on Ra's loopback). Keyed by Upwork job id (~02...) or hunt slug.
// Read-through with a 5 s cache (stale-while-revalidate, revalidate below); an unreachable store keeps the last good map, or is an empty map before the first answer.
export type ClaimView = { slug: string; mode: string; phase: string | null; place: number | null; recorded: boolean; by?: string; label?: string; can?: { undo?: boolean; claim?: boolean } };
const URL_ = process.env.EAGLE_TAKE_API || "http://127.0.0.1:8817";
let cache: { at: number; p: Promise<Record<string, ClaimView>> } | null = null;
export function claims(): Promise<Record<string, ClaimView>> {
  if (!cache || Date.now() - cache.at >= 5000) { const slot = revalidate(cache, 5000, () => fetch(URL_ + "/vsl/all", { signal: AbortSignal.timeout(1500) }), v => { if (cache === slot) cache = v; }); cache = slot; }   // a dropClaims() in between wins
  return cache.p;
}
/** A claim, undo or record just went through: the next row read sees it (the pill and the take-over card read the row's state, UTO-4758). */
export function dropClaims() { cache = null; }
/** The claim of an Upwork job by the digits of its id (the list keeps `id_digits`), a full mode only. */
export function claimFor(map: Record<string, ClaimView>, jobDigits: string | null, slugs: (string | null | undefined)[] = []): ClaimView | null {
  for (const [k, v] of Object.entries(map)) {
    if (v?.mode !== "full") continue;
    if (jobDigits && jobDigits.length > 6 && k.replace(/\D/g, "") === jobDigits) return v;
    if (slugs.some(s => s && (s === v.slug || s === k))) return v;
  }
  return null;
}

/** Every job's playable video ({job id digits | hunt slug: {slug, kind}}), from take_api GET /vsl/videos; served by GET /api/vsl/file/<slug> (byte ranges). */
export type VideoRef = { slug: string; kind: string; at?: string | null };
let vcache: { at: number; p: Promise<Record<string, VideoRef>> } | null = null;
export function videos(): Promise<Record<string, VideoRef>> {
  if (!vcache || Date.now() - vcache.at >= 15000) { const slot = revalidate(vcache, 15000, () => fetch(URL_ + "/vsl/videos", { signal: AbortSignal.timeout(4000) }), v => { if (vcache === slot) vcache = v; }); vcache = slot; }
  return vcache.p;
}

/** Read-through with stale-while-revalidate for a take_api map (fleet#10586). The first read waits; after that a caller always gets the last good map at once while
 *  ONE refresh runs behind it (before, every caller during a refresh started its own fetch). A failed or non-OK read keeps the last good map (before, it cached {} for the
 *  whole TTL and every row lost its claim or video). Returns the slot to store now; `set` stores the refreshed one. */
function revalidate<T extends object>(cur: { at: number; p: Promise<T> } | null, ttl: number, get: () => Promise<Response>, set: (v: { at: number; p: Promise<T> }) => void): { at: number; p: Promise<T> } {
  const next = get().then(r => r.ok ? r.json() : Promise.reject(new Error("HTTP " + r.status))).then((j: any) => j && typeof j === "object" ? j as T : Promise.reject(new Error("not an object")));
  if (!cur) {   // nothing cached yet: this read waits; a failure is an empty map, retried on the next read
    const p = next.catch(() => ({}) as T), slot = { at: Date.now(), p };
    next.catch(() => set({ at: 0, p }));
    return slot;
  }
  const slot = { at: Date.now(), p: cur.p };   // stamped now, so callers inside the TTL do not start a second refresh
  next.then(v => set({ at: Date.now(), p: Promise.resolve(v) }), () => set({ at: Date.now() - ttl + 1000, p: cur.p }));   // a failed refresh keeps the last good map, tried again in ~1 s
  return slot;
}
