// GET/PUT /api/workspace/sources and /api/workspace/profile: pause or resume a lead-source family for the caller's workspace (sources.ts holds the rule). Runs through withWorkspace, so RLS keeps it per tenant.
import type { Hono } from "hono";
import { readWorkspace, need } from "./app.ts";
import { withWorkspace, HttpError } from "./db.ts";
import { sourcesView, putSources } from "./sources.ts";

export function sourcesRoutes(app: Hono<any>) {
  app.get("/api/workspace/sources", async c => { const { ws } = await readWorkspace(c); return c.json(await sourcesView(ws)); });
  app.put("/api/workspace/sources", async c => {
    const { ws, key } = await readWorkspace(c);
    if (key) need(key, "leads", "write");
    await putSources(ws, await c.req.json().catch(() => ({})));
    return c.json(await sourcesView(ws));
  });
}

// ---- Customize leads (the owner 12-16: "an ability to customize the leads"): the roles and locations the fit score reads (profile.ts), edited as chips.
// Stored in the same workspace_settings 'profile' row onboarding writes, so one source of truth; skills, keywords and the rest of the row are kept as they are.
const clean = (v: unknown) => [...new Set((Array.isArray(v) ? v : []).map(x => String(x).trim().toLowerCase().replace(/\s+/g, " ")).filter(x => x && x.length <= 60))].slice(0, 20);
export function profileRoutes(app: Hono<any>) {
  const read = (ws: string) => withWorkspace(ws, async tx => (await tx.query("select value from workspace_settings where key = 'profile'")).rows[0]?.value ?? null);
  const view = (p: any) => ({ roles: clean(p?.roles), locations: clean(p?.locations), remoteOnly: !!p?.remoteOnly, set: !!p });
  app.get("/api/workspace/profile", async c => { const { ws } = await readWorkspace(c); return c.json(view(await read(ws))); });
  app.put("/api/workspace/profile", async c => {
    const { ws, key } = await readWorkspace(c);
    if (key) need(key, "leads", "write");
    const b: any = await c.req.json().catch(() => ({}));
    if (!Array.isArray(b.roles) && !Array.isArray(b.locations) && typeof b.remoteOnly !== "boolean") throw new HttpError(400, "send { roles?: string[], locations?: string[], remoteOnly?: boolean }");
    const cur: any = (await read(ws)) ?? { roles: [], skills: [], keywords: [], locations: [], remoteOnly: false, minHourly: null, source: "manual" };
    const next = { ...cur, ...(Array.isArray(b.roles) ? { roles: clean(b.roles) } : {}), ...(Array.isArray(b.locations) ? { locations: clean(b.locations) } : {}), ...(typeof b.remoteOnly === "boolean" ? { remoteOnly: b.remoteOnly } : {}) };
    await withWorkspace(ws, tx => tx.query("insert into workspace_settings (workspace_id, key, value) values ($1,'profile',$2::jsonb) on conflict (workspace_id, key) do update set value = excluded.value, updated_at = now()", [ws, JSON.stringify(next)]));
    return c.json(view(next));
  });
}
