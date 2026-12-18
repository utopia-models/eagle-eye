-- Verify 0093 (UTO-19982): superuser in db eagleeye. (a) no live account is internal / a dry run (Chandler Supple / River's dry-run account
-- included); (b) no removed account keeps a queued or drafted send; (c) seeded inside an always-rolled-back subtransaction: a 'Dry Run'
-- person and a person at the internal domain are internal, a real founder at river.example is not.
do $$ declare w record; live int := 0; c int; q int; ws uuid := eagle_owner_ws(); p1 uuid; p2 uuid; p3 uuid; a1 uuid; a2 uuid; a3 uuid; begin
  for w in select id from workspaces loop
    perform set_config('app.workspace_id', w.id::text, true);
    select count(*) into c from accounts where workspace_id = w.id and deleted_at is null and account_is_internal(id);
    live := live + c;
  end loop;
  if live > 0 then raise exception '0093 verify: % live internal/dry-run accounts', live; end if;
  select count(*) into q from touches t join accounts a on a.id = t.account_id
   where t.status in ('queued', 'drafted') and a.deleted_at is not null and a.notes like '%UTO-19982%';
  if q > 0 then raise exception '0093 verify: % queued sends left on removed accounts', q; end if;
  perform set_config('app.workspace_id', ws::text, true);
  begin
    insert into people (workspace_id, full_name, email) values (ws, 'Dry Run', 'dry-run-0093@example.com') returning id into p1;
    insert into people (workspace_id, full_name, email) values (ws, 'Chandler Verify', 'verify-0093@' || 'utopiamodels' || '.ai') returning id into p2;
    insert into people (workspace_id, full_name, email) values (ws, 'Chandler Real', 'founder-0093@example.com') returning id into p3;
    insert into accounts (workspace_id, person_id, kind) values (ws, p1, 'warm_prospect') returning id into a1;
    insert into accounts (workspace_id, person_id, kind) values (ws, p2, 'warm_prospect') returning id into a2;
    insert into accounts (workspace_id, person_id, kind) values (ws, p3, 'warm_prospect') returning id into a3;
    if not account_is_internal(a1) then raise exception '0093 verify: a Dry Run person is not internal'; end if;
    if not account_is_internal(a2) then raise exception '0093 verify: an utopiamodels.ai mailbox is not internal'; end if;
    if account_is_internal(a3) then raise exception '0093 verify: a real founder reads as internal'; end if;
    raise exception 'rollback-0093';
  exception when others then
    if sqlerrm <> 'rollback-0093' then raise; end if;
  end;
  raise notice '0093 verify: ok';
end $$;
