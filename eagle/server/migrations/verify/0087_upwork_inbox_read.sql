-- Verify 0087 (UTO-18552): run as a superuser in db eagleeye, e.g. `psql -v ON_ERROR_STOP=1 -d eagleeye -f verify/0087_upwork_inbox_read.sql`.
-- Raises when a grant is missing, then reads AS upwork what inbox_read.py reads (the owner workspace row, proposal titles, the stub rows) inside a
-- subtransaction that is always rolled back.
do $$ declare ws uuid := eagle_owner_ws(); n int; begin
  if not has_table_privilege('upwork', 'public.workspaces', 'SELECT') or not has_table_privilege('upwork', 'public.proposal_tracker', 'SELECT')
     or not has_table_privilege('upwork', 'public.accounts', 'SELECT') then
    raise exception '0087 verify: upwork lacks select on workspaces/proposal_tracker/accounts';
  end if;
  begin
    perform set_config('role', 'upwork', true);
    perform set_config('app.workspace_id', ws::text, true);
    select count(*) into n from workspaces where id = ws;
    if n <> 1 then raise exception '0087 verify: upwork sees % owner workspace rows', n; end if;
    perform count(*) from proposal_tracker t join workspaces w on w.id = t.workspace_id;
    perform count(*) from replies x join workspaces w on w.id = x.workspace_id where x.channel = 'upwork';
    raise exception 'verify_0087_rollback';
  exception when others then
    if sqlerrm <> 'verify_0087_rollback' then raise exception '0087 verify: upwork cannot read what inbox_read needs: %', sqlerrm; end if;
  end;
  raise notice '0087 verify: ok (upwork reads the owner workspace, proposal_tracker and upwork replies)';
end $$;
