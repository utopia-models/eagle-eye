-- Proposal tracker (the owner 11-30, "measure every send end to end"; hunt_response_and_close.md change 7).
-- One row per Upwork proposal SENT, one row per later event tied to it, and an "unmatched" list for events no proposal can claim.
-- Stage model copied from oneshot/upwork/copy_ab.py (proposal / proposal_event: viewed, replied, interview, hired), widened with
-- `paid` and `vsl_viewed`, and with a place for events that match nothing (the A/B table refused them by foreign key).
-- Rows are written (1) by the trigger on touches, the moment a send lands in Eagle Eye (every send path: upwork_send.py, the desk
-- observer, proposals.py), and (2) by eagle/replywatch/proposal_tracker.py, which backfills, enriches and attaches events.
-- Nothing here sends, edits or withdraws anything: it reads rows Eagle Eye already holds.
create table if not exists proposal_tracker (
  proposal_id    text primary key,                -- Upwork's proposal id (15+ digits)
  workspace_id   uuid not null references workspaces(id),
  item_id        uuid references hunt_items(id),
  touch_id       uuid references touches(id),
  job_key        text,                            -- Upwork job id, ~02...
  job_url        text,
  title          text,
  posted_at      timestamptz,                     -- job posted (upwork_jobs.posted_at)
  sent_at        timestamptz not null,
  minutes_post_to_send numeric(9,1),
  connects       integer,
  bid_usd        numeric(10,2),
  arm            text,                            -- T text | E generic VSL | F custom VSL | manual | ...
  sent_via       text,                            -- upwork_send.py | proposals.py | desk observer ...
  vsl_attached   boolean not null default false,  -- a video went with the proposal (video_attached fact, or arm E/F)
  vsl_file       text,
  one_shot       text,                            -- the one-shot demo it carried (hunt row's demo kind / one_shots row), else null
  letter_file    text,                            -- the letter text version: the drafts file the send stamped
  letter_text    text,                            -- the letter itself where the fleet still holds it (job record), else null
  proposals_band text,                            -- applicants when sent, where captured
  client_spend_usd numeric(12,2),
  ledger_ts      text,
  backfilled     boolean not null default false,
  source         jsonb not null default '{}',     -- where each field came from
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index if not exists proposal_tracker_item on proposal_tracker (item_id);
create index if not exists proposal_tracker_sent on proposal_tracker (sent_at desc);

create table if not exists proposal_tracker_event (
  id           uuid primary key default uuidv7(),
  proposal_id  text not null references proposal_tracker(proposal_id),
  kind         text not null check (kind in ('viewed','replied','interview','hired','paid','vsl_viewed')),
  at           timestamptz not null,
  source       text not null,                     -- reply-row | reply-mail | hunt-reply-status | viewer | desk | ...
  source_ref   text not null,                     -- the row or mail it came from: one source row makes at most one event
  detail       jsonb not null default '{}',
  created_at   timestamptz not null default now(),
  unique (source, source_ref, kind)
);
create index if not exists proposal_tracker_event_p on proposal_tracker_event (proposal_id, at desc);

create table if not exists proposal_tracker_unmatched (
  id           uuid primary key default uuidv7(),
  source       text not null,
  source_ref   text not null,
  kind         text not null,
  at           timestamptz,
  client       text,
  summary      text,
  reason       text not null,                     -- why no proposal could claim it
  tried        jsonb not null default '{}',
  proposal_id  text references proposal_tracker(proposal_id),   -- set when a later pass matches it
  created_at   timestamptz not null default now(),
  unique (source, source_ref, kind)
);

-- Build or refresh the tracker row for one sent Upwork touch. Idempotent; sent_at and the proof fields are never overwritten by a later
-- weaker read. SECURITY DEFINER so the trigger works for the app role under row-level security; any failure is a WARNING, never a
-- failed send fact.
create or replace function proposal_tracker_sync(p_touch uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  insert into proposal_tracker (proposal_id, workspace_id, item_id, touch_id, job_key, job_url, title, posted_at, sent_at, minutes_post_to_send,
                                connects, bid_usd, arm, sent_via, vsl_attached, vsl_file, one_shot, letter_file, proposals_band, client_spend_usd,
                                ledger_ts, source)
  select t.provider_id, t.workspace_id, t.item_id, t.id, i.external_id, coalesce(u.job_url, i.details->>'link'), coalesce(u.title, i.target),
         u.posted_at, t.sent_at,
         case when u.posted_at is null then null else round((extract(epoch from (t.sent_at - u.posted_at)) / 60)::numeric, 1) end,
         nullif(t.details->>'connects','')::int, nullif(t.details->>'bid_usd','')::numeric, t.details->>'arm', t.details->>'via',
         coalesce(t.details->>'arm' in ('E','F'), false) or exists (select 1 from events e where e.item_id = t.item_id and e.type = 'fact.applied' and e.data->>'kind' = 'video_attached'),
         (select e.data->'proof'->>'file' from events e where e.item_id = t.item_id and e.type = 'fact.applied' and e.data->>'kind' = 'video_attached' order by e.data->>'at' limit 1),
         coalesce(nullif(i.details->>'demo',''), (select o.kind from one_shots o where o.item_id = t.item_id and o.deleted_at is null order by o.created_at limit 1)),
         t.details->>'letter_file', u.proposals_band, u.client_spend_usd, t.details->>'ledger_ts',
         jsonb_build_object('send', 'touches+facts', 'posted_at', case when u.posted_at is null then null else 'upwork_jobs' end)
  from touches t
  join hunt_items i on i.id = t.item_id
  left join upwork_jobs u on u.item_id = i.id
  where t.id = p_touch and t.channel = 'upwork' and t.status = 'sent' and t.provider_id ~ '^[0-9]{15,}$'
    and coalesce(t.details->>'via','') <> 'test_facts_live'
  on conflict (proposal_id) do update set
    vsl_attached = proposal_tracker.vsl_attached or excluded.vsl_attached,
    vsl_file = coalesce(proposal_tracker.vsl_file, excluded.vsl_file),
    one_shot = coalesce(proposal_tracker.one_shot, excluded.one_shot),
    letter_file = coalesce(proposal_tracker.letter_file, excluded.letter_file),
    posted_at = coalesce(proposal_tracker.posted_at, excluded.posted_at),
    minutes_post_to_send = coalesce(proposal_tracker.minutes_post_to_send, excluded.minutes_post_to_send),
    proposals_band = coalesce(proposal_tracker.proposals_band, excluded.proposals_band),
    client_spend_usd = coalesce(proposal_tracker.client_spend_usd, excluded.client_spend_usd),
    updated_at = now();
exception when others then
  raise warning 'proposal_tracker_sync(%): %', p_touch, sqlerrm;
end $$;

create or replace function proposal_tracker_touch_trg() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform proposal_tracker_sync(new.id);
  return null;
end $$;

drop trigger if exists proposal_tracker_on_touch on touches;
create trigger proposal_tracker_on_touch after insert or update of status, provider_id on touches
  for each row when (new.channel = 'upwork' and new.status = 'sent' and new.provider_id is not null)
  execute function proposal_tracker_touch_trg();

grant select on proposal_tracker, proposal_tracker_event, proposal_tracker_unmatched to eagle_app;
grant execute on function proposal_tracker_sync(uuid) to eagle_app;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'architect') then
    grant select, insert, update on proposal_tracker, proposal_tracker_event, proposal_tracker_unmatched to architect;
    grant execute on function proposal_tracker_sync(uuid) to architect;
  end if;
  if exists (select 1 from pg_roles where rolname = 'nova_eagleeye') then
    grant select on proposal_tracker, proposal_tracker_event, proposal_tracker_unmatched to nova_eagleeye;
  end if;
end $$;
