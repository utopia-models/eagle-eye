-- Revert 0090 (UTO-19439): accounts go back to one per person. The rules return to their 0089 bodies; the company index, the helpers and the
-- association table go. Merged accounts stay merged (their history now lives on the survivor; un-merging would split one company's thread again):
-- each merged-away row is still there, soft-deleted, named in its notes and in the survivor's 'account.merged' event.
drop index if exists accounts_company_uq;
drop trigger if exists accounts_primary_contact on accounts;
drop function if exists account_primary_contact();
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
  return p_account;
end $$;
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
  if v_account is null and v.person_id is not null then
    select id into v_account from accounts where workspace_id = v.workspace_id and person_id = v.person_id and deleted_at is null limit 1;
  end if;
  if v_account is null and v.person_id is null and v.company_id is not null then
    select id into v_account from accounts where workspace_id = v.workspace_id and company_id = v.company_id and person_id is null and deleted_at is null limit 1;
  end if;
  if v_account is null then
    v_person := v.person_id;
    if v_person is null and v.company_id is null then
      insert into people (workspace_id, full_name) values (v.workspace_id, v.target) returning id into v_person;
      update leads set person_id = v_person where id = p_item;
    end if;
    insert into accounts (workspace_id, person_id, company_id, kind, source_item_id, origin, stage)
    values (v.workspace_id, v_person, v.company_id, 'prospect', p_item, v.lead_source, 'prospect: connected (' || p_via || ')')
    returning id into v_account;
  end if;
  if v.stage <> 'converted' then
    update leads set stage = 'converted', account_id = v_account where id = p_item;
    insert into events (workspace_id, item_id, account_id, type, actor, data)
    values (v.workspace_id, p_item, v_account, 'item.converted', p_actor,
            jsonb_build_object('lead_source', v.lead_source, 'target', v.target, 'rule', 'connected', 'via', p_via));
  end if;
  perform connect_account(v_account, p_via, p_at, p_actor);
  return v_account;
end $$;
create or replace function account_item(p_item uuid, p_kind text, p_actor jsonb) returns uuid
language plpgsql as $$
declare v_item leads; v_account uuid;
begin
  select * into v_item from leads where id = p_item for update;
  if v_item.id is null then raise exception 'lead % not found', p_item; end if;
  select id into v_account from accounts
    where workspace_id = v_item.workspace_id and person_id = v_item.person_id and deleted_at is null;
  if v_account is null then
    insert into accounts (workspace_id, person_id, company_id, kind, source_item_id)
    values (v_item.workspace_id, v_item.person_id, v_item.company_id, p_kind, v_item.id)
    returning id into v_account;
  end if;
  update leads set stage = 'converted', account_id = v_account where id = p_item;
  insert into events (workspace_id, item_id, account_id, type, actor, data)
  values (v_item.workspace_id, p_item, v_account, 'item.converted', p_actor,
          jsonb_build_object('kind', p_kind, 'lead_source', v_item.lead_source, 'target', v_item.target));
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
drop function if exists accounts_merge_companies(uuid, jsonb);
drop function if exists account_merge(uuid, uuid, jsonb);
drop function if exists account_attach_company(uuid, jsonb);
drop function if exists account_add_contact(uuid, uuid, text, timestamptz, timestamptz);
drop function if exists company_account_of(uuid, uuid);
drop function if exists account_is_business(text);
drop table if exists account_contacts;
