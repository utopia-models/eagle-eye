-- ONE-SHOT UPGRADE (the owner 12-03 09:40Z: "a system to upgrade one shots based on external research and on demand feedback"; 12-02 00:13Z: versions with revert).
-- variant_feedback: on-demand feedback typed in Eagle Eye, stored against a variant version. variant_research: the outside-research feed (oneshot/variants/research_feed.py).
-- Idempotent (if not exists): the table is also created by hand the first time, then the drizzle run finds it.
create table if not exists variant_feedback (
  id         bigserial primary key,
  variant_id text not null,
  version    int,
  note       text not null check (length(trim(note)) > 0),
  by         text not null default 'owner',
  at         timestamptz not null default now()
);
create index if not exists variant_feedback_variant on variant_feedback (variant_id, version);
create table if not exists variant_research (
  id         bigserial primary key,
  kit_id     text not null unique,
  title      text not null,
  finding    text,
  url        text,
  query      text,
  at         timestamptz not null default now()
);
do $$ declare w text; wr text[] := '{}'; t text; begin
  foreach w in array array['upwork','architect','eagle','vsl'] loop
    if exists (select 1 from pg_roles where rolname = w) then wr := wr || w; end if;
  end loop;
  foreach t in array array['variant_feedback','variant_research'] loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    if not exists (select 1 from pg_policies where tablename = t and policyname = 'owner_all') then
      execute format('create policy owner_all on %I to eagleeye_owner using (true) with check (true)', t);
    end if;
    if array_length(wr, 1) > 0 and not exists (select 1 from pg_policies where tablename = t and policyname = 'writers') then
      execute format('create policy writers on %I to %s using (true) with check (true)', t, array_to_string(wr, ','));
      execute format('grant select, insert, update, delete on %I to %s', t, array_to_string(wr, ','));
    end if;
    if exists (select 1 from pg_roles where rolname = 'eagle_app') then
      execute format('grant select on %I to eagle_app', t);
      if not exists (select 1 from pg_policies where tablename = t and policyname = 'read_all') then
        execute format('create policy read_all on %I for select to eagle_app using (true)', t);
      end if;
    end if;
  end loop;
  execute 'grant usage, select on sequence variant_feedback_id_seq, variant_research_id_seq to ' || coalesce(nullif(array_to_string(wr, ','), ''), 'eagleeye_owner');
end $$;
