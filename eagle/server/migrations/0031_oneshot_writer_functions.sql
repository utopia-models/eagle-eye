-- The pipeline's OS users (upwork, architect, eagle; peer auth) cannot read workspaces or hunt_items (row security is by workspace role). Two SECURITY DEFINER functions give
-- oneshot/engine/store.py exactly the two facts it needs: the workspace id, and the hunt row a job belongs to (matched by its external id).
create function oneshot_ws() returns uuid language sql stable security definer set search_path = public as $$
  select id from workspaces where slug = 'owner' and deleted_at is null
$$;

create function oneshot_link_hunt(p_slug text) returns void language sql security definer set search_path = public as $$
  update oneshot_jobs j set hunt_id = (select h.id from hunt_items h where h.workspace_id = j.workspace_id and h.external_id = j.job_key and h.deleted_at is null
                                        order by h.hunt_type = 'upwork' desc limit 1)
  where j.slug = p_slug and j.hunt_id is null and j.job_key is not null
$$;

do $$ declare w text; begin
  foreach w in array array['upwork','architect','eagle'] loop
    if exists (select 1 from pg_roles where rolname = w) then
      execute format('grant execute on function oneshot_ws(), oneshot_link_hunt(text) to %I', w);
    end if;
  end loop;
end $$;
