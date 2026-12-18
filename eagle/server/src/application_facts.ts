// The facts an applicant says about themselves on every application form, edited on the Data page (the owner 12-16, Feature #16384, Epic #16206).
// Stored per workspace: workspace_settings key `application_facts` = { facts: { <key>: { value, at } } } (RLS). The apply pipeline reads the owner's through
// GET /api/workspace/application-facts (resume/owner/application_facts.py) and falls back to the file values. Every edit is checked by
// resume/owner/application_facts.py validate (the answer_truth guard: salary floor, location) BEFORE it is saved; a failing value is a 422 with the reason, never saved.
// Prior art: HubSpot property editing | https://knowledge.hubspot.com/properties/create-and-edit-properties | copy
import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import type { Context, Hono } from "hono";
import { HttpError } from "./db.ts";
import { readWorkspace, need } from "./app.ts";
import { settingsOf, put } from "./product.ts";

export const FACT_KEYS = ["location", "work_authorization", "current_title", "salary_text", "salary_floor", "never_say"] as const;
export type FactKey = (typeof FACT_KEYS)[number];
export type Stored = { facts: Partial<Record<FactKey, { value: unknown; at: string }>> };
const CHECKER = process.env.EAGLE_FACTS_CHECKER || fileURLToPath(new URL("../../../resume/owner/application_facts.py", import.meta.url));

/** Ask the one guard (answer_truth via application_facts.py) whether this value may be saved. Throws 422 with its reason, 503 when the guard cannot run. */
export type Checker = (key: FactKey, value: unknown) => Promise<{ ok: true; value: unknown } | { ok: false; reason: string }>;
export const guard: { current: Checker } = {
  current: (key, value) => new Promise((resolve, reject) => {
    execFile("python3", [CHECKER, "validate", key, JSON.stringify(value)], { timeout: 15_000, maxBuffer: 1 << 16 }, (err, out) => {
      try { resolve(JSON.parse(String(out).trim().split("\n").pop() || "")); } catch { reject(new HttpError(503, `the salary and location guard could not run (${err?.message?.slice(0, 80) ?? "no answer"}), so nothing was saved`)); }
    });
  }),
};

export const storedOf = (s: Record<string, any>): Stored => ({ facts: s.application_facts?.facts && typeof s.application_facts.facts === "object" ? s.application_facts.facts : {} });

/** Apply one edit (value null = go back to the file value) to the stored facts. Pure but for the guard. */
export async function edit(cur: Stored, key: unknown, value: unknown, now = new Date()): Promise<Stored> {
  if (!FACT_KEYS.includes(key as FactKey)) throw new HttpError(400, `key: one of ${FACT_KEYS.join(", ")}`);
  const k = key as FactKey, facts = { ...cur.facts };
  if (value === null || (Array.isArray(value) && value.length === 0 && k === "never_say")) { delete facts[k]; return { facts }; }
  const r = await guard.current(k, value);
  if (!r.ok) throw new HttpError(422, r.reason, { reason: r.reason });
  facts[k] = { value: r.value, at: now.toISOString() };
  return { facts };
}

export function applicationFactsRoutes(app: Hono<any>) {
  app.get("/api/workspace/application-facts", async c => c.json(storedOf(await settingsOf((await readWorkspace(c)).ws))));
  const save = async (c: Context) => {
    const { ws, key } = await readWorkspace(c); if (key) need(key, "leads", "write");
    const b = ((await c.req.json().catch(() => ({}))) as any) ?? {};
    const next = await edit(storedOf(await settingsOf(ws)), b.key, b.value === undefined ? null : b.value);
    await put(ws, "application_facts", next);
    return c.json(next);
  };
  app.put("/api/workspace/application-facts", save);
  app.post("/api/workspace/application-facts", save);   // the UI server on :8797 forwards GET and POST only
}
