-- Connect Google (the owner card 12-19 ~19:30 Cairo, "Build Connect Google"): one connected Google mailbox per workspace, asked for as a SEPARATE,
-- incremental consent after sign-in (sign-in stays openid/email/profile). The refresh token is sealed with AES-256-GCM (secrets.ts seal, the
-- workspace's EAGLE_SECRETS_KEY) and never shown again; the sync worker (src/google_connect.ts) pulls replies into Accounts and the send door
-- sends approved touches through this mailbox.
-- Prior art: Google OAuth incremental authorization https://developers.google.com/identity/protocols/oauth2/web-server#incrementalAuth | copy;
-- HubSpot "Connect your inbox" / Attio "Connect Gmail" (mailbox connection separate from sign-in, one row per connected mailbox) | copy.
-- Verify: verify/0097. Revert: revert/0097.
SET LOCAL lock_timeout = '20s';
-- the reply's thread (Gmail threadId): the column the owner's database already has (replies_link_touch matches touches.thread_id by it), missing
-- from a database made by the migrations alone (self-host, tests); added here so a fresh install matches.
alter table replies add column if not exists thread_id text;
create table if not exists google_connections (
  workspace_id   uuid primary key references workspaces(id),
  connected_by   text not null,                 -- the signed-in Eagle Eye user who clicked Connect Google
  google_email   text not null,                 -- the mailbox (users.getProfile emailAddress)
  scopes         text[] not null default '{}',  -- what Google granted (granular consent can drop some)
  ciphertext     bytea not null, iv bytea not null, tag bytea not null,   -- the sealed refresh token
  history_id     text,                          -- Gmail users.history cursor (partial sync)
  last_sync_at   timestamptz,
  last_error     text,
  replies_synced integer not null default 0,
  connected_at   timestamptz not null default now()
);
alter table google_connections enable row level security;
alter table google_connections force row level security;
do $$ begin
  if not exists (select 1 from pg_policies where tablename = 'google_connections' and policyname = 'ws_isolation') then
    create policy ws_isolation on google_connections to eagle_app
      using (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid)
      with check (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);
    create policy owner_all on google_connections to eagleeye_owner using (true) with check (true);
  end if;
  grant select, insert, update, delete on google_connections to eagle_app;
end $$;
