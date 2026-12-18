// FLEET v2 CAMPAIGNS (utopia-models/knowledge#19850): one hunt per copied-model campaign. This is the read the daily
// scoreboard (outbound/campaigns/scoreboard.py) takes its send, reply and call counts from. Counts only, no names.
//   sends   = outbound touches with status `sent` on the hunt's cards, plus cards whose send is recorded only as a fact
//             (a proposal_sent / email_sent / video_attached fact and no sent touch), plus, for `upwork`, one-shot job
//             records stamped sent (`pipeline.py mark JOB vsl_sent` writes only the record) whose job none of those
//             counted. `everSent` ignores `since`.
//   replies = replies on the hunt's cards or their accounts. `replyChannel` also counts a NEW conversation on that channel
//             (an account opened since `since`, tied to no card of any hunt): Upwork client mail opens an account by client
//             name, never on the proposal's card. Bounces and unsubscribes are not replies.
//   calls   = cards with a reply marked booked/hired, or moved to booked/won, since `since`.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { HttpError, type Tx } from "./db.ts";
import { jobKey } from "./events.ts";

/** The Upwork one-shot's own send stamps: [{job: "~02…" | slug, at}] from its job records (oneshot/upwork). */
export function oneShotSends(dir = process.env.ONESHOT_JOBS_DIR || "/var/lib/eagle-eye/state/jobs") {
  let files: string[];
  try { files = readdirSync(dir).filter(f => f.endsWith(".json")); }
  catch (e: any) { if (e.code === "ENOENT") return []; throw new HttpError(503, `one-shot job records unreadable (${e.code})`); }
  return files.flatMap(f => {
    let j: any;
    try { j = JSON.parse(readFileSync(join(dir, f), "utf8")); } catch { return []; }   // a record mid-write is read next time
    const at = [j.t?.vsl_sent, j.t?.text_proposal, j.intro_sent_at].filter(Boolean).sort((a, b) => Date.parse(a) - Date.parse(b))[0];
    return at ? [{ job: jobKey(j.link) ?? String(j.slug ?? f), at: new Date(at).toISOString() }] : [];
  });
}

export const CampaignQuery = z.object({
  hunt: z.string().regex(/^[a-z][a-z0-9_]{0,39}$/),
  since: z.string().datetime({ offset: true }),
  replyChannel: z.enum(["email", "linkedin", "upwork", "x", "sms", "call"]).optional(),
});

export async function campaignCounts(tx: Tx, raw: unknown) {
  const p = CampaignQuery.safeParse(raw);
  if (!p.success) throw new HttpError(400, "hunt and since (ISO time) are required", { issues: p.error.issues });
  const { since, replyChannel } = p.data;
  const hunt = p.data.hunt === "startup" ? "founder" : p.data.hunt;   // fleet-brdqs: the startup campaign is the stored founder key
  /** The hunts of campaign $1 on table alias `a`: sprint folded into founder with source = funding, so the sprint campaign is those rows and the founder campaign is the rest. */
  const OF = (a: string) => `(case when $1 = 'sprint' then (${a}.lead_source = 'sprint' or (${a}.lead_source = 'founder' and ${a}.source = 'funding')) when $1 = 'founder' then (${a}.lead_source = 'founder' and ${a}.source <> 'funding') else ${a}.lead_source = $1 end)`;
  const known = hunt === "sprint" || (await tx.query("select 1 from lead_sources where key = $1 and deleted_at is null", [hunt])).rows.length;   // sprint is a campaign name still: funding founder hunts (migration 0050)
  if (!known) throw new HttpError(404, `unknown leadSource ${hunt}`);
  const rows: { at: Date | string; job: string }[] = (await tx.query(`with i as (select id, external_id from leads where ${OF('leads')} and deleted_at is null)
      select t.sent_at as at, i.external_id as job from touches t join i on i.id = t.item_id where t.status = 'sent'
      union all
      select min((e.data->>'at')::timestamptz), i.external_id from events e join i on i.id = e.item_id
       where e.type = 'fact.applied' and e.data->>'kind' in ('proposal_sent','email_sent','video_attached')
         and not exists (select 1 from touches t where t.item_id = e.item_id and t.status = 'sent')
       group by e.item_id, i.external_id`, [hunt])).rows;
  if (hunt === "upwork") {
    const counted = new Set(rows.map(r => jobKey(r.job) ?? r.job));
    rows.push(...oneShotSends().filter(j => !counted.has(j.job)));
  }
  const times = rows.map(r => new Date(r.at).getTime());
  const sends = { sends: times.filter(t => t >= Date.parse(since)).length, ever: times.length, last: times.length ? Math.max(...times) : null };
  const replies = (await tx.query(`select count(*)::int as n from replies r
    where r.received_at >= $2 and coalesce(r.outcome, '') not in ('bounce','unsubscribe') and (
      exists (select 1 from leads i where ${OF('i')} and i.deleted_at is null and (i.id = r.item_id or i.account_id = r.account_id))
      or ($3::text is not null and r.channel = $3
          and exists (select 1 from accounts ro where ro.id = r.account_id and ro.created_at >= $2)
          and not exists (select 1 from leads o where o.id = r.item_id or o.account_id = r.account_id)))`,
    [hunt, since, replyChannel ?? null])).rows[0];
  const calls = (await tx.query(`select count(*)::int as n from leads i
    where ${OF('i')} and i.deleted_at is null and (
      (i.reply_status in ('booked','won') and i.updated_at >= $2)
      or exists (select 1 from replies r where (r.item_id = i.id or r.account_id = i.account_id) and r.outcome in ('booked','hired') and r.received_at >= $2))`,
    [hunt, since])).rows[0];
  return { hunt, since, sends: sends.sends, everSent: sends.ever, lastSentAt: sends.last ? new Date(sends.last).toISOString() : null,
    replies: replies.n, calls: calls.n };
}
