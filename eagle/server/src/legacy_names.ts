// Rename aliases (Leads review step 13, Part of #8893 and #14135). Parallel Change (martinfowler.com/bliki/ParallelChange.html):
// the REST names changed with the tables (huntItems -> leads, huntTypes -> leadSources); a caller that still sends the old resource path,
// the old body keys or an old key scope keeps working until /api/legacy-hits shows no hit. This file is the only place the old words live in
// eagle/server; delete it with the contract step.
import type { Hono } from "hono";

const PATHS: [RegExp, string][] = [
  [/^\/rest\/batch\/huntItems(?=\/|$)/, "/rest/batch/leads"],
  [/^\/rest\/metadata\/huntTypes(?=\/|$)/, "/rest/metadata/leadSources"],
  [/^\/rest\/huntItems(?=\/|$)/, "/rest/leads"],
  [/^\/rest\/huntTypes(?=\/|$)/, "/rest/leadSources"],
];
const KEYS: Record<string, string> = { huntType: "leadSource", huntTypeId: "leadSourceId", huntItemId: "leadId", huntId: "leadId" };
export const LEGACY_SCOPES: Record<string, string> = { huntItems: "leads", huntTypes: "leadSources" };
export const legacyHits = { rest: 0, since: new Date().toISOString() };

function renameKeys(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(renameKeys);
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([k, x]) => [KEYS[k] ?? k, renameKeys(x)]));
  return v;
}

export function legacyRest(app: Hono<any>) {
  app.get("/api/legacy-hits", c => c.json(legacyHits));
  app.use("*", async (c, next) => {
    const u = new URL(c.req.url);
    const hit = PATHS.find(([re]) => re.test(u.pathname));
    if (!hit) return next();
    legacyHits.rest++;
    u.pathname = u.pathname.replace(hit[0], hit[1]);
    const raw = c.req.raw;
    let body: BodyInit | undefined;
    if (!["GET", "HEAD", "DELETE"].includes(raw.method)) {
      const text = await raw.text();
      try { body = JSON.stringify(renameKeys(JSON.parse(text))); } catch { body = text; }
    }
    const headers = new Headers(raw.headers); headers.delete("content-length");
    return app.fetch(new Request(u, { method: raw.method, headers, body }), c.env);
  });
}
