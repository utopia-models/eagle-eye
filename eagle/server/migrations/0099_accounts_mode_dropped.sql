-- fleet#17532 T8 (the owner 12-20, "Autopilot is gone: every message is one tap"): accounts.mode (copilot | autopilot, a cache of the Twenty
-- `autopilot` flag, migration 0089) is dropped. The 12-20 values were exported first (~chief-of-staff/research/x14la-mode-export-1220.json on Ra).
-- Prior art: Close and HubSpot carry no per-contact send mode; a sequence step is a task the rep completes | copy. Verify: verify/0099. Revert: revert/0099.
SET LOCAL lock_timeout = '20s';
-- The two functions that wrote accounts.mode are redefined without it first (bodies copied from the live database, mode removed).
CREATE OR REPLACE FUNCTION public.account_job_application_unguarded(p_app uuid, p_actor jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
    insert into accounts (workspace_id, person_id, company_id, kind, origin, stage, converted_at)
    values (v.workspace_id, v_person, v.company_id, 'warm_prospect', 'job_board', 'prospect: replied (job board, ' || v.stage || ')', at_)
    returning id into v_account;
    insert into events (workspace_id, account_id, type, actor, data)
    values (v.workspace_id, v_account, 'account.created', p_actor,
            jsonb_build_object('rule', 'first_reply', 'job_application', p_app, 'stage', v.stage, 'title', v.title, 'at', at_));
  else
    update accounts set converted_at = coalesce(converted_at, at_), updated_at = now() where id = v_account and converted_at is null;
  end if;
  perform account_add_contact(v_account, v_person, 'job_application', v.opened_at, at_);
  perform connect_account(v_account, 'reply', at_, p_actor);
  return v_account;
end $function$

;
CREATE OR REPLACE FUNCTION public.account_merge(p_winner uuid, p_loser uuid, p_actor jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
          jsonb_build_object('from', l.id, 'person', l.person_id, 'kind', l.kind, 'company', w.company_id, 'rule', 'one_account_per_company'));
end $function$

;
alter table accounts drop constraint if exists accounts_mode_check;
alter table accounts drop column if exists mode;
