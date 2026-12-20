do $$ begin
  if exists (select 1 from pg_roles where rolname = 'upwork') and not exists (select 1 from pg_policies where tablename = 'job_applications' and policyname = 'upwork_read') then
    raise exception '0100 verify: upwork_read missing on job_applications'; end if;
  raise notice '0100 verify: ok';
end $$;
