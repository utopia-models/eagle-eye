do $$ begin
  if not exists (select 1 from type_versions where lead_source = 'cold_apps' and kind = 'build' and version = 1 and status = 'live' and live_at is not null) then
    raise exception '0095 verify: cold_apps build v1 is not live';
  end if;
  raise notice '0095 verify: ok';
end $$;
