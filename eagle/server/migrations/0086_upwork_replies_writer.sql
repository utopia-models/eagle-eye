-- UTO-18279 (fleet-7i6fs, Travis 12-14 leads deep dive): the tenant reply poller (oneshot/founder/replies.py) runs as login role `upwork` since fleet#15370.
-- replies_store.connect() asked for `set role eagleeye_owner`, which upwork may not, and upwork held SELECT only on replies, so an email reply to a founder/lead
-- send never reached the replies store. Row security is forced on replies (0001), so a grant alone is not enough: upwork gets its own per-role policies
-- (https://www.postgresql.org/docs/current/ddl-rowsecurity.html), pinned to the owner workspace (eagle_owner_ws()) and to the session's app.workspace_id.
-- No delete. The matcher (replies_store.Index.build, replies.store_reply) reads leads/people/companies/touches/oneshot_jobs: SELECT there, owner workspace only,
-- added only where upwork has no policy yet (an existing upwork policy is left as it is).
-- Verify: migrations/verify/0086_upwork_replies_writer.sql. Revert: migrations/revert/0086_upwork_replies_writer.sql.
do $$ declare t text; begin
  if not exists (select 1 from pg_roles where rolname = 'upwork') then return; end if;
  grant usage on schema public to upwork;
  grant execute on function eagle_owner_ws() to upwork;
  grant select, insert, update on replies to upwork;

  drop policy if exists upwork_owner_ws_select on replies;
  drop policy if exists upwork_owner_ws_insert on replies;
  drop policy if exists upwork_owner_ws_update on replies;
  create policy upwork_owner_ws_select on replies for select to upwork
    using (workspace_id = (select eagle_owner_ws()));
  create policy upwork_owner_ws_insert on replies for insert to upwork
    with check (workspace_id = (select eagle_owner_ws()) and workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);
  create policy upwork_owner_ws_update on replies for update to upwork
    using (workspace_id = (select eagle_owner_ws()))
    with check (workspace_id = (select eagle_owner_ws()) and workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);

  foreach t in array array['leads','people','companies','touches','oneshot_jobs'] loop
    if to_regclass('public.' || t) is null then continue; end if;
    execute format('grant select on %I to upwork', t);
    if not exists (select 1 from pg_policies p where p.schemaname = 'public' and p.tablename = t and 'upwork' = any(p.roles)) then
      execute format('create policy upwork_owner_ws_read on %I for select to upwork using (workspace_id = (select eagle_owner_ws()))', t);
    end if;
  end loop;
end $$;
