-- Verify 0090 (UTO-19439): superuser in db eagleeye. (a) no company has two live business accounts; (b) every live business account has its primary
-- contact; (c) no live lead of an account's company is left outside it; (d) seeded: two people at one company answer, ONE account holds both as contacts
-- and the company's other lead (inside a subtransaction that is always rolled back).
do $$ declare ws uuid := eagle_owner_ws(); dup int; noprim int; stray int; co uuid; p1 uuid; p2 uuid; l1 uuid; l2 uuid; l3 uuid; a1 uuid; a2 uuid; nc int; begin
  perform set_config('app.workspace_id', ws::text, true);
  select count(*) into dup from (select company_id from accounts where deleted_at is null and company_id is not null and account_is_business(kind)
                                  group by workspace_id, company_id having count(*) > 1) d;
  if dup > 0 then raise exception '0090 verify: % companies have more than one business account', dup; end if;
  select count(*) into noprim from accounts a where a.deleted_at is null and a.person_id is not null
     and not exists (select 1 from account_contacts c where c.account_id = a.id and c.person_id = a.person_id and c.role = 'primary');
  if noprim > 0 then raise exception '0090 verify: % accounts have no primary contact', noprim; end if;
  select count(*) into stray from leads l join accounts a on a.workspace_id = l.workspace_id and a.company_id = l.company_id
   where a.deleted_at is null and account_is_business(a.kind) and l.deleted_at is null and l.account_id is distinct from a.id;
  if stray > 0 then raise exception '0090 verify: % company leads sit outside their company account', stray; end if;
  begin
    insert into companies (workspace_id, name) values (ws, 'Verify 0090 Co') returning id into co;
    insert into people (workspace_id, company_id, full_name, email) values (ws, co, 'Ada One', 'ada@example.com') returning id into p1;
    insert into people (workspace_id, company_id, full_name, email) values (ws, co, 'Bo Two', 'bo@example.com') returning id into p2;
    insert into leads (workspace_id, lead_source_id, lead_source, external_id, person_id, company_id, target, signal, signal_at, stage)
      values (ws, (select id from lead_sources where workspace_id = ws and key = 'founder'), 'founder', 'verify-0090-1', p1, co, 'Verify 0090 Co', 'verify', now(), 'sent') returning id into l1;
    insert into leads (workspace_id, lead_source_id, lead_source, external_id, person_id, company_id, target, signal, signal_at, stage)
      values (ws, (select id from lead_sources where workspace_id = ws and key = 'sprint'), 'sprint', 'verify-0090-2', p2, co, 'Verify 0090 Co', 'verify', now(), 'sent') returning id into l2;
    insert into leads (workspace_id, lead_source_id, lead_source, external_id, company_id, target, signal, signal_at, stage)
      values (ws, (select id from lead_sources where workspace_id = ws and key = 'sprint'), 'sprint', 'verify-0090-3', co, 'Verify 0090 Co', 'verify', now(), 'sent') returning id into l3;
    insert into replies (workspace_id, item_id, channel, body, received_at, provider_id) values (ws, l1, 'email', 'yes', now(), 'verify-0090-r1');
    insert into replies (workspace_id, item_id, channel, body, received_at, provider_id) values (ws, l2, 'email', 'me too', now(), 'verify-0090-r2');
    select account_id into a1 from leads where id = l1;
    select account_id into a2 from leads where id = l2;
    if a1 is null or a1 is distinct from a2 then raise exception '0090 verify: two people at one company made % and %', a1, a2; end if;
    if (select account_id from leads where id = l3) is distinct from a1 then raise exception '0090 verify: the company''s other lead was not attached'; end if;
    select count(*) into nc from account_contacts where account_id = a1 and person_id in (p1, p2);
    if nc <> 2 then raise exception '0090 verify: % of 2 people are contacts', nc; end if;
    raise exception 'verify_0090_rollback';
  exception when others then
    if sqlerrm <> 'verify_0090_rollback' then raise exception '0090 verify: %', sqlerrm; end if;
  end;
  raise notice '0090 verify: ok';
end $$;
