// UTO-13003: write the Eagle-only deals (migration 0064 kept them in deals_pending_twenty) into Twenty, then delete them here.
// Idempotent: a deal is keyed in Twenty by externalId `eagle-deal:<eagle id>` (Twenty's unique deal key, inbound/crm/crm.py
// upsert_deal); a re-run finds it and only deletes the local copy. A deal Twenty refuses stays pending and is reported.
//   npm run deals-to-twenty            write + delete
//   npm run deals-to-twenty -- --dry   list what would be written
// The Twenty key: the same route as the server (twenty_deals.ts twentyKey: env, key file, Infisical utopia/TWENTY_API_KEY); never printed.
import { fileURLToPath } from "node:url";
import { asOwner, type Tx } from "./db.ts";
import { twentyKey, twentyUrl } from "./twenty_deals.ts";

/** Eagle pipeline stages (migration 0027) -> Twenty deal stages (inbound/crm/schema.py STAGES). */
const STAGE: Record<string, string> = {
  posted: "found", text_sent: "contacted", vsl_sent: "sent", replied: "replied", proposal: "proposal", won: "paid", lost: "lost",
  found: "found", applied: "contacted", interview: "call_booked", offer: "proposal", accepted: "paid", rejected: "lost",
  target: "found", contacted: "contacted", meeting: "call_booked", diligence: "proposal", committed: "paid", passed: "lost",
  sourced: "found", screen: "contacted", hired: "paid",
};
export const twentyStage = (stage: string) => STAGE[String(stage || "").toLowerCase()] ?? "contacted";
export const externalId = (id: string) => "eagle-deal:" + id;

/** One pending Eagle deal -> the Twenty deal body. The Eagle pipeline, stage and event history ride in `terms` (nothing is lost). */
export function toTwentyDeal(d: any, personTwentyId: string | null, events: any[] = []) {
  return {
    name: String(d.title || "Eagle deal").slice(0, 200), stage: twentyStage(d.stage),
    amountCents: d.amount_cents == null ? null : Number(d.amount_cents),
    source: d.source || "eagle", externalId: externalId(d.id), kind: "lead",
    status: `eagle ${d.pipeline}/${d.stage}${d.closed_at ? " (closed)" : ""}`,
    terms: { eagle: { id: d.id, pipeline: d.pipeline, stage: d.stage, openedAt: d.opened_at, closedAt: d.closed_at, notes: d.notes ?? null,
      events: events.map(e => ({ at: e.at, stage: e.stage, kind: e.kind, source: e.source, ref: e.ref, note: e.note })) } },
    ...(personTwentyId ? { personId: personTwentyId } : {}),
  };
}

type Twenty = (method: string, path: string, body?: unknown) => Promise<any>;
function twentyClient(base: string, key: string): Twenty {
  return async (method, path, body) => {
    const r = await fetch(`${base}/rest/${path}`, { method, headers: { authorization: "Bearer " + key, "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(30_000) });
    if (!r.ok) throw new Error(`twenty ${method} ${path.split("?")[0]} ${r.status}`);
    return r.json();
  };
}

export async function drain(tx: Tx, twenty: Twenty | null, dry = false) {
  const has = (await tx.query("select to_regclass('deals_pending_twenty') is not null as t")).rows[0]?.t;
  if (!has) return { pending: 0, written: [], failed: [] };
  const rows = (await tx.query(`select d.*, p.twenty_id as person_twenty_id from deals_pending_twenty d left join people p on p.id = d.person_id order by d.opened_at`)).rows;
  const written: any[] = [], failed: any[] = [];
  for (const d of rows) {
    const events = (await tx.query("select * from deal_events_pending_twenty where deal_id = $1 order by at", [d.id])).rows;
    const body = toTwentyDeal(d, d.person_twenty_id ?? null, events);
    if (dry || !twenty) { written.push({ id: d.id, title: body.name, stage: body.stage, amountCents: body.amountCents, person: body.personId ?? null, dry: true }); continue; }
    try {
      const found = await twenty("GET", "deals?limit=1&filter=" + encodeURIComponent(`externalId[eq]:"${body.externalId}"`));
      const have = found?.data?.deals?.[0];
      const out = have ? have : (await twenty("POST", "deals", body))?.data?.createDeal;
      await tx.query("delete from deal_events_pending_twenty where deal_id = $1", [d.id]);
      await tx.query("delete from deals_pending_twenty where id = $1", [d.id]);
      written.push({ id: d.id, twentyId: out?.id ?? null, title: body.name, existed: !!have });
    } catch (e) { failed.push({ id: d.id, title: body.name, error: String((e as Error).message).slice(0, 200) }); }
  }
  return { pending: rows.length, written, failed };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const dry = process.argv.includes("--dry");
  (async () => {
    const key = dry ? null : await twentyKey();
    if (!dry && !key) throw new Error("no Twenty API key (TWENTY_API_KEY / TWENTY_API_KEY_FILE / Infisical utopia/TWENTY_API_KEY)");
    const tw = key ? twentyClient(twentyUrl(), key) : null;
    const r = await asOwner(tx => drain(tx, tw, dry));
    console.log(JSON.stringify(r, null, 1));
    process.exit(r.failed.length ? 1 : 0);
  })().catch(e => { console.error(String(e?.message ?? e)); process.exit(1); });
}
