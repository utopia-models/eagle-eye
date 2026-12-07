-- public is not PUBLIC-usable on this database: a role reaches only what it is granted. The render's vsl role needs USAGE on the schema before the 0032 grants help (0022 does the same for upwork).
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'vsl') then
    grant usage on schema public to vsl;
  end if;
end $$;
