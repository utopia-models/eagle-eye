-- UTO-19982 (fleet-neiaa): a dry run made the account 'Chandler Supple / River': our own test mail (a 'Dry Run' sender at an
-- utopiamodels.ai mailbox, hunt_send's dryrun copy of the River lead) was read as the lead's first reply and converted. River's founder
-- answered for real on 11-21 (docs/features/leads/funding-followups/river.md); that lead is untouched, only the dry-run account goes.
-- Copied from HubSpot "exclude internal contacts from lifecycle stages" (https://knowledge.hubspot.com/contacts/exclude-internal-contacts).
--
--   1. account_is_internal(account): a business account (account_is_business: warm_prospect / client / prospect; owner, friends and team
--      kinds are never touched) whose person, company, application contact or leads are ours or a dry run:
--        * an address at utopiamodels.ai or a subdomain of it (person email, company domain, job-application contact);
--        * a 'Dry Run' / dry-run / dryrun name or address (person, company, contact), a dryrun.<domain> seed company;
--        * a lead copied by `hunt_send.py dryrun-seed` (external_id 'dryrun:...', details.dryrun_of);
--        * any account of the 'dryrun' workspace (the dry-run pipeline's own sandbox, 0004).
--   2. the scan: every live account in every workspace that matches is soft-deleted (deleted_at, a note, one 'account.removed' event with
--      the person, company and the number of queued sends cancelled), and its queued / drafted touches (the send queue: by account_id or
--      by any of its leads) are cancelled. One NOTICE per removed account and a total, so the deploy log carries the count.
-- Python side (the same rule): control/accounts_responder/account_first_reply.py is_internal_sender (no card), inbound/crm/convert.py
-- (no conversion). Re-run the scan any time: select * from accounts where deleted_at is null and account_is_internal(id);
-- Verify: verify/0093. Revert: revert/0093.
SET LOCAL lock_timeout = '20s';

create or replace function account_is_internal(p_account uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1
      from accounts a
      join workspaces w on w.id = a.workspace_id
      left join people p on p.id = a.person_id
      left join companies co on co.id = a.company_id
     where a.id = p_account and account_is_business(a.kind)
       and (w.slug = 'dryrun'
            or lower(coalesce(p.email, '')) ~ '@([a-z0-9-]+\.)*utopiamodels\.ai$'
            or lower(coalesce(co.domain, '')) ~ '(^|\.)utopiamodels\.ai$'
            or lower(coalesce(co.domain, '')) ~ '^dryrun\.'
            or concat_ws(' ', p.full_name, p.email, co.name) ~* '\mdry[[:space:]_.-]?run\M'
            or exists (select 1 from leads l
                        where l.account_id = a.id and (l.external_id like 'dryrun:%' or l.details ? 'dryrun_of'))
            or exists (select 1 from job_applications j
                        where j.deleted_at is null and a.person_id is not null and j.person_id = a.person_id
                          and (coalesce(j.contact, '') ~* '\mdry[[:space:]_.-]?run\M'
                               or lower(coalesce(j.contact, '')) ~ '@([a-z0-9-]+\.)*utopiamodels\.ai([^a-z0-9.-]|$)'))))
$$;
comment on function account_is_internal(uuid) is 'UTO-19982: a business account made from our own mailbox or a dry run (never a lead''s reply).';
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'eagle_app') then
    grant execute on function account_is_internal(uuid) to eagle_app;
  end if;
end $$;

do $$
declare w record; a record; k int; n int := 0; t int := 0;
begin
  for w in select id, slug from workspaces loop
    perform set_config('app.workspace_id', w.id::text, true);
    for a in select ac.id, ac.workspace_id, ac.kind, ac.mode, p.full_name, p.email, co.name as company
               from accounts ac left join people p on p.id = ac.person_id left join companies co on co.id = ac.company_id
              where ac.workspace_id = w.id and ac.deleted_at is null and account_is_internal(ac.id) loop
      update touches set status = 'cancelled',
             details = coalesce(details, '{}'::jsonb) || jsonb_build_object('reason', 'internal or dry-run account removed (UTO-19982)')
       where workspace_id = w.id and status in ('queued', 'drafted')
         and (account_id = a.id or item_id in (select l.id from leads l where l.account_id = a.id));
      get diagnostics k = row_count;
      update accounts set deleted_at = now(), updated_at = now(),
             notes = concat_ws(E'\n', notes, 'removed: an internal or dry-run sender, never a lead''s reply (UTO-19982)')
       where id = a.id;
      insert into events (workspace_id, account_id, type, actor, data)
      values (a.workspace_id, a.id, 'account.removed', '{"name": "0093 internal/dry-run scan", "source": "SYSTEM", "issue": "UTO-19982"}'::jsonb,
              jsonb_build_object('person', a.full_name, 'email', a.email, 'company', a.company, 'kind', a.kind, 'mode', a.mode,
                                 'workspace', w.slug, 'queued_sends_cancelled', k, 'rule', 'internal_or_dry_run'));
      raise notice '0093: removed account % (% / %) in workspace %, % queued sends cancelled', a.id, a.full_name, a.company, w.slug, k;
      n := n + 1; t := t + k;
    end loop;
  end loop;
  raise notice '0093: % internal/dry-run accounts removed, % queued sends cancelled', n, t;
end $$;
