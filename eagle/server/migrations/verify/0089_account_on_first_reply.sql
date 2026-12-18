-- Verify 0089 (UTO-19171): superuser in db eagleeye. (a) every job application at replied-or-later in 30 d has an account on its person;
-- (b) every account has a mode; (c) a seeded first reply makes the account at once (inside a subtransaction that is always rolled back).
do $$ declare ws uuid := eagle_owner_ws(); missing int; nomode int; co uuid; app uuid; acct uuid; begin
  perform set_config('app.workspace_id', ws::text, true);
  select count(*) into missing from job_applications j
   where j.deleted_at is null and j.stage in ('replied', 'screen_booked', 'interviewing', 'offer', 'paid', 'proposal', 'won')
     and coalesce(j.last_event_at, j.opened_at) > now() - interval '30 days'
     and not exists (select 1 from accounts a where a.person_id = j.person_id and a.deleted_at is null);
  if missing > 0 then raise exception '0089 verify: % replied job applications (30 d) have no account', missing; end if;
  select count(*) into nomode from accounts where deleted_at is null and mode not in ('autopilot', 'copilot');
  if nomode > 0 then raise exception '0089 verify: % accounts without a mode', nomode; end if;
  begin
    insert into companies (workspace_id, name) values (ws, 'Verify 0089 Co') returning id into co;
    insert into job_applications (workspace_id, pipeline, stage, company_id, source, title, ext_key, lane, contact, opened_at, last_event_at)
    values (ws, 'job_hunt', 'reached', co, 'verify', 'Verify 0089 Co', 'verify-0089-co', 'job_board', 'Vera Fy <vera@example.com>', now(), now())
    returning id into app;
    update job_applications set stage = 'replied' where id = app;
    select a.id into acct from accounts a join job_applications j on j.person_id = a.person_id where j.id = app and a.mode = 'copilot' and a.connected_at is not null;
    if acct is null then raise exception '0089 verify: a seeded first reply made no connected copilot account'; end if;
    raise exception 'verify_0089_rollback';
  exception when others then
    if sqlerrm <> 'verify_0089_rollback' then raise exception '0089 verify: %', sqlerrm; end if;
  end;
  raise notice '0089 verify: ok';
end $$;
