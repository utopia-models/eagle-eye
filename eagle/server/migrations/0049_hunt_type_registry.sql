-- UTO-10904 phase 2, PR 1 (docs/features/hunt-types.md section 4.1, 4.2): the type registry and the per-type version registry.
-- Idempotent: every statement can run twice. Adds only; no row of hunt_items or deal_events is touched here (0050 does the backfill).
-- Rollback: drop table type_versions; drop type version_kind; alter table hunt_types drop column video_kind, drop column ladder; delete the 'roost' hunt_types rows.

-- ---- 4.1 the type: video_kind and the ladder (the core steps, in order) are data on hunt_types
alter table hunt_types add column if not exists video_kind text;
alter table hunt_types add column if not exists ladder text[] not null default '{}';
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'hunt_types_video_kind_check') then
    alter table hunt_types add constraint hunt_types_video_kind_check
      check (video_kind is null or video_kind in ('hunt_vsl_upwork','hunt_vsl_founder','hunt_vsl_cold_apps','roost_teardown'));
  end if;
end $$;

-- the fifth type, roost (a roost is not a hunt_items row; the type exists so the registry, the API and the changelog have one list of five): copy the upwork row's shape per workspace
insert into hunt_types (workspace_id, key, label, icon, version)
select u.workspace_id, 'roost', 'Roost', u.icon, u.version from hunt_types u
where u.key = 'upwork' and u.deleted_at is null
  and not exists (select 1 from hunt_types r where r.workspace_id = u.workspace_id and r.key = 'roost');

update hunt_types set
  video_kind = case key when 'upwork' then 'hunt_vsl_upwork' when 'founder' then 'hunt_vsl_founder' when 'cold_apps' then 'hunt_vsl_cold_apps'
                        when 'roost' then 'roost_teardown' else null end,
  ladder = case key
    when 'upwork'    then '{found,built,sent,viewed,replied,interview,hired,paid}'::text[]
    when 'founder'   then '{found,built,applied,sent,replied,interview,call,offer,hired}'::text[]
    when 'cold_apps' then '{found,applied,replied,interview,offer,hired}'::text[]
    when 'investor'  then '{found,qualified,sent,replied,call}'::text[]
    when 'roost'     then '{shipped,notice_sent,replied}'::text[]
    else ladder end
where key in ('upwork','founder','cold_apps','investor','roost')
  and (video_kind is distinct from case key when 'upwork' then 'hunt_vsl_upwork' when 'founder' then 'hunt_vsl_founder' when 'cold_apps' then 'hunt_vsl_cold_apps' when 'roost' then 'roost_teardown' else null end
       or ladder = '{}');

-- ---- 4.2 the version registry: one live version per (type, kind); a version is immutable once written (only status and its dates move)
do $$ begin
  if not exists (select 1 from pg_type where typname = 'version_kind') then create type version_kind as enum ('build', 'video'); end if;
end $$;
create table if not exists type_versions (
  hunt_type   text not null check (hunt_type in ('upwork','founder','cold_apps','investor','roost')),
  kind        version_kind not null,
  version     int  not null check (version >= 0),            -- 0 = legacy: everything made before versions existed
  status      text not null default 'draft' check (status in ('draft','live','retired','legacy')),
  spec_path   text not null,                                  -- repo path of the build spec or the video script spec
  changelog   text not null,                                  -- one line: what changed and why
  created_at  timestamptz not null default now(),
  created_by  text not null,
  live_at     timestamptz,
  retired_at  timestamptz,
  primary key (hunt_type, kind, version),
  check ((version = 0) = (status = 'legacy'))
);
create unique index if not exists type_versions_one_live on type_versions (hunt_type, kind) where status = 'live';

create or replace function type_versions_guard() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'type version %/%/% is history and is never deleted', old.hunt_type, old.kind, old.version;
  end if;
  if new.hunt_type is distinct from old.hunt_type or new.kind is distinct from old.kind or new.version is distinct from old.version
     or new.spec_path is distinct from old.spec_path or new.changelog is distinct from old.changelog
     or new.created_at is distinct from old.created_at or new.created_by is distinct from old.created_by then
    raise exception 'type version %/%/% is immutable: only status, live_at and retired_at move; a change is a new version', old.hunt_type, old.kind, old.version;
  end if;
  if new.status = 'live' and new.live_at is null then new.live_at := now(); end if;
  if new.status = 'retired' and new.retired_at is null then new.retired_at := now(); end if;
  return new;
end $$;
drop trigger if exists type_versions_guard on type_versions;
create trigger type_versions_guard before update or delete on type_versions for each row execute function type_versions_guard();

do $$ declare w text; wr text[] := '{}'; begin
  foreach w in array array['upwork','architect','eagle','vsl'] loop
    if exists (select 1 from pg_roles where rolname = w) then wr := wr || w; end if;
  end loop;
  alter table type_versions enable row level security;
  alter table type_versions force row level security;
  if not exists (select 1 from pg_policies where tablename = 'type_versions' and policyname = 'owner_all') then
    create policy owner_all on type_versions to eagleeye_owner using (true) with check (true);
  end if;
  if exists (select 1 from pg_roles where rolname = 'eagle_app') then
    grant select on type_versions to eagle_app;
    if not exists (select 1 from pg_policies where tablename = 'type_versions' and policyname = 'read_all') then
      create policy read_all on type_versions for select to eagle_app using (true);
    end if;
  end if;
  if array_length(wr, 1) > 0 then
    execute format('grant select, insert, update, delete on type_versions to %s', array_to_string(wr, ','));
    if not exists (select 1 from pg_policies where tablename = 'type_versions' and policyname = 'writers') then
      execute format('create policy writers on type_versions to %s using (true) with check (true)', array_to_string(wr, ','));
    end if;
  end if;
  foreach w in array array['fleetops','nova_eagleeye'] loop
    if exists (select 1 from pg_roles where rolname = w) then
      execute format('grant select on type_versions to %I', w);
      if not exists (select 1 from pg_policies where tablename = 'type_versions' and policyname = w || '_read') then
        execute format('create policy %I on type_versions for select to %I using (true)', w || '_read', w);
      end if;
    end if;
  end loop;
end $$;

-- ---- seed: v0 (legacy) for every build and video that exists today, v1 drafts for the types that get one. v1 specs are written in PR 7; the paths are where they go.
-- cold_apps carries a video kind but gets no video v1 until a send channel exists (the owner 12-09); investor has no video (research decides).
insert into type_versions (hunt_type, kind, version, status, spec_path, changelog, created_by) values
  ('upwork',    'build', 0, 'legacy', 'docs/features/hunt-types.md#52-build-version',  'Everything built before versions existed: the demo of the post''s task plus the proposal letter',            'eagle'),
  ('upwork',    'build', 1, 'draft',  'docs/hunt-types/upwork/build-v1.md',           'First build to the reviewed spec (written in PR 7)',                                                          'eagle'),
  ('upwork',    'video', 0, 'legacy', 'docs/features/hunt-types.md#53-video-version', 'Every render made before versions existed, whatever its old variant',                                       'eagle'),
  ('upwork',    'video', 1, 'draft',  'docs/hunt-types/upwork/video-v1.md',           'First Hunt VSL, Upwork to the reviewed script spec (written in PR 7)',                                        'eagle'),
  ('founder',   'build', 0, 'legacy', 'docs/features/hunt-types.md#52-build-version',  'Everything built before versions existed: the exemplar build, email 1 text and demo (sprint rows included)',  'eagle'),
  ('founder',   'build', 1, 'draft',  'docs/hunt-types/founder/build-v1.md',          'First build to the reviewed spec (written in PR 9)',                                                          'eagle'),
  ('founder',   'video', 0, 'legacy', 'docs/features/hunt-types.md#53-video-version', 'Every render made before versions existed, whatever its old variant',                                       'eagle'),
  ('founder',   'video', 1, 'draft',  'docs/hunt-types/founder/video-v1.md',          'First Hunt VSL, Founder to the reviewed script spec (written in PR 9)',                                       'eagle'),
  ('cold_apps', 'build', 0, 'legacy', 'docs/features/hunt-types.md#52-build-version',  'Everything applied before versions existed: master or tailored resume plus cover text',                       'eagle'),
  ('cold_apps', 'build', 1, 'draft',  'docs/hunt-types/cold_apps/build-v1.md',        'First application build to the reviewed spec (written in PR 9)',                                              'eagle'),
  ('cold_apps', 'video', 0, 'legacy', 'docs/features/hunt-types.md#53-video-version', 'Legacy renders, if any: a cold app has no message to attach a video to, so no v1 until a send channel exists', 'eagle'),
  ('investor',  'build', 0, 'legacy', 'docs/features/hunt-types.md#52-build-version',  'Path drafts made before versions existed; sends are held',                                                    'eagle'),
  ('investor',  'build', 1, 'draft',  'docs/hunt-types/investor/build-v1.md',         'First path draft to the reviewed spec (written in PR 9)',                                                     'eagle'),
  ('roost',     'build', 0, 'legacy', 'docs/features/hunt-types.md#51-type-mapping-and-live-counts', 'The client''s shipped system and the ship notice, before versions existed',                    'eagle'),
  ('roost',     'build', 1, 'draft',  'docs/hunt-types/roost/build-v1.md',            'First ship-notice build to the reviewed spec (written in PR 9)',                                              'eagle'),
  ('roost',     'video', 0, 'legacy', 'docs/features/hunt-types.md#53-video-version', 'Roost teardowns made before versions existed',                                                              'eagle'),
  ('roost',     'video', 1, 'draft',  'docs/hunt-types/roost/video-v1.md',            'First Roost Teardown to the reviewed script spec (written in PR 9)',                                          'eagle')
on conflict (hunt_type, kind, version) do nothing;
