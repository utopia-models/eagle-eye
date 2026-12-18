-- fleet#11205 (UTO-8496, 9129): seats read the Eagle Eye database as the read-only login role `fleetops` (fleet-ssh ra psql -d eagleeye).
-- Every table forces row security, so a table grant alone returned zero rows. One SELECT-only policy per row-secured table, the same shape as
-- nova_eagleeye_read (eagle/deploy/eagleeye-bridge.sh). api_keys is excluded: it holds token hashes. Idempotent; a no-op where the role is absent.
do $$
declare t regclass;
begin
  if not exists (select 1 from pg_roles where rolname = 'fleetops') then
    return;
  end if;
  grant usage on schema public to fleetops;
  for t in select c.oid from pg_class c join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'public' and c.relkind = 'r' and c.relrowsecurity and c.relname <> 'api_keys' loop
    execute format('grant select on %s to fleetops', t);
    if not exists (select 1 from pg_policies p where p.schemaname = 'public' and p.tablename = (select relname from pg_class where oid = t) and p.policyname = 'fleetops_read') then
      execute format('create policy fleetops_read on %s for select to fleetops using (true)', t);
    end if;
  end loop;
  revoke all on api_keys from fleetops;
end $$;
