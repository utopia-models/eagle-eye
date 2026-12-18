-- TENANCY GAPS (axis-04 section 1, Part of #8893): 14 tables had RLS on but a read_all policy of `true` for eagle_app, 9 had no RLS at all.
-- Rollback: recreate the read_all policies (`create policy read_all on <t> for select to eagle_app using (true)`), disable RLS on the 9, drop column workspace_id from the 6 below.
-- Rule after this migration: no policy for eagle_app is `true`, except the three shared reference tables pipelines, pipeline_stages and company_host_denylist (no tenant data).
create or replace function eagle_owner_ws() returns uuid language sql stable security definer set search_path = public, pg_temp as
  $$ select id from workspaces where deleted_at is null order by created_at, id limit 1 $$;
revoke all on function eagle_owner_ws() from public; grant execute on function eagle_owner_ws() to eagle_app, eagleeye_owner;

-- (a) tables the product API reads: add workspace_id (existing rows belong to the owner workspace, new internal writes default to it) and isolate by it
do $$ declare t text; begin
  foreach t in array array['oneshot_stages','oneshot_versions','variants','type_versions','proposal_tracker','proposal_tracker_event','send_alerts'] loop
    if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = t and column_name = 'workspace_id') then
      execute format('alter table %I add column workspace_id uuid default eagle_owner_ws() references workspaces(id)', t);
      execute format('update %I set workspace_id = eagle_owner_ws() where workspace_id is null', t);
      execute format('create index if not exists %I on %I(workspace_id)', t || '_ws_idx', t);
    end if;
    execute format('drop policy if exists read_all on %I', t);
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    if not exists (select 1 from pg_policies where tablename = t and policyname = 'ws_isolation') then
      execute format('create policy ws_isolation on %I to eagle_app using (workspace_id = nullif(current_setting(''app.workspace_id'', true), '''')::uuid)', t);
    end if;
    if not exists (select 1 from pg_policies where tablename = t and policyname = 'owner_all') then
      execute format('create policy owner_all on %I to eagleeye_owner using (true) with check (true)', t);
    end if;
  end loop;
end $$;

-- type_versions holds the built-in hunt-type version registry written by migration 0049 before any workspace exists: rows with no workspace are the shared
-- defaults every tenant reads; rows the owner workspace made stay its own.
drop policy if exists ws_isolation on type_versions;
create policy ws_isolation on type_versions for select to eagle_app using (workspace_id is null or workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);

-- (b) tables the product API never reads: the tenant role loses them (no policy, no grant). The fleet's own roles keep their own policies.
do $$ declare t text; begin
  foreach t in array array['oneshot_fact_checks','oneshot_queue','oneshot_reviews','oneshot_sends','variant_assignments','variant_choices','variant_feedback',
    'variant_research','variant_versions','settings','lessons','own_identities','proposal_tracker_unmatched'] loop
    execute format('drop policy if exists read_all on %I', t);
    execute format('revoke all on %I from eagle_app', t);
    execute format('alter table %I enable row level security', t);
    if not exists (select 1 from pg_policies where tablename = t and policyname = 'owner_all') then
      execute format('create policy owner_all on %I to eagleeye_owner using (true) with check (true)', t);
    end if;
  end loop;
end $$;
-- the bare tables had no policy for the fleet's own login roles: give each role that holds a grant a policy so enabling RLS cannot lock the writers out
do $$ declare r record; begin
  for r in select distinct table_name t, grantee g from information_schema.role_table_grants
    where table_schema = 'public' and grantee in ('architect','eagle','upwork','vsl','fleetops','nova_eagleeye')
      and table_name in ('company_host_denylist','lessons','own_identities','proposal_tracker_unmatched','proposal_tracker','proposal_tracker_event','pipelines','pipeline_stages','send_alerts') loop
    if not exists (select 1 from pg_policies p where p.tablename = r.t and r.g = any(p.roles)) then
      execute format('create policy %I on %I to %I using (true) with check (true)', 'fleet_' || r.g, r.t, r.g);
    end if;
  end loop;
end $$;

-- (c) the three shared reference tables (stage names, hosts that are never mailed; the lead insert trigger reads the denylist): RLS on, read-only for eagle_app
alter table pipelines enable row level security; alter table pipeline_stages enable row level security; alter table company_host_denylist enable row level security;
do $$ declare t text; begin foreach t in array array['pipelines','pipeline_stages','company_host_denylist'] loop
  execute format('drop policy if exists read_shared on %I', t);
  execute format('create policy read_shared on %I for select to eagle_app using (true)', t);
  if not exists (select 1 from pg_policies where tablename = t and policyname = 'owner_all') then
    execute format('create policy owner_all on %I to eagleeye_owner using (true) with check (true)', t);
  end if;
  execute format('revoke insert, update, delete on %I from eagle_app', t);
end loop; end $$;
-- the remaining bare tables of the nine (send_alerts, proposal_tracker*) are handled in (a)/(b)

-- (d) the fleet's login roles must not be members of the owner role: `eagle` and `architect` hold eagleeye_owner today. Membership is dropped only
-- when EAGLE_KEEP_OWNER_MEMBERSHIP is not set; the 31 direct writers move to per-role policies first (tracked in build-progress). Not done here.
