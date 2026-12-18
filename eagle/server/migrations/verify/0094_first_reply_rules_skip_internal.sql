-- Verify 0094 (UTO-20014): superuser in db eagleeye. Seeded inside an always-rolled-back subtransaction: a reply from 'Dry Run <x@example.com>'
-- on a lead, and a replied job application with that contact, make NO account; a real founder's reply still does.
do $$ declare ws uuid := eagle_owner_ws(); p1 uuid; p2 uuid; l1 uuid; l2 uuid; j1 uuid; j2 uuid; n int; r uuid; begin
  perform set_config('app.workspace_id', ws::text, true);
  if not text_is_internal('Dry Run <x@' || 'utopiamodels' || '.ai>') or text_is_internal('Ann <ann@example.com>') then
    raise exception '0094 verify: text_is_internal wrong';
  end if;
  begin
    insert into people (workspace_id, full_name, email) values (ws, 'Dry Run', 'x-0094@' || 'utopiamodels' || '.ai') returning id into p1;
    insert into people (workspace_id, full_name, email) values (ws, 'Real Founder', 'founder-0094@example.com') returning id into p2;
    insert into leads (workspace_id, person_id, target, lead_source) values (ws, p1, 'dry 0094', 'founder_email') returning id into l1;
    insert into leads (workspace_id, person_id, target, lead_source) values (ws, p2, 'real 0094', 'founder_email') returning id into l2;
    insert into replies (workspace_id, item_id, sender, received_at) values (ws, l1, 'Dry Run <x-0094@' || 'utopiamodels' || '.ai>', now());
    select count(*) into n from accounts where workspace_id = ws and person_id = p1 and deleted_at is null;
    if n > 0 then raise exception '0094 verify: a Dry Run reply made % account(s)', n; end if;
    if connect_item(l1, 'reply', now(), '{}'::jsonb) is not null then raise exception '0094 verify: connect_item converted a dry-run lead'; end if;
    insert into job_applications (workspace_id, title, contact, stage) values (ws, 'dry 0094', 'Dry Run <x-0094@' || 'utopiamodels' || '.ai>', 'replied') returning id into j1;
    if account_job_application(j1, '{}'::jsonb) is not null then raise exception '0094 verify: account_job_application converted a dry-run contact'; end if;
    select count(*) into n from accounts where workspace_id = ws and person_id in (select person_id from job_applications where id = j1) and deleted_at is null;
    if n > 0 then raise exception '0094 verify: job application trigger made an account'; end if;
    r := connect_item(l2, 'reply', now(), '{}'::jsonb);
    if r is null then raise exception '0094 verify: a real founder reply no longer makes an account'; end if;
    raise exception 'rollback-0094';
  exception when others then
    if sqlerrm <> 'rollback-0094' then raise; end if;
  end;
  raise notice '0094 verify: ok';
end $$;
