-- UTO-20014 (follow-up of UTO-19982 / fleet-neiaa). 0093 added account_is_internal(account) and the Python side blocks internal/dry-run
-- senders, but the two SQL conversion rules could still make an account from one: connect_item (0041/0090: a reply on a lead) and
-- account_job_application (0089/0090: trigger job_applications_account). Both now return null BEFORE creating or connecting an account when
-- the reply / contact is internal (the same predicate as 0093, applied to the text instead of an account row):
--   * an address at utopiamodels.ai or a subdomain; a 'Dry Run' / dry-run / dryrun name or address; a dryrun.<domain> company;
--   * a lead copied by `hunt_send.py dryrun-seed` (external_id 'dryrun:...', details.dryrun_of); a lead of the 'dryrun' workspace.
-- Done by wrapping: the existing bodies are renamed *_unguarded (kept as is) and the public names become guards that call them.
-- Copied from HubSpot "exclude internal contacts from lifecycle stages" (https://knowledge.hubspot.com/contacts/exclude-internal-contacts).
-- Verify: verify/0094. Revert: revert/0094.
SET LOCAL lock_timeout = '20s';

create or replace function text_is_internal(p_text text) returns boolean
language sql immutable as $$
  select coalesce(lower(p_text) ~ '@([a-z0-9-]+\.)*utopiamodels\.ai([^a-z0-9.-]|$)', false)
      or coalesce(p_text ~* '\mdry[[:space:]_.-]?run\M', false)
$$;
comment on function text_is_internal(text) is 'UTO-20014: a sender / contact string that is our own mailbox or a dry run.';

create or replace function lead_is_internal(p_item uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from leads l
      join workspaces w on w.id = l.workspace_id
      left join people p on p.id = l.person_id
      left join companies co on co.id = l.company_id
     where l.id = p_item
       and (w.slug = 'dryrun'
            or l.external_id like 'dryrun:%' or l.details ? 'dryrun_of'
            or text_is_internal(concat_ws(' ', p.full_name, p.email, co.name))
            or lower(coalesce(co.domain, '')) ~ '(^|\.)utopiamodels\.ai$'
            or lower(coalesce(co.domain, '')) ~ '^dryrun\.'
            or exists (select 1 from replies r where r.item_id = l.id and text_is_internal(r.sender))))
$$;

do $$ begin
  if not exists (select 1 from pg_proc where proname = 'connect_item_unguarded') then
    alter function connect_item(uuid, text, timestamptz, jsonb) rename to connect_item_unguarded;
  end if;
  if not exists (select 1 from pg_proc where proname = 'account_job_application_unguarded') then
    alter function account_job_application(uuid, jsonb) rename to account_job_application_unguarded;
  end if;
end $$;

create or replace function connect_item(p_item uuid, p_via text, p_at timestamptz, p_actor jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
begin
  if lead_is_internal(p_item) then return null; end if;   -- UTO-20014: ours or a dry run, never a lead's reply
  return connect_item_unguarded(p_item, p_via, p_at, p_actor);
end $$;

create or replace function account_job_application(p_app uuid, p_actor jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare internal boolean;
begin
  select text_is_internal(j.contact) or text_is_internal(concat_ws(' ', p.full_name, p.email))
         or (j.lead_id is not null and lead_is_internal(j.lead_id))
    into internal
    from job_applications j left join people p on p.id = j.person_id where j.id = p_app;
  if coalesce(internal, false) then return null; end if;   -- UTO-20014
  return account_job_application_unguarded(p_app, p_actor);
end $$;

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'eagle_app') then
    grant execute on function connect_item(uuid, text, timestamptz, jsonb), account_job_application(uuid, jsonb),
      lead_is_internal(uuid), text_is_internal(text) to eagle_app;
  end if;
end $$;
