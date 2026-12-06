-- The one-shot engine's store (fleet#2022 / fleet#2097; the owner cards 12-01 "One Postgres", "Delete all legacy", "Chip + per version").
-- Contract: research_notes/oneshot_engine_1201/design-db-addendum.md. One Postgres: the job record that was state/jobs/*.json lives here.
-- Written by oneshot/engine/store.py (OS-user peer auth: upwork, architect, eagle), read by Eagle Eye. Status is never stored: oneshot_review_view derives it.
-- Every write to jobs, stages, versions, fact checks, reviews and sends also inserts an `events` row (trigger oneshot_emit), so the existing
-- events -> pg_notify('eagle_events') -> SSE path pushes it to the page with no new push system.

create table oneshot_jobs (
  slug          text primary key,
  workspace_id  uuid not null references workspaces(id),
  kind          text not null check (kind in ('upwork','founder')),
  job_key       text,                                   -- the Upwork job id (~02...) or the founder post url: hunt_items.external_id
  hunt_id       uuid references hunt_items(id),
  variant_id    text,
  mvp_type      text,
  posted_at     timestamptz,
  ready_at      timestamptz,
  stopped_at    timestamptz,
  stop_reason   text,
  doc           jsonb not null,                         -- the whole job record (what save_job wrote), minus the VSL-mode overlay
  rev           bigint not null default 1,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index oneshot_jobs_hunt on oneshot_jobs (hunt_id) where hunt_id is not null;
create index oneshot_jobs_key on oneshot_jobs (job_key);
create index oneshot_jobs_kind on oneshot_jobs (kind, posted_at desc);

-- One row per stage run: replaces oneshot_clock (fleet DB, Upwork only) and the `t` stamps. started_at <= ended_at is a table rule, so a negative duration can never be stored.
create table oneshot_stages (
  job_slug      text not null references oneshot_jobs(slug) on delete cascade,
  attempt       int  not null default 1,
  stage         text not null,
  started_at    timestamptz,
  ended_at      timestamptz,
  status        text not null default 'done' check (status in ('running','done','failed')),
  host          text,                                   -- the box that ran it (ra, nova, ...)
  compute       text,                                   -- the remote compute provider (modal, daytona, e2b), else null for local work
  model         text,
  tokens        bigint,
  usd           numeric(10,5),
  kit_refs      jsonb not null default '[]',
  artifact_uri  text,
  detail        jsonb not null default '{}',
  primary key (job_slug, attempt, stage),
  check (started_at is null or ended_at is null or ended_at >= started_at)
);
create index oneshot_stages_recent on oneshot_stages (ended_at desc);

create table oneshot_versions (
  job_slug      text not null references oneshot_jobs(slug) on delete cascade,
  n             int  not null,
  mp4_uri       text,
  script_uri    text,
  variant_id    text,                                   -- the catalogue row this version was rendered with (an Iterate may change the look)
  look          text,
  rendered_at   timestamptz,
  note          text,                                   -- the owner's note on this version
  note_by       text,
  noted_at      timestamptz,
  primary key (job_slug, n)
);

create table oneshot_fact_checks (
  id            uuid primary key default uuidv7(),
  job_slug      text not null references oneshot_jobs(slug) on delete cascade,
  version_n     int  not null default 0,               -- 0 = the job as a whole
  check_name    text not null,
  pass          boolean not null,
  detail        jsonb not null default '{}',
  at            timestamptz not null default now(),
  unique (job_slug, version_n, check_name)
);

create table oneshot_reviews (                          -- append-only: what the owner (or a rule) pressed
  id            uuid primary key default uuidv7(),
  job_slug      text not null references oneshot_jobs(slug) on delete cascade,
  action        text not null check (action in ('send','iterate','stop','hold')),
  by            text not null,
  text          text,
  version_n     int,
  at            timestamptz not null default now()
);
create index oneshot_reviews_job on oneshot_reviews (job_slug, at);

create table oneshot_sends (
  id            uuid primary key default uuidv7(),
  job_slug      text not null references oneshot_jobs(slug) on delete cascade,
  channel       text not null check (channel in ('upwork','email')),
  version_n     int,
  result        text not null check (result in ('sent','refused','failed')),
  detail        jsonb not null default '{}',
  at            timestamptz not null default now()
);
create unique index oneshot_sends_once on oneshot_sends (job_slug) where result = 'sent';   -- a double press is one send

create table variants (                                 -- synced from oneshot/variants/catalog.yaml at deploy (oneshot/engine/sync_variants.py); the YAML stays the source
  id            text primary key,
  name          text,
  status        text,
  family        text,
  renderer      text,
  frozen        boolean not null default false,
  doc           jsonb not null,
  synced_at     timestamptz not null default now()
);

create table variant_assignments (                      -- the A/B arm per job (replaces state/variant-ab.json)
  job_slug      text primary key references oneshot_jobs(slug) on delete cascade,
  variant_id    text not null,
  arm           text,
  chosen_by     text,
  rev           int not null default 1,
  at            timestamptz not null default now()
);

create table oneshot_queue (                            -- replaces state/job-queue/*.json, on-job.json and the flock files
  key           text primary key,                       -- the post's external id
  payload       jsonb not null,
  queued_at     timestamptz not null default now(),
  claimed_by    text,
  claimed_until timestamptz,
  attempts      int not null default 0,
  done_at       timestamptz
);
create index oneshot_queue_open on oneshot_queue (queued_at) where done_at is null;

-- Derived status. found -> building -> ready -> sent | stopped. Never a column.
create view oneshot_review_view with (security_invoker = true) as
select j.slug, j.workspace_id, j.kind, j.hunt_id, j.job_key, j.posted_at,
  case
    when j.stopped_at is not null then 'stopped'
    when exists (select 1 from oneshot_sends s where s.job_slug = j.slug and s.result = 'sent') then 'sent'
    when lv.n is not null and lv.rendered_at is not null
         and not exists (select 1 from oneshot_fact_checks f where f.job_slug = j.slug and f.version_n = lv.n and not f.pass)
         and not coalesce((select r.action = 'iterate' and r.at > lv.rendered_at from oneshot_reviews r where r.job_slug = j.slug order by r.at desc limit 1), false) then 'ready'
    when lv.n is not null or exists (select 1 from oneshot_stages g where g.job_slug = j.slug) then 'building'
    else 'found'
  end as status,
  case when lv.n is not null then lv.rendered_at end as ready_at,
  lv.n as latest_version_n,
  coalesce(lv.variant_id, j.variant_id) as latest_variant_id,
  (select count(*) from oneshot_versions v where v.job_slug = j.slug)::int as versions,
  (select max(s.at) from oneshot_sends s where s.job_slug = j.slug and s.result = 'sent') as sent_at,
  j.stopped_at, j.stop_reason
from oneshot_jobs j
left join lateral (select v.* from oneshot_versions v where v.job_slug = j.slug order by v.n desc limit 1) lv on true;

-- Push: every write also inserts an events row (the existing trigger events_notify then does pg_notify -> SSE).
create function oneshot_emit() returns trigger language plpgsql security definer set search_path = public as $$
declare slug text; j oneshot_jobs; extra jsonb := '{}';
begin
  if tg_table_name = 'oneshot_jobs' then
    slug := new.slug;
    if tg_op = 'UPDATE' and old.ready_at is not distinct from new.ready_at and old.stopped_at is not distinct from new.stopped_at
       and old.variant_id is not distinct from new.variant_id and old.hunt_id is not distinct from new.hunt_id then
      return null;                                      -- a save that changed only the record body is no event
    end if;
    j := new;
  else
    slug := new.job_slug;
    select * into j from oneshot_jobs where oneshot_jobs.slug = new.job_slug;
    if tg_table_name = 'oneshot_stages' then
      if tg_op = 'UPDATE' and old.status is not distinct from new.status and old.ended_at is not distinct from new.ended_at then return null; end if;
      extra := jsonb_build_object('stage', new.stage, 'attempt', new.attempt, 'status', new.status);
    elsif tg_table_name = 'oneshot_versions' then
      extra := jsonb_build_object('n', new.n, 'variant_id', new.variant_id);
    end if;
  end if;
  insert into events (workspace_id, item_id, type, actor, data)
  values (j.workspace_id, j.hunt_id, 'oneshot.' || replace(tg_table_name, 'oneshot_', '') || '.' || lower(tg_op),
          '{"source":"oneshot-store"}', jsonb_build_object('slug', slug) || extra);
  return null;
end $$;

do $$ declare t text; begin
  foreach t in array array['oneshot_jobs','oneshot_stages','oneshot_versions','oneshot_fact_checks','oneshot_reviews','oneshot_sends'] loop
    execute format('create trigger %I_emit after insert or update on %I for each row execute function oneshot_emit()', t, t);
  end loop;
end $$;

-- Access. eagle_app reads by workspace (Eagle Eye); the pipeline's OS users (peer auth) write; the owner does everything.
do $$ declare t text; w text; wr text[] := '{}'; begin
  foreach w in array array['upwork','architect','eagle'] loop
    if exists (select 1 from pg_roles where rolname = w) then wr := wr || w; end if;
  end loop;
  foreach t in array array['oneshot_jobs','oneshot_stages','oneshot_versions','oneshot_fact_checks','oneshot_reviews','oneshot_sends','variants','variant_assignments','oneshot_queue'] loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format('create policy owner_all on %I to eagleeye_owner using (true) with check (true)', t);
    execute format('grant select on %I to eagle_app', t);
    if t in ('oneshot_jobs') then
      execute format($p$create policy ws_isolation on %I to eagle_app using (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid)$p$, t);
    elsif t in ('variants','oneshot_queue') then
      execute format('create policy read_all on %I for select to eagle_app using (true)', t);
    else
      execute format('create policy read_all on %I for select to eagle_app using (true)', t);
    end if;
    if array_length(wr, 1) > 0 then
      execute format('create policy writers on %I to %s using (true) with check (true)', t, array_to_string(wr, ','));
      execute format('grant select, insert, update, delete on %I to %s', t, array_to_string(wr, ','));
    end if;
  end loop;
  if array_length(wr, 1) > 0 then
    execute format('grant select on oneshot_review_view to %s', array_to_string(wr, ','));
  end if;
  grant select on oneshot_review_view to eagle_app;
end $$;
