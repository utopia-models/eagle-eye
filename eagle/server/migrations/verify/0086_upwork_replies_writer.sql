-- Verify 0086 (UTO-18279): run as a superuser in db eagleeye, e.g. `psql -v ON_ERROR_STOP=1 -d eagleeye -f verify/0086_upwork_replies_writer.sql`.
-- Raises when a grant or policy is missing, then probes the real write path AS upwork (insert ... on conflict do update, the replies_store.upsert shape, and the
-- class update) on a lead of the owner workspace inside a subtransaction that is always rolled back: nothing it writes is kept.
do $$ declare lead uuid; ws uuid := eagle_owner_ws(); n int; begin
  if not has_table_privilege('upwork', 'public.replies', 'INSERT') or not has_table_privilege('upwork', 'public.replies', 'UPDATE')
     or not has_table_privilege('upwork', 'public.replies', 'SELECT') then
    raise exception '0086 verify: upwork lacks select/insert/update on replies';
  end if;
  select count(*) into n from pg_policies where schemaname = 'public' and tablename = 'replies'
    and policyname in ('upwork_owner_ws_select', 'upwork_owner_ws_insert', 'upwork_owner_ws_update') and 'upwork' = any(roles);
  if n <> 3 then raise exception '0086 verify: % of 3 upwork policies on replies', n; end if;
  select id into lead from leads where workspace_id = ws and deleted_at is null order by created_at desc limit 1;
  if lead is null then raise notice '0086 verify: no lead in the owner workspace, write probe skipped'; return; end if;
  begin
    perform set_config('role', 'upwork', true);
    perform set_config('app.workspace_id', ws::text, true);
    insert into replies (workspace_id, item_id, channel, body, received_at, provider_id, sender, subject, source)
      values (ws, lead, 'email', '0086 verify probe', now(), 'verify-0086-uto-18279', 'verify@example.com', 'Re: verify', 'tenant-mailbox')
      on conflict (workspace_id, channel, provider_id) do update set body = excluded.body;
    update replies set reply_class = 'other', classified_at = now() where provider_id = 'verify-0086-uto-18279' and workspace_id = ws;
    get diagnostics n = row_count;
    if n <> 1 then raise exception '0086 verify: upwork class update touched % rows', n; end if;
    raise exception 'verify_0086_rollback';
  exception when others then
    if sqlerrm <> 'verify_0086_rollback' then raise exception '0086 verify: upwork cannot write replies: %', sqlerrm; end if;
  end;
  raise notice '0086 verify: ok (upwork inserted, upserted and classified a probe reply on lead %, rolled back)', lead;
end $$;
