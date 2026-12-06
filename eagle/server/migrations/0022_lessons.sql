-- Lessons (T-005026, REFLEXION): one row per miss of an Upwork attempt, keyed by the lever that missed. The next attempt's generator for that
-- lever reads the latest rows into its prompt (oneshot/upwork/lessons.py). Misses: no_reply (sent N days ago, no reply: lever letter when the
-- proposal was never viewed, vsl when it was viewed and not answered), vsl_rejected (the VSL reviewer failed the render: lever vsl) and
-- send_failed (the send errored: lever send). Written by the upwork pipeline (user upwork, peer auth); idempotent, because the rows were
-- live before this migration first ran.
create table if not exists lessons (
  id          uuid primary key default uuidv7(),
  lever       text not null check (lever in ('letter','vsl','send')),
  miss        text not null check (miss in ('no_reply','vsl_rejected','send_failed')),
  job_key     text not null,                  -- the job's slug
  attempt     text not null,                  -- what missed: the send time, the judged mp4's sha256, the failed send's time
  lesson      text not null check (length(trim(lesson)) > 0),
  evidence    jsonb not null default '{}',
  created_at  timestamptz not null default now()
);
create unique index if not exists lessons_one_per_miss on lessons (lever, miss, job_key, attempt);
create index if not exists lessons_lever_latest on lessons (lever, created_at desc);
grant select on lessons to eagle_app;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'upwork') then
    grant usage on schema public to upwork;   -- public is not PUBLIC-usable here; usage alone reaches only what is granted
    grant select, insert on lessons to upwork;
  end if;
end $$;
