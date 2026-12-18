-- Verify 0088 (UTO-18474): superuser in db eagleeye. Inserts an events row AS upwork inside a subtransaction that is always rolled back.
do $$ declare ws uuid := eagle_owner_ws(); begin
  if not has_table_privilege('upwork', 'public.events', 'INSERT') then raise exception '0088 verify: upwork lacks insert on events'; end if;
  begin
    perform set_config('role', 'upwork', true);
    perform set_config('app.workspace_id', ws::text, true);
    insert into events (workspace_id, type, actor, data) values (ws, 'verify_0088', '{}', '{}');
    raise exception 'verify_0088_rollback';
  exception when others then
    if sqlerrm <> 'verify_0088_rollback' then raise exception '0088 verify: upwork cannot insert events: %', sqlerrm; end if;
  end;
  raise notice '0088 verify: ok';
end $$;
