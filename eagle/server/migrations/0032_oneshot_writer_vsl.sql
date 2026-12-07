-- The render (user vsl) saves the job record too (render stages, review.sync): give its Postgres role (created beside upwork, architect and eagle; peer auth) the same
-- access as the other writers of the one-shot store (0030, 0031). A no-op where the role does not exist.
do $$ declare t text; begin
  if exists (select 1 from pg_roles where rolname = 'vsl') then
    foreach t in array array['oneshot_jobs','oneshot_stages','oneshot_versions','oneshot_fact_checks','oneshot_reviews','oneshot_sends','variants','variant_assignments','oneshot_queue'] loop
      execute format('create policy writers_vsl on %I to vsl using (true) with check (true)', t);
      execute format('grant select, insert, update, delete on %I to vsl', t);
    end loop;
    grant select on oneshot_review_view to vsl;
    grant execute on function oneshot_ws(), oneshot_link_hunt(text) to vsl;
  end if;
end $$;
