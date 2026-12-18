-- Verify 0092 (UTO-19730): the owner workspace has the contract type and its legacy build version.
do $$ begin
  if not exists (select 1 from lead_sources where key = 'gov_contract' and workspace_id = eagle_owner_ws() and deleted_at is null) then raise exception '0092 verify: no contract lead source'; end if;
  if not exists (select 1 from type_versions where lead_source = 'gov_contract' and kind = 'build' and version = 0) then raise exception '0092 verify: no contract/build/0'; end if;
  raise notice '0092 verify: ok';
end $$;
