-- UTO-13766 (Learning Hub v1): every Copy click a student makes on the hub (learn.utopiamodels.ai, the module copy blocks) is one
-- hub event on their Eagle Eye account. Copied from the watch beacon (0066 video_views): the page posts to its own Worker, which
-- forwards through Cloudflare Access to POST /api/learn/e; the student is the account id the hub link carried (?s=<Twenty person id>).
--   hub_events  one row per (account, session, module, block, event): the account page and the account timeline read it.
create table hub_events (
  id           uuid primary key default uuidv7(),
  workspace_id uuid not null references workspaces(id),
  account_ref  text not null,                 -- the student's Twenty person id (ACCOUNTS One ID, fleet#10690)
  e            text not null check (e in ('copy')),
  module       text not null,                 -- module slug (credentials, agents-24x7, ...) or 'course'
  block        text not null,                 -- the copy block: its step number, or the course lesson id
  agent        text,                          -- the agent switch at the time: claude-code | codex | opencode
  sid          text not null,                 -- the browser session (localStorage id on the hub)
  path         text,
  at           timestamptz not null default now()
);
create unique index hub_events_once on hub_events (workspace_id, account_ref, sid, e, module, block);
create index hub_events_account on hub_events (account_ref, at);
alter table hub_events enable row level security;
alter table hub_events force row level security;
create policy ws_isolation on hub_events to eagle_app
  using (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid)
  with check (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);
create policy owner_all on hub_events to eagleeye_owner using (true) with check (true);
grant select, insert on hub_events to eagle_app;
