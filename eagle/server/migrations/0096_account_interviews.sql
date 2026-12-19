-- the owner 12-19 ~16:40 Cairo: "put the Patronus prep IN EAGLE EYE (the Patronus account / interview card), not a separate HTML page. Interview prep
-- should be preloaded in Eagle Eye for every interview from now on." One row per interview of an account: when, role, format and the venue's prep
-- pack (company, likely questions with his answers, his questions to ask) stored here as jsonb, so the account card shows a Prep section with
-- no link to another page. Written by eagle/ui/interview_prep.py (calendar sync attaches the pack; calendar_event_id makes it one row per event).
-- Prior art: Greenhouse interview kits (the kit rides on the interview record) https://support.greenhouse.io/hc/en-us/articles/115000187406 | copy.
-- Verify: verify/0096. Revert: revert/0096.
SET LOCAL lock_timeout = '20s';
create table if not exists account_interviews (
  id                uuid primary key default uuidv7(),
  workspace_id      uuid not null references workspaces(id),
  account_id        uuid references accounts(id),
  company           text not null,
  title             text,
  role              text,
  format            text,
  starts_at         timestamptz,
  calendar_event_id text,
  venue             text,
  prep              jsonb,
  source            text,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
create unique index if not exists account_interviews_event_uq on account_interviews (workspace_id, calendar_event_id) where calendar_event_id is not null;
create index if not exists account_interviews_account_idx on account_interviews (account_id, starts_at desc);
alter table account_interviews enable row level security;
alter table account_interviews force row level security;
do $$ begin
  if not exists (select 1 from pg_policies where tablename = 'account_interviews' and policyname = 'ws_isolation') then
    create policy ws_isolation on account_interviews to eagle_app
      using (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid)
      with check (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);
    create policy owner_all on account_interviews to eagleeye_owner using (true) with check (true);
  end if;
  grant select, insert, update on account_interviews to eagle_app;
end $$;
