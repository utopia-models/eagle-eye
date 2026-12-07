-- CRM model (the owner cards 12-02 ~05:15 ET, "Copy that"; research: HubSpot/Pipedrive/Affinity/Twenty, kit ids sales-hubspot-lifecycle-model, twenty).
-- ONE record per person with a RELATIONSHIP; money/process events are DEALS in PIPELINES; no stored copy of either.
--   relationship = roosts.kind (the person's durable record): client, owner, close_friend, prospect, investor, candidate.
--   (network, partner stay allowed: the tenant workspaces' job-search CRM writes them; the owner's workspace never does.)
--   "warm prospect" is now "prospect" (the owner: warm_prospect -> prospect); "friend" is not a relationship (close_friend only).
--   Hunts view = open deals + people whose only relationship is prospect. Roosts view = client, owner, close_friend. A person shows ONCE.
-- Rollback: git revert of this PR's squash commit, then: drop view deal_rows; drop table deals, pipeline_stages, pipelines;
--   update roosts set kind='warm_prospect' where kind='prospect' (and restore roosts_kind_check from 0024).
alter table roosts drop constraint if exists roosts_kind_check;
update roosts set kind = 'prospect' where kind = 'warm_prospect';
update roosts set kind = 'close_friend' where kind = 'friend';
alter table roosts add constraint roosts_kind_check
  check (kind in ('client','owner','close_friend','prospect','investor','candidate','network','partner'));
-- Transition for writers still on the old word (a deploy window): the old word is stored as the new one.
create function roosts_kind_normalize() returns trigger language plpgsql as $$
begin if new.kind = 'warm_prospect' then new.kind := 'prospect'; elsif new.kind = 'friend' then new.kind := 'close_friend'; end if; return new; end $$;
create trigger roosts_kind_normalize before insert or update of kind on roosts for each row execute function roosts_kind_normalize();

create table pipelines (key text primary key, label text not null, position smallint not null);
create table pipeline_stages (
  pipeline text not null references pipelines(key), stage text not null, label text not null, position smallint not null,
  terminal text check (terminal in ('won','lost')),   -- won/lost closes the deal
  primary key (pipeline, stage)
);
insert into pipelines values ('sales','Sales',1), ('jobs','Jobs',2), ('fundraising','Fundraising',3), ('recruiting','Recruiting',4);
insert into pipeline_stages (pipeline, stage, label, position, terminal) values
  ('sales','posted','Posted',1,null), ('sales','text_sent','Text sent',2,null), ('sales','vsl_sent','VSL sent',3,null), ('sales','replied','Replied',4,null),
  ('sales','proposal','Proposal',5,null), ('sales','won','Won',6,'won'), ('sales','lost','Lost',7,'lost'),
  ('jobs','found','Found',1,null), ('jobs','applied','Applied',2,null), ('jobs','replied','Replied',3,null), ('jobs','interview','Interview',4,null),
  ('jobs','offer','Offer',5,null), ('jobs','accepted','Accepted',6,'won'), ('jobs','rejected','Rejected',7,'lost'),
  ('fundraising','target','Target',1,null), ('fundraising','contacted','Contacted',2,null), ('fundraising','meeting','Meeting',3,null),
  ('fundraising','diligence','Diligence',4,null), ('fundraising','committed','Committed',5,'won'), ('fundraising','passed','Passed',6,'lost'),
  ('recruiting','sourced','Sourced',1,null), ('recruiting','screen','Screen',2,null), ('recruiting','interview','Interview',3,null),
  ('recruiting','offer','Offer',4,null), ('recruiting','hired','Hired',5,'won'), ('recruiting','rejected','Rejected',6,'lost');

create table deals (
  id            uuid primary key default uuidv7(),
  workspace_id  uuid not null references workspaces(id),
  pipeline      text not null,
  stage         text not null,
  person_id     uuid references people(id),
  company_id    uuid references companies(id),
  hunt_item_id  uuid references hunt_items(id),
  source        text,                       -- upwork, outbound, referral, inbound, linkedin ...
  title         text not null,
  amount_cents  bigint,
  opened_at     timestamptz not null default now(),
  closed_at     timestamptz,
  notes         text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  deleted_at    timestamptz,
  foreign key (pipeline, stage) references pipeline_stages(pipeline, stage),
  check (person_id is not null or company_id is not null or hunt_item_id is not null)   -- a deal may exist before the person is known
);
create index deals_open_idx on deals (workspace_id, pipeline) where closed_at is null and deleted_at is null;
create index deals_person_idx on deals (workspace_id, person_id) where deleted_at is null;
create trigger deals_updated before update on deals for each row execute function touch_updated_at();

-- every deal in one list: stored deals, plus the Upwork posts (Sales) and job posts / applications (Jobs) the hunt rows already are. No copy.
create view deal_rows with (security_invoker = true) as
select d.id, d.workspace_id, d.pipeline, d.stage, d.person_id, d.company_id, d.hunt_item_id, d.source, d.title, d.amount_cents, d.opened_at, d.closed_at,
       (d.closed_at is null) as open, 'deal'::text as origin
from deals d where d.deleted_at is null
union all
select i.id, i.workspace_id, case when i.hunt_type = 'upwork' then 'sales' else 'jobs' end,
       case when i.hunt_type = 'upwork'
            then case when i.reply_status = 'won' then 'won' when i.reply_status = 'lost' then 'lost' when i.reply_status in ('replied','booked') then 'replied'
                      when i.vsl_stage in ('sent','watched') then 'vsl_sent' when i.stage in ('sent','replied') then 'text_sent' else 'posted' end
            else case when i.reply_status = 'won' then 'accepted' when i.reply_status = 'lost' then 'rejected' when i.reply_status in ('replied','booked') then 'replied'
                      when i.stage in ('sent','replied') then 'applied' else 'found' end end,
       i.person_id, i.company_id, i.id, i.hunt_type, i.target, null::bigint, i.found_at, null::timestamptz,
       (i.reply_status not in ('won','lost')), 'hunt_item'::text
from hunt_items i
where i.deleted_at is null and i.stage <> 'passed' and i.hunt_type in ('upwork','job_post','application')
  and not exists (select 1 from deals d where d.hunt_item_id = i.id and d.deleted_at is null);

do $$ declare t text; begin
  foreach t in array array['deals'] loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format($p$create policy ws_isolation on %I to eagle_app using (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid) with check (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid)$p$, t);
    execute format('create policy owner_all on %I to eagleeye_owner using (true) with check (true)', t);
    execute format('grant select, insert, update on %I to eagle_app', t);
  end loop;
end $$;
grant select on pipelines, pipeline_stages, deal_rows to eagle_app;
