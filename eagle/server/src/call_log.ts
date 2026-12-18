// ACCOUNT CALL LOG (the owner 12-11: "every single call that we've had should be recorded within our accounts"). One `call` touch per held
// call, written by inbound/calls/call_log.py (after-call sink, the Eagle Live call end, the backfill) with details.kind = "held_call":
// title, start, end, duration_min, summary (<= 5 lines), transcript (inline, or transcript_file when it was over 400 KB). The sequence
// dialer's own queued `call` touches have another details.kind and never list here. Copied from HubSpot call logging
// (https://knowledge.hubspot.com/calling/manually-log-calls): date, duration, notes and recording on the contact's timeline.
import type { Tx } from "./db.ts";

const iso = (d: Date | string | null | undefined) => d ? new Date(d).toISOString().replace(/\.\d{3}Z$/, "Z") : null;

/** The account's held calls, newest first. `refs` = the accounts row id and/or the person's Twenty id. */
export async function accountCalls(tx: Tx, refs: string[]) {
  const keys = [...new Set(refs.map(r => String(r || "").trim()).filter(Boolean))];
  if (!keys.length) return { rows: [], summary: { calls: 0, minutes: 0, last: null as string | null } };
  const rows = (await tx.query(`select t.id, t.sent_at, t.details from touches t where t.channel = 'call' and t.status = 'sent' and t.details->>'kind' = 'held_call'
      and t.account_id in (select a.id from accounts a left join people p on p.id = a.person_id where a.id::text = any($1) or p.twenty_id = any($1))
      order by t.sent_at desc, t.id desc limit 200`, [keys])).rows.map(r => ({
    id: r.id, at: iso(r.sent_at), title: r.details.title ?? "Call", durationMin: r.details.duration_min ?? null, summary: Array.isArray(r.details.summary) ? r.details.summary : [],
    transcript: r.details.transcript || null, transcriptFile: r.details.transcript_file ?? null, hasTranscript: !!(r.details.has_transcript ?? r.details.transcript), source: r.details.source ?? null }));
  return { rows, summary: { calls: rows.length, minutes: rows.reduce((n, r) => n + (r.durationMin ?? 0), 0), last: rows[0]?.at ?? null } };
}
