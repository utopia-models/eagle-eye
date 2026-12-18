-- fleet-5lwqr.1 (12-14): li-desk-worker runs as login role `upwork` and writes each LinkedIn touch's state into leads.details.sequence
-- (outbound/linkedin/desk_worker.py set_sequence). The column grant on leads(details, updated_at) existed only as a hand grant on the box;
-- this records it. The row check is 0088's upwork_owner_ws_update (owner workspace AND the session's app.workspace_id): the worker now sets
-- app.workspace_id (PGOPTIONS) like every other upwork writer. Same pattern as 0086/0088. Verify: verify/0091. Revert: revert/0091.
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'upwork') then return; end if;
  if to_regclass('public.leads') is null then return; end if;
  grant update (details, updated_at) on leads to upwork;
end $$;
