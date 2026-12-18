-- UTO-10904 phase 2, PR 2 (docs/features/hunt-types.md sections 4.3, 4.4, 5): the version columns on the hunt row, the event columns, the sprint fold and the backfill.
-- Idempotent: every statement can run twice and the second run changes nothing (updates are `where ... is null`, inserts are `on conflict do nothing`).
-- Backups first (the 0038 pattern): hunt_items_bak_0050 (every row this file changes the type of or removes), hunt_types_bak_0050 (all types).
-- Rollback (the version columns and events are additive; only the type moves need undoing; drop the guard trigger FIRST, it refuses a version on a type that has none):
--   drop trigger hunt_items_versions_guard on hunt_items;
--   update hunt_items h set hunt_type = b.hunt_type, hunt_type_id = b.hunt_type_id, lane = b.lane, source = b.source, details = b.details, deleted_at = b.deleted_at from hunt_items_bak_0050 b where b.id = h.id;
--   update hunt_types t set deleted_at = b.deleted_at from hunt_types_bak_0050 b where b.id = t.id;
--   delete from deal_events where source in ('oneshot_versions', 'hunt_items.vsl_stage') and class = 'supplemental';
--   alter table hunt_items drop column build_version, drop column video_version;   (tested on a copy of the live database 12-09: counts return to the before table)
-- Deviation from the design doc, read from the live database 12-09: deal_events.deal_id references `deals`, and no deal has a hunt_item_id (0 of 1213), so "deal_id equals hunt_items.id"
-- does not hold. Events about a hunt carry their own hunt_item_id (deal_id is nullable); the unique (workspace_id, source, ref) still makes every writer idempotent.
-- Not done here: a check constraint on hunt_types.key (a tenant workspace names its own types); the enum is type_versions.hunt_type's check and hunt_types.ts TYPE_KEYS.

create table if not exists hunt_items_bak_0050 as select * from hunt_items where hunt_type in ('sprint', 'calls');
create table if not exists hunt_types_bak_0050 as select * from hunt_types;
alter table hunt_items_bak_0050 enable row level security; alter table hunt_types_bak_0050 enable row level security;   -- owner reads, no app role does

-- ---- 4.3 the version columns on the hunt row, stamped when a build is made / a video is rendered, never rewritten
alter table hunt_items add column if not exists build_version int;
alter table hunt_items add column if not exists video_version int;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'hunt_items_versions_check') then
    alter table hunt_items add constraint hunt_items_versions_check check ((build_version is null or build_version >= 0) and (video_version is null or video_version >= 0));
  end if;
end $$;
-- a version a hunt names must exist in the registry for its own type (a composite FK is not possible: kind sits between type and version in the key)
create or replace function hunt_items_versions_guard() returns trigger language plpgsql as $$
begin
  if new.build_version is not null and not exists (select 1 from type_versions v where v.hunt_type = new.hunt_type and v.kind = 'build' and v.version = new.build_version) then
    raise exception 'hunt % has build_version % but type % has no such build version', new.id, new.build_version, new.hunt_type;
  end if;
  if new.video_version is not null and not exists (select 1 from type_versions v where v.hunt_type = new.hunt_type and v.kind = 'video' and v.version = new.video_version) then
    raise exception 'hunt % has video_version % but type % has no such video version', new.id, new.video_version, new.hunt_type;
  end if;
  return new;
end $$;
drop trigger if exists hunt_items_versions_guard on hunt_items;
create trigger hunt_items_versions_guard before insert or update of build_version, video_version, hunt_type on hunt_items for each row execute function hunt_items_versions_guard();
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'eagle_app') then
    grant insert (build_version, video_version), update (build_version, video_version) on hunt_items to eagle_app;
  end if;
end $$;

-- ---- 4.4 events: one row per fact, class core or supplemental. deal_events keeps its old rows as class core with event null (readers tolerate an event name they do not know).
alter table deal_events add column if not exists event text;
alter table deal_events add column if not exists class text not null default 'core';
alter table deal_events add column if not exists payload jsonb not null default '{}';
alter table deal_events add column if not exists hunt_item_id uuid references hunt_items(id);
alter table deal_events alter column deal_id drop not null;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'deal_events_class_check') then
    alter table deal_events add constraint deal_events_class_check check (class in ('core', 'supplemental'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'deal_events_subject_check') then
    alter table deal_events add constraint deal_events_subject_check check (deal_id is not null or hunt_item_id is not null);
  end if;
end $$;
create index if not exists deal_events_hunt_idx on deal_events (hunt_item_id, at) where hunt_item_id is not null;

-- the ambiguous rows of section 5.5 (the application_timing rows with the retired keys job_post and egypt_jobs live in applications.db, outside Postgres: not listed here): listed here, left null, assigned by Eagle (docs/hunt-types/migration-0050-ambiguous.tsv is this table dumped)
create table if not exists hunt_migration_0050_ambiguous (
  kind text not null, ref text not null, reason text not null, detail jsonb not null default '{}',
  primary key (kind, ref, reason)
);
alter table hunt_migration_0050_ambiguous enable row level security;

-- the touch trigger would stamp updated_at on every backfilled row and move rows in the feed: off for the backfill, on again at the end
alter table hunt_items disable trigger hunt_items_updated;

-- ---- 5.1 type: sprint folds into founder with source = funding; calls leaves the hunt tables (a call transcript is not a hunt)
update hunt_items h set hunt_type = 'founder', hunt_type_id = f.id, lane = 'founder', source = 'funding',
       details = h.details || jsonb_build_object('legacy_hunt_type', 'sprint')
  from hunt_types f where h.hunt_type = 'sprint' and f.workspace_id = h.workspace_id and f.key = 'founder' and f.deleted_at is null;
insert into hunt_migration_0050_ambiguous (kind, ref, reason, detail)
select 'hunt', h.id::text, 'sprint_folded_into_founder', jsonb_build_object('external_id', h.external_id, 'source', 'funding')
  from hunt_items h where h.details->>'legacy_hunt_type' = 'sprint' on conflict do nothing;
insert into hunt_migration_0050_ambiguous (kind, ref, reason, detail)
select 'hunt', h.id::text, 'calls_removed_from_hunts', jsonb_build_object('external_id', h.external_id, 'target', h.target)
  from hunt_items h where h.hunt_type = 'calls' and h.deleted_at is null on conflict do nothing;
update hunt_items set deleted_at = now(), details = details || jsonb_build_object('legacy_hunt_type', 'calls') where hunt_type = 'calls' and deleted_at is null;
update hunt_types set deleted_at = now() where key in ('sprint', 'calls') and deleted_at is null;

-- ---- 5.2 build version: evidence is the job record, not one_shot_system. 0 = legacy.
update hunt_items h set build_version = 0
 where h.build_version is null and h.deleted_at is null and h.hunt_type in ('upwork', 'founder')
   and exists (select 1 from oneshot_jobs j where j.hunt_id = h.id and (j.ready_at is not null or j.doc->'t'->>'ready' is not null));
-- an application that went out is the build of a founder or cold_apps hunt (the resume arm goes to the build changelog, not to a column)
update hunt_items h set build_version = 0
 where h.build_version is null and h.deleted_at is null and h.hunt_type in ('founder', 'cold_apps')
   and (h.details->'application'->>'state' = 'submitted' or h.details->'application'->>'submitted' = 'true');

-- ---- 5.3 video version: every render and every video stage maps to video_version 0 of the hunt's own type. A script is not a video.
update hunt_items h set video_version = 0
 where h.video_version is null and h.deleted_at is null and h.hunt_type in ('upwork', 'founder')
   and exists (select 1 from oneshot_jobs j join oneshot_versions v on v.job_slug = j.slug where j.hunt_id = h.id);
update hunt_items h set video_version = 0
 where h.video_version is null and h.deleted_at is null and h.hunt_type in ('upwork', 'founder') and h.vsl_stage in ('recorded', 'rendered', 'sent', 'watched');

alter table hunt_items enable trigger hunt_items_updated;

-- every render becomes a supplemental video.rendered event on its hunt; the old variant rides in the payload (nothing branches on it)
insert into deal_events (workspace_id, deal_id, hunt_item_id, at, stage, kind, source, ref, event, class, payload)
select h.workspace_id, null, h.id, coalesce(v.rendered_at, h.created_at), 'video', 'video.rendered', 'oneshot_versions', 'render:' || v.job_slug || '#' || v.n,
       'video.rendered', 'supplemental',
       jsonb_build_object('build_version', h.build_version, 'video_version', 0,
         'legacy_variant', jsonb_build_object('variant_id', v.variant_id, 'variant_version', v.variant_version, 'look', v.look, 'n', v.n,
           'note', case when v.variant_id is null then 'variant unknown' when v.variant_version is null then 'variant version unknown' end))
  from oneshot_versions v join oneshot_jobs j on j.slug = v.job_slug join hunt_items h on h.id = j.hunt_id
 where h.deleted_at is null and h.hunt_type in ('upwork', 'founder')
on conflict (workspace_id, source, ref) do nothing;
-- a hunt whose video stage reached sent / watched: video.sent (and video.opened). The time is the row's last update (the stage carried none): payload.at_approx says so.
insert into deal_events (workspace_id, deal_id, hunt_item_id, at, stage, kind, source, ref, event, class, payload)
select h.workspace_id, null, h.id, h.updated_at, 'video', 'video.sent', 'hunt_items.vsl_stage', 'vsl_stage:' || h.id || ':sent', 'video.sent', 'supplemental',
       jsonb_build_object('build_version', h.build_version, 'video_version', 0, 'at_approx', true)
  from hunt_items h where h.deleted_at is null and h.hunt_type in ('upwork', 'founder') and h.vsl_stage in ('sent', 'watched')
on conflict (workspace_id, source, ref) do nothing;
insert into deal_events (workspace_id, deal_id, hunt_item_id, at, stage, kind, source, ref, event, class, payload)
select h.workspace_id, null, h.id, h.updated_at, 'video', 'video.opened', 'hunt_items.vsl_stage', 'vsl_stage:' || h.id || ':opened', 'video.opened', 'supplemental',
       jsonb_build_object('build_version', h.build_version, 'video_version', 0, 'at_approx', true)
  from hunt_items h where h.deleted_at is null and h.hunt_type in ('upwork', 'founder') and h.vsl_stage = 'watched'
on conflict (workspace_id, source, ref) do nothing;

-- ---- 5.5 ambiguous rows, listed and left as they are
insert into hunt_migration_0050_ambiguous (kind, ref, reason, detail)
select 'job', j.slug, 'upwork_job_on_cold_apps_hunt', jsonb_build_object('hunt_id', j.hunt_id, 'ready', j.ready_at is not null or j.doc->'t'->>'ready' is not null)
  from oneshot_jobs j join hunt_items h on h.id = j.hunt_id where j.kind = 'upwork' and h.hunt_type = 'cold_apps' on conflict do nothing;
insert into hunt_migration_0050_ambiguous (kind, ref, reason, detail)
select 'job', j.slug, 'job_without_hunt_row', jsonb_build_object('kind', j.kind, 'ready', j.ready_at is not null or j.doc->'t'->>'ready' is not null,
         'renders', (select count(*) from oneshot_versions v where v.job_slug = j.slug))
  from oneshot_jobs j where j.hunt_id is null or not exists (select 1 from hunt_items h where h.id = j.hunt_id) on conflict do nothing;
insert into hunt_migration_0050_ambiguous (kind, ref, reason, detail)
select 'hunt', h.id::text, 'video_stage_without_render', jsonb_build_object('vsl_stage', h.vsl_stage, 'hunt_type', h.hunt_type)
  from hunt_items h where h.deleted_at is null and h.hunt_type in ('upwork', 'founder') and h.vsl_stage in ('recorded', 'rendered', 'sent', 'watched')
   and not exists (select 1 from oneshot_jobs j join oneshot_versions v on v.job_slug = j.slug where j.hunt_id = h.id) on conflict do nothing;
insert into hunt_migration_0050_ambiguous (kind, ref, reason, detail)
select 'hunt', h.id::text, 'render_but_video_stage_none', jsonb_build_object('hunt_type', h.hunt_type)
  from hunt_items h where h.deleted_at is null and h.vsl_stage = 'none'
   and exists (select 1 from oneshot_jobs j join oneshot_versions v on v.job_slug = j.slug where j.hunt_id = h.id) on conflict do nothing;
insert into hunt_migration_0050_ambiguous (kind, ref, reason, detail)
select 'render', v.job_slug || '#' || v.n, case when v.variant_id is null then 'render_variant_unknown' else 'render_variant_version_unknown' end,
       jsonb_build_object('variant_id', v.variant_id, 'look', v.look)
  from oneshot_versions v where v.variant_id is null or v.variant_version is null on conflict do nothing;
insert into hunt_migration_0050_ambiguous (kind, ref, reason, detail)
select 'render', v.job_slug || '#' || v.n, 'render_look_disagrees_with_variant', jsonb_build_object('variant_id', v.variant_id, 'look', v.look)
  from oneshot_versions v where v.variant_id = 'AUTO-ORB-3TAB' and v.look is not null and v.look <> 'orb' on conflict do nothing;
