-- UTO-19439 (fleet-8mr.5; the owner 12-14 ~11:30Z via Travis: "Is an entire company in accounts?"). Accounts are companies: ONE account per company,
-- every person the fleet contacted there is a contact of it, and the company's whole lead history (builds, /for pages, campaign touches, replies,
-- the timeline) is attached at the handoff. Copied from HubSpot associated records (a company record with its contacts,
-- https://knowledge.hubspot.com/records/associate-records). Until now (0041, 0089, PR #15605) an account was made per PERSON, so three people
-- who answered from one company were three accounts and the company's other leads (other roles, the other people we emailed) stayed in Leads.
--
-- A business account is kind warm_prospect or client (the lead pipeline). Personal accounts (owner, friends, network, investor, candidate,
-- partner) stay per person: two friends who work at one company are two people, not a company deal.
--
-- This migration:
--   1. account_contacts (account, person, role primary|contact, first_touch_at, replied_at, source): the HubSpot association. The account's own
--      person_id stays the primary contact (the first person who replied), so every reader that joins accounts.person_id keeps working.
--   2. company_account_of(ws, company): the company's live business account. account_add_contact(...): the association upsert.
--      account_attach_company(account, actor): every live lead of the company gets account_id (an open one is converted, one 'item.converted'
--      event each), their touches / replies / next steps get account_id, and every contacted person is a contact: the leads' people, the
--      company's job-application people, reply senders known as people, and the company_campaign team members a step was sent to (a person
--      row is made for a team member with an email and none yet).
--   3. the rules look up the COMPANY's account before the person's: connect_item (a reply / held call on a lead, 0041), account_item (a manual
--      convert), account_job_application (a job-board reply, 0089); connect_account attaches the company. So the first reply from ANY person
--      converts the company, and a second person's reply lands on the same account as a contact.
--   4. merge: business accounts sharing a company are merged into one (client first, then the earliest connected): their leads, touches,
--      replies, next steps, devices and systems move to the survivor (events are append-only: they stay, linked by 'account.merged'), the merged person becomes a contact, the loser is soft-deleted with
--      an 'account.merged' event on the survivor. A business account with no company takes its person's company first.
--   5. accounts_company_uq: one live business account per (workspace, company) from now on.
--   6. backfill: every live business account with a company gets its contacts and its company's leads attached.
-- Verify: verify/0090. Revert: revert/0090.
SET LOCAL lock_timeout = '20s';

-- 1. the association
create table if not exists account_contacts (
  account_id     uuid not null references accounts(id),
  person_id      uuid not null references people(id),
  workspace_id   uuid not null references workspaces(id),
  role           text not null default 'contact' check (role in ('primary', 'contact')),
  source         text,
  first_touch_at timestamptz,
  replied_at     timestamptz,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  primary key (account_id, person_id)
);
create index if not exists account_contacts_person on account_contacts (workspace_id, person_id);
comment on table account_contacts is 'HubSpot-style association: the people of an account (a company). role primary = accounts.person_id (UTO-19439).';
alter table account_contacts enable row level security;
alter table account_contacts force row level security;
do $$ begin
  if not exists (select 1 from pg_policies where tablename = 'account_contacts' and policyname = 'ws_isolation') then
    create policy ws_isolation on account_contacts to eagle_app
      using (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid)
      with check (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);
    create policy owner_all on account_contacts to eagleeye_owner using (true) with check (true);
  end if;
  grant select, insert, update on account_contacts to eagle_app;
  if exists (select 1 from pg_roles where rolname = 'fleetops') and not exists (select 1 from pg_policies where tablename = 'account_contacts' and policyname = 'fleetops_read') then
    create policy fleetops_read on account_contacts for select to fleetops using (true);
    grant select on account_contacts to fleetops;
  end if;
  if exists (select 1 from pg_roles where rolname = 'upwork') and not exists (select 1 from pg_policies where tablename = 'account_contacts' and policyname = 'upwork_owner_ws_read') then
    create policy upwork_owner_ws_read on account_contacts for select to upwork using (workspace_id = (select eagle_owner_ws()));
    grant select on account_contacts to upwork;
  end if;
  if exists (select 1 from pg_roles where rolname = 'nova_eagleeye') and not exists (select 1 from pg_policies where tablename = 'account_contacts' and policyname = 'nova_eagleeye_read') then
    create policy nova_eagleeye_read on account_contacts for select to nova_eagleeye using (true);
    grant select on account_contacts to nova_eagleeye;
  end if;
end $$;
drop trigger if exists account_contacts_updated on account_contacts;
create trigger account_contacts_updated before update on account_contacts for each row execute function touch_updated_at();

-- 2. helpers
create or replace function account_is_business(p_kind text) returns boolean language sql immutable as $$
  select p_kind in ('warm_prospect', 'client', 'prospect') $$;

create or replace function company_account_of(p_ws uuid, p_company uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select id from accounts
   where workspace_id = p_ws and company_id = p_company and p_company is not null and deleted_at is null and account_is_business(kind)
   order by (kind = 'client') desc, connected_at nulls last, created_at, id limit 1 $$;

create or replace function account_add_contact(p_account uuid, p_person uuid, p_source text, p_touch timestamptz, p_replied timestamptz)
returns void language plpgsql security definer set search_path = public as $$
declare a accounts;
begin
  if p_account is null or p_person is null then return; end if;
  select * into a from accounts where id = p_account;
  if a.id is null then return; end if;
  insert into account_contacts as c (account_id, person_id, workspace_id, role, source, first_touch_at, replied_at)
  values (p_account, p_person, a.workspace_id, case when a.person_id = p_person then 'primary' else 'contact' end, p_source, p_touch, p_replied)
  on conflict (account_id, person_id) do update
     set role = case when a.person_id = p_person then 'primary' else c.role end,
         first_touch_at = least(c.first_touch_at, excluded.first_touch_at),
         replied_at = least(c.replied_at, excluded.replied_at),
         source = coalesce(c.source, excluded.source)
   where c.first_touch_at is distinct from least(c.first_touch_at, excluded.first_touch_at)
      or c.replied_at is distinct from least(c.replied_at, excluded.replied_at)
      or (a.person_id = p_person and c.role <> 'primary') or c.source is null;
end $$;

-- every account's own person is its primary contact, whoever made the row (the reply rules, a manual convert, POST /rest/accounts, a tenant)
create or replace function account_primary_contact() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.person_id is not null and new.deleted_at is null then
    begin
      perform account_add_contact(new.id, new.person_id, 'account', null, null);
      update account_contacts set role = 'contact' where account_id = new.id and person_id <> new.person_id and role = 'primary';
    exception when others then raise warning 'account primary contact (account %): %', new.id, sqlerrm;
    end;
  end if;
  return null;
end $$;
drop trigger if exists accounts_primary_contact on accounts;
create trigger accounts_primary_contact after insert or update of person_id on accounts for each row execute function account_primary_contact();

-- the company's history and people onto the account (idempotent: a second run changes nothing)
create or replace function account_attach_company(p_account uuid, p_actor jsonb) returns int
language plpgsql security definer set search_path = public as $$
declare a accounts; it record; n int := 0; tm jsonb; tmail text; tperson uuid; tat timestamptz; prim boolean; k record;
begin
  select * into a from accounts where id = p_account and deleted_at is null;
  if a.id is null then return 0; end if;
  perform account_add_contact(a.id, a.person_id, 'account', null, a.connected_at);
  if a.company_id is null or not account_is_business(a.kind) then return 0; end if;
  if a.connected_at is null and a.kind <> 'client' then return 0; end if;   -- an unconnected prospect is still a lead (0041): nothing is handed off yet
  -- the leads: every live lead of the company is the account's; an open one is converted (the first reply from any person converts the company)
  for it in select id, lead_source, target, stage from leads
             where workspace_id = a.workspace_id and company_id = a.company_id and deleted_at is null and account_id is distinct from a.id loop
    if it.stage not in ('converted', 'passed') then
      update leads set stage = 'converted', account_id = a.id where id = it.id;
      insert into events (workspace_id, item_id, account_id, type, actor, data)
      values (a.workspace_id, it.id, a.id, 'item.converted', p_actor,
              jsonb_build_object('kind', a.kind, 'lead_source', it.lead_source, 'target', it.target, 'rule', 'company_account'));
    else
      update leads set account_id = a.id where id = it.id;
    end if;
    n := n + 1;
  end loop;
  update touches t set account_id = a.id from leads l
   where l.id = t.item_id and l.account_id = a.id and t.account_id is null and t.workspace_id = a.workspace_id;
  update replies r set account_id = a.id from leads l
   where l.id = r.item_id and l.account_id = a.id and r.account_id is null and r.workspace_id = a.workspace_id;
  update next_steps s set account_id = a.id from leads l
   where l.id = s.item_id and l.account_id = a.id and s.account_id is null and s.workspace_id = a.workspace_id;
  -- the contacted people: a lead's person (first touch, first real reply)
  for k in select l.person_id,
                  (select min(coalesce(t.sent_at, t.created_at)) from touches t where t.item_id = l.id and coalesce(t.status, 'sent') = 'sent') touch_at,
                  (select min(r.received_at) from replies r where r.item_id = l.id
                      and coalesce(r.outcome, '') not in ('bounce', 'unsubscribe')) reply_at
             from leads l where l.account_id = a.id and l.person_id is not null and l.deleted_at is null loop
    perform account_add_contact(a.id, k.person_id, 'lead', k.touch_at, k.reply_at);
  end loop;
  -- a job application's person (0089 names one per replied application)
  for k in select person_id, min(opened_at) opened, min(last_event_at) filter (where stage in ('replied', 'screen_booked', 'interviewing', 'offer', 'paid', 'proposal', 'won')) replied
             from job_applications where workspace_id = a.workspace_id and company_id = a.company_id and person_id is not null and deleted_at is null
            group by person_id loop
    perform account_add_contact(a.id, k.person_id, 'job_application', k.opened, k.replied);
  end loop;
  -- a reply sender we know as a person of this company
  for k in select p.id person_id, min(r.received_at) at_ from replies r
             join people p on p.workspace_id = r.workspace_id and p.deleted_at is null and p.email is not null
                          and lower(p.email) = lower(coalesce(substring(r.sender from '<\s*([^<>\s]+@[^<>\s]+)\s*>'), btrim(r.sender)))
            where r.account_id = a.id and p.company_id = a.company_id
            group by p.id loop
    perform account_add_contact(a.id, k.person_id, 'reply', k.at_, k.at_);
  end loop;
  -- the company campaign's team: each member a step was sent to (an email or a LinkedIn connect)
  for k in select * from company_campaign where company_id = a.company_id loop
    for tm in select x from jsonb_array_elements(case when jsonb_typeof(k.contact->'team') = 'array' then k.contact->'team' else '[]'::jsonb end) x loop
      prim := coalesce((tm->>'primary')::boolean, false);
      tat := least(case when prim then nullif(k.sent_at, '')::timestamptz else nullif(tm->>'e1_at', '')::timestamptz end,
                   case when prim then nullif(k.e2_at, '')::timestamptz else nullif(tm->>'e2_at', '')::timestamptz end,
                   case when prim then nullif(k.e3_at, '')::timestamptz else nullif(tm->>'e3_at', '')::timestamptz end,
                   nullif(tm->>'li_at', '')::timestamptz);
      if tat is null and nullif(tm->>'li_order', '') is null then continue; end if;   -- never contacted: not a contact
      tmail := lower(nullif(btrim(coalesce(tm->>'email', '')), ''));
      tperson := null;
      if tmail is not null then
        select id into tperson from people where workspace_id = a.workspace_id and lower(email) = tmail and deleted_at is null limit 1;
      end if;
      if tperson is null and nullif(btrim(coalesce(tm->>'name', '')), '') is not null then
        select id into tperson from people where workspace_id = a.workspace_id and company_id = a.company_id and deleted_at is null
                                            and lower(full_name) = lower(btrim(tm->>'name')) limit 1;
      end if;
      if tperson is null and tmail is not null then
        insert into people (workspace_id, company_id, full_name, title, email, linkedin_url, source)
        values (a.workspace_id, a.company_id, left(coalesce(nullif(btrim(tm->>'name'), ''), tmail), 200), nullif(tm->>'role', ''), tmail,
                nullif(tm->>'linkedin', ''), 'company_campaign')
        returning id into tperson;
      end if;
      perform account_add_contact(a.id, tperson, 'company_campaign', tat, null);
    end loop;
  end loop;
  return n;
end $$;

-- 3. the rules: the company's account first
create or replace function connect_item(p_item uuid, p_via text, p_at timestamptz, p_actor jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare v leads; v_account uuid; v_person uuid;
begin
  select * into v from leads where id = p_item for update;
  if v.id is null or v.deleted_at is not null or v.stage = 'passed' then return null; end if;
  v_account := v.account_id;
  if v_account is null then
    select r.account_id into v_account from replies r join accounts x on x.id = r.account_id and x.deleted_at is null
      where r.item_id = p_item and r.account_id is not null order by r.received_at limit 1;
  end if;
  if v_account is null and v.company_id is not null then   -- UTO-19439: the company's account, whoever at the company answered
    v_account := company_account_of(v.workspace_id, v.company_id);
  end if;
  if v_account is null and v.person_id is not null then
    select id into v_account from accounts where workspace_id = v.workspace_id and person_id = v.person_id and deleted_at is null limit 1;
    if v_account is not null and v.company_id is not null then   -- the person's account becomes the company's (none exists yet: looked up above)
      update accounts set company_id = v.company_id where id = v_account and company_id is null and account_is_business(kind);
    end if;
  end if;
  if v_account is null and v.person_id is null and v.company_id is not null then
    select id into v_account from accounts where workspace_id = v.workspace_id and company_id = v.company_id and person_id is null and deleted_at is null limit 1;
  end if;
  if v_account is null then
    v_person := v.person_id;
    if v_person is null and v.company_id is null then   -- an anonymous Upwork client: the person is the lead's own name until Twenty knows him
      insert into people (workspace_id, full_name) values (v.workspace_id, v.target) returning id into v_person;
      update leads set person_id = v_person where id = p_item;
    end if;
    insert into accounts (workspace_id, person_id, company_id, kind, source_item_id, origin, stage)
    values (v.workspace_id, v_person, v.company_id, 'prospect', p_item, v.lead_source, 'prospect: connected (' || p_via || ')')
    returning id into v_account;
  end if;
  if v.stage <> 'converted' or v.account_id is distinct from v_account then
    update leads set stage = 'converted', account_id = v_account where id = p_item;
    insert into events (workspace_id, item_id, account_id, type, actor, data)
    values (v.workspace_id, p_item, v_account, 'item.converted', p_actor,
            jsonb_build_object('lead_source', v.lead_source, 'target', v.target, 'rule', 'connected', 'via', p_via));
  end if;
  perform account_add_contact(v_account, coalesce(v.person_id, v_person), 'lead', null, case when p_via = 'reply' then coalesce(p_at, now()) end);
  perform connect_account(v_account, p_via, p_at, p_actor);
  return v_account;
end $$;

create or replace function connect_account(p_account uuid, p_via text, p_at timestamptz, p_actor jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare v accounts; it record;
begin
  select * into v from accounts where id = p_account and deleted_at is null for update;
  if v.id is null then return null; end if;
  if v.connected_at is null then
    update accounts set connected_at = coalesce(p_at, now()), connected_via = p_via, updated_at = now() where id = p_account;
    insert into events (workspace_id, account_id, type, actor, data)
    values (v.workspace_id, p_account, 'account.connected', p_actor, jsonb_build_object('via', p_via, 'at', coalesce(p_at, now()), 'rule', 'connected'));
  end if;
  for it in select id, lead_source, target from leads
      where workspace_id = v.workspace_id and deleted_at is null and stage not in ('converted', 'passed')
        and ((v.person_id is not null and person_id = v.person_id) or id in (select item_id from replies where account_id = p_account and item_id is not null))
  loop
    update leads set stage = 'converted', account_id = p_account where id = it.id;
    insert into events (workspace_id, item_id, account_id, type, actor, data)
    values (v.workspace_id, it.id, p_account, 'item.converted', p_actor,
            jsonb_build_object('kind', v.kind, 'lead_source', it.lead_source, 'target', it.target, 'rule', 'connected', 'via', p_via));
  end loop;
  perform account_attach_company(p_account, p_actor);   -- UTO-19439: the company's leads, history and people come with it
  return p_account;
end $$;

create or replace function account_item(p_item uuid, p_kind text, p_actor jsonb) returns uuid
language plpgsql as $$
declare v_item leads; v_account uuid;
begin
  select * into v_item from leads where id = p_item for update;
  if v_item.id is null then raise exception 'lead % not found', p_item; end if;
  if account_is_business(p_kind) and v_item.company_id is not null then   -- UTO-19439: a business account is the company's
    v_account := company_account_of(v_item.workspace_id, v_item.company_id);
  end if;
  if v_account is null then
    select id into v_account from accounts
      where workspace_id = v_item.workspace_id and person_id = v_item.person_id and deleted_at is null;
  end if;
  if v_account is null then
    insert into accounts (workspace_id, person_id, company_id, kind, source_item_id)
    values (v_item.workspace_id, v_item.person_id, v_item.company_id, p_kind, v_item.id)
    returning id into v_account;
  end if;
  update leads set stage = 'converted', account_id = v_account where id = p_item;
  insert into events (workspace_id, item_id, account_id, type, actor, data)
  values (v_item.workspace_id, p_item, v_account, 'item.converted', p_actor,
          jsonb_build_object('kind', p_kind, 'lead_source', v_item.lead_source, 'target', v_item.target));
  perform account_add_contact(v_account, v_item.person_id, 'lead', null, null);
  perform account_attach_company(v_account, p_actor);
  return v_account;
end $$;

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
  v_account := company_account_of(v.workspace_id, v.company_id);   -- UTO-19439: the company's account first
  if v_account is null then
    select id into v_account from accounts where workspace_id = v.workspace_id and person_id = v_person and deleted_at is null order by created_at limit 1;
    if v_account is not null and v.company_id is not null then
      update accounts set company_id = v.company_id where id = v_account and company_id is null and account_is_business(kind);
    end if;
  end if;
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
  perform account_add_contact(v_account, v_person, 'job_application', v.opened_at, at_);
  perform connect_account(v_account, 'reply', at_, p_actor);
  return v_account;
end $$;

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'eagle_app') then
    grant execute on function company_account_of(uuid, uuid), account_add_contact(uuid, uuid, text, timestamptz, timestamptz),
                              account_attach_company(uuid, jsonb), account_is_business(text) to eagle_app;
  end if;
end $$;

-- 4. merge the existing person-accounts of one company
create or replace function account_merge(p_winner uuid, p_loser uuid, p_actor jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare w accounts; l accounts;
begin
  select * into w from accounts where id = p_winner and deleted_at is null for update;
  select * into l from accounts where id = p_loser and deleted_at is null for update;
  if w.id is null or l.id is null or w.id = l.id or w.workspace_id <> l.workspace_id then return; end if;
  update leads set account_id = w.id where account_id = l.id;
  update touches set account_id = w.id where account_id = l.id;
  update replies set account_id = w.id where account_id = l.id;
  -- events are append-only (events_append_only): the loser's stay on it, and the survivor's 'account.merged' event names it, so a reader
  -- (account_company.ts) reads both
  update next_steps set account_id = w.id where account_id = l.id;
  update account_devices set account_id = w.id where account_id = l.id;
  update account_systems s set account_id = w.id where s.account_id = l.id
     and not exists (select 1 from account_systems x where x.workspace_id = s.workspace_id and x.account_id = w.id and x.key = s.key);
  insert into account_contacts (account_id, person_id, workspace_id, role, source, first_touch_at, replied_at)
  select w.id, c.person_id, w.workspace_id, 'contact', coalesce(c.source, 'merged'), c.first_touch_at, c.replied_at
    from account_contacts c where c.account_id = l.id and c.person_id is distinct from w.person_id
  on conflict (account_id, person_id) do nothing;
  perform account_add_contact(w.id, l.person_id, 'merged', null, l.connected_at);
  update accounts set connected_at = least(w.connected_at, l.connected_at),
                      connected_via = case when l.connected_at < w.connected_at or w.connected_at is null then coalesce(l.connected_via, w.connected_via) else w.connected_via end,
                      converted_at = least(w.converted_at, l.converted_at),
                      value_cents = case when w.value_cents is null and l.value_cents is null then null else coalesce(w.value_cents, 0) + coalesce(l.value_cents, 0) end,
                      paid_cents = case when w.paid_cents is null and l.paid_cents is null then null else coalesce(w.paid_cents, 0) + coalesce(l.paid_cents, 0) end,
                      pending_cents = case when w.pending_cents is null and l.pending_cents is null then null else coalesce(w.pending_cents, 0) + coalesce(l.pending_cents, 0) end,
                      notes = nullif(concat_ws(E'\n', w.notes, l.notes), '')
   where id = w.id;
  update accounts set deleted_at = now(), notes = concat_ws(E'\n', notes, 'merged into account ' || w.id || ' (one account per company, UTO-19439)')
   where id = l.id;
  insert into events (workspace_id, account_id, type, actor, data)
  values (w.workspace_id, w.id, 'account.merged', p_actor,
          jsonb_build_object('from', l.id, 'person', l.person_id, 'kind', l.kind, 'mode', l.mode, 'company', w.company_id, 'rule', 'one_account_per_company'));
end $$;

-- one workspace: a business account with no company takes its person's company, then one survivor per company (a client first, then the
-- earliest connected, then the oldest). Returns {filled, merged}. Idempotent.
create or replace function accounts_merge_companies(p_ws uuid, p_actor jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare g record; loser uuid; nfill int := 0; nmerge int := 0;
begin
  update accounts a set company_id = p.company_id from people p
   where a.workspace_id = p_ws and a.deleted_at is null and a.company_id is null and account_is_business(a.kind)
     and p.id = a.person_id and p.company_id is not null;
  get diagnostics nfill = row_count;
  for g in select company_id, array_agg(id order by (kind = 'client') desc, connected_at nulls last, created_at, id) ids
             from accounts where workspace_id = p_ws and deleted_at is null and company_id is not null and account_is_business(kind)
            group by company_id having count(*) > 1 loop
    foreach loser in array g.ids[2:] loop
      perform account_merge(g.ids[1], loser, p_actor);
      nmerge := nmerge + 1;
    end loop;
  end loop;
  return jsonb_build_object('filled', nfill, 'merged', nmerge);
end $$;

do $$
declare ws uuid; r jsonb;
begin
  for ws in select distinct workspace_id from accounts where deleted_at is null loop
    perform set_config('app.workspace_id', ws::text, true);
    r := accounts_merge_companies(ws, '{"name": "0090 one account per company", "source": "SYSTEM"}'::jsonb);
    raise notice '0090 workspace %: % accounts took their person''s company, % person-accounts merged', ws, r->>'filled', r->>'merged';
  end loop;
end $$;

-- 5. one live business account per company
create unique index if not exists accounts_company_uq on accounts (workspace_id, company_id)
  where company_id is not null and deleted_at is null and kind in ('warm_prospect', 'client');

-- 6. contacts and the company's history on every business account
do $$
declare ws uuid; acct uuid; n int := 0; a int := 0;
begin
  for ws in select distinct workspace_id from accounts where deleted_at is null loop
    perform set_config('app.workspace_id', ws::text, true);
    for acct in select id from accounts where workspace_id = ws and deleted_at is null loop
      begin
        a := a + account_attach_company(acct, '{"name": "0090 backfill", "source": "SYSTEM"}'::jsonb);
        n := n + 1;
      exception when others then raise warning '0090 backfill (account %): %', acct, sqlerrm;
      end;
    end loop;
  end loop;
  raise notice '0090: % accounts given contacts, % company leads attached', n, a;
end $$;
