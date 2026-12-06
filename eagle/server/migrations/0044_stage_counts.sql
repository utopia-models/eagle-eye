-- STAGE COUNTS WRITE-BACK (fleet#10557, EAGLE EYE epic #10553): the stage counts Eagle Eye shows are stored on the domain records
-- (one row per workspace x pipeline x stage), so every agent reads the same numbers from SQL as the screen reads from the API.
-- Written by writeBackStageCounts (src/roosts.ts) from deal_rows on every Roosts build and on POST /api/stage-counts/refresh.
-- Rollback: drop table stage_counts;
create table if not exists stage_counts (
  workspace_id uuid not null references workspaces(id),
  pipeline     text not null,
  stage        text not null,
  open_n       int  not null default 0,
  total_n      int  not null default 0,
  written_at   timestamptz not null default now(),
  primary key (workspace_id, pipeline, stage),
  foreign key (pipeline, stage) references pipeline_stages(pipeline, stage)
);
alter table stage_counts enable row level security;
alter table stage_counts force row level security;
create policy ws_isolation on stage_counts to eagle_app
  using (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid)
  with check (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);
create policy owner_all on stage_counts to eagleeye_owner using (true) with check (true);
grant select, insert, update, delete on stage_counts to eagle_app;
