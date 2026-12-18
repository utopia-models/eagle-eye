-- UTO-18552 (fleet#14525 follow-up): oneshot/upwork/inbox_read.py now runs as the Upwork desk owner, login role `upwork`, on Ra (oneshot-upwork-inbox-read.timer),
-- because the desk lease, room_reply's run lock and its approved/ directory all belong to `upwork`. Before, upwork_reply_watch.py (User=architect) started it
-- detached as architect with stderr to /dev/null: it could take neither the lease nor the lock and died unseen, so every notice kept the mail stub
-- (Niko E., 12-13 16:28Z, replies 01a27059). inbox_read reads workspaces (slug -> id), proposal_tracker (titles, item_id) and accounts (the client's name)
-- and updates replies (0086 gave upwork insert/update there). Row security is forced on all three tables, so upwork gets SELECT plus a read policy pinned to the
-- owner workspace (eagle_owner_ws()), added only where upwork has no policy yet, the 0086 pattern. No write grant here.
-- Verify: migrations/verify/0087_upwork_inbox_read.sql. Revert: migrations/revert/0087_upwork_inbox_read.sql.
do $$ declare t text; begin
  if not exists (select 1 from pg_roles where rolname = 'upwork') then return; end if;
  grant usage on schema public to upwork;
  grant execute on function eagle_owner_ws() to upwork;
  grant select on workspaces to upwork;
  if not exists (select 1 from pg_policies p where p.schemaname = 'public' and p.tablename = 'workspaces' and 'upwork' = any(p.roles)) then
    create policy upwork_owner_ws_read on workspaces for select to upwork using (id = (select eagle_owner_ws()));
  end if;
  foreach t in array array['proposal_tracker','accounts'] loop
    if to_regclass('public.' || t) is null then continue; end if;
    execute format('grant select on %I to upwork', t);
    if not exists (select 1 from pg_policies p where p.schemaname = 'public' and p.tablename = t and 'upwork' = any(p.roles)) then
      execute format('create policy upwork_owner_ws_read on %I for select to upwork using (workspace_id = (select eagle_owner_ws()))', t);
    end if;
  end loop;
end $$;
