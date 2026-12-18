-- UTO-10904: (made idempotent and valid on a fresh database in the hunt-types PR 1: the column grant was written `grant update on t (cols)`, a syntax error, so a fresh database could never migrate; the live database already has these columns and skips this file)
-- UTO-10904: ONE Hunt schema for all types (research Greenhouse/HubSpot models, adapters per lane, migrate Eagle Eye)
-- Design: single hunt_items table with unified fields + per-type adapters
-- 5 lanes: upwork, founder, cold_apps, sprint, investor
-- Regional = market tag (paused); funding = source for sprint

-- ============ Add unified fields to hunt_items ============
-- source: where the hunt came from (upwork, ats, cold, funding, investor, manual, linkedin, etc.)
alter table hunt_items add column if not exists source text not null default 'manual'
  check (source in ('upwork', 'ats', 'cold', 'funding', 'investor', 'manual', 'linkedin', 'greenhouse', 'lever', 'wwr'));

-- stop_reason: why the hunt stopped / is held (single source of truth)
alter table hunt_items add column if not exists stop_reason text
  check (stop_reason is null or stop_reason in (
    'filled',        -- role filled, no longer hiring
    'closed',        -- position closed
    'held',          -- holds: investor sends are held, sprint on hold
    'stopped',       -- explicitly stopped
    'declined',      -- declined by client
    'out_of_scope',  -- no one-shot answers this post
    'egypt',         -- market tag (paused)
    'in_progress'    -- still in progress
  ));

-- sends: counter of how many sends have gone out for this hunt
alter table hunt_items add column if not exists sends integer not null default 0;

-- kit_refs: references to VSL kits / assets (JSONB for flexibility)
alter table hunt_items add column if not exists kit_refs jsonb not null default '[]';

-- video: reference to the primary VSL / video for this hunt
alter table hunt_items add column if not exists video text;

-- job_id: the source's own job id (Upwork ~0..., ATS candidate id, investor deal id, etc.)
alter table hunt_items add column if not exists job_id text;

-- lane: the pipeline lane (upwork, founder, cold_apps, sprint, investor)
alter table hunt_items add column if not exists lane text not null default 'founder'
  check (lane in ('upwork', 'founder', 'cold_apps', 'sprint', 'investor'));

-- ============ Create indexes for new columns ============
create index if not exists hunt_items_lane_idx on hunt_items (workspace_id, lane) where deleted_at is null;
create index if not exists hunt_items_source_idx on hunt_items (workspace_id, source) where deleted_at is null;
create index if not exists hunt_items_job_id_idx on hunt_items (workspace_id, job_id) where job_id is not null and deleted_at is null;
create index if not exists hunt_items_sends_idx on hunt_items (workspace_id, sends) where deleted_at is null;
create index if not exists hunt_items_stop_reason_idx on hunt_items (workspace_id, stop_reason) where stop_reason is not null and deleted_at is null;

-- ============ Migrate existing rows to new unified schema ============
-- upwork rows -> lane=upwork, source=upwork
update hunt_items i
set lane = 'upwork',
    source = 'upwork'
where i.hunt_type = 'upwork' and i.source = 'manual';

-- founder rows -> lane=founder, source=ats or manual
update hunt_items i
set lane = 'founder',
    source = case
      when i.details ? 'application' then 'ats'
      else 'manual'
    end
where i.hunt_type = 'founder' and i.source = 'manual';

-- cold_apps rows -> lane=cold_apps, source=ats
update hunt_items i
set lane = 'cold_apps',
    source = 'ats'
where i.hunt_type = 'cold_apps' and i.source = 'manual';

-- sprint rows -> lane=sprint, source=funding
update hunt_items i
set lane = 'sprint',
    source = 'funding'
where i.hunt_type = 'sprint' and i.source = 'manual';

-- investor rows -> lane=investor, source=investor
update hunt_items i
set lane = 'investor',
    source = 'investor'
where i.hunt_type = 'investor' and i.source = 'manual';

-- ============ Update feed_rows view to include new unified fields ============
-- UTO-11135: keep feed_rows' live columns (0009: subtype, hunt_label, one_shot_system; 0005: first send = a SENT touch) and
-- append the unified fields, so create or replace is enough (no drop). job_id already existed (0020_crm), hence `if not exists`.
create or replace view feed_rows with (security_invoker = true) as
select i.id, i.workspace_id, i.hunt_type, t.icon as hunt_icon, i.target, i.signal,
       i.signal_at, i.found_at, ft.first_sent_at,
       round(extract(epoch from (i.found_at - i.signal_at)) / 60.0, 1)     as find_lag_minutes,
       round(extract(epoch from (ft.first_sent_at - i.signal_at)) / 60.0, 1) as speed_to_lead_minutes,
       os.status as one_shot_status, i.stage, i.vsl_stage, i.reply_status, i.fit,
       i.backend_agent, i.frontend_agent, i.details, i.updated_at, i.subtype, t.label as hunt_label, i.one_shot_system,
       i.source, i.stop_reason, i.sends, i.kit_refs, i.video, i.job_id, i.lane
from hunt_items i
join hunt_types t on t.id = i.hunt_type_id
left join lateral (select min(x.sent_at) as first_sent_at from touches x where x.item_id = i.id and x.status = 'sent') ft on true
left join lateral (select status from one_shots o where o.item_id = i.id and o.deleted_at is null
                   order by o.id desc limit 1) os on true
where i.deleted_at is null and i.stage not in ('roosted','passed');

-- the view was dropped and re-created, so its grants go with it: give them back (the live database kept them; a fresh one did not and the feed read failed on permission)
do $$ declare r text; begin
  foreach r in array array['eagle_app','fleetops','nova_eagleeye','upwork'] loop
    if exists (select 1 from pg_roles where rolname = r) then execute format('grant select on feed_rows to %I', r); end if;
  end loop;
end $$;

-- ============ Update hunt_summary view if it exists ============
drop view if exists hunt_summary;
create view hunt_summary with (security_invoker = true) as
select i.id, i.workspace_id, i.hunt_type, i.lane, i.source, i.job_id,
       i.stop_reason, i.sends,
       (select count(*) from touches t where t.item_id = i.id and t.status = 'sent') as sent_count,
       (select json_agg(json_build_object(
         'at', e.at, 'stage', e.stage, 'kind', e.kind, 'source', e.source, 'note', e.note
       )) from deal_events e where e.deal_id = d.id) as timeline
from hunt_items i
left join deals d on d.id = i.id
where i.deleted_at is null;

-- ============ Row-Level Security for new columns ============
-- RLS already enabled for hunt_items, new columns inherit security
-- Grant update on new columns to eagle_app for adapters
grant update (source, stop_reason, sends, kit_refs, video, job_id, lane) on hunt_items to eagle_app;