-- UTO-18474 (found by UTO-18463): oneshot-founder-replies runs as login role `upwork`; convert_on_reply (inbound/crm/convert.py) marks a converted reply with an
-- `events` insert and flips leads.reply_status. Row security is forced on both and upwork had no policy, so every matched reply logged
-- `new row violates row-level security policy for table "events"`. Same pattern as 0086/0087: owner workspace only (eagle_owner_ws()) and the session's app.workspace_id.
-- events is append-only (trigger): select + insert, nothing else. leads: update only reply_status. Verify: verify/0088. Revert: revert/0088.
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'upwork') then return; end if;
  grant usage on schema public to upwork;
  grant execute on function eagle_owner_ws() to upwork;
  grant select, insert on events to upwork;
  drop policy if exists upwork_owner_ws_select on events;
  drop policy if exists upwork_owner_ws_insert on events;
  create policy upwork_owner_ws_select on events for select to upwork using (workspace_id = (select eagle_owner_ws()));
  create policy upwork_owner_ws_insert on events for insert to upwork
    with check (workspace_id = (select eagle_owner_ws()) and workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);
  if to_regclass('public.leads') is not null then
    grant update (reply_status) on leads to upwork;
    drop policy if exists upwork_owner_ws_update on leads;
    create policy upwork_owner_ws_update on leads for update to upwork
      using (workspace_id = (select eagle_owner_ws()))
      with check (workspace_id = (select eagle_owner_ws()) and workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);
  end if;
end $$;
