-- Revert 0086 (UTO-18279): upwork back to SELECT-only on replies, its replies policies and the read policies 0086 added dropped. The poller then needs
-- eagleeye_owner again (replies_store.connect logs the refused SET ROLE and the writes fail, as before 0086).
do $$ declare t text; begin
  if not exists (select 1 from pg_roles where rolname = 'upwork') then return; end if;
  drop policy if exists upwork_owner_ws_select on replies;
  drop policy if exists upwork_owner_ws_insert on replies;
  drop policy if exists upwork_owner_ws_update on replies;
  revoke insert, update on replies from upwork;
  foreach t in array array['leads','people','companies','touches','oneshot_jobs'] loop
    if to_regclass('public.' || t) is null then continue; end if;
    execute format('drop policy if exists upwork_owner_ws_read on %I', t);
  end loop;
end $$;
