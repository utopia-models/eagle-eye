-- UTO-12691 (the owner's cards 12-10 ~20:25 Cairo): 3 emails + 2 LinkedIn touches over 7 days, stop on reply across lanes,
-- one A/B table (245 a side), reach as many contacts as the sender limits allow. Changes, each with its reason:
--   * stop on reply reaches the PERSON and the COMPANY: 0057 stopped the lead and items of the same person, and the company only
--     for person-less items. the owner: a reply "stops every pending touch for that person and company in every lane". A company counts
--     only when it has a domain: hunt_items_company_first (0056) makes name-only companies from Upwork job titles, and two jobs with
--     the same title are not one company (0057's person-less company clause matched them: a reply on one Upwork job cancelled the
--     queued touches of every other job with the same title; it now needs a real company too).
--   * lead_replies(ws, item): THE one reader of "did this lead reply" (replies by item, by roost, by person, by company). The
--     follow-up planner, the send-time stop rule and the A/B outcome all read it, so they cannot disagree again (River and Touchmark:
--     the reply was filed under the roost and one reader did not look there).
--   * ab_assignments: ONE table of demo variants. Arm demo|plain, 245 a side (decided), assigned at random at the first touch by
--     ab_arm(); the first sent touch is linked by a trigger; the outcome (positive, booked) is read from lead_replies(). ab_results is
--     the one reader; it replaces the three Upwork counts that disagreed (proposal_tracker 82, touches 97, copy-ab.sqlite 118).
--   * send_limits + send_slots_left(): per-mailbox / per-account caps copied from Smartlead's daily sending limits
--     (https://www.smartlead.ai/faq/daily-sending-limits: 25-30 per warmed mailbox per day) and HeyReach (LinkedIn 15-25/day,
--     200/week; we use 15 and 70). Counted from touches (sent in the last 24 h / 7 d), so there is no second ledger.

create or replace function company_is_real(p_company uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from companies c where c.id = p_company and c.domain is not null and c.deleted_at is null)
$$;

-- same signature as 0057 (the replies trigger and the follow-up planner call it); widened to the company
create or replace function lead_item_ids(p_ws uuid, p_item uuid, p_account uuid) returns setof uuid
language sql stable security definer set search_path = public as $$
  with seed as (
    select i.person_id, i.company_id, i.account_id from hunt_items i where i.id = p_item and i.workspace_id = p_ws
    union all
    select r.person_id, r.company_id, r.id from accounts r where r.id = p_account and r.workspace_id = p_ws
  ), person_company as (   -- a person's own company counts too (the reply came from someone who works there)
    select p.company_id from people p, seed s where p.id = s.person_id and p.company_id is not null
  )
  select distinct i.id from hunt_items i, seed s
   where i.workspace_id = p_ws and i.deleted_at is null
     and (i.id = p_item
          or (s.account_id is not null and i.account_id = s.account_id)
          or (s.person_id is not null and i.person_id = s.person_id)
          or (s.company_id is not null and i.company_id = s.company_id and company_is_real(s.company_id))
          or (i.company_id in (select company_id from person_company) and company_is_real(i.company_id)))
$$;

-- every non-bounce reply that belongs to this lead: on the lead's items, on its roost, on a roost of the same person, or of the same
-- (real) company. A bounce is not a reply.
create or replace function lead_replies(p_ws uuid, p_item uuid) returns setof replies
language sql stable security definer set search_path = public as $$
  with i as materialized (select * from hunt_items where id = p_item and workspace_id = p_ws),
       ids as materialized (select lead_item_ids(p_ws, p_item, (select account_id from i)) as id),   -- once, not once per reply row
       accts as materialized (select rr.id from accounts rr, i where rr.workspace_id = p_ws
                              and (rr.id = i.account_id
                                   or (rr.person_id is not null and rr.person_id = i.person_id)
                                   or (rr.company_id = i.company_id and company_is_real(i.company_id))
                                   or (rr.person_id in (select pp.id from people pp where pp.company_id = i.company_id) and company_is_real(i.company_id))))
  select p.* from replies p, i
   where p.workspace_id = p_ws and p.outcome is distinct from 'bounce'
     and (p.item_id in (select id from ids) or p.account_id in (select id from accts))
$$;
grant execute on function lead_replies(uuid, uuid) to eagle_app;
grant execute on function lead_item_ids(uuid, uuid, uuid) to eagle_app;

-- the reply trigger (0057) cancels by lead_item_ids, now widened; the roost path also reaches the company's other items.
create or replace function cancel_queued_on_reply() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(new.outcome, '') = 'bounce' then return null; end if;
  update touches t set status = 'cancelled',
         details = coalesce(t.details, '{}'::jsonb) || jsonb_build_object('reason', 'reply received (' || coalesce(new.outcome, 'unclassified') || ')', 'reply', new.id)
   where t.workspace_id = new.workspace_id and t.status in ('queued', 'drafted')
     and (t.item_id in (select lead_item_ids(new.workspace_id, new.item_id, new.account_id))
          or t.account_id = new.account_id
          or t.item_id in (select i.id from hunt_items i, accounts r
                            where r.id = new.account_id and i.workspace_id = new.workspace_id and i.deleted_at is null
                              and r.company_id is not null and i.company_id = r.company_id and company_is_real(r.company_id)));
  return null;
end $$;

-- one-time backfill on the widened lead: queued touches whose person or company already replied
-- Only touches whose item shares an id (itself, person, company, account) with something that replied can match, so the exact test
-- (lead_replies, one scan of hunt_items per call) runs on those few instead of every queued touch: the unfiltered form ran 6 h on
-- Ra's 30k items and held the migration (and every eagle-server restart behind it) on 12-11.
with rel as (
  select p.item_id, p.account_id, coalesce(i.person_id, r.person_id) as person_id, coalesce(i.company_id, r.company_id) as company_id
    from replies p left join hunt_items i on i.id = p.item_id left join accounts r on r.id = p.account_id
), rel_company as (
  select company_id from rel where company_id is not null
  union select pp.company_id from people pp where pp.id in (select person_id from rel) and pp.company_id is not null
), cand as (
  select t.id, t.workspace_id, t.item_id from touches t join hunt_items i on i.id = t.item_id
   where t.status in ('queued', 'drafted') and t.item_id is not null
     and (i.id in (select item_id from rel) or i.account_id in (select account_id from rel) or i.person_id in (select person_id from rel)
          or i.company_id in (select company_id from rel_company) or i.company_id in (select pp.company_id from people pp where pp.id in (select person_id from rel)))
)
update touches t set status = 'cancelled',
       details = coalesce(t.details, '{}'::jsonb) || jsonb_build_object('reason', 'reply received (backfill 0058: same person or company)')
  from cand c
 where t.id = c.id and exists (select 1 from lead_replies(c.workspace_id, c.item_id));

-- ---------- A/B: one table of demo variants ----------
create table ab_assignments (
  id             uuid primary key default uuidv7(),
  workspace_id   uuid not null references workspaces(id),
  experiment     text not null,                                   -- e.g. 'demo-1210'
  item_id        uuid not null references hunt_items(id),
  arm            text not null check (arm in ('demo', 'plain')),
  per_arm        int  not null default 245 check (per_arm > 0),   -- decided 12-10: 245 a side (80% power, 3% vs 9%)
  assigned_at    timestamptz not null default now(),
  first_touch_id uuid references touches(id),
  first_sent_at  timestamptz,
  unique (workspace_id, experiment, item_id)
);
create index ab_assignments_arm on ab_assignments (workspace_id, experiment, arm);

alter table ab_assignments enable row level security;
alter table ab_assignments force row level security;
create policy ws_isolation on ab_assignments to eagle_app
  using (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid)
  with check (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);
create policy owner_all on ab_assignments to eagleeye_owner using (true) with check (true);
grant select, insert, update on ab_assignments to eagle_app;

-- The arm for a lead, assigned once at random at its first touch. Idempotent: a lead keeps its arm. Only arms under per_arm are
-- drawn; when both sides hold per_arm the experiment is full and the answer is null (the sender uses its default, unassigned).
-- The lead's company is the unit: a second contact at an assigned company gets the same arm, so one company never sees both.
create or replace function ab_arm(p_ws uuid, p_experiment text, p_item uuid, p_per_arm int default 245) returns text
language plpgsql set search_path = public as $$
declare a text; arms_open text[];
begin
  perform pg_advisory_xact_lock(hashtextextended(p_ws::text || ':ab:' || p_experiment, 0));
  select arm into a from ab_assignments where workspace_id = p_ws and experiment = p_experiment and item_id = p_item;
  if a is not null then return a; end if;
  if exists (select 1 from touches t where t.item_id = p_item and t.status = 'sent') then return null; end if;  -- first touch already went: not a fresh unit
  select x.arm into a from ab_assignments x join hunt_items j on j.id = x.item_id, hunt_items i
   where i.id = p_item and x.workspace_id = p_ws and x.experiment = p_experiment
     and i.company_id is not null and j.company_id = i.company_id and company_is_real(i.company_id) limit 1;
  if a is null then
    select array_agg(arm) into arms_open from (values ('demo'), ('plain')) v(arm)
     where (select count(*) from ab_assignments x where x.workspace_id = p_ws and x.experiment = p_experiment and x.arm = v.arm) < p_per_arm;
    if arms_open is null then return null; end if;
    a := arms_open[1 + floor(random() * array_length(arms_open, 1))::int];
  end if;
  insert into ab_assignments (workspace_id, experiment, item_id, arm, per_arm) values (p_ws, p_experiment, p_item, a, p_per_arm);
  return a;
end $$;
grant execute on function ab_arm(uuid, text, uuid, int) to eagle_app;

-- the first SENT touch of an assigned lead is its exposure
create or replace function ab_link_first_touch() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update ab_assignments a set first_touch_id = new.id, first_sent_at = coalesce(new.sent_at, now())
   where a.item_id = new.item_id and a.workspace_id = new.workspace_id and a.first_touch_id is null;
  return null;
end $$;
create trigger touches_ab_first after insert or update of status on touches
  for each row when (new.status = 'sent' and new.item_id is not null) execute function ab_link_first_touch();

-- THE reader: per experiment and arm, assigned / sent / replied / positive / booked, outcome from lead_replies().
create or replace view ab_results with (security_invoker = true) as
select a.workspace_id, a.experiment, a.arm, max(a.per_arm) as per_arm,
       count(*)::int                                              as assigned,
       count(a.first_touch_id)::int                               as sent,
       count(*) filter (where r.n > 0)::int                       as replied,
       count(*) filter (where r.positive > 0)::int                as positive,
       count(*) filter (where r.booked > 0)::int                  as booked,
       (count(*) >= max(a.per_arm))                               as is_full
  from ab_assignments a
  left join lateral (select count(*) as n,
                            count(*) filter (where lr.outcome = 'positive') as positive,
                            count(*) filter (where lr.outcome in ('booked', 'hired')) as booked
                       from lead_replies(a.workspace_id, a.item_id) lr where lr.received_at >= coalesce(a.first_sent_at, a.assigned_at)) r on true
 group by a.workspace_id, a.experiment, a.arm;
grant select on ab_results to eagle_app;

-- ---------- send limits (per mailbox / per account), counted from touches ----------
create table send_limits (
  workspace_id uuid not null references workspaces(id),
  channel      text not null check (channel in ('email', 'linkedin', 'upwork')),
  per_day      int  not null check (per_day >= 0),   -- per sender (mailbox / account)
  per_week     int  check (per_week >= 0),
  senders      int  not null default 1 check (senders >= 1),
  source       text not null,                        -- where the number comes from
  primary key (workspace_id, channel)
);
alter table send_limits enable row level security;
alter table send_limits force row level security;
create policy ws_isolation on send_limits to eagle_app
  using (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid)
  with check (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);
create policy owner_all on send_limits to eagleeye_owner using (true) with check (true);
grant select on send_limits to eagle_app;

-- defaults for every workspace (new ones get them from the seed trigger below)
create or replace function send_limits_default(p_ws uuid) returns void language sql security definer set search_path = public as $$
  insert into send_limits (workspace_id, channel, per_day, per_week, senders, source) values
    (p_ws, 'email',    25, null, 1, 'Smartlead daily sending limits: 25-30 per warmed mailbox per day (smartlead.ai/faq/daily-sending-limits)'),
    (p_ws, 'linkedin', 15, 70,   1, 'HeyReach: 25/day default, 200/week, advises never above 30; plan leads-1210 uses 15/day, 70/week')
  on conflict do nothing
$$;
select send_limits_default(id) from workspaces;
create or replace function workspaces_send_limits() returns trigger language plpgsql security definer set search_path = public as $$
begin perform send_limits_default(new.id); return null; end $$;
create trigger workspaces_send_limits after insert on workspaces for each row execute function workspaces_send_limits();

-- slots left now on a channel: cap (per_day x senders) minus touches sent in the last 24 h, and the weekly cap the same way.
-- null = no limit row (unlimited, e.g. upwork where Connects are the budget).
create or replace function send_slots_left(p_ws uuid, p_channel text, p_now timestamptz default now()) returns int
language sql stable security definer set search_path = public as $$
  select least(l.per_day * l.senders - (select count(*) from touches t where t.workspace_id = p_ws and t.channel = p_channel
                                          and t.status = 'sent' and t.sent_at > p_now - interval '24 hours' and t.sent_at <= p_now),
               coalesce(l.per_week * l.senders - (select count(*) from touches t where t.workspace_id = p_ws and t.channel = p_channel
                                          and t.status = 'sent' and t.sent_at > p_now - interval '7 days' and t.sent_at <= p_now), 2147483647))::int
    from send_limits l where l.workspace_id = p_ws and l.channel = p_channel
$$;
grant execute on function send_slots_left(uuid, text, timestamptz) to eagle_app;

-- the 11-21 day-14 follow-up is outside the 7-day cadence: queued ones are cancelled, the planner no longer creates them
update touches set status = 'cancelled',
       details = coalesce(details, '{}'::jsonb) || '{"reason":"superseded: the cadence is 3 emails + 2 LinkedIn over 7 days (the owner cards 12-10)"}'::jsonb
 where status = 'queued' and channel = 'email' and step = 'fu_3';
