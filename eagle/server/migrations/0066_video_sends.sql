-- UTO-13607 (the owner 12-11 13:57 Cairo: "Every video sent to an account is logged with channel + sent time and has view tracking
-- (plays, watch %, last viewed), shown on the account page"). Copied from Loom / Vidyard per-viewer analytics
-- (https://support.loom.com/hc/en-us/articles/360002208317): one row per send, and per viewer session the plays, the furthest
-- watch milestone and the last time it was viewed.
--   video_sends  every video sent to an account: the account (its Twenty person id, the ACCOUNTS One ID, or an accounts row id as
--                text), the video, the channel, the sent time and the link. Written by POST /rest/videoSends (the backfill
--                oneshot/clients/video_log_backfill.py and every sender). Same (account, link, channel, sent_at) = same row.
--   video_views  every watch beacon of a public viewer page (utopiamodels.ai/v/<slug>/e), per session id: the raw store the
--                account page reads plays / watch % / last viewed from. Recorded for ANY page whose slug is a viewers row or a
--                logged send (before this, a beacon for a client page with no viewers row answered 404 and was parked in R2).
create table video_sends (
  id           uuid primary key default uuidv7(),
  workspace_id uuid not null references workspaces(id),
  account_ref  text not null,                 -- Twenty person id (ACCOUNTS One ID) or accounts.id; the account page asks with both
  account_name text,
  video_key    text,                          -- videos.key when the video is a videos row
  title        text not null,
  slug         text,                          -- the public page slug (utopiamodels.ai/v/<slug>/); null when the link is not a tracked page
  url          text,                          -- the link as sent; null only for a send whose link was never recorded (says so on the page)
  channel      text not null check (channel in ('email','sms','upwork','linkedin','x','whatsapp','call','other')),
  sent_at      timestamptz not null,
  source       text not null,                 -- where the send was found: sender name, 'fleet.message', 'gmail', 'manual'
  source_ref   text,                          -- the message id / thread / Gmail id it was read from
  note         text,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create unique index video_sends_uq on video_sends (workspace_id, account_ref, (coalesce(url, title)), channel, sent_at);
create index video_sends_slug on video_sends (slug) where slug is not null;
create trigger video_sends_updated before update on video_sends for each row execute function touch_updated_at();
alter table video_sends enable row level security;
alter table video_sends force row level security;
create policy ws_isolation on video_sends to eagle_app
  using (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid)
  with check (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);
create policy owner_all on video_sends to eagleeye_owner using (true) with check (true);
grant select, insert, update on video_sends to eagle_app;

create table video_views (
  id           uuid primary key default uuidv7(),
  workspace_id uuid not null references workspaces(id),
  slug         text not null,
  sid          text not null,                 -- the viewer session (sessionStorage id on the page): one viewer
  e            text not null check (e in ('view','play','progress')),
  pct          smallint check (pct in (0,25,50,75,100)),
  watched_s    numeric,
  channel      text,                          -- ?c=<channel> of the link that was opened
  at           timestamptz not null default now()
);
create unique index video_views_once on video_views (slug, sid, e, (coalesce(pct, -1)));
create index video_views_slug on video_views (slug, at);
alter table video_views enable row level security;
alter table video_views force row level security;
create policy ws_isolation on video_views to eagle_app
  using (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid)
  with check (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);
create policy owner_all on video_views to eagleeye_owner using (true) with check (true);
grant select, insert on video_views to eagle_app;
