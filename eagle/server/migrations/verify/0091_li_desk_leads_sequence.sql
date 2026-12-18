-- Verify 0091 (fleet-5lwqr.1): superuser in db eagleeye. Updates one owner-workspace lead's details AS upwork with app.workspace_id set, always rolled back.
do $$ declare ws uuid := eagle_owner_ws(); begin
  if not has_column_privilege('upwork', 'public.leads', 'details', 'UPDATE') then raise exception '0091 verify: upwork lacks update(details) on leads'; end if;
  begin
    perform set_config('role', 'upwork', true);
    perform set_config('app.workspace_id', ws::text, true);
    update leads set details = details, updated_at = now() where id = (select id from leads where workspace_id = ws limit 1);
    raise exception 'verify_0091_rollback';
  exception when others then
    if sqlerrm <> 'verify_0091_rollback' then raise exception '0091 verify: upwork cannot update leads.details: %', sqlerrm; end if;
  end;
  raise notice '0091 verify: ok';
end $$;
