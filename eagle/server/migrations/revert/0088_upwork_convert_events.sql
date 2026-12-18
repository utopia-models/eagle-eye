-- Revert 0088 (UTO-18474): convert_on_reply as upwork fails its events insert again.
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'upwork') then return; end if;
  drop policy if exists upwork_owner_ws_select on events;
  drop policy if exists upwork_owner_ws_insert on events;
  revoke select, insert on events from upwork;
  if to_regclass('public.leads') is not null then
    drop policy if exists upwork_owner_ws_update on leads;
    revoke update (reply_status) on leads from upwork;
  end if;
end $$;
