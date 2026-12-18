// One connect flow (UTO-20569, Osman one-flow 12-08): a signed-in network user brings their contacts from LinkedIn (export), Google Contacts (CSV export)
// and email (a list of {name, email} from their mailbox) in ONE call, and they land as people in that user's own workspace. GET lists them back.
import type { Hono } from "hono";
import { withWorkspace, HttpError, type Tx } from "./db.ts";
import { readWorkspace } from "./app.ts";
import { actorOf } from "./keys.ts";
import { importLinkedin } from "./crm.ts";
import { parseGoogleCsv, type Contact } from "./connect_parse.ts";

export async function saveContacts(tx: Tx, ws: string, list: Contact[]) {
  const have = new Map((await tx.query("select id, lower(email) e from people where deleted_at is null and email is not null")).rows.map(r => [r.e, r.id]));
  let created = 0, updated = 0;
  for (const c of list) {
    const id = c.email ? have.get(c.email) : null;
    if (id) { await tx.query("update people set title=coalesce(title,$2), updated_at=now() where id=$1", [id, c.title]); updated++; continue; }
    const r = await tx.query("insert into people (workspace_id, full_name, title, email, source) values ($1,$2,$3,$4,$5) returning id", [ws, c.fullName, c.title, c.email, c.source]);
    if (c.email) have.set(c.email, r.rows[0].id); created++;
  }
  return { created, updated };
}

export function connectRoutes(app: Hono<any>) {
  app.post("/api/connect/contacts", async c => {
    const { ws, key } = await readWorkspace(c);
    const b: any = await c.req.json().catch(() => ({}));
    const google = typeof b.google === "string" ? b.google : "";
    const emails: Contact[] = (Array.isArray(b.emails) ? b.emails : []).slice(0, 5000).map((x: any) => ({ fullName: String(x?.name || "").trim() || String(x?.email || "").split("@")[0], email: String(x?.email || "").trim().toLowerCase() || null, title: null, source: "email" })).filter((x: Contact) => x.fullName && x.email && x.email.includes("@"));
    const li = b.linkedin && (b.linkedin.connections || b.linkedin.messages) ? b.linkedin : null;
    if (!google && !emails.length && !li) throw new HttpError(400, "send at least one of linkedin {connections, messages}, google (CSV text), emails [{name, email}]");
    if (google.length > 5_000_000) throw new HttpError(413, "google CSV too large");
    const actor = key ? actorOf(key) : ({ type: "user", id: "connect" } as any);
    const out = await withWorkspace(ws, async tx => {
      const r: any = {};
      if (li) r.linkedin = await importLinkedin(tx, ws, actor, li);
      if (google) r.google = await saveContacts(tx, ws, parseGoogleCsv(google));
      if (emails.length) r.email = await saveContacts(tx, ws, emails);
      r.total = Number((await tx.query("select count(*) n from people where deleted_at is null")).rows[0].n);
      return r;
    });
    return c.json(out);
  });
  app.get("/api/connect/contacts", async c => {
    const { ws } = await readWorkspace(c);
    const limit = Math.min(Number(c.req.query("limit")) || 100, 500);
    return c.json(await withWorkspace(ws, async tx => ({
      total: Number((await tx.query("select count(*) n from people where deleted_at is null")).rows[0].n),
      contacts: (await tx.query("select full_name as \"fullName\", email, title, source from people where deleted_at is null order by created_at desc limit $1", [limit])).rows,
    })));
  });
}
