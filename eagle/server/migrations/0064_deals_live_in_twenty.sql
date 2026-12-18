-- UTO-13003 (Architect decision #12880): Twenty is the single source of truth for deals, as for accounts and contacts. Eagle Eye keeps no
-- deal values: the Accounts list and /api/portfolio read amount and stage from Twenty (src/twenty_deals.ts, a read-through cache keyed by
-- the Twenty deal id, refreshed by Twenty's webhook and a 5-minute full read). This removes the `deals` table:
--   1. every deal that is not a job application (pipeline <> 'job_hunt': sales, jobs, fundraising, recruiting) leaves the table. A row
--      whose source is 'twenty' is a copy account_kind_sync.py made of a Twenty opportunity (already in Twenty): dropped. Any other row is
--      Eagle-only: it is kept, unchanged, in `deals_pending_twenty` (its events in `deal_events_pending_twenty`) until
--      `npm run deals-to-twenty` writes it into Twenty (externalId eagle-deal:<id>) and deletes it there. Nothing is lost if this runs
--      before that script; nothing in Eagle reads those two tables except the script.
--   2. what is left is the job-hunt application log (eagle/job_search/job_hunt.py, migration 0037): applications to a posting, no money.
--      It is renamed `job_applications` and loses `amount_cents`; deal_events keeps pointing at it (the foreign key follows the rename).
--   3. deal_rows (the pipelines list) is rebuilt from job_applications + the hunt rows; it carries no stored amount.
-- Rollback: git revert of this PR's squash commit, then: alter table job_applications rename to deals; alter table deals add column
--   amount_cents bigint; insert into deals select ... from deals_pending_twenty (and deal_events from deal_events_pending_twenty);
--   recreate deal_rows from 0027/0038.

-- 1. Eagle-only deals wait for Twenty; copies of Twenty's own records are dropped
create table if not exists deals_pending_twenty (like deals including defaults);
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'deals_pending_twenty_pkey') then
    alter table deals_pending_twenty add constraint deals_pending_twenty_pkey primary key (id);
  end if;
end $$;
insert into deals_pending_twenty select * from deals
  where pipeline <> 'job_hunt' and deleted_at is null and coalesce(source, '') <> 'twenty' on conflict (id) do nothing;
create table if not exists deal_events_pending_twenty (like deal_events including defaults);
insert into deal_events_pending_twenty select e.* from deal_events e join deals d on d.id = e.deal_id
  where d.pipeline <> 'job_hunt' and d.deleted_at is null and coalesce(d.source, '') <> 'twenty';
delete from deal_events e using deals d where d.id = e.deal_id and d.pipeline <> 'job_hunt';
alter table deals_pending_twenty enable row level security;
alter table deal_events_pending_twenty enable row level security;

-- 2. the pipelines view is rebuilt without the stored-deal amount; the table keeps only job applications
do $$ declare v text; begin
  v := pg_get_viewdef('deal_rows'::regclass);
  drop view deal_rows;
  delete from deals where pipeline <> 'job_hunt';
  alter table deals drop column amount_cents;
  alter table deals rename to job_applications;
  alter index if exists deals_open_idx rename to job_applications_open_idx;
  alter index if exists deals_person_idx rename to job_applications_person_idx;
  alter index if exists deals_ext_key_idx rename to job_applications_ext_key_idx;
  v := replace(v, 'd.amount_cents,', 'NULL::bigint AS amount_cents,');
  v := replace(v, '''deal''::text AS origin', '''job_application''::text AS origin');
  v := regexp_replace(v, '\mdeals\M', 'job_applications', 'g');
  execute 'create view deal_rows with (security_invoker = true) as ' || v;
end $$;
grant select on deal_rows to eagle_app;
do $$ declare r text; begin
  foreach r in array array['fleetops','nova_eagleeye','upwork'] loop
    if exists (select 1 from pg_roles where rolname = r) then execute format('grant select on deal_rows to %I', r); end if;
  end loop;
end $$;
