-- Variant versioning (fleet#2022 step 29, the owner 12-01 ~20:10 ET "version control ... so that we can revert").
-- A VERSION of a variant is a frozen bundle (look/renderer, script system + sources, voice engine + settings, MVP kit + theme, diagram tool, intro clips, code commit).
-- Immutable once it has been live; any change is a new version. Several versions of one variant can be live side by side (route.py assigns among them);
-- revert = mark an earlier version live again. A `locked` (liked) version only changes on the owner's word, enforced by the trigger below as well as in versions.py.
create table variant_versions (
  variant_id   text not null,
  version      int  not null check (version >= 1),
  status       text not null default 'draft' check (status in ('draft','live','retired')),
  bundle       jsonb not null,
  code_commit  text,
  locked       boolean not null default false,
  note         text,
  created_by   text,
  created_at   timestamptz not null default now(),
  live_at      timestamptz,                      -- first time it went live: from then on bundle and code_commit never change
  changed_by   text,                             -- who made the last status/lock change
  changed_at   timestamptz not null default now(),
  primary key (variant_id, version)
);

create function variant_versions_guard() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'variant version %/% is history and is never deleted', old.variant_id, old.version;
  end if;
  if old.live_at is not null and (new.bundle is distinct from old.bundle or new.code_commit is distinct from old.code_commit) then
    raise exception 'variant version %/% has been live: it is immutable, make a new version', old.variant_id, old.version;
  end if;
  if new.status = 'live' and new.live_at is null then new.live_at := now(); end if;
  if old.locked and coalesce(new.changed_by, '') <> 'owner' and (new.status is distinct from old.status or new.locked is distinct from old.locked) then
    raise exception 'variant version %/% is locked (a look the owner liked): only the owner changes it', old.variant_id, old.version;
  end if;
  new.changed_at := now();
  return new;
end $$;
create trigger variant_versions_guard before update or delete on variant_versions for each row execute function variant_versions_guard();

-- The registry that replaces state/variant-ab.json and state/diagram-tool.json: one stable choice per job and kind
-- (kind: 'arm' = the auto A/B arm, 'diagram_tool', 'version:<variant id>' = the version a job got among the live ones).
create table variant_choices (
  slug   text not null,
  kind   text not null,
  value  text not null,
  at     timestamptz not null default now(),
  primary key (slug, kind)
);
create index variant_choices_kind_value on variant_choices (kind, value);

alter table oneshot_jobs        add column variant_version int;
alter table oneshot_versions    add column variant_version int;     -- the variant version this rendered video came from
alter table variant_assignments add column variant_version int;

-- Videos, sends, views and replies per variant version. SECURITY DEFINER: the writers cannot read proposal_tracker_event (row security by workspace).
create function variant_version_stats() returns table (variant_id text, version int, videos bigint, jobs bigint, sends bigint, views bigint, replies bigint)
language sql stable security definer set search_path = public as $$
  with v as (select variant_id, variant_version as version, count(*) as videos from oneshot_versions where variant_id is not null group by 1, 2),
  j as (select j.variant_id, j.variant_version as version, count(distinct j.slug) as jobs, count(distinct s.job_slug) as sends,
          count(distinct e.id) filter (where e.kind = 'vsl_viewed') as views,
          count(distinct e.id) filter (where e.kind in ('replied','interview','hired','paid')) as replies
        from oneshot_jobs j
        left join oneshot_sends s on s.job_slug = j.slug and s.result = 'sent'
        left join proposal_tracker_event e on e.proposal_id = s.detail->>'proposal_id'
        where j.variant_id is not null group by 1, 2)
  select coalesce(vv.variant_id, jj.variant_id), coalesce(vv.version, jj.version), coalesce(vv.videos, 0), coalesce(jj.jobs, 0), coalesce(jj.sends, 0),
         coalesce(jj.views, 0), coalesce(jj.replies, 0)
  from v vv full join j jj on vv.variant_id = jj.variant_id and vv.version is not distinct from jj.version
$$;

do $$ declare w text; wr text[] := '{}'; t text; begin
  foreach w in array array['upwork','architect','eagle','vsl'] loop
    if exists (select 1 from pg_roles where rolname = w) then wr := wr || w; end if;
  end loop;
  foreach t in array array['variant_versions','variant_choices'] loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format('create policy owner_all on %I to eagleeye_owner using (true) with check (true)', t);
    if exists (select 1 from pg_roles where rolname = 'eagle_app') then
      execute format('grant select on %I to eagle_app', t);
      execute format('create policy read_all on %I for select to eagle_app using (true)', t);
    end if;
    if array_length(wr, 1) > 0 then
      execute format('create policy writers on %I to %s using (true) with check (true)', t, array_to_string(wr, ','));
      execute format('grant select, insert, update, delete on %I to %s', t, array_to_string(wr, ','));
    end if;
  end loop;
  if array_length(wr, 1) > 0 then
    execute format('grant execute on function variant_version_stats() to %s', array_to_string(wr, ','));
  end if;
end $$;
