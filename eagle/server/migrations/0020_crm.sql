-- Job-search CRM inside Eagle Eye (fleet#6125; generic and tenant-keyed, no tenant specifics here).
--   * people (existing table) gains the CRM columns: classification, close_friend (false until the tenant marks it), likely_close, message counts.
--   * hunt_items gains job_id: ONE identity per job (the application, its job post and its hiring-manager rows share it); everything is tied to it.
--   * outreach: one row per message to a person for a job (referral ask, LinkedIn connect/DM, cold email). job_id is NOT NULL.
--   * inbound: every reply (email, LinkedIn, text) as a row the tenant's agent reads (handled=false) and drives.
alter table people
  add column classification   text check (classification in ('recruiter','hiring_manager','classmate','other')),
  add column close_friend     boolean not null default false,
  add column likely_close     boolean not null default false,
  add column close_asked_at   timestamptz,
  add column connected_on     date,
  add column email_status     text check (email_status in ('guessed','verified','bounced')),
  add column source           text,
  add column msgs_in          integer not null default 0,
  add column msgs_out         integer not null default 0,
  add column last_message_at  timestamptz;
create index people_crm_idx on people (workspace_id, classification) where classification is not null and deleted_at is null;
create index people_linkedin_idx on people (workspace_id, lower(linkedin_url)) where linkedin_url is not null;

create sequence job_id_seq start 1001;
alter table hunt_items add column job_id text;
create unique index hunt_items_job_id_uq on hunt_items (workspace_id, hunt_type, job_id) where job_id is not null;
-- existing tenant rows (application / job / manager) get their JOB ID; rows with the same natural key share one
with keys as (select distinct workspace_id, external_id from hunt_items
              where hunt_type in ('job_post','hiring_manager','application')
                and workspace_id in (select workspace_id from hunt_items where hunt_type = 'application')),
     ids as (select workspace_id, external_id, 'J-' || nextval('job_id_seq') as job_id from keys)
update hunt_items h set job_id = ids.job_id from ids
where h.workspace_id = ids.workspace_id and h.external_id = ids.external_id and h.hunt_type in ('job_post','hiring_manager','application');

create table outreach (
  id           uuid primary key default uuidv7(),
  workspace_id uuid not null references workspaces(id),
  job_id       text not null,
  person_id    uuid references people(id),
  kind         text not null check (kind in ('referral_ask','connect','dm','cold_email','dm_followup','email_followup')),
  channel      text not null check (channel in ('linkedin','email','sms','other')),
  subject      text,
  message      text,
  status       text not null default 'queued' check (status in ('queued','sent','skipped','failed','replied','interview','closed')),
  note         text,                      -- why skipped / failed
  due_at       timestamptz,               -- when the cadence says to send it (null: after the connect is accepted)
  sent_at      timestamptz,
  interview_at timestamptz,
  prep         text,
  provider_id  text,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create unique index outreach_plan_uq on outreach (workspace_id, job_id, person_id, kind) where person_id is not null;
create unique index outreach_provider_uq on outreach (workspace_id, channel, provider_id) where provider_id is not null;
create index outreach_job_idx on outreach (workspace_id, job_id);

create table inbound (
  id           uuid primary key default uuidv7(),
  workspace_id uuid not null references workspaces(id),
  job_id       text,                      -- null only while nothing could be matched; the agent assigns it
  person_id    uuid references people(id),
  outreach_id  uuid references outreach(id),
  channel      text not null check (channel in ('email','linkedin','sms','other')),
  sender       text,                      -- address / handle when the person is not in people
  body         text not null,
  received_at  timestamptz not null,
  status       text not null default 'new' check (status in ('new','interview','offer','rejected','other')),
  handled      boolean not null default false,
  handled_at   timestamptz,
  handled_by   text,
  note         text,
  interview_at timestamptz,
  prep         text,
  provider_id  text,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create unique index inbound_provider_uq on inbound (workspace_id, channel, provider_id) where provider_id is not null;
create index inbound_open_idx on inbound (workspace_id, received_at) where handled = false;
create index inbound_job_idx on inbound (workspace_id, job_id);

do $$ declare t text; begin
  foreach t in array array['outreach','inbound'] loop
    execute format('create trigger %I_updated before update on %I for each row execute function touch_updated_at()', t, t);
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format($p$create policy ws_isolation on %I to eagle_app
                    using (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid)
                    with check (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid)$p$, t);
    execute format('create policy owner_all on %I to eagleeye_owner using (true) with check (true)', t);
    execute format('grant select, insert, update on %I to eagle_app', t);
  end loop;
end $$;
grant usage on sequence job_id_seq to eagle_app;
