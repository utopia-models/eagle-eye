-- UTO-19171 (fleet-8mr.2; the owner 12-14 card LEADS 5/5: "Leads are not getting moved into accounts, and accounts are not being populated and either
-- properly autopiloted or co-piloted. And again, co-piloted means a card to me."). Rule decided 12-04 (0041): hunt until the first reply, an account
-- from the first reply, one person record. Copied from HubSpot lifecycle stages (lead -> opportunity on first reply,
-- https://knowledge.hubspot.com/records/use-lifecycle-stages).
--
-- Why 26 of 30 replied job-board leads had no account: 0041's rule fires on a `replies` row or a held call. A job-board answer (ATS mail, the
-- interview watcher, the unknown-senders router) is written by eagle/job_search/job_hunt.py as a `deal_events` row that moves
-- `job_applications.stage`; no `replies` row is ever written, and job_applications is created with a company only (person_id null), so neither
-- the 0041 trigger nor a person_id join could ever see it. inbound/crm/convert.py (the Python side) moves the person forward in Twenty but never
-- wrote an Eagle account, and its job-board sweep still read the dropped `deals` table (0064), so it raised on every run.
--
-- This migration:
--   1. accounts.mode: 'autopilot' (the fleet answers within 10 min through the account autopilot door) | 'copilot' (one card to the owner with a
--      drafted reply). Default copilot: fail closed, the same as contacts.account_mode / hold_gate (an unreadable flag is copilot).
--      eagle/people/account_kind_sync.py copies Twenty's per-person `autopilot` flag into it every 15 min (the one autopilot source, UTO-10437).
--   2. account_job_application(app, actor): a job application at replied or later gets its person (the lead's, the contact's email, the
--      company's existing account person, else a new person named for the contact or the company's hiring team), job_applications.person_id
--      is set, the person's account is found or made (warm_prospect, origin job_board, mode copilot), and it is stamped Connected
--      (connect_account, so it shows in Accounts and closes the person's open leads).
--   3. trigger job_applications_account: every insert / stage change into replied-or-later runs (2), whatever the writer.
--      Like 0041 it never fails the write that fired it (an error is a WARNING).
--   4. backfill: every job application at replied-or-later in the last 30 days, and 0041's reply rule re-run for 30 days of replies
--      (founder/startup email and Upwork room replies whose lead never converted).
-- Verify: verify/0089. Revert: revert/0089.
SET LOCAL lock_timeout = '20s';

alter table accounts add column if not exists mode text not null default 'copilot';
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'accounts_mode_check') then
    alter table accounts add constraint accounts_mode_check check (mode in ('autopilot', 'copilot'));
  end if;
end $$;
comment on column accounts.mode is 'autopilot: the fleet replies within 10 min | copilot: one card to the owner with a drafted reply (UTO-19171). Synced from Twenty person.autopilot.';

create or replace function account_job_application(p_app uuid, p_actor jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare v job_applications; v_person uuid; v_account uuid; cname text; cmail text; co_name text; m text[]; at_ timestamptz;
begin
  select * into v from job_applications where id = p_app for update;
  if v.id is null or v.deleted_at is not null
     or v.stage not in ('replied', 'screen_booked', 'interviewing', 'offer', 'paid', 'proposal', 'won') then
    return null;
  end if;
  at_ := coalesce(v.last_event_at, v.opened_at, now());
  v_person := v.person_id;
  if v_person is null and v.lead_id is not null then
    select person_id into v_person from leads where id = v.lead_id and deleted_at is null;
  end if;
  -- the contact: 'Name <a@example.com>' or 'a@example.com' or a bare name
  m := regexp_match(coalesce(v.contact, ''), '([^<]*)<\s*([^<>@\s]+@[^<>\s]+)\s*>');
  if m is not null then
    cname := nullif(btrim(m[1], ' "'''), ''); cmail := lower(m[2]);
  else
    m := regexp_match(coalesce(v.contact, ''), '^\s*([^<>@\s]+@[^<>\s]+)\s*$');
    if m is not null then cmail := lower(m[1]);
    elsif nullif(btrim(coalesce(v.contact, '')), '') is not null then cname := btrim(v.contact);
    end if;
  end if;
  if v_person is null and cmail is not null then
    select id into v_person from people where workspace_id = v.workspace_id and lower(email) = cmail and deleted_at is null order by created_at limit 1;
  end if;
  if v_person is null and v.company_id is not null and cmail is null and cname is null then   -- no named contact: the company's account person (one person record)
    select a.person_id into v_person from accounts a
     where a.workspace_id = v.workspace_id and a.company_id = v.company_id and a.person_id is not null and a.deleted_at is null
     order by a.created_at limit 1;
  end if;
  if v_person is null then
    select name into co_name from companies where id = v.company_id;
    insert into people (workspace_id, company_id, full_name, email)
    values (v.workspace_id, v.company_id, left(coalesce(cname, coalesce(co_name, v.title, 'Job application') || ' (hiring team)'), 200), cmail)
    returning id into v_person;
  end if;
  if v.person_id is distinct from v_person then
    update job_applications set person_id = v_person where id = p_app;
  end if;
  select id into v_account from accounts where workspace_id = v.workspace_id and person_id = v_person and deleted_at is null order by created_at limit 1;
  if v_account is null then
    insert into accounts (workspace_id, person_id, company_id, kind, origin, stage, converted_at, mode)
    values (v.workspace_id, v_person, v.company_id, 'warm_prospect', 'job_board', 'prospect: replied (job board, ' || v.stage || ')', at_, 'copilot')
    returning id into v_account;
    insert into events (workspace_id, account_id, type, actor, data)
    values (v.workspace_id, v_account, 'account.created', p_actor,
            jsonb_build_object('rule', 'first_reply', 'job_application', p_app, 'stage', v.stage, 'title', v.title, 'mode', 'copilot', 'at', at_));
  else
    update accounts set converted_at = coalesce(converted_at, at_), updated_at = now() where id = v_account and converted_at is null;
  end if;
  perform connect_account(v_account, 'reply', at_, p_actor);
  return v_account;
end $$;

create or replace function account_on_job_reply() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.stage in ('replied', 'screen_booked', 'interviewing', 'offer', 'paid', 'proposal', 'won') and new.deleted_at is null
     and (tg_op = 'INSERT' or old.stage is distinct from new.stage or new.person_id is null) then
    begin
      perform account_job_application(new.id, jsonb_build_object('name', 'first-reply-rule', 'source', 'SYSTEM', 'job_application', new.id));
    exception when others then raise warning 'first-reply rule (job application %): %', new.id, sqlerrm;
    end;
  end if;
  return null;
end $$;
drop trigger if exists job_applications_account on job_applications;
create trigger job_applications_account after insert or update of stage on job_applications
  for each row execute function account_on_job_reply();

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'eagle_app') then
    grant execute on function account_job_application(uuid, jsonb) to eagle_app;
  end if;
end $$;

-- 4. backfill (each workspace under its own app.workspace_id, the row-security key)
do $$
declare w uuid; j uuid; n int := 0;
begin
  for w in select distinct workspace_id from job_applications loop
    perform set_config('app.workspace_id', w::text, true);
    for j in select id from job_applications
              where workspace_id = w and deleted_at is null
                and stage in ('replied', 'screen_booked', 'interviewing', 'offer', 'paid', 'proposal', 'won')
                and coalesce(last_event_at, opened_at) > now() - interval '30 days' loop
      begin
        perform account_job_application(j, '{"name": "0089 backfill", "source": "SYSTEM"}'::jsonb);
        n := n + 1;
      exception when others then raise warning '0089 backfill (job application %): %', j, sqlerrm;
      end;
    end loop;
  end loop;
  for w in select distinct workspace_id from replies where received_at > now() - interval '30 days' loop
    perform set_config('app.workspace_id', w::text, true);
    for j in select distinct i.id from leads i join replies r on r.item_id = i.id
              where i.workspace_id = w and i.deleted_at is null and i.stage not in ('converted', 'passed')
                and r.received_at > now() - interval '30 days'
                and coalesce(r.outcome, '') not in ('bounce', 'negative', 'unsubscribe', 'booked') loop
      begin
        perform connect_item(j, 'reply', (select min(r.received_at) from replies r where r.item_id = j
                                            and coalesce(r.outcome, '') not in ('bounce', 'negative', 'unsubscribe', 'booked')),
                             '{"name": "0089 backfill", "source": "SYSTEM"}'::jsonb);
      exception when others then raise warning '0089 backfill (lead %): %', j, sqlerrm;
      end;
    end loop;
  end loop;
  raise notice '0089: % job applications given an account', n;
end $$;
