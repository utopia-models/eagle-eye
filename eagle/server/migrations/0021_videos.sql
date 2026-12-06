-- Videos (fleet#6125): one row per video a tenant makes (VSL role-family videos, weekly shorts, reels). Generic and tenant-keyed;
-- the tenant's video agent writes through POST /rest/videos, the one Eagle Eye UI reads GET /api/videos (the Videos tab).
create table videos (
  id           uuid primary key default uuidv7(),
  workspace_id uuid not null references workspaces(id),
  key          text not null,                 -- natural key (the Drive file id or a slug); same key = same row
  title        text not null,
  family       text not null check (family in ('vsl','weekly_short','reel')),
  role_family  text,                          -- the VSL role family (solutions architect, data engineer, ...) when family = vsl
  status       text not null default 'script_ready' check (status in ('script_ready','recorded','edited','published')),
  script_url   text,
  drive_url    text,
  published_url text,
  used_in      jsonb not null default '[]',   -- [{"kind":"application|outreach","jobId":"J-1001","label":"Acme, Solutions Architect","url":null}]
  views        integer not null default 0,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create unique index videos_key_uq on videos (workspace_id, key);

create trigger videos_updated before update on videos for each row execute function touch_updated_at();
alter table videos enable row level security;
alter table videos force row level security;
create policy ws_isolation on videos to eagle_app
  using (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid)
  with check (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);
create policy owner_all on videos to eagleeye_owner using (true) with check (true);
grant select, insert, update on videos to eagle_app;
