-- Revert 0091 (fleet-5lwqr.1): li-desk-worker can no longer write leads.details.sequence.
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'upwork') then return; end if;
  if to_regclass('public.leads') is null then return; end if;
  revoke update (details, updated_at) on leads from upwork;
end $$;
