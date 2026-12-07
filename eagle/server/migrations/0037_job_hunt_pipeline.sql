-- JOB HUNT pipeline (the owner cards 12-03, the owner funnel doc; UTO-6316). ONE row per company + role the owner is after,
-- whatever lane reached it: the named-person lane first (founder one-shots, named hiring managers, LinkedIn), job boards as background volume.
-- Stages are the card's: Target -> Applied/Reached -> Replied -> Screen booked -> Interviewing -> Offer -> Paid; Closed.
-- Rows are deals (0027) in pipeline 'job_hunt', so the Roosts pursuit block and deal_rows count them with no copy. Every sender's log and
-- every ATS mail (Greenhouse / Lever / Ashby confirmations and rejections, talent@ / recruiting@) is a deal_events row; the deal's stage is
-- the furthest stage any of its events reached, except Closed, which an event sets and a later forward event (a new reply) clears.
-- Writer: eagle/jobhunt/job_hunt.py (ingest-mail, event, book). Reader: GET /api/jobhunt (eagle/ui/server.py) -> the Job hunt tab.
-- Rollback: git revert of this PR's squash commit, then: drop table deal_events; alter table deals drop column ext_key, drop column lane,
--   drop column role, drop column role_url, drop column contact, drop column last_event_at; delete from deals where pipeline='job_hunt';
--   delete from pipeline_stages where pipeline='job_hunt'; delete from pipelines where key='job_hunt'.
insert into pipelines values ('job_hunt', 'Job hunt', 5) on conflict (key) do nothing;
insert into pipeline_stages (pipeline, stage, label, position, terminal) values
  ('job_hunt','target','Target',1,null), ('job_hunt','reached','Applied / Reached',2,null), ('job_hunt','replied','Replied',3,null),
  ('job_hunt','screen_booked','Screen booked',4,null), ('job_hunt','interviewing','Interviewing',5,null), ('job_hunt','offer','Offer',6,null),
  ('job_hunt','paid','Paid',7,'won'), ('job_hunt','closed','Closed',8,'lost')
on conflict do nothing;

alter table deals add column ext_key text;            -- the natural key: company slug + role slug (job_hunt.py key())
alter table deals add column lane text check (lane in ('named_person','job_board'));
alter table deals add column role text;
alter table deals add column role_url text;
alter table deals add column contact text;            -- the named person (name <email>) when the lane is named_person
alter table deals add column last_event_at timestamptz;
create unique index deals_ext_key_idx on deals (workspace_id, pipeline, ext_key) where ext_key is not null and deleted_at is null;

create table deal_events (
  id            uuid primary key default uuidv7(),
  workspace_id  uuid not null references workspaces(id),
  deal_id       uuid not null references deals(id),
  at            timestamptz not null,
  stage         text not null,
  kind          text not null,                        -- confirmation, rejection, reply, sent, booking, ... (the sender's word)
  source        text not null,                        -- ats-mail:<address>, founder, cold_apps, linkedin, booking ...
  ref           text not null,                        -- the source's own id (gmail message id, outbox row, booking uid): one event once
  note          text,
  created_at    timestamptz not null default now(),
  unique (workspace_id, source, ref)
);
create index deal_events_deal_idx on deal_events (deal_id, at);

do $$ declare t text; begin
  foreach t in array array['deal_events'] loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format($p$create policy ws_isolation on %I to eagle_app using (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid) with check (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid)$p$, t);
    execute format('create policy owner_all on %I to eagleeye_owner using (true) with check (true)', t);
    execute format('grant select, insert, update on %I to eagle_app', t);
  end loop;
end $$;
