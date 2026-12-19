do $$ begin
  if to_regclass('google_connections') is null then raise exception '0097 verify: google_connections is missing'; end if;
  raise notice '0097 verify: ok';
end $$;
