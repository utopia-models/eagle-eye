-- Revert 0087 (UTO-18552): drop the upwork read policies 0087 added and its select grants on workspaces/proposal_tracker (accounts keeps 0055's grant).
-- inbox_read.py as upwork then fails its first query again (oneshot-upwork-inbox-read.service goes failed -> fleet-notify).
do $$ declare t text; begin
  if not exists (select 1 from pg_roles where rolname = 'upwork') then return; end if;
  foreach t in array array['workspaces','proposal_tracker','accounts'] loop
    if to_regclass('public.' || t) is null then continue; end if;
    execute format('drop policy if exists upwork_owner_ws_read on %I', t);
  end loop;
  revoke select on workspaces, proposal_tracker from upwork;
end $$;
